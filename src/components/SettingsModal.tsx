import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FolderCheck,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Music2,
  Plug,
  PlugZap,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { BRIDGE_SCRIPT_PATH, pingBridge, useBridgeStatus } from '../api/bridgeClient';
import {
  clearSavedDirectoryHandle,
  getDownloadStorageCapabilities,
  getSavedDirectoryHandle,
  pickDownloadDirectory,
  testFileManagerPicker,
} from '../api/downloadDir';
import { isExtProvider, openExtVerifyPage } from '../api/extBridgeSource';
import { searchSongs } from '../api/musicClient';
import {
  BUILTIN_PROVIDERS,
  EXT_ACTIVE_PROVIDERS,
  EXT_INACTIVE_PROVIDERS,
  getEffectiveMotionMode,
  QUALITY_OPTIONS,
} from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import type {
  AppConfig,
  DownloadSaveMode,
  MotionMode,
  PlayMode,
  ProviderId,
  QualityLevel,
} from '../types/music';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { config, updateConfig } = usePlayer();
  const bridge = useBridgeStatus();
  const caps = useMemo(() => getDownloadStorageCapabilities(), []);

  const [showInactiveSources, setShowInactiveSources] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [dirFeedback, setDirFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pickingDir, setPickingDir] = useState(false);
  const [testingFileManager, setTestingFileManager] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [extTesting, setExtTesting] = useState(false);
  const [extTestResult, setExtTestResult] = useState<{
    ok: boolean;
    text: string;
    challengeUrl?: string;
  } | null>(null);

  const latestConfigRef = useRef<AppConfig>(config);
  latestConfigRef.current = config;

  const commitConfig = (patch: Partial<AppConfig>) => {
    const next = { ...latestConfigRef.current, ...patch };
    latestConfigRef.current = next;
    updateConfig(next);
  };

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setExtTestResult(null);
    setDirFeedback(null);
    pingBridge();

    let cancelled = false;
    void getSavedDirectoryHandle().then((handle) => {
      if (cancelled) return;
      if (handle?.name) {
        if (config.downloadDirName !== handle.name) {
          updateConfig({ ...config, downloadDirName: handle.name });
        }
      } else if (config.downloadSaveMode === 'directory') {
        updateConfig({ ...config, downloadSaveMode: 'default', downloadDirName: '' });
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
    // Only reset transient modal feedback when opening/closing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  if (!open) return null;

  const selectedProviders = config.defaultProviders;
  const saveMode: DownloadSaveMode = config.downloadSaveMode || 'default';
  const motionMode = getEffectiveMotionMode(config);
  const playMode: PlayMode = config.playMode || 'loop';

  const toggleProvider = (id: ProviderId) => {
    if (selectedProviders.includes(id)) {
      const next = selectedProviders.filter((p) => p !== id);
      if (next.length === 0) return;
      commitConfig({ defaultProviders: next });
    } else {
      commitConfig({ defaultProviders: [...selectedProviders, id] });
    }
  };

  const resetBuiltinProviders = () => {
    commitConfig({ defaultProviders: ['kuwo', 'netease', 'es'] });
  };

  const selectAllExtProviders = () => {
    const merged = Array.from(
      new Set<ProviderId>([...selectedProviders, ...EXT_ACTIVE_PROVIDERS.map((p) => p.id)])
    );
    commitConfig({ defaultProviders: merged });
  };

  const clearExtProviders = () => {
    const rest = selectedProviders.filter((id) => !isExtProvider(id));
    commitConfig({ defaultProviders: rest.length > 0 ? rest : ['kuwo', 'netease'] });
  };

  const handlePickDirectory = async () => {
    if (!caps.supportsDirectoryPicker) {
      commitConfig({ downloadSaveMode: 'file-manager' });
      setDirFeedback({
        ok: true,
        text: '当前手机/浏览器不支持固定目录绑定，已为您切换为「文件管理器保存」模式，下载时可自由选择保存目录。',
      });
      return;
    }

    setPickingDir(true);
    setDirFeedback(null);
    try {
      const res = await pickDownloadDirectory();
      if (res) {
        commitConfig({
          downloadSaveMode: 'directory',
          downloadDirName: res.name,
        });
        setDirFeedback({
          ok: true,
          text: `已绑定下载目录「${res.name}」，后续下载将直接写入该文件夹。`,
        });
      }
    } catch (err) {
      const isRestrictedDir =
        err instanceof DOMException &&
        (err.name === 'SecurityError' || err.name === 'NotAllowedError');
      setDirFeedback({
        ok: false,
        text: isRestrictedDir
          ? '系统限制绑定根目录或系统 Download 根目录，请在文件管理器里新建或进入子文件夹（如 Music）后再点「使用此文件夹」。'
          : err instanceof Error
          ? err.message
          : '目录选择失败，可改用「每次自选」模式',
      });
    } finally {
      setPickingDir(false);
    }
  };

  const handleClearDirectory = async () => {
    await clearSavedDirectoryHandle();
    commitConfig({
      downloadSaveMode: 'default',
      downloadDirName: '',
    });
    setDirFeedback({ ok: true, text: '已恢复为浏览器默认下载目录。' });
  };

  const handleTestFileManager = async () => {
    setTestingFileManager(true);
    setDirFeedback(null);
    try {
      const res = await testFileManagerPicker();
      if (res === 'opened') {
        setDirFeedback({
          ok: true,
          text: '系统保存菜单调起成功，后续下载歌曲完成后点击底部「保存到文件管理器」即可自选目录。',
        });
      } else if (res === 'cancelled') {
        setDirFeedback({
          ok: true,
          text: '已成功弹出系统保存/分享菜单（已取消测试保存），下载歌曲时可正常使用。',
        });
      } else if (res === 'insecure') {
        setDirFeedback({
          ok: false,
          text: '当前为非 HTTPS 页面，手机浏览器限制调起系统保存菜单，请通过 HTTPS 打开后再试。',
        });
      } else {
        setDirFeedback({
          ok: false,
          text: '当前浏览器不支持系统文件保存/分享接口，下载时将自动回退到浏览器默认下载。',
        });
      }
    } finally {
      setTestingFileManager(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const { songs, warnings } = await searchSongs(config, '晴天', ['kuwo'], 1);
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
      const { songs, byProvider } = await searchSongs(config, '晴天', ['ext_netease'], 1);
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-white/12 bg-[#0b0b10] shadow-2xl shadow-black/80 overflow-hidden max-h-[90dvh] flex flex-col"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-orange-500/25 via-rose-500/20 to-amber-400/20 border border-orange-400/30 flex items-center justify-center text-orange-300">
              <Settings2 size={16} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-white leading-tight">
                播放器设置
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">音质、下载目录与音源配置</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-sm">
          {/* Section 1: Quality & Search Limit */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Music2 size={14} className="text-orange-400" />
              <span>音质与搜索</span>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-zinc-400">默认播放与下载音质</label>
              <div className="grid grid-cols-3 gap-2">
                {QUALITY_OPTIONS.map((q) => {
                  const active = config.quality === q.value;
                  return (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => commitConfig({ quality: q.value as QualityLevel })}
                      className={`px-2.5 py-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                        active
                          ? 'border-orange-500/60 bg-orange-500/15 text-orange-100 shadow-sm shadow-orange-500/10'
                          : 'border-white/[0.08] bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900 hover:border-white/15'
                      }`}
                    >
                      <div className="font-semibold text-xs">{q.short}</div>
                      <div className="text-[10px] text-zinc-400 truncate mt-0.5">{q.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <label className="block text-[11px] text-zinc-400">界面动效</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'lite', label: '轻量', desc: '省电流畅' },
                    { id: 'standard', label: '普通', desc: '星空动效' },
                    { id: 'full', label: '炫彩', desc: '全效流光' },
                  ] as { id: MotionMode; label: string; desc: string }[]
                ).map((m) => {
                  const active = motionMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        commitConfig({ motionMode: m.id, reducedMotion: m.id === 'lite' })
                      }
                      className={`px-2.5 py-2 rounded-xl border text-center transition-all cursor-pointer ${
                        active
                          ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                          : 'border-white/[0.08] bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900 hover:border-white/15'
                      }`}
                    >
                      <div className="font-semibold text-xs">{m.label}</div>
                      <div className="text-[10px] text-zinc-400 truncate mt-0.5">{m.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <label className="block text-[11px] text-zinc-400">默认播放模式</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'loop', label: '列表循环' },
                    { id: 'single', label: '单曲循环' },
                    { id: 'shuffle', label: '随机播放' },
                    { id: 'sequence', label: '顺序播放' },
                  ] as { id: PlayMode; label: string }[]
                ).map((pm) => {
                  const active = playMode === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => commitConfig({ playMode: pm.id })}
                      className={`px-2 py-2 rounded-xl border text-center text-[11px] font-medium transition-all cursor-pointer ${
                        active
                          ? 'border-orange-500/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/[0.08] bg-zinc-900/70 text-zinc-300 hover:bg-zinc-900 hover:border-white/15'
                      }`}
                    >
                      {pm.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
              <div>
                <label className="block text-xs font-medium text-zinc-200">每音源搜索上限</label>
                <p className="text-[11px] text-zinc-500">单次检索返回条数（5 - 50）</p>
              </div>
              <input
                type="number"
                min={5}
                max={50}
                value={config.searchLimit}
                onChange={(e) =>
                  commitConfig({
                    searchLimit: Math.max(5, Math.min(50, Number(e.target.value) || 20)),
                  })
                }
                className="w-20 text-center rounded-xl bg-zinc-900 border border-white/10 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-zinc-100 focus:outline-none focus:border-orange-500"
              />
            </div>
          </section>

          {/* Section 2: Download Directory (Desktop + Mobile File Manager) */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <FolderOpen size={14} className="text-amber-400" />
                <span>音乐下载目录</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.05] text-zinc-300 truncate max-w-[170px]">
                {saveMode === 'directory' && config.downloadDirName
                  ? `目录：${config.downloadDirName}`
                  : saveMode === 'file-manager'
                  ? '每次自选位置'
                  : '浏览器默认'}
              </span>
            </div>

            <div
              className={`grid grid-cols-1 gap-2 ${
                caps.supportsDirectoryPicker ? 'sm:grid-cols-3' : 'grid-cols-2'
              }`}
            >
              {/* Browser Default */}
              <button
                type="button"
                onClick={() => {
                  commitConfig({ downloadSaveMode: 'default' });
                  setDirFeedback(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  saveMode === 'default'
                    ? 'border-orange-500/55 bg-orange-500/12 text-white'
                    : 'border-white/[0.08] bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <HardDriveDownload size={13} className="text-orange-400 shrink-0" />
                  <span>默认下载</span>
                </div>
                <p className="text-[10px] text-zinc-400 mt-1 leading-snug">
                  直接存入系统默认下载文件夹
                </p>
              </button>

              {/* Bound Local Directory (Desktop Chromium & Android Chrome 132+) */}
              {caps.supportsDirectoryPicker && (
                <button
                  type="button"
                  disabled={pickingDir}
                  onClick={() => void handlePickDirectory()}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    saveMode === 'directory' && config.downloadDirName
                      ? 'border-emerald-500/55 bg-emerald-500/12 text-white'
                      : 'border-white/[0.08] bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    {pickingDir ? (
                      <Loader2 size={13} className="animate-spin text-emerald-400 shrink-0" />
                    ) : (
                      <FolderCheck size={13} className="text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {config.downloadDirName ? config.downloadDirName : '选择文件夹'}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-400 mt-1 leading-snug">
                    点击弹出文件管理器绑定目录
                  </p>
                </button>
              )}

              {/* Per-download System Picker / Share Sheet */}
              <button
                type="button"
                onClick={() => {
                  commitConfig({ downloadSaveMode: 'file-manager' });
                  setDirFeedback(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  saveMode === 'file-manager'
                    ? 'border-sky-500/55 bg-sky-500/12 text-white'
                    : 'border-white/[0.08] bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Smartphone size={13} className="text-sky-400 shrink-0" />
                  <span>每次自选</span>
                </div>
                <p className="text-[10px] text-zinc-400 mt-1 leading-snug">
                  下载完成时弹出保存菜单
                </p>
              </button>
            </div>

            {saveMode === 'file-manager' && (
              <div
                className={`rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed space-y-2 ${
                  caps.supportsSaveFilePicker || caps.supportsFileShare
                    ? 'border-sky-500/25 bg-sky-500/[0.08] text-sky-100/90'
                    : 'border-amber-500/25 bg-amber-500/[0.08] text-amber-200/90'
                }`}
              >
                {caps.supportsSaveFilePicker || caps.supportsFileShare ? (
                  <>
                    <p>
                      {caps.supportsDirectoryPicker
                        ? '已开启「每次自选」：每首歌下载完成会在底部出现「保存到文件管理器」按钮，点击弹出保存菜单。如果想固定存到同一个目录，直接点上方「选择文件夹」即可。'
                        : '当前浏览器不支持预先绑定固定目录。开启后，歌曲下载完成会在底部出现「保存到文件管理器」按钮，点击即可调起系统菜单选择“存储到文件”。'}
                    </p>
                    <button
                      type="button"
                      disabled={testingFileManager}
                      onClick={() => void handleTestFileManager()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 text-[11px] font-medium text-sky-100 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {testingFileManager ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <FolderOpen size={12} />
                      )}
                      <span>测试调起系统保存菜单</span>
                    </button>
                  </>
                ) : !caps.isSecureContext ? (
                  <p>
                    当前页面未通过 HTTPS 访问，浏览器禁止调起系统文件分享/保存菜单。请改用 HTTPS 地址，或选择「默认下载」。
                  </p>
                ) : (
                  <p>
                    当前浏览器不支持系统文件分享/保存接口，下载时会自动回退到浏览器默认下载目录。
                  </p>
                )}
              </div>
            )}

            {saveMode === 'directory' && config.downloadDirName && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-[11px] text-emerald-200">
                <span className="truncate">当前绑定目录：{config.downloadDirName}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handlePickDirectory()}
                    className="text-emerald-300 hover:text-white underline cursor-pointer"
                  >
                    更换
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearDirectory()}
                    className="inline-flex items-center gap-0.5 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <RotateCcw size={11} />
                    <span>清除</span>
                  </button>
                </div>
              </div>
            )}

            {dirFeedback && (
              <p
                className={`text-[11px] leading-relaxed ${
                  dirFeedback.ok ? 'text-emerald-300/90' : 'text-amber-300/90'
                }`}
              >
                {dirFeedback.text}
              </p>
            )}
          </section>

          {/* Section 3: Audio Sources (Moved from main page) */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <SlidersHorizontal size={14} className="text-rose-400" />
                <span>音源选择</span>
              </div>
              <span className="text-[11px] text-zinc-400 tabular-nums">
                已选 {selectedProviders.length} 个
              </span>
            </div>

            {/* Builtin Sources */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-400">
                  内置音源（免验证直连）
                </span>
                <button
                  type="button"
                  onClick={resetBuiltinProviders}
                  className="text-[11px] text-zinc-400 hover:text-orange-300 transition-colors cursor-pointer"
                >
                  恢复默认
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {BUILTIN_PROVIDERS.map((p) => {
                  const checked = selectedProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProvider(p.id)}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs text-left select-none transition-colors cursor-pointer ${
                        checked
                          ? 'border-orange-500/45 bg-orange-500/12 text-white'
                          : 'border-white/[0.07] bg-zinc-900/50 text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-orange-500 border-orange-400 text-white'
                            : 'border-white/20 bg-black/40'
                        }`}
                      >
                        {checked && <Check size={10} strokeWidth={3} />}
                      </span>
                      <span className="truncate font-medium text-[11px]">{p.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Extended Bridge Sources */}
            <div className="space-y-2 pt-2.5 border-t border-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-medium text-zinc-400 truncate">
                    扩展音源（{EXT_ACTIVE_PROVIDERS.length} 源）
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full border shrink-0 ${
                      bridge.connected
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {bridge.connected ? <PlugZap size={10} /> : <Plug size={10} />}
                    {bridge.connected ? `v${bridge.version}` : '需油猴脚本'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 text-[11px]">
                  <button
                    type="button"
                    onClick={selectAllExtProviders}
                    className="text-zinc-400 hover:text-orange-300 transition-colors cursor-pointer"
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    onClick={clearExtProviders}
                    className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    清空
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {EXT_ACTIVE_PROVIDERS.map((p) => {
                  const checked = selectedProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProvider(p.id)}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs text-left select-none transition-colors cursor-pointer ${
                        checked
                          ? 'border-emerald-500/45 bg-emerald-500/12 text-white'
                          : 'border-white/[0.07] bg-zinc-900/50 text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-emerald-500 border-emerald-400 text-white'
                            : 'border-white/20 bg-black/40'
                        }`}
                      >
                        {checked && <Check size={10} strokeWidth={3} />}
                      </span>
                      <span className="truncate font-medium text-[11px]">{p.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Collapsible Inactive Sources */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowInactiveSources((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer py-1"
                >
                  <span>已失效音源（{EXT_INACTIVE_PROVIDERS.length} 个，可勾选测试）</span>
                  <ChevronDown
                    size={13}
                    className={`transition-transform ${showInactiveSources ? 'rotate-180' : ''}`}
                  />
                </button>

                {showInactiveSources && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1.5">
                    {EXT_INACTIVE_PROVIDERS.map((p) => {
                      const checked = selectedProviders.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleProvider(p.id)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs text-left select-none transition-colors cursor-pointer ${
                            checked
                              ? 'border-zinc-500/60 bg-zinc-800/80 text-zinc-200'
                              : 'border-white/[0.05] bg-white/[0.02] text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? 'bg-zinc-500 border-zinc-400 text-white'
                                : 'border-white/15 bg-black/40'
                            }`}
                          >
                            {checked && <Check size={10} strokeWidth={3} />}
                          </span>
                          <span className="truncate font-medium text-[11px]">{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Section 4: Bridge & Diagnostics (Collapsible to keep settings clean) */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDiagnostics((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                {bridge.connected ? (
                  <PlugZap size={14} className="text-emerald-400" />
                ) : (
                  <Plug size={14} className="text-amber-400" />
                )}
                <span>油猴桥接与连通性检测</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${
                    bridge.connected
                      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {bridge.connected ? `已连接 v${bridge.version}` : '未检测到脚本'}
                </span>
                <ChevronDown
                  size={14}
                  className={`text-zinc-400 transition-transform ${showDiagnostics ? 'rotate-180' : ''}`}
                />
              </div>
            </button>

            {showDiagnostics && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/[0.06]">
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  安装 Tampermonkey / Violentmonkey 脚本后即可启用扩展音源；如遇 CF 验证过期，点击「CF 验证」通过校验后切回即可。
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={BRIDGE_SCRIPT_PATH}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-orange-500/40 bg-orange-500/15 hover:bg-orange-500/25 text-xs font-medium text-orange-200 transition-colors"
                  >
                    <span>安装脚本</span>
                    <ExternalLink size={12} />
                  </a>

                  <button
                    type="button"
                    onClick={() => void openExtVerifyPage()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-200 transition-colors cursor-pointer"
                  >
                    <ShieldCheck size={13} />
                    <span>CF 验证</span>
                  </button>

                  <button
                    type="button"
                    disabled={extTesting}
                    onClick={handleTestExt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    {extTesting ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
                    <span>测扩展源</span>
                  </button>

                  <button
                    type="button"
                    disabled={testing}
                    onClick={handleTest}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    {testing ? <Loader2 size={13} className="animate-spin" /> : <Wifi size={13} />}
                    <span>测内置源</span>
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

                {testResult && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
                      testResult.ok
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    )}
                    <span>{testResult.text}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-5 py-3.5 border-t border-white/[0.08] bg-zinc-900/60 safe-bottom">
          <span className="text-[11px] text-zinc-400">所有修改已自动保存至本地</span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 via-rose-500 to-amber-500 text-xs font-semibold text-white shadow-md shadow-orange-500/20 hover:brightness-110 transition-all cursor-pointer"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
