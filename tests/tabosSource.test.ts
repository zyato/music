import { describe, expect, it } from 'vitest';
import {
  convertTabosLyricToLrc,
  getTabosUpstreamSource,
  isCrossSourceMatchValid,
  isPlayableTabosAudio,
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

  it('rejects encrypted/unplayable formats like mgg so quality fallback can degrade to mp3', () => {
    expect(isPlayableTabosAudio('mgg', 'https://kw-er.kuwo.cn/track/O8M1000x7h.mgg', false)).toBe(false);
    expect(isPlayableTabosAudio('mflac', 'https://example.com/a.mflac', false)).toBe(false);
    expect(isPlayableTabosAudio('mp3', 'https://example.com/a.mp3', true)).toBe(false);
    expect(isPlayableTabosAudio('mp3', 'https://kw-er.kuwo.cn/track/M500000x7h.mp3', false)).toBe(true);
    expect(isPlayableTabosAudio('flac', 'https://kw-er.kuwo.cn/track/F000000.flac', false)).toBe(true);
  });

  it('rejects cross-source mismatches and accepts valid matches', () => {
    // Real mismatch case: 银河快递 - 念念 (227s) mismatched to 许明明 - 念念 (206s)
    expect(
      isCrossSourceMatchValid(
        { name: '念念', artist: '银河快递', duration: 227 },
        { name: '念念', artist: '许明明', duration: 206 }
      )
    ).toBe(false);
    // Valid match with English alias in parentheses
    expect(
      isCrossSourceMatchValid(
        { name: '念念', artist: '银河快递 (Galaxy Express)', duration: 229 },
        { name: '念念', artist: '银河快递', duration: 227 }
      )
    ).toBe(true);
    // Valid match for 周杰伦 - 晴天
    expect(
      isCrossSourceMatchValid(
        { name: '晴天', artist: '周杰伦', duration: 269 },
        { name: '晴天', artist: '周杰伦', duration: 269 }
      )
    ).toBe(true);
    // Duration mismatch beyond 15s (e.g., snippet vs full version)
    expect(
      isCrossSourceMatchValid(
        { name: '晴天', artist: '周杰伦', duration: 269 },
        { name: '晴天', artist: '周杰伦', duration: 120 }
      )
    ).toBe(false);
  });
});
