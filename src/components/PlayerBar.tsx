import React, { useMemo } from 'react';
import {
  ChevronUp,
  Download,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ArrowRight,
  Mic2,
} from 'lucide-react';
import { QUALITY_OPTIONS, getEffectiveMotionMode, getQualityLabel } from '../config/appConfig';
import { usePlayer, usePlayerTime } from '../context/PlayerContext';
import type { QualityLevel } from '../types/music';
import { formatTime } from '../utils/format';
import { findActiveLyricIndex } from '../utils/lrcParser';
import { CoverImage } from './CoverImage';
import runningDogGif from '../assets/running-dog.gif';
import runningDogStill from '../assets/running-dog-still.png';

interface PlayerBarProps {
  onOpenNowPlaying: () => void;
  onToggleQueue: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({ onOpenNowPlaying, onToggleQueue }) => {
  const {
    config,
    queue,
    currentSong,
    grantedQuality,
    isPlaying,
    isLoadingTrack,
    volume,
    muted,
    playMode,
    lyricsLines,
    lyricsIsTimed,
    lyricOffset,
    togglePlay,
    seek,
    next,
    prev,
    setVolume,
    toggleMute,
    cyclePlayMode,
    changeQuality,
    startDownload,
  } = usePlayer();
  const { currentTime, duration } = usePlayerTime();

  const motionMode = getEffectiveMotionMode(config);
  const lite = motionMode !== 'full';
  const showDog = motionMode !== 'lite';
  const effectiveDuration = duration || currentSong?.duration || 0;
  const pct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  const activeLyricText = useMemo(() => {
    if (!lyricsIsTimed || lyricsLines.length === 0) return '';
    const idx = findActiveLyricIndex(lyricsLines, currentTime + lyricOffset);
    return idx >= 0 ? lyricsLines[idx].text : '';
  }, [lyricsIsTimed, lyricsLines, currentTime, lyricOffset]);

  const modeLabel =
    playMode === 'loop'
      ? '列表循环'
      : playMode === 'single'
      ? '单曲循环'
      : playMode === 'shuffle'
      ? '随机播放'
      : '顺序播放';

  return (
    <footer className="fixed bottom-0 inset-x-0 z-30 pointer-events-none sm:px-4 sm:pb-3">
      <div className="relative pointer-events-auto max-w-6xl mx-auto">
        {/* Running Dog perched right above the top progress bar (standard & full modes) */}
        {currentSong && showDog && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-20"
          >
            <span
              className="absolute bottom-[calc(100%-10px)] -translate-x-1/2 transition-[left] duration-150 select-none"
              style={{ left: `${pct}%` }}
            >
              <img
                src={isPlaying ? runningDogGif : runningDogStill}
                alt=""
                draggable={false}
                className="w-10 h-10 sm:w-11 sm:h-11 object-contain"
              />
            </span>
          </div>
        )}

        <div className="sm:rounded-2xl border-t sm:border border-white/[0.11] bg-zinc-950/95 shadow-[0_14px_40px_rgba(0,0,0,0.65)] overflow-hidden safe-bottom">
        {/* Interactive glowing progress track across top edge */}
        <div className="relative h-1 w-full bg-white/[0.08] group">
          <div
            className="relative h-full overflow-hidden bg-gradient-to-r from-orange-500 via-rose-500 to-amber-300 shadow-[0_0_12px_rgba(249,115,22,0.7)] transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          >
            {!lite && isPlaying && (
              <div className="absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/60 to-transparent animate-progress-shimmer" />
            )}
          </div>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 100}
            step={0.1}
            disabled={!currentSong}
            value={Math.min(currentTime, effectiveDuration || 100)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="播放进度"
            className="absolute inset-0 -top-2 h-5 w-full opacity-0 cursor-pointer disabled:cursor-default"
          />
        </div>

        <div className="px-3 sm:px-5 h-16 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Cover + Title + Live Mini Lyric (takes max width on mobile) */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:max-w-sm">
            <button
              type="button"
              disabled={!currentSong}
              onClick={onOpenNowPlaying}
              className="relative group shrink-0 disabled:cursor-default"
              title="打开沉浸歌词页"
            >
              {!lite && currentSong && isPlaying && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1 rounded-2xl bg-gradient-to-tr from-orange-500/45 via-rose-500/35 to-amber-300/35 blur-md opacity-80"
                />
              )}
              <CoverImage
                src={currentSong?.cover}
                alt={currentSong?.name || '未播放'}
                className={`relative z-10 w-10 h-10 sm:w-12 sm:h-12 shadow-lg transition-transform duration-300 ${
                  currentSong ? 'group-hover:scale-105' : ''
                }`}
                roundedClass="rounded-xl"
              />
              {currentSong && (
                <span className="absolute inset-0 z-20 rounded-xl bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                  <ChevronUp size={18} />
                </span>
              )}
            </button>

