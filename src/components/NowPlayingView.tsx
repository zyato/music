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
  { delay: '0.15s', dur: '0.82s', min: 0.32 },
  { delay: '0.36s', dur: '0.68s', min: 0.22 },
];

export const NowPlayingView: React.FC<NowPlayingViewProps> = ({ open, onClose }) => {
  const {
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
    togglePlay,
    seek,
    next,
    prev,
    cyclePlayMode,
    startDownload,
  } = usePlayer();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollAnimRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const [userScrolling, setUserScrolling] = useState(false);
  const [smoothTime, setSmoothTime] = useState(currentTime);

  // 60fps continuous time sync for silky word-by-word & line-sweep lyrics
  useEffect(() => {
    setSmoothTime(currentTime);
    if (!open || !isPlaying) return;

    let rafId = 0;
    const tick = () => {
      setSmoothTime(getPreciseTime());
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isPlaying, currentTime, getPreciseTime]);

  const activeIdx = useMemo(
    () => (lyricsIsTimed ? findActiveLyricIndex(lyricsLines, smoothTime) : -1),
    [lyricsIsTimed, lyricsLines, smoothTime]
  );

  // Custom cubic ease-out scroll animation for fluid Apple Music-like lyric gliding
  const glideScrollTo = useCallback((targetTop: number) => {
    const box = containerRef.current;
    if (!box) return;
    if (scrollAnimRef.current) window.cancelAnimationFrame(scrollAnimRef.current);

    const startTop = box.scrollTop;
    const clampedTarget = Math.max(0, Math.min(targetTop, box.scrollHeight - box.clientHeight));
    const delta = clampedTarget - startTop;
    if (Math.abs(delta) < 1.5) return;

    const durationMs = 540;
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
  }, []);

  useEffect(() => {
    if (!open || !lyricsIsTimed || activeIdx < 0 || userScrolling) return;
    const el = lineRefs.current[activeIdx];
    const box = containerRef.current;
    if (!el || !box) return;

    const targetTop = el.offsetTop - box.clientHeight * 0.36 + el.clientHeight / 2;
    glideScrollTo(targetTop);
  }, [activeIdx, open, lyricsIsTimed, userScrolling, glideScrollTo]);

  useEffect(() => {
    return () => {
      if (scrollAnimRef.current) window.cancelAnimationFrame(scrollAnimRef.current);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  if (!open || !currentSong) return null;

  const provider = getProviderMeta(currentSong.source);
  const effectiveDuration = duration || currentSong.duration || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (smoothTime / effectiveDuration) * 100) : 0;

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
    lyricsIsTimed && lyricsLines.length > 0 && activeIdx === -1 && lyricsLines[0].time > 1.2;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#07070a] overflow-hidden animate-drawer-up">
      {/* Dynamic multi-layer ambient album-art glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {currentSong.cover ? (
          <>
            <img
              src={currentSong.cover}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute -inset-12 w-[calc(100%+6rem)] h-[calc(100%+6rem)] object-cover blur-[90px] opacity-35 saturate-180 scale-110 transition-all duration-1000 animate-aurora-1"
            />
            <img
              src={currentSong.cover}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-[140px] opacity-25 saturate-200 rotate-180 scale-125 animate-aurora-2"
            />
          </>
        ) : (
          <div className="absolute -top-32 -left-24 w-[36rem] h-[36rem] rounded-full bg-orange-600/20 blur-[130px] animate-aurora-1" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/65 to-black/90" />
      </div>

      {/* Top minimal bar */}
      <div className="relative z-10 flex items-center justify-between px-5 sm:px-10 py-4">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-medium text-zinc-100 backdrop-blur-md transition-all hover:-translate-y-0.5"
        >
          <ChevronDown size={16} />
          <span>收起</span>
        </button>

        <div className="flex items-center gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full border backdrop-blur-md ${provider.badgeClass}`}>
            {provider.label}
          </span>
          {grantedQuality > 0 && (
            <span className="px-2.5 py-1 rounded-full border border-orange-400/30 bg-orange-500/15 text-orange-200 font-semibold backdrop-blur-md">
              {getQualityLabel(grantedQuality)}
            </span>
          )}
        </div>
      </div>

      {/* Main Split Stage */}
      <div className="relative z-10 flex-1 min-h-0 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 px-6 sm:px-12 pb-8 pt-2 overflow-y-auto lg:overflow-hidden">
        {/* Left: Spinning Vinyl Sleeve + Song Details + Controls */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center gap-6">
          {/* Album Sleeve + Peeking Rotating Vinyl Disc */}
          <div className="relative flex items-center justify-center pr-8 sm:pr-12">
            {/* Soft breathing glow behind cover */}
            <div
              className={`absolute -inset-6 rounded-full bg-gradient-to-tr from-orange-500/35 via-rose-500/25 to-amber-300/25 blur-3xl transition-all duration-1000 ${
                isPlaying ? 'opacity-85 scale-105' : 'opacity-25 scale-95'
              }`}
            />

            {/* Rotating Vinyl Record peeking to the right */}
            <div
              className={`absolute right-0 w-52 h-52 sm:w-64 sm:h-64 rounded-full vinyl-grooves border border-white/15 shadow-2xl shadow-black/80 flex items-center justify-center transition-transform duration-700 ${
                isPlaying ? 'translate-x-2' : '-translate-x-5'
              }`}
            >
              <div
                className="w-full h-full rounded-full flex items-center justify-center animate-vinyl-spin"
                style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
              >
                {/* Specular sheen across vinyl */}
                <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-transparent via-white/[0.08] to-transparent pointer-events-none" />
                {/* Center artwork label */}
                <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-zinc-900 shadow-inner">
                  {currentSong.cover ? (
                    <img
                      src={currentSong.cover}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-orange-500 to-rose-600 flex items-center justify-center">
                      <Disc3 size={28} className="text-white/80" />
                    </div>
                  )}
                  <div className="absolute inset-0 m-auto w-3.5 h-3.5 rounded-full bg-zinc-950 border border-white/20" />
                </div>
              </div>
            </div>

            {/* Front Album Sleeve */}
            <div
              className={`relative z-10 transition-transform duration-700 ease-out ${
                isPlaying ? 'scale-100' : 'scale-[0.97]'
              }`}
            >
              <CoverImage
                src={currentSong.cover}
                alt={currentSong.name}
                className="w-56 h-56 sm:w-68 sm:h-68 shadow-[0_24px_60px_rgba(0,0,0,0.8)] ring-1 ring-white/15"
                roundedClass="rounded-2xl"
                iconSize={64}
              />
              {/* Subtle glass highlight edge */}
              <div className="pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-br from-white/15 via-transparent to-black/25" />
            </div>
          </div>

          {/* Title & Metadata */}
          <div className="text-center max-w-md w-full space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white truncate">
              {currentSong.name}
            </h2>
            <p className="text-sm sm:text-base text-zinc-200/85 truncate font-medium">
              {currentSong.artist || '未知歌手'}
            </p>

            {(currentSong.album || currentSong.date || currentSong.lyricist || currentSong.composer) && (
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 text-xs text-zinc-400">
                {currentSong.album && <span>专辑 · {currentSong.album}</span>}
                {currentSong.date && <span>{currentSong.date}</span>}
                {currentSong.lyricist && <span>词 · {currentSong.lyricist}</span>}
                {currentSong.composer && <span>曲 · {currentSong.composer}</span>}
              </div>
            )}

            {/* Animated Soundwave Bars */}
            <div className="h-5 flex items-end justify-center gap-1 pt-2">
              {WAVE_BARS.map((bar, idx) => (
                <span
                  key={idx}
                  className="w-[3px] h-full rounded-full bg-gradient-to-t from-orange-500 to-rose-400 origin-bottom transition-opacity duration-500"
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
          </div>

          {trackError && (
            <div className="max-w-md w-full rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-100 text-center backdrop-blur-md">
              {trackError}
            </div>
          )}

          {/* Glowing Seekbar */}
          <div className="w-full max-w-md space-y-2">
            <div className="relative h-5 flex items-center group">
              <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-orange-400 via-rose-400 to-amber-300 shadow-[0_0_12px_rgba(251,146,60,0.8)]"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={effectiveDuration || 100}
                step={0.05}
                value={Math.min(smoothTime, effectiveDuration || 100)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSmoothTime(val);
                  seek(val);
                }}
                aria-label="播放进度"
                className="music-slider absolute inset-0 w-full h-full cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
              />
            </div>
            <div className="flex justify-between text-[11px] text-zinc-400 tabular-nums">
              <span>{formatTime(smoothTime)}</span>
              <span>{formatTime(effectiveDuration)}</span>
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={cyclePlayMode}
              title="切换播放模式"
              className="p-2.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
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
              className="p-3 rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-all active:scale-95"
              title="上一曲"
            >
              <SkipBack size={22} />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className="w-15 h-15 flex items-center justify-center rounded-full bg-gradient-to-tr from-orange-500 via-rose-500 to-amber-400 text-white shadow-[0_0_32px_rgba(249,115,22,0.45)] hover:scale-105 active:scale-95 transition-all"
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
              className="p-3 rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-all active:scale-95"
              title="下一曲"
            >
              <SkipForward size={22} />
            </button>

            <button
              type="button"
              onClick={() => startDownload(currentSong)}
              className="p-2.5 rounded-full text-zinc-400 hover:text-orange-300 hover:bg-white/10 transition-all"
              title="下载歌曲（自动附带封面与歌词）"
            >
              <Download size={18} />
            </button>
          </div>

          {/* Secondary Action Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => startDownload(currentSong)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-orange-500/25 border border-white/10 hover:border-orange-400/40 text-xs font-medium text-zinc-100 backdrop-blur-md transition-all hover:-translate-y-0.5"
            >
              <Download size={14} />
              <span>下载歌曲</span>
            </button>

            {lyricsRaw && (
              <button
                type="button"
                onClick={() => downloadLyricsLrc(currentSong, lyricsRaw)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-zinc-200 backdrop-blur-md transition-all hover:-translate-y-0.5"
              >
                <FileText size={14} />
                <span>保存歌词</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Apple Music-Style Depth-Blurred & Flowing Synced Lyrics */}
        <div className="lg:col-span-7 flex flex-col min-h-[380px] lg:min-h-0 relative">
          <div
            ref={containerRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            className="flex-1 overflow-y-auto px-3 sm:px-8 py-[26vh] space-y-5 text-center lg:text-left no-scrollbar lyrics-mask"
          >
            {isLyricsLoading && lyricsLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20 text-zinc-300/80 text-sm">
                <Loader2 size={24} className="animate-spin text-orange-400" />
                <span>歌词加载中...</span>
              </div>
            ) : lyricsLines.length === 0 ? (
              <div className="py-24 text-zinc-400/70 text-base font-medium">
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

                  // Depth-of-field blur & scale curve (lifts immediately when user manually scrolls)
                  let blurPx = 0;
                  let opacity = 0.85;
                  let scale = 1;
                  if (lyricsIsTimed && activeIdx >= 0) {
                    if (isActive) {
                      blurPx = 0;
                      opacity = 1;
                      scale = 1.03;
                    } else if (userScrolling) {
                      blurPx = 0;
                      opacity = 0.68;
                      scale = 0.98;
                    } else if (dist === 1) {
                      blurPx = 0.6;
                      opacity = 0.56;
                      scale = 0.96;
                    } else if (dist === 2) {
                      blurPx = 1.3;
                      opacity = 0.34;
                      scale = 0.93;
                    } else {
                      blurPx = 2.1;
                      opacity = 0.18;
                      scale = 0.9;
                    }
                  }

                  // Compute line-level sweep progress (0..100%)
                  const lineDur = Math.max(0.25, line.endTime - line.time);
                  const linePct = isActive
                    ? Math.max(0, Math.min(100, ((smoothTime - line.time) / lineDur) * 100))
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
                        filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                        transform: `scale(${scale})`,
                      }}
                      className={`group/line relative block w-full text-center lg:text-left rounded-2xl px-3.5 py-2 transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] origin-center lg:origin-left ${
                        lyricsIsTimed
                          ? 'cursor-pointer hover:!opacity-100 hover:!blur-none hover:bg-white/[0.05]'
                          : 'cursor-default'
                      }`}
                    >
                      {/* Hover timestamp jump indicator */}
                      {lyricsIsTimed && (
                        <span className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-300/80 bg-white/10 px-2 py-0.5 rounded-full opacity-0 group-hover/line:opacity-100 transition-opacity">
                          {formatTime(line.time)}
                        </span>
                      )}

                      {isActive && line.words && line.words.length > 0 ? (
                        <span className="inline-flex flex-wrap justify-center lg:justify-start text-2xl sm:text-3xl font-bold leading-snug tracking-tight drop-shadow-[0_0_24px_rgba(251,146,60,0.35)] pr-0 sm:pr-14">
                          {line.words.map((w, wi) => {
                            const wDur = Math.max(0.08, w.endTime - w.time);
                            const wPct = Math.max(
                              0,
                              Math.min(100, ((smoothTime - w.time) / wDur) * 100)
                            );
                            const singing = wPct > 0 && wPct < 100;
                            return (
                              <span
                                key={wi}
                                className="lyric-sweep-text inline-block transition-transform duration-150"
                                style={{
                                  transform: singing ? 'translateY(-1.5px)' : 'translateY(0px)',
                                  backgroundImage: `linear-gradient(90deg, #ffffff 0%, #fdba74 ${wPct}%, rgba(255,255,255,0.34) ${wPct}%)`,
                                }}
                              >
                                {w.text}
                              </span>
                            );
                          })}
                        </span>
                      ) : isActive ? (
                        <span
                          className="lyric-sweep-text inline-block text-2xl sm:text-3xl font-bold leading-snug tracking-tight drop-shadow-[0_0_24px_rgba(251,146,60,0.35)] pr-0 sm:pr-14"
                          style={{
                            backgroundImage: `linear-gradient(90deg, #ffffff 0%, #fed7aa ${linePct}%, rgba(255,255,255,0.42) ${linePct}%)`,
                          }}
                        >
                          {line.text}
                        </span>
                      ) : (
                        <span className="block text-lg sm:text-xl font-semibold text-white/90 leading-relaxed pr-0 sm:pr-14">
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
    </div>
  );
};
