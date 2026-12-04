# Music

**无服务器静态音乐播放器**（Vite + React 19 + TypeScript + Tailwind CSS v4），面向 GitHub Pages (`*.github.io`) 静态托管。

## 核心能力

- **三种搜索模式**：
  - **歌曲搜索**：并发检索 `kuwo` / `netease` / `es` / `sou`，结果去重并标注音源与 `HQ`/`SQ` 标识，支持分页加载。
  - **歌手搜索**：并发检索 `kuwo` / `netease` 歌手，点击歌手卡片进入作品页（`GetArtistSongs`）并支持分页。
  - **歌单搜索**：检索共享歌单（`GetCollectionShareList`），点击歌单自动解析 `GetCollectionDetailListById` 并并发调用 `GetSong` 补全曲目元信息。
- **在线播放与滚动歌词**：
  - 完整播放队列（持久化于 `localStorage`）、顺序/列表循环/单曲循环/随机播放、音质切换（`128K` / `320K` / `FLAC`）、键盘快捷键（`Space` 播放暂停、`←`/`→` 快进快退 5 秒）及系统 `MediaSession` 媒体键集成。
  - 全屏播放页展示高清专辑封面、动态毛玻璃背景、专辑/发行日期/作词/作曲元信息、**同步滚动歌词**（支持网易云 YRC 转换的 Enhanced LRC **逐字高亮**，点击任意歌词行跳转播放）以及单独导出 `.lrc`。
- **浏览器端流式下载 + 二进制标签写入**：
  - 音频直链（`player.zpod.net`）与专辑封面均由浏览器直连下载，不经过任何业务后端。
  - 纯 TypeScript 二进制写标签引擎，下载完成前在内存自动写入标题、艺术家、专辑、发行日期、作词、作曲、歌词与专辑封面：
    - **MP3**：ID3v2.3（`TIT2` / `TPE1` / `TALB` / `TDRC` / `TYER` / `TDAT` / `TEXT` / `TCOM` / `USLT` / `APIC`）
    - **FLAC**：Vorbis Comment + `METADATA_BLOCK_PICTURE`
    - **M4A / MP4**：iTunes `moov/udta/meta/ilst` + 自动修正 `stco`/`co64` 偏移

## 本地开发与验证

```bash
npm install
npm test        # 运行协议、歌词解析与 MP3/FLAC/M4A 写标签单元测试
npm run dev     # 启动本地开发服务（内置 /__api_proxy__ 开发代理，开箱即用）
npm run build   # 生成纯静态 dist/ 目录
```

## GitHub Pages 无服务器部署

1. 将本目录推送到你的 GitHub 仓库（如 `<username>/music`）。
2. 在仓库 `Settings -> Pages -> Source` 选择 **GitHub Actions**。
3. 推送到 `main` 分支后，内置工作流 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 会自动执行测试、构建并发布到 `github.io`。

### 关于 GitHub Pages 的浏览器 CORS 说明

经线上实测：

| 域名 / 接口 | 实测 `Access-Control-Allow-Origin` | 静态站访问方式 |
| --- | --- | --- |
| `player.zpod.net`（音频直链） | `*` | 浏览器**直接播放与下载**，不经代理 |
| `img2.kuwo.cn` / `p*.music.126.net`（封面） | `*` | 浏览器**直接加载与嵌入标签** |
| `m.kuwo.cn`（酷我元信息与 H5 歌词） | `*` | 浏览器**直连** |
| `hk.zpod.net/appRequest`、`music.163.com/api/*` | 无（缺失） | 需通过免费 Cloudflare Worker 转发少量 JSON |

项目已在 [`workers/cors-proxy.js`](workers/cors-proxy.js) 内置 0 成本 Cloudflare Worker 模板（仅允许白名单 API 域名，绝不转发音频流量）：

```bash
cd workers
npx wrangler login
npx wrangler deploy
```

部署拿到 `https://music-cors-proxy.<你的子域>.workers.dev` 后，打开你的 `github.io` 页面：
- 点击右上角「网络设置」→ 选择 **Cloudflare Worker 代理** → 粘贴 Worker 地址并测试连通性；
- 或直接通过 URL 参数访问：`https://<user>.github.io/music/?proxy=https://music-cors-proxy.<你的子域>.workers.dev`（会自动记住到 `localStorage`）。
