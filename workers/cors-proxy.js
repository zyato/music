/**
 * Zero-server Cloudflare Worker gateway for Music (GitHub Pages) — Plan A.
 *
 * Architecture:
 *   POST /rpc         - Routes unified music RPC calls to the configured upstream adapter
 *                       (reads UPSTREAM_GATEWAY / UPSTREAM_SIGN_KEY / UPSTREAM_XOR_KEY from
 *                       Cloudflare Secrets so zero upstream domains/keys exist in git).
 *                       Returns direct audio URLs so each user streams/downloads from their
 *                       own IP with zero audio bandwidth passing through the Worker.
 *   GET  /?url=...    - Allowlisted CORS relay for public lyric/metadata APIs (music.163.com, kuwo.cn).
 *
 * Extensibility:
 *   Add new non-gateway music providers by registering a new adapter in `ADAPTERS`
 *   (e.g. `POST /adapter/<name>`) while reusing the same Origin allowlist & CORS layer.
 *
 * Required Cloudflare Worker Environment Variables (Settings -> Variables and Secrets):
 *   ALLOWED_ORIGINS   (Text)   - Comma-separated frontend origins, e.g. "https://music.yato.top"
 *   UPSTREAM_GATEWAY  (Secret) - Full upstream RPC endpoint URL
 *   UPSTREAM_SIGN_KEY (Secret) - Upstream HMAC-SHA256 signing key
 *   UPSTREAM_XOR_KEY  (Secret) - Upstream cyclic XOR key
 */

