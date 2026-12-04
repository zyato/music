import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, Loader2, X, Wifi, Zap, Sparkles } from 'lucide-react';
import { searchSongs } from '../api/musicClient';
import { QUALITY_OPTIONS } from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import type { AppConfig, QualityLevel } from '../types/music';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { config, updateConfig } = usePlayer();
  const [draft, setDraft] = useState<AppConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    if (open) {
      setDraft(config);
      setTestResult(null);
    }
  }, [open, config]);

  if (!open) return null;

  const handleSave = () => {
    updateConfig(draft);
    onClose();
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const { songs } = await searchSongs(draft, '晴天', ['kuwo'], 1);
      setTestResult({
        ok: true,
        text: `服务正常，已检索到 ${songs.length} 首歌曲。`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-white/12 bg-zinc-950 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h3 className="text-base font-semibold text-white">播放器设置</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-sm">
          {/* Performance / Motion Toggle */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">界面性能模式</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDraft({ ...draft, reducedMotion: false })}
                className={`p-3 rounded-2xl border text-left transition-colors ${
                  !draft.reducedMotion
                    ? 'border-orange-500/60 bg-orange-500/15 text-orange-100'
                    : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs">
                  <Sparkles size={14} className="text-orange-400" />
                  <span>炫彩动效</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">旋转黑胶与流光歌词</p>
              </button>

              <button
                type="button"
                onClick={() => setDraft({ ...draft, reducedMotion: true })}
                className={`p-3 rounded-2xl border text-left transition-colors ${
                  draft.reducedMotion
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs">
                  <Zap size={14} className="text-emerald-400" />
                  <span>轻量流畅</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">关闭动画与模糊，省电不卡顿</p>
              </button>
            </div>
          </div>

          {/* Default quality */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">默认播放与下载音质</label>
            <div className="grid grid-cols-2 gap-2.5">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, quality: q.value as QualityLevel })}
                  className={`px-3 py-2.5 rounded-xl border text-center transition-colors ${
                    draft.quality === q.value
                      ? 'border-orange-500/60 bg-orange-500/15 text-orange-200'
                      : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <div className="font-semibold text-xs">{q.short}</div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">{q.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Search limit */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">每音源搜索上限（5 - 50）</label>
            <input
              type="number"
              min={5}
              max={50}
              value={draft.searchLimit}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  searchLimit: Math.max(5, Math.min(50, Number(e.target.value) || 20)),
                })
              }
              className="w-full rounded-xl bg-zinc-900 border border-white/10 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-orange-500"
            />
          </div>

          {/* Connectivity test */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors"
            >
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}
              <span>测试服务连通性</span>
            </button>

            {testResult && (
              <div
                className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                )}
                <span>{testResult.text}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-white/10 bg-zinc-900/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-zinc-400 hover:text-white transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 text-xs font-semibold text-white hover:brightness-110 transition-all"
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
};
