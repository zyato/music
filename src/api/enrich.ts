import type { AppConfig, Song } from '../types/music';
import { getExtPicUrl, isExtProvider } from './extBridgeSource';
import { isTabosProvider } from './tabosSource';
import { apiFetch, upgradeToHttps } from './transport';
import { getSongById } from './musicClient';

const KUWO_H5_BASE = 'https://m.kuwo.cn';
const NETEASE_BASE = 'https://music.163.com';

export function resolveOfficialSource(song: Pick<Song, 'source' | 'sourceType'>): {
  officialSource: string;
  mappedFromEs: boolean;
} {
  const src = (song.source || '').trim().toLowerCase();
  if (src === 'kuwo' || src === 'netease') {
    return { officialSource: src, mappedFromEs: false };
  }
  if (src === 'es' || src === '') {
    if (song.sourceType === 1) return { officialSource: 'kuwo', mappedFromEs: src === 'es' };
    if (song.sourceType === 2) return { officialSource: 'netease', mappedFromEs: src === 'es' };
  }
  return { officialSource: src, mappedFromEs: false };
}

export function formatNeteaseCoverUrl(rawUrl: string): string {
  const u = upgradeToHttps(rawUrl);
  if (!u || u.includes('param=')) return u;
  return u.includes('?') ? `${u}&param=500y500` : `${u}?param=500y500`;
}

function unescapeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function isMetadataComplete(s: Song): boolean {
  return Boolean(s.name && s.artist && s.album && s.date && s.cover && s.duration > 0);
}

function applyOfficialSong(base: Song, official: Partial<Song>): Song {
  return {
    ...base,
    name: official.name || base.name,
    artist: official.artist || base.artist,
    album: official.album || base.album,
    date: official.date || base.date,
    lyricist: official.lyricist || base.lyricist,
    composer: official.composer || base.composer,
    lyrics: official.lyrics || base.lyrics,
    cover: official.cover || base.cover,
    duration: official.duration && official.duration > 0 ? official.duration : base.duration,
    flac: base.flac || Boolean(official.flac),
    hq: base.hq || Boolean(official.hq),
    enriched: true,
  };
}

function mergeFallbackSong(base: Song, patch: Song): Song {
  return {
    ...base,
    id: base.id || patch.id,
    uniqueId: base.uniqueId || patch.uniqueId,
    source: base.source || patch.source,
    sourceId: base.sourceId || patch.sourceId,
    sourceType: base.sourceType || patch.sourceType,
    name: base.name || patch.name,
    artist: base.artist || patch.artist,
    album: base.album || patch.album,
    date: base.date || patch.date,
    lyricist: base.lyricist || patch.lyricist,
    composer: base.composer || patch.composer,
    lyrics: base.lyrics || patch.lyrics,
    cover: base.cover || patch.cover,
    duration: base.duration > 0 ? base.duration : patch.duration,
    flac: base.flac || patch.flac,
    hq: base.hq || patch.hq,
    enriched: true,
  };
}

export async function fetchKuwoSongInfo(
  cfg: AppConfig,
  mid: string,
  signal?: AbortSignal
): Promise<Partial<Song>> {
  const endpoint = `${KUWO_H5_BASE}/newh5app/wapi/api/www/music/musicInfo?mid=${encodeURIComponent(mid)}`;
  // Measured live: m.kuwo.cn returns Access-Control-Allow-Origin: *
  const resp = await apiFetch(endpoint, cfg, {
    directCorsAllowed: true,
    signal,
  });
  if (!resp.ok) {
    throw new Error(`kuwo musicInfo HTTP ${resp.status}`);
  }
  const payload = (await resp.json()) as {
    data?: {
      name?: string;
      artist?: string;
      album?: string;
      releaseDate?: string;
      albumpic?: string;
      pic?: string;
      pic120?: string;
      duration?: number;
      hasLossless?: boolean;
    };
  };
  const d = payload.data;
  if (!d) throw new Error('kuwo musicInfo empty data');

  let cover = upgradeToHttps(d.albumpic || d.pic || d.pic120 || '');
  cover = cover.replace('albumcover/120', 'albumcover/500');

  return {
    source: 'kuwo',
    sourceId: mid,
    name: d.name ? unescapeHtmlEntities(d.name) : '',
    artist: d.artist ? unescapeHtmlEntities(d.artist) : '',
    album: d.album ? unescapeHtmlEntities(d.album) : '',
    date: (d.releaseDate || '').trim(),
    cover,
    duration: typeof d.duration === 'number' ? d.duration : 0,
    flac: Boolean(d.hasLossless),
  };
}

