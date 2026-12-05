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

const TABOS_ALLOWED_SOURCES = new Set(['netease', 'qq', 'kuwo', 'kugou']);
const TABOS_SESSION_TTL_BUFFER_MS = 60_000;
let tabosSessionCache = null;
let tabosSessionPromise = null;

function base64UrlEncode(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const padded =
    str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return base64ToBytes(padded);
}

function decodeMsgpack(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  function readStr(len) {
    if (pos + len > bytes.length) throw new Error('Msgpack string truncated');
    const out = textDecoder.decode(bytes.subarray(pos, pos + len));
    pos += len;
    return out;
  }

  function readBin(len) {
    if (pos + len > bytes.length) throw new Error('Msgpack binary truncated');
    const out = bytes.slice(pos, pos + len);
    pos += len;
    return out;
  }

  function readArr(len) {
    const arr = new Array(len);
    for (let i = 0; i < len; i++) arr[i] = read();
    return arr;
  }

  function readMap(len) {
    const obj = {};
    for (let i = 0; i < len; i++) {
      const k = read();
      obj[String(k)] = read();
    }
    return obj;
  }

  function readExt(len) {
    if (pos + 1 + len > bytes.length) throw new Error('Msgpack ext truncated');
    pos += 1 + len;
    return null;
  }

  function read() {
    if (pos >= bytes.length) throw new Error('Msgpack unexpected EOF');
    const b = bytes[pos++];
    if (b <= 0x7f) return b;
    if (b >= 0xe0) return b - 256;
    if ((b & 0xf0) === 0x80) return readMap(b & 0x0f);
    if ((b & 0xf0) === 0x90) return readArr(b & 0x0f);
    if ((b & 0xe0) === 0xa0) return readStr(b & 0x1f);

    switch (b) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
        return readBin(bytes[pos++]);
      case 0xc5: {
        const l = view.getUint16(pos);
        pos += 2;
        return readBin(l);
      }
      case 0xc6: {
        const l = view.getUint32(pos);
        pos += 4;
        return readBin(l);
      }
      case 0xc7:
        return readExt(bytes[pos++]);
      case 0xc8: {
        const l = view.getUint16(pos);
        pos += 2;
        return readExt(l);
      }
      case 0xc9: {
        const l = view.getUint32(pos);
        pos += 4;
        return readExt(l);
      }
      case 0xca: {
        const v = view.getFloat32(pos);
        pos += 4;
        return v;
      }
      case 0xcb: {
        const v = view.getFloat64(pos);
        pos += 8;
        return v;
      }
      case 0xcc:
        return bytes[pos++];
      case 0xcd: {
        const v = view.getUint16(pos);
        pos += 2;
        return v;
      }
      case 0xce: {
        const v = view.getUint32(pos);
        pos += 4;
        return v;
      }
      case 0xcf: {
        const hi = view.getUint32(pos);
        const lo = view.getUint32(pos + 4);
        pos += 8;
        return hi * 4294967296 + lo;
      }
      case 0xd0: {
        const v = view.getInt8(pos);
        pos += 1;
        return v;
      }
      case 0xd1: {
        const v = view.getInt16(pos);
        pos += 2;
        return v;
      }
      case 0xd2: {
        const v = view.getInt32(pos);
        pos += 4;
        return v;
      }
      case 0xd3: {
        const hi = view.getInt32(pos);
        const lo = view.getUint32(pos + 4);
        pos += 8;
        return hi * 4294967296 + lo;
      }
      case 0xd4:
        return readExt(1);
      case 0xd5:
        return readExt(2);
      case 0xd6:
        return readExt(4);
      case 0xd7:
        return readExt(8);
      case 0xd8:
        return readExt(16);
      case 0xd9:
        return readStr(bytes[pos++]);
      case 0xda: {
        const l = view.getUint16(pos);
        pos += 2;
        return readStr(l);
      }
      case 0xdb: {
        const l = view.getUint32(pos);
        pos += 4;
        return readStr(l);
      }
      case 0xdc: {
        const l = view.getUint16(pos);
        pos += 2;
        return readArr(l);
      }
      case 0xdd: {
        const l = view.getUint32(pos);
        pos += 4;
        return readArr(l);
      }
      case 0xde: {
        const l = view.getUint16(pos);
        pos += 2;
        return readMap(l);
      }
      case 0xdf: {
        const l = view.getUint32(pos);
        pos += 4;
        return readMap(l);
      }
      default:
        throw new Error(`Unsupported msgpack tag 0x${b.toString(16)}`);
    }
  }

  return read();
}

function extractResponseCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    return headers
      .getSetCookie()
      .map((c) => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  }
  const single = headers.get('set-cookie') || '';
  if (!single) return '';
  return single
    .split(/,(?=\s*[A-Za-z0-9_-]+=)/)
    .map((c) => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function createTabosSession(tabosOrigin) {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const rawPub = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const clientPublicKey = base64UrlEncode(rawPub);

  const reqStart = Date.now();
  const resp = await fetch(`${tabosOrigin}/api/v1/music/secure/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-TabOS-Client': 'web',
      Origin: tabosOrigin,
      Referer: `${tabosOrigin}/music/v/home`,
      'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36',
    },
    body: JSON.stringify({ clientPublicKey, recipeVersion: '1' }),
  });
  const reqEnd = Date.now();

  if (!resp.ok) {
    throw new Error(`Upstream session handshake HTTP ${resp.status}`);
  }

  const cookies = extractResponseCookies(resp.headers);
  const json = await resp.json();
  const d = json && typeof json.data === 'object' && json.data ? json.data : json;
  if (!d || !d.sessionId || !d.serverPublicKey || !d.salt) {
    throw new Error('Upstream session handshake returned incomplete fields');
  }

  const serverPub = await crypto.subtle.importKey(
    'raw',
    base64UrlDecode(d.serverPublicKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPub },
    keyPair.privateKey,
    256
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveBits']);
  const info = textEncoder.encode(
    (typeof d.deriveInfo === 'string' && d.deriveInfo.trim()) || 'tabos-music-secure-v1'
  );
  const aesBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: base64UrlDecode(d.salt), info },
    hkdfKey,
    256
  );
  const decryptKey = await crypto.subtle.importKey('raw', aesBits, 'AES-GCM', false, ['decrypt']);
  const hmacRoot = await crypto.subtle.importKey(
    'raw',
    aesBits,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const proofBits = await crypto.subtle.sign(
    'HMAC',
    hmacRoot,
    textEncoder.encode('tabos/music/request-proof/v1')
  );
  const proofKey = await crypto.subtle.importKey(
    'raw',
    proofBits,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const serverTimeMs = typeof d.serverTimeMs === 'number' ? d.serverTimeMs : 0;
  const serverTimeOffsetMs = serverTimeMs > 0 ? serverTimeMs - (reqStart + reqEnd) / 2 : 0;
  const ttlSec = typeof d.ttlSeconds === 'number' && d.ttlSeconds > 60 ? d.ttlSeconds : 300;
  const expiresAt =
    typeof d.expiresAt === 'number' && d.expiresAt > 0
      ? d.expiresAt - serverTimeOffsetMs
      : Date.now() + ttlSec * 1000;

  return {
    origin: tabosOrigin,
    sessionId: String(d.sessionId),
    decryptKey,
    proofKey,
    requestProofVersion: typeof d.requestProofVersion === 'number' ? d.requestProofVersion : 0,
    serverTimeOffsetMs,
    expiresAt,
    cookies,
  };
}

async function ensureTabosSession(tabosOrigin, forceRefresh = false) {
  if (
    !forceRefresh &&
    tabosSessionCache &&
    tabosSessionCache.origin === tabosOrigin &&
    tabosSessionCache.expiresAt - Date.now() > TABOS_SESSION_TTL_BUFFER_MS
  ) {
    return tabosSessionCache;
  }
  if (!forceRefresh && tabosSessionPromise) {
    return tabosSessionPromise;
  }
  const pending = createTabosSession(tabosOrigin)
    .then((sess) => {
      tabosSessionCache = sess;
      return sess;
    })
    .finally(() => {
      if (tabosSessionPromise === pending) {
        tabosSessionPromise = null;
      }
    });
  tabosSessionPromise = pending;
  return pending;
}

async function tabosSecureGet(tabosOrigin, pathAndQuery) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const sess = await ensureTabosSession(tabosOrigin, attempt > 0);
    const headers = {
      'X-TabOS-Client': 'web',
      'X-TabOS-Music-Secure': '1',
      Accept: 'application/x-tabos-music-secure',
      'X-TabOS-Music-Session': sess.sessionId,
      Referer: `${tabosOrigin}/music/v/home`,
      'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36',
    };
    if (sess.cookies) {
      headers.Cookie = sess.cookies;
    }
    if (sess.requestProofVersion === 1) {
      const nonceBytes = new Uint8Array(18);
      crypto.getRandomValues(nonceBytes);
      const nonce = base64UrlEncode(nonceBytes);
      const ts = String(Math.floor((Date.now() + sess.serverTimeOffsetMs) / 1000));
      const emptyHashBuf = await crypto.subtle.digest('SHA-256', textEncoder.encode(''));
      const emptyHashHex = Array.from(new Uint8Array(emptyHashBuf), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('');
      const canonical = ['v1', sess.sessionId, ts, nonce, 'GET', pathAndQuery, emptyHashHex].join(
        '\n'
      );
      const sig = await crypto.subtle.sign('HMAC', sess.proofKey, textEncoder.encode(canonical));
      headers['X-TabOS-Music-Proof-Version'] = '1';
      headers['X-TabOS-Music-Timestamp'] = ts;
      headers['X-TabOS-Music-Nonce'] = nonce;
      headers['X-TabOS-Music-Proof'] = base64UrlEncode(sig);
    }

    const resp = await fetch(`${tabosOrigin}${pathAndQuery}`, {
      method: 'GET',
      headers,
    });

    if (resp.status === 401 && attempt === 0) {
      tabosSessionCache = null;
      continue;
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`TabOS upstream HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }

    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const encrypted =
      resp.headers.get('x-tabos-music-encrypted') === '1' ||
      ct.includes('application/x-tabos-music-secure');
    if (!encrypted) {
      return resp.json();
    }

    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.length <= 13 || buf[0] !== 1) {
      throw new Error('TabOS encrypted payload invalid');
    }
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: buf.subarray(1, 13) },
        sess.decryptKey,
        buf.subarray(13)
      )
    );
    return decodeMsgpack(plain);
  }
  throw new Error('TabOS session retry exhausted');
}

