import type { AppConfig, DownloadProgress, QualityLevel, Song } from '../types/music';
import {
  concatUint8Arrays,
  detectAudioExt,
  detectImageMime,
  embedAudioTags,
} from '../tagger';
import { bridgeFetchBytes, getBridgeStatus } from './bridgeClient';
import { saveDownloadedFile, triggerBrowserDownload } from './downloadDir';
import { enrichSong } from './enrich';
import { isExtProvider } from './extBridgeSource';
import { classifyLyricsType, extractCreditsFromLyrics, fetchLyrics } from './lyrics';
import { upgradeToHttps } from './transport';
import { getPlayUrl, songIdentityKey } from './musicClient';

const MAX_COVER_BYTES = 5 * 1024 * 1024;

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return !cleaned || cleaned === '.' ? 'untitled' : cleaned;
}

export async function downloadCoverBytes(
  coverUrl: string,
  signal?: AbortSignal
): Promise<{ data: Uint8Array; mime: string } | null> {
  const safeUrl = upgradeToHttps(coverUrl);
  if (!safeUrl) return null;
  try {
    const resp = await fetch(safeUrl, { signal });
    if (resp.ok) {
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.length > 0 && buf.length <= MAX_COVER_BYTES) {
        return { data: buf, mime: detectImageMime(buf) };
      }
    }
  } catch {
    // Fallback to bridge below if available
  }

  if (getBridgeStatus().connected) {
    try {
      const { bytes } = await bridgeFetchBytes(safeUrl, { signal, timeoutMs: 15000 });
      if (bytes.length > 0 && bytes.length <= MAX_COVER_BYTES) {
        return { data: bytes, mime: detectImageMime(bytes) };
      }
    } catch {
      // Ignore cover fetch failure
    }
  }
  return null;
}

export function downloadLyricsLrc(
  song: Song,
  lyricsText: string,
  saveMode?: AppConfig['downloadSaveMode']
): void {
  const content = (lyricsText || song.lyrics || '').trim();
  if (!content) return;
  const bytes = new TextEncoder().encode(content);
  const base = sanitizeFilename(song.artist ? `${song.artist} - ${song.name}` : song.name);
  void saveDownloadedFile(saveMode, bytes, `${base}.lrc`, 'text/plain; charset=utf-8', {
    fromUserGesture: true,
  }).then((res) => {
    if (res.status === 'awaiting_save') {
      triggerBrowserDownload(bytes, `${base}.lrc`, 'text/plain; charset=utf-8');
    }
  });
}