function formatCstDate(ms: number): string {
  if (!ms || ms <= 0) return '';
  const shifted = new Date(ms + 8 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchNeteaseSongInfo(
  cfg: AppConfig,
  sourceId: string,
  signal?: AbortSignal
): Promise<Partial<Song>> {
  const escaped = encodeURIComponent(sourceId);
  const endpoint = `${NETEASE_BASE}/api/song/detail?id=${escaped}&ids=[${escaped}]`;
  const resp = await apiFetch(endpoint, cfg, { signal });
  if (!resp.ok) {
    throw new Error(`netease detail HTTP ${resp.status}`);
  }
  const payload = (await resp.json()) as {
    songs?: Array<{
      name?: string;
      dt?: number;
      duration?: number;
      artists?: Array<{ name?: string }>;
      ar?: Array<{ name?: string }>;
      album?: { name?: string; picUrl?: string; publishTime?: number };
      al?: { name?: string; picUrl?: string; publishTime?: number };
    }>;
  };
  const s = payload.songs?.[0];
  if (!s) throw new Error('netease empty songs');

  const artists = (s.artists?.length ? s.artists : s.ar || [])
    .map((a) => (a.name || '').trim())
    .filter(Boolean);
  const album = (s.al?.name || s.album?.name || '').trim();
  const cover = formatNeteaseCoverUrl(s.al?.picUrl || s.album?.picUrl || '');
  const pubMs = s.album?.publishTime || s.al?.publishTime || 0;
  const durMs = s.dt || s.duration || 0;

  return {
    source: 'netease',
    sourceId,
    name: (s.name || '').trim(),
    artist: artists.join('/'),
    album,
    date: formatCstDate(pubMs),
    cover,
    duration: Math.floor(durMs / 1000),
  };
}

export async function enrichSong(
  cfg: AppConfig,
  song: Song,
  signal?: AbortSignal
): Promise<Song> {
  let result = { ...song };

  if (isExtProvider(result.source)) {
    if (!result.cover && result.picId) {
      try {
        const picUrl = await getExtPicUrl(result, 500, signal);
        if (picUrl) {
          result = { ...result, cover: picUrl };
        }
      } catch {
        // Keep best-effort metadata if cover lookup fails
      }
    }
    return { ...result, enriched: true };
  }

  if (isTabosProvider(result.source)) {
    return { ...result, enriched: true };
  }

  const sourceId = result.sourceId || result.id;
  const { officialSource } = resolveOfficialSource(result);

  if (sourceId) {
    if (officialSource === 'kuwo') {
      try {
        const official = await fetchKuwoSongInfo(cfg, sourceId, signal);
        result = applyOfficialSong(result, official);
        if (isMetadataComplete(result)) return result;
      } catch {
        // Fallback below
      }
    } else if (officialSource === 'netease') {
      try {
        const official = await fetchNeteaseSongInfo(cfg, sourceId, signal);
        result = applyOfficialSong(result, official);
        if (isMetadataComplete(result)) return result;
      } catch {
        // Fallback below
      }
    }
  }

  if (isMetadataComplete(result)) return { ...result, enriched: true };

  const lookupId = result.uniqueId || result.id;
  if (lookupId) {
    try {
      const fetched = await getSongById(cfg, lookupId, signal);
      if (fetched) {
        result = mergeFallbackSong(result, fetched);
      }
    } catch {
      // Keep best-effort metadata
    }
  }
  return { ...result, enriched: true };
}
