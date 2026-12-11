import type {
  AppConfig,
  Artist,
  HomeFeedResult,
  PlayUrlResult,
  Playlist,
  ProviderId,
  ProviderSearchColumn,
  RankChart,
  Song,
} from '../types/music';
import { clampQualityForSource } from '../config/appConfig';
import { BridgeChallengeError, BridgeNotInstalledError } from './bridgeClient';
import { getExtPlayUrl, isExtProvider, searchExtSongs } from './extBridgeSource';
import { getTabosPlayUrl, isTabosProvider, searchTabosSongs } from './tabosSource';
import { getRpcEndpoint, upgradeToHttps } from './transport';

function anyToString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(Math.trunc(v));
  return String(v).trim();
}

function anyToInt(v: unknown): number {
  const s = anyToString(v);
  if (!s) return 0;
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
}

function firstNonEmpty(...vals: unknown[]): string {
  for (const v of vals) {
    const s = anyToString(v);
    if (s) return s;
  }
  return '';
}

export function normalizeSong(raw: Record<string, unknown>, fallbackSource = ''): Song {
  const musicId = firstNonEmpty(raw.music_id, raw.musicId);
  const rawId = anyToString(raw.id);
  const sourceId = firstNonEmpty(raw.sourceId, raw.source_id);
  const uniqueId = firstNonEmpty(raw.uniqueId, raw.unique_id);
  // GetCollectionDetailListById rows put row number in `id` and the real track hash in `music_id`.
  const id = musicId || rawId || sourceId || uniqueId;

  const sourceType = anyToInt(raw.sourceType ?? raw.source_type);
  let source = firstNonEmpty(raw.source, raw.provider, fallbackSource).toLowerCase();
  if (!source) {
    if (sourceType === 1) source = 'kuwo';
    else if (sourceType === 2) source = 'netease';
  }

  let cover = firstNonEmpty(raw.cover, raw.sourcePic, raw.source_pic, raw.pic);
  if (cover) {
    cover = upgradeToHttps(cover).replace('albumcover/120', 'albumcover/500');
  }

  const flac = Boolean(raw.flac || anyToInt(raw.flacType ?? raw.flac_type) !== 0);
  const hq = Boolean(raw.hq || raw.hasHq || anyToInt(raw.hqType ?? raw.hq_type) !== 0);

  return {
    id,
    uniqueId: uniqueId || (musicId && musicId.length >= 16 ? musicId : undefined),
    source,
    sourceId: sourceId || id,
    sourceType,
    name: firstNonEmpty(raw.name, raw.title),
    artist: firstNonEmpty(raw.artist, raw.performer),
    album: firstNonEmpty(raw.album),
    date: firstNonEmpty(raw.date, raw.releaseDate, raw.release_date),
    lyricist: firstNonEmpty(raw.lyricist),
    composer: firstNonEmpty(raw.composer),
    lyrics: firstNonEmpty(raw.lyrics, raw.lyric, raw.appLyric),
    cover,
    duration: anyToInt(raw.duration),
    flac,
    hq,
  };
}

export function normalizeArtist(raw: Record<string, unknown>, fallbackSource = ''): Artist {
  return {
    id: firstNonEmpty(raw.artistId, raw.id, raw.sourceId),
    name: firstNonEmpty(raw.name, raw.artist),
    source: firstNonEmpty(raw.source, raw.provider, fallbackSource).toLowerCase(),
    cover: upgradeToHttps(firstNonEmpty(raw.cover, raw.sourcePic, raw.pic, raw.avatar)),
    songCount: anyToInt(raw.songCount ?? raw.musicNum),
    albumCount: anyToInt(raw.albumCount ?? raw.albumNum),
  };
}

export function normalizePlaylist(raw: Record<string, unknown>): Playlist {
  return {
    id: anyToInt(raw.collectionId ?? raw.id),
    name: firstNonEmpty(raw.name),
    description: firstNonEmpty(raw.description, raw.desc),
    cover: upgradeToHttps(firstNonEmpty(raw.cover, raw.sourcePic, raw.pic)),
    total: anyToInt(raw.total ?? raw.songCount ?? raw.musicCount),
    tag: firstNonEmpty(raw.tag) || undefined,
  };
}

