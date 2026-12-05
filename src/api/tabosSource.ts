import type { AppConfig, PlayUrlResult, ProviderId, Song } from '../types/music';
import { getTabosAdapterEndpoint, upgradeToHttps } from './transport';

export type TabosUpstreamSource = 'netease' | 'qq' | 'kuwo' | 'kugou';

const TABOS_SOURCE_SET = new Set<TabosUpstreamSource>(['netease', 'qq', 'kuwo', 'kugou']);
const UNPLAYABLE_FORMATS = new Set(['mgg', 'mflac', 'qmc', 'qmc0', 'qmc3', 'qmcflac', 'ncm', 'kgm', 'kwm', 'vpr']);
const UNPLAYABLE_URL_RE = /\.(?:mgg|mflac|qmc\d*|qmcflac|ncm|kgm|kwm|vpr)(?:$|\?)/i;
const KUWO_INFO_ENDPOINT = 'https://m.kuwo.cn/newh5app/wapi/api/www/music/musicInfo';

export function isPlayableTabosAudio(format: string, url: string, encrypted = false): boolean {
  if (encrypted) return false;
  const fmt = (format || '').trim().toLowerCase();
  if (fmt && UNPLAYABLE_FORMATS.has(fmt)) return false;
  if (UNPLAYABLE_URL_RE.test((url || '').trim())) return false;
  return Boolean((url || '').trim());
}

function normalizeMatchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]|【[^】]*】/g, ' ')
    .replace(/[\s\-_·•.'"!！?？,，、&＆/\\:：]+/g, '')
    .trim();
}

function extractArtistTokens(raw: string): string[] {
  const parts = (raw || '')
    .split(/[/、,&＆，,]+/)
    .map((p) => normalizeMatchText(p))
    .filter(Boolean);
  return Array.from(new Set(parts));
}

export function isCrossSourceMatchValid(
  expected: { name: string; artist: string; duration: number },
  actual: { name: string; artist: string; duration: number }
): boolean {
  const expName = normalizeMatchText(expected.name);
  const actName = normalizeMatchText(actual.name);
  if (expName && actName && !expName.includes(actName) && !actName.includes(expName)) {
    return false;
  }

  const expArtists = extractArtistTokens(expected.artist);
  const actArtists = extractArtistTokens(actual.artist);
  if (expArtists.length > 0 && actArtists.length > 0) {
    const artistMatched = expArtists.some((ea) =>
      actArtists.some((aa) => ea === aa || ea.includes(aa) || aa.includes(ea))
    );
    if (!artistMatched) return false;
  }

  if (expected.duration > 0 && actual.duration > 0) {
    if (Math.abs(expected.duration - actual.duration) > 15) {
      return false;
    }
  }

  return true;
}

async function fetchKuwoTrackMeta(
  mid: string,
  signal?: AbortSignal
): Promise<{ name: string; artist: string; duration: number } | null> {
  if (!mid) return null;
  try {
    const resp = await fetch(`${KUWO_INFO_ENDPOINT}?mid=${encodeURIComponent(mid)}`, { signal });
    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      data?: { name?: string; artist?: string; duration?: number };
    };
    const d = payload.data;
    if (!d || (!d.name && !d.artist)) return null;
    return {
      name: String(d.name ?? '').trim(),
      artist: String(d.artist ?? '').trim(),
      duration: typeof d.duration === 'number' && Number.isFinite(d.duration) ? d.duration : 0,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return null;
  }
}

export function isTabosProvider(provider: string): boolean {
  return typeof provider === 'string' && provider.toLowerCase().startsWith('tabos_');
}

export function getTabosUpstreamSource(provider: string): TabosUpstreamSource {
  const lower = (provider || '').trim().toLowerCase();
  const stripped = lower.startsWith('tabos_') ? lower.slice(6) : lower;
  return TABOS_SOURCE_SET.has(stripped as TabosUpstreamSource)
    ? (stripped as TabosUpstreamSource)
    : 'netease';
}

export function mapQualityToTabosCodes(quality: number): string[] {
  if (quality >= 3) return ['2000kflac', '320kmp3', '192kmp3', '128kmp3'];
  if (quality === 2) return ['320kmp3', '192kmp3', '128kmp3'];
  return ['128kmp3', '192kmp3', '320kmp3'];
}

export function mapTabosQualityToLevel(
  qualityCode: string,
  bitrateKbps: number,
  format: string,
  fallback: number
): number {
  const q = (qualityCode || '').toLowerCase();
  const fmt = (format || '').toLowerCase();
  if (q.includes('flac') || q.includes('2000') || fmt === 'flac') return 3;
  if (q.includes('320') || bitrateKbps >= 256) return 2;
  if (q.includes('192') || q.includes('128') || q.includes('64')) return 1;
  return fallback;
}

export function normalizeTabosCover(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  let url = upgradeToHttps(trimmed);
  url = url.replace(/\.kwcdn\.kuwo\.cn/gi, '.kuwo.cn');
  url = url.replace(/\/albumcover\/120\//gi, '/albumcover/500/');
  url = url.replace(/_120\.(jpg|jpeg|png|webp)/gi, '_500.$1');
  return url;
}

export function normalizeTabosSong(raw: Record<string, unknown>, provider: ProviderId): Song {
  const id = String(raw.id ?? raw.songId ?? raw.song_id ?? raw.mid ?? raw.rid ?? raw.hash ?? '').trim();
  const name = String(raw.name ?? raw.title ?? '').trim();

  let artist = '';
  if (Array.isArray(raw.artists)) {
    artist = raw.artists
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          return String((item as Record<string, unknown>).name ?? '').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join(' / ');
  } else if (typeof raw.artist === 'string') {
    artist = raw.artist.trim();
  }

  let album = '';
  let albumCover = '';
  if (raw.album && typeof raw.album === 'object') {
    const albObj = raw.album as Record<string, unknown>;
    album = String(albObj.name ?? '').trim();
    albumCover = String(albObj.cover ?? albObj.pic ?? '').trim();
  } else if (typeof raw.album === 'string') {
    album = raw.album.trim();
  }

  const cover = normalizeTabosCover(String(raw.cover ?? raw.pic ?? albumCover ?? ''));
  const durationMs = Number(raw.durationMs ?? raw.duration_ms ?? 0);
  const durationSec =
    Number.isFinite(durationMs) && durationMs > 0
      ? Math.round(durationMs / 1000)
      : Math.max(0, Math.round(Number(raw.duration ?? 0) || 0));

  return {
    id,
    source: provider,
    sourceId: id,
    sourceType: 0,
    name,
    artist,
    album,
    date: '',
    lyricist: '',
    composer: '',
    lyrics: typeof raw.lyricText === 'string' ? raw.lyricText.trim() : '',
    cover,
    duration: durationSec,
    flac: true,
    hq: true,
    enriched: Boolean(cover && album),
    extSource: getTabosUpstreamSource(provider),
  };
}

function formatMsTimestamp(ms: number, open: '[' | '<', close: ']' | '>'): string {
  const safeSec = Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0;
  const totalCenti = Math.round(safeSec * 100);
  const mins = Math.floor(totalCenti / 6000);
  const rem = totalCenti % 6000;
  const secs = Math.floor(rem / 100);
  const centi = rem % 100;
  return `${open}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centi).padStart(2, '0')}${close}`;
}

interface TabosLyricWord {
  startMs?: number;
  endMs?: number;
  text?: string;
}

interface TabosLyricLine {
  startMs?: number;
  endMs?: number;
  text?: string;
  words?: TabosLyricWord[];
}

export function convertTabosLyricToLrc(payload: Record<string, unknown>): string {
  const root =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload;
  const selected =
    root.selected && typeof root.selected === 'object'
      ? (root.selected as Record<string, unknown>)
      : root;

  const lines = Array.isArray(selected.lines) ? (selected.lines as TabosLyricLine[]) : [];
  if (lines.length > 0) {
    const out: string[] = [];
    for (const line of lines) {
      if (!line || typeof line !== 'object') continue;
      const lineStart = typeof line.startMs === 'number' && Number.isFinite(line.startMs) ? line.startMs : 0;
      const linePrefix = formatMsTimestamp(lineStart, '[', ']');
      const words = Array.isArray(line.words) ? line.words : [];
      if (words.length > 0) {
        const parts = [linePrefix];
        let hasText = false;
        for (const w of words) {
          if (!w || typeof w !== 'object') continue;
          const wt = typeof w.text === 'string' ? w.text : '';
          if (!wt) continue;
          hasText = true;
          const ws = typeof w.startMs === 'number' && Number.isFinite(w.startMs) ? w.startMs : lineStart;
          parts.push(formatMsTimestamp(ws, '<', '>'), wt);
        }
        if (hasText) {
          out.push(parts.join(''));
          continue;
        }
      }
      const plain = typeof line.text === 'string' ? line.text.trim() : '';
      if (plain) {
        out.push(`${linePrefix}${plain}`);
      }
    }
    if (out.length > 0) {
      return out.join('\n').trim();
    }
  }

  const raw = typeof selected.raw === 'string' ? selected.raw.trim() : '';
  return raw;
}

async function requestTabosAdapter<T = Record<string, unknown>>(
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const resp = await fetch(getTabosAdapterEndpoint(), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  });

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  if (text.trim()) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`无损音源响应异常 (HTTP ${resp.status})`);
    }
  }

  if (!resp.ok) {
    const msg = typeof parsed.message === 'string' && parsed.message.trim() ? parsed.message.trim() : text.slice(0, 160);
    throw new Error(msg || `无损音源请求失败 (HTTP ${resp.status})`);
  }

  if (typeof parsed.code === 'number' && parsed.code !== 0) {
    throw new Error(
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : `无损音源返回错误 (${parsed.code})`
    );
  }

  return parsed as T;
}

