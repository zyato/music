import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  Flame,
  Globe2,
  Headphones,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Shuffle,
  Sparkles,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import { getChartSongs, getHomeFeed, songIdentityKey } from '../api/musicClient';
import { usePlayer } from '../context/PlayerContext';
import type { RankChart, Song } from '../types/music';
import { formatTime, getProviderMeta } from '../utils/format';

type ChartCategory = 'all' | 'featured' | 'genre' | 'scene' | 'global';

const CATEGORY_TABS: { id: ChartCategory; label: string }[] = [
  { id: 'all', label: '全部榜单' },
  { id: 'featured', label: '官方热榜' },
  { id: 'genre', label: '风格流派' },
  { id: 'scene', label: '场景心情' },
  { id: 'global', label: '地区全球' },
];

const CHART_GRADIENTS = [
  'from-rose-600/80 via-fuchsia-800/60 to-zinc-950/95',
  'from-teal-500/75 via-purple-800/60 to-zinc-950/95',
  'from-violet-600/80 via-indigo-800/60 to-zinc-950/95',
  'from-orange-500/80 via-rose-700/60 to-zinc-950/95',
  'from-sky-500/75 via-indigo-700/60 to-zinc-950/95',
  'from-amber-500/75 via-orange-700/60 to-zinc-950/95',
  'from-emerald-500/75 via-cyan-800/60 to-zinc-950/95',
  'from-pink-600/80 via-purple-800/60 to-zinc-950/95',
];

function getChartIcon(chart: RankChart, index: number) {
  const cat = classifyChart(chart, index);
  if (/飙升|趋势/.test(chart.name)) return TrendingUp;
  if (/热歌|热评|畅听/.test(chart.name)) return Flame;
  if (/新歌/.test(chart.name)) return Sparkles;
  if (cat === 'global') return Globe2;
  if (cat === 'scene') return Headphones;
  if (cat === 'genre') return Disc3;
  return Trophy;
}

const INITIAL_LIMIT = 50;
const EXPANDED_LIMIT = 100;

interface CachedChartSongs {
  songs: Song[];
  limit: number;
}

// Module-level caches keep switching back from search instant without re-fetching.
let cachedCharts: RankChart[] | null = null;
const chartSongsCache = new Map<string, CachedChartSongs>();

export function classifyChart(chart: RankChart, index: number): Exclude<ChartCategory, 'all'> {
  const name = chart.name;
  if (
    /Billboard|UK Official|YouTube|日本公信|Space Shower|beatport|百大DJ|欧美|韩语|日语|粤语|华语/i.test(
      name
    )
  ) {
    return 'global';
  }
  if (/车载|跑步|健身|KTV|儿童|相声|综艺|影视|怀旧|短视频/i.test(name)) {
    return 'scene';
  }
  if (/DJ|电音|古风|说唱|流行|网红/i.test(name)) {
    return 'genre';
  }
  if (index < 12 || /热歌|飙升|新歌|畅听|爱听|热评/i.test(name)) {
    return 'featured';
  }
  return 'genre';
}

interface ChartSongsState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  songs: Song[];
  limit: number;
  loadingMore: boolean;
  error?: string;
}

const CHARTS_UI_STORAGE_KEY = 'music.charts-ui.v1';

interface ChartsUiPrefs {
  category: ChartCategory;
  gridExpanded: boolean;
  activeChartId: string;
}

function loadChartsUiPrefs(): ChartsUiPrefs {
  const fallback: ChartsUiPrefs = {
    category: 'all',
    gridExpanded: false,
    activeChartId: cachedCharts?.[0]?.id ?? '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(CHARTS_UI_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChartsUiPrefs>;
    const validCategory: ChartCategory =
      parsed.category === 'all' ||
      parsed.category === 'featured' ||
      parsed.category === 'genre' ||
      parsed.category === 'scene' ||
      parsed.category === 'global'
        ? parsed.category
        : 'all';
    return {
      category: validCategory,
      gridExpanded: Boolean(parsed.gridExpanded),
      activeChartId:
        typeof parsed.activeChartId === 'string' && parsed.activeChartId
          ? parsed.activeChartId
          : fallback.activeChartId,
    };
  } catch {
    return fallback;
  }
}

