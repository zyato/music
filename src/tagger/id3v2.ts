/**
 * Pure TypeScript MP3 ID3v2.3 binary tag writer.
 * Supports TIT2, TPE1, TALB, TDRC, TYER, TDAT, TEXT (lyricist), TCOM (composer),
 * USLT (UTF-16LE lyrics, lang=zho), and APIC (Front Cover 0x03).
 */
import { type AudioTagData, concatUint8Arrays, detectImageMime } from './types';

const asciiEncoder = new TextEncoder();

export function detectExistingId3v2Size(bytes: Uint8Array): number {
  if (bytes.length < 10) return 0;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0; // "ID3"
  const size =
    ((bytes[6] & 0x7f) << 21) |
    ((bytes[7] & 0x7f) << 14) |
    ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);
  let total = 10 + size;
  if ((bytes[5] & 0x10) !== 0) {
    total += 10; // Footer present
  }
  return total <= bytes.length ? total : 0;
}

export function encodeUtf16LeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

export function encodeSynchsafe32(n: number): Uint8Array {
  if (n < 0 || n > 0x0fffffff) {
    throw new Error(`ID3v2 tag size out of range: ${n}`);
  }
  return new Uint8Array([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

function buildFrame(frameId: string, payload: Uint8Array): Uint8Array {
  if (frameId.length !== 4) {
    throw new Error(`Invalid ID3 frame id: ${frameId}`);
  }
  const out = new Uint8Array(10 + payload.length);
  out.set(asciiEncoder.encode(frameId), 0);
  const view = new DataView(out.buffer);
  view.setUint32(4, payload.length, false); // ID3v2.3 frame size is big-endian uint32
  out[8] = 0;
  out[9] = 0;
  out.set(payload, 10);
  return out;
}

function encodeUtf16TextPayload(value: string): Uint8Array {
  const utf16 = encodeUtf16LeWithBom(value);
  const out = new Uint8Array(1 + utf16.length);
  out[0] = 0x01; // UTF-16 with BOM
  out.set(utf16, 1);
  return out;
}

function encodeUsltPayload(lyrics: string): Uint8Array {
  const header = new Uint8Array([
    0x01, // UTF-16 with BOM
    0x7a, 0x68, 0x6f, // "zho"
    0xff, 0xfe, // Empty description BOM
    0x00, 0x00, // Empty description null terminator
  ]);
  return concatUint8Arrays([header, encodeUtf16LeWithBom(lyrics)]);
}

function encodeApicPayload(mimeType: string, imageData: Uint8Array): Uint8Array {
  const mimeBytes = asciiEncoder.encode(mimeType);
  const header = new Uint8Array(1 + mimeBytes.length + 3);
  header[0] = 0x00; // ISO-8859-1
  header.set(mimeBytes, 1);
  header[1 + mimeBytes.length] = 0x00; // MIME terminator
  header[2 + mimeBytes.length] = 0x03; // Front Cover
  header[3 + mimeBytes.length] = 0x00; // Empty description terminator
  return concatUint8Arrays([header, imageData]);
}

export function buildId3v23Tag(data: AudioTagData): Uint8Array {
  const frames: Uint8Array[] = [];
  const pushText = (frameId: string, value: string) => {
    const trimmed = (value || '').trim();
    if (!trimmed) return;
    frames.push(buildFrame(frameId, encodeUtf16TextPayload(trimmed)));
  };

  pushText('TIT2', data.title);
  pushText('TPE1', data.artist);
  pushText('TALB', data.album);

  const date = (data.date || '').trim();
  if (date) {
    pushText('TDRC', date);
    if (date.length >= 4) {
      pushText('TYER', date.slice(0, 4));
    }
    if (date.length >= 10 && date[4] === '-' && date[7] === '-') {
      pushText('TDAT', date.slice(8, 10) + date.slice(5, 7)); // DDMM
    }
  }

  pushText('TEXT', data.lyricist);
  pushText('TCOM', data.composer);

  if (data.lyrics && data.lyrics.trim()) {
    frames.push(buildFrame('USLT', encodeUsltPayload(data.lyrics.trim())));
  }

  if (data.coverData && data.coverData.length > 0) {
    const mime = data.coverMime || detectImageMime(data.coverData);
    frames.push(buildFrame('APIC', encodeApicPayload(mime, data.coverData)));
  }

  const body = concatUint8Arrays(frames);
  const header = new Uint8Array(10);
  header[0] = 0x49; // 'I'
  header[1] = 0x44; // 'D'
  header[2] = 0x33; // '3'
  header[3] = 3; // ID3v2.3
  header[4] = 0;
  header[5] = 0;
  header.set(encodeSynchsafe32(body.length), 6);

  return concatUint8Arrays([header, body]);
}

export function writeMp3Tags(mp3Bytes: Uint8Array, data: AudioTagData): Uint8Array {
  const skip = detectExistingId3v2Size(mp3Bytes);
  const audioFrames = mp3Bytes.subarray(skip);
  const tag = buildId3v23Tag(data);
  return concatUint8Arrays([tag, audioFrames]);
}
