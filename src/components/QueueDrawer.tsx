import React from 'react';
import { Trash2, X } from 'lucide-react';
import { songIdentityKey } from '../api/musicClient';
import { usePlayer } from '../context/PlayerContext';
import { getProviderMeta } from '../utils/format';
import { CoverImage } from './CoverImage';

interface QueueDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const QueueDrawer: React.FC<QueueDrawerProps> = ({ open, onClose }) => {
  const { queue, currentIndex, playQueue, removeFromQueue, clearQueue } = usePlayer();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-stretch sm:justify-end bg-black/60"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-drawer-up sm:animate-slide-right w-full sm:max-w-md h-[76dvh] sm:h-full rounded-t-3xl sm:rounded-none bg-zinc-950 border-t sm:border-t-0 sm:border-l border-white/12 flex flex-col pb-4 sm:pb-24 safe-bottom shadow-2xl"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="w-10 h-1 rounded-full bg-white/20" />
        </div>
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="text-base font-semibold text-white">播放队列</h3>
            <p className="text-xs text-zinc-400">共 {queue.length} 首曲目</p>
          </div>
          <div className="flex items-center gap-2">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={clearQueue}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 size={13} />
                清空
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {queue.length === 0 ? (
            <div className="py-20 text-center text-sm text-zinc-500">队列为空</div>
          ) : (
            queue.map((song, idx) => {
              const active = idx === currentIndex;
              const provider = getProviderMeta(song.source);
              return (
                <div
                  key={`${songIdentityKey(song)}-${idx}`}
                  className={`flex items-center gap-3 px-4 py-2.5 group ${
                    active ? 'bg-orange-500/10' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playQueue(queue, idx)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <CoverImage src={song.cover} alt={song.name} className="w-10 h-10" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-sm font-medium ${
                            active ? 'text-orange-300' : 'text-zinc-100'
                          }`}
                        >
                          {song.name || song.id}
                        </span>
                        <span className={`shrink-0 text-[10px] px-1 rounded border ${provider.badgeClass}`}>
                          {provider.label}
                        </span>
                      </div>
                      <p className="truncate text-xs text-zinc-400">{song.artist || '未知歌手'}</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromQueue(idx)}
                    title="移除"
                    className="p-1.5 rounded-md text-zinc-500 hover:text-rose-300 hover:bg-white/10 opacity-70 group-hover:opacity-100"
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
