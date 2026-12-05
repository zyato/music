import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileText,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  ArrowRight,
  Disc3,
} from 'lucide-react';
import { downloadLyricsLrc } from '../api/downloader';
import { getQualityLabel } from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import { formatTime, getProviderMeta } from '../utils/format';
import { findActiveLyricIndex } from '../utils/lrcParser';
import { CoverImage } from './CoverImage';

interface NowPlayingViewProps {
  open: boolean;
  onClose: () => void;
}

const WAVE_BARS = [
  { delay: '0s', dur: '0.85s', min: 0.25 },
  { delay: '0.12s', dur: '0.62s', min: 0.35 },
  { delay: '0.24s', dur: '0.78s', min: 0.2 },
  { delay: '0.08s', dur: '0.58s', min: 0.4 },
  { delay: '0.32s', dur: '0.9s', min: 0.22 },
  { delay: '0.18s', dur: '0.66s', min: 0.3 },
  { delay: '0.04s', dur: '0.74s', min: 0.36 },
  { delay: '0.28s', dur: '0.6s', min: 0.24 },
];

export const NowPlayingView: React.FC<NowPlayingViewProps> = ({ open, onClose }) => {
  const {
    config,
    currentSong,
    grantedQuality,
    isPlaying,
    isLoadingTrack,
    trackError,
    currentTime,
    getPreciseTime,
    duration,
    playMode,
    lyricsRaw,
    lyricsLines,
    lyricsIsTimed,
    isLyricsLoading,
    downloadPromptSong,
    togglePlay,
    seek,
    next,
    prev,
    cyclePlayMode,
    startDownload,
  } = usePlayer();

  const lite = config.reducedMotion;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollAnimRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const [userScrolling, setUserScrolling] = useState(false);
  const [smoothTime, setSmoothTime] = useState(currentTime);
  const [mobileTab, setMobileTab] = useState<'cover' | 'lyrics'>('cover');

  // Throttled 20fps sync in visual mode; zero rAF loop in lightweight mode
  useEffect(() => {
    setSmoothTime(currentTime);
    if (!open || !isPlaying || lite) return;

    let rafId = 0;
    let lastUpdate = 0;
    const tick = (now: number) => {
      if (now - lastUpdate >= 50) {
        setSmoothTime(getPreciseTime());
        lastUpdate = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isPlaying, lite, currentTime, getPreciseTime]);

  const activeTime = lite ? currentTime : smoothTime;

  const activeIdx = useMemo(
    () => (lyricsIsTimed ? findActiveLyricIndex(lyricsLines, activeTime) : -1),
    [lyricsIsTimed, lyricsLines, activeTime]
  );

  // Smooth cubic ease-out scroll (instant jump in lightweight mode)
  const glideScrollTo = useCallback(
    (targetTop: number) => {
      const box = containerRef.current;
      if (!box) return;
      if (scrollAnimRef.current) {
        window.cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }

      const clampedTarget = Math.max(0, Math.min(targetTop, box.scrollHeight - box.clientHeight));
      if (lite) {
        box.scrollTop = clampedTarget;
        return;
      }

      const startTop = box.scrollTop;
      const delta = clampedTarget - startTop;
      if (Math.abs(delta) < 1.5) return;

      const durationMs = 460;
      const startTime = performance.now();

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        box.scrollTop = startTop + delta * eased;
        if (t < 1) {
          scrollAnimRef.current = window.requestAnimationFrame(step);
        } else {
          scrollAnimRef.current = null;
        }
      };
      scrollAnimRef.current = window.requestAnimationFrame(step);
    },
    [lite]
  );

  useEffect(() => {
    if (!open || !lyricsIsTimed || activeIdx < 0 || userScrolling) return;
    const el = lineRefs.current[activeIdx];
    const box = containerRef.current;
    if (!el || !box || box.clientHeight === 0) return;

    const targetTop = el.offsetTop - box.clientHeight * 0.36 + el.clientHeight / 2;
    glideScrollTo(targetTop);
  }, [activeIdx, open, mobileTab, lyricsIsTimed, userScrolling, glideScrollTo]);

  useEffect(() => {
    return () => {
      if (scrollAnimRef.current) window.cancelAnimationFrame(scrollAnimRef.current);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !downloadPromptSong) onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, onClose, downloadPromptSong]);

  if (!open || !currentSong) return null;

  const provider = getProviderMeta(currentSong.source);
  const effectiveDuration = duration || currentSong.duration || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (activeTime / effectiveDuration) * 100) : 0;

  const handleManualScroll = () => {
    if (scrollAnimRef.current) {
      window.cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
    setUserScrolling(true);
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => setUserScrolling(false), 3800);
  };

  const showIntroDots =
    !lite && lyricsIsTimed && lyricsLines.length > 0 && activeIdx === -1 && lyricsLines[0].time > 1.2;

  const currentLinePreview =
    lyricsIsTimed && activeIdx >= 0
      ? lyricsLines[activeIdx]?.text || ''
      : lyricsLines[0]?.text || '';
  const nextLinePreview =
    lyricsIsTimed && activeIdx >= 0 && activeIdx + 1 < lyricsLines.length
      ? lyricsLines[activeIdx + 1]?.text || ''
      : '';

  const controlsBlock = (
    <div className="w-full max-w-md mx-auto space-y-3 sm:space-y-4">
      {trackError && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-100 text-center">
          {trackError}
        </div>
      )}

      {/* Seekbar */}
      <div className="space-y-1.5">
        <div className="relative h-6 flex items-center group">
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-orange-400 via-rose-400 to-amber-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 100}
            step={0.1}
            value={Math.min(activeTime, effectiveDuration || 100)}
            onChange={(e) => {
              const val = Number(e.target.value);
              setSmoothTime(val);
              seek(val);
            }}
            aria-label="播放进度"
            className="music-slider absolute inset-0 w-full h-full cursor-pointer opacity-0 sm:group-hover:opacity-100 transition-opacity"
          />
        </div>
        <div className="flex justify-between text-[11px] text-zinc-400 tabular-nums">
          <span>{formatTime(activeTime)}</span>
          <span>{formatTime(effectiveDuration)}</span>
        </div>
      </div>

      {/* Primary Controls */}
      <div className="flex items-center justify-center gap-4 sm:gap-5">
        <button
          type="button"
          onClick={cyclePlayMode}
          title="切换播放模式"
          className="p-2.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          {playMode === 'single' ? (
            <Repeat1 size={18} className="text-orange-400" />
          ) : playMode === 'shuffle' ? (
            <Shuffle size={18} className="text-orange-400" />
          ) : playMode === 'sequence' ? (
            <ArrowRight size={18} />
          ) : (
            <Repeat size={18} />
          )}
        </button>

        <button
          type="button"
          onClick={prev}
          className="p-3 rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
          title="上一曲"
        >
          <SkipBack size={22} />
        </button>

        <button
          type="button"
          onClick={togglePlay}
          className="w-14 h-14 sm:w-15 sm:h-15 flex items-center justify-center rounded-full bg-gradient-to-tr from-orange-500 via-rose-500 to-amber-400 text-white shadow-lg shadow-orange-500/35 hover:brightness-110 transition-all"
          title={isPlaying ? '暂停' : '播放'}
        >
          {isLoadingTrack ? (
            <Loader2 size={24} className="animate-spin" />
          ) : isPlaying ? (
            <Pause size={24} className="fill-current" />
          ) : (
            <Play size={24} className="fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={next}
          className="p-3 rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
          title="下一曲"
        >
          <SkipForward size={22} />
        </button>

        <button
          type="button"
          onClick={() => startDownload(currentSong)}
          className="p-2.5 rounded-full text-zinc-400 hover:text-orange-300 hover:bg-white/10 transition-colors"
          title="下载歌曲（附带封面与歌词）"
        >
          <Download size={18} />
        </button>
      </div>

      {/* Desktop extra action pills */}
      <div className="hidden lg:flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => startDownload(currentSong)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-orange-500/25 border border-white/10 hover:border-orange-400/40 text-xs font-medium text-zinc-100 transition-colors"
        >
          <Download size={14} />
          <span>下载歌曲</span>
        </button>

        {lyricsRaw && (
          <button
            type="button"
            onClick={() => downloadLyricsLrc(currentSong, lyricsRaw)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-zinc-200 transition-colors"
          >
            <FileText size={14} />
            <span>保存歌词</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`fixed inset-0 z-50 h-[100dvh] flex flex-col bg-[#07070a] overflow-hidden safe-top ${
        lite ? '' : 'animate-drawer-up'
      }`}
    >
      {/* Lightweight static ambient backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {!lite && currentSong.cover ? (
          <img
            src={currentSong.cover}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover blur-2xl opacity-22 saturate-150 scale-110"
          />
        ) : (
          <div className="w-full h-full aurora-bg opacity-80" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/72 to-black/92" />
      </div>

      {/* Top Bar with Mobile Cover/Lyrics Switcher */}
      <div className="relative z-10 shrink-0 flex items-center justify-between px-4 sm:px-10 py-3 sm:py-4 gap-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-medium text-zinc-100 transition-colors"
        >
          <ChevronDown size={16} />
          <span className="hidden sm:inline">收起</span>
        </button>

        {/* Mobile segmented switcher: Cover | Lyrics */}
        <div className="lg:hidden inline-flex p-0.5 rounded-full bg-white/[0.08] border border-white/10">
          <button
            type="button"
            onClick={() => setMobileTab('cover')}
            className={`px-4 py-1 rounded-full text-xs font-medium transition-colors ${
              mobileTab === 'cover' ? 'bg-white/20 text-white' : 'text-zinc-400'
            }`}
          >
            封面
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className={`px-4 py-1 rounded-full text-xs font-medium transition-colors ${
              mobileTab === 'lyrics' ? 'bg-white/20 text-white' : 'text-zinc-400'
            }`}
          >
            歌词
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className={`hidden sm:inline-block px-2.5 py-1 rounded-full border ${provider.badgeClass}`}>
            {provider.label}
          </span>
          {grantedQuality > 0 && (
            <span className="px-2.5 py-1 rounded-full border border-orange-400/30 bg-orange-500/15 text-orange-200 font-semibold">
              {getQualityLabel(grantedQuality)}
            </span>
          )}
        </div>
      </div>

      {/* Main Responsive Stage: 2-column on desktop, single-pane tabbed on mobile */}
      <div className="relative z-10 flex-1 min-h-0 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 lg:gap-8 px-5 sm:px-12 overflow-hidden">
        {/* Left Pane (Desktop always visible; Mobile visible when mobileTab === 'cover') */}
        <div
          className={`lg:col-span-5 flex-col items-center justify-center gap-4 sm:gap-5 min-h-0 ${
            mobileTab === 'cover' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className={`relative flex items-center justify-center ${lite ? '' : 'pr-12 sm:pr-20'}`}>
            {!lite && (
              <div
                className={`absolute right-0 w-44 h-44 sm:w-64 sm:h-64 rounded-full border border-white/15 shadow-2xl shadow-black/80 flex items-center justify-center transition-transform duration-500 ${
                  isPlaying ? 'translate-x-4 sm:translate-x-5' : '-translate-x-2'
                }`}
              >
                <div
                  className="w-full h-full rounded-full vinyl-grooves flex items-center justify-center animate-vinyl-spin"
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                >
                  <div className="relative w-16 h-16 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-zinc-900">
                    {currentSong.cover ? (
                      <img
                        src={currentSong.cover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-orange-500 to-rose-600 flex items-center justify-center">
                        <Disc3 size={24} className="text-white/80" />
                      </div>
                    )}
                    <div className="absolute inset-0 m-auto w-3 h-3 rounded-full bg-zinc-950 border border-white/20" />
                  </div>
                </div>
              </div>
            )}

            <div className="relative z-10">
              <CoverImage
                src={currentSong.cover}
                alt={currentSong.name}
                className="w-48 h-48 sm:w-68 sm:h-68 shadow-[0_20px_50px_rgba(0,0,0,0.75)] ring-1 ring-white/15"
                roundedClass="rounded-2xl"
                iconSize={56}
              />
            </div>
          </div>

          {/* Title & Metadata */}
          <div className="text-center max-w-md w-full space-y-1">
            <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-white truncate px-2">
              {currentSong.name}
            </h2>
            <p className="text-sm sm:text-base text-zinc-200/85 truncate font-medium px-2">
              {currentSong.artist || '未知歌手'}
            </p>

            {(currentSong.album || currentSong.date || currentSong.lyricist || currentSong.composer) && (
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 pt-0.5 text-[11px] sm:text-xs text-zinc-400 px-2">
                {currentSong.album && <span className="truncate max-w-[180px]">专辑 · {currentSong.album}</span>}
                {currentSong.date && <span>{currentSong.date}</span>}
                {currentSong.lyricist && <span className="hidden sm:inline">词 · {currentSong.lyricist}</span>}
                {currentSong.composer && <span className="hidden sm:inline">曲 · {currentSong.composer}</span>}
              </div>
            )}

            {!lite && (
              <div className="h-3.5 flex items-end justify-center gap-1 pt-1">
                {WAVE_BARS.map((bar, idx) => (
                  <span
                    key={idx}
                    className="w-[3px] h-full rounded-full bg-gradient-to-t from-orange-500 to-rose-400 origin-bottom"
                    style={{
                      opacity: isPlaying ? 0.85 : 0.22,
                      transform: isPlaying ? undefined : `scaleY(${bar.min})`,
                      animation: isPlaying
                        ? `eq-bar ${bar.dur} ease-in-out ${bar.delay} infinite`
                        : 'none',
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Mobile 2-line live lyric preview (tap to jump to full lyrics tab) */}
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className="lg:hidden w-full max-w-sm px-4 py-2 rounded-2xl bg-white/[0.04] active:bg-white/[0.08] text-center space-y-1 transition-colors"
          >
            <p className="text-xs font-medium text-orange-200 truncate">
              {currentLinePreview || (isLyricsLoading ? '歌词加载中...' : '点击查看歌词')}
            </p>
            {nextLinePreview && (
              <p className="text-[11px] text-zinc-400 truncate">{nextLinePreview}</p>
            )}
          </button>

          {/* Desktop Controls inside Left Pane */}
          <div className="hidden lg:block w-full">{controlsBlock}</div>
        </div>

        {/* Right Pane: Synced Scrolling Lyrics (Desktop always visible; Mobile visible when mobileTab === 'lyrics') */}
        <div
          className={`lg:col-span-7 flex-col min-h-0 relative ${
            mobileTab === 'lyrics' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Compact mobile header when reading lyrics */}
          <div className="lg:hidden shrink-0 flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{currentSong.name}</p>
              <p className="text-[11px] text-zinc-400 truncate">{currentSong.artist || '未知歌手'}</p>
            </div>
            {lyricsRaw && (
              <button
                type="button"
                onClick={() => downloadLyricsLrc(currentSong, lyricsRaw)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] text-[11px] text-zinc-200"
              >
                <FileText size={12} />
                <span>保存歌词</span>
              </button>
            )}
          </div>

          <div
            ref={containerRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            className={`flex-1 overflow-y-auto px-2 sm:px-8 py-[18vh] sm:py-[24vh] space-y-3.5 sm:space-y-4 text-center lg:text-left no-scrollbar ${
              lite ? '' : 'lyrics-mask'
            }`}
          >
            {isLyricsLoading && lyricsLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20 text-zinc-300/80 text-sm">
                <Loader2 size={24} className="animate-spin text-orange-400" />
                <span>歌词加载中...</span>
              </div>
            ) : lyricsLines.length === 0 ? (
              <div className="py-24 text-zinc-400/70 text-sm sm:text-base font-medium">
                纯音乐或暂无歌词，静心聆听
              </div>
            ) : (
              <>
                {showIntroDots && (
                  <div className="flex items-center justify-center lg:justify-start gap-2.5 px-3 py-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-300/90 interlude-dot-1" />
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-300/90 interlude-dot-2" />
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-300/90 interlude-dot-3" />
                  </div>
                )}

                {lyricsLines.map((line, i) => {
                  const isActive = lyricsIsTimed && i === activeIdx;
                  const dist = lyricsIsTimed && activeIdx >= 0 ? Math.abs(i - activeIdx) : 0;

                  let opacity = 0.85;
                  let scale = 1;
                  if (lyricsIsTimed && activeIdx >= 0) {
                    if (isActive) {
                      opacity = 1;
                      scale = lite ? 1 : 1.03;
                    } else if (userScrolling) {
                      opacity = 0.68;
                      scale = 0.98;
                    } else if (dist === 1) {
                      opacity = 0.56;
                      scale = lite ? 1 : 0.97;
                    } else if (dist === 2) {
                      opacity = 0.36;
                      scale = lite ? 1 : 0.95;
                    } else {
                      opacity = 0.22;
                      scale = lite ? 1 : 0.93;
                    }
                  }

                  const lineDur = Math.max(0.25, line.endTime - line.time);
                  const linePct =
                    !lite && isActive
                      ? Math.max(0, Math.min(100, ((activeTime - line.time) / lineDur) * 100))
                      : 0;

                  return (
                    <button
                      key={`${line.time}-${i}`}
                      ref={(el) => {
                        lineRefs.current[i] = el;
                      }}
                      type="button"
                      disabled={!lyricsIsTimed}
                      onClick={() => {
                        if (lyricsIsTimed) {
                          setUserScrolling(false);
                          setSmoothTime(line.time);
                          seek(line.time);
                        }
                      }}
                      style={{
                        opacity,
                        transform: scale === 1 ? undefined : `scale(${scale})`,
                      }}
                      className={`group/line relative block w-full text-center lg:text-left rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2 origin-center lg:origin-left ${
                        lite ? '' : 'transition-[transform,opacity] duration-300 ease-out'
                      } ${
                        lyricsIsTimed
                          ? 'cursor-pointer hover:!opacity-100 hover:bg-white/[0.05]'
                          : 'cursor-default'
                      }`}
                    >
                      {lyricsIsTimed && (
                        <span className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-300/80 bg-white/10 px-2 py-0.5 rounded-full opacity-0 group-hover/line:opacity-100 transition-opacity">
                          {formatTime(line.time)}
                        </span>
                      )}

                      {!lite && isActive && line.words && line.words.length > 0 ? (
                        <span className="inline-flex flex-wrap justify-center lg:justify-start text-xl sm:text-3xl font-bold leading-snug tracking-tight sm:pr-14">
                          {line.words.map((w, wi) => {
                            const wDur = Math.max(0.08, w.endTime - w.time);
                            const wPct = Math.max(
                              0,
                              Math.min(100, ((activeTime - w.time) / wDur) * 100)
                            );
                            return (
                              <span
                                key={wi}
                                className="lyric-sweep-text inline-block"
                                style={{
                                  backgroundImage: `linear-gradient(90deg, #ffffff 0%, #fdba74 ${wPct}%, rgba(255,255,255,0.34) ${wPct}%)`,
                                }}
                              >
                                {w.text}
                              </span>
                            );
                          })}
                        </span>
                      ) : !lite && isActive ? (
                        <span
                          className="lyric-sweep-text inline-block text-xl sm:text-3xl font-bold leading-snug tracking-tight sm:pr-14"
                          style={{
                            backgroundImage: `linear-gradient(90deg, #ffffff 0%, #fed7aa ${linePct}%, rgba(255,255,255,0.42) ${linePct}%)`,
                          }}
                        >
                          {line.text}
                        </span>
                      ) : isActive ? (
                        <span className="block text-xl sm:text-3xl font-bold text-orange-300 leading-snug sm:pr-14">
                          {line.text}
                        </span>
                      ) : (
                        <span className="block text-base sm:text-xl font-semibold text-white/90 leading-relaxed sm:pr-14">
                          {line.text}
                        </span>
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Persistent Mobile Bottom Controls Dock */}
      <div className="relative z-10 lg:hidden shrink-0 px-5 pt-2 pb-5 safe-bottom border-t border-white/[0.06] bg-black/35">
        {controlsBlock}
      </div>
    </div>
  );
};
