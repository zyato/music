import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { saveDownloadedFile, triggerBrowserDownload } from '../api/downloadDir';
import { downloadSongWithTags } from '../api/downloader';
import { enrichSong } from '../api/enrich';
import { classifyLyricsType, extractCreditsFromLyrics, fetchLyrics } from '../api/lyrics';
import { getPlayUrl, rankMatchingSongs, searchSongs, songIdentityKey } from '../api/musicClient';
import { loadConfig, saveConfig } from '../config/appConfig';
import type {
  AppConfig,
  DownloadProgress,
  LyricPrecision,
  ParsedLyricLine,
  PlayMode,
  ProviderId,
  QualityLevel,
  Song,
} from '../types/music';
import { parseLrc } from '../utils/lrcParser';

const QUEUE_STORAGE_KEY = 'music.queue.v1';
const CURRENT_INDEX_STORAGE_KEY = 'music.current-index.v1';
const VOLUME_STORAGE_KEY = 'music.volume.v1';
const DEFAULT_VOLUME = 0.85;

function loadSavedVolume(): { volume: number; muted: boolean } {
  if (typeof window === 'undefined') return { volume: DEFAULT_VOLUME, muted: false };
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return { volume: DEFAULT_VOLUME, muted: false };
    const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
    const vol =
      typeof parsed?.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : DEFAULT_VOLUME;
    const muted = typeof parsed?.muted === 'boolean' ? parsed.muted : vol === 0;
    return { volume: vol, muted };
  } catch {
    return { volume: DEFAULT_VOLUME, muted: false };
  }
}

interface PlayerContextValue {
  config: AppConfig;
  updateConfig: (next: AppConfig) => void;
  queue: Song[];
  currentIndex: number;
  currentSong: Song | null;
  grantedQuality: number;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  isSwitchingSource: boolean;
  trackError: string | null;
  getPreciseTime: () => number;
  duration: number;
  volume: number;
  muted: boolean;
  playMode: PlayMode;
  lyricsRaw: string;
  lyricsLines: ParsedLyricLine[];
  lyricsIsTimed: boolean;
  lyricsIsWordTimed: boolean;
  lyricsPrecision: LyricPrecision;
  isLyricsLoading: boolean;
  lyricOffset: number;
  adjustLyricOffset: (deltaSeconds: number) => void;
  resetLyricOffset: () => void;
  downloads: DownloadProgress[];
  downloadPromptSong: Song | null;
  playSong: (song: Song, replaceQueue?: boolean) => void;
  playQueue: (songs: Song[], startIndex?: number) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  togglePlay: () => void;
  seek: (seconds: number) => void;
  next: () => void;
  prev: () => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  cyclePlayMode: () => void;
  changeQuality: (q: QualityLevel) => void;
  searchSourceCandidates: (
    targetProvider: ProviderId,
    signal?: AbortSignal
  ) => Promise<{ candidates: Song[]; error?: string }>;
  replaceCurrentSong: (nextSong: Song) => Promise<void>;
  startDownload: (song: Song, quality?: QualityLevel) => void;
  completePendingDownloadSave: (songKey: string, fallbackToBrowser?: boolean) => Promise<void>;
  closeDownloadPrompt: () => void;
  dismissDownload: (songKey: string) => void;
}

interface PlayerTimeValue {
  currentTime: number;
  duration: number;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlayerTimeContext = createContext<PlayerTimeValue | null>(null);

function loadSavedQueue(): Song[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, 200) : [];
  } catch {
    return [];
  }
}