            <div
              onClick={() => currentSong && onOpenNowPlaying()}
              className={`min-w-0 flex-1 ${currentSong ? 'cursor-pointer group' : ''}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {!lite && currentSong && isPlaying && (
                  <span aria-hidden="true" className="inline-flex items-end gap-[2px] h-3 shrink-0 mr-0.5">
                    <span className="w-[2.5px] h-full rounded-full bg-orange-400 origin-bottom eq-bar-1" />
                    <span className="w-[2.5px] h-full rounded-full bg-rose-400 origin-bottom eq-bar-2" />
                    <span className="w-[2.5px] h-full rounded-full bg-amber-300 origin-bottom eq-bar-3" />
                  </span>
                )}
                <span className="truncate text-sm font-semibold text-white group-hover:text-orange-200 transition-colors">
                  {currentSong ? currentSong.name : 'Music'}
                </span>
                {grantedQuality > 0 && (
                  <span className="hidden sm:inline-block shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-orange-500/15 text-orange-300 border border-orange-500/25 font-semibold">
                    {getQualityLabel(grantedQuality)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs truncate mt-0.5">
                {activeLyricText ? (
                  <span className="truncate text-orange-300/90 transition-all">
                    {activeLyricText}
                  </span>
                ) : (
                  <span className="truncate text-zinc-400">
                    {currentSong ? currentSong.artist || '未知歌手' : '搜索一首歌开始聆听'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Center: Transport Controls + Time */}
          <div className="flex flex-col items-center gap-0.5 shrink-0">
            <div className="flex items-center gap-1 sm:gap-2.5">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={`播放模式：${modeLabel}`}
                className="hidden sm:flex p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
              >
                {playMode === 'single' ? (
                  <Repeat1 size={16} className="text-orange-400" />
                ) : playMode === 'shuffle' ? (
                  <Shuffle size={16} className="text-orange-400" />
                ) : playMode === 'sequence' ? (
                  <ArrowRight size={16} />
                ) : (
                  <Repeat size={16} />
                )}
              </button>

              <button
                type="button"
                onClick={prev}
                disabled={queue.length === 0}
                title="上一曲"
                className="hidden sm:flex p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-all active:scale-95"
              >
                <SkipBack size={18} />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
                className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full bg-gradient-to-tr from-orange-500 via-rose-500 to-amber-400 text-white shadow-[0_0_20px_rgba(249,115,22,0.35)] hover:scale-105 active:scale-95 transition-all"
              >
                {isLoadingTrack ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : isPlaying ? (
                  <Pause size={18} className="fill-current" />
                ) : (
                  <Play size={18} className="fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={next}
                disabled={queue.length === 0}
                title="下一曲"
                className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-all active:scale-95"
              >
                <SkipForward size={18} />
              </button>

              {currentSong && (
                <button
                  type="button"
                  onClick={onOpenNowPlaying}
                  title="打开全屏歌词"
                  className="hidden sm:flex p-2 rounded-full text-zinc-400 hover:text-orange-300 hover:bg-white/10 transition-all"
                >
                  <Mic2 size={16} />
                </button>
              )}
            </div>

            {currentSong && (
              <div className="hidden sm:flex items-center gap-1.5 text-[10px] text-zinc-500 tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>/</span>
                <span>{formatTime(effectiveDuration)}</span>
              </div>
            )}
          </div>

          {/* Right: Quality, Download, Volume, Queue */}
          <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0 sm:flex-1 sm:max-w-sm">
            <select
              value={config.quality}
              onChange={(e) => changeQuality(Number(e.target.value) as QualityLevel)}
              title="选择音质"
              className="hidden md:block text-xs bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 rounded-lg px-2 py-1 text-zinc-200 focus:outline-none focus:border-orange-500/60 transition-colors cursor-pointer"
            >
              {QUALITY_OPTIONS.map((q) => (
                <option key={q.value} value={q.value} className="bg-zinc-900">
                  {q.short}
                </option>
              ))}
            </select>

            {currentSong && (
              <button
                type="button"
                onClick={() => startDownload(currentSong)}
                title="下载歌曲（附带封面与歌词）"
                className="hidden sm:flex p-2 rounded-xl text-zinc-400 hover:text-orange-300 hover:bg-white/10 transition-all"
              >
                <Download size={17} />
              </button>
            )}

            <div className="hidden lg:flex items-center gap-1.5 w-24">
              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition-colors"
                title={muted ? '取消静音' : '静音'}
              >
                {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="音量"
                className="w-full accent-orange-500 h-1 cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={onToggleQueue}
              title="播放队列"
              className="relative p-2 rounded-xl text-zinc-300 hover:text-white hover:bg-white/10 transition-all"
            >
              <ListMusic size={18} />
              {queue.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-[10px] font-bold text-white flex items-center justify-center shadow">
                  {queue.length > 99 ? '99+' : queue.length}
                </span>
              )}
            </button>
          </div>
        </div>
        </div>
      </div>
    </footer>
  );
};
