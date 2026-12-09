import type { AppConfig, ExtProviderId, PlayUrlResult, ProviderId, Song } from '../types/music';
import { bridgeFetchText } from './bridgeClient';
import { getBridgeConfigEndpoint, upgradeToHttps } from './transport';

export interface ExtBridgeRuntimeConfig {
  origin: string;
  apiOrigin: string;
  cnOrigin: string;
  hostname: string;
  cnHostname: string;
  version: string;
}

const DEFAULT_PROTOCOL_VERSION = '2026.11.22';
/** Sources routed to the API subdomain (empty: API subdomain returns 521; all sources use main host with s= signature). */
const API_SUBDOMAIN_SOURCES = new Set<string>();
const picUrlCache = new Map<string, string>();
let runtimeConfigCache: ExtBridgeRuntimeConfig | null = null;
let runtimeConfigPromise: Promise<ExtBridgeRuntimeConfig> | null = null;
const serverTimeOffsetByOrigin = new Map<string, { offsetMs: number; syncedAt: number }>();

export function isExtProvider(provider: string): provider is ExtProviderId {
  return typeof provider === 'string' && provider.toLowerCase().startsWith('ext_');
}

export function isExtCnProvider(provider: string): boolean {
  return typeof provider === 'string' && provider.toLowerCase().startsWith('ext_cn_');
}

export function getExtUpstreamSource(provider: string): string {
  const lower = (provider || '').trim().toLowerCase();
  if (lower.startsWith('ext_cn_')) return lower.slice(7);
  if (lower.startsWith('ext_')) return lower.slice(4);
  return lower;
}

export function shouldUseExtApiSubdomain(provider: string): boolean {
  if (isExtCnProvider(provider)) return false;
  return API_SUBDOMAIN_SOURCES.has(getExtUpstreamSource(provider));
}

export function mapQualityToExtBitrates(quality: number): number[] {
  if (quality >= 3) return [999, 740, 320, 192, 128];
  if (quality === 2) return [320, 192, 128];
  return [128, 192, 320];
}

export function mapExtBitrateToQuality(br: number, fallback: number): number {
  if (!Number.isFinite(br) || br <= 0) return fallback;
  if (br >= 700) return 3;
  if (br >= 256) return 2;
  return 1;
}

