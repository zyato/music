import { describe, expect, it } from 'vitest';
import { getDefaultConfig, nextMotionMode } from '../src/config/appConfig';
import { pickBestMatchingSong, rankMatchingSongs } from '../src/api/musicClient';
import type { Song } from '../src/types/music';

function makeSong(overrides: Partial<Song>): Song {
  return {
    id: '1',
    source: 'kuwo',
    sourceId: '1',
    sourceType: 1,
    name: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    date: '2003-07-31',
    lyricist: '',
    composer: '',
    lyrics: '',
    cover: '',
    duration: 269,
    flac: false,
    hq: true,
    ...overrides,
  };
}

describe('motion mode order and defaults', () => {
  it('defaults to standard (普通) motion mode', () => {
    const cfg = getDefaultConfig();
    expect(cfg.motionMode).toBe('standard');
    expect(cfg.reducedMotion).toBe(false);
    expect(cfg.downloadSaveMode).toBe('default');
  });

  it('cycles in order: lite -> standard -> full -> lite', () => {
    expect(nextMotionMode('lite')).toBe('standard');
    expect(nextMotionMode('standard')).toBe('full');
    expect(nextMotionMode('full')).toBe('lite');
  });
});

describe('pickBestMatchingSong', () => {
  it('prefers exact studio track over DJ/Live/伴奏 variants', () => {
    const target = makeSong({ name: '晴天', artist: '周杰伦', duration: 269 });
    const candidates = [
      makeSong({ id: 'a', source: 'netease', name: '晴天 (Live)', artist: '周杰伦', duration: 280 }),
      makeSong({ id: 'b', source: 'netease', name: '晴天 (伴奏)', artist: '周杰伦', duration: 269 }),
      makeSong({ id: 'c', source: 'netease', name: '晴天', artist: '周杰伦', duration: 269 }),
      makeSong({ id: 'd', source: 'netease', name: '晴天 (DJ版)', artist: '某翻唱', duration: 210 }),
    ];

    const best = pickBestMatchingSong(target, candidates);
    expect(best?.id).toBe('c');
  });

  it('returns null when candidates list is empty', () => {
    const target = makeSong({ name: '晴天', artist: '周杰伦' });
    expect(pickBestMatchingSong(target, [])).toBeNull();
  });

  it('ranks top N matching candidates in descending score order', () => {
    const target = makeSong({ name: '晴天', artist: '周杰伦', duration: 269 });
    const candidates = [
      makeSong({ id: 'dj', source: 'netease', name: '晴天 (DJ版)', artist: '某翻唱', duration: 210 }),
      makeSong({ id: 'live', source: 'netease', name: '晴天 (Live)', artist: '周杰伦', duration: 275 }),
      makeSong({ id: 'studio', source: 'netease', name: '晴天', artist: '周杰伦', duration: 269 }),
      makeSong({ id: 'other', source: 'netease', name: '晴天', artist: '林俊杰', duration: 265 }),
    ];

    const ranked = rankMatchingSongs(target, candidates, 3);
    expect(ranked.map((s) => s.id)).toEqual(['studio', 'live', 'other']);
  });
});
