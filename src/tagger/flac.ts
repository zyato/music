/**
 * Pure TypeScript FLAC Vorbis Comment & METADATA_BLOCK_PICTURE writer.
 */
import { type AudioTagData, concatUint8Arrays, detectImageMime } from './types';

const FLAC_BLOCK_VORBIS_COMMENT = 4;
const FLAC_BLOCK_PICTURE = 6;
const utf8Encoder = new TextEncoder();

interface FlacMetaBlock {
  blockType: number;
  data: Uint8Array;
}

export function buildVorbisCommentBlock(data: AudioTagData): Uint8Array {
  const entries: Uint8Array[] = [];
  const add = (key: string, val: string) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    entries.push(utf8Encoder.encode(`${key}=${trimmed}`));
  };

  add('TITLE', data.title);
  add('ARTIST', data.artist);
  add('ALBUM', data.album);
  add('DATE', data.date);
  add('LYRICIST', data.lyricist);
  add('COMPOSER', data.composer);
  add('LYRICS', data.lyrics);

  const vendorBytes = utf8Encoder.encode('music');
  let totalLen = 4 + vendorBytes.length + 4;
  for (const e of entries) totalLen += 4 + e.length;

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  let pos = 0;

  view.setUint32(pos, vendorBytes.length, true);
  pos += 4;
  out.set(vendorBytes, pos);
  pos += vendorBytes.length;

  view.setUint32(pos, entries.length, true);
  pos += 4;
  for (const e of entries) {
    view.setUint32(pos, e.length, true);
    pos += 4;
    out.set(e, pos);
    pos += e.length;
  }
  return out;
}

export function buildFlacPictureBlock(mimeType: string, imageData: Uint8Array): Uint8Array {
  const mimeBytes = utf8Encoder.encode(mimeType);
  const out = new Uint8Array(4 + 4 + mimeBytes.length + 4 * 5 + 4 + imageData.length);
  const view = new DataView(out.buffer);
  let pos = 0;

  view.setUint32(pos, 3, false); // 3 = Front Cover
  pos += 4;
  view.setUint32(pos, mimeBytes.length, false);
  pos += 4;
  out.set(mimeBytes, pos);
  pos += mimeBytes.length;

  view.setUint32(pos, 0, false); // description length
  pos += 4;
  view.setUint32(pos, 0, false); // width
  pos += 4;
  view.setUint32(pos, 0, false); // height
  pos += 4;
  view.setUint32(pos, 0, false); // color depth
  pos += 4;
  view.setUint32(pos, 0, false); // indexed colors
  pos += 4;
  view.setUint32(pos, imageData.length, false);
  pos += 4;
  out.set(imageData, pos);
  return out;
}

export function writeFlacTags(flacBytes: Uint8Array, data: AudioTagData): Uint8Array {
  if (
    flacBytes.length < 8 ||
    flacBytes[0] !== 0x66 ||
    flacBytes[1] !== 0x4c ||
    flacBytes[2] !== 0x61 ||
    flacBytes[3] !== 0x43
  ) {
    throw new Error('Invalid FLAC stream: missing fLaC magic header');
  }

  const preserved: FlacMetaBlock[] = [];
  let offset = 4;
  let foundLast = false;

  while (offset + 4 <= flacBytes.length) {
    const isLast = (flacBytes[offset] & 0x80) !== 0;
    const blockType = flacBytes[offset] & 0x7f;
    const blockLen =
      (flacBytes[offset + 1] << 16) | (flacBytes[offset + 2] << 8) | flacBytes[offset + 3];
    offset += 4;

    if (offset + blockLen > flacBytes.length) {
      throw new Error(`Truncated FLAC metadata block type=${blockType}`);
    }
    const blockData = flacBytes.subarray(offset, offset + blockLen);
    offset += blockLen;

    const hasNewCover = Boolean(data.coverData && data.coverData.length > 0);
    if (
      blockType !== FLAC_BLOCK_VORBIS_COMMENT &&
      !(blockType === FLAC_BLOCK_PICTURE && hasNewCover)
    ) {
      preserved.push({ blockType, data: blockData });
    }
    if (isLast) {
      foundLast = true;
      break;
    }
  }

  if (!foundLast) {
    throw new Error('Malformed FLAC stream: no final metadata block marker');
  }

  preserved.push({
    blockType: FLAC_BLOCK_VORBIS_COMMENT,
    data: buildVorbisCommentBlock(data),
  });

  if (data.coverData && data.coverData.length > 0) {
    const mime = data.coverMime || detectImageMime(data.coverData);
    const picBlock = buildFlacPictureBlock(mime, data.coverData);
    if (picBlock.length <= 0xffffff) {
      preserved.push({
        blockType: FLAC_BLOCK_PICTURE,
        data: picBlock,
      });
    }
  }

  const parts: Uint8Array[] = [new Uint8Array([0x66, 0x4c, 0x61, 0x43])];
  for (let i = 0; i < preserved.length; i++) {
    const blk = preserved[i];
    if (blk.data.length > 0xffffff) {
      throw new Error(`FLAC metadata block exceeds 24-bit limit: ${blk.data.length}`);
    }
    const hdr = new Uint8Array(4);
    hdr[0] = (blk.blockType & 0x7f) | (i === preserved.length - 1 ? 0x80 : 0);
    hdr[1] = (blk.data.length >> 16) & 0xff;
    hdr[2] = (blk.data.length >> 8) & 0xff;
    hdr[3] = blk.data.length & 0xff;
    parts.push(hdr, blk.data);
  }
  parts.push(flacBytes.subarray(offset));
  return concatUint8Arrays(parts);
}