function loadSavedCurrentIndex(queueLength: number): number {
  if (typeof window === 'undefined' || queueLength <= 0) return -1;
  try {
    const raw = window.localStorage.getItem(CURRENT_INDEX_STORAGE_KEY);
    if (raw === null) return -1;
    const idx = Number.parseInt(raw, 10);
    return Number.isFinite(idx) && idx >= 0 && idx < queueLength ? idx : -1;
  } catch {
    return -1;
  }
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfigState] = useState<AppConfig>(() => loadConfig());
  const [downloadPromptSong, setDownloadPromptSong] = useState<Song | null>(null);
  const initialQueue = useMemo(() => loadSavedQueue(), []);
  const [queue, setQueue] = useState<Song[]>(initialQueue);
  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    loadSavedCurrentIndex(initialQueue.length)
  );
  const [grantedQuality, setGrantedQuality] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLoadingTrack, setIsLoadingTrack] = useState<boolean>(false);
  const [isSwitchingSource, setIsSwitchingSource] = useState<boolean>(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const initialVolState = useMemo(() => loadSavedVolume(), []);
  const [volume, setVolumeState] = useState<number>(initialVolState.volume);
  const [muted, setMuted] = useState<boolean>(initialVolState.muted);
  const [playMode, setPlayMode] = useState<PlayMode>(() => config.playMode || 'loop');

  const [lyricsRaw, setLyricsRaw] = useState<string>('');
  const [isLyricsLoading, setIsLyricsLoading] = useState<boolean>(false);
  const [lyricOffset, setLyricOffset] = useState<number>(0);
  const [downloadsMap, setDownloadsMap] = useState<Record<string, DownloadProgress>>({});
  const downloadsMapRef = useRef<Record<string, DownloadProgress>>(downloadsMap);
  downloadsMapRef.current = downloadsMap;
  const downloadAbortMapRef = useRef<Map<string, AbortController>>(new Map());

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadSeqRef = useRef<number>(0);
  const lastOffsetSongKeyRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const configRef = useRef<AppConfig>(config);
  const queueRef = useRef<Song[]>(queue);
  const currentIndexRef = useRef<number>(currentIndex);
  const playModeRef = useRef<PlayMode>(playMode);
  const volumeRef = useRef<number>(volume);
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : DEFAULT_VOLUME);

  configRef.current = config;
  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  playModeRef.current = playMode;
  volumeRef.current = volume;

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const parsedLyrics = useMemo(() => parseLrc(lyricsRaw), [lyricsRaw]);
  const lyricsPrecision = useMemo(() => classifyLyricsType(lyricsRaw), [lyricsRaw]);

  const updateConfig = useCallback((next: AppConfig) => {
    configRef.current = next;
    setConfigState(next);
    if (next.playMode && next.playMode !== playModeRef.current) {
      playModeRef.current = next.playMode;
      setPlayMode(next.playMode);
    }
    saveConfig(next);
  }, []);

  // Persist playback queue
  useEffect(() => {
    try {
      window.localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue.slice(0, 200)));
    } catch {
      // ignore storage errors
    }
  }, [queue]);

  // Persist current track index
  useEffect(() => {
    try {
      window.localStorage.setItem(CURRENT_INDEX_STORAGE_KEY, String(currentIndex));
    } catch {
      // ignore storage errors
    }
  }, [currentIndex]);

  // Persist volume & mute preference
  useEffect(() => {
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, JSON.stringify({ volume, muted }));
    } catch {
      // ignore storage errors
    }
  }, [volume, muted]);

  // Initialize single persistent Audio instance
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volume;
    audio.muted = muted;
    audioRef.current = audio;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onError = () => {
      setIsPlaying(false);
      setIsLoadingTrack(false);
      setTrackError('音频流加载失败，可能链接已过期或该音源暂不可用，请重试或切换音源。');
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('loadedmetadata', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('loadedmetadata', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, []);

  const loadAndPlayAtIndex = useCallback(
    async (
      targetSong: Song,
      indexInQueue: number,
      overrideQuality?: QualityLevel,
      resumeAtSeconds?: number
    ) => {
      const audio = audioRef.current;
      if (!audio) return;

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const seq = ++loadSeqRef.current;

      setIsLoadingTrack(true);
      setTrackError(null);
      const safeResume =
        typeof resumeAtSeconds === 'number' && Number.isFinite(resumeAtSeconds) && resumeAtSeconds > 1
          ? resumeAtSeconds
          : 0;
      setCurrentTime(safeResume);
      setDuration(targetSong.duration || 0);
      setGrantedQuality(0);
      setLyricsRaw(targetSong.lyrics || '');
      setIsLyricsLoading(true);

      const targetKey = songIdentityKey(targetSong);
      if (targetKey !== lastOffsetSongKeyRef.current) {
        lastOffsetSongKeyRef.current = targetKey;
        setLyricOffset(0);
      }

      audio.pause();
      audio.removeAttribute('src');
      audio.load();

      const cfg = configRef.current;
      const requestedQuality = overrideQuality ?? cfg.quality;

      // Kick off metadata + lyrics enrichment in parallel with GetPlayUrl so playback starts immediately.
      const enrichPromise = (async () => {
        try {
          const enriched = targetSong.enriched
            ? { ...targetSong }
            : await enrichSong(cfg, targetSong, ac.signal);
          const lrc = enriched.lyrics || (await fetchLyrics(cfg, enriched, ac.signal).catch(() => ''));
          if (seq !== loadSeqRef.current) return;

          if (lrc) {
            enriched.lyrics = lrc;
            const credits = extractCreditsFromLyrics(lrc);
            if (!enriched.lyricist && credits.lyricist) enriched.lyricist = credits.lyricist;
            if (!enriched.composer && credits.composer) enriched.composer = credits.composer;
            setLyricsRaw(lrc);
          }

          setQueue((prev) => {
            if (indexInQueue < 0 || indexInQueue >= prev.length) return prev;
            if (songIdentityKey(prev[indexInQueue]) !== songIdentityKey(targetSong)) return prev;
            const copy = [...prev];
            copy[indexInQueue] = enriched;
            return copy;
          });
        } catch {
          // Non-fatal; playback still proceeds
        } finally {
          if (seq === loadSeqRef.current) {
            setIsLyricsLoading(false);
          }
        }
      })();

      try {
        const playRes = await getPlayUrl(cfg, targetSong, requestedQuality, ac.signal);
        if (seq !== loadSeqRef.current) return;

        setGrantedQuality(playRes.quality);
        audio.src = playRes.url;
        if (safeResume > 0) {
          const applyResume = () => {
            if (seq !== loadSeqRef.current) return;
            const maxSeek =
              Number.isFinite(audio.duration) && audio.duration > 3
                ? audio.duration - 1.5
                : safeResume;
            if (safeResume < maxSeek) {
              audio.currentTime = safeResume;
              setCurrentTime(safeResume);
            }
          };
          audio.addEventListener('loadedmetadata', applyResume, { once: true });
        }
        audio.load();
        await audio.play();
        if (seq === loadSeqRef.current) {
          setIsLoadingTrack(false);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setIsLoadingTrack(false);
        setIsPlaying(false);
        setTrackError(err instanceof Error ? err.message : String(err));
      }

      void enrichPromise;
    },
    []
  );

  const next = useCallback(() => {
    const list = queueRef.current;
    if (list.length === 0) return;
    const mode = playModeRef.current;
    const cur = currentIndexRef.current;

    let nextIdx = cur + 1;
    if (mode === 'single') {
      nextIdx = Math.max(0, cur);
    } else if (mode === 'shuffle') {
      if (list.length === 1) nextIdx = 0;
      else {
        do {
          nextIdx = Math.floor(Math.random() * list.length);
        } while (nextIdx === cur);
      }
    } else if (nextIdx >= list.length) {
      if (mode === 'loop') nextIdx = 0;
      else return;
    }

    setCurrentIndex(nextIdx);
    void loadAndPlayAtIndex(list[nextIdx], nextIdx);
  }, [loadAndPlayAtIndex]);

  const prev = useCallback(() => {
    const list = queueRef.current;
    if (list.length === 0) return;
    const cur = currentIndexRef.current;
    const prevIdx = cur <= 0 ? list.length - 1 : cur - 1;
    setCurrentIndex(prevIdx);
    void loadAndPlayAtIndex(list[prevIdx], prevIdx);
  }, [loadAndPlayAtIndex]);

  // Bind audio `ended` event to `next`
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnded = () => {
      if (playModeRef.current === 'single') {
        audio.currentTime = 0;
        void audio.play();
      } else {
        next();
      }
    };
    audio.addEventListener('ended', onEnded);
    return () => audio.removeEventListener('ended', onEnded);
  }, [next]);

  // Sync MediaSession metadata for OS controls
  useEffect(() => {
    if (!currentSong || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentSong.name || '未知曲目',
        artist: currentSong.artist || '未知歌手',
        album: currentSong.album || '',
        artwork: currentSong.cover ? [{ src: currentSong.cover, sizes: '500x500', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => void audioRef.current?.play());
      navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', next);
    } catch {
      // Ignore MediaSession unsupported handlers
    }
  }, [currentSong, next, prev]);

  const playSong = useCallback(
    (song: Song, replaceQueue = false) => {
      if (replaceQueue) {
        setQueue([song]);
        setCurrentIndex(0);
        void loadAndPlayAtIndex(song, 0);
        return;
      }

      const key = songIdentityKey(song);
      const existingIdx = queueRef.current.findIndex((s) => songIdentityKey(s) === key);
      if (existingIdx >= 0) {
        setCurrentIndex(existingIdx);
        void loadAndPlayAtIndex(queueRef.current[existingIdx], existingIdx);
      } else {
        const nextQueue = [...queueRef.current, song];
        const nextIdx = nextQueue.length - 1;
        setQueue(nextQueue);
        setCurrentIndex(nextIdx);
        void loadAndPlayAtIndex(song, nextIdx);
      }
    },
    [loadAndPlayAtIndex]
  );

  const playQueue = useCallback(
    (songs: Song[], startIndex = 0) => {
      if (songs.length === 0) return;
      const safeIndex = Math.max(0, Math.min(startIndex, songs.length - 1));
      setQueue(songs);
      setCurrentIndex(safeIndex);
      void loadAndPlayAtIndex(songs[safeIndex], safeIndex);
    },
    [loadAndPlayAtIndex]
  );

  const addToQueue = useCallback((song: Song) => {
    const key = songIdentityKey(song);
    setQueue((prev) => {
      if (prev.some((s) => songIdentityKey(s) === key)) return prev;
      return [...prev, song];
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    if (index === currentIndexRef.current) {
      lastOffsetSongKeyRef.current = '';
      setLyricOffset(0);
    }
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const copy = [...prev];
      copy.splice(index, 1);
      return copy;
    });
    setCurrentIndex((prevIdx) => {
      if (index < prevIdx) return prevIdx - 1;
      if (index === prevIdx) {
        audioRef.current?.pause();
        return -1;
      }
      return prevIdx;
    });
  }, []);

  const clearQueue = useCallback(() => {
    abortRef.current?.abort();
    audioRef.current?.pause();
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLyricsRaw('');
    setLyricOffset(0);
    lastOffsetSongKeyRef.current = '';
    setTrackError(null);
  }, []);

  const adjustLyricOffset = useCallback((deltaSeconds: number) => {
    setLyricOffset((prev) => {
      const nextVal = Math.max(-30, Math.min(30, prev + deltaSeconds));
      return Math.round(nextVal * 10) / 10;
    });
  }, []);

  const resetLyricOffset = useCallback(() => {
    setLyricOffset(0);
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentSong) {
      if (queueRef.current.length > 0) {
        setCurrentIndex(0);
        void loadAndPlayAtIndex(queueRef.current[0], 0);
      }
      return;
    }
    if (audio.paused) {
      if (!audio.src) {
        void loadAndPlayAtIndex(currentSong, currentIndexRef.current);
      } else {
        void audio.play().catch(() => {});
      }
    } else {
      audio.pause();
    }
  }, [currentSong, loadAndPlayAtIndex]);

  const getPreciseTime = useCallback(() => {
    return audioRef.current?.currentTime ?? 0;
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(seconds, audio.duration || seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const setVolume = useCallback((vol: number) => {
    if (!Number.isFinite(vol)) return;
    const clamped = Math.round(Math.max(0, Math.min(1, vol)) * 100) / 100;
    if (clamped > 0) {
      lastNonZeroVolumeRef.current = clamped;
    }
    setVolumeState(clamped);
    setMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      if (prev || volumeRef.current === 0) {
        const restored = volumeRef.current > 0 ? volumeRef.current : lastNonZeroVolumeRef.current || DEFAULT_VOLUME;
        setVolumeState(restored);
        if (audioRef.current) {
          audioRef.current.volume = restored;
          audioRef.current.muted = false;
        }
        return false;
      }
      if (audioRef.current) {
        audioRef.current.muted = true;
      }
      return true;
    });
  }, []);

  const cyclePlayMode = useCallback(() => {
    const prev = playModeRef.current;
    const nextMode: PlayMode =
      prev === 'loop'
        ? 'single'
        : prev === 'single'
        ? 'shuffle'
        : prev === 'shuffle'
        ? 'sequence'
        : 'loop';
    playModeRef.current = nextMode;
    setPlayMode(nextMode);
    updateConfig({ ...configRef.current, playMode: nextMode });
  }, [updateConfig]);

  const changeQuality = useCallback(
    (q: QualityLevel) => {
      const nextCfg = { ...configRef.current, quality: q };
      updateConfig(nextCfg);
      const curIdx = currentIndexRef.current;
      const cur = curIdx >= 0 ? queueRef.current[curIdx] : null;
      if (cur) {
        const resumeTime = audioRef.current?.currentTime || 0;
        void loadAndPlayAtIndex(cur, curIdx, q, resumeTime);
      }
    },
    [loadAndPlayAtIndex, updateConfig]
  );

  const searchSourceCandidates = useCallback(
    async (
      targetProvider: ProviderId,
      signal?: AbortSignal
    ): Promise<{ candidates: Song[]; error?: string }> => {
      const curIdx = currentIndexRef.current;
      const cur = curIdx >= 0 ? queueRef.current[curIdx] : null;
      if (!cur) return { candidates: [] };

      const cfg = configRef.current;
      const query = [cur.name, cur.artist].filter(Boolean).join(' ').trim();
      if (!query) return { candidates: [] };

      try {
        const res = await searchSongs(cfg, query, [targetProvider], 1, signal);
        const col = res.byProvider[0];
        if (col?.error) {
          return { candidates: [], error: col.error };
        }
        return {
          candidates: rankMatchingSongs(cur, col?.songs || [], 5),
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        return {
          candidates: [],
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    []
  );

  const replaceCurrentSong = useCallback(
    async (nextSong: Song) => {
      const curIdx = currentIndexRef.current;
      const cur = curIdx >= 0 ? queueRef.current[curIdx] : null;
      if (!cur) return;

      const resumeTime = audioRef.current?.currentTime || 0;
      const cfg = configRef.current;

      setIsSwitchingSource(true);
      setTrackError(null);

      try {
        const mergedSong: Song = {
          ...nextSong,
          cover: nextSong.cover || cur.cover,
          lyrics: nextSong.lyrics || cur.lyrics,
        };

        setQueue((prev) => {
          if (curIdx < 0 || curIdx >= prev.length) return prev;
          const copy = [...prev];
          copy[curIdx] = mergedSong;
          return copy;
        });

        await loadAndPlayAtIndex(mergedSong, curIdx, cfg.quality, resumeTime);
      } finally {
        setIsSwitchingSource(false);
      }
    },
    [loadAndPlayAtIndex]
  );

  const completePendingDownloadSave = useCallback(
    async (songKey: string, fallbackToBrowser = false) => {
      const item = downloadsMapRef.current[songKey];
      const pending = item?.pendingSave;
      if (!item || !pending) return;

      if (fallbackToBrowser) {
        triggerBrowserDownload(pending.bytes, pending.filename, pending.mimeType);
        setDownloadsMap((prev) => ({
          ...prev,
          [songKey]: {
            ...item,
            stage: 'done',
            tagSummary: '已保存至浏览器默认下载',
            pendingSave: undefined,
          },
        }));
        return;
      }

      const mode = pending.reason === 'permission' ? 'directory' : 'file-manager';
      const outcome = await saveDownloadedFile(
        mode,
        pending.bytes,
        pending.filename,
        pending.mimeType,
        { fromUserGesture: true }
      );

      if (outcome.status === 'saved') {
        setDownloadsMap((prev) => ({
          ...prev,
          [songKey]: {
            ...item,
            stage: 'done',
            tagSummary: `已保存至${outcome.locationLabel}`,
            pendingSave: undefined,
          },
        }));
      } else if (outcome.status === 'cancelled') {
        setDownloadsMap((prev) => ({
          ...prev,
          [songKey]: {
            ...item,
            stage: 'awaiting_save',
            tagSummary: '已取消选择，可重新点击保存或直接下载',
          },
        }));
      }
    },
    []
  );

  const closeDownloadPrompt = useCallback(() => {
    setDownloadPromptSong(null);
  }, []);

  const startDownload = useCallback((song: Song, quality?: QualityLevel) => {
    if (quality === undefined) {
      setDownloadPromptSong(song);
      return;
    }
    const songKey = songIdentityKey(song);
    const prevAc = downloadAbortMapRef.current.get(songKey);
    if (prevAc) {
      prevAc.abort();
    }
    const ac = new AbortController();
    downloadAbortMapRef.current.set(songKey, ac);

    const cfg = configRef.current;
    void downloadSongWithTags(
      cfg,
      song,
      quality,
      (progress) => {
        if (ac.signal.aborted || downloadAbortMapRef.current.get(songKey) !== ac) {
          return;
        }
        setDownloadsMap((prev) => ({
          ...prev,
          [progress.songKey]: progress,
        }));
      },
      ac.signal
    )
      .catch(() => {
        // AbortError is intentionally ignored; other errors already emitted to downloadsMap
      })
      .finally(() => {
        if (downloadAbortMapRef.current.get(songKey) === ac) {
          downloadAbortMapRef.current.delete(songKey);
        }
      });
  }, []);

  const dismissDownload = useCallback((songKey: string) => {
    const ac = downloadAbortMapRef.current.get(songKey);
    if (ac) {
      downloadAbortMapRef.current.delete(songKey);
      ac.abort();
    }
    setDownloadsMap((prev) => {
      const copy = { ...prev };
      delete copy[songKey];
      return copy;
    });
  }, []);

  // Global keyboard shortcuts (Space / Left / Right / Up / Down) when focus is not in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seek((audioRef.current?.currentTime || 0) + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seek((audioRef.current?.currentTime || 0) - 5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        setVolume(volumeRef.current + 0.05);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        setVolume(volumeRef.current - 0.05);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seek, setVolume, togglePlay]);

  const downloads = useMemo(() => Object.values(downloadsMap), [downloadsMap]);

  const value: PlayerContextValue = useMemo(
    () => ({
      config,
      updateConfig,
      queue,
      currentIndex,
      currentSong,
      grantedQuality,
      isPlaying,
      isLoadingTrack,
      isSwitchingSource,
      trackError,
      getPreciseTime,
      duration,
      volume,
      muted,
      playMode,
      lyricsRaw,
      lyricsLines: parsedLyrics.lines,
      lyricsIsTimed: parsedLyrics.isTimed,
      lyricsIsWordTimed: parsedLyrics.isWordTimed,
      lyricsPrecision,
      isLyricsLoading,
      lyricOffset,
      adjustLyricOffset,
      resetLyricOffset,
      downloads,
      downloadPromptSong,
      playSong,
      playQueue,
      addToQueue,
      removeFromQueue,
      clearQueue,
      togglePlay,
      seek,
      next,
      prev,
      setVolume,
      toggleMute,
      cyclePlayMode,
      changeQuality,
      searchSourceCandidates,
      replaceCurrentSong,
      startDownload,
      completePendingDownloadSave,
      closeDownloadPrompt,
      dismissDownload,
    }),
    [
      config,
      updateConfig,
      queue,
      currentIndex,
      currentSong,
      grantedQuality,
      isPlaying,
      isLoadingTrack,
      isSwitchingSource,
      trackError,
      getPreciseTime,
      duration,
      volume,
      muted,
      playMode,
      lyricsRaw,
      parsedLyrics.lines,
      parsedLyrics.isTimed,
      parsedLyrics.isWordTimed,
      lyricsPrecision,
      isLyricsLoading,
      lyricOffset,
      adjustLyricOffset,
      resetLyricOffset,
      downloads,
      downloadPromptSong,
      playSong,
      playQueue,
      addToQueue,
      removeFromQueue,
      clearQueue,
      togglePlay,
      seek,
      next,
      prev,
      setVolume,
      toggleMute,
      cyclePlayMode,
      changeQuality,
      searchSourceCandidates,
      replaceCurrentSong,
      startDownload,
      completePendingDownloadSave,
      closeDownloadPrompt,
      dismissDownload,
    ]
  );

  const timeValue: PlayerTimeValue = useMemo(
    () => ({ currentTime, duration }),
    [currentTime, duration]
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={timeValue}>{children}</PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}

export function usePlayerTime(): PlayerTimeValue {
  const ctx = useContext(PlayerTimeContext);
  if (!ctx) throw new Error('usePlayerTime must be used within PlayerProvider');
  return ctx;
}
