// ==UserScript==
// @name         Zpod Music Bridge (本地扩展音源桥接)
// @namespace    https://music.yato.top/
// @version      1.0.3
// @description  为 Music 播放器提供本地油猴桥接，复用浏览器自身网络与 Cookie 池访问扩展音源及跨域音频下载。
// @author       Music
// @match        https://music.yato.top/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      music.126.net
// @connect      qq.com
// @connect      qpic.cn
// @connect      kuwo.cn
// @connect      joox.com
// @connect      bilivideo.com
// @connect      hdslb.com
// @connect      googlevideo.com
// @connect      googleusercontent.com
// @connect      *
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  const CHANNEL = 'ZPOD_MUSIC_BRIDGE';
  const VERSION = '1.0.3';
  const CAPABILITIES = ['http', 'binary', 'ext'];
  const activeRequests = new Map();
  const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  function markDomReady() {
    try {
      if (document && document.documentElement) {
        document.documentElement.dataset.zpodMusicBridge = VERSION;
      }
    } catch {
      // ignore
    }
  }

  function postToPage(payload, transfer) {
    try {
      const targetOrigin = pageWindow.location.origin === 'null' ? '*' : pageWindow.location.origin;
      const message = Object.assign({ channel: CHANNEL, from: 'bridge' }, payload);
      if (transfer && transfer.length > 0) {
        pageWindow.postMessage(message, targetOrigin, transfer);
      } else {
        pageWindow.postMessage(message, targetOrigin);
      }
    } catch (err) {
      console.error('[ZpodMusicBridge] postMessage failed:', err);
    }
  }

  function announceReady() {
    markDomReady();
    postToPage({
      type: 'BRIDGE_READY',
      version: VERSION,
      capabilities: CAPABILITIES,
    });
  }

  function parseHeaderValue(rawHeaders, name) {
    if (!rawHeaders) return '';
    const target = name.toLowerCase();
    const lines = String(rawHeaders).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const idx = lines[i].indexOf(':');
      if (idx === -1) continue;
      const k = lines[i].slice(0, idx).trim().toLowerCase();
      if (k === target) {
        return lines[i].slice(idx + 1).trim();
      }
    }
    return '';
  }

  function isCloudflareChallenge(status, rawHeaders, bodyText) {
    const mitigated = parseHeaderValue(rawHeaders, 'cf-mitigated').toLowerCase();
    if (mitigated.includes('challenge')) return true;
    if (status === 403 || status === 503) {
      const text = String(bodyText || '');
      if (
        text.includes('challenges.cloudflare.com') ||
        text.includes('cf_chl_opt') ||
        text.includes('Just a moment')
      ) {
        return true;
      }
    }
    return false;
  }

  function handleHttpRequest(msg) {
    const id = msg.id;
    const rawUrl = typeof msg.url === 'string' ? msg.url.trim() : '';
    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      postToPage({
        type: 'HTTP_RESPONSE',
        id,
        ok: false,
        status: 0,
        statusText: 'Invalid URL',
        contentType: '',
        cfChallenge: false,
        error: '无效的请求地址',
      });
      return;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      postToPage({
        type: 'HTTP_RESPONSE',
        id,
        ok: false,
        status: 0,
        statusText: 'Unsupported Protocol',
        contentType: '',
        cfChallenge: false,
        error: '仅支持 http/https 协议',
      });
      return;
    }

    const responseType = msg.responseType === 'arraybuffer' ? 'arraybuffer' : 'text';
    const timeout = typeof msg.timeoutMs === 'number' && msg.timeoutMs > 0 ? msg.timeoutMs : 20000;

    const handle = GM_xmlhttpRequest({
      method: msg.method || 'GET',
      url: parsedUrl.toString(),
      headers: msg.headers && typeof msg.headers === 'object' ? msg.headers : {},
      data: typeof msg.body === 'string' ? msg.body : undefined,
      responseType,
      anonymous: false,
      timeout,
      onload(resp) {
        activeRequests.delete(id);
        const contentType = parseHeaderValue(resp.responseHeaders, 'content-type');
        const bodyForCheck = responseType === 'text' ? resp.responseText || '' : '';
        const cfChallenge = isCloudflareChallenge(resp.status, resp.responseHeaders, bodyForCheck);

        if (responseType === 'arraybuffer') {
          const buf = resp.response instanceof ArrayBuffer ? resp.response : new ArrayBuffer(0);
          postToPage(
            {
              type: 'HTTP_RESPONSE',
              id,
              ok: resp.status >= 200 && resp.status < 300 && !cfChallenge,
              status: resp.status,
              statusText: resp.statusText || '',
              contentType,
              cfChallenge,
              data: buf,
            },
            [buf]
          );
          return;
        }

        postToPage({
          type: 'HTTP_RESPONSE',
          id,
          ok: resp.status >= 200 && resp.status < 300 && !cfChallenge,
          status: resp.status,
          statusText: resp.statusText || '',
          contentType,
          cfChallenge,
          data: typeof resp.responseText === 'string' ? resp.responseText : '',
        });
      },
      onerror(err) {
        activeRequests.delete(id);
        postToPage({
          type: 'HTTP_RESPONSE',
          id,
          ok: false,
          status: 0,
          statusText: 'Network Error',
          contentType: '',
          cfChallenge: false,
          error: (err && (err.error || err.statusText)) || '网络请求失败（请检查油猴脚本域名授权）',
        });
      },
      ontimeout() {
        activeRequests.delete(id);
        postToPage({
          type: 'HTTP_RESPONSE',
          id,
          ok: false,
          status: 0,
          statusText: 'Timeout',
          contentType: '',
          cfChallenge: false,
          error: '桥接请求超时',
        });
      },
      onabort() {
        activeRequests.delete(id);
        postToPage({
          type: 'HTTP_RESPONSE',
          id,
          ok: false,
          status: 0,
          statusText: 'Aborted',
          contentType: '',
          cfChallenge: false,
          error: '请求已取消',
        });
      },
    });

    if (handle && typeof handle.abort === 'function') {
      activeRequests.set(id, handle);
    }
  }

  function onWindowMessage(event) {
    if (event.source !== window && event.source !== pageWindow) return;
    if (pageWindow.location.origin !== 'null' && event.origin !== pageWindow.location.origin) {
      return;
    }
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.channel !== CHANNEL || msg.from === 'bridge') {
      return;
    }

    if (msg.type === 'PING') {
      postToPage({
        type: 'PONG',
        version: VERSION,
        capabilities: CAPABILITIES,
      });
      return;
    }

    if (msg.type === 'HTTP_REQUEST') {
      handleHttpRequest(msg);
      return;
    }

    if (msg.type === 'HTTP_ABORT' && msg.id) {
      const handle = activeRequests.get(msg.id);
      if (handle) {
        activeRequests.delete(msg.id);
        try {
          handle.abort();
        } catch {
          // ignore
        }
      }
    }
  }

  pageWindow.addEventListener('message', onWindowMessage);

  announceReady();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announceReady, { once: true });
  }
})();