export const ChartsSection: React.FC = () => {
  const { config, currentSong, isPlaying, playQueue, addToQueue, startDownload, downloads } =
    usePlayer();

  const initialPrefs = useMemo(() => loadChartsUiPrefs(), []);
  const [charts, setCharts] = useState<RankChart[]>(() => cachedCharts ?? []);
  const [feedLoading, setFeedLoading] = useState<boolean>(() => !cachedCharts);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [category, setCategory] = useState<ChartCategory>(initialPrefs.category);
  const [gridExpanded, setGridExpanded] = useState(initialPrefs.gridExpanded);
  const [activeChartId, setActiveChartId] = useState<string>(initialPrefs.activeChartId);
  const [chartFilter, setChartFilter] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CHARTS_UI_STORAGE_KEY,
        JSON.stringify({ category, gridExpanded, activeChartId })
      );
    } catch {
      // ignore storage errors
    }
  }, [category, gridExpanded, activeChartId]);

  const [songsState, setSongsState] = useState<ChartSongsState>(() => {
    const firstId = cachedCharts?.[0]?.id;
    const hit = firstId ? chartSongsCache.get(firstId) : undefined;
    if (hit) {
      return {
        status: 'loaded',
        songs: hit.songs,
        limit: hit.limit,
        loadingMore: false,
      };
    }
    return {
      status: 'idle',
      songs: [],
      limit: INITIAL_LIMIT,
      loadingMore: false,
    };
  });

  const stripRef = useRef<HTMLDivElement | null>(null);
  const feedAbortRef = useRef<AbortController | null>(null);
  const songsAbortRef = useRef<AbortController | null>(null);

  const loadFeed = useCallback(
    async (force = false) => {
      if (!force && cachedCharts && cachedCharts.length > 0) {
        setCharts(cachedCharts);
        setFeedLoading(false);
        setActiveChartId((prev) => prev || cachedCharts![0].id);
        return;
      }

      feedAbortRef.current?.abort();
      const ac = new AbortController();
      feedAbortRef.current = ac;

      setFeedLoading(true);
      setFeedError(null);

      try {
        const res = await getHomeFeed(config, ac.signal);
        cachedCharts = res.charts;
        setCharts(res.charts);
        setActiveChartId((prev) => {
          if (prev && res.charts.some((c) => c.id === prev)) return prev;
          return res.charts[0]?.id ?? '';
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFeedError(err instanceof Error ? err.message : String(err));
      } finally {
        setFeedLoading(false);
      }
    },
    [config]
  );

  const loadChartTracks = useCallback(
    async (chartId: string, limit = INITIAL_LIMIT, force = false) => {
      if (!chartId) return;

      const hit = chartSongsCache.get(chartId);
      if (!force && hit && hit.limit >= limit) {
        setSongsState({
          status: 'loaded',
          songs: hit.songs,
          limit: hit.limit,
          loadingMore: false,
        });
        return;
      }

      songsAbortRef.current?.abort();
      const ac = new AbortController();
      songsAbortRef.current = ac;

      const isExpanding = Boolean(hit && hit.songs.length > 0 && limit > hit.limit && !force);

      setSongsState((prev) => ({
        status: isExpanding ? 'loaded' : 'loading',
        songs: isExpanding ? hit?.songs ?? prev.songs : [],
        limit: isExpanding ? hit?.limit ?? prev.limit : limit,
        loadingMore: isExpanding,
        error: undefined,
      }));

      try {
        const list = await getChartSongs(config, chartId, limit, ac.signal);
        chartSongsCache.set(chartId, { songs: list, limit });
        setSongsState({
          status: 'loaded',
          songs: list,
          limit,
          loadingMore: false,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSongsState((prev) => ({
          status: isExpanding ? 'loaded' : 'error',
          songs: isExpanding ? prev.songs : [],
          limit: prev.limit,
          loadingMore: false,
          error: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    [config]
  );

  useEffect(() => {
    void loadFeed(false);
    return () => {
      feedAbortRef.current?.abort();
      songsAbortRef.current?.abort();
    };
  }, [loadFeed]);

  useEffect(() => {
    if (!activeChartId) return;
    setChartFilter('');
    void loadChartTracks(activeChartId, INITIAL_LIMIT, false);
  }, [activeChartId, loadChartTracks]);

  const filteredCharts = useMemo(() => {
    if (category === 'all') return charts;
    return charts.filter((c, i) => classifyChart(c, i) === category);
  }, [category, charts]);

  const activeChart = useMemo(
    () => charts.find((c) => c.id === activeChartId) ?? charts[0] ?? null,
    [activeChartId, charts]
  );

  const displayedSongs = useMemo(() => {
    const q = chartFilter.trim().toLowerCase();
    if (!q) return songsState.songs;
    return songsState.songs.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        s.album.toLowerCase().includes(q)
    );
  }, [chartFilter, songsState.songs]);

  const currentKey = currentSong ? songIdentityKey(currentSong) : '';
  const downloadMap = useMemo(() => new Map(downloads.map((d) => [d.songKey, d])), [downloads]);

  const scrollStrip = (dir: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.72), behavior: 'smooth' });
  };

  const handleShufflePlay = () => {
    if (displayedSongs.length === 0) return;
    const randomIdx = Math.floor(Math.random() * displayedSongs.length);
    playQueue(displayedSongs, randomIdx);
  };

  const activeChartIndex = useMemo(() => {
    if (!activeChart) return 0;
    const idx = charts.findIndex((c) => c.id === activeChart.id);
    return idx >= 0 ? idx : 0;
  }, [activeChart, charts]);
  const activeGradient = CHART_GRADIENTS[activeChartIndex % CHART_GRADIENTS.length];
  const ActiveChartIcon = activeChart ? getChartIcon(activeChart, activeChartIndex) : Trophy;
  const activeProviderMeta = activeChart ? getProviderMeta(activeChart.source) : null;

  return (
    <section className="space-y-4 sm:space-y-5 animate-fade-up">
      {/* Section Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-1.5 h-6 rounded-full bg-gradient-to-b from-orange-400 via-rose-500 to-fuchsia-500 shadow-sm shadow-rose-500/40 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <Trophy size={18} className="text-orange-400 shrink-0" />
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">排行榜</h2>
            {charts.length > 0 && (
              <span className="text-[11px] px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.05] text-zinc-400 tabular-nums">
                {charts.length} 个榜单
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          {/* Category Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`shrink-0 px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-orange-500/25 to-rose-500/25 border-orange-400/45 text-white shadow-sm shadow-orange-500/15'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-100 hover:border-white/20'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setGridExpanded((v) => !v)}
              title={gridExpanded ? '切换为横滑卡片' : '展开全部榜单网格'}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                gridExpanded
                  ? 'border-orange-400/45 bg-orange-500/20 text-orange-200'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {gridExpanded ? <Rows3 size={13} /> : <LayoutGrid size={13} />}
              <span className="hidden md:inline">{gridExpanded ? '横滑' : '全部'}</span>
            </button>

            <button
              type="button"
              disabled={feedLoading}
              onClick={() => void loadFeed(true)}
              title="刷新榜单列表"
              className="p-1.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              <RefreshCw size={13} className={feedLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* Charts Selector (Carousel or Expanded Grid) */}
      {feedLoading && charts.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-32 sm:h-36 rounded-2xl border border-white/[0.07] bg-zinc-900/60 animate-pulse"
            />
          ))}
        </div>
      ) : feedError && charts.length === 0 ? (
        <div className="rounded-3xl border border-rose-500/30 bg-rose-500/10 p-6 flex flex-col items-center text-center gap-3">
          <AlertTriangle size={22} className="text-rose-400" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-rose-100">排行榜加载失败</p>
            <p className="text-xs text-rose-200/80 max-w-md break-all">{feedError}</p>
          </div>
          <button
            type="button"
            onClick={() => void loadFeed(true)}
            className="px-4 py-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
          >
            重试加载
          </button>
        </div>
      ) : gridExpanded ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3">
          {filteredCharts.map((chart, idx) => {
            const isActive = chart.id === activeChart?.id;
            const gradient = CHART_GRADIENTS[idx % CHART_GRADIENTS.length];
            const meta = getProviderMeta(chart.source);
            return (
              <button
                key={chart.id}
                type="button"
                onClick={() => {
                  setActiveChartId(chart.id);
                  setGridExpanded(false);
                }}
                className={`group relative h-28 sm:h-32 overflow-hidden rounded-2xl border p-3.5 text-left transition-all duration-200 cursor-pointer flex flex-col justify-between bg-gradient-to-br ${gradient} ${
                  isActive
                    ? 'border-orange-400/80 ring-2 ring-orange-400/35 shadow-lg shadow-orange-500/20'
                    : 'border-white/[0.1] hover:border-white/25 hover:-translate-y-0.5'
                }`}
              >
                <div className="pointer-events-none absolute -right-6 -top-6 w-24 h-24 rounded-full bg-white/15 blur-xl group-hover:scale-125 transition-transform duration-500" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />

                <div className="relative z-10 flex items-center justify-between gap-1.5">
                  <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full bg-white/15 text-white/90 backdrop-blur-xs">
                    Top
                  </span>
                  {isActive && (
                    <span className="w-2 h-2 rounded-full bg-orange-400 shadow-sm shadow-orange-400" />
                  )}
                </div>

                <div className="relative z-10 min-w-0">
                  <p className="text-sm font-bold text-white leading-snug line-clamp-2 drop-shadow-xs">
                    {chart.name}
                  </p>
                  <p className="text-[10px] text-white/65 mt-0.5 truncate">{meta.label}</p>
                </div>

                {/* Decorative sound-bar watermark */}
                <div className="pointer-events-none absolute right-2.5 bottom-2.5 flex items-end gap-1 opacity-20 group-hover:opacity-35 transition-opacity">
                  <span className="w-1.5 h-3.5 rounded-t bg-white" />
                  <span className="w-1.5 h-6 rounded-t bg-white" />
                  <span className="w-1.5 h-4.5 rounded-t bg-white" />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="relative group/strip">
          {/* Desktop Scroll Arrows */}
          <button
            type="button"
            onClick={() => scrollStrip(-1)}
            aria-label="向左滚动榜单"
            className="hidden sm:flex absolute -left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-white/15 bg-zinc-950/90 text-zinc-200 hover:text-white hover:border-orange-400/50 items-center justify-center shadow-lg shadow-black/50 opacity-0 group-hover/strip:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => scrollStrip(1)}
            aria-label="向右滚动榜单"
            className="hidden sm:flex absolute -right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-white/15 bg-zinc-950/90 text-zinc-200 hover:text-white hover:border-orange-400/50 items-center justify-center shadow-lg shadow-black/50 opacity-0 group-hover/strip:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronRight size={18} />
          </button>

          <div
            ref={stripRef}
            className="flex gap-3 overflow-x-auto no-scrollbar pb-1.5 pt-0.5 snap-x snap-mandatory scroll-smooth"
          >
            {filteredCharts.map((chart, idx) => {
              const isActive = chart.id === activeChart?.id;
              const gradient = CHART_GRADIENTS[idx % CHART_GRADIENTS.length];
              const meta = getProviderMeta(chart.source);
              return (
                <button
                  key={chart.id}
                  type="button"
                  onClick={() => setActiveChartId(chart.id)}
                  className={`snap-start shrink-0 group relative w-36 sm:w-44 h-32 sm:h-36 overflow-hidden rounded-2xl sm:rounded-3xl border p-3.5 sm:p-4 text-left transition-all duration-200 cursor-pointer flex flex-col justify-between bg-gradient-to-br ${gradient} ${
                    isActive
                      ? 'border-orange-400/85 ring-2 ring-orange-400/35 shadow-lg shadow-orange-500/20 -translate-y-0.5'
                      : 'border-white/[0.1] hover:border-white/25 hover:-translate-y-0.5'
                  }`}
                >
                  <div className="pointer-events-none absolute -right-7 -top-7 w-28 h-28 rounded-full bg-white/15 blur-xl group-hover:scale-125 transition-transform duration-500" />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />

                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full bg-white/15 text-white/95">
                      Top
                    </span>
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-500/30 border border-orange-300/40 text-orange-100">
                        <Flame size={10} className="text-orange-300" />
                        <span>查看中</span>
                      </span>
                    )}
                  </div>

                  <div className="relative z-10 min-w-0 pr-5">
                    <p className="text-sm sm:text-[15px] font-bold text-white leading-snug line-clamp-2 drop-shadow-xs">
                      {chart.name}
                    </p>
                    <p className="text-[11px] text-white/65 mt-1 truncate">{meta.label}</p>
                  </div>

                  {/* Stylized bottom-right equalizer silhouette */}
                  <div className="pointer-events-none absolute right-3 bottom-3 flex items-end gap-1 opacity-25 group-hover:opacity-45 transition-opacity">
                    <span className="w-2 h-4 rounded-t-sm bg-white" />
                    <span className="w-2 h-7 rounded-t-sm bg-white" />
                    <span className="w-2 h-5 rounded-t-sm bg-white" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Chart Tracklist Stage */}
      {activeChart && (
        <div className="rounded-3xl border border-white/[0.09] bg-zinc-900/65 overflow-hidden shadow-xl shadow-black/30">
          {/* Active Chart Banner Header */}
          <div className="relative overflow-hidden border-b border-white/[0.07] px-4 sm:px-6 py-4 sm:py-5 bg-gradient-to-r from-orange-500/12 via-rose-500/10 to-violet-500/10">
            <div className="relative z-10 flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                <div className="relative shrink-0">
                  <div className="pointer-events-none absolute -inset-1.5 rounded-2xl cover-aura-glow opacity-65" />
                  <div
                    className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br ${activeGradient} border border-white/15 shadow-lg flex flex-col items-center justify-center overflow-hidden`}
                  >
                    <div className="pointer-events-none absolute -right-3 -top-3 w-10 h-10 rounded-full bg-white/20 blur-md" />
                    <ActiveChartIcon size={24} className="relative z-10 text-white drop-shadow-sm" />
                    <span className="relative z-10 text-[9px] font-bold tracking-widest uppercase text-white/80 mt-0.5">
                      TOP
                    </span>
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-xl font-bold text-white truncate">
                      {activeChart.name}
                    </h3>
                    {activeProviderMeta && (
                      <span
                        className={`shrink-0 text-[10px] px-2 py-0.5 rounded-full border font-medium ${activeProviderMeta.badgeClass}`}
                      >
                        {activeProviderMeta.label}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 tabular-nums">
                    {songsState.status === 'loading'
                      ? '正在加载榜单曲目...'
                      : songsState.status === 'error'
                      ? '榜单加载异常'
                      : chartFilter.trim()
                      ? `筛选命中 ${displayedSongs.length} / ${songsState.songs.length} 首`
                      : `Top ${songsState.songs.length} 热门曲目 · 点击任意歌曲即刻播放`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* In-chart quick search */}
                <div className="relative flex-1 sm:flex-initial sm:w-44 min-w-[140px]">
                  <Search
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={chartFilter}
                    onChange={(e) => setChartFilter(e.target.value)}
                    placeholder="筛选榜内歌曲..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-full bg-black/40 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-400/60 transition-colors"
                  />
                  {chartFilter && (
                    <button
                      type="button"
                      onClick={() => setChartFilter('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {displayedSongs.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => playQueue(displayedSongs, 0)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 sm:py-2 rounded-full bg-gradient-to-r from-orange-500 via-rose-500 to-amber-500 text-xs font-semibold text-white shadow-md shadow-orange-500/25 hover:brightness-110 transition-all cursor-pointer"
                    >
                      <Play size={12} className="fill-current" />
                      <span>播放全部</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleShufflePlay}
                      title="随机播放榜单"
                      className="inline-flex items-center gap-1 px-3 py-1.5 sm:py-2 rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                    >
                      <Shuffle size={12} />
                      <span className="hidden sm:inline">随机</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={songsState.status === 'loading'}
                  onClick={() => void loadChartTracks(activeChart.id, songsState.limit, true)}
                  title="刷新当前榜单"
                  className="p-2 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw
                    size={13}
                    className={songsState.status === 'loading' ? 'animate-spin' : ''}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Tracklist Body */}
          {songsState.status === 'loading' ? (
            <div className="divide-y divide-white/[0.05] px-4 sm:px-6 py-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="py-3 flex items-center gap-3.5 animate-pulse">
                  <div className="w-7 h-7 rounded-lg bg-white/[0.06]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-44 rounded bg-white/[0.07]" />
                    <div className="h-2.5 w-28 rounded bg-white/[0.05]" />
                  </div>
                  <div className="w-10 h-3 rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          ) : songsState.status === 'error' ? (
            <div className="py-14 px-6 flex flex-col items-center text-center gap-3">
              <AlertTriangle size={22} className="text-rose-400" />
              <p className="text-xs text-rose-200/90 max-w-md break-all">{songsState.error}</p>
              <button
                type="button"
                onClick={() => void loadChartTracks(activeChart.id, songsState.limit, true)}
                className="px-4 py-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 text-xs text-white cursor-pointer"
              >
                重试
              </button>
            </div>
          ) : displayedSongs.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-500">
              {chartFilter.trim() ? `榜内未找到包含「${chartFilter.trim()}」的歌曲` : '该榜单暂无曲目'}
            </div>
          ) : (
            <>
              <div className="divide-y divide-white/[0.05]">
                {displayedSongs.map((song, idx) => {
                  const key = songIdentityKey(song);
                  const isCurrent = key === currentKey;
                  const dl = downloadMap.get(key);
                  const isDownloading =
                    dl &&
                    (dl.stage === 'metadata' ||
                      dl.stage === 'url' ||
                      dl.stage === 'downloading' ||
                      dl.stage === 'tagging');
                  const isDone = dl?.stage === 'done';

                  // Preserve original chart rank when filtering
                  const originalRank = chartFilter.trim()
                    ? songsState.songs.indexOf(song) + 1
                    : idx + 1;

                  const podiumClass =
                    originalRank === 1
                      ? 'bg-gradient-to-br from-amber-300 via-yellow-400 to-orange-400 text-zinc-950 font-black shadow-sm shadow-amber-400/35'
                      : originalRank === 2
                      ? 'bg-gradient-to-br from-zinc-100 via-slate-300 to-zinc-400 text-zinc-950 font-black'
                      : originalRank === 3
                      ? 'bg-gradient-to-br from-orange-300 via-amber-500 to-orange-700 text-zinc-950 font-black'
                      : 'text-zinc-500 font-semibold';

                  return (
                    <div
                      key={`${key}-${idx}`}
                      onClick={() => playQueue(displayedSongs, idx)}
                      className={`group flex items-center gap-2.5 sm:gap-3.5 px-3.5 sm:px-6 py-2.5 sm:py-3 transition-colors duration-150 cursor-pointer ${
                        isCurrent
                          ? 'bg-gradient-to-r from-orange-500/18 via-rose-500/10 to-transparent'
                          : originalRank <= 3
                          ? 'bg-white/[0.015] hover:bg-white/[0.055]'
                          : 'hover:bg-white/[0.045]'
                      }`}
                    >
                      {/* Rank Badge / Equalizer / Hover Play */}
                      <div className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 flex items-center justify-center">
                        {isCurrent && isPlaying ? (
                          <span className="flex items-end gap-[2px] h-3.5">
                            <span className="w-[3px] h-full bg-orange-400 rounded-full eq-bar-1 origin-bottom" />
                            <span className="w-[3px] h-full bg-rose-400 rounded-full eq-bar-2 origin-bottom" />
                            <span className="w-[3px] h-full bg-amber-300 rounded-full eq-bar-3 origin-bottom" />
                          </span>
                        ) : (
                          <>
                            <span
                              className={`group-hover:hidden w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-xs tabular-nums ${podiumClass}`}
                            >
                              {originalRank}
                            </span>
                            <Play
                              size={15}
                              className="hidden group-hover:block fill-current text-orange-400"
                            />
                          </>
                        )}
                      </div>

                      {/* Song Info */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`truncate text-sm font-semibold transition-colors ${
                              isCurrent
                                ? 'text-orange-300'
                                : originalRank <= 3
                                ? 'text-white'
                                : 'text-zinc-100 group-hover:text-white'
                            }`}
                          >
                            {song.name || '未知歌曲'}
                          </span>
                          {song.flac && (
                            <span className="hidden sm:inline-block shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 font-semibold">
                              SQ
                            </span>
                          )}
                          {!song.flac && song.hq && (
                            <span className="hidden sm:inline-block shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 font-semibold">
                              HQ
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
                          <span className="truncate">{song.artist || '未知歌手'}</span>
                          {song.album && song.album !== song.name && (
                            <>
                              <span className="text-zinc-600">·</span>
                              <span className="truncate text-zinc-500">{song.album}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Duration */}
                      <div className="hidden md:block text-xs text-zinc-500 tabular-nums w-12 text-right shrink-0">
                        {song.duration > 0 ? formatTime(song.duration) : '--:--'}
                      </div>

                      {/* Row Actions */}
                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            addToQueue(song);
                          }}
                          title="加入播放队列"
                          className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors active:scale-95 cursor-pointer"
                        >
                          <Plus size={15} />
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(isDownloading)}
                          onClick={(e) => {
                            e.stopPropagation();
                            startDownload(song);
                          }}
                          title="下载歌曲（自动附带封面与歌词）"
                          className={`p-2 rounded-xl transition-colors flex items-center gap-1 text-xs active:scale-95 cursor-pointer ${
                            isDownloading
                              ? 'text-orange-300 bg-orange-500/15 cursor-wait'
                              : isDone
                              ? 'text-emerald-300 hover:bg-emerald-500/15'
                              : 'text-zinc-400 hover:text-orange-300 hover:bg-orange-500/10'
                          }`}
                        >
                          {isDownloading ? (
                            <>
                              <Loader2 size={14} className="animate-spin" />
                              <span className="hidden sm:inline tabular-nums">{dl.percent}%</span>
                            </>
                          ) : isDone ? (
                            <Check size={14} />
                          ) : (
                            <Download size={14} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Load Top 100 Footer */}
              {!chartFilter.trim() &&
                songsState.limit < EXPANDED_LIMIT &&
                songsState.songs.length >= 30 && (
                  <div className="px-4 py-3.5 border-t border-white/[0.06] bg-white/[0.015] flex justify-center">
                    <button
                      type="button"
                      disabled={songsState.loadingMore}
                      onClick={() => void loadChartTracks(activeChart.id, EXPANDED_LIMIT, false)}
                      className="px-6 py-2 rounded-full border border-white/12 bg-white/[0.05] hover:bg-white/[0.11] hover:border-orange-400/40 text-xs font-medium text-zinc-200 hover:text-white flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {songsState.loadingMore && <Loader2 size={13} className="animate-spin" />}
                      <span>加载完整 Top {EXPANDED_LIMIT}</span>
                    </button>
                  </div>
                )}
            </>
          )}
        </div>
      )}
    </section>
  );
};