async function tabosMusicAdapter(request, env, origin) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders(origin) });
  }
  const tabosOrigin = (env.TABOS_UPSTREAM_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!tabosOrigin) {
    return new Response(
      JSON.stringify({ code: -1, message: 'Worker missing TABOS_UPSTREAM_ORIGIN secret' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response('Invalid JSON body', { status: 400, headers: corsHeaders(origin) });
  }

  const action = typeof body?.action === 'string' ? body.action.trim() : '';
  const source = typeof body?.source === 'string' ? body.source.trim().toLowerCase() : '';
  if (!TABOS_ALLOWED_SOURCES.has(source)) {
    return new Response(JSON.stringify({ code: -1, message: `Unsupported source: ${source}` }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
    });
  }

  try {
    let pathAndQuery = '';
    if (action === 'search') {
      const q = typeof body.keyword === 'string' ? body.keyword.trim() : '';
      if (!q) {
        return new Response(JSON.stringify({ code: 0, data: { list: [], total: 0 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
        });
      }
      const page = Math.max(1, Number.parseInt(String(body.page ?? 1), 10) || 1);
      const pageSize = Math.max(1, Math.min(50, Number.parseInt(String(body.pageSize ?? 20), 10) || 20));
      const qs = new URLSearchParams({
        q,
        source,
        page: String(page),
        page_size: String(pageSize),
      });
      pathAndQuery = `/api/music/search/songs?${qs.toString()}`;
    } else if (action === 'url') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) {
        return new Response(JSON.stringify({ code: -1, message: 'Missing track id' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
        });
      }
      const qs = new URLSearchParams({
        name: typeof body.name === 'string' ? body.name : '',
        artist: typeof body.artist === 'string' ? body.artist : '',
        duration_ms: String(Math.max(0, Number(body.durationMs) || 0)),
        quality: typeof body.quality === 'string' && body.quality ? body.quality : '320kmp3',
      });
      pathAndQuery = `/api/music/songs/url/${encodeURIComponent(source)}/${encodeURIComponent(id)}?${qs.toString()}`;
    } else if (action === 'lyric') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) {
        return new Response(JSON.stringify({ code: -1, message: 'Missing track id' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
        });
      }
      const qs = new URLSearchParams({
        id,
        source,
        name: typeof body.name === 'string' ? body.name : '',
        artist: typeof body.artist === 'string' ? body.artist : '',
        duration_ms: String(Math.max(0, Number(body.durationMs) || 0)),
        need_word: 'true',
        t: String(Date.now()),
      });
      pathAndQuery = `/api/music/lyrics/discover?${qs.toString()}`;
    } else {
      return new Response(JSON.stringify({ code: -1, message: `Unsupported action: ${action}` }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
      });
    }

    const decoded = await tabosSecureGet(tabosOrigin, pathAndQuery);
    return new Response(JSON.stringify(decoded), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...corsHeaders(origin),
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        code: -1,
        message: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...corsHeaders(origin),
        },
      }
    );
  }
}

// Registry for future independent music source adapters (e.g. '/adapter/qq', '/adapter/kugou').
const ADAPTERS = {
  '/rpc': defaultGatewayAdapter,
  '/bridge-config': bridgeConfigAdapter,
  '/adapter/tabos': tabosMusicAdapter,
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