export async function searchTabosSongs(
  cfg: AppConfig,
  keyword: string,
  provider: ProviderId,
  page = 1,
  signal?: AbortSignal
): Promise<Song[]> {
  const source = getTabosUpstreamSource(provider);
  const res = await requestTabosAdapter<{ data?: { list?: Record<string, unknown>[] } }>(
    {
      action: 'search',
      source,
      keyword: keyword.trim(),
      page: Math.max(1, page),
      pageSize: cfg.searchLimit,
    },
    signal
  );

  const list = Array.isArray(res.data?.list) ? res.data.list : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, cfg.searchLimit)
    .map((item) => normalizeTabosSong(item, provider))
    .filter((song) => Boolean(song.id));
}

export async function getTabosPlayUrl(
  song: Song,
  quality: number,
  signal?: AbortSignal
): Promise<PlayUrlResult> {
  const source = getTabosUpstreamSource(song.extSource || song.source);
  const trackId = song.sourceId || song.id;
  if (!trackId) {
    throw new Error('曲目缺少有效 ID');
  }

  const qualityCodes = mapQualityToTabosCodes(quality);
  let lastError: Error | null = null;

  for (const qCode of qualityCodes) {
    try {
      const res = await requestTabosAdapter<{ data?: Record<string, unknown> }>(
        {
          action: 'url',
          source,
          id: trackId,
          name: song.name,
          artist: song.artist,
          durationMs: Math.max(0, Math.round((song.duration || 0) * 1000)),
          quality: qCode,
        },
        signal
      );
      const d = res.data || {};
      const resolvedProvider = String(d.provider ?? '').trim().toLowerCase();
      const resolvedSongId = String(d.songId ?? d.song_id ?? '').trim();
      if (source !== 'kuwo' && resolvedProvider === 'kuwo' && resolvedSongId) {
        const kuwoMeta = await fetchKuwoTrackMeta(resolvedSongId, signal);
        if (
          kuwoMeta &&
          !isCrossSourceMatchValid(
            { name: song.name, artist: song.artist, duration: song.duration || 0 },
            kuwoMeta
          )
        ) {
          throw new Error(
            `上游跨源匹配异常（实际返回「${kuwoMeta.name} - ${kuwoMeta.artist}」），已拦截错误音频`
          );
        }
      }
      const rawUrl = String(d.url ?? d.main ?? d.main_url ?? d.backup ?? d.backup_url ?? '').trim();
      const format = String(d.format ?? '');
      const encrypted = Boolean(d.encrypted);
      if (isPlayableTabosAudio(format, rawUrl, encrypted)) {
        const grantedCode = String(d.quality ?? qCode);
        const bitrateKbps = Number(d.bitrateKbps ?? d.bitrate ?? 0) || 0;
        const fileSize = Math.max(0, Math.round(Number(d.size ?? 0) || 0));
        return {
          url: upgradeToHttps(rawUrl),
          quality: mapTabosQualityToLevel(grantedCode, bitrateKbps, format, quality),
          fileSize,
        };
      }
      if (rawUrl) {
        lastError = new Error(`该音质返回加密格式 (${format || 'encrypted'})，浏览器不支持直接播放`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof Error && err.message.includes('跨源匹配异常')) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new Error('无损音源未返回有效播放链接');
}

export async function getTabosLyric(song: Song, signal?: AbortSignal): Promise<string> {
  const source = getTabosUpstreamSource(song.extSource || song.source);
  const trackId = song.sourceId || song.id;
  if (!trackId) return '';

  const res = await requestTabosAdapter<Record<string, unknown>>(
    {
      action: 'lyric',
      source,
      id: trackId,
      name: song.name,
      artist: song.artist,
      durationMs: Math.max(0, Math.round((song.duration || 0) * 1000)),
    },
    signal
  );

  return convertTabosLyricToLrc(res);
}