const ALLOWED_PUBLIC_HOSTS = new Set([
  'music.163.com',
  'kuwo.cn',
  'm.kuwo.cn',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

function parseAllowedOrigins(env) {
  const raw = (env && typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

function corsHeaders(allowedOrigin) {
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    for (let j = 0; j < slice.length; j++) bin += String.fromCharCode(slice[j]);
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function xorBytes(data, key) {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ key[i % key.length];
  }
  return out;
}

function escapeGoJsonString(str) {
  return JSON.stringify(str)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return escapeGoJsonString(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${escapeGoJsonString(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return escapeGoJsonString(String(value));
}

function formatSignValue(value) {
  if (value !== null && typeof value === 'object') return canonicalJson(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    return Number.isFinite(value) && Math.trunc(value) === value
      ? String(Math.trunc(value))
      : String(value);
  }
  return String(value);
}

async function computeHmacSignature(payload, secret) {
  const keys = Object.keys(payload)
    .filter((k) => {
      if (k === 'signature') return false;
      const v = payload[k];
      return v !== null && v !== undefined && !(typeof v === 'string' && v === '');
    })
    .sort();
  const canonical = keys.map((k) => `${k}=${formatSignValue(payload[k])}`).join('&');
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(canonical));
  return bytesToBase64(new Uint8Array(sig));
}

function randomHex(nBytes) {
  const arr = new Uint8Array(nBytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Default RPC adapter. Additional independent music sources can be registered
 * in `ADAPTERS` below without changing CORS, auth, or routing boilerplate.
 */
async function defaultGatewayAdapter(request, env, origin) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders(origin) });
  }

  const gatewayUrl = (env.UPSTREAM_GATEWAY || '').trim();
  const signKey = (env.UPSTREAM_SIGN_KEY || '').trim();
  const xorKeyStr = (env.UPSTREAM_XOR_KEY || '').trim();
  if (!gatewayUrl || !signKey || !xorKeyStr) {
    return new Response(
      JSON.stringify({
        resCode: -1,
        resMsg: 'Worker missing UPSTREAM_GATEWAY / UPSTREAM_SIGN_KEY / UPSTREAM_XOR_KEY secrets',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response('Invalid JSON body', { status: 400, headers: corsHeaders(origin) });
  }

  const event = typeof body?.event === 'string' ? body.event.trim() : '';
  const params = body?.params && typeof body.params === 'object' ? body.params : {};
  if (!event) {
    return new Response('Missing event', { status: 400, headers: corsHeaders(origin) });
  }

  const envelope = {
    ...params,
    event,
    platform: 'android',
    version: '4.0.0',
    requestTime: Math.floor(Date.now() / 1000),
    requestNonce: randomHex(16),
  };
  envelope.signature = await computeHmacSignature(envelope, signKey);

  const xorKey = textEncoder.encode(xorKeyStr);
  const encodedBody = bytesToBase64(xorBytes(textEncoder.encode(JSON.stringify(envelope)), xorKey));

  const upstream = await fetch(gatewayUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'text/plain; charset=utf-8',
      'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36',
    },
    body: encodedBody,
  });

  const rawResp = await upstream.text();
  if (!upstream.ok) {
    return new Response(`Upstream HTTP ${upstream.status}`, {
      status: 502,
      headers: corsHeaders(origin),
    });
  }

  const plainText = textDecoder.decode(xorBytes(base64ToBytes(rawResp), xorKey));
  return new Response(plainText, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
    },
  });
}

function deriveApiOrigin(mainOrigin) {
  try {
    const u = new URL(mainOrigin);
    if (u.hostname.startsWith('music.')) {
      return `${u.protocol}//music-api.${u.hostname.slice('music.'.length)}`;
    }
  } catch {
    // ignore
  }
  return mainOrigin;
}

async function bridgeConfigAdapter(request, env, origin) {
  if (request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders(origin) });
  }
  const bridgeOrigin = (env.BRIDGE_UPSTREAM_ORIGIN || '').trim().replace(/\/+$/, '');
  const bridgeApiOrigin =
    (env.BRIDGE_API_ORIGIN || '').trim().replace(/\/+$/, '') ||
    (bridgeOrigin ? deriveApiOrigin(bridgeOrigin) : '');
  const bridgeCnOrigin = (env.BRIDGE_CN_ORIGIN || '').trim().replace(/\/+$/, '');
  const bridgeVersion = (env.BRIDGE_UPSTREAM_VERSION || '2026.11.22').trim();
  if (!bridgeOrigin) {
    return new Response(
      JSON.stringify({
        error: 'Worker missing BRIDGE_UPSTREAM_ORIGIN secret',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } }
    );
  }
  return new Response(
    JSON.stringify({
      origin: bridgeOrigin,
      apiOrigin: bridgeApiOrigin,
      cnOrigin: bridgeCnOrigin,
      version: bridgeVersion,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=300',
        ...corsHeaders(origin),
      },
    }
  );
}

// Registry for future independent music source adapters (e.g. '/adapter/qq', '/adapter/kugou').
const ADAPTERS = {
  '/rpc': defaultGatewayAdapter,
  '/bridge-config': bridgeConfigAdapter,
};

export default {
  async fetch(request, env) {
    const allowedOrigins = parseAllowedOrigins(env);
    if (allowedOrigins.size === 0) {
      return new Response('Server misconfigured: ALLOWED_ORIGINS is not set', { status: 500 });
    }

    const origin = (request.headers.get('Origin') || '').trim().replace(/\/+$/, '');
    if (!origin || !allowedOrigins.has(origin)) {
      return new Response('Forbidden origin', {
        status: 403,
        headers: { Vary: 'Origin' },
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const reqUrl = new URL(request.url);
    const adapter = ADAPTERS[reqUrl.pathname];
    if (adapter) {
      return adapter(request, env, origin);
    }

    const targetParam = reqUrl.searchParams.get('url');
    if (!targetParam) {
      return new Response(JSON.stringify({ ok: true, service: 'music-gateway' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
      });
    }

    let targetUrl;
    try {
      targetUrl = new URL(targetParam);
    } catch {
      return new Response('Invalid target URL', { status: 400, headers: corsHeaders(origin) });
    }

    if (
      (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') ||
      !ALLOWED_PUBLIC_HOSTS.has(targetUrl.hostname)
    ) {
      return new Response(`Forbidden host: ${targetUrl.hostname}`, {
        status: 403,
        headers: corsHeaders(origin),
      });
    }

    const forwardHeaders = new Headers();
    forwardHeaders.set('Accept', request.headers.get('Accept') || 'application/json, text/plain, */*');
    forwardHeaders.set(
      'User-Agent',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36'
    );
    if (targetUrl.hostname.endsWith('kuwo.cn')) {
      forwardHeaders.set('Referer', `${targetUrl.origin}/`);
    }

    const upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
    });

    const respHeaders = new Headers(corsHeaders(origin));
    const respCT = upstream.headers.get('Content-Type');
    if (respCT) respHeaders.set('Content-Type', respCT);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  },
};
