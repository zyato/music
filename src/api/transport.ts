import { WORKER_PROXY_URL } from '../config/appConfig';
import type { AppConfig } from '../types/music';

function getGatewayBase(): string {
  const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
  if (isDev) {
    return '/__api_proxy__';
  }
  return WORKER_PROXY_URL.replace(/\/+$/, '');
}

export function getRpcEndpoint(): string {
  return `${getGatewayBase()}/rpc`;
}

export function getBridgeConfigEndpoint(): string {
  return `${getGatewayBase()}/bridge-config`;
}

export function getTabosAdapterEndpoint(): string {
  return `${getGatewayBase()}/adapter/tabos`;
}

export function getVisitEndpoint(): string {
  return `${getGatewayBase()}/visit`;
}

export function buildProxiedUrl(targetUrl: string): string {
  return `${getGatewayBase()}/?url=${encodeURIComponent(targetUrl)}`;
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  /**
   * True when the target origin already sends `Access-Control-Allow-Origin: *`
   * (e.g. m.kuwo.cn, cover CDNs) and can bypass the Worker proxy.
   */
  directCorsAllowed?: boolean;
}

export async function apiFetch(
  targetUrl: string,
  _cfg: AppConfig,
  options: ApiFetchOptions = {}
): Promise<Response> {
  const fetchUrl = options.directCorsAllowed ? targetUrl : buildProxiedUrl(targetUrl);

  return fetch(fetchUrl, {
    method: options.method || 'GET',
    headers: options.headers,
    body: options.body,
    signal: options.signal,
  });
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
