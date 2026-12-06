import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
  Wifi,
  Zap,
  Sparkles,
  Star,
  ExternalLink,
  Plug,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import { BRIDGE_SCRIPT_PATH, pingBridge, useBridgeStatus } from '../api/bridgeClient';
import { openExtVerifyPage } from '../api/extBridgeSource';
import { searchSongs } from '../api/musicClient';
import { QUALITY_OPTIONS, getEffectiveMotionMode } from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import type { AppConfig, QualityLevel } from '../types/music';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { config, updateConfig } = usePlayer();
  const bridge = useBridgeStatus();
  const [draft, setDraft] = useState<AppConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [extTesting, setExtTesting] = useState(false);
  const [extTestResult, setExtTestResult] = useState<{
    ok: boolean;
    text: string;
    challengeUrl?: string;
  } | null>(null);

  React.useEffect(() => {
    if (open) {
      setDraft(config);
      setTestResult(null);
      setExtTestResult(null);
      pingBridge();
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
      const { songs, warnings } = await searchSongs(draft, '晴天', ['kuwo'], 1);
      if (songs.length === 0 && warnings.length > 0) {
        setTestResult({ ok: false, text: warnings.join('; ') });
      } else {
        setTestResult({
          ok: true,
          text: `内置服务正常，已检索到 ${songs.length} 首歌曲。`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleTestExt = async () => {
    setExtTesting(true);
    setExtTestResult(null);
    try {
      const { songs, byProvider } = await searchSongs(draft, '晴天', ['ext_netease'], 1);
      const col = byProvider[0];
      if (col?.challengeUrl) {
        setExtTestResult({
          ok: false,
          text: '需要完成一次 Cloudflare 人机验证，点击右侧按钮通过后重试。',
          challengeUrl: col.challengeUrl,
        });
      } else if (col?.error) {
        setExtTestResult({ ok: false, text: col.error });
      } else {
        setExtTestResult({
          ok: true,
          text: `扩展音源桥接正常，已检索到 ${songs.length} 首歌曲。`,
        });
      }
    } catch (err) {
      setExtTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExtTesting(false);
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
          {/* Performance / Motion Toggle (3 tiers: full / standard / lite) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">界面性能模式</label>
            <div className="grid grid-cols-3 gap-2">
              {(() => {
                const draftMode = getEffectiveMotionMode(draft);
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, motionMode: 'full', reducedMotion: false })}
                      className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors ${
                        draftMode === 'full'
                          ? 'border-orange-500/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-xs">
                        <Sparkles size={14} className="text-orange-400 shrink-0" />
                        <span>炫彩动效</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">黑胶、光波与全套特效</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, motionMode: 'standard', reducedMotion: false })}
                      className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors ${
                        draftMode === 'standard'
                          ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
                          : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-xs">
                        <Star size={14} className="text-sky-400 shrink-0" />
                        <span>普通动效</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">星空、奔跑小狗与条形频谱</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, motionMode: 'lite', reducedMotion: true })}
                      className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors ${
                        draftMode === 'lite'
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                          : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-xs">
                        <Zap size={14} className="text-emerald-400 shrink-0" />
                        <span>轻量流畅</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">关闭特效，极致省电</p>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Default quality */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">默认播放与下载音质</label>
            <div className="grid grid-cols-3 gap-2">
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

          {/* Tampermonkey Bridge (Extended Sources) */}
          <div className="rounded-2xl border border-white/10 bg-zinc-900/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                {bridge.connected ? (
                  <PlugZap size={14} className="text-emerald-400" />
                ) : (
                  <Plug size={14} className="text-amber-400" />
                )}
                <span>油猴桥接（扩展音源）</span>
              </div>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${
                  bridge.connected
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                }`}
              >
                {bridge.connected ? `已连接 v${bridge.version}` : '未检测到脚本'}
              </span>
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              在浏览器安装 Tampermonkey / Violentmonkey 后点击安装脚本；首次使用或 CF 验证过期时，点「去完成 CF 验证」通过页面校验后切回即可。
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={BRIDGE_SCRIPT_PATH}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-orange-500/40 bg-orange-500/15 hover:bg-orange-500/25 text-xs font-medium text-orange-200 transition-colors"
              >
                <span>安装油猴脚本</span>
                <ExternalLink size={12} />
              </a>

              <button
                type="button"
                onClick={() => void openExtVerifyPage()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-200 transition-colors cursor-pointer"
              >
                <ShieldCheck size={13} />
                <span>去完成 CF 验证</span>
              </button>

              <button
                type="button"
                disabled={extTesting}
                onClick={handleTestExt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
              >
                {extTesting ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
                <span>测试扩展源</span>
              </button>
            </div>

            {extTestResult && (
              <div
                className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 text-xs ${
                  extTestResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {extTestResult.ok ? (
                    <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  )}
                  <span>{extTestResult.text}</span>
                </div>
                {extTestResult.challengeUrl && (
                  <a
                    href={extTestResult.challengeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 underline text-sky-300 hover:text-sky-200"
                  >
                    去验证
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Connectivity test */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
            >
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}
              <span>测试内置音源连通性</span>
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
