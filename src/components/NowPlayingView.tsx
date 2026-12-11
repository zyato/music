import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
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
  Volume1,
  Volume2,
  VolumeX,
  ArrowRight,
  Disc3,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { downloadLyricsLrc } from '../api/downloader';
import {
  QUALITY_OPTIONS,
  clampQualityForSource,
  getEffectiveMotionMode,
  getQualityLabel,
  getSupportedQualitiesForSource,
  nextMotionMode,
} from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import { formatTime, getProviderMeta } from '../utils/format';
import { findActiveLyricIndex } from '../utils/lrcParser';
import type { ParsedLyricLine, ProviderId, Song } from '../types/music';
import { DefaultAlbumCover } from './CoverImage';
import runningDogGif from '../assets/running-dog.gif';
import runningDogStill from '../assets/running-dog-still.png';
import {
  AmbientParticlesCanvas,
  RadialSpectrumCanvas,
  SpectrumWaveBar,
} from './DynamicStageCanvas';

const WORD_SWEEP_BG =
  'linear-gradient(90deg, #ffffff 0%, #fdba74 50%, rgba(255,255,255,0.34) 50%, rgba(255,255,255,0.34) 100%)';
const LINE_SWEEP_BG =
  'linear-gradient(90deg, #ffffff 0%, #fed7aa 50%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0.42) 100%)';

interface LyricLineRowProps {
  index: number;
  line: ParsedLyricLine;
  isActive: boolean;
  opacity: number;
  scale: number;
  lite: boolean;
  lyricsIsTimed: boolean;
  /** Attached only on the active row so rAF updates karaoke sweep via direct DOM mutation (0 React re-renders) */
  activeSweepRef?: React.RefObject<HTMLSpanElement | null>;
  onSelectLine: (lineTime: number) => void;
  setRowRef: (index: number, el: HTMLButtonElement | null) => void;
}

const LyricLineRow: React.FC<LyricLineRowProps> = React.memo(
  ({
    index,
    line,
    isActive,
    opacity,
    scale,
    lite,
    lyricsIsTimed,
    activeSweepRef,
    onSelectLine,
    setRowRef,
  }) => {
    return (
      <button
        ref={(el) => setRowRef(index, el)}
        type="button"
        disabled={!lyricsIsTimed}
        onClick={() => {
          if (lyricsIsTimed) onSelectLine(line.time);
        }}
        style={{
          opacity,
          transform: scale === 1 ? undefined : `scale(${scale})`,
        }}
        className={`group/line relative block w-full text-center lg:text-left rounded-2xl px-3.5 py-2 sm:px-5 sm:py-2.5 origin-center lg:origin-left transition-[transform,opacity,background-color] duration-300 ease-out ${
          !lite && isActive ? 'bg-white/[0.055] ring-1 ring-white/[0.09]' : ''
        } ${
          lyricsIsTimed
            ? 'cursor-pointer hover:!opacity-100 hover:bg-white/[0.06]'
            : 'cursor-default'
        }`}
      >
        {/* Desktop Active Glow Accent Bar */}
        {!lite && isActive && (
          <span
            aria-hidden="true"
            className="hidden lg:block absolute left-1.5 top-3 bottom-3 w-1 rounded-full bg-gradient-to-b from-orange-400 via-rose-400 to-amber-300 shadow-[0_0_12px_rgba(251,146,60,0.8)]"
          />
        )}

        {lyricsIsTimed && (
          <span className="hidden sm:inline-block absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-200/90 bg-white/12 px-2.5 py-0.5 rounded-full opacity-0 group-hover/line:opacity-100 transition-opacity">
            {formatTime(line.time)}
          </span>
        )}

        {isActive && line.words && line.words.length > 0 ? (
          <span
            ref={activeSweepRef}
            data-sweep-mode="words"
            className="inline-flex flex-wrap justify-center lg:justify-start text-lg sm:text-2xl font-bold leading-snug tracking-tight sm:pr-14"
          >
            {line.words.map((w, wi) => (
              <span
                key={wi}
                data-ws={w.time}
                data-we={w.endTime}
                className="lyric-sweep-text inline-block"
                style={{
                  backgroundImage: WORD_SWEEP_BG,
                  backgroundSize: '200% 100%',
                  backgroundPosition: '100% 0%',
                }}
              >
                {w.text}
              </span>
            ))}
          </span>
        ) : isActive ? (
          <span
            ref={activeSweepRef}
            data-sweep-mode="line"
            data-ls={line.time}
            data-le={line.endTime}
            className="lyric-sweep-text inline-block text-lg sm:text-2xl font-bold leading-snug tracking-tight sm:pr-14"
            style={{
              backgroundImage: LINE_SWEEP_BG,
              backgroundSize: '200% 100%',
              backgroundPosition: '100% 0%',
            }}
          >
            {line.text}
          </span>
        ) : (
          <span className="block text-lg sm:text-2xl font-bold text-white/90 leading-snug tracking-tight sm:pr-14">
            {line.text}
          </span>
        )}
      </button>
    );
  }
);
LyricLineRow.displayName = 'LyricLineRow';

interface NowPlayingViewProps {
  open: boolean;
  onClose: () => void;
}

