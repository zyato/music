import React from 'react';
import { Download, Loader2, Play, Plus, Check } from 'lucide-react';
import { songIdentityKey } from '../api/musicClient';
import { usePlayer } from '../context/PlayerContext';
import type { Song } from '../types/music';
import { formatTime, getProviderMeta } from '../utils/format';
import { CoverImage } from './CoverImage';

interface TrackListProps {
  songs: Song[];
  emptyText?: string;
  compact?: boolean;
  hideProviderBadge?: boolean;
}

export const TrackList: React.FC<TrackListProps> = ({
  songs,
  emptyText = '暂无曲目',
  compact = false,
  hideProviderBadge = false,
}) => {
  const { currentSong, isPlaying, playQueue, addToQueue, startDownload, downloads } = usePlayer();
  const currentKey = currentSong ? songIdentityKey(currentSong) : '';

  if (songs.length === 0) {
    return (
      <div className="py-16 text-center text-sm text-zinc-500 border border-dashed border-white/10 rounded-3xl bg-white/[0.02]">
        {emptyText}
      </div>
    );
  }

  const downloadMap = new Map(downloads.map((d) => [d.songKey, d]));

  return (
    <div
      className={
        compact
          ? 'divide-y divide-white/[0.05] overflow-hidden'
          : 'divide-y divide-white/[0.05] rounded-3xl border border-white/[0.08] bg-zinc-900/65 overflow-hidden shadow-lg shadow-black/25'
      }
    >
      {songs.map((song, idx) => {
        const key = songIdentityKey(song);
        const isCurrent = key === currentKey;
        const dl = downloadMap.get(key);
        const isDownloading =
          dl && (dl.stage === 'metadata' || dl.stage === 'url' || dl.stage === 'downloading' || dl.stage === 'tagging');
        const isDone = dl?.stage === 'done';
        const provider = getProviderMeta(song.source);

        return (
          <div
            key={`${key}-${idx}`}
            onDoubleClick={() => playQueue(songs, idx)}
            style={{ animationDelay: `${Math.min(idx * 22, 320)}ms` }}
            className={`animate-fade-up group flex items-center ${
              compact ? 'gap-2 px-3 py-2' : 'gap-2.5 sm:gap-3 px-3 sm:px-5 py-2.5 sm:py-3'
            } transition-all duration-200 ${
              isCurrent
                ? 'bg-gradient-to-r from-orange-500/15 via-rose-500/10 to-transparent'
                : 'hover:bg-white/[0.05] active:bg-white/[0.07]'
            }`}
          >
            {/* Index / Playing equalizer (desktop column; mobile shows overlay on cover) */}
            <button
              type="button"
              onClick={() => playQueue(songs, idx)}
              title="播放"
              className="hidden sm:flex w-7 h-7 shrink-0 items-center justify-center rounded-lg text-xs text-zinc-500 group-hover:text-white transition-colors"
            >
              {isCurrent && isPlaying ? (
                <span className="flex items-end gap-[2px] h-3.5">
                  <span className="w-[3px] h-full bg-orange-400 rounded-full eq-bar-1 origin-bottom" />
                  <span className="w-[3px] h-full bg-rose-400 rounded-full eq-bar-2 origin-bottom" />
                  <span className="w-[3px] h-full bg-amber-300 rounded-full eq-bar-3 origin-bottom" />
                </span>
              ) : (
                <>
                  <span className="group-hover:hidden tabular-nums font-medium">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <Play size={14} className="hidden group-hover:block fill-current text-orange-400" />
                </>
              )}
            </button>

            <div
              onClick={() => playQueue(songs, idx)}
              className="relative cursor-pointer shrink-0"
            >
              <CoverImage
                src={song.cover}
                alt={song.name || song.id}
                className="w-11 h-11 shadow-md group-hover:scale-105 transition-transform duration-300"
                roundedClass="rounded-xl"
              />
              {isCurrent && isPlaying && (
                <span className="sm:hidden absolute inset-0 rounded-xl bg-black/50 flex items-center justify-center">
                  <span className="flex items-end gap-[2px] h-3.5">
                    <span className="w-[3px] h-full bg-orange-400 rounded-full eq-bar-1 origin-bottom" />
                    <span className="w-[3px] h-full bg-rose-400 rounded-full eq-bar-2 origin-bottom" />
                    <span className="w-[3px] h-full bg-amber-300 rounded-full eq-bar-3 origin-bottom" />
                  </span>
                </span>
              )}
            </div>

            {/* Title + Artist */}
            <div
              onClick={() => playQueue(songs, idx)}
              className="min-w-0 flex-1 cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`truncate text-sm font-semibold transition-colors ${
                    isCurrent ? 'text-orange-300' : 'text-zinc-100 group-hover:text-white'
                  }`}
                >
                  {song.name || '加载曲目中...'}
                </span>
                {!hideProviderBadge && (
                  <span
                    className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border font-medium ${provider.badgeClass}`}
                  >
                    {provider.label}
                  </span>
                )}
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
                {song.album && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="truncate text-zinc-500">{song.album}</span>
                  </>
                )}
              </div>
            </div>

            {/* Duration */}
            <div className="hidden md:block text-xs text-zinc-500 tabular-nums w-12 text-right">
              {song.duration > 0 ? formatTime(song.duration) : '--:--'}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  addToQueue(song);
                }}
                title="加入播放队列"
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-all active:scale-95"
              >
                <Plus size={16} />
              </button>

              <button
                type="button"
                disabled={Boolean(isDownloading)}
                onClick={(e) => {
                  e.stopPropagation();
                  startDownload(song);
                }}
                title="下载歌曲（自动附带封面与歌词）"
                className={`p-2 rounded-xl transition-all flex items-center gap-1 text-xs active:scale-95 ${
                  isDownloading
                    ? 'text-orange-300 bg-orange-500/15 cursor-wait'
                    : isDone
                    ? 'text-emerald-300 hover:bg-emerald-500/15'
                    : 'text-zinc-400 hover:text-orange-300 hover:bg-orange-500/10'
                }`}
              >
                {isDownloading ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span className="hidden sm:inline tabular-nums">{dl.percent}%</span>
                  </>
                ) : isDone ? (
                  <Check size={15} />
                ) : (
                  <Download size={15} />
                )}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
