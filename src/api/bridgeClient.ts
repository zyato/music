import { useEffect, useState } from 'react';

export const BRIDGE_CHANNEL = 'ZPOD_MUSIC_BRIDGE';
export const BRIDGE_SCRIPT_PATH = './userscript/music-bridge.user.js';

export interface BridgeStatus {
  connected: boolean;
  version: string;
  capabilities: string[];
}

export class BridgeNotInstalledError extends Error {
  readonly code = 'BRIDGE_NOT_INSTALLED';
  constructor(message = '未检测到油猴桥接脚本，请在设置中安装并启用后重试') {
    super(message);
    this.name = 'BridgeNotInstalledError';
  }
}

export class BridgeChallengeError extends Error {
  readonly code = 'BRIDGE_CF_CHALLENGE';
  readonly verifyUrl: string;
  constructor(verifyUrl: string, message = '扩展音源需要完成一次 Cloudflare 人机验证') {
    super(message);
    this.name = 'BridgeChallengeError';
    this.verifyUrl = verifyUrl;
  }
}

interface PendingRequest {
  resolve: (resp: BridgeHttpResponse) => void;
  reject: (err: Error) => void;
  timer: number;
}

export interface BridgeHttpResponse {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  cfChallenge: boolean;
  data: string | ArrayBuffer;
  error?: string;
}

export interface BridgeRequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  responseType?: 'text' | 'arraybuffer';
  timeoutMs?: number;
  signal?: AbortSignal;
  verifyUrl?: string;
}

let statusState: BridgeStatus = {
  connected: false,
  version: '',
  capabilities: [],
};

const statusListeners = new Set<(s: BridgeStatus) => void>();
const pendingMap = new Map<string, PendingRequest>();
let listenerAttached = false;
let reqSeq = 0;

function notifyStatus() {
  const snapshot = { ...statusState };
  for (const fn of statusListeners) {
    fn(snapshot);
  }
}

function postBridgeMessage(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  const origin = window.location.origin === 'null' ? '*' : window.location.origin;
  window.postMessage({ channel: BRIDGE_CHANNEL, from: 'page', ...payload }, origin);
}

function syncFromDomMarker() {
  if (typeof document === 'undefined') return;
  const ver = document.documentElement?.dataset?.zpodMusicBridge;
  if (ver && !statusState.connected) {
    statusState = {
      connected: true,
      version: ver,
      capabilities: ['http', 'binary', 'ext'],
    };
    notifyStatus();
  }
}

function attachWindowListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  syncFromDomMarker();

  window.addEventListener('message', (event: MessageEvent) => {
    if (window.location.origin !== 'null' && event.origin !== window.location.origin) return;
    const msg = event.data as Record<string, unknown> | null;
    if (!msg || typeof msg !== 'object' || msg.channel !== BRIDGE_CHANNEL) return;
    if (msg.from === 'page') return;

    if (msg.type === 'BRIDGE_READY' || msg.type === 'PONG') {
      const nextVersion = typeof msg.version === 'string' ? msg.version : '1.0.0';
      const nextCaps = Array.isArray(msg.capabilities)
        ? msg.capabilities.filter((c): c is string => typeof c === 'string')
        : [];
      if (
        !statusState.connected ||
        statusState.version !== nextVersion ||
        statusState.capabilities.length !== nextCaps.length
      ) {
        statusState = {
          connected: true,
          version: nextVersion,
          capabilities: nextCaps,
        };
        notifyStatus();
      }
      return;
    }

    if (msg.type === 'HTTP_RESPONSE' && typeof msg.id === 'string') {
      const pending = pendingMap.get(msg.id);
      if (!pending) return;
      pendingMap.delete(msg.id);
      window.clearTimeout(pending.timer);
      pending.resolve({
        ok: Boolean(msg.ok),
        status: typeof msg.status === 'number' ? msg.status : 0,
        statusText: typeof msg.statusText === 'string' ? msg.statusText : '',
        contentType: typeof msg.contentType === 'string' ? msg.contentType : '',
        cfChallenge: Boolean(msg.cfChallenge),
        data:
          msg.data instanceof ArrayBuffer || typeof msg.data === 'string' ? msg.data : '',
        error: typeof msg.error === 'string' ? msg.error : undefined,
      });
    }
  });
}

export function getBridgeStatus(): BridgeStatus {
  attachWindowListener();
  return { ...statusState };
}

export function pingBridge(): void {
  attachWindowListener();
  postBridgeMessage({ type: 'PING' });
}

