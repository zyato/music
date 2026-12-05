import type { AppConfig, LyricPrecision, Song } from '../types/music';
import { resolveOfficialSource } from './enrich';
import { getExtLyric, isExtProvider } from './extBridgeSource';
import { getTabosLyric, isTabosProvider } from './tabosSource';
import { apiFetch } from './transport';
import { getGatewayLyric } from './musicClient';

const KUWO_H5_BASE = 'https://m.kuwo.cn';
const KUWO_OPENAPI_BASE = 'https://kuwo.cn';
const NETEASE_BASE = 'https://music.163.com';

const RE_WORD_TIMED_LRC = /<\d{1,3}:\d{2}(?:\.\d{1,3})?>/;
const RE_TIMED_LRC = /\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/;
const RE_LEADING_LRC = /^(?:\[\d{1,3}:\d{2}(?:\.\d{1,3})?\])+/;
const RE_YRC_WHOLE_LINE = /^\[(\d+),(\d+)\](.*)$/;
const RE_YRC_WORD_TOKEN = /\((\d+),(\d+),\d+\)([^(]*)/g;
const RE_LYRICIST_CREDIT = /^(?:作词|词|填词|Lyricist)\s*[:：]\s*(.+)$/i;
const RE_COMPOSER_CREDIT = /^(?:作曲|曲|Composer)\s*[:：]\s*(.+)$/i;

const INVALID_CREDITS = new Set(['', '无', '暂无', '未知', 'none', 'n/a', 'null', '-', '—']);

function splitSecondsToLrc(sec: number): [number, number, number] {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const totalCenti = Math.round(safe * 100);
  const mins = Math.floor(totalCenti / 6000);
  const rem = totalCenti % 6000;
  const secs = Math.floor(rem / 100);
  const centi = rem % 100;
  return [mins, secs, centi];
}

export function formatLrcTimestamp(sec: number): string {
  const [m, s, c] = splitSecondsToLrc(sec);
  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}]`;
}

export function formatWordTimestamp(sec: number): string {
  const [m, s, c] = splitSecondsToLrc(sec);
  return `<${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}>`;
}

export function classifyLyricsType(lyrics: string): LyricPrecision {
  const trimmed = (lyrics || '').trim();
  if (!trimmed) return '无歌词';
  if (RE_WORD_TIMED_LRC.test(trimmed)) return '逐字歌词';
  if (RE_TIMED_LRC.test(trimmed)) return '行级歌词';
  return '纯文本歌词';
}

export function selectBestLyrics(candidates: string[]): string {
  for (const c of candidates) {
    if (RE_WORD_TIMED_LRC.test(c)) return c.trim();
  }
  for (const c of candidates) {
    if (RE_TIMED_LRC.test(c)) return c.trim();
  }
  for (const c of candidates) {
    if (c.trim()) return c.trim();
  }
  return '';
}

function cleanCreditValue(val: string): string {
  const v = val.trim();
  return INVALID_CREDITS.has(v.toLowerCase()) ? '' : v;
}

export function extractCreditsFromLyrics(lyrics: string): { lyricist: string; composer: string } {
  let lyricist = '';
  let composer = '';
  for (const rawLine of (lyrics || '').replace(/\r/g, '').split('\n')) {
    let line = rawLine.trim().replace(RE_LEADING_LRC, '').trim();
    line = line.replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '').trim();
    if (!line) continue;
    if (!lyricist) {
      const m = RE_LYRICIST_CREDIT.exec(line);
      if (m?.[1]) lyricist = cleanCreditValue(m[1]);
    }
    if (!composer) {
      const m = RE_COMPOSER_CREDIT.exec(line);
      if (m?.[1]) composer = cleanCreditValue(m[1]);
    }
    if (lyricist && composer) break;
  }
  return { lyricist, composer };
}

function parseNeteaseJsonCreditLine(line: string): string | null {
  if (!line.startsWith('{') || !line.endsWith('}')) return null;
  try {
    const obj = JSON.parse(line) as { t?: number; c?: Array<{ tx?: string }> };
    if (!Array.isArray(obj.c) || obj.c.length === 0) return null;
    const text = obj.c.map((item) => item.tx || '').join('');
    return `${formatLrcTimestamp((obj.t || 0) / 1000)}${text}`;
  } catch {
    return null;
  }
}

export function normalizeNeteaseJsonLines(lrc: string): string {
  const out: string[] = [];
  for (const rawLine of (lrc || '').replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const converted = parseNeteaseJsonCreditLine(line);
    out.push(converted ?? line);
  }
  return out.join('\n').trim();
}

export function convertNeteaseYrcToElrc(yrc: string): string {
  const out: string[] = [];
  for (const rawLine of (yrc || '').replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const convertedCredit = parseNeteaseJsonCreditLine(line);
    if (convertedCredit) {
      out.push(convertedCredit);
      continue;
    }
    const m = RE_YRC_WHOLE_LINE.exec(line);
    if (!m) {
      out.push(line);
      continue;
    }
    const lineStartMs = Number.parseInt(m[1], 10);
    if (!Number.isFinite(lineStartMs)) continue;

    RE_YRC_WORD_TOKEN.lastIndex = 0;
    const parts: string[] = [formatLrcTimestamp(lineStartMs / 1000)];
    let match: RegExpExecArray | null;
    let found = false;
    while ((match = RE_YRC_WORD_TOKEN.exec(m[3])) !== null) {
      const wordStartMs = Number.parseInt(match[1], 10);
      if (!Number.isFinite(wordStartMs)) continue;
      found = true;
      parts.push(formatWordTimestamp(wordStartMs / 1000), match[3]);
    }
    if (found) {
      out.push(parts.join(''));
    }
  }
  return out.join('\n').trim();
}

async function fetchKuwoLrcEndpoint(
  cfg: AppConfig,
  endpoint: string,
  directCorsAllowed: boolean,
  signal?: AbortSignal
): Promise<string> {
  const resp = await apiFetch(endpoint, cfg, { directCorsAllowed, signal });
  if (!resp.ok) throw new Error(`kuwo lyric HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    data?: { lrclist?: Array<{ time?: string; lineLyric?: string }> };
  };
  const list = payload.data?.lrclist;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('kuwo lrclist empty');
  }
  const lines = list.map((item) => {
    const sec = Number.parseFloat((item.time || '').trim());
    const text = item.lineLyric || '';
    return Number.isFinite(sec) ? `${formatLrcTimestamp(sec)}${text}` : text;
  });
  return lines.join('\n').trim();
}