export function sanitizeChartTitle(rawName: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '热门榜单';

  const parts = trimmed
    .split(/\s*[·•]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const platformToken = parts[parts.length - 1];
    let title = parts.slice(0, -1).join(' · ');
    if (platformToken.length >= 2) {
      title = title.split(platformToken).join('');
    }
    const cleaned = title.replace(/\s{2,}/g, ' ').trim();
    if (cleaned) return cleaned;
  }

  return trimmed;
}

export function normalizeChart(raw: Record<string, unknown>): RankChart | null {
  const source = firstNonEmpty(raw.source, raw.provider).toLowerCase() || 'kuwo';
  const sourceId = firstNonEmpty(raw.sourceId, raw.source_id);
  const id = firstNonEmpty(raw.id, raw.playlist_id, sourceId ? `${source}:${sourceId}` : '');
  if (!id) return null;

  return {
    id,
    name: sanitizeChartTitle(firstNonEmpty(raw.name, raw.title)),
    cover: upgradeToHttps(firstNonEmpty(raw.cover, raw.pic, raw.sourcePic)),
    source,
    sourceId: sourceId || (id.includes(':') ? id.split(':').slice(1).join(':') : id),
  };
}

export function songIdentityKey(song: Pick<Song, 'source' | 'id' | 'sourceId'>): string {
  return `${song.source || 'unknown'}:${song.id || song.sourceId}`;
}

export function deduplicateSongs(songs: Song[]): Song[] {
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const s of songs) {
    const key = `${s.source}\0${s.id}`;
    if (!s.id || !seen.has(key)) {
      out.push(s);
      if (s.id) seen.add(key);
    }
  }
  return out;
}

export async function requestGatewayEvent<T = Record<string, unknown>>(
  _cfg: AppConfig,
  event: string,
  params: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const resp = await fetch(getRpcEndpoint(), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ event, params }),
    signal,
  });

  const rawText = await resp.text();
  if (!resp.ok) {
    throw new Error(`API HTTP ${resp.status}: ${rawText.slice(0, 180).trim()}`);
  }

  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const resCode = typeof parsed.resCode === 'number' ? parsed.resCode : 0;
  if (resCode !== 0) {
    throw new Error(`接口 ${event} 失败 (resCode=${resCode}): ${String(parsed.resMsg || '未知错误')}`);
  }
  return parsed as T;
}

export async function searchSongs(
  cfg: AppConfig,
  keyword: string,
  providers: ProviderId[],
  page = 1,
  signal?: AbortSignal
): Promise<{ songs: Song[]; byProvider: ProviderSearchColumn[]; warnings: string[] }> {
  const trimmed = keyword.trim();
  if (!trimmed) return { songs: [], byProvider: [], warnings: [] };
  const targetProviders = providers.length > 0 ? providers : cfg.defaultProviders;

  const settled = await Promise.all(
    targetProviders.map(async (provider) => {
      try {
        if (isExtProvider(provider)) {
          const extSongs = await searchExtSongs(cfg, trimmed, provider, page, signal);
          return {
            provider,
            songs: deduplicateSongs(extSongs),
            error: null as Error | null,
          };
        }
        if (isTabosProvider(provider)) {
          const tabosSongs = await searchTabosSongs(cfg, trimmed, provider, page, signal);
          return {
            provider,
            songs: deduplicateSongs(tabosSongs),
            error: null as Error | null,
          };
        }
        const res = await requestGatewayEvent<{ musicList?: Record<string, unknown>[] }>(
          cfg,
          'Search',
          {
            key: trimmed,
            page,
            pageSize: cfg.searchLimit,
            searchType: 1,
            provider,
          },
          signal
        );
        const list = Array.isArray(res.musicList) ? res.musicList : [];
        const sliced = deduplicateSongs(
          list.slice(0, cfg.searchLimit).map((item) => normalizeSong(item, provider))
        );
        return { provider, songs: sliced, error: null as Error | null };
      } catch (err) {
        return {
          provider,
          songs: [] as Song[],
          error: err instanceof Error ? err : new Error(String(err)),
        };
      }
    })
  );

  const all: Song[] = [];
  const byProvider: ProviderSearchColumn[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < settled.length; i++) {
    const r = settled[i];
    if (r.error) {
      if (r.error.name === 'AbortError') throw r.error;
      const challengeUrl =
        r.error instanceof BridgeChallengeError ? r.error.verifyUrl : undefined;
      const bridgeMissing = r.error instanceof BridgeNotInstalledError;
      byProvider.push({
        provider: r.provider,
        songs: [],
        error: r.error.message,
        challengeUrl,
        bridgeMissing,
      });
      warnings.push(`${r.provider}: ${r.error.message}`);
    } else {
      byProvider.push({
        provider: r.provider,
        songs: r.songs,
      });
      all.push(...r.songs);
    }
  }

  return { songs: deduplicateSongs(all), byProvider, warnings };
}

