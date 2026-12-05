import type { AppConfig, ProviderId, QualityLevel } from '../types/music';

export const WORKER_PROXY_URL = 'https://music-api.yato.top';

export interface ProviderOption {
  id: ProviderId;
  label: string;
  desc: string;
  group: 'builtin' | 'bridge';
  inactive?: boolean;
}

export const BUILTIN_PROVIDERS: ProviderOption[] = [
  { id: 'kuwo', label: '酷我', desc: '酷我音乐上游音源', group: 'builtin' },
  { id: 'netease', label: '网易云', desc: '网易云音乐上游音源', group: 'builtin' },
  { id: 'es', label: 'ES 曲库', desc: '聚合曲库索引源', group: 'builtin' },
  { id: 'sou', label: '聚合源', desc: '备用聚合搜索源', group: 'builtin' },
  { id: 'tabos_netease', label: '网易云 (无损)', desc: '免验证直连 · 网易云音乐（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_qq', label: 'QQ 音乐 (无损)', desc: '免验证直连 · QQ 音乐（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_kuwo', label: '酷我 (无损)', desc: '免验证直连 · 酷我音乐（支持 FLAC）', group: 'builtin' },
  { id: 'tabos_kugou', label: '酷狗 (无损)', desc: '免验证直连 · 酷狗音乐（支持 FLAC）', group: 'builtin' },
];

export const EXT_ACTIVE_PROVIDERS: ProviderOption[] = [
  { id: 'ext_cn_netease', label: '网易云 (国内拓展)', desc: '国内扩展音源 · 网易云音乐（免翻墙）', group: 'bridge' },
  { id: 'ext_cn_embeat', label: 'Embeat (国内拓展)', desc: '国内扩展音源 · Embeat（免翻墙）', group: 'bridge' },
  { id: 'ext_netease', label: '网易云 (扩展)', desc: '扩展音源 · 网易云音乐', group: 'bridge' },
  { id: 'ext_joox', label: 'JOOX', desc: '扩展音源 · JOOX', group: 'bridge' },
  { id: 'ext_ytmusic', label: 'YouTube Music', desc: '扩展音源 · YouTube Music', group: 'bridge' },
  { id: 'ext_embeat', label: 'Embeat', desc: '扩展音源 · Embeat', group: 'bridge' },
  { id: 'ext_bilibili', label: 'Bilibili', desc: '扩展音源 · B 站音频', group: 'bridge' },
];

export const EXT_INACTIVE_PROVIDERS: ProviderOption[] = [
  { id: 'ext_tencent', label: 'QQ 音乐', desc: '扩展音源 · QQ 音乐（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_kuwo', label: '酷我 (扩展)', desc: '扩展音源 · 酷我音乐（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_kugou', label: '酷狗', desc: '扩展音源 · 酷狗音乐（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_migu', label: '咪咕', desc: '扩展音源 · 咪咕音乐（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_baidu', label: '百度/千千', desc: '扩展音源 · 千千音乐（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_tidal', label: 'TIDAL', desc: '扩展音源 · TIDAL Hi-Fi（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_qobuz', label: 'Qobuz', desc: '扩展音源 · Qobuz Hi-Res（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_apple', label: 'Apple Music', desc: '扩展音源 · Apple Music（暂失效）', group: 'bridge', inactive: true },
  { id: 'ext_deezer', label: 'Deezer', desc: '扩展音源 · Deezer（暂失效）', group: 'bridge', inactive: true },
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

export function getDefaultConfig(): AppConfig {
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return {
    providers: ALL_PROVIDERS.map((p) => p.id),
    defaultProviders: ['kuwo', 'netease', 'es'],
    searchLimit: 20,
    quality: 2,
    reducedMotion: prefersReduced,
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
    return {
      ...defaults,
      providers: sanitizeProviderList(parsed.providers, defaults.providers),
      defaultProviders: sanitizeProviderList(parsed.defaultProviders, defaults.defaultProviders),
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
  'ext_qobuz',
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
