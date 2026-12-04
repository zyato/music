import { describe, expect, it } from 'vitest';
import {
  classifyLyricsType,
  convertNeteaseYrcToElrc,
  extractCreditsFromLyrics,
  normalizeNeteaseJsonLines,
} from '../src/api/lyrics';
import { findActiveLyricIndex, parseLrc } from '../src/utils/lrcParser';

describe('Lyrics conversion & Enhanced LRC parser', () => {
  it('converts Netease YRC + JSON credit lines to Enhanced LRC and extracts credits', () => {
    const yrc = [
      '{"t":0,"c":[{"tx":"作词: "},{"tx":"方文山"}]}',
      '{"t":1000,"c":[{"tx":"作曲: "},{"tx":"周杰伦"}]}',
      '[12500,3200](12500,400,0)故(12900,500,0)事(13400,600,0)的(14000,700,0)小(14700,1000,0)黄花',
    ].join('\n');

    const elrc = convertNeteaseYrcToElrc(yrc);
    expect(classifyLyricsType(elrc)).toBe('逐字歌词');
    expect(elrc).toContain('[00:00.00]作词: 方文山');
    expect(elrc).toContain('[00:12.50]<00:12.50>故<00:12.90>事<00:13.40>的<00:14.00>小<00:14.70>黄花');

    const credits = extractCreditsFromLyrics(elrc);
    expect(credits).toEqual({ lyricist: '方文山', composer: '周杰伦' });

    const parsed = parseLrc(elrc);
    expect(parsed.isTimed).toBe(true);
    expect(parsed.isWordTimed).toBe(true);
    expect(parsed.lines).toHaveLength(3);
    expect(parsed.lines[2].text).toBe('故事的小黄花');
    expect(parsed.lines[2].words?.length).toBe(5);
    expect(findActiveLyricIndex(parsed.lines, 13.0)).toBe(2);
    expect(findActiveLyricIndex(parsed.lines, 0.5)).toBe(0);
  });

  it('expands multi-timestamp LRC lines in sorted chronological order', () => {
    const lrc = '[00:10.00][01:00.50]副歌重复句\n[00:25.00]主歌第二段';
    const parsed = parseLrc(normalizeNeteaseJsonLines(lrc));
    expect(parsed.isTimed).toBe(true);
    expect(parsed.isWordTimed).toBe(false);
    expect(parsed.lines.map((l) => l.text)).toEqual(['副歌重复句', '主歌第二段', '副歌重复句']);
    expect(findActiveLyricIndex(parsed.lines, 26)).toBe(1);
    expect(findActiveLyricIndex(parsed.lines, 61)).toBe(2);
  });
});
