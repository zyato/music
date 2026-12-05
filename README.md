# Music

**无服务器静态音乐播放器**（Vite + React 19 + TypeScript + Tailwind CSS v4），面向 GitHub Pages 静态托管与 Cloudflare Worker 边缘网关。

## 核心能力

- **三种搜索模式**：歌曲多源并发搜索、歌手搜索与作品展开、共享歌单搜索与曲目自动补全。
- **沉浸播放与滚动歌词**：移动端与桌面端自适应布局、旋转黑胶封套、同步滚动歌词（支持逐字/逐行流光推进）、点击歌词跳转、一键切换「动效 / 轻量流畅」模式。
- **浏览器端音频下载与标签写入**：纯 TypeScript 二进制写标签引擎，支持 MP3（ID3v2.3）、FLAC（Vorbis Comment + Picture）与 M4A（MP4 `ilst` + `stco`/`co64` 偏移修正），自动嵌入标题、艺术家、专辑、日期、作词、作曲、歌词与封面。
- **轻量边缘网关（方案 A）**：上游网关地址与协议密钥全部存放于 Cloudflare Worker Secrets，公开仓库与前端构建产物零上游信息；音频播放与下载由各用户浏览器直连，独立计算用户 IP 且不消耗 Worker 流量；Worker 内置 `ADAPTERS` 路由注册表，便于后续扩展独立新音源。

## 本地开发

1. 在项目根目录新建 `.env.local`（已被 `.gitignore` 忽略，不会进入 Git）：
   ```env
   UPSTREAM_GATEWAY=<上游 RPC 地址>
   UPSTREAM_SIGN_KEY=<上游签名密钥>
   UPSTREAM_XOR_KEY=<上游异或密钥>
   ```
2. 启动开发服务或构建：
   ```bash
   npm install
   npm test        # 运行单元测试
   npm run dev     # 本地开发（内置 /__api_proxy__ 复用 Worker 逻辑）
   npm run build   # 生成纯静态 dist/ 目录
   ```

## Cloudflare Worker 配置

在 Cloudflare 后台进入 `music-cors-proxy` → **Settings → Variables and Secrets** 配置：
- `ALLOWED_ORIGINS`（Text）：前端访问域名（如 `https://music.yato.top`）
- `UPSTREAM_GATEWAY`（Secret）：上游 RPC 完整 URL
- `UPSTREAM_SIGN_KEY`（Secret）：上游签名密钥
- `UPSTREAM_XOR_KEY`（Secret）：上游异或密钥

随后部署新版 Worker（保留后台变量）：
```bash
cd workers
npx wrangler deploy --keep-vars
```