export function extUrlEncode(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  return encodeURIComponent(String(val))
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A')
    .replace(/'/g, '%27')
    .replace(/!/g, '%21');
}

function add32(a: number, b: number): number {
  return (a + b) | 0;
}

function rol32(v: number, c: number): number {
  return (v << c) | (v >>> (32 - c));
}

function cmn(q: number, a: number, b: number, x: number, s: number, t: number): number {
  return add32(rol32(add32(add32(a, q), add32(x, t)), s), b);
}

function ff(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
  return cmn((b & c) | (~b & d), a, b, x, s, t);
}

function gg(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
  return cmn((b & d) | (c & ~d), a, b, x, s, t);
}

function hh(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
  return cmn(b ^ c ^ d, a, b, x, s, t);
}

function ii(a: number, b: number, c: number, d: number, x: number, s: number, t: number): number {
  return cmn(c ^ (b | ~d), a, b, x, s, t);
}

/**
 * Custom MD5 variant used by the extended bridge source protocol
 * (round 6 uses constant 608370073 / 0x2442fd99; updated 2026-12-07).
 */
export function extCustomMd5(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const paddedLen = (((utf8.length + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(utf8);
  buf[utf8.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a = 1732584193;
  let b = -271733879;
  let c = -1732584194;
  let d = 271733878;

  const x = new Int32Array(16);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      x[j] = view.getInt32(offset + j * 4, true);
    }

    const olda = a;
    const oldb = b;
    const oldc = c;
    const oldd = d;

    // Round 1 (0..15)
    a = ff(a, b, c, d, x[0], 7, -680876936);
    d = ff(d, a, b, c, x[1], 12, -389564586);
    c = ff(c, d, a, b, x[2], 17, 606105819);
    b = ff(b, c, d, a, x[3], 22, -1044525330);
    a = ff(a, b, c, d, x[4], 7, -176418897);
    d = ff(d, a, b, c, x[5], 12, 1200080426);
    c = ff(c, d, a, b, x[6], 17, 608370073);
    b = ff(b, c, d, a, x[7], 22, -45705983);
    a = ff(a, b, c, d, x[8], 7, 1770035416);
    d = ff(d, a, b, c, x[9], 12, -1958414417);
    c = ff(c, d, a, b, x[10], 17, -42063);
    b = ff(b, c, d, a, x[11], 22, -1990404162);
    a = ff(a, b, c, d, x[12], 7, 1804603682);
    d = ff(d, a, b, c, x[13], 12, -40341101);
    c = ff(c, d, a, b, x[14], 17, -1502002290);
    b = ff(b, c, d, a, x[15], 22, 1236535329);

    // Round 2 (16..31)
    a = gg(a, b, c, d, x[1], 5, -165796510);
    d = gg(d, a, b, c, x[6], 9, -1069501632);
    c = gg(c, d, a, b, x[11], 14, 643717713);
    b = gg(b, c, d, a, x[0], 20, -373897302);
    a = gg(a, b, c, d, x[5], 5, -701558691);
    d = gg(d, a, b, c, x[10], 9, 38016083);
    c = gg(c, d, a, b, x[15], 14, -660478335);
    b = gg(b, c, d, a, x[4], 20, -405537848);
    a = gg(a, b, c, d, x[9], 5, 568446438);
    d = gg(d, a, b, c, x[14], 9, -1019803690);
    c = gg(c, d, a, b, x[3], 14, -187363961);
    b = gg(b, c, d, a, x[8], 20, 1163531501);
    a = gg(a, b, c, d, x[13], 5, -1444681467);
    d = gg(d, a, b, c, x[2], 9, -51403784);
    c = gg(c, d, a, b, x[7], 14, 1735328473);
    b = gg(b, c, d, a, x[12], 20, -1926607734);

    // Round 3 (32..47)
    a = hh(a, b, c, d, x[5], 4, -378558);
    d = hh(d, a, b, c, x[8], 11, -2022574463);
    c = hh(c, d, a, b, x[11], 16, 1839030562);
    b = hh(b, c, d, a, x[14], 23, -35309556);
    a = hh(a, b, c, d, x[1], 4, -1530992060);
    d = hh(d, a, b, c, x[4], 11, 1272893353);
    c = hh(c, d, a, b, x[7], 16, -155497632);
    b = hh(b, c, d, a, x[10], 23, -1094730640);
    a = hh(a, b, c, d, x[13], 4, 681279174);
    d = hh(d, a, b, c, x[0], 11, -358537222);
    c = hh(c, d, a, b, x[3], 16, -722521979);
    b = hh(b, c, d, a, x[6], 23, 76029189);
    a = hh(a, b, c, d, x[9], 4, -640364487);
    d = hh(d, a, b, c, x[12], 11, -421815835);
    c = hh(c, d, a, b, x[15], 16, 530742520);
    b = hh(b, c, d, a, x[2], 23, -995338651);

    // Round 4 (48..63)
    a = ii(a, b, c, d, x[0], 6, -198630844);
    d = ii(d, a, b, c, x[7], 10, 1126891415);
    c = ii(c, d, a, b, x[14], 15, -1416354905);
    b = ii(b, c, d, a, x[5], 21, -57434055);
    a = ii(a, b, c, d, x[12], 6, 1700485571);
    d = ii(d, a, b, c, x[3], 10, -1894986606);
    c = ii(c, d, a, b, x[10], 15, -1051523);
    b = ii(b, c, d, a, x[1], 21, -2054922799);
    a = ii(a, b, c, d, x[8], 6, 1873313359);
    d = ii(d, a, b, c, x[15], 10, -30611744);
    c = ii(c, d, a, b, x[6], 15, -1560198380);
    b = ii(b, c, d, a, x[13], 21, 1309151649);
    a = ii(a, b, c, d, x[4], 6, -145523070);
    d = ii(d, a, b, c, x[11], 10, -1120210379);
    c = ii(c, d, a, b, x[2], 15, 718787259);
    b = ii(b, c, d, a, x[9], 21, -343485551);

    a = add32(a, olda);
    b = add32(b, oldb);
    c = add32(c, oldc);
    d = add32(d, oldd);
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setInt32(0, a, true);
  outView.setInt32(4, b, true);
  outView.setInt32(8, c, true);
  outView.setInt32(12, d, true);

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function padExtVersion(version = DEFAULT_PROTOCOL_VERSION): string {
  return version
    .split('.')
    .map((seg) => (seg.length === 1 ? `0${seg}` : seg))
    .join('');
}

export function computeExtSignature(
  encodedInput: string,
  timestampValue: number | string,
  version: string,
  hostname: string
): string {
  const ts9 = String(timestampValue).slice(0, 9);
  const paddedVer = padExtVersion(version);
  const payload = `${ts9}|${hostname}|${paddedVer}|${String(encodedInput)}`;
  return extCustomMd5(payload).slice(-8).toUpperCase();
}

export async function loadExtBridgeConfig(signal?: AbortSignal): Promise<ExtBridgeRuntimeConfig> {
  if (runtimeConfigCache) return runtimeConfigCache;
  if (runtimeConfigPromise) return runtimeConfigPromise;

  runtimeConfigPromise = (async () => {
    const resp = await fetch(getBridgeConfigEndpoint(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    const raw = await resp.text();
    if (!resp.ok) {
      throw new Error(`扩展音源配置加载失败 (HTTP ${resp.status})`);
    }
    let parsed: { origin?: string; apiOrigin?: string; cnOrigin?: string; version?: string };
    try {
      parsed = JSON.parse(raw) as {
        origin?: string;
        apiOrigin?: string;
        cnOrigin?: string;
        version?: string;
      };
    } catch {
      throw new Error('扩展音源配置返回格式异常');
    }
    const origin = (parsed.origin || '').trim().replace(/\/+$/, '');
    if (!origin) {
      throw new Error('扩展音源网关尚未配置 BRIDGE_UPSTREAM_ORIGIN');
    }
    const apiOrigin = (parsed.apiOrigin || '').trim().replace(/\/+$/, '') || origin;
    const cnOrigin = (parsed.cnOrigin || '').trim().replace(/\/+$/, '');
    const hostname = new URL(origin).hostname;
    const cnHostname = cnOrigin ? new URL(cnOrigin).hostname : '';
    const version = (parsed.version || DEFAULT_PROTOCOL_VERSION).trim() || DEFAULT_PROTOCOL_VERSION;
    const cfg: ExtBridgeRuntimeConfig = {
      origin,
      apiOrigin,
      cnOrigin,
      hostname,
      cnHostname,
      version,
    };
    runtimeConfigCache = cfg;
    return cfg;
  })();

  try {
    return await runtimeConfigPromise;
  } finally {
    runtimeConfigPromise = null;
  }
}

export async function openExtVerifyPage(): Promise<void> {
  const cfg = await loadExtBridgeConfig();
  window.open(`${cfg.origin}/`, '_blank', 'noopener,noreferrer');
}

function resolveTargetHost(
  runtimeCfg: ExtBridgeRuntimeConfig,
  provider: string
): { baseOrigin: string; hostname: string; useApiSubdomain: boolean } {
  if (isExtCnProvider(provider)) {
    if (!runtimeCfg.cnOrigin || !runtimeCfg.cnHostname) {
      throw new Error('国内扩展音源尚未配置 BRIDGE_CN_ORIGIN');
    }
    return {
      baseOrigin: runtimeCfg.cnOrigin,
      hostname: runtimeCfg.cnHostname,
      useApiSubdomain: false,
    };
  }
  const useApiSubdomain = shouldUseExtApiSubdomain(provider);
  return {
    baseOrigin: useApiSubdomain ? runtimeCfg.apiOrigin : runtimeCfg.origin,
    hostname: runtimeCfg.hostname,
    useApiSubdomain,
  };
}

async function getExtServerTimestampSec(
  baseOrigin: string,
  signal?: AbortSignal
): Promise<number> {
  const now = Date.now();
  const cached = serverTimeOffsetByOrigin.get(baseOrigin);
  if (cached && now - cached.syncedAt < 5 * 60 * 1000) {
    return Math.floor((now + cached.offsetMs) / 1000);
  }

  try {
    const raw = await bridgeFetchText(`${baseOrigin}/time`, {
      headers: {
        Accept: '*/*',
        Referer: `${baseOrigin}/`,
      },
      timeoutMs: 5000,
      signal,
      verifyUrl: `${baseOrigin}/`,
    });
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed > 1_000_000_000) {
      serverTimeOffsetByOrigin.set(baseOrigin, {
        offsetMs: parsed * 1000 - Date.now(),
        syncedAt: Date.now(),
      });
      return Math.floor(parsed);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if (
      err instanceof Error &&
      (err.name === 'BridgeNotInstalledError' || err.name === 'BridgeChallengeError')
    ) {
      throw err;
    }
  }

  return Math.floor(Date.now() / 1000);
}

async function fetchExtApi(
  baseOrigin: string,
  queryString: string,
  useApiSubdomain: boolean,
  signal?: AbortSignal
): Promise<string> {
  const url = `${baseOrigin}/api.php?${queryString}`;
  const headers: Record<string, string> = {
    Accept: 'application/json, text/javascript, */*; q=0.01',
  };
  if (!useApiSubdomain) {
    headers.Referer = `${baseOrigin}/`;
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }
  return bridgeFetchText(url, {
    headers,
    signal,
    verifyUrl: useApiSubdomain
      ? `${baseOrigin}/api.php?types=search&source=netease&name=%E6%99%B4%E5%A4%A9&count=1&pages=1`
      : `${baseOrigin}/`,
  });
}

function parseExtJson<T>(rawText: string): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('扩展音源返回空响应');
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`扩展音源返回非 JSON 内容: ${trimmed.slice(0, 120)}`);
  }
}

export function normalizeExtSong(raw: Record<string, unknown>, provider: ProviderId): Song {
  const id = raw.id !== undefined && raw.id !== null ? String(raw.id).trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  let artist = '';
  if (Array.isArray(raw.artist)) {
    artist = raw.artist
      .map((a) => (typeof a === 'string' ? a.trim() : String(a ?? '').trim()))
      .filter(Boolean)
      .join(' / ');
  } else if (typeof raw.artist === 'string') {
    artist = raw.artist.trim();
  }
  const album = typeof raw.album === 'string' ? raw.album.trim() : '';
  const picId =
    raw.pic_id !== undefined && raw.pic_id !== null ? String(raw.pic_id).trim() : '';
  const lyricId =
    raw.lyric_id !== undefined && raw.lyric_id !== null
      ? String(raw.lyric_id).trim()
      : id;
  const extSource =
    typeof raw.source === 'string' && raw.source.trim()
      ? raw.source.trim().toLowerCase()
      : getExtUpstreamSource(provider);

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
    lyrics: '',
    cover: '',
    duration: 0,
    flac: true,
    hq: true,
    extSource,
    picId: picId || undefined,
    lyricId: lyricId || undefined,
  };
}

export async function searchExtSongs(
  cfg: AppConfig,
  keyword: string,
  provider: ExtProviderId,
  page = 1,
  signal?: AbortSignal
): Promise<Song[]> {
  const runtimeCfg = await loadExtBridgeConfig(signal);
  const source = getExtUpstreamSource(provider);
  const { baseOrigin, hostname, useApiSubdomain } = resolveTargetHost(runtimeCfg, provider);
  const encodedName = extUrlEncode(keyword.trim());

  let qs: string;
  if (useApiSubdomain) {
    qs = `types=search&count=${cfg.searchLimit}&source=${encodeURIComponent(
      source
    )}&pages=${Math.max(1, page)}&name=${encodedName}`;
  } else {
    const tsSec = await getExtServerTimestampSec(baseOrigin, signal);
    const sig = computeExtSignature(encodedName, tsSec, runtimeCfg.version, hostname);
    qs = `types=search&count=${cfg.searchLimit}&source=${encodeURIComponent(
      source
    )}&pages=${Math.max(1, page)}&name=${encodedName}&s=${sig}`;
  }

  let text: string;
  try {
    text = await fetchExtApi(baseOrigin, qs, useApiSubdomain, signal);
  } catch (err) {
    if (err instanceof Error && err.message.includes('is not supported')) {
      throw new Error(`扩展音源暂不支持「${source}」，请切换其他音源`);
    }
    throw err;
  }

  const parsed = parseExtJson<unknown>(text);
  if (!Array.isArray(parsed)) {
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const errMsg = obj.error || obj.detail || obj.msg || obj.message;
      if (typeof errMsg === 'string' && errMsg.trim()) {
        throw new Error(errMsg.trim());
      }
    }
    return [];
  }

  return parsed
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, cfg.searchLimit)
    .map((item) => normalizeExtSong(item, provider))
    .filter((song) => Boolean(song.id));
}

export async function getExtPlayUrl(
  song: Song,
  quality: number,
  signal?: AbortSignal
): Promise<PlayUrlResult> {
  const runtimeCfg = await loadExtBridgeConfig(signal);
  const extSource = song.extSource || getExtUpstreamSource(song.source);
  const { baseOrigin, hostname, useApiSubdomain } = resolveTargetHost(runtimeCfg, song.source);
  const trackId = song.sourceId || song.id;
  if (!trackId) {
    throw new Error('扩展曲目缺少有效 ID');
  }

  const encodedId = extUrlEncode(trackId);
  let sigSuffix = '';
  if (!useApiSubdomain) {
    const tsSec = await getExtServerTimestampSec(baseOrigin, signal);
    const sig = computeExtSignature(encodedId, tsSec, runtimeCfg.version, hostname);
    sigSuffix = `&s=${sig}`;
  }
  const bitrates = mapQualityToExtBitrates(quality);
  let lastError: Error | null = null;

  for (const br of bitrates) {
    const qs = `types=url&id=${encodedId}&source=${encodeURIComponent(
      extSource
    )}&br=${br}${sigSuffix}`;

    try {
      const text = await fetchExtApi(baseOrigin, qs, useApiSubdomain, signal);
      const parsed = parseExtJson<{ url?: string; br?: number | string; size?: number | string }>(
        text
      );
      const rawAudioUrl = typeof parsed.url === 'string' ? parsed.url.trim() : '';
      const rawBr = Number(parsed.br);
      const sizeKbOrBytes = Number(parsed.size) || 0;
      // Some cached sources (e.g. ext_apple) return a relative path such as `cache/...m4a`.
      const resolvedAudioUrl = (() => {
        if (!rawAudioUrl) return '';
        try {
          const u = new URL(rawAudioUrl, `${baseOrigin}/`);
          if (u.pathname === '/' && !u.search) return '';
          return u.toString();
        } catch {
          return '';
        }
      })();
      if (resolvedAudioUrl && (rawBr > 0 || sizeKbOrBytes > 0)) {
        const grantedBr = rawBr > 0 ? rawBr : br;
        const fileSize =
          sizeKbOrBytes > 0 && sizeKbOrBytes < 100_000
            ? Math.round(sizeKbOrBytes * 1024)
            : Math.round(sizeKbOrBytes);

        return {
          url: upgradeToHttps(resolvedAudioUrl),
          quality: mapExtBitrateToQuality(grantedBr, quality),
          fileSize,
        };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (
        err instanceof Error &&
        (err.name === 'BridgeNotInstalledError' || err.name === 'BridgeChallengeError')
      ) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new Error('扩展音源未返回有效播放链接');
}

export async function getExtPicUrl(
  song: Song,
  size: 300 | 500 = 500,
  signal?: AbortSignal
): Promise<string> {
  if (!song.picId) return '';
  const extSource = song.extSource || getExtUpstreamSource(song.source);
  const cacheKey = `${extSource}:${song.picId}:${size}`;
  const cached = picUrlCache.get(cacheKey);
  if (cached) return cached;

  const runtimeCfg = await loadExtBridgeConfig(signal);
  const { baseOrigin, hostname, useApiSubdomain } = resolveTargetHost(runtimeCfg, song.source);
  const encodedPicId = extUrlEncode(song.picId);
  let sigSuffix = '';
  if (!useApiSubdomain) {
    const tsSec = await getExtServerTimestampSec(baseOrigin, signal);
    const sig = computeExtSignature(encodedPicId, tsSec, runtimeCfg.version, hostname);
    sigSuffix = `&s=${sig}`;
  }
  const qs = `types=pic&id=${encodedPicId}&source=${encodeURIComponent(
    extSource
  )}&size=${size}${sigSuffix}`;

  const text = await fetchExtApi(baseOrigin, qs, useApiSubdomain, signal);
  const parsed = parseExtJson<{ url?: string }>(text);
  const rawPicUrl = typeof parsed.url === 'string' ? parsed.url.trim() : '';
  const picUrl = (() => {
    if (!rawPicUrl) return '';
    try {
      return upgradeToHttps(new URL(rawPicUrl, `${baseOrigin}/`).toString());
    } catch {
      return upgradeToHttps(rawPicUrl);
    }
  })();
  if (picUrl) {
    picUrlCache.set(cacheKey, picUrl);
  }
  return picUrl;
}

export async function getExtLyric(song: Song, signal?: AbortSignal): Promise<string> {
  const lyricId = song.lyricId || song.sourceId || song.id;
  if (!lyricId) return '';
  const extSource = song.extSource || getExtUpstreamSource(song.source);

  const runtimeCfg = await loadExtBridgeConfig(signal);
  const { baseOrigin, hostname, useApiSubdomain } = resolveTargetHost(runtimeCfg, song.source);
  const encodedLyricId = extUrlEncode(lyricId);
  let sigSuffix = '';
  if (!useApiSubdomain) {
    const tsSec = await getExtServerTimestampSec(baseOrigin, signal);
    const sig = computeExtSignature(encodedLyricId, tsSec, runtimeCfg.version, hostname);
    sigSuffix = `&s=${sig}`;
  }
  const qs = `types=lyric&id=${encodedLyricId}&source=${encodeURIComponent(
    extSource
  )}${sigSuffix}`;

  const text = await fetchExtApi(baseOrigin, qs, useApiSubdomain, signal);
  const parsed = parseExtJson<{ lyric?: string; tlyric?: string }>(text);
  const main = typeof parsed.lyric === 'string' ? parsed.lyric.trim() : '';
  if (main) return main;
  const trans = typeof parsed.tlyric === 'string' ? parsed.tlyric.trim() : '';
  return trans;
}
