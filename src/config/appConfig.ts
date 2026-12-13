import type {
  AppConfig,
  DownloadSaveMode,
  MotionMode,
  PlayMode,
  ProviderId,
  QualityLevel,
} from '../types/music';

export const WORKER_PROXY_URL = 'https://music-api.yato.top';

export interface ProviderOption {
  id: ProviderId;
  label: string;
  desc: string;
  group: 'builtin' | 'bridge';
  inactive?: boolean;
}

export const BUILTIN_PROVIDERS: ProviderOption[] = [
  { id: 'kuwo', label: '渴望-zp', desc: '渴望上游音源 (zp)', group: 'builtin' },
  { id: 'netease', label: '婉约-zp', desc: '婉约上游音源 (zp)', group: 'builtin' },
  { id: 'es', label: 'ES-zp', desc: 'ES 聚合索引源 (zp)', group: 'builtin' },
  { id: 'tabos_netease', label: '婉约-ip', desc: '免验证直连 · 婉约（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_qq', label: '清泉-ip', desc: '免验证直连 · 清泉（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_kuwo', label: '渴望-ip', desc: '免验证直连 · 渴望（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_kugou', label: '空港-ip', desc: '免验证直连 · 空港（支持 FLAC）', group: 'builtin' },
];

export const EXT_ACTIVE_PROVIDERS: ProviderOption[] = [
  { id: 'ext_cn_netease', label: '婉约-gdcn', desc: '国内扩展音源 · 婉约（免翻墙）', group: 'bridge' },
  { id: 'ext_cn_embeat', label: 'Embeat-gdcn', desc: '国内扩展音源 · Embeat（免翻墙）', group: 'bridge' },
  { id: 'ext_netease', label: '婉约-gdos', desc: '海外扩展音源 · 婉约', group: 'bridge' },
  { id: 'ext_kuwo', label: '渴望-gdos', desc: '海外扩展音源 · 渴望（支持 FLAC）', group: 'bridge' },
  { id: 'ext_joox', label: 'JooX-gdos', desc: '海外扩展音源 · JooX', group: 'bridge' },
  { id: 'ext_apple', label: 'AM-gdos', desc: '海外扩展音源 · AM', group: 'bridge' },
  { id: 'ext_ytmusic', label: 'YTM-gdos', desc: '海外扩展音源 · YTM', group: 'bridge' },
  { id: 'ext_embeat', label: 'Embeat-gdos', desc: '海外扩展音源 · Embeat', group: 'bridge' },
  { id: 'ext_bilibili', label: 'Bilibili-gdos', desc: '海外扩展音源 · Bilibili', group: 'bridge' },
];

export const EXT_INACTIVE_PROVIDERS: ProviderOption[] = [
  { id: 'sou', label: '聚合-zp', desc: '聚合上游音源（暂失效）', group: 'builtin', inactive: true },
  { id: 'ext_tencent', label: '清泉-gdos', desc: '扩展音源 · 清泉（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_kugou', label: '空港-gdos', desc: '扩展音源 · 空港（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_migu', label: '蘑菇-gdos', desc: '扩展音源 · 蘑菇（暂失效）', group: 'bridge', inactive: true },
];

export const EXT_PROVIDERS: ProviderOption[] = [...EXT_ACTIVE_PROVIDERS, ...EXT_INACTIVE_PROVIDERS];

export const ALL_PROVIDERS: ProviderOption[] = [...BUILTIN_PROVIDERS, ...EXT_PROVIDERS];

export const VALID_PROVIDER_SET = new Set<ProviderId>(ALL_PROVIDERS.map((p) => p.id));

export const ARTIST_PROVIDERS: ProviderId[] = ['kuwo', 'netease'];

export const QUALITY_OPTIONS: { value: QualityLevel; label: string; short: string; desc: string }[] = [
  { value: 1, label: '标准音质 (128 kbps)', short: '128K', desc: '加载最快，体积小' },
  { value: 2, label: '高品质 (320 kbps)', short: '320K', desc: '默认推荐，高清音质' },
  { value: 3, label: '无损音质 (FLAC)', short: 'FLAC', desc: '高解析无损（自动降级）' },
];

const STORAGE_KEY = 'music.config.v1';

export function getEffectiveMotionMode(
  cfg: Pick<AppConfig, 'motionMode' | 'reducedMotion'>
): MotionMode {
  if (cfg.motionMode === 'lite' || cfg.motionMode === 'standard' || cfg.motionMode === 'full') {
    return cfg.motionMode;
  }
  return cfg.reducedMotion ? 'lite' : 'standard';
}

