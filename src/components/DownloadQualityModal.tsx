import React, { useEffect, useState } from 'react';
import { Check, Download, Sparkles, X } from 'lucide-react';
import {
  clampQualityForSource,
  getSupportedQualitiesForSource,
  QUALITY_OPTIONS,
} from '../config/appConfig';
import { usePlayer } from '../context/PlayerContext';
import type { QualityLevel } from '../types/music';
import { getProviderMeta } from '../utils/format';
import { CoverImage } from './CoverImage';

export const DownloadQualityModal: React.FC = () => {
  const { config, updateConfig, downloadPromptSong, closeDownloadPrompt, startDownload } =
    usePlayer();
  const [rememberDefault, setRememberDefault] = useState(false);

  useEffect(() => {
    if (!downloadPromptSong) return;
    setRememberDefault(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDownloadPrompt();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [downloadPromptSong, closeDownloadPrompt]);

  if (!downloadPromptSong) return null;

  const song = downloadPromptSong;
  const provider = getProviderMeta(song.source);
  const supportedQualities = getSupportedQualitiesForSource(song.source);
  const availableOptions = QUALITY_OPTIONS.filter((q) => supportedQualities.includes(q.value));
  const effectiveDefault = clampQualityForSource(song.source, config.quality);

  const handleChoose = (quality: QualityLevel) => {
    if (rememberDefault && quality !== config.quality) {
      updateConfig({ ...config, quality });
    }
    closeDownloadPrompt();
    startDownload(song, quality);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
      onClick={closeDownloadPrompt}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl border border-white/12 bg-zinc-950 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Download size={16} className="text-orange-400" />
            <h3 className="text-sm font-semibold text-white">选择下载清晰度</h3>
          </div>
          <button
            type="button"
            onClick={closeDownloadPrompt}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Song preview */}
          <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.03] border border-white/[0.07]">
            <CoverImage
              src={song.cover}
              alt={song.name || song.id}
              className="w-12 h-12 shrink-0 shadow-md"
              roundedClass="rounded-xl"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  {song.name || song.id}
                </p>
                <span
                  className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border font-medium ${provider.badgeClass}`}
                >
                  {provider.label}
                </span>
              </div>
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {song.artist || '未知歌手'}
                {song.album ? ` · ${song.album}` : ''}
              </p>
            </div>
          </div>

          {/* Quality options (strictly filtered to qualities supported by this source) */}
          <div className="space-y-2">
            {availableOptions.map((q) => {
              const isDefault = effectiveDefault === q.value;
              const isFlac = q.value === 3;
              return (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => handleChoose(q.value)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-left transition-all cursor-pointer group ${
                    isFlac
                      ? 'border-emerald-500/30 bg-emerald-500/[0.07] hover:bg-emerald-500/15 hover:border-emerald-400/50'
                      : isDefault
                      ? 'border-orange-500/35 bg-orange-500/[0.08] hover:bg-orange-500/15 hover:border-orange-400/60'
                      : 'border-white/10 bg-zinc-900/70 hover:bg-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{q.label}</span>
                      {isFlac && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 font-semibold">
                          <Sparkles size={10} />
                          无损
                        </span>
                      )}
                      {isDefault && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/10 text-zinc-300">
                          当前默认
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{q.desc}</p>
                  </div>
                  <span className="w-8 h-8 rounded-xl bg-white/[0.07] group-hover:bg-orange-500 text-zinc-300 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                    <Download size={14} />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Remember default checkbox */}
          <label
            onClick={() => setRememberDefault((v) => !v)}
            className="flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer select-none pt-0.5"
          >
            <span
              className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                rememberDefault
                  ? 'bg-orange-500 border-orange-400 text-white'
                  : 'border-white/20 bg-black/40'
              }`}
            >
              {rememberDefault && <Check size={11} strokeWidth={3} />}
            </span>
            <span>同时设为默认播放与下载音质</span>
          </label>
        </div>
      </div>
    </div>
  );
};
