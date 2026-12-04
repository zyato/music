import { writeFlacTags } from './flac';
import { writeMp3Tags } from './id3v2';
import { writeMp4Tags } from './mp4';
import { type AudioExt, type AudioTagData } from './types';

export interface TagWriteResult {
  bytes: Uint8Array;
  tagged: boolean;
  formatLabel: string;
  warning?: string;
}

export function embedAudioTags(
  audioBytes: Uint8Array,
  ext: AudioExt,
  data: AudioTagData
): TagWriteResult {
  try {
    if (ext === '.mp3') {
      return {
        bytes: writeMp3Tags(audioBytes, data),
        tagged: true,
        formatLabel: 'MP3 (ID3v2.3)',
      };
    }
    if (ext === '.flac') {
      return {
        bytes: writeFlacTags(audioBytes, data),
        tagged: true,
        formatLabel: 'FLAC (Vorbis Comment + Picture)',
      };
    }
    if (ext === '.m4a') {
      return {
        bytes: writeMp4Tags(audioBytes, data),
        tagged: true,
        formatLabel: 'M4A (MP4 iTunes ilst)',
      };
    }
    return {
      bytes: audioBytes,
      tagged: false,
      formatLabel: ext.toUpperCase(),
      warning: `格式 ${ext} 暂不支持写入标签，已保存原始音频`,
    };
  } catch (err) {
    return {
      bytes: audioBytes,
      tagged: false,
      formatLabel: ext.toUpperCase(),
      warning: `写入标签失败（已保存原始音频）: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export * from './types';
export { buildId3v23Tag, detectExistingId3v2Size, writeMp3Tags } from './id3v2';
export { buildFlacPictureBlock, buildVorbisCommentBlock, writeFlacTags } from './flac';
export { writeMp4Tags } from './mp4';
