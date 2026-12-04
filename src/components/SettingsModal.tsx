import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, Loader2, X, Wifi, Copy, Check } from 'lucide-react';
import { searchSongs } from '../api/musicClient';
import { QUALITY_OPTIONS } from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import type { AppConfig, QualityLevel, TransportMode } from '../types/music';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const WORKER_DEPLOY_HINT = `cd workers && npx wrangler deploy`;

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { config, updateConfig } = usePlayer();
  const [draft, setDraft] = useState<AppConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const isDev = Boolean(import.meta.env?.DEV);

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
        text: `连接成功！已从音乐网关获取 ${songs.length} 条结果。`,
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

  const copyCmd = async () => {
    try {
      await navigator.clipboard.writeText(WORKER_DEPLOY_HINT);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const modes: { id: TransportMode; title: string; desc: string; hidden?: boolean }[] = [
    {
      id: 'dev-proxy',
      title: '本地 Vite 开发代理',
      desc: 'npm run dev 自动启用，零配置调试',
      hidden: !isDev,
    },
    {
      id: 'proxy',
      title: 'Cloudflare Worker 代理（GitHub Pages 推荐）',
      desc: '仅转发 JSON API，音频流与封面直连 CDN',
    },
    {
      id: 'direct',
      title: '浏览器直连',
      desc: '适用于自定义支持 CORS 的网关或 CORS 插件环境',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-up w-full max-w-lg rounded-3xl border border-white/12 bg-zinc-950/95 backdrop-blur-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h3 className="text-base font-semibold text-white">播放器与网络设置</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-sm">
          {/* Transport mode */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-400 uppercase tracking-wider">
              API 传输模式
            </label>
            <div className="grid gap-2">
              {modes
                .filter((m) => !m.hidden)
                .map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, transportMode: m.id })}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                      draft.transportMode === m.id
                        ? 'border-orange-500/60 bg-orange-500/10'
                        : 'border-white/10 bg-zinc-900/60 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="font-medium text-zinc-100">{m.title}</div>
                    <div className="text-xs text-zinc-400 mt-0.5">{m.desc}</div>
                  </button>
                ))}
            </div>
          </div>

          {draft.transportMode === 'proxy' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                CORS 代理地址（Cloudflare Worker URL）
              </label>
              <input
                type="url"
                value={draft.corsProxyUrl}
                onChange={(e) => setDraft({ ...draft, corsProxyUrl: e.target.value })}
                placeholder="https://music-cors-proxy.<your-name>.workers.dev"
                className="w-full rounded-xl bg-zinc-900 border border-white/10 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-orange-500"
              />
              <div className="rounded-xl bg-zinc-900/80 border border-white/[0.07] p-3 text-xs text-zinc-400 space-y-1.5">
                <p>
                  <strong className="text-zinc-200">说明：</strong>
                  实测 <code className="text-orange-300">hk.zpod.net/appRequest</code> 与{' '}
                  <code className="text-orange-300">music.163.com</code> 未返回 CORS 响应头；但{' '}
                  <code className="text-emerald-300">player.zpod.net</code> 音频直链与封面 CDN 已开放{' '}
                  <code className="text-emerald-300">ACAO: *</code>。部署仓库自带的免费 Worker 后，音频下载与播放仍直连 CDN，不耗代理流量：
                </p>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
                  <span className="truncate">{WORKER_DEPLOY_HINT}</span>
                  <button
                    type="button"
                    onClick={copyCmd}
                    className="shrink-0 text-zinc-400 hover:text-white"
                    title="复制命令"
                  >
                    {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Gateway URL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">API 网关地址</label>
              <input
                type="url"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                className="w-full rounded-xl bg-zinc-900 border border-white/10 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">每音源搜索上限</label>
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
          </div>

          {/* Default quality */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">默认播放与下载音质</label>
            <div className="grid grid-cols-3 gap-2">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, quality: q.value as QualityLevel })}
                  className={`px-3 py-2 rounded-xl border text-center transition-colors ${
                    draft.quality === q.value
                      ? 'border-orange-500/60 bg-orange-500/15 text-orange-200'
                      : 'border-white/10 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <div className="font-semibold text-xs">{q.short}</div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">{q.desc}</div>
                </button>
              ))}
            </div>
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
              <span>测试当前配置连通性</span>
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