export async function searchArtists(
  cfg: AppConfig,
  keyword: string,
  providers: ProviderId[],
  page = 1,
  signal?: AbortSignal
): Promise<{ artists: Artist[]; warnings: string[] }> {
  const trimmed = keyword.trim();
  if (!trimmed) return { artists: [], warnings: [] };
  const valid = providers.filter((p) => p === 'kuwo' || p === 'netease');
  const targetProviders: ProviderId[] = valid.length > 0 ? valid : ['kuwo', 'netease'];

  const settled = await Promise.all(
    targetProviders.map(async (provider) => {
      try {
        const res = await requestGatewayEvent<{ artistList?: Record<string, unknown>[] }>(
          cfg,
          'Search',
          {
            key: trimmed,
            page,
            pageSize: cfg.searchLimit,
            searchType: 3,
            provider,
          },
          signal
        );
        const list = Array.isArray(res.artistList) ? res.artistList : [];
        return {
          artists: list.slice(0, cfg.searchLimit).map((item) => normalizeArtist(item, provider)),
          error: null as Error | null,
        };
      } catch (err) {
        return { artists: [] as Artist[], error: err instanceof Error ? err : new Error(String(err)) };
      }
    })
  );

  const seen = new Set<string>();
  const all: Artist[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < settled.length; i++) {
    const r = settled[i];
    if (r.error) {
      if (r.error.name === 'AbortError') throw r.error;
      warnings.push(`${targetProviders[i]}: ${r.error.message}`);
      continue;
    }
    for (const a of r.artists) {
      const key = `${a.source}\0${a.id}`;
      if (!a.id || !seen.has(key)) {
        all.push(a);
        if (a.id) seen.add(key);
      }
    }
  }

  if (all.length === 0 && warnings.length > 0) {
    throw new Error(`歌手搜索失败: ${warnings.join('; ')}`);
  }
  return { artists: all, warnings };
}

export async function getArtistSongs(
  cfg: AppConfig,
  artist: Artist,
  page = 1,
  signal?: AbortSignal
): Promise<Song[]> {
  const res = await requestGatewayEvent<{ musicList?: Record<string, unknown>[] }>(
    cfg,
    'GetArtistSongs',
    {
      source: artist.source,
      artistId: artist.id,
      name: artist.name,
      page: Math.max(1, page),
    },
    signal
  );
  const list = Array.isArray(res.musicList) ? res.musicList : [];
  return deduplicateSongs(list.map((item) => normalizeSong(item, artist.source)));
}

export async function searchPlaylists(
  cfg: AppConfig,
  keyword: string,
  page = 1,
  signal?: AbortSignal
): Promise<Playlist[]> {
  const res = await requestGatewayEvent<{ collectionShareList?: Record<string, unknown>[] }>(
    cfg,
    'GetCollectionShareList',
    {
      name: keyword.trim(),
      page: Math.max(1, page),
      pageSize: cfg.searchLimit,
    },
    signal
  );
  const list = Array.isArray(res.collectionShareList) ? res.collectionShareList : [];
  return list.slice(0, cfg.searchLimit).map((item) => normalizePlaylist(item));
}

export async function getSongById(
  cfg: AppConfig,
  songId: string,
  signal?: AbortSignal
): Promise<Song | null> {
  if (!songId) return null;
  const res = await requestGatewayEvent<Record<string, unknown>>(
    cfg,
    'GetSong',
    { id: songId },
    signal
  );
  const inner =
    res.song && typeof res.song === 'object' ? (res.song as Record<string, unknown>) : res;
  const normalized = normalizeSong(inner);
  if (!normalized.id) {
    normalized.id = songId;
  }
  if (!normalized.name && !normalized.artist) {
    return null;
  }
  return normalized;
}

