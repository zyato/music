/**
 * Zero-cost Cloudflare Worker CORS relay for Music (GitHub Pages).
 *
 * Security controls:
 * 1. Strict `Origin` allowlist via `env.ALLOWED_ORIGINS` (comma-separated, e.g.
 *    "https://your-org.github.io,https://music.yourdomain.com"). Requests without a matching
 *    Origin are rejected with HTTP 403 (never falls back to wildcard `*`).
 * 2. Strict upstream host allowlist (`ALLOWED_HOSTS`) so this Worker can never be abused
 *    as an open proxy.
 * 3. Audio streams (player.zpod.net) and album covers already return `Access-Control-Allow-Origin: *`
 *    and are fetched directly by the browser without touching this Worker.
 */

const ALLOWED_HOSTS = new Set([
  'hk.zpod.net',
  'vip.zpod.net',
  '8.140.48.234',
  'music.163.com',
  'kuwo.cn',
  'm.kuwo.cn',
]);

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

export default {
  async fetch(request, env) {
    const allowedOrigins = parseAllowedOrigins(env);
    if (allowedOrigins.size === 0) {
      return new Response(
        'Server misconfigured: set ALLOWED_ORIGINS in Cloudflare Worker Variables (e.g. https://your-site.github.io)',
        { status: 500 }
      );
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
    const targetParam = reqUrl.searchParams.get('url');
    if (!targetParam) {
      return new Response(
        JSON.stringify({ ok: true, service: 'music-cors-proxy', usage: '?url=<encoded_target_url>' }),
        { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } }
      );
    }

    let targetUrl;
    try {
      targetUrl = new URL(targetParam);
    } catch {
      return new Response('Invalid target URL', { status: 400, headers: corsHeaders(origin) });
    }

    if (
      (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') ||
      !ALLOWED_HOSTS.has(targetUrl.hostname)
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
    const ct = request.headers.get('Content-Type');
    if (ct) forwardHeaders.set('Content-Type', ct);

    if (targetUrl.hostname.endsWith('kuwo.cn')) {
      forwardHeaders.set('Referer', `${targetUrl.origin}/`);
    }

    const upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer(),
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
