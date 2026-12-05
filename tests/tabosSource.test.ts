import { describe, expect, it } from 'vitest';
import {
  convertTabosLyricToLrc,
  getTabosUpstreamSource,
  isTabosProvider,
  mapQualityToTabosCodes,
  mapTabosQualityToLevel,
  normalizeTabosCover,
  normalizeTabosSong,
} from '../src/api/tabosSource';

describe('tabosSource helpers', () => {
  it('identifies tabos providers and maps upstream source names', () => {
    expect(isTabosProvider('tabos_netease')).toBe(true);
    expect(isTabosProvider('tabos_qq')).toBe(true);
    expect(isTabosProvider('ext_netease')).toBe(false);
    expect(getTabosUpstreamSource('tabos_qq')).toBe('qq');
    expect(getTabosUpstreamSource('tabos_kugou')).toBe('kugou');
    expect(getTabosUpstreamSource('tabos_unknown')).toBe('netease');
  });

  it('maps quality levels to fallback chains and back', () => {
    expect(mapQualityToTabosCodes(3)).toEqual(['2000kflac', '320kmp3', '192kmp3', '128kmp3']);
    expect(mapQualityToTabosCodes(2)).toEqual(['320kmp3', '192kmp3', '128kmp3']);
    expect(mapQualityToTabosCodes(1)).toEqual(['128kmp3', '192kmp3', '320kmp3']);
    expect(mapTabosQualityToLevel('2000kflac', 2, 'flac', 2)).toBe(3);
    expect(mapTabosQualityToLevel('320kmp3', 320, 'mp3', 1)).toBe(2);
    expect(mapTabosQualityToLevel('128kmp3', 128, 'mp3', 2)).toBe(1);
  });

  it('normalizes cover URLs and song metadata', () => {
    expect(normalizeTabosCover('http://img3.kwcdn.kuwo.cn/star/albumcover/120/test.jpg')).toBe(
      'https://img3.kuwo.cn/star/albumcover/500/test.jpg'
    );
    const song = normalizeTabosSong(
      {
        id: '0039MnYb0qxYhV',
        name: '晴天',
        artists: [{ name: '周杰伦' }],
        album: { name: '叶惠美', cover: 'http://y.gtimg.cn/test.jpg' },
        durationMs: 269000,
      },
      'tabos_qq'
    );
    expect(song.id).toBe('0039MnYb0qxYhV');
    expect(song.artist).toBe('周杰伦');
    expect(song.album).toBe('叶惠美');
    expect(song.cover).toBe('https://y.gtimg.cn/test.jpg');
    expect(song.duration).toBe(269);
    expect(song.flac).toBe(true);
    expect(song.enriched).toBe(true);
  });

  it('converts word-timed lyric payloads to eLRC', () => {
    const lrc = convertTabosLyricToLrc({
      code: 0,
      data: {
        selected: {
          lines: [
            {
              startMs: 1200,
              words: [
                { startMs: 1200, text: '故' },
                { startMs: 1500, text: '事' },
              ],
            },
            {
              startMs: 5000,
              text: '的小黄花',
            },
          ],
        },
      },
    });
    expect(lrc).toBe('[00:01.20]<00:01.20>故<00:01.50>事\n[00:05.00]的小黄花');
  });
});