/**
 * Fetches playlist tracks via GetCollectionDetailListById.
 * Live API returns lightweight detailList rows (`music_id` without title/artist), so we hydrate
 * missing metadata in bounded parallel batches via GetSong and report incremental progress.
 */
export async function getPlaylistSongs(
  cfg: AppConfig,
  collectionId: number,
  signal?: AbortSignal,
  onProgress?: (songs: Song[], hydratedCount: number, totalCount: number) => void
): Promise<Song[]> {
  const res = await requestGatewayEvent<{ detailList?: Record<string, unknown>[] }>(
    cfg,
    'GetCollectionDetailListById',
    {
      collectionId,
      ignoreUser: true,
    },
    signal
  );
  const rawList = Array.isArray(res.detailList) ? res.detailList : [];
  const songs = deduplicateSongs(rawList.map((item) => normalizeSong(item)));

  const needsHydration = songs
    .map((song, idx) => ({ song, idx }))
    .filter(({ song }) => !song.name && Boolean(song.id));

  if (needsHydration.length === 0) {
    return songs;
  }

  const working = [...songs];
  onProgress?.(working.slice(), 0, needsHydration.length);

  let hydrated = 0;
  const concurrency = 5;
  let cursor = 0;

  async function worker() {
    while (cursor < needsHydration.length) {
      if (signal?.aborted) return;
      const item = needsHydration[cursor++];
      try {
        const fetched = await getSongById(cfg, item.song.id, signal);
        if (fetched) {
          working[item.idx] = {
            ...item.song,
            ...fetched,
            id: item.song.id,
            uniqueId: item.song.uniqueId || item.song.id,
          };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Keep placeholder entry on per-track fetch failure.
      } finally {
        hydrated++;
        if (hydrated % 3 === 0 || hydrated === needsHydration.length) {
          onProgress?.(working.slice(), hydrated, needsHydration.length);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, needsHydration.length) }, worker));
  return working;
}

export async function getPlayUrl(
  cfg: AppConfig,
  song: Song,
  quality: number,
  signal?: AbortSignal
): Promise<PlayUrlResult> {
  if (song.id.startsWith('local_')) {
    throw new Error(`本地曲目 ${song.id} 不包含远程播放直链`);
  }
  const safeQuality = clampQualityForSource(song.source, quality);
  if (isExtProvider(song.source)) {
    return getExtPlayUrl(song, safeQuality, signal);
  }
  if (isTabosProvider(song.source)) {
    return getTabosPlayUrl(song, safeQuality, signal);
  }
  const res = await requestGatewayEvent<Record<string, unknown>>(
    cfg,
    'GetPlayUrl',
    {
      id: song.id,
      title: song.name,
      album: song.album,
      artist: song.artist,
      sourceId: song.sourceId,
      sourceType: song.sourceType,
      refresh_origin: false,
      q: safeQuality,
    },
    signal
  );

  const playUrl = firstNonEmpty(res.playUrl, res.vipPlayUrl);
  if (!playUrl) {
    throw new Error('接口未返回有效的播放直链（该音源可能暂不可用）');
  }

  const grantedQuality = anyToInt(res.quality) || anyToInt(res.qualityType) || safeQuality;
  const fileSize = anyToInt(res.fileSize);

  return {
    url: upgradeToHttps(playUrl),
    vipPlayUrl: firstNonEmpty(res.vipPlayUrl) || undefined,
    quality: grantedQuality,
    fileSize,
  };
}

export async function getGatewayLyric(
  cfg: AppConfig,
  songId: string,
  signal?: AbortSignal
): Promise<string> {
  if (!songId) return '';
  const res = await requestGatewayEvent<{ lyric?: string }>(cfg, 'GetLyric', { id: songId }, signal);
  return typeof res.lyric === 'string' ? res.lyric : '';
}

export async function getHomeFeed(
  cfg: AppConfig,
  signal?: AbortSignal
): Promise<HomeFeedResult> {
  const res = await requestGatewayEvent<{
    charts?: Record<string, unknown>[];
    topSongs?: Record<string, unknown>[];
  }>(cfg, 'GetHomeFeed', {}, signal);

  const rawCharts = Array.isArray(res.charts) ? res.charts : [];
  const seenChartIds = new Set<string>();
  const charts: RankChart[] = [];
  for (const item of rawCharts) {
    if (!item || typeof item !== 'object') continue;
    const normalized = normalizeChart(item);
    if (normalized && !seenChartIds.has(normalized.id)) {
      seenChartIds.add(normalized.id);
      charts.push(normalized);
    }
  }

  const rawTopSongs = Array.isArray(res.topSongs) ? res.topSongs : [];
  const topSongs = deduplicateSongs(
    rawTopSongs
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => normalizeSong(item))
  );

  return { charts, topSongs };
}