async function fetchKuwoLyric(cfg: AppConfig, mid: string, signal?: AbortSignal): Promise<string> {
  const escaped = encodeURIComponent(mid);
  // Prefer m.kuwo.cn H5 endpoint first in browser because it returns Access-Control-Allow-Origin: *
  try {
    const h5 = await fetchKuwoLrcEndpoint(
      cfg,
      `${KUWO_H5_BASE}/newh5/singles/songinfoandlrc?musicId=${escaped}`,
      true,
      signal
    );
    if (h5) return h5;
  } catch {
    // Fallback to OpenAPI via proxy
  }
  return fetchKuwoLrcEndpoint(
    cfg,
    `${KUWO_OPENAPI_BASE}/openapi/v1/www/lyric/getlyric?musicId=${escaped}`,
    false,
    signal
  );
}

async function fetchNeteaseLyric(
  cfg: AppConfig,
  sourceId: string,
  signal?: AbortSignal
): Promise<string> {
  const endpoint = `${NETEASE_BASE}/api/song/lyric/v1?id=${encodeURIComponent(sourceId)}&cp=false&tv=-1&lv=-1&rv=-1&kv=-1&yv=1&ytv=0&yrv=0`;
  const resp = await apiFetch(endpoint, cfg, { signal });
  if (!resp.ok) throw new Error(`netease lyric HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    yrc?: { lyric?: string };
    lrc?: { lyric?: string };
    klyric?: { lyric?: string };
  };
  const candidates: string[] = [];
  if (payload.yrc?.lyric?.trim()) {
    const elrc = convertNeteaseYrcToElrc(payload.yrc.lyric);
    if (elrc) candidates.push(elrc);
  }
  if (payload.lrc?.lyric?.trim()) {
    candidates.push(normalizeNeteaseJsonLines(payload.lrc.lyric));
  }
  if (payload.klyric?.lyric?.trim()) {
    candidates.push(normalizeNeteaseJsonLines(payload.klyric.lyric));
  }
  return selectBestLyrics(candidates);
}

export async function fetchLyrics(
  cfg: AppConfig,
  song: Song,
  signal?: AbortSignal
): Promise<string> {
  if (isExtProvider(song.source)) {
    try {
      const raw = await getExtLyric(song, signal);
      if (raw.trim()) {
        const best = selectBestLyrics([normalizeNeteaseJsonLines(raw)]);
        if (best) return best;
      }
    } catch {
      // Fallback to embedded song.lyrics if present
    }
    return song.lyrics.trim() ? selectBestLyrics([normalizeNeteaseJsonLines(song.lyrics)]) : '';
  }

  if (isTabosProvider(song.source)) {
    try {
      const raw = await getTabosLyric(song, signal);
      if (raw.trim()) {
        const best = selectBestLyrics([normalizeNeteaseJsonLines(raw)]);
        if (best) return best;
      }
    } catch {
      // Fallback to embedded song.lyrics if present
    }
    return song.lyrics.trim() ? selectBestLyrics([normalizeNeteaseJsonLines(song.lyrics)]) : '';
  }

  const sourceId = song.sourceId || song.id;
  const { officialSource } = resolveOfficialSource(song);

  if (sourceId) {
    if (officialSource === 'netease') {
      try {
        const lrc = await fetchNeteaseLyric(cfg, sourceId, signal);
        if (lrc) return lrc;
      } catch {
        // Fallback to gateway
      }
    } else if (officialSource === 'kuwo') {
      try {
        const lrc = await fetchKuwoLyric(cfg, sourceId, signal);
        if (lrc) return lrc;
      } catch {
        // Fallback to gateway
      }
    }
  }

  const candidateIds = Array.from(new Set([song.uniqueId, song.id].filter(Boolean) as string[]));
  for (const id of candidateIds) {
    try {
      const raw = await getGatewayLyric(cfg, id, signal);
      if (raw.trim()) {
        const best = selectBestLyrics([normalizeNeteaseJsonLines(raw)]);
        if (best) return best;
      }
    } catch {
      // Try next id
    }
  }

  if (song.lyrics.trim()) {
    return selectBestLyrics([normalizeNeteaseJsonLines(song.lyrics)]);
  }
  return '';
}
