export interface AudioTagData {
  title: string;
  artist: string;
  album: string;
  date: string;
  lyricist: string;
  composer: string;
  lyrics: string;
  coverData?: Uint8Array;
  coverMime?: string;
}

export type AudioExt = '.mp3' | '.flac' | '.m4a' | '.aac' | '.ogg' | '.opus' | '.wav' | '.webm' | '.audio';

const ALLOWED_EXTS = new Set<AudioExt>([
  '.aac',
  '.flac',
  '.m4a',
  '.mp3',
  '.ogg',
  '.opus',
  '.wav',
  '.webm',
]);

const MIME_TO_EXT: Record<string, AudioExt> = {
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.webm',
};

export function detectImageMime(data: Uint8Array): string {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  ) {
    return 'image/webp';
  }
  return 'image/jpeg';
}

export function detectAudioExtFromBytes(data: Uint8Array): AudioExt | null {
  if (data.length >= 4) {
    // FLAC: "fLaC"
    if (data[0] === 0x66 && data[1] === 0x4c && data[2] === 0x61 && data[3] === 0x43) {
      return '.flac';
    }
    // MP3 with ID3v2 header: "ID3"
    if (data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
      return '.mp3';
    }
    // Ogg: "OggS"
    if (data[0] === 0x4f && data[1] === 0x67 && data[2] === 0x67 && data[3] === 0x53) {
      return '.ogg';
    }
    // WAV: "RIFF....WAVE"
    if (
      data.length >= 12 &&
      data[0] === 0x52 &&
      data[1] === 0x49 &&
      data[2] === 0x46 &&
      data[3] === 0x46 &&
      data[8] === 0x57 &&
      data[9] === 0x41 &&
      data[10] === 0x56 &&
      data[11] === 0x45
    ) {
      return '.wav';
    }
  }
  // ISO BMFF / MP4 / M4A: "ftyp" at offset 4
  if (
    data.length >= 8 &&
    data[4] === 0x66 &&
    data[5] === 0x74 &&
    data[6] === 0x79 &&
    data[7] === 0x70
  ) {
    return '.m4a';
  }
  // Raw MP3 frame sync (11 bits set: 0xFF 0xE0)
  if (data.length >= 2 && data[0] === 0xff && (data[1] & 0xe0) === 0xe0) {
    return '.mp3';
  }
  return null;
}

export function detectAudioExt(
  rawUrl: string,
  contentType = '',
  bytes?: Uint8Array
): AudioExt {
  if (bytes && bytes.length > 0) {
    const byMagic = detectAudioExtFromBytes(bytes);
    if (byMagic) return byMagic;
  }

  try {
    const u = new URL(rawUrl);
    const dot = u.pathname.lastIndexOf('.');
    if (dot >= 0) {
      const ext = u.pathname.slice(dot).toLowerCase() as AudioExt;
      if (ALLOWED_EXTS.has(ext)) return ext;
    }
    const token = u.searchParams.get('token') || '';
    const tokenDot = token.lastIndexOf('.');
    if (tokenDot >= 0) {
      const ext = token.slice(tokenDot).toLowerCase() as AudioExt;
      if (ALLOWED_EXTS.has(ext)) return ext;
    }
  } catch {
    // Ignore malformed URL
  }

  if (contentType) {
    const mediaType = contentType.split(';')[0].trim().toLowerCase();
    if (MIME_TO_EXT[mediaType]) {
      return MIME_TO_EXT[mediaType];
    }
  }

  return '.audio';
}

export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