export async function downloadSongWithTags(
  cfg: AppConfig,
  rawSong: Song,
  quality: QualityLevel,
  onProgress: (progress: DownloadProgress) => void,
  signal?: AbortSignal
): Promise<{ song: Song; filename: string; tagSummary: string }> {
  const songKey = songIdentityKey(rawSong);
  const emit = (patch: Partial<DownloadProgress>) =>
    onProgress({
      songKey,
      songName: rawSong.name || rawSong.id,
      artist: rawSong.artist || '未知歌手',
      stage: 'metadata',
      loaded: 0,
      total: 0,
      percent: 0,
      ...patch,
    });

  try {
    // 1. Enrich metadata & lyrics in parallel
    emit({ stage: 'metadata', percent: 5 });
    const enriched = rawSong.enriched ? { ...rawSong } : await enrichSong(cfg, rawSong, signal);
    let lyrics = enriched.lyrics;
    if (!lyrics) {
      lyrics = await fetchLyrics(cfg, enriched, signal).catch(() => '');
    }
    if (lyrics) {
      enriched.lyrics = lyrics;
      const credits = extractCreditsFromLyrics(lyrics);
      if (!enriched.lyricist && credits.lyricist) enriched.lyricist = credits.lyricist;
      if (!enriched.composer && credits.composer) enriched.composer = credits.composer;
    }

    // 2. Resolve PlayUrl + download album cover in parallel
    emit({
      stage: 'url',
      songName: enriched.name || rawSong.name,
      artist: enriched.artist || rawSong.artist,
      percent: 12,
    });
    const [playRes, coverRes] = await Promise.all([
      getPlayUrl(cfg, enriched, quality, signal),
      enriched.cover ? downloadCoverBytes(enriched.cover, signal) : Promise.resolve(null),
    ]);

    // 3. Stream audio directly from the audio CDN (each user uses their own IP)
    emit({
      stage: 'downloading',
      songName: enriched.name || rawSong.name,
      artist: enriched.artist || rawSong.artist,
      total: playRes.fileSize || 0,
      percent: 15,
    });

    let contentType = '';
    let total = playRes.fileSize || 0;
    let audioBytes: Uint8Array;

    const fetchViaBridge = async () => {
      emit({
        stage: 'downloading',
        songName: enriched.name || rawSong.name,
        artist: enriched.artist || rawSong.artist,
        loaded: 0,
        total,
        percent: 45,
      });
      const res = await bridgeFetchBytes(playRes.url, { signal, timeoutMs: 60000 });
      contentType = res.contentType;
      total = res.bytes.length || total;
      return res.bytes;
    };

    const preferBridge = isExtProvider(enriched.source) && getBridgeStatus().connected;
    if (preferBridge) {
      audioBytes = await fetchViaBridge();
    } else {
      try {
        const audioResp = await fetch(playRes.url, { signal });
        if (!audioResp.ok) {
          throw new Error(`音频流下载失败: HTTP ${audioResp.status}`);
        }
        contentType = audioResp.headers.get('content-type') || '';
        const headerLen = Number.parseInt(audioResp.headers.get('content-length') || '0', 10);
        total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : playRes.fileSize || 0;

        if (audioResp.body && typeof audioResp.body.getReader === 'function') {
          const reader = audioResp.body.getReader();
          const chunks: Uint8Array[] = [];
          let loaded = 0;
          let lastEmit = 0;

          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              loaded += value.length;
              const now = Date.now();
              if (now - lastEmit >= 120) {
                const pct = total > 0 ? Math.min(94, Math.round(15 + (loaded / total) * 79)) : 50;
                emit({
                  stage: 'downloading',
                  songName: enriched.name || rawSong.name,
                  artist: enriched.artist || rawSong.artist,
                  loaded,
                  total,
                  percent: pct,
                });
                lastEmit = now;
              }
            }
          }
          audioBytes = concatUint8Arrays(chunks);
        } else {
          audioBytes = new Uint8Array(await audioResp.arrayBuffer());
        }
      } catch (directErr) {
        if (directErr instanceof DOMException && directErr.name === 'AbortError') {
          throw directErr;
        }
        if (getBridgeStatus().connected) {
          audioBytes = await fetchViaBridge();
        } else {
          throw directErr;
        }
      }
    }

    if (audioBytes.length === 0) {
      throw new Error('下载到的音频数据为空');
    }

    if (signal?.aborted) {
      throw new DOMException('已取消下载', 'AbortError');
    }

    // 4. Detect real format from magic bytes & embed metadata tags
    emit({
      stage: 'tagging',
      songName: enriched.name || rawSong.name,
      artist: enriched.artist || rawSong.artist,
      loaded: audioBytes.length,
      total: total || audioBytes.length,
      percent: 96,
    });

    const ext = detectAudioExt(playRes.url, contentType, audioBytes);
    const tagRes = embedAudioTags(audioBytes, ext, {
      title: enriched.name,
      artist: enriched.artist,
      album: enriched.album,
      date: enriched.date,
      lyricist: enriched.lyricist,
      composer: enriched.composer,
      lyrics: enriched.lyrics,
      coverData: coverRes?.data,
      coverMime: coverRes?.mime,
    });

    if (signal?.aborted) {
      throw new DOMException('已取消下载', 'AbortError');
    }

    const baseName = sanitizeFilename(
      enriched.artist ? `${enriched.artist} - ${enriched.name}` : enriched.name || enriched.id
    );
    const filename = `${baseName}${ext === '.audio' ? '.mp3' : ext}`;
    const mimeOut =
      ext === '.flac' ? 'audio/flac' : ext === '.m4a' ? 'audio/mp4' : 'audio/mpeg';

    const saveOutcome = await saveDownloadedFile(
      cfg.downloadSaveMode,
      tagRes.bytes,
      filename,
      mimeOut,
      { fromUserGesture: false }
    );

    const hasCover = Boolean(coverRes);
    const hasLyrics = classifyLyricsType(enriched.lyrics) !== '无歌词';
    const extras = [hasCover ? '已附封面' : '', hasLyrics ? '已附歌词' : '']
      .filter(Boolean)
      .join(' · ');

    if (saveOutcome.status === 'awaiting_save') {
      const promptSummary =
        saveOutcome.reason === 'permission'
          ? `已就绪，点击授权并保存到「${saveOutcome.dirName || '已选目录'}」`
          : '已就绪，点击调起文件管理器选择保存目录';
      emit({
        stage: 'awaiting_save',
        songName: enriched.name || rawSong.name,
        artist: enriched.artist || rawSong.artist,
        loaded: tagRes.bytes.length,
        total: tagRes.bytes.length,
        percent: 100,
        filename,
        tagSummary: promptSummary,
        pendingSave: {
          bytes: tagRes.bytes,
          filename,
          mimeType: mimeOut,
          reason: saveOutcome.reason,
          dirName: saveOutcome.dirName,
        },
      });
      return { song: enriched, filename, tagSummary: promptSummary };
    }

    const baseSummary =
      saveOutcome.status === 'cancelled'
        ? '已取消保存'
        : tagRes.tagged
        ? `已保存至${saveOutcome.locationLabel}${extras ? ` (${extras})` : ''}`
        : tagRes.warning || `已保存至${saveOutcome.locationLabel}`;

    emit({
      stage: 'done',
      songName: enriched.name || rawSong.name,
      artist: enriched.artist || rawSong.artist,
      loaded: tagRes.bytes.length,
      total: tagRes.bytes.length,
      percent: 100,
      filename,
      tagSummary: baseSummary,
    });

    return { song: enriched, filename, tagSummary: baseSummary };
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    emit({
      stage: 'error',
      error: msg,
    });
    throw err;
  }
}
