import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Reads `.env.local` without letting dotenv strip inline `#` characters inside unquoted secret keys.
 */
function readRawEnvLocal(cwd: string): Record<string, string> {
  const out: Record<string, string> = {};
  const filePath = path.join(cwd, '.env.local');
  if (!fs.existsSync(filePath)) return out;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

/**
 * Local dev-only middleware that delegates `/__api_proxy__/*` directly to `workers/cors-proxy.js`
 * using env vars from `.env.local` (gitignored via `*.local`), so local dev exercises the exact
 * same /rpc adapter logic as production Cloudflare Workers without storing upstream hosts in git.
 */
function devGatewayPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'dev-music-gateway',
    configureServer(server) {
      server.middlewares.use('/__api_proxy__', async (req, res) => {
        try {
          const workerMod = (await import('./workers/cors-proxy.js')) as {
            default: { fetch: (r: Request, e: Record<string, string>) => Promise<Response> };
          };

          const host = req.headers.host || 'localhost:5173';
          const reqPath = req.url || '/';
          const syntheticUrl = `http://${host}${reqPath}`;
          const origin = (req.headers.origin as string) || `http://${host}`;

          const chunks: Buffer[] = [];
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
          }

          const headers = new Headers();
          headers.set('Origin', origin);
          for (const key of ['accept', 'content-type', 'authorization', 'x-admin-token']) {
            const val = req.headers[key];
            if (typeof val === 'string') headers.set(key, val);
          }

          const webReq = new Request(syntheticUrl, {
            method: req.method || 'GET',
            headers,
            body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
          });

          const workerEnv: Record<string, string> = {
            ALLOWED_ORIGINS: origin,
            UPSTREAM_GATEWAY: env.UPSTREAM_GATEWAY || '',
            UPSTREAM_SIGN_KEY: env.UPSTREAM_SIGN_KEY || '',
            UPSTREAM_XOR_KEY: env.UPSTREAM_XOR_KEY || '',
            UPSTREAM_VERSION: env.UPSTREAM_VERSION || '4.0.2',
            BRIDGE_UPSTREAM_ORIGIN: env.BRIDGE_UPSTREAM_ORIGIN || '',
            BRIDGE_API_ORIGIN: env.BRIDGE_API_ORIGIN || '',
            BRIDGE_CN_ORIGIN: env.BRIDGE_CN_ORIGIN || '',
            BRIDGE_UPSTREAM_VERSION: env.BRIDGE_UPSTREAM_VERSION || '',
            TABOS_UPSTREAM_ORIGIN: env.TABOS_UPSTREAM_ORIGIN || '',
            STATS_ADMIN_TOKEN: env.STATS_ADMIN_TOKEN || '',
          };

          const workerResp = await workerMod.default.fetch(webReq, workerEnv);
          const bodyBuf = Buffer.from(await workerResp.arrayBuffer());

          res.statusCode = workerResp.status;
          workerResp.headers.forEach((v, k) => {
            if (k.toLowerCase() !== 'content-length') {
              res.setHeader(k, v);
            }
          });
          res.setHeader('Content-Length', String(bodyBuf.length));
          res.end(bodyBuf);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(`Dev gateway error: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const cwd = process.cwd();
  const env = { ...loadEnv(mode, cwd, ''), ...readRawEnvLocal(cwd) };
  return {
    base: './',
    plugins: [react(), tailwindcss(), devGatewayPlugin(env)],
    build: {
      outDir: 'dist',
      sourcemap: false,
    },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
    },
  };
});