export async function getChartSongs(
  cfg: AppConfig,
  chartId: string,
  limit = 50,
  signal?: AbortSignal
): Promise<Song[]> {
  const trimmedId = chartId.trim();
  if (!trimmedId) return [];

  const safeLimit = Math.max(10, Math.min(100, Math.trunc(limit) || 50));
  const fallbackSource = trimmedId.includes(':') ? trimmedId.split(':')[0].toLowerCase() : 'kuwo';

  const res = await requestGatewayEvent<{
    songs?: Record<string, unknown>[];
    musicList?: Record<string, unknown>[];
    topList?: Record<string, unknown>[];
  }>(
    cfg,
    'GetTopListById',
    {
      id: trimmedId,
      page: 1,
      limit: safeLimit,
    },
    signal
  );

  const rawList = Array.isArray(res.songs)
    ? res.songs
    : Array.isArray(res.musicList)
    ? res.musicList
    : Array.isArray(res.topList)
    ? res.topList
    : [];

  return deduplicateSongs(
    rawList
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => normalizeSong(item, fallbackSource))
  );
}

function normalizeMatchText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/[\s\-_·.,，。'"`!?！？/\\|&]+/g, '')
    .trim();
}

function splitArtistTokens(artist: string): string[] {
  return (artist || '')
    .toLowerCase()
    .split(/[/,&、，]+/)
    .map((s) => s.replace(/\s+/g, '').trim())
    .filter(Boolean);
}

const VARIANT_KEYWORDS = ['伴奏', 'instrumental', 'karaoke', 'dj', 'remix', 'live', '翻唱', 'cover'];

export function rankMatchingSongs(
  target: Pick<Song, 'name' | 'artist' | 'duration'>,
  candidates: Song[],
  limit = 5
): Song[] {
  if (candidates.length === 0 || limit <= 0) return [];

  const targetNameRaw = (target.name || '').toLowerCase();
  const targetNameNorm = normalizeMatchText(target.name);
  const targetArtistNorm = normalizeMatchText(target.artist);
  const targetArtists = splitArtistTokens(target.artist);

  const scored = candidates.map((cand, i) => {
    let score = 0;

    const candNameRaw = (cand.name || '').toLowerCase();
    const candNameNorm = normalizeMatchText(cand.name);
    const candArtistNorm = normalizeMatchText(cand.artist);
    const candArtists = splitArtistTokens(cand.artist);

    if (targetNameNorm && candNameNorm) {
      if (candNameNorm === targetNameNorm) {
        score += 100;
      } else if (candNameNorm.includes(targetNameNorm) || targetNameNorm.includes(candNameNorm)) {
        score += 60;
      }
    }

    if (targetArtistNorm && candArtistNorm) {
      if (candArtistNorm === targetArtistNorm) {
        score += 65;
      } else if (
        candArtistNorm.includes(targetArtistNorm) ||
        targetArtistNorm.includes(candArtistNorm)
      ) {
        score += 45;
      } else if (
        targetArtists.length > 0 &&
        candArtists.some((ca) =>
          targetArtists.some((ta) => ca === ta || ca.includes(ta) || ta.includes(ca))
        )
      ) {
        score += 35;
      }
    }

    for (const kw of VARIANT_KEYWORDS) {
      if (candNameRaw.includes(kw) && !targetNameRaw.includes(kw)) {
        score -= 30;
      }
    }

    if (target.duration > 0 && cand.duration > 0) {
      const diff = Math.abs(target.duration - cand.duration);
      if (diff <= 3) score += 25;
      else if (diff <= 10) score += 10;
      else if (diff > 45) score -= 15;
    }

    // Mild tie-breaker favoring earlier upstream search rank
    score -= i * 0.5;

    return { cand, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.cand);
}

export function pickBestMatchingSong(
  target: Pick<Song, 'name' | 'artist' | 'duration'>,
  candidates: Song[]
): Song | null {
  return rankMatchingSongs(target, candidates, 1)[0] ?? null;
}
