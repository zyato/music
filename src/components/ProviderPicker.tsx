import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Plug, PlugZap, SlidersHorizontal } from 'lucide-react';
import { BRIDGE_SCRIPT_PATH, useBridgeStatus } from '../api/bridgeClient';
import { isExtProvider, openExtVerifyPage } from '../api/extBridgeSource';
import {
  ALL_PROVIDERS,
  ARTIST_PROVIDERS,
  BUILTIN_PROVIDERS,
  EXT_ACTIVE_PROVIDERS,
  EXT_INACTIVE_PROVIDERS,
} from '../config/appConfig';
import type { ProviderId, SearchType } from '../types/music';

interface ProviderPickerProps {
  searchType: SearchType;
  selected: ProviderId[];
  onChange: (next: ProviderId[]) => void;
  onOpenSettings: () => void;
}

export const ProviderPicker: React.FC<ProviderPickerProps> = ({
  searchType,
  selected,
  onChange,
  onOpenSettings,
}) => {
  const [open, setOpen] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bridge = useBridgeStatus();

  const isArtistMode = searchType === 'artist';
  const availableIds = isArtistMode
    ? ARTIST_PROVIDERS
    : ALL_PROVIDERS.map((p) => p.id);
  const activeSelected = selected.filter((id) => availableIds.includes(id));
  const effectiveSelected =
    activeSelected.length > 0 ? activeSelected : isArtistMode ? ARTIST_PROVIDERS : ['kuwo' as ProviderId];
  const hasExtSelected = effectiveSelected.some((id) => isExtProvider(id));

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const toggleOne = (id: ProviderId) => {
    if (selected.includes(id)) {
      const next = selected.filter((p) => p !== id);
      if (next.filter((p) => availableIds.includes(p)).length === 0) return;
      onChange(next);
    } else {
      onChange([...selected, id]);
    }
  };

  const selectOnlyBuiltin = () => {
    onChange(['kuwo', 'netease', 'es']);
  };

  const selectAllExt = () => {
    const merged = Array.from(
      new Set<ProviderId>([...selected, ...EXT_ACTIVE_PROVIDERS.map((p) => p.id)])
    );
    onChange(merged);
  };

  const clearExt = () => {
    const rest = selected.filter((id) => !isExtProvider(id));
    onChange(rest.length > 0 ? rest : ['kuwo', 'netease']);
  };

  const summaryLabels = effectiveSelected
    .slice(0, 2)
    .map((id) => ALL_PROVIDERS.find((p) => p.id === id)?.label || id);
  const summaryText =
    effectiveSelected.length <= 2
      ? summaryLabels.join('、')
      : `${summaryLabels.join('、')} 等 ${effectiveSelected.length} 个`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-colors cursor-pointer ${
          open
            ? 'bg-white/15 border-orange-400/50 text-white'
            : 'bg-black/35 border-white/10 hover:border-white/25 text-zinc-200'
        }`}
      >
        <SlidersHorizontal size={13} className="text-orange-400 shrink-0" />
        <span className="text-zinc-400 shrink-0">音源</span>
        <span className="font-medium text-white truncate max-w-[170px] sm:max-w-[220px]">
          {summaryText}
        </span>
        {hasExtSelected && (
          <span
            title={bridge.connected ? `油猴桥接已连接 v${bridge.version}` : '未检测到油猴桥接脚本'}
            className={`w-2 h-2 rounded-full shrink-0 ${
              bridge.connected ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
        )}
        <ChevronDown
          size={14}
          className={`text-zinc-400 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[310px] sm:w-[400px] z-40 rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl shadow-2xl shadow-black/60 p-3.5 space-y-3.5">
          {/* Builtin Group */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-300">
                内置音源（免验证直连）
              </span>
              {!isArtistMode && (
                <button
                  type="button"
                  onClick={selectOnlyBuiltin}
                  className="text-[11px] text-zinc-400 hover:text-orange-300 transition-colors cursor-pointer"
                >
                  恢复默认
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(isArtistMode
                ? BUILTIN_PROVIDERS.filter((p) => ARTIST_PROVIDERS.includes(p.id))
                : BUILTIN_PROVIDERS
              ).map((p) => {
                const checked = selected.includes(p.id);
                return (
                  <label
                    key={p.id}
                    onClick={() => toggleOne(p.id)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs cursor-pointer select-none transition-colors ${
                      checked
                        ? 'border-orange-500/45 bg-orange-500/12 text-white'
                        : 'border-white/[0.07] bg-white/[0.03] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-orange-500 border-orange-400 text-white'
                          : 'border-white/20 bg-black/40'
                      }`}
                    >
                      {checked && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className="truncate font-medium">{p.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Extended Bridge Group */}
          {!isArtistMode && (
            <div className="space-y-2 pt-2.5 border-t border-white/10">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-zinc-300 truncate">
                    扩展音源（可用 {EXT_ACTIVE_PROVIDERS.length} 源）
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full border shrink-0 ${
                      bridge.connected
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {bridge.connected ? <PlugZap size={10} /> : <Plug size={10} />}
                    {bridge.connected ? `已桥接` : '需油猴脚本'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px]">
                  <button
                    type="button"
                    onClick={selectAllExt}
                    className="text-zinc-400 hover:text-orange-300 transition-colors cursor-pointer"
                  >
                    全选可用
                  </button>
                  <button
                    type="button"
                    onClick={clearExt}
                    className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    清空
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {EXT_ACTIVE_PROVIDERS.map((p) => {
                  const checked = selected.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      onClick={() => toggleOne(p.id)}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer select-none transition-colors ${
                        checked
                          ? 'border-emerald-500/45 bg-emerald-500/12 text-white'
                          : 'border-white/[0.07] bg-white/[0.03] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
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
                    </label>
                  );
                })}
              </div>

              {/* Collapsible Inactive Sources Group */}
              <div className="pt-1.5 border-t border-white/[0.07] space-y-2">
                <button
                  type="button"
                  onClick={() => setShowInactive((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                >
                  <span>已失效音源（{EXT_INACTIVE_PROVIDERS.length} 个，可勾选测试是否恢复）</span>
                  <ChevronDown
                    size={13}
                    className={`transition-transform ${showInactive ? 'rotate-180' : ''}`}
                  />
                </button>

                {showInactive && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {EXT_INACTIVE_PROVIDERS.map((p) => {
                      const checked = selected.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          onClick={() => toggleOne(p.id)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer select-none transition-colors ${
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
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bridge quick links */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-zinc-400">
                <div className="flex items-center gap-2.5">
                  <a
                    href={BRIDGE_SCRIPT_PATH}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-orange-300 hover:text-orange-200"
                  >
                    <span>安装脚本</span>
                    <ExternalLink size={11} />
                  </a>
                  <button
                    type="button"
                    onClick={() => void openExtVerifyPage()}
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    <span>CF 验证</span>
                    <ExternalLink size={11} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenSettings();
                  }}
                  className="text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  桥接设置 →
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