export function nextMotionMode(mode: MotionMode): MotionMode {
  if (mode === 'lite') return 'standard';
  if (mode === 'standard') return 'full';
  return 'lite';
}

export function getDefaultConfig(): AppConfig {
  return {
    providers: ALL_PROVIDERS.map((p) => p.id),
    defaultProviders: ['kuwo', 'netease', 'es'],
    searchLimit: 20,
    quality: 2,
    reducedMotion: false,
    motionMode: 'standard',
    playMode: 'loop',
    downloadSaveMode: 'default',
    downloadDirName: '',
  };
}

function sanitizeProviderList(input: unknown, fallback: ProviderId[]): ProviderId[] {
  if (!Array.isArray(input)) return fallback;
  const filtered = input.filter(
    (p): p is ProviderId => typeof p === 'string' && VALID_PROVIDER_SET.has(p as ProviderId)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : fallback;
}

export function loadConfig(): AppConfig {
  const defaults = getDefaultConfig();
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    const motionMode: MotionMode =
      parsed.motionMode === 'lite' || parsed.motionMode === 'standard' || parsed.motionMode === 'full'
        ? parsed.motionMode
        : typeof parsed.reducedMotion === 'boolean'
        ? parsed.reducedMotion
          ? 'lite'
          : 'standard'
        : defaults.motionMode || 'standard';

    const playMode: PlayMode =
      parsed.playMode === 'sequence' ||
      parsed.playMode === 'loop' ||
      parsed.playMode === 'single' ||
      parsed.playMode === 'shuffle'
        ? parsed.playMode
        : defaults.playMode || 'loop';

    const downloadSaveMode: DownloadSaveMode =
      parsed.downloadSaveMode === 'directory' ||
      parsed.downloadSaveMode === 'file-manager' ||
      parsed.downloadSaveMode === 'default'
        ? parsed.downloadSaveMode
        : 'default';

    return {
      ...defaults,
      providers: sanitizeProviderList(parsed.providers, defaults.providers),
      defaultProviders: sanitizeProviderList(parsed.defaultProviders, defaults.defaultProviders),
      searchLimit:
        typeof parsed.searchLimit === 'number' && Number.isFinite(parsed.searchLimit)
          ? Math.max(5, Math.min(50, Math.floor(parsed.searchLimit)))
          : defaults.searchLimit,
      quality:
        parsed.quality === 1 || parsed.quality === 2 || parsed.quality === 3
          ? parsed.quality
          : defaults.quality,
      reducedMotion: motionMode === 'lite',
      motionMode,
      playMode,
      downloadSaveMode,
      downloadDirName:
        typeof parsed.downloadDirName === 'string' ? parsed.downloadDirName.slice(0, 120) : '',
    };
  } catch {
    return defaults;
  }
}

export function saveConfig(cfg: AppConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore quota/storage errors in private browsing mode.
  }
}

const EXT_LOSSLESS_SOURCES = new Set([
  'tabos_netease',
  'tabos_qq',
  'tabos_kuwo',
  'tabos_kugou',
  'ext_cn_netease',
  'ext_netease',
  'ext_joox',
  'ext_tencent',
  'ext_kuwo',
]);

const EXT_STANDARD_ONLY_SOURCES = new Set(['ext_ytmusic', 'ext_bilibili']);

/**
 * Returns the exact quality tiers supported by a given provider.
 * Built-in gateway sources only support 128K (1) and 320K (2); requesting 3 degrades quality.
 */
export function getSupportedQualitiesForSource(source: string): QualityLevel[] {
  const key = (source || '').trim().toLowerCase();
  if (EXT_LOSSLESS_SOURCES.has(key)) return [1, 2, 3];
  if (EXT_STANDARD_ONLY_SOURCES.has(key)) return [1];
  return [1, 2];
}

export function clampQualityForSource(source: string, desired: number): QualityLevel {
  const supported = getSupportedQualitiesForSource(source);
  const target = (desired >= 3 ? 3 : desired === 2 ? 2 : 1) as QualityLevel;
  if (supported.includes(target)) return target;
  for (let i = supported.length - 1; i >= 0; i--) {
    if (supported[i] <= target) return supported[i];
  }
  return supported[0];
}

export function getQualityLabel(q: number): string {
  if (q === 3) return 'FLAC';
  if (q === 2) return '320K';
  if (q === 1) return '128K';
  return '未知';
}
