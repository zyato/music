import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Disc3,
  ListMusic,
  Loader2,
  Music2,
  Play,
  Search,
  Settings,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { CorsBlockedError } from './api/transport';
import {
  getArtistSongs,
  getPlaylistSongs,
  searchArtists,
  searchPlaylists,
  searchSongs,
} from './api/musicClient';
import { CoverImage } from './components/CoverImage';
import { DownloadsToast } from './components/DownloadsToast';
import { NowPlayingView } from './components/NowPlayingView';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SettingsModal } from './components/SettingsModal';
import { TrackList } from './components/TrackList';
import { ALL_PROVIDERS, ARTIST_PROVIDERS } from './config/appConfig';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import type { Artist, Playlist, ProviderId, SearchType, Song } from './types/music';
import { getProviderMeta } from './utils/format';

const HISTORY_KEY = 'music.search-history.v1';

const DISCOVERY_CARDS: {
  title: string;
  subtitle: string;
  keyword: string;
  mode: SearchType;
  gradient: string;
}[] = [
  {
    title: '经典华语金曲',
    subtitle: '那些单曲循环的旋律',
    keyword: '晴天',
    mode: 'song',
    gradient: 'from-orange-500/25 via-rose-500/15 to-transparent',
  },
  {
    title: '热门歌手作品',
    subtitle: '按歌手浏览全部曲目',
    keyword: '周杰伦',
    mode: 'artist',
    gradient: 'from-violet-500/25 via-fuchsia-500/15 to-transparent',
  },
  {
    title: '精选共享歌单',
    subtitle: '一键播放整张歌单',
    keyword: '华语经典',
    mode: 'playlist',
    gradient: 'from-sky-500/25 via-cyan-500/15 to-transparent',
  },
];

const QUICK_TAGS = ['晴天', '稻香', '青花瓷', '夜曲', '可惜不是你', '周杰伦', '陈奕迅', '林俊杰'];

function loadHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

