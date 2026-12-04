import type { AppConfig } from '../types/music';

export class CorsBlockedError extends Error {
  readonly targetUrl: string;

  constructor(targetUrl: string, cause?: unknown) {
    super(
      `浏览器 CORS 策略拦截了对 ${targetUrl} 的直连请求。请在右上角「网络设置」中配置免费的 Cloudflare Worker CORS 代理地址（项目已内置一键部署模板 workers/cors-proxy.js）。`
    );
    this.name = 'CorsBlockedError';
    this.targetUrl = targetUrl;
    if (cause instanceof Error) {
      this.cause = cause;
    }
  }
}

export function buildProxiedUrl(targetUrl: string, cfg: AppConfig): string {
  if (cfg.transportMode === 'dev-proxy') {
    return `/__api_proxy__?url=${encodeURIComponent(targetUrl)}`;
  }

  if (cfg.transportMode === 'proxy') {
    const proxy = cfg.corsProxyUrl.trim();
    if (!proxy) {
      return targetUrl;
    }
    if (proxy.includes('{url}')) {
      return proxy.replace('{url}', encodeURIComponent(targetUrl));
    }
    if (proxy.endsWith('url=') || proxy.endsWith('?')) {
      return `${proxy}${encodeURIComponent(targetUrl)}`;
    }
    const separator = proxy.includes('?') ? '&' : '?';
    return `${proxy.replace(/\/+$/, '')}${separator}url=${encodeURIComponent(targetUrl)}`;
  }

  return targetUrl;
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  /**
   * True when the target origin already sends `Access-Control-Allow-Origin: *`
   * (e.g. m.kuwo.cn, player.zpod.net, cover CDNs) and can bypass the CORS proxy.
   */
  directCorsAllowed?: boolean;
}

export async function apiFetch(
  targetUrl: string,
  cfg: AppConfig,
  options: ApiFetchOptions = {}
): Promise<Response> {
  const useDirect = Boolean(options.directCorsAllowed) || cfg.transportMode === 'direct';
  const fetchUrl = useDirect ? targetUrl : buildProxiedUrl(targetUrl, cfg);

  try {
    return await fetch(fetchUrl, {
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof TypeError && !options.directCorsAllowed && cfg.transportMode === 'direct') {
      throw new CorsBlockedError(targetUrl, err);
    }
    throw err;
  }
}

export function upgradeToHttps(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice('http://'.length)}`;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  return trimmed;
}
