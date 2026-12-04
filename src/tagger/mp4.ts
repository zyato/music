/**
 * Pure TypeScript MP4/M4A iTunes metadata (moov/udta/meta/ilst) writer with proper
 * stco / co64 chunk offset adjustment when `moov` precedes `mdat`.
 * Ensures M4A streams also receive full embedded tags & cover art.
 */
import { type AudioTagData, concatUint8Arrays, detectImageMime } from './types';

const utf8Encoder = new TextEncoder();

interface Mp4Box {
  type: string;
  start: number;
  end: number;
  headerSize: number;
}

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
}

function encodeFourCC(code: string): Uint8Array {
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    out[i] = code.charCodeAt(i) & 0xff;
  }
  return out;
}

function parseBoxes(bytes: Uint8Array, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = start;

  while (pos + 8 <= end) {
    const size32 = view.getUint32(pos, false);
    const type = readFourCC(bytes, pos + 4);
    let headerSize = 8;
    let boxSize = size32;

    if (size32 === 1) {
      if (pos + 16 > end) break;
      const hi = view.getUint32(pos + 8, false);
      const lo = view.getUint32(pos + 12, false);
      boxSize = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = end - pos;
    }

    if (boxSize < headerSize || pos + boxSize > end) {
      break;
    }
    boxes.push({ type, start: pos, end: pos + boxSize, headerSize });
    pos += boxSize;
  }
  return boxes;
}

function makeBox(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const body = concatUint8Arrays(payloads);
  const total = 8 + body.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total, false);
  out.set(encodeFourCC(type), 4);
  out.set(body, 8);
  return out;
}

function makeDataAtom(typeIndicator: number, value: Uint8Array): Uint8Array {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  view.setUint32(0, typeIndicator, false); // version(0) + 3-byte type indicator
  view.setUint32(4, 0, false); // locale = 0
  return makeBox('data', header, value);
}

function makeTextIlstAtom(fourcc: string, text: string): Uint8Array {
  return makeBox(fourcc, makeDataAtom(1, utf8Encoder.encode(text))); // type 1 = UTF-8
}

function buildUdtaBox(data: AudioTagData): Uint8Array {
  const ilstItems: Uint8Array[] = [];
  const pushText = (fourcc: string, val: string) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    ilstItems.push(makeTextIlstAtom(fourcc, trimmed));
  };

  pushText('\u00a9nam', data.title);
  pushText('\u00a9ART', data.artist);
  pushText('\u00a9alb', data.album);
  pushText('\u00a9day', data.date);

  const writers = [data.lyricist, data.composer].map((s) => s.trim()).filter(Boolean);
  if (writers.length > 0) {
    pushText('\u00a9wrt', Array.from(new Set(writers)).join(' / '));
  }
  pushText('\u00a9lyr', data.lyrics);

  if (data.coverData && data.coverData.length > 0) {
    const mime = data.coverMime || detectImageMime(data.coverData);
    const imgType = mime === 'image/png' ? 14 : 13; // 13 = JPEG, 14 = PNG
    ilstItems.push(makeBox('covr', makeDataAtom(imgType, data.coverData)));
  }

  // hdlr box for meta (mdir / appl)
  const hdlrPayload = new Uint8Array(25);
  hdlrPayload.set(encodeFourCC('mdir'), 8);
  hdlrPayload.set(encodeFourCC('appl'), 12);
  const hdlr = makeBox('hdlr', hdlrPayload);

  const ilst = makeBox('ilst', ...ilstItems);
  const metaVersionFlags = new Uint8Array(4);
  const meta = makeBox('meta', metaVersionFlags, hdlr, ilst);
  return makeBox('udta', meta);
}

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function shiftChunkOffsets(moovBytes: Uint8Array, delta: number): void {
  if (delta === 0) return;
  const view = new DataView(moovBytes.buffer, moovBytes.byteOffset, moovBytes.byteLength);

  function walk(start: number, end: number) {
    const children = parseBoxes(moovBytes, start, end);
    for (const box of children) {
      if (CONTAINER_BOXES.has(box.type)) {
        walk(box.start + box.headerSize, box.end);
      } else if (box.type === 'stco') {
        const bodyStart = box.start + box.headerSize;
        if (bodyStart + 8 > box.end) continue;
        const count = view.getUint32(bodyStart + 4, false);
        for (let i = 0; i < count; i++) {
          const entryPos = bodyStart + 8 + i * 4;
          if (entryPos + 4 > box.end) break;
          const oldOff = view.getUint32(entryPos, false);
          const nextOff = oldOff + delta;
          if (nextOff < 0 || nextOff > 0xffffffff) {
            throw new Error(`stco offset overflow: ${nextOff}`);
          }
          view.setUint32(entryPos, nextOff >>> 0, false);
        }
      } else if (box.type === 'co64') {
        const bodyStart = box.start + box.headerSize;
        if (bodyStart + 8 > box.end) continue;
        const count = view.getUint32(bodyStart + 4, false);
        for (let i = 0; i < count; i++) {
          const entryPos = bodyStart + 8 + i * 8;
          if (entryPos + 8 > box.end) break;
          const hi = view.getUint32(entryPos, false);
          const lo = view.getUint32(entryPos + 4, false);
          const nextOff = hi * 0x100000000 + lo + delta;
          if (nextOff < 0) throw new Error(`co64 offset underflow: ${nextOff}`);
          view.setUint32(entryPos, Math.floor(nextOff / 0x100000000) >>> 0, false);
          view.setUint32(entryPos + 4, nextOff >>> 0, false);
        }
      }
    }
  }

  walk(8, moovBytes.length);
}

export function writeMp4Tags(mp4Bytes: Uint8Array, data: AudioTagData): Uint8Array {
  const topBoxes = parseBoxes(mp4Bytes, 0, mp4Bytes.length);
  const moov = topBoxes.find((b) => b.type === 'moov');
  if (!moov) {
    throw new Error('Invalid MP4/M4A file: moov atom not found');
  }
  const mdat = topBoxes.find((b) => b.type === 'mdat');
  const moovChildren = parseBoxes(mp4Bytes, moov.start + moov.headerSize, moov.end);

  const keptChildren: Uint8Array[] = [];
  for (const child of moovChildren) {
    if (child.type !== 'udta') {
      keptChildren.push(mp4Bytes.subarray(child.start, child.end));
    }
  }
  keptChildren.push(buildUdtaBox(data));

  const newMoov = makeBox('moov', ...keptChildren);
  const oldMoovSize = moov.end - moov.start;
  const delta = newMoov.length - oldMoovSize;

  // If moov appears before mdat, mdat shifts by delta, so update all stco/co64 offsets.
  if (mdat && moov.start < mdat.start && delta !== 0) {
    shiftChunkOffsets(newMoov, delta);
  }

  return concatUint8Arrays([
    mp4Bytes.subarray(0, moov.start),
    newMoov,
    mp4Bytes.subarray(moov.end),
  ]);
}
