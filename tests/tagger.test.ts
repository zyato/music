import { describe, expect, it } from 'vitest';
import {
  buildId3v23Tag,
  detectAudioExt,
  detectExistingId3v2Size,
  writeFlacTags,
  writeMp3Tags,
  writeMp4Tags,
} from '../src/tagger';
import type { AudioTagData } from '../src/tagger';

const SAMPLE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const SAMPLE_TAGS: AudioTagData = {
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  date: '2003-07-31',
  lyricist: '周杰伦',
  composer: '周杰伦',
  lyrics: '[00:00.00]故事的小黄花',
  coverData: SAMPLE_JPEG,
  coverMime: 'image/jpeg',
};

describe('Binary audio metadata taggers (MP3 / FLAC / M4A)', () => {
  it('writes ID3v2.3 tag replacing existing ID3v2 prefix while preserving MP3 frames', () => {
    const oldTag = buildId3v23Tag({
      title: 'Old',
      artist: 'Old',
      album: '',
      date: '',
      lyricist: '',
      composer: '',
      lyrics: '',
    });
    const mp3Audio = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0x11, 0x22, 0x33, 0x44]);
    const orig = new Uint8Array(oldTag.length + mp3Audio.length);
    orig.set(oldTag, 0);
    orig.set(mp3Audio, oldTag.length);

    const tagged = writeMp3Tags(orig, SAMPLE_TAGS);
    expect(detectAudioExt('https://cdn.example.com?token=abc', '', tagged)).toBe('.mp3');

    const newTagSize = detectExistingId3v2Size(tagged);
    expect(newTagSize).toBeGreaterThan(oldTag.length);
    expect(Array.from(tagged.subarray(newTagSize))).toEqual(Array.from(mp3Audio));

    const headerStr = new TextDecoder('latin1').decode(tagged.subarray(0, newTagSize));
    expect(headerStr.startsWith('ID3')).toBe(true);
    expect(headerStr).toContain('TIT2');
    expect(headerStr).toContain('TPE1');
    expect(headerStr).toContain('TALB');
    expect(headerStr).toContain('TDRC');
    expect(headerStr).toContain('TYER');
    expect(headerStr).toContain('TDAT');
    expect(headerStr).toContain('TEXT');
    expect(headerStr).toContain('TCOM');
    expect(headerStr).toContain('USLT');
    expect(headerStr).toContain('APIC');
    expect(headerStr).toContain('image/jpeg');
  });

  it('writes FLAC Vorbis Comment & Picture blocks while preserving STREAMINFO and audio frames', () => {
    const streamInfoData = new Uint8Array(34).fill(0x55);
    const flacFrames = new Uint8Array([0xff, 0xf8, 0xaa, 0xbb, 0xcc]);
    // fLaC + STREAMINFO(type=0, isLast=1, len=34) + audioFrames
    const minimalFlac = new Uint8Array(4 + 4 + 34 + flacFrames.length);
    minimalFlac.set([0x66, 0x4c, 0x61, 0x43], 0);
    minimalFlac[4] = 0x80; // isLast=1, type=0 (STREAMINFO)
    minimalFlac[7] = 34;
    minimalFlac.set(streamInfoData, 8);
    minimalFlac.set(flacFrames, 42);

    const tagged = writeFlacTags(minimalFlac, SAMPLE_TAGS);
    expect(detectAudioExt('https://cdn.example.com', '', tagged)).toBe('.flac');

    // Parse blocks back
    let pos = 4;
    const blockTypes: number[] = [];
    let lastCount = 0;
    while (pos + 4 <= tagged.length) {
      const isLast = (tagged[pos] & 0x80) !== 0;
      const bType = tagged[pos] & 0x7f;
      const bLen = (tagged[pos + 1] << 16) | (tagged[pos + 2] << 8) | tagged[pos + 3];
      blockTypes.push(bType);
      pos += 4 + bLen;
      if (isLast) {
        lastCount++;
        break;
      }
    }
    expect(lastCount).toBe(1);
    expect(blockTypes).toEqual([0, 4, 6]); // STREAMINFO, VORBIS_COMMENT, PICTURE
    expect(Array.from(tagged.subarray(pos))).toEqual(Array.from(flacFrames));

    const text = new TextDecoder('utf-8', { fatal: false }).decode(tagged.subarray(0, pos));
    expect(text).toContain('TITLE=晴天');
    expect(text).toContain('ARTIST=周杰伦');
    expect(text).toContain('LYRICS=[00:00.00]故事的小黄花');
    expect(text).toContain('image/jpeg');
  });

  it('writes M4A ilst metadata and shifts stco offsets accurately when moov precedes mdat', () => {
    function box(type: string, body: Uint8Array): Uint8Array {
      const out = new Uint8Array(8 + body.length);
      new DataView(out.buffer).setUint32(0, out.length, false);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(body, 8);
      return out;
    }

    const ftyp = box('ftyp', new Uint8Array([0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0]));
    // Build stco with 1 chunk offset pointing to mdat payload
    const stcoBody = new Uint8Array(12);
    const stcoView = new DataView(stcoBody.buffer);
    stcoView.setUint32(4, 1, false); // entry_count = 1
    // Temporarily 0, will patch once we know mdat payload offset
    const stco = box('stco', stcoBody);
    const stbl = box('stbl', stco);
    const minf = box('minf', stbl);
    const mdia = box('mdia', minf);
    const trak = box('trak', mdia);
    const moov = box('moov', trak);
    const mdatPayload = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const mdat = box('mdat', mdatPayload);

    const origMdatPayloadOffset = ftyp.length + moov.length + 8;
    // Patch original stco entry inside moov
    const orig = new Uint8Array(ftyp.length + moov.length + mdat.length);
    orig.set(ftyp, 0);
    orig.set(moov, ftyp.length);
    orig.set(mdat, ftyp.length + moov.length);
    // stco entry is the last 4 bytes of moov
    new DataView(orig.buffer).setUint32(ftyp.length + moov.length - 4, origMdatPayloadOffset, false);

    const tagged = writeMp4Tags(orig, SAMPLE_TAGS);
    expect(detectAudioExt('https://cdn.example.com', '', tagged)).toBe('.m4a');

    // Find new stco entry (still at end of trak inside new moov, same relative position from moov start!)
    const shiftedOffset = new DataView(tagged.buffer).getUint32(
      ftyp.length + moov.length - 4,
      false
    );
    const delta = tagged.length - orig.length;
    expect(delta).toBeGreaterThan(50);
    expect(shiftedOffset).toBe(origMdatPayloadOffset + delta);
    // Verify the shifted offset points directly to mdatPayload [0xde, 0xad, 0xbe, 0xef]!
    expect(Array.from(tagged.subarray(shiftedOffset, shiftedOffset + 4))).toEqual([
      0xde, 0xad, 0xbe, 0xef,
    ]);
  });
});