export function subscribeBridgeStatus(listener: (s: BridgeStatus) => void): () => void {
  attachWindowListener();
  statusListeners.add(listener);
  listener({ ...statusState });
  if (!statusState.connected) {
    pingBridge();
  }
  return () => {
    statusListeners.delete(listener);
  };
}

export function useBridgeStatus(): BridgeStatus {
  const [status, setStatus] = useState<BridgeStatus>(() => getBridgeStatus());

  useEffect(() => {
    const unsub = subscribeBridgeStatus(setStatus);
    const t1 = window.setTimeout(() => {
      if (!statusState.connected) pingBridge();
    }, 350);
    const t2 = window.setTimeout(() => {
      if (!statusState.connected) pingBridge();
    }, 1200);
    return () => {
      unsub();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  return status;
}

export async function ensureBridgeReady(timeoutMs = 1000): Promise<BridgeStatus> {
  attachWindowListener();
  if (statusState.connected) return { ...statusState };

  return new Promise<BridgeStatus>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      unsub();
      reject(new BridgeNotInstalledError());
    }, timeoutMs);

    const unsub = subscribeBridgeStatus((s) => {
      if (s.connected) {
        window.clearTimeout(timer);
        unsub();
        resolve(s);
      }
    });

    pingBridge();
  });
}

export function detectCloudflareChallenge(
  status: number,
  contentType: string,
  bodyText: string
): boolean {
  if (status === 403 || status === 503) {
    const lowerCt = (contentType || '').toLowerCase();
    const text = bodyText || '';
    if (
      text.includes('challenges.cloudflare.com') ||
      text.includes('cf_chl_opt') ||
      text.includes('Just a moment')
    ) {
      return true;
    }
    if (lowerCt.includes('text/html') && text.includes('cloudflare')) {
      return true;
    }
  }
  return false;
}

export async function bridgeRequest(
  url: string,
  options: BridgeRequestOptions = {}
): Promise<BridgeHttpResponse> {
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  await ensureBridgeReady();

  const id = `br_${Date.now()}_${++reqSeq}`;
  const timeoutMs = options.timeoutMs ?? 20000;

  return new Promise<BridgeHttpResponse>((resolve, reject) => {
    const onAbort = () => {
      const pending = pendingMap.get(id);
      if (pending) {
        pendingMap.delete(id);
        window.clearTimeout(pending.timer);
      }
      postBridgeMessage({ type: 'HTTP_ABORT', id });
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (options.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = window.setTimeout(() => {
      pendingMap.delete(id);
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
      postBridgeMessage({ type: 'HTTP_ABORT', id });
      reject(new Error('油猴桥接响应超时'));
    }, timeoutMs + 2000);

    pendingMap.set(id, {
      resolve: (resp) => {
        if (options.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        resolve(resp);
      },
      reject: (err) => {
        if (options.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        reject(err);
      },
      timer,
    });

    postBridgeMessage({
      type: 'HTTP_REQUEST',
      id,
      url,
      method: options.method || 'GET',
      headers: options.headers || {},
      body: options.body,
      responseType: options.responseType || 'text',
      timeoutMs,
    });
  });
}

export async function bridgeFetchText(
  url: string,
  options: Omit<BridgeRequestOptions, 'responseType'> = {}
): Promise<string> {
  const resp = await bridgeRequest(url, { ...options, responseType: 'text' });
  const text = typeof resp.data === 'string' ? resp.data : '';
  if (resp.cfChallenge || detectCloudflareChallenge(resp.status, resp.contentType, text)) {
    throw new BridgeChallengeError(options.verifyUrl || url);
  }
  if (!resp.ok) {
    const snippet = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    throw new Error(
      resp.error ||
        `桥接请求失败 (HTTP ${resp.status})${snippet ? `: ${snippet}` : ''}`
    );
  }
  return text;
}

export async function bridgeFetchBytes(
  url: string,
  options: Omit<BridgeRequestOptions, 'responseType'> = {}
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const resp = await bridgeRequest(url, { ...options, responseType: 'arraybuffer' });
  if (resp.cfChallenge) {
    throw new BridgeChallengeError(options.verifyUrl || url);
  }
  if (!resp.ok) {
    throw new Error(resp.error || `桥接下载失败 (HTTP ${resp.status})`);
  }
  const buf = resp.data instanceof ArrayBuffer ? resp.data : new ArrayBuffer(0);
  return {
    bytes: new Uint8Array(buf),
    contentType: resp.contentType,
  };
}
