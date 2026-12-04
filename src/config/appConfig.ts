import type { AppConfig, ProviderId, QualityLevel } from '../types/music';

export const WORKER_PROXY_URL = 'https://music-api.yato.top';

export const ALL_PROVIDERS: { id: ProviderId; label: string; desc: string }[] = [
  { id: 'kuwo', label: '酷我', desc: '酷我音乐上游音源' },
  { id: 'netease', label: '网易云', desc: '网易云音乐上游音源' },
  { id: 'es', label: 'ES 曲库', desc: '聚合曲库索引源' },
  { id: 'sou', label: '聚合源', desc: '备用聚合搜索源' },
];

export const ARTIST_PROVIDERS: ProviderId[] = ['kuwo', 'netease'];

export const QUALITY_OPTIONS: { value: QualityLevel; label: string; short: string; desc: string }[] = [
  { value: 1, label: '标准音质 (128 kbps)', short: '128K', desc: '加载最快，体积小' },
  { value: 2, label: '高品质 (320 kbps)', short: '320K', desc: '默认推荐，高清 MP3' },
  { value: 3, label: '无损音质 (FLAC · 需服务端授权)', short: 'FLAC', desc: '无损优先，不可用时自动降级' },
];

const STORAGE_KEY = 'music.config.v1';

export function getDefaultConfig(): AppConfig {
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return {
    baseUrl: 'https://hk.zpod.net',
    appRequestPath: '/appRequest',
    providers: ['kuwo', 'netease', 'es', 'sou'],
    defaultProviders: ['kuwo', 'netease', 'es'],
    searchLimit: 20,
    quality: 2,
    platform: 'android',
    version: '4.0.0',
    reducedMotion: prefersReduced,
  };
}

export function loadConfig(): AppConfig {
  const defaults = getDefaultConfig();
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return {
      ...defaults,
      providers:
        Array.isArray(parsed.providers) && parsed.providers.length > 0
          ? parsed.providers
          : defaults.providers,
      defaultProviders:
        Array.isArray(parsed.defaultProviders) && parsed.defaultProviders.length > 0
          ? parsed.defaultProviders
          : defaults.defaultProviders,
      searchLimit:
        typeof parsed.searchLimit === 'number' && parsed.searchLimit > 0
          ? Math.min(50, Math.floor(parsed.searchLimit))
          : defaults.searchLimit,
      quality:
        parsed.quality === 1 || parsed.quality === 2 || parsed.quality === 3
          ? parsed.quality
          : defaults.quality,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : defaults.reducedMotion,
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

export function getQualityLabel(q: number): string {
  if (q === 3) return 'FLAC';
  if (q === 2) return '320K';
  if (q === 1) return '128K';
  return '未知';
}
