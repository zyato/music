import { describe, expect, it } from 'vitest';
import { detectCloudflareChallenge } from '../src/api/bridgeClient';
import {
  computeExtSignature,
  extCustomMd5,
  extUrlEncode,
  getExtUpstreamSource,
  isExtCnProvider,
  isExtProvider,
  mapExtBitrateToQuality,
  mapQualityToExtBitrates,
  normalizeExtSong,
  shouldUseExtApiSubdomain,
} from '../src/api/extBridgeSource';
import {
  ALL_PROVIDERS,
  clampQualityForSource,
  EXT_ACTIVE_PROVIDERS,
  EXT_INACTIVE_PROVIDERS,
  EXT_PROVIDERS,
  getSupportedQualitiesForSource,
} from '../src/config/appConfig';
import { getProviderMeta } from '../src/utils/format';

describe('Extended bridge source adapter & helpers', () => {
  it('partitions 7 active extended providers and 6 inactive providers and routes domestic/api origins', () => {
    expect(EXT_ACTIVE_PROVIDERS.length).toBe(7);
    expect(EXT_INACTIVE_PROVIDERS.length).toBe(6);
    expect(EXT_PROVIDERS.length).toBe(13);
    for (const p of EXT_PROVIDERS) {
      if (p.group === 'bridge') {
        expect(isExtProvider(p.id)).toBe(true);
        const expectedUpstream = p.id.startsWith('ext_cn_') ? p.id.slice(7) : p.id.slice(4);
        expect(getExtUpstreamSource(p.id)).toBe(expectedUpstream);
      } else {
        expect(isExtProvider(p.id)).toBe(false);
      }
      expect(ALL_PROVIDERS.some((all) => all.id === p.id)).toBe(true);
      expect(getProviderMeta(p.id).label).not.toBe(p.id);
    }
    expect(isExtProvider('kuwo')).toBe(false);
    expect(isExtProvider('netease')).toBe(false);
    expect(isExtCnProvider('ext_cn_netease')).toBe(true);
    expect(isExtCnProvider('ext_cn_embeat')).toBe(true);
    expect(isExtCnProvider('ext_netease')).toBe(false);
    expect(shouldUseExtApiSubdomain('ext_joox')).toBe(true);
    expect(shouldUseExtApiSubdomain('ext_bilibili')).toBe(true);
    expect(shouldUseExtApiSubdomain('ext_netease')).toBe(false);
    expect(shouldUseExtApiSubdomain('ext_cn_netease')).toBe(false);
    expect(shouldUseExtApiSubdomain('ext_cn_embeat')).toBe(false);
    expect(shouldUseExtApiSubdomain('ext_ytmusic')).toBe(false);
    expect(shouldUseExtApiSubdomain('ext_embeat')).toBe(false);
  });

  it('computes deterministic custom MD5 signature and URL encoding', () => {
    expect(extUrlEncode("a(b)*'!")).toBe('a%28b%29%2A%27%21');
    const hash = extCustomMd5('179645543|example.test|20261122|hello');
    expect(hash).toMatch(/^[0-9a-f]{32}$/);
    expect(computeExtSignature(extUrlEncode('hello'), 1796455430, '2026.11.22', 'example.test')).toBe(
      hash.slice(-8).toUpperCase()
    );
  });

  it('restricts supported qualities per source and clamps FLAC on non-FLAC sources', () => {
    expect(getSupportedQualitiesForSource('kuwo')).toEqual([1, 2]);
    expect(getSupportedQualitiesForSource('netease')).toEqual([1, 2]);
    expect(getSupportedQualitiesForSource('es')).toEqual([1, 2]);
    expect(getSupportedQualitiesForSource('sou')).toEqual([1, 2]);
    expect(clampQualityForSource('kuwo', 3)).toBe(2);

    expect(getSupportedQualitiesForSource('ext_cn_netease')).toEqual([1, 2, 3]);
    expect(getSupportedQualitiesForSource('ext_cn_embeat')).toEqual([1, 2]);
    expect(getSupportedQualitiesForSource('ext_netease')).toEqual([1, 2, 3]);
    expect(getSupportedQualitiesForSource('ext_joox')).toEqual([1, 2, 3]);
    expect(clampQualityForSource('ext_joox', 3)).toBe(3);

    expect(getSupportedQualitiesForSource('ext_embeat')).toEqual([1, 2]);
    expect(getSupportedQualitiesForSource('ext_ytmusic')).toEqual([1]);
    expect(getSupportedQualitiesForSource('ext_bilibili')).toEqual([1]);
    expect(clampQualityForSource('ext_ytmusic', 3)).toBe(1);
  });

  it('maps quality levels to bitrate fallback chains', () => {
    expect(mapQualityToExtBitrates(3)).toEqual([999, 740, 320, 192, 128]);
    expect(mapQualityToExtBitrates(2)).toEqual([320, 192, 128]);
    expect(mapQualityToExtBitrates(1)).toEqual([128, 192, 320]);

    expect(mapExtBitrateToQuality(999, 2)).toBe(3);
    expect(mapExtBitrateToQuality(740, 2)).toBe(3);
    expect(mapExtBitrateToQuality(320, 1)).toBe(2);
    expect(mapExtBitrateToQuality(128, 3)).toBe(1);
  });

  it('normalizes extended search track objects with array or string artist', () => {
    const song = normalizeExtSong(
      {
        id: 186016,
        name: '晴天',
        artist: ['周杰伦', '合唱'],
        album: '叶惠美',
        pic_id: '109951165627392341',
        lyric_id: '186016',
        source: 'netease',
      },
      'ext_netease'
    );

    expect(song.id).toBe('186016');
    expect(song.source).toBe('ext_netease');
    expect(song.extSource).toBe('netease');
    expect(song.artist).toBe('周杰伦 / 合唱');
    expect(song.album).toBe('叶惠美');
    expect(song.picId).toBe('109951165627392341');
    expect(song.lyricId).toBe('186016');
    expect(song.flac).toBe(true);
  });

  it('detects Cloudflare challenge responses accurately', () => {
    expect(
      detectCloudflareChallenge(
        403,
        'text/html; charset=UTF-8',
        '<html><title>Just a moment...</title><script src="https://challenges.cloudflare.com/turnstile"></script></html>'
      )
    ).toBe(true);
    expect(detectCloudflareChallenge(200, 'application/json', '[{"id":1}]')).toBe(false);
    expect(detectCloudflareChallenge(404, 'text/plain', 'Not Found')).toBe(false);
  });
});