const MainShell: React.FC = () => {
  const { config, currentSong, isPlaying, playQueue } = usePlayer();

  const [searchType, setSearchType] = useState<SearchType>('song');
  const [selectedProviders, setSelectedProviders] = useState<ProviderId[]>(
    () => config.defaultProviders
  );
  const [keyword, setKeyword] = useState('');
  const [submittedKeyword, setSubmittedKeyword] = useState('');
  const [history, setHistory] = useState<string[]>(() => loadHistory());

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCorsError, setIsCorsError] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [page, setPage] = useState(1);
  const [songs, setSongs] = useState<Song[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);

  // Drill-down views
  const [activeArtist, setActiveArtist] = useState<Artist | null>(null);
  const [artistSongs, setArtistSongs] = useState<Song[]>([]);
  const [artistPage, setArtistPage] = useState(1);

  const [activePlaylist, setActivePlaylist] = useState<Playlist | null>(null);
  const [playlistSongs, setPlaylistSongs] = useState<Song[]>([]);
  const [hydrationProgress, setHydrationProgress] = useState<{ done: number; total: number } | null>(
    null
  );

  // Overlays
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const pushHistory = useCallback((kw: string) => {
    const trimmed = kw.trim();
    if (!trimmed) return;
    setHistory((prev) => {
      const next = [trimmed, ...prev.filter((item) => item !== trimmed)].slice(0, 12);
      try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleProvider = (pid: ProviderId) => {
    setSelectedProviders((prev) => {
      if (prev.includes(pid)) {
        if (prev.length === 1) return prev;
        return prev.filter((p) => p !== pid);
      }
      return [...prev, pid];
    });
  };

  const runSearch = useCallback(
    async (
      kw: string,
      mode: SearchType,
      providers: ProviderId[],
      targetPage = 1,
      append = false
    ) => {
      const trimmed = kw.trim();
      if (!trimmed) return;

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setActiveArtist(null);
        setActivePlaylist(null);
        setHydrationProgress(null);
      }
      setError(null);
      setIsCorsError(false);
      setWarnings([]);
      setSubmittedKeyword(trimmed);
      pushHistory(trimmed);

      try {
        if (mode === 'song') {
          const res = await searchSongs(config, trimmed, providers, targetPage, ac.signal);
          setSongs((prev) => (append ? [...prev, ...res.songs] : res.songs));
          setWarnings(res.warnings);
        } else if (mode === 'artist') {
          const res = await searchArtists(config, trimmed, providers, targetPage, ac.signal);
          setArtists((prev) => (append ? [...prev, ...res.artists] : res.artists));
          setWarnings(res.warnings);
        } else {
          const res = await searchPlaylists(config, trimmed, targetPage, ac.signal);
          setPlaylists((prev) => (append ? [...prev, ...res] : res));
        }
        setPage(targetPage);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setIsCorsError(err instanceof CorsBlockedError);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [config, pushHistory]
  );

  const openArtist = async (artist: Artist, targetPage = 1, append = false) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setActiveArtist(artist);
    setActivePlaylist(null);
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setArtistSongs([]);
    }
    setError(null);
    setIsCorsError(false);

    try {
      const list = await getArtistSongs(config, artist, targetPage, ac.signal);
      setArtistSongs((prev) => (append ? [...prev, ...list] : list));
      setArtistPage(targetPage);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setIsCorsError(err instanceof CorsBlockedError);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const openPlaylist = async (playlist: Playlist) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setActivePlaylist(playlist);
    setActiveArtist(null);
    setPlaylistSongs([]);
    setHydrationProgress(null);
    setLoading(true);
    setError(null);
    setIsCorsError(false);

    try {
      const list = await getPlaylistSongs(
        config,
        playlist.id,
        ac.signal,
        (partial, done, total) => {
          setPlaylistSongs(partial);
          setHydrationProgress(done < total ? { done, total } : null);
          setLoading(false);
        }
      );
      setPlaylistSongs(list);
      setHydrationProgress(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setIsCorsError(err instanceof CorsBlockedError);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(keyword, searchType, selectedProviders, 1, false);
  };

  const resetHome = () => {
    abortRef.current?.abort();
    setSubmittedKeyword('');
    setKeyword('');
    setActiveArtist(null);
    setActivePlaylist(null);
    setError(null);
    setWarnings([]);
  };

  useEffect(() => {
    if (!submittedKeyword) return;
    void runSearch(submittedKeyword, searchType, selectedProviders, 1, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchType]);

  const proxyReady =
    config.transportMode === 'dev-proxy' ||
    (config.transportMode === 'proxy' && Boolean(config.corsProxyUrl));

  const visibleProviders =
    searchType === 'artist'
      ? ALL_PROVIDERS.filter((p) => ARTIST_PROVIDERS.includes(p.id))
      : ALL_PROVIDERS;

  return (
    <div className="relative min-h-screen flex flex-col bg-[#07070a] text-zinc-100 pb-32 overflow-x-hidden">
      {/* Dynamic Ambient Aurora + Now-Playing Album Glow */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-40 -left-32 w-[38rem] h-[38rem] rounded-full bg-orange-600/[0.14] blur-[140px] animate-aurora-1" />
        <div className="absolute top-1/3 -right-32 w-[34rem] h-[34rem] rounded-full bg-rose-600/[0.12] blur-[140px] animate-aurora-2" />
        <div className="absolute -bottom-40 left-1/3 w-[36rem] h-[36rem] rounded-full bg-indigo-600/[0.12] blur-[150px] animate-aurora-3" />

        {currentSong?.cover && (
          <img
            src={currentSong.cover}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover blur-[120px] opacity-[0.14] saturate-180 scale-125 transition-all duration-1000"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#07070a]/40 via-[#07070a]/70 to-[#07070a]" />
      </div>

      {/* Minimal Glass Navbar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[#07070a]/65 backdrop-blur-2xl">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={resetHome}
            className="flex items-center gap-3 group text-left"
          >
            <div className="relative w-9 h-9 rounded-xl bg-gradient-to-tr from-orange-500 via-rose-500 to-amber-400 flex items-center justify-center shadow-[0_0_24px_rgba(249,115,22,0.35)] group-hover:scale-105 transition-transform">
              <Disc3
                size={20}
                className={`text-white ${isPlaying ? 'animate-vinyl-spin' : ''}`}
              />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white leading-none">Music</h1>
              <p className="text-[11px] text-zinc-400 mt-0.5">发现与聆听</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="设置"
            className="relative inline-flex items-center gap-2 px-3 py-2 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 transition-all hover:-translate-y-0.5"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                proxyReady ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400'
              }`}
            />
            <Settings size={15} />
            <span className="hidden sm:inline">设置</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 sm:pt-8 flex-1 space-y-6">
        {/* Glass Search Panel */}
        <section className="rounded-3xl border border-white/[0.09] bg-white/[0.03] backdrop-blur-2xl p-4 sm:p-6 shadow-2xl shadow-black/30 space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 group">
              <div className="pointer-events-none absolute -inset-0.5 rounded-2xl bg-gradient-to-r from-orange-500/40 via-rose-500/40 to-amber-400/40 opacity-0 group-focus-within:opacity-100 blur-sm transition-opacity duration-300" />
              <div className="relative flex items-center">
                <Search
                  size={18}
                  className="absolute left-4 text-zinc-400 group-focus-within:text-orange-300 transition-colors pointer-events-none"
                />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={
                    searchType === 'song'
                      ? '搜索歌名、歌手或专辑...'
                      : searchType === 'artist'
                      ? '搜索歌手，探索全部作品...'
                      : '搜索歌单名称...'
                  }
                  className="w-full pl-11 pr-10 py-3.5 rounded-2xl bg-zinc-950/90 border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-400/60 transition-colors"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => setKeyword('')}
                    className="absolute right-3 p-1 text-zinc-500 hover:text-zinc-200 transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={loading || !keyword.trim()}
              className="px-7 py-3.5 rounded-2xl bg-gradient-to-r from-orange-500 via-rose-500 to-amber-500 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(249,115,22,0.3)] hover:brightness-110 active:scale-[0.98] disabled:opacity-40 transition-all shrink-0 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              <span>搜索</span>
            </button>
          </form>

          {/* Mode Tabs & Sources */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-2xl bg-black/40 border border-white/[0.08]">
              {(
                [
                  { id: 'song', label: '歌曲', icon: Music2 },
                  { id: 'artist', label: '歌手', icon: UserRound },
                  { id: 'playlist', label: '歌单', icon: ListMusic },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = searchType === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSearchType(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-medium transition-all duration-200 ${
                      active
                        ? 'bg-gradient-to-r from-orange-500/30 to-rose-500/25 text-white border border-orange-400/40 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {searchType !== 'playlist' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-zinc-500 mr-1">音源</span>
                {visibleProviders.map((p) => {
                  const active = selectedProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProvider(p.id)}
                      className={`px-3 py-1 rounded-full text-xs border transition-all ${
                        active
                          ? 'bg-white/15 border-white/25 text-white font-medium'
                          : 'bg-black/30 border-white/[0.07] text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-zinc-500 mr-1">最近</span>
              {history.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setKeyword(item);
                    void runSearch(item, searchType, selectedProviders, 1, false);
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.11] text-xs text-zinc-300 hover:text-white transition-colors"
                >
                  {item}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Error Banner */}
        {error && (
          <div className="animate-fade-up rounded-2xl border border-rose-500/35 bg-rose-500/12 backdrop-blur-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-rose-100">
              <AlertTriangle size={18} className="text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">{isCorsError ? '需要配置网络代理' : '加载失败'}</p>
                <p className="text-xs text-rose-200/80 mt-0.5">{error}</p>
              </div>
            </div>
            {isCorsError && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="shrink-0 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white transition-colors"
              >
                前往设置
              </button>
            )}
          </div>
        )}

        {/* Partial Provider Warnings */}
        {warnings.length > 0 && !error && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200/90">
            部分音源响应超时，已展示其余可用结果
          </div>
        )}

        {/* Drill-down: Artist Tracks */}
        {activeArtist ? (
          <section className="space-y-4 animate-fade-up">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/[0.09] bg-white/[0.03] backdrop-blur-xl p-5">
              <div className="flex items-center gap-4 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveArtist(null)}
                  className="p-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-200 transition-colors"
                  title="返回"
                >
                  <ArrowLeft size={18} />
                </button>
                <CoverImage
                  src={activeArtist.cover}
                  alt={activeArtist.name}
                  className="w-16 h-16 ring-2 ring-white/15 shadow-lg"
                  roundedClass="rounded-full"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-white truncate">{activeArtist.name}</h2>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border ${
                        getProviderMeta(activeArtist.source).badgeClass
                      }`}
                    >
                      {getProviderMeta(activeArtist.source).label}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    {activeArtist.songCount > 0 ? `${activeArtist.songCount} 首作品` : '歌手作品'} ·
                    已加载 {artistSongs.length} 首
                  </p>
                </div>
              </div>

              {artistSongs.length > 0 && (
                <button
                  type="button"
                  onClick={() => playQueue(artistSongs, 0)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-xs font-semibold text-white shadow-lg shadow-orange-500/25 hover:brightness-110 transition-all"
                >
                  <Play size={14} className="fill-current" />
                  播放全部
                </button>
              )}
            </div>

            {loading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-zinc-400">
                <Loader2 size={18} className="animate-spin text-orange-400" />
                正在加载歌手曲目...
              </div>
            ) : (
              <>
                <TrackList songs={artistSongs} emptyText="暂无可播放曲目" />
                {artistSongs.length > 0 && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void openArtist(activeArtist, artistPage + 1, true)}
                      className="px-6 py-2.5 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-all"
                    >
                      {loadingMore && <Loader2 size={14} className="animate-spin" />}
                      加载更多
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : activePlaylist ? (
          /* Drill-down: Playlist Tracks */
          <section className="space-y-4 animate-fade-up">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/[0.09] bg-white/[0.03] backdrop-blur-xl p-5">
              <div className="flex items-center gap-4 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setActivePlaylist(null)}
                  className="p-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.15] text-zinc-200 transition-colors"
                  title="返回"
                >
                  <ArrowLeft size={18} />
                </button>
                <CoverImage
                  src={activePlaylist.cover}
                  alt={activePlaylist.name}
                  className="w-18 h-18 shadow-lg"
                  roundedClass="rounded-2xl"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-bold text-white truncate">{activePlaylist.name}</h2>
                  {activePlaylist.description && (
                    <p className="text-xs text-zinc-400 line-clamp-2 mt-1">
                      {activePlaylist.description}
                    </p>
                  )}
                  <p className="text-[11px] text-zinc-500 mt-1">
                    共 {playlistSongs.length || activePlaylist.total} 首曲目
                  </p>
                </div>
              </div>

              {playlistSongs.length > 0 && (
                <button
                  type="button"
                  onClick={() => playQueue(playlistSongs, 0)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-xs font-semibold text-white shadow-lg shadow-orange-500/25 hover:brightness-110 transition-all"
                >
                  <Play size={14} className="fill-current" />
                  播放全部
                </button>
              )}
            </div>

            {hydrationProgress && (
              <div className="rounded-2xl border border-orange-500/25 bg-orange-500/10 px-4 py-2.5 flex items-center gap-3 text-xs text-orange-200">
                <Loader2 size={14} className="animate-spin shrink-0" />
                <span>
                  正在加载歌单曲目 {hydrationProgress.done} / {hydrationProgress.total}...
                </span>
              </div>
            )}

            {loading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-sm text-zinc-400">
                <Loader2 size={18} className="animate-spin text-orange-400" />
                正在加载歌单...
              </div>
            ) : (
              <TrackList songs={playlistSongs} emptyText="该歌单暂无曲目" />
            )}
          </section>
        ) : loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-sm text-zinc-400">
            <Loader2 size={26} className="animate-spin text-orange-400" />
            <span>正在为你寻找音乐...</span>
          </div>
        ) : !submittedKeyword ? (
          /* Clean, Inviting Discovery Home */
          <section className="py-6 sm:py-10 space-y-8 animate-fade-up">
            <div className="text-center max-w-lg mx-auto space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] text-orange-300 font-medium">
                <Sparkles size={12} />
                <span>随心搜索 · 在线畅听 · 歌词同步</span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-tight bg-gradient-to-r from-white via-orange-100 to-rose-200 bg-clip-text text-transparent">
                此刻，想听什么？
              </h2>
              <p className="text-sm text-zinc-400">
                输入歌名、歌手或歌单，即刻开始播放或保存至本地
              </p>
            </div>

            {/* Curated Quick-Entry Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {DISCOVERY_CARDS.map((card, i) => (
                <button
                  key={card.title}
                  type="button"
                  style={{ animationDelay: `${i * 80}ms` }}
                  onClick={() => {
                    setSearchType(card.mode);
                    setKeyword(card.keyword);
                    void runSearch(card.keyword, card.mode, selectedProviders, 1, false);
                  }}
                  className={`animate-fade-up group relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br ${card.gradient} bg-white/[0.025] p-6 text-left transition-all duration-300 hover:-translate-y-1 hover:border-white/20 hover:shadow-2xl hover:shadow-black/40 cursor-pointer`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-white group-hover:text-orange-200 transition-colors">
                        {card.title}
                      </h3>
                      <p className="text-xs text-zinc-400">{card.subtitle}</p>
                    </div>
                    <span className="w-10 h-10 rounded-full bg-white/10 group-hover:bg-gradient-to-tr group-hover:from-orange-500 group-hover:to-rose-500 flex items-center justify-center text-white transition-all duration-300 group-hover:scale-110 shadow-lg">
                      <Play size={16} className="fill-current ml-0.5" />
                    </span>
                  </div>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-[11px] text-zinc-300/80 bg-black/25 px-3 py-1 rounded-full border border-white/[0.07]">
                    <span>探索「{card.keyword}」</span>
                  </div>
                </button>
              ))}
            </div>

            {/* Inspiration Pills */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {QUICK_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setKeyword(tag);
                    void runSearch(tag, searchType, selectedProviders, 1, false);
                  }}
                  className="px-4 py-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] hover:bg-orange-500/20 hover:border-orange-400/40 text-xs text-zinc-300 hover:text-white transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  {tag}
                </button>
              ))}
            </div>
          </section>
        ) : searchType === 'song' ? (
          /* Song Results */
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-300">
                找到 {songs.length} 首歌曲
              </h2>
              {songs.length > 0 && (
                <button
                  type="button"
                  onClick={() => playQueue(songs, 0)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-gradient-to-r hover:from-orange-500 hover:to-rose-500 text-xs font-medium text-white transition-all"
                >
                  <Play size={13} className="fill-current" />
                  播放全部
                </button>
              )}
            </div>
            <TrackList songs={songs} emptyText={`未找到与「${submittedKeyword}」相关的歌曲`} />
            {songs.length > 0 && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() =>
                    void runSearch(submittedKeyword, 'song', selectedProviders, page + 1, true)
                  }
                  className="px-6 py-2.5 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-all"
                >
                  {loadingMore && <Loader2 size={14} className="animate-spin" />}
                  加载更多
                </button>
              </div>
            )}
          </section>
        ) : searchType === 'artist' ? (
          /* Artist Grid */
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-zinc-300">
              找到 {artists.length} 位歌手
            </h2>
            {artists.length === 0 ? (
              <div className="py-16 text-center text-sm text-zinc-500 border border-dashed border-white/10 rounded-3xl">
                未找到与「{submittedKeyword}」相关的歌手
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
                {artists.map((artist, i) => {
                  const provider = getProviderMeta(artist.source);
                  return (
                    <button
                      key={`${artist.source}-${artist.id}-${i}`}
                      type="button"
                      style={{ animationDelay: `${Math.min(i * 35, 350)}ms` }}
                      onClick={() => void openArtist(artist, 1, false)}
                      className="animate-fade-up group rounded-3xl border border-white/[0.08] bg-white/[0.03] backdrop-blur-xl hover:bg-white/[0.07] hover:border-orange-400/40 p-5 flex flex-col items-center text-center gap-3.5 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-black/40 cursor-pointer"
                    >
                      <div className="relative">
                        <CoverImage
                          src={artist.cover}
                          alt={artist.name}
                          className="w-24 h-24 ring-2 ring-white/10 group-hover:ring-orange-400/50 group-hover:scale-105 transition-all duration-300 shadow-lg"
                          roundedClass="rounded-full"
                          iconSize={32}
                        />
                        <span className="absolute right-0 bottom-0 w-8 h-8 rounded-full bg-gradient-to-tr from-orange-500 to-rose-500 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg">
                          <Play size={13} className="fill-current ml-0.5" />
                        </span>
                      </div>
                      <div className="w-full min-w-0 space-y-1.5">
                        <p className="text-sm font-semibold text-zinc-100 group-hover:text-white truncate">
                          {artist.name}
                        </p>
                        <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
                          <span className={`px-1.5 py-0.5 rounded-md border text-[10px] ${provider.badgeClass}`}>
                            {provider.label}
                          </span>
                          {artist.songCount > 0 && <span>{artist.songCount} 首</span>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* Playlist Grid */
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-zinc-300">
              找到 {playlists.length} 个歌单
            </h2>
            {playlists.length === 0 ? (
              <div className="py-16 text-center text-sm text-zinc-500 border border-dashed border-white/10 rounded-3xl">
                未找到与「{submittedKeyword}」相关的歌单
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {playlists.map((pl, i) => (
                    <button
                      key={pl.id}
                      type="button"
                      style={{ animationDelay: `${Math.min(i * 35, 350)}ms` }}
                      onClick={() => void openPlaylist(pl)}
                      className="animate-fade-up group text-left rounded-3xl border border-white/[0.08] bg-white/[0.03] backdrop-blur-xl hover:bg-white/[0.07] hover:border-orange-400/40 p-4 flex items-center gap-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-black/40 cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <CoverImage
                          src={pl.cover}
                          alt={pl.name}
                          className="w-20 h-20 group-hover:scale-105 transition-transform duration-300 shadow-lg"
                          roundedClass="rounded-2xl"
                          iconSize={28}
                        />
                        <span className="absolute right-1.5 bottom-1.5 w-7 h-7 rounded-full bg-gradient-to-tr from-orange-500 to-rose-500 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg">
                          <Play size={12} className="fill-current ml-0.5" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-semibold text-zinc-100 group-hover:text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-xs text-zinc-400 line-clamp-2">
                          {pl.description || '点击查看歌单曲目'}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-zinc-500 pt-0.5">
                          <span>{pl.total > 0 ? `${pl.total} 首` : '查看曲目'}</span>
                          {pl.tag && (
                            <span className="truncate text-orange-300/80">#{pl.tag}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                      void runSearch(submittedKeyword, 'playlist', selectedProviders, page + 1, true)
                    }
                    className="px-6 py-2.5 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-all"
                  >
                    {loadingMore && <Loader2 size={14} className="animate-spin" />}
                    加载更多
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </main>

      <DownloadsToast />
      <PlayerBar
        onOpenNowPlaying={() => setNowPlayingOpen(true)}
        onToggleQueue={() => setQueueOpen((v) => !v)}
      />
      <NowPlayingView open={nowPlayingOpen} onClose={() => setNowPlayingOpen(false)} />
      <QueueDrawer open={queueOpen} onClose={() => setQueueOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};

export function App() {
  return (
    <PlayerProvider>
      <MainShell />
    </PlayerProvider>
  );
}

export default App;
