import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ALLOWED_PROXY_HOSTS = new Set([
  'hk.zpod.net',
  'vip.zpod.net',
  '8.140.48.234',
  'music.163.com',
  'kuwo.cn',
  'm.kuwo.cn',
]);

/**
 * Local dev-only CORS relay middleware so `npm run dev` works against upstream
 * API gateways without deploying an external worker first.
 * Not bundled into static dist/ output.
 */
function devProxyPlugin(): Plugin {
  return {
    name: 'dev-cors-proxy',
    configureServer(server) {
      server.middlewares.use('/__api_proxy__', async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://localhost');
          const target = reqUrl.searchParams.get('url');
          if (!target) {
            res.statusCode = 400;
            res.end('Missing url query parameter');
            return;
          }
          const parsedTarget = new URL(target);
          if (
            (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') ||
            !ALLOWED_PROXY_HOSTS.has(parsedTarget.hostname)
          ) {
            res.statusCode = 403;
            res.end(`Host not allowed: ${parsedTarget.hostname}`);
            return;
          }

          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const bodyBuffer = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

          const headers: Record<string, string> = {
            Accept: (req.headers.accept as string) || 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36',
          };
          if (req.headers['content-type']) {
            headers['Content-Type'] = req.headers['content-type'] as string;
          }
          if (parsedTarget.hostname.endsWith('kuwo.cn')) {
            headers['Referer'] = `${parsedTarget.origin}/`;
          }

          const upstream = await fetch(parsedTarget.toString(), {
            method: req.method || 'GET',
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : bodyBuffer,
          });

          res.statusCode = upstream.status;
          const ct = upstream.headers.get('content-type');
          if (ct) {
            res.setHeader('Content-Type', ct);
          }
          res.setHeader('Access-Control-Allow-Origin', '*');
          const arr = Buffer.from(await upstream.arrayBuffer());
          res.end(arr);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(`Proxy error: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    },
  };
}

export default defineConfig({
  // Relative base ensures GitHub Pages works on both root (user.github.io) and subpath (user.github.io/repo/).
  base: './',
  plugins: [react(), tailwindcss(), devProxyPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