export const NowPlayingView: React.FC<NowPlayingViewProps> = ({ open, onClose }) => {
  const {
    config,
    updateConfig,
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
    lyricsLines,
    lyricsIsTimed,
    isLyricsLoading,
    lyricOffset,
    adjustLyricOffset,
    resetLyricOffset,
    downloadPromptSong,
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
  } = usePlayer();

  const motionMode = getEffectiveMotionMode(config);
  /** Full dynamic effects (vinyl, radial spectrum, blur, 3D cover, sonar ring) only in 'full' mode */
  const lite = motionMode !== 'full';
  /** Stardust sky + running dog enabled in both 'standard' and 'full' modes */
  const showBasicFX = motionMode !== 'lite';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollAnimRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const coverCardRef = useRef<HTMLDivElement | null>(null);
  const coverGlareRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);
  const animateDrawerOnOpenRef = useRef(false);
  const lastSongKeyRef = useRef('');
  const animateTrackInRef = useRef(false);
  const activeSweepRef = useRef<HTMLSpanElement | null>(null);
  // 2-slot ref arrays: slot 0 = desktop controls, slot 1 = mobile controls (avoids mobile overriding desktop refs)
  const seekFillRefs = useRef<(HTMLDivElement | null)[]>([null, null]);
  const seekMarkerRefs = useRef<(HTMLDivElement | null)[]>([null, null]);
  const seekInputRefs = useRef<(HTMLInputElement | null)[]>([null, null]);
  const seekTimeRefs = useRef<(HTMLSpanElement | null)[]>([null, null]);
  const lastSecTextRef = useRef<string>('');
  const [userScrolling, setUserScrolling] = useState(false);
  const [mobileTab, setMobileTab] = useState<'cover' | 'lyrics'>('cover');
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [lyricOffsetOpen, setLyricOffsetOpen] = useState(false);
  const [activeTopPopover, setActiveTopPopover] = useState<'none' | 'volume' | 'source' | 'quality'>('none');
  const [sourceSearchTarget, setSourceSearchTarget] = useState<ProviderId | null>(null);
  const [sourceCandidates, setSourceCandidates] = useState<Song[]>([]);
  const [sourceSearchLoading, setSourceSearchLoading] = useState(false);
  const [sourceSearchError, setSourceSearchError] = useState<string | null>(null);
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null);
  const topRightControlsRef = useRef<HTMLDivElement | null>(null);
  const sourceSearchAbortRef = useRef<AbortController | null>(null);

  const resetSourcePicker = useCallback(() => {
    sourceSearchAbortRef.current?.abort();
    sourceSearchAbortRef.current = null;
    setSourceSearchTarget(null);
    setSourceCandidates([]);
    setSourceSearchLoading(false);
    setSourceSearchError(null);
  }, []);

  const handleInspectProvider = useCallback(
    async (targetProvider: ProviderId) => {
      sourceSearchAbortRef.current?.abort();
      const ac = new AbortController();
      sourceSearchAbortRef.current = ac;

      setSourceSearchTarget(targetProvider);
      setSourceCandidates([]);
      setSourceSearchError(null);
      setSourceSearchLoading(true);

      try {
        const res = await searchSourceCandidates(targetProvider, ac.signal);
        if (ac.signal.aborted) return;
        if (res.error) {
          setSourceSearchError(res.error);
        } else {
          setSourceCandidates(res.candidates);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSourceSearchError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!ac.signal.aborted) {
          setSourceSearchLoading(false);
        }
      }
    },
    [searchSourceCandidates]
  );

  const songKey = currentSong ? `${currentSong.source}-${currentSong.id}-${currentSong.name}` : '';
  const effectiveDuration = duration || currentSong?.duration || 0;

  // Only animate drawer/stage entrance on actual open or track change, never when toggling lite <-> dynamic
  if (lite) {
    animateDrawerOnOpenRef.current = false;
    animateTrackInRef.current = false;
  } else {
    if (open && !wasOpenRef.current) {
      animateDrawerOnOpenRef.current = true;
    } else if (!open) {
      animateDrawerOnOpenRef.current = false;
    }
    if (songKey && songKey !== lastSongKeyRef.current) {
      animateTrackInRef.current = true;
    }
  }
  wasOpenRef.current = open;
  if (songKey) {
    lastSongKeyRef.current = songKey;
  }

  // Zero-Layout / Zero-setState DOM updater for seekbar + active lyric karaoke sweep
  const applyVisualTime = useCallback(
    (audioSec: number) => {
      const ratio = effectiveDuration > 0 ? Math.min(1, Math.max(0, audioSec / effectiveDuration)) : 0;
      const pct = ratio * 100;
      const fillTransform = `scaleX(${ratio.toFixed(4)})`;
      const markerTransform = `translate3d(${pct.toFixed(2)}%, 0, 0)`;
      const inputVal = String(Math.min(audioSec, effectiveDuration || 100));
      const nextTimeText = formatTime(audioSec);
      const timeChanged = nextTimeText !== lastSecTextRef.current;
      if (timeChanged) {
        lastSecTextRef.current = nextTimeText;
      }

      for (let slot = 0; slot < 2; slot++) {
        const fillEl = seekFillRefs.current[slot];
        if (fillEl) fillEl.style.transform = fillTransform;
        const markerEl = seekMarkerRefs.current[slot];
        if (markerEl) markerEl.style.transform = markerTransform;
        const inputEl = seekInputRefs.current[slot];
        if (inputEl) inputEl.value = inputVal;
        if (timeChanged) {
          const timeEl = seekTimeRefs.current[slot];
          if (timeEl) timeEl.textContent = nextTimeText;
        }
      }

      if (lyricsIsTimed) {
        const nextIdx = findActiveLyricIndex(lyricsLines, audioSec + lyricOffset);
        setActiveIdx((prev) => (prev === nextIdx ? prev : nextIdx));
      } else {
        setActiveIdx((prev) => (prev === -1 ? prev : -1));
      }

      const sweepEl = activeSweepRef.current;
      if (!sweepEl) return;
      const lyricSec = audioSec + lyricOffset;
      const mode = sweepEl.dataset.sweepMode;
      if (mode === 'line') {
        const ls = Number(sweepEl.dataset.ls || 0);
        const le = Number(sweepEl.dataset.le || ls + 0.25);
        const pctLine = Math.round(
          Math.max(0, Math.min(100, ((lyricSec - ls) / Math.max(0.25, le - ls)) * 100))
        );
        const pos = `${100 - pctLine}% 0%`;
        if (sweepEl.dataset.lp !== pos) {
          sweepEl.dataset.lp = pos;
          sweepEl.style.backgroundPosition = pos;
        }
      } else if (mode === 'words') {
        const children = sweepEl.children;
        for (let i = 0; i < children.length; i++) {
          const span = children[i] as HTMLElement;
          const ws = Number(span.dataset.ws || 0);
          const we = Number(span.dataset.we || ws + 0.08);
          const wPct = Math.round(
            Math.max(0, Math.min(100, ((lyricSec - ws) / Math.max(0.08, we - ws)) * 100))
          );
          const pos = `${100 - wPct}% 0%`;
          if (span.dataset.lp !== pos) {
            span.dataset.lp = pos;
            span.style.backgroundPosition = pos;
          }
        }
      }
    },
    [effectiveDuration, lyricOffset, lyricsIsTimed, lyricsLines]
  );

  // Sync once on open, track switch, pause/resume, lyric offset change, or active line change
  useEffect(() => {
    if (!open) return;
    lastSecTextRef.current = '';
    applyVisualTime(getPreciseTime());
  }, [open, songKey, activeIdx, isPlaying, lite, lyricOffset, lyricsLines, applyVisualTime, getPreciseTime]);

  // Single 125ms interval while playing (zero 60Hz rAF wakeups; halts when paused or tab hidden)
  useEffect(() => {
    if (!open || !isPlaying) return;

    let timerId: number | null = null;
    const stepMs = 125;

    const stop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const start = () => {
      if (document.hidden || timerId !== null) return;
      applyVisualTime(getPreciseTime());
      timerId = window.setInterval(() => {
        if (document.hidden) {
          stop();
          return;
        }
        applyVisualTime(getPreciseTime());
      }, stepMs);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [open, isPlaying, lite, getPreciseTime, applyVisualTime]);

  // Smooth cubic ease-out scroll in both dynamic and lightweight modes (runs only on line change)
  const glideScrollTo = useCallback(
    (targetTop: number) => {
      const box = containerRef.current;
      if (!box) return;
      if (scrollAnimRef.current) {
        window.cancelAnimationFrame(scrollAnimRef.current);
        scrollAnimRef.current = null;
      }

      const clampedTarget = Math.max(0, Math.min(targetTop, box.scrollHeight - box.clientHeight));
      const startTop = box.scrollTop;
      const delta = clampedTarget - startTop;
      if (Math.abs(delta) < 1.5) return;

      const durationMs = lite ? 380 : 500;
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

    const targetTop = el.offsetTop - box.clientHeight * 0.38 + el.clientHeight / 2;
    glideScrollTo(targetTop);
  }, [activeIdx, open, mobileTab, lyricsIsTimed, userScrolling, glideScrollTo]);

  useEffect(() => {
    return () => {
      if (scrollAnimRef.current) window.cancelAnimationFrame(scrollAnimRef.current);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (activeTopPopover !== 'source') {
      resetSourcePicker();
    }
  }, [activeTopPopover, resetSourcePicker]);

  useEffect(() => {
    resetSourcePicker();
  }, [songKey, resetSourcePicker]);

  useEffect(() => {
    return () => {
      sourceSearchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setActiveTopPopover('none');
      return;
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !downloadPromptSong) {
        if (activeTopPopover !== 'none') {
          setActiveTopPopover('none');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, onClose, downloadPromptSong, activeTopPopover]);

  useEffect(() => {
    if (activeTopPopover === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && !topRightControlsRef.current?.contains(target)) {
        setActiveTopPopover('none');
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [activeTopPopover]);

  const setRowRef = useCallback((index: number, el: HTMLButtonElement | null) => {
    lineRefs.current[index] = el;
  }, []);

  const handleSelectLyricLine = useCallback(
    (lineTime: number) => {
      const targetAudioTime = Math.max(0, lineTime - lyricOffset);
      setUserScrolling(false);
      applyVisualTime(targetAudioTime);
      seek(targetAudioTime);
    },
    [lyricOffset, seek, applyVisualTime]
  );

  if (!open || !currentSong) return null;

  const provider = getProviderMeta(currentSong.source);
  const hasValidCover = Boolean(currentSong.cover && failedCoverSrc !== currentSong.cover);
  const initialAudioTime = getPreciseTime();
  const initialRatio =
    effectiveDuration > 0 ? Math.min(1, Math.max(0, initialAudioTime / effectiveDuration)) : 0;
  const progressPct = initialRatio * 100;

  const handleManualScroll = () => {
    if (scrollAnimRef.current) {
      window.cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
    setUserScrolling(true);
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => setUserScrolling(false), 3800);
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lite || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 14;
    const ry = (px - 0.5) * 16;
    if (coverCardRef.current) {
      coverCardRef.current.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(1.03)`;
    }
    if (coverGlareRef.current) {
      coverGlareRef.current.style.opacity = '0.52';
      coverGlareRef.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.06) 42%, transparent 72%)`;
    }
  };

  const handleCoverPointerLeave = () => {
    if (coverCardRef.current) {
      coverCardRef.current.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)';
    }
    if (coverGlareRef.current) {
      coverGlareRef.current.style.opacity = '0.16';
      coverGlareRef.current.style.background =
        'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0.05) 42%, transparent 72%)';
    }
  };

  const toggleMotionMode = () => {
    const next = nextMotionMode(motionMode);
    updateConfig({ ...config, motionMode: next, reducedMotion: next === 'lite' });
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

  const offsetLabel =
    lyricOffset === 0
      ? '同步'
      : `${lyricOffset > 0 ? '+' : ''}${lyricOffset.toFixed(1)}s`;

  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.round(effectiveVolume * 100);
  const VolumeIcon =
    muted || effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  const renderControlsBlock = (slot: 0 | 1) => (
    <div className="w-full max-w-md mx-auto space-y-3 sm:space-y-4">
      {trackError && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 backdrop-blur-md px-3 py-2 text-xs text-rose-100 text-center">
          {trackError}
        </div>
      )}

      {/* Glowing Liquid Seekbar with Running Pet (pure GPU transform: scaleX + translate3d, 0 Layout) */}
      <div className="space-y-1.5 pt-4">
        <div className="relative h-6 flex items-center group">
          <div className="relative w-full h-1.5 group-hover:h-2 rounded-full bg-white/15 overflow-hidden transition-[height] duration-200">
            <div
              ref={(el) => {
                seekFillRefs.current[slot] = el;
              }}
              className={`relative w-full h-full origin-left rounded-full bg-gradient-to-r from-orange-400 via-rose-400 to-amber-300 ${
                !lite ? 'shadow-[0_0_16px_rgba(251,146,60,0.65)]' : ''
              }`}
              style={{ transform: `scaleX(${initialRatio.toFixed(4)})` }}
            />
          </div>

          {/* Single GPU-translated marker layer for Running Dog + Playhead Orb */}
          {(showBasicFX || !lite) && (
            <div
              ref={(el) => {
                seekMarkerRefs.current[slot] = el;
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{ transform: `translate3d(${progressPct.toFixed(2)}%, 0, 0)` }}
            >
              {showBasicFX && (
                <span className="absolute left-0 bottom-[calc(50%-10px)] -translate-x-1/2 select-none">
                  <img
                    src={isPlaying ? runningDogGif : runningDogStill}
                    alt=""
                    draggable={false}
                    className="w-11 h-11 sm:w-12 sm:h-12 object-contain"
                  />
                </span>
              )}

              {!lite && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 group-hover:w-3 group-hover:h-3 rounded-full bg-white shadow-[0_0_12px_rgba(253,186,116,0.95),0_0_24px_rgba(244,63,94,0.6)] transition-[width,height] duration-150" />
              )}
            </div>
          )}

          <input
            ref={(el) => {
              seekInputRefs.current[slot] = el;
            }}
            type="range"
            min={0}
            max={effectiveDuration || 100}
            step={0.1}
            defaultValue={Math.min(initialAudioTime, effectiveDuration || 100)}
            onChange={(e) => {
              const val = Number(e.target.value);
              applyVisualTime(val);
              seek(val);
            }}
            aria-label="播放进度"
            className="music-slider absolute inset-0 w-full h-full cursor-pointer opacity-0"
          />
        </div>
        <div className="flex justify-between text-[11px] text-zinc-300/80 tabular-nums font-medium">
          <span
            ref={(el) => {
              seekTimeRefs.current[slot] = el;
            }}
          >
            {formatTime(initialAudioTime)}
          </span>
          <span>{formatTime(effectiveDuration)}</span>
        </div>
      </div>

      {/* Primary Controls: 3-column symmetric grid keeps Prev / Play / Next strictly centered */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center w-full">
        <div className="flex items-center justify-end pr-4 sm:pr-5">
          <button
            type="button"
            onClick={cyclePlayMode}
            title="切换播放模式"
            className="p-2.5 rounded-full text-zinc-300/80 hover:text-white hover:bg-white/12 active:scale-95 transition-all"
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
        </div>

        <div className="flex items-center justify-center gap-4 sm:gap-5">
          <button
            type="button"
            onClick={prev}
            className="p-3 rounded-full text-zinc-100 hover:text-white hover:bg-white/12 active:scale-90 transition-all"
            title="上一曲"
          >
            <SkipBack size={22} />
          </button>

          {/* Hero Play/Pause Button with Single Sonar Pulse Ring */}
          <div className="relative flex items-center justify-center">
            {!lite && isPlaying && (
              <span className="pointer-events-none absolute inset-0 rounded-full border border-orange-400/50 animate-sonar-ring" />
            )}
            <button
              type="button"
              onClick={togglePlay}
              className={`relative z-10 w-14 h-14 sm:w-[62px] sm:h-[62px] flex items-center justify-center rounded-full bg-gradient-to-tr from-orange-500 via-rose-500 to-amber-400 text-white ring-1 ring-white/25 hover:brightness-110 hover:scale-105 active:scale-95 transition-all ${
                !lite
                  ? 'shadow-[0_0_32px_rgba(249,115,22,0.55),0_8px_24px_rgba(244,63,94,0.35)]'
                  : 'shadow-lg shadow-orange-500/35'
              }`}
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
          </div>

          <button
            type="button"
            onClick={next}
            className="p-3 rounded-full text-zinc-100 hover:text-white hover:bg-white/12 active:scale-90 transition-all"
            title="下一曲"
          >
            <SkipForward size={22} />
          </button>
        </div>

        <div className="flex items-center justify-start pl-4 sm:pl-5">
          <button
            type="button"
            onClick={() => startDownload(currentSong)}
            className="p-2.5 rounded-full text-zinc-300/80 hover:text-orange-300 hover:bg-white/12 active:scale-95 transition-all"
            title="下载歌曲（附带封面与歌词）"
          >
            <Download size={18} />
          </button>
        </div>
      </div>

      {/* Desktop extra action pills */}
      <div className="hidden lg:flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => startDownload(currentSong)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-orange-500/25 border border-white/12 hover:border-orange-400/45 text-xs font-medium text-zinc-100 transition-all hover:-translate-y-0.5 shadow-lg shadow-black/20"
        >
          <Download size={14} />
          <span>下载歌曲</span>
        </button>

        {lyricsRaw && (
          <button
            type="button"
            onClick={() => downloadLyricsLrc(currentSong, lyricsRaw, config.downloadSaveMode)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/12 text-xs text-zinc-100 transition-all hover:-translate-y-0.5 shadow-lg shadow-black/20"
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
      className={`fixed inset-0 z-50 h-[100dvh] flex flex-col bg-[#060609] overflow-hidden safe-top ${
        animateDrawerOnOpenRef.current ? 'animate-drawer-up' : ''
      }`}
    >
      {/* GPU-Friendly Dynamic Ambient Backdrop (Static cached cover blur + zero-blur radial aurora orbs) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {!lite ? (
          <>
            {hasValidCover ? (
              <img
                src={currentSong.cover}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setFailedCoverSrc(currentSong.cover || null)}
                className="absolute inset-0 w-full h-full object-cover blur-lg opacity-25 saturate-[1.5] scale-105 transform-gpu"
              />
            ) : (
              <div className="w-full h-full aurora-bg opacity-90" />
            )}

            {/* Static Zero-blur Radial Gradient Aurora Orbs (eliminates 60fps half-screen alpha overdraw) */}
            <div className="absolute -top-36 -left-28 w-[52vw] max-w-[640px] aspect-square rounded-full aurora-orb-warm opacity-60" />
            <div className="absolute -bottom-40 -right-24 w-[56vw] max-w-[680px] aspect-square rounded-full aurora-orb-cool opacity-55" />

            {/* Cinema-grade contrast vignette */}
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,8,12,0.34)_0%,rgba(6,6,9,0.76)_68%,rgba(5,5,8,0.94)_100%)]" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75" />

            {/* Pre-rendered Sprite Stardust Canvas (above dark vignette so stars stay crisp) */}
            <AmbientParticlesCanvas active={open && showBasicFX} isPlaying={isPlaying} />
          </>
        ) : (
          <>
            <div className="w-full h-full aurora-bg opacity-80" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/72 to-black/92" />
            {showBasicFX && <AmbientParticlesCanvas active={open && showBasicFX} isPlaying={isPlaying} />}
          </>
        )}
      </div>

      {/* Top Bar with Mobile Switcher, Volume, Motion, Source & Quality Controls */}
      <div className="relative z-30 shrink-0 flex items-center justify-between px-3 sm:px-10 py-3 sm:py-4 gap-1.5 sm:gap-2">
        <div className="flex items-center justify-start shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-white/[0.09] hover:bg-white/[0.16] border border-white/12 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
          >
            <ChevronDown size={16} />
            <span className="hidden sm:inline">收起</span>
          </button>
        </div>

        {/* Mobile segmented switcher: Cover | Lyrics */}
        <div className="lg:hidden inline-flex shrink-0 p-0.5 rounded-full bg-white/[0.09] border border-white/12">
          <button
            type="button"
            onClick={() => setMobileTab('cover')}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
              mobileTab === 'cover'
                ? 'bg-gradient-to-r from-orange-500/80 to-rose-500/80 text-white shadow'
                : 'text-zinc-300'
            }`}
          >
            封面
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
              mobileTab === 'lyrics'
                ? 'bg-gradient-to-r from-orange-500/80 to-rose-500/80 text-white shadow'
                : 'text-zinc-300'
            }`}
          >
            歌词
          </button>
        </div>

        <div
          ref={topRightControlsRef}
          className="flex items-center justify-end gap-1 sm:gap-2 text-xs"
        >
          {/* Compact Top-Right Volume Button + Downward Popover */}
          <div
            onWheel={(e) => {
              if (e.deltaY === 0) return;
              e.preventDefault();
              setVolume(effectiveVolume + (e.deltaY < 0 ? 0.05 : -0.05));
            }}
            className="relative"
          >
            <button
              type="button"
              onClick={() =>
                setActiveTopPopover((prev) => (prev === 'volume' ? 'none' : 'volume'))
              }
              title={`音量 ${volumePercent}%（滚轮可调）`}
              aria-label="音量调节"
              className={`inline-flex items-center justify-center px-2 sm:px-2.5 py-1.5 rounded-full border transition-colors cursor-pointer ${
                activeTopPopover === 'volume'
                  ? 'border-white/25 bg-white/[0.16] text-white'
                  : muted || effectiveVolume === 0
                  ? 'border-white/12 bg-white/[0.07] text-zinc-400 hover:bg-white/[0.14] hover:text-white'
                  : 'border-white/12 bg-white/[0.09] text-zinc-200 hover:bg-white/[0.16] hover:text-white'
              }`}
            >
              <VolumeIcon size={13} />
            </button>

            {activeTopPopover === 'volume' && (
              <div className="absolute right-0 top-full mt-2 z-40 flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-zinc-950/92 border border-white/14 shadow-2xl shadow-black/70 backdrop-blur-md">
                <button
                  type="button"
                  onClick={toggleMute}
                  title={muted || effectiveVolume === 0 ? '取消静音' : '静音'}
                  aria-label={muted || effectiveVolume === 0 ? '取消静音' : '静音'}
                  className="text-zinc-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  <VolumeIcon size={15} />
                </button>

                <div className="relative w-28 sm:w-32 h-5 flex items-center">
                  <div className="w-full h-1 rounded-full bg-white/18 overflow-hidden">
                    <div
                      className="h-full origin-left rounded-full bg-white/85"
                      style={{ transform: `scaleX(${effectiveVolume.toFixed(3)})` }}
                    />
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow"
                    style={{ left: `${volumePercent}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={effectiveVolume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    aria-label="调整音量"
                    className="music-slider absolute inset-0 w-full h-full cursor-pointer opacity-0"
                  />
                </div>

                <span className="w-7 text-right text-[11px] text-zinc-300 tabular-nums select-none shrink-0">
                  {volumePercent}%
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleMotionMode}
            title={
              motionMode === 'lite'
                ? '当前：轻量流畅（点击切换普通动效）'
                : motionMode === 'standard'
                ? '当前：普通动效（星空+小狗，点击切换炫彩动效）'
                : '当前：炫彩动效（点击切换轻量流畅）'
            }
            className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
              motionMode === 'lite'
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                : motionMode === 'standard'
                ? 'border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                : 'border-orange-400/35 bg-orange-500/15 text-orange-200 hover:bg-orange-500/25'
            }`}
          >
            {motionMode === 'lite' ? (
              <Zap size={12} />
            ) : motionMode === 'standard' ? (
              <Star size={12} className="text-sky-300" />
            ) : (
              <Sparkles size={12} className="text-orange-300" />
            )}
            <span className="hidden sm:inline">
              {motionMode === 'lite' ? '轻量' : motionMode === 'standard' ? '普通' : '炫彩'}
            </span>
          </button>

          {/* Interactive Audio Source Switcher (uses sources selected in Settings) */}
          <div className="relative">
            <button
              type="button"
              disabled={isSwitchingSource}
              onClick={() =>
                setActiveTopPopover((prev) => (prev === 'source' ? 'none' : 'source'))
              }
              title="切换当前歌曲音源"
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                provider.badgeClass
              } ${activeTopPopover === 'source' ? 'ring-1 ring-white/35 brightness-110' : 'hover:brightness-110'}`}
            >
              {isSwitchingSource && <Loader2 size={11} className="animate-spin shrink-0" />}
              <span className="max-w-[64px] sm:max-w-[96px] truncate">{provider.label}</span>
              <ChevronDown
                size={11}
                className={`shrink-0 opacity-80 transition-transform ${
                  activeTopPopover === 'source' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {activeTopPopover === 'source' && (
              <div
                className={`absolute right-0 top-full mt-2 z-40 rounded-2xl bg-zinc-950/95 border border-white/14 shadow-2xl shadow-black/75 backdrop-blur-xl p-1.5 space-y-0.5 ${
                  sourceSearchTarget ? 'w-72 sm:w-80' : 'w-48'
                }`}
              >
                {!sourceSearchTarget ? (
                  <>
                    <div className="px-2.5 py-1 text-[10px] font-medium text-zinc-400">
                      切换音源（设置已选）
                    </div>
                    {(() => {
                      const sourceOptions: ProviderId[] = config.defaultProviders.includes(
                        currentSong.source as ProviderId
                      )
                        ? config.defaultProviders
                        : [currentSong.source as ProviderId, ...config.defaultProviders];

                      return sourceOptions.map((pid) => {
                        const meta = getProviderMeta(pid);
                        const isCurrent = currentSong.source === pid;
                        return (
                          <button
                            key={pid}
                            type="button"
                            disabled={isCurrent || isSwitchingSource}
                            onClick={() => void handleInspectProvider(pid)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                              isCurrent
                                ? 'bg-white/[0.1] text-white font-semibold cursor-default'
                                : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white cursor-pointer'
                            }`}
                          >
                            <span className="truncate">{meta.label}</span>
                            {isCurrent ? (
                              <Check size={13} className="text-orange-400 shrink-0" />
                            ) : (
                              <ChevronRight size={13} className="text-zinc-500 shrink-0" />
                            )}
                          </button>
                        );
                      });
                    })()}
                  </>
                ) : (
                  (() => {
                    const targetMeta = getProviderMeta(sourceSearchTarget);
                    return (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 px-1.5 py-1 border-b border-white/[0.08]">
                          <button
                            type="button"
                            onClick={resetSourcePicker}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[11px] text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            <ArrowLeft size={12} />
                            <span>返回</span>
                          </button>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${targetMeta.badgeClass}`}
                          >
                            {targetMeta.label}
                          </span>
                        </div>

                        {sourceSearchLoading ? (
                          <div className="py-6 px-3 flex flex-col items-center justify-center gap-2 text-center text-zinc-400">
                            <Loader2 size={16} className="animate-spin text-orange-400" />
                            <span className="text-[11px]">
                              正在搜索「{currentSong.name}」...
                            </span>
                          </div>
                        ) : sourceSearchError ? (
                          <div className="py-4 px-3 text-center space-y-2">
                            <p className="text-[11px] text-rose-300/90 break-words leading-relaxed">
                              搜索失败：{sourceSearchError}
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleInspectProvider(sourceSearchTarget)}
                              className="px-3 py-1 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 cursor-pointer"
                            >
                              重试
                            </button>
                          </div>
                        ) : sourceCandidates.length === 0 ? (
                          <div className="py-5 px-3 text-center space-y-2">
                            <p className="text-xs font-medium text-zinc-300">
                              未在「{targetMeta.label}」找到相关曲目
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">
                              搜索词：{[currentSong.name, currentSong.artist].filter(Boolean).join(' ')}
                            </p>
                            <button
                              type="button"
                              onClick={resetSourcePicker}
                              className="px-3 py-1 rounded-lg border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 cursor-pointer"
                            >
                              换其他音源
                            </button>
                          </div>
                        ) : (
                          <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
                            <div className="px-2 py-0.5 text-[10px] text-zinc-500">
                              请选择要切换的版本（按匹配度排序）
                            </div>
                            {sourceCandidates.map((cand, idx) => (
                              <button
                                key={`${cand.source}-${cand.id}-${idx}`}
                                type="button"
                                onClick={() => {
                                  setActiveTopPopover('none');
                                  void replaceCurrentSong(cand);
                                }}
                                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left hover:bg-white/[0.09] transition-colors cursor-pointer group"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-medium text-zinc-100 group-hover:text-orange-200 truncate">
                                      {cand.name}
                                    </span>
                                    {cand.flac && (
                                      <span className="shrink-0 text-[9px] px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                                        FLAC
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                                    {cand.artist || '未知歌手'}
                                    {cand.album ? ` · ${cand.album}` : ''}
                                  </p>
                                </div>
                                {cand.duration > 0 && (
                                  <span className="shrink-0 text-[10px] text-zinc-500 tabular-nums">
                                    {formatTime(cand.duration)}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            )}
          </div>

          {/* Interactive Music Quality Switcher */}
          <div className="relative">
            {(() => {
              const supportedQualities = getSupportedQualitiesForSource(currentSong.source);
              const activeQuality =
                grantedQuality > 0
                  ? grantedQuality
                  : clampQualityForSource(currentSong.source, config.quality);

              return (
                <>
                  <button
                    type="button"
                    disabled={isLoadingTrack}
                    onClick={() =>
                      setActiveTopPopover((prev) => (prev === 'quality' ? 'none' : 'quality'))
                    }
                    title="切换播放音质"
                    className={`inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-1 rounded-full border border-orange-400/35 bg-orange-500/15 hover:bg-orange-500/25 text-orange-200 font-semibold transition-colors cursor-pointer ${
                      activeTopPopover === 'quality' ? 'ring-1 ring-orange-300/50 bg-orange-500/25' : ''
                    }`}
                  >
                    <span>{getQualityLabel(activeQuality)}</span>
                    <ChevronDown
                      size={11}
                      className={`shrink-0 opacity-80 transition-transform ${
                        activeTopPopover === 'quality' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {activeTopPopover === 'quality' && (
                    <div className="absolute right-0 top-full mt-2 z-40 w-48 rounded-2xl bg-zinc-950/95 border border-white/14 shadow-2xl shadow-black/75 backdrop-blur-xl p-1.5 space-y-0.5">
                      <div className="px-2.5 py-1 text-[10px] font-medium text-zinc-400">
                        切换音乐品质
                      </div>
                      {QUALITY_OPTIONS.map((q) => {
                        const supported = supportedQualities.includes(q.value);
                        const isCurrent = activeQuality === q.value;
                        return (
                          <button
                            key={q.value}
                            type="button"
                            disabled={!supported || isCurrent}
                            onClick={() => {
                              setActiveTopPopover('none');
                              changeQuality(q.value);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                              isCurrent
                                ? 'bg-orange-500/18 text-orange-100 font-semibold cursor-default'
                                : supported
                                ? 'text-zinc-200 hover:bg-white/[0.08] hover:text-white cursor-pointer'
                                : 'text-zinc-500 opacity-55 cursor-not-allowed'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span>{q.short}</span>
                                {!supported && (
                                  <span className="text-[10px] text-zinc-500 font-normal">
                                    不支持
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">{q.desc}</div>
                            </div>
                            {isCurrent && <Check size={13} className="text-orange-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Main Responsive Stage: 2-column on desktop, single-pane tabbed on mobile */}
      <div className="relative z-10 flex-1 min-h-0 max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 lg:gap-10 px-5 sm:px-12 overflow-hidden">
        {/* Left Pane: Showcase + Metadata + Controls */}
        <div
          key={songKey}
          className={`lg:col-span-5 flex-col items-center justify-center gap-4 sm:gap-5 min-h-0 ${
            mobileTab === 'cover' ? 'flex' : 'hidden lg:flex'
          } ${animateTrackInRef.current ? 'animate-track-stage-in' : ''}`}
        >
          {/* Album Art + Vinyl + Tonearm + Radial Spectrum Stage */}
          <div className={`relative flex items-center justify-center ${lite ? '' : 'pr-12 sm:pr-20 py-2'}`}>
            {/* Radial Audio-Reactive Spectrum Ring */}
            {!lite && (
              <RadialSpectrumCanvas
                active={open && !lite}
                isPlaying={isPlaying}
                getPreciseTime={getPreciseTime}
              />
            )}

            {/* Zero-blur Ambient Colored Under-Glow */}
            {!lite && (
              <div
                className={`pointer-events-none absolute -inset-12 rounded-full cover-aura-glow transition-[opacity,transform] duration-700 ${
                  isPlaying ? 'opacity-95 scale-105' : 'opacity-35 scale-95'
                }`}
              />
            )}

            {/* Spinning Vinyl Disc with Specular Sheen & Animated Tonearm */}
            {!lite && (
              <div
                className={`absolute right-0 w-44 h-44 sm:w-64 sm:h-64 flex items-center justify-center transition-transform duration-700 ease-out ${
                  isPlaying ? 'translate-x-5 sm:translate-x-7' : '-translate-x-3'
                }`}
              >
                <div className="relative w-full h-full rounded-full border border-white/18 shadow-[0_16px_45px_rgba(0,0,0,0.85)]">
                  <div
                    className="w-full h-full rounded-full vinyl-grooves flex items-center justify-center animate-vinyl-spin"
                    style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                  >
                    <div className="relative w-16 h-16 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-zinc-900 shadow-inner">
                      {hasValidCover ? (
                        <img
                          src={currentSong.cover}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() => setFailedCoverSrc(currentSong.cover || null)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-orange-500 via-rose-500 to-purple-600 flex items-center justify-center">
                          <Disc3 size={24} className="text-white/90" />
                        </div>
                      )}
                      <div className="absolute inset-0 m-auto w-3 h-3 rounded-full bg-zinc-950 border border-white/25 shadow" />
                    </div>
                  </div>
                  {/* Fixed Iridescent Vinyl Specular Reflection */}
                  <div className="pointer-events-none absolute inset-0 rounded-full vinyl-sheen" />
                </div>

                {/* Sleek Metallic Tonearm (唱臂) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none hidden sm:block absolute -top-4 -right-2 z-20 origin-[14px_14px] transition-transform duration-700 ease-out"
                  style={{
                    transform: isPlaying ? 'rotate(24deg)' : 'rotate(-6deg)',
                  }}
                >
                  <svg width="52" height="128" viewBox="0 0 52 128" fill="none">
                    {/* Pivot Base */}
                    <circle cx="14" cy="14" r="11" fill="#18181b" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
                    <circle cx="14" cy="14" r="4.5" fill="url(#tonearmPivot)" />
                    {/* Arm Tube */}
                    <path
                      d="M14 14 L22 76 L14 108"
                      stroke="url(#tonearmShaft)"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Headshell */}
                    <rect
                      x="8.5"
                      y="104"
                      width="10"
                      height="17"
                      rx="3"
                      transform="rotate(14 13.5 112.5)"
                      fill="#27272a"
                      stroke="rgba(255,255,255,0.35)"
                      strokeWidth="1.2"
                    />
                    {/* Glowing Stylus Indicator */}
                    <circle
                      cx="12"
                      cy="121"
                      r="2.2"
                      fill={isPlaying ? '#fb923c' : '#71717a'}
                    />
                    <defs>
                      <linearGradient id="tonearmPivot" x1="9" y1="9" x2="19" y2="19" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#fdba74" />
                        <stop offset="1" stopColor="#f43f5e" />
                      </linearGradient>
                      <linearGradient id="tonearmShaft" x1="14" y1="14" x2="16" y2="108" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#e4e4e7" />
                        <stop offset="0.5" stopColor="#a1a1aa" />
                        <stop offset="1" stopColor="#f4f4f5" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>
              </div>
            )}

            {/* 3D Interactive Floating Cover Card (DOM ref driven, zero React re-renders) */}
            <div
              onPointerMove={handleCoverPointerMove}
              onPointerLeave={handleCoverPointerLeave}
              className={`relative z-10 ${!lite && isPlaying ? 'animate-cover-levitate' : ''}`}
            >
              <div
                ref={coverCardRef}
                className="relative rounded-2xl transition-transform duration-200 ease-out"
              >
                <div
                  className={`w-48 h-48 sm:w-68 sm:h-68 rounded-2xl overflow-hidden ring-1 ring-white/20 ${
                    !lite
                      ? 'shadow-[0_16px_36px_rgba(0,0,0,0.78),0_0_24px_rgba(249,115,22,0.16)]'
                      : 'shadow-[0_20px_50px_rgba(0,0,0,0.75)]'
                  }`}
                >
                  {hasValidCover ? (
                    <img
                      src={currentSong.cover}
                      alt={currentSong.name}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedCoverSrc(currentSong.cover || null)}
                      className="w-full h-full object-cover bg-zinc-900"
                    />
                  ) : (
                    <DefaultAlbumCover
                      title={currentSong.name}
                      animated={!lite}
                      isPlaying={isPlaying}
                    />
                  )}
                </div>

                {/* Glass Specular Sheen Overlay */}
                {!lite && (
                  <div
                    ref={coverGlareRef}
                    className="pointer-events-none absolute inset-0 rounded-2xl transition-opacity duration-300"
                    style={{
                      opacity: 0.16,
                      background:
                        'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0.05) 42%, transparent 72%)',
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Title & Metadata */}
          <div className="text-center max-w-md w-full space-y-1.5">
            <h2
              className={`text-xl sm:text-3xl font-bold tracking-tight truncate px-2 ${
                !lite
                  ? 'bg-gradient-to-r from-white via-orange-50 to-amber-100 bg-clip-text text-transparent'
                  : 'text-white'
              }`}
            >
              {currentSong.name}
            </h2>
            <p className="text-sm sm:text-base text-zinc-200/90 truncate font-medium px-2">
              {currentSong.artist || '未知歌手'}
            </p>

            {(currentSong.album || currentSong.date || currentSong.lyricist || currentSong.composer) && (
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 pt-0.5 text-[11px] sm:text-xs text-zinc-300/70 px-2">
                {currentSong.album && (
                  <span className="truncate max-w-[180px]">专辑 · {currentSong.album}</span>
                )}
                {currentSong.date && <span>{currentSong.date}</span>}
                {currentSong.lyricist && <span className="hidden sm:inline">词 · {currentSong.lyricist}</span>}
                {currentSong.composer && <span className="hidden sm:inline">曲 · {currentSong.composer}</span>}
              </div>
            )}

            {/* Dynamic 24-Bar Mirrored Equalizer (enabled in standard & full modes) */}
            {showBasicFX && (
              <div className="pt-1.5">
                <SpectrumWaveBar
                  active={open && showBasicFX}
                  isPlaying={isPlaying}
                  getPreciseTime={getPreciseTime}
                />
              </div>
            )}
          </div>

          {/* Mobile 2-line live lyric preview (tap to jump to full lyrics tab) */}
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className="lg:hidden w-full max-w-sm px-4 py-2.5 rounded-2xl bg-black/35 active:bg-white/[0.12] border border-white/[0.08] text-center space-y-1 transition-colors"
          >
            <p className="text-xs font-semibold text-orange-200 truncate">
              {currentLinePreview || (isLyricsLoading ? '歌词加载中...' : '点击查看歌词')}
            </p>
            {nextLinePreview && (
              <p className="text-[11px] text-zinc-300/75 truncate">{nextLinePreview}</p>
            )}
          </button>

          {/* Desktop Controls inside Left Pane */}
          <div className="hidden lg:block w-full">{renderControlsBlock(0)}</div>
        </div>

        {/* Right Pane: Cinematic Synced Scrolling Lyrics */}
        <div
          className={`lg:col-span-7 flex-col min-h-0 relative ${
            mobileTab === 'lyrics' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Compact mobile header when reading lyrics */}
          <div className="lg:hidden shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{currentSong.name}</p>
              <p className="text-[11px] text-zinc-300/75 truncate">{currentSong.artist || '未知歌手'}</p>
            </div>
            {lyricsRaw && (
              <button
                type="button"
                onClick={() => downloadLyricsLrc(currentSong, lyricsRaw, config.downloadSaveMode)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.09] border border-white/10 text-[11px] text-zinc-100"
              >
                <FileText size={12} />
                <span>保存歌词</span>
              </button>
            )}
          </div>

          {/* Static top/bottom fade edges (zero per-frame mask-image alpha recompositing) */}
          {!lite && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-16 sm:h-24 z-10 bg-gradient-to-b from-[#060609]/90 via-[#060609]/45 to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-16 sm:h-24 z-10 bg-gradient-to-t from-[#060609]/90 via-[#060609]/45 to-transparent"
              />
            </>
          )}

          <div
            ref={containerRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            className="flex-1 overflow-y-auto px-2 sm:px-8 py-[18vh] sm:py-[26vh] space-y-4 sm:space-y-5 text-center lg:text-left no-scrollbar"
          >
            {isLyricsLoading && lyricsLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20 text-zinc-300/80 text-sm">
                <Loader2 size={24} className="animate-spin text-orange-400" />
                <span>歌词加载中...</span>
              </div>
            ) : lyricsLines.length === 0 ? (
              <div className="py-24 text-zinc-300/70 text-sm sm:text-base font-medium">
                纯音乐或暂无歌词，静心聆听
              </div>
            ) : (
              <>
                {showIntroDots && (
                  <div className="flex items-center justify-center lg:justify-start gap-2.5 px-4 py-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-300 shadow-[0_0_12px_rgba(253,186,116,0.9)] interlude-dot-1" />
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-300 shadow-[0_0_12px_rgba(253,164,175,0.9)] interlude-dot-2" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.9)] interlude-dot-3" />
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
                      scale = 1.06;
                    } else if (userScrolling) {
                      opacity = 0.72;
                      scale = 0.92;
                    } else if (dist === 1) {
                      opacity = 0.54;
                      scale = 0.9;
                    } else if (dist === 2) {
                      opacity = 0.34;
                      scale = 0.87;
                    } else {
                      opacity = 0.2;
                      scale = 0.85;
                    }
                  }

                  return (
                    <LyricLineRow
                      key={`${line.time}-${i}`}
                      index={i}
                      line={line}
                      isActive={isActive}
                      opacity={opacity}
                      scale={scale}
                      lite={lite}
                      lyricsIsTimed={lyricsIsTimed}
                      activeSweepRef={isActive ? activeSweepRef : undefined}
                      onSelectLine={handleSelectLyricLine}
                      setRowRef={setRowRef}
                    />
                  );
                })}
              </>
            )}
          </div>

          {/* Collapsible Floating Lyric Timing Offset Controls (collapsed on the right by default) */}
          {lyricsIsTimed && lyricsLines.length > 0 && (
            <div className="absolute right-2 sm:right-6 bottom-2.5 sm:bottom-5 z-20 inline-flex items-center gap-0.5 p-1 rounded-full bg-zinc-950/85 border border-white/12 shadow-lg shadow-black/40 text-xs">
              {lyricOffsetOpen ? (
                <>
                  <button
                    type="button"
                    onClick={() => adjustLyricOffset(-0.5)}
                    title="歌词延后 0.5 秒（当前歌词太快时点击）"
                    className="px-2.5 py-1 rounded-full text-zinc-300 hover:text-white hover:bg-white/12 active:scale-95 transition-all tabular-nums font-medium cursor-pointer"
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    onClick={resetLyricOffset}
                    disabled={lyricOffset === 0}
                    title={lyricOffset === 0 ? '歌词已同步' : '点击重置歌词进度偏移'}
                    className={`min-w-[48px] px-2 py-1 rounded-full text-[11px] font-semibold tabular-nums transition-colors ${
                      lyricOffset !== 0
                        ? 'bg-orange-500/20 text-orange-300 hover:bg-orange-500/30 cursor-pointer'
                        : 'text-zinc-400 cursor-default'
                    }`}
                  >
                    {offsetLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustLyricOffset(0.5)}
                    title="歌词提前 0.5 秒（当前歌词太慢时点击）"
                    className="px-2.5 py-1 rounded-full text-zinc-300 hover:text-white hover:bg-white/12 active:scale-95 transition-all tabular-nums font-medium cursor-pointer"
                  >
                    +0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => setLyricOffsetOpen(false)}
                    title="收起歌词时间调整"
                    aria-label="收起歌词时间调整"
                    className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/12 active:scale-95 transition-all cursor-pointer"
                  >
                    <ChevronRight size={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setLyricOffsetOpen(true)}
                  title="展开调整歌词时间偏移"
                  className={`px-2.5 py-1 rounded-full tabular-nums font-medium active:scale-95 transition-all cursor-pointer ${
                    lyricOffset !== 0
                      ? 'bg-orange-500/20 text-orange-300 hover:bg-orange-500/30'
                      : 'text-zinc-300 hover:text-white hover:bg-white/12'
                  }`}
                >
                  {lyricOffset !== 0 ? offsetLabel : '±0.5s'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Persistent Mobile Bottom Controls Dock */}
      <div className="relative z-10 lg:hidden shrink-0 px-5 pt-2.5 pb-5 safe-bottom border-t border-white/[0.08] bg-black/60">
        {renderControlsBlock(1)}
      </div>
    </div>
  );
};
