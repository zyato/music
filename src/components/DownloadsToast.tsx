import React from 'react';
import { CheckCircle2, AlertCircle, FolderOpen, Download, Loader2, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { formatBytes } from '../utils/format';

function stageLabel(stage: string): string {
  switch (stage) {
    case 'metadata':
      return '正在准备歌曲信息...';
    case 'url':
      return '正在获取音源...';
    case 'downloading':
      return '正在下载歌曲...';
    case 'tagging':
      return '正在封装封面与歌词...';
    case 'awaiting_save':
      return '下载就绪，等待选择保存目录';
    case 'done':
      return '下载完成';
    case 'error':
      return '下载失败';
    default:
      return '';
  }
}

export const DownloadsToast: React.FC = () => {
  const { downloads, dismissDownload, completePendingDownloadSave } = usePlayer();

  if (downloads.length === 0) return null;

  return (
    <div className="fixed inset-x-3 sm:inset-x-auto sm:right-5 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:bottom-24 z-30 sm:w-80 space-y-2">
      {downloads.slice(-3).map((d) => (
        <div
          key={d.songKey}
          className="animate-fade-up rounded-2xl border border-white/12 bg-zinc-900/92 backdrop-blur-2xl p-3.5 shadow-2xl shadow-black/60"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {d.stage === 'done' ? (
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
              ) : d.stage === 'awaiting_save' ? (
                <FolderOpen size={16} className="text-amber-300 shrink-0" />
              ) : d.stage === 'error' ? (
                <AlertCircle size={16} className="text-rose-400 shrink-0" />
              ) : (
                <Loader2 size={16} className="text-orange-400 animate-spin shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-100 truncate">
                  {d.artist} - {d.songName}
                </p>
                <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                  {d.stage === 'downloading' && d.total > 0
                    ? `${formatBytes(d.loaded)} / ${formatBytes(d.total)} (${d.percent}%)`
                    : d.stage === 'error'
                    ? d.error
                    : d.tagSummary || stageLabel(d.stage)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => dismissDownload(d.songKey)}
              title={d.stage === 'done' || d.stage === 'error' ? '关闭' : '取消下载'}
              aria-label={d.stage === 'done' || d.stage === 'error' ? '关闭' : '取消下载'}
              className="p-1 text-zinc-500 hover:text-zinc-200 rounded-lg cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>

          {d.stage === 'awaiting_save' && d.pendingSave && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void completePendingDownloadSave(d.songKey, false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 text-[11px] font-semibold text-white hover:brightness-110 transition-all cursor-pointer"
              >
                <FolderOpen size={13} />
                <span>
                  {d.pendingSave.reason === 'permission'
                    ? `保存到「${d.pendingSave.dirName || '目录'}」`
                    : '保存到文件管理器'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void completePendingDownloadSave(d.songKey, true)}
                title="改用浏览器默认下载"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-white/12 bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 transition-colors cursor-pointer"
              >
                <Download size={12} />
                <span>默认下载</span>
              </button>
            </div>
          )}

          {d.stage !== 'done' && d.stage !== 'error' && d.stage !== 'awaiting_save' && (
            <div className="mt-2.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-orange-500 via-rose-500 to-amber-300 transition-[width] duration-150"
                style={{ width: `${Math.max(4, d.percent)}%` }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
