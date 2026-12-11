import { describe, expect, it } from 'vitest';
import { normalizeChart, sanitizeChartTitle } from '../src/api/musicClient';
import { classifyChart } from '../src/components/ChartsSection';

describe('sanitizeChartTitle', () => {
  it('strips trailing platform suffix and duplicate prefix token', () => {
    expect(sanitizeChartTitle('星海热歌榜 · 星海')).toBe('热歌榜');
    expect(sanitizeChartTitle('短视频星海排行榜 · 星海')).toBe('短视频排行榜');
    expect(sanitizeChartTitle('会员畅听榜 · 星海')).toBe('会员畅听榜');
    expect(sanitizeChartTitle('美国The Billboard · 星海')).toBe('美国The Billboard');
  });

  it('handles titles without separator and empty strings safely', () => {
    expect(sanitizeChartTitle('经典怀旧榜')).toBe('经典怀旧榜');
    expect(sanitizeChartTitle('   ')).toBe('热门榜单');
  });
});

describe('normalizeChart', () => {
  it('normalizes id, title, cover protocol, source, and sourceId', () => {
    const chart = normalizeChart({
      id: 'kuwo:16',
      name: '星海飙升榜 · 星海',
      cover: 'http://example.com/chart.png',
      source: 'kuwo',
      sourceId: '16',
    });
    expect(chart).toEqual({
      id: 'kuwo:16',
      name: '飙升榜',
      cover: 'https://example.com/chart.png',
      source: 'kuwo',
      sourceId: '16',
    });
  });

  it('returns null when no valid identifier is present', () => {
    expect(normalizeChart({ name: '无ID榜单' })).toBeNull();
  });
});

describe('classifyChart', () => {
  it('classifies featured, genre, scene, and global charts', () => {
    expect(
      classifyChart({ id: 'a:1', name: '热歌榜', cover: '', source: 'kuwo', sourceId: '1' }, 0)
    ).toBe('featured');
    expect(
      classifyChart({ id: 'a:2', name: '古风音乐榜', cover: '', source: 'kuwo', sourceId: '2' }, 10)
    ).toBe('genre');
    expect(
      classifyChart({ id: 'a:3', name: '车载歌曲榜', cover: '', source: 'kuwo', sourceId: '3' }, 18)
    ).toBe('scene');
    expect(
      classifyChart(
        { id: 'a:4', name: '美国The Billboard', cover: '', source: 'kuwo', sourceId: '4' },
        25
      )
    ).toBe('global');
  });
});
