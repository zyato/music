import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildEnvelope,
  canonicalJson,
  computeSignature,
  decodeResponseBody,
  encodeRequestBody,
} from '../src/api/protocol';
import { normalizeSong } from '../src/api/musicClient';

const TEST_SECRET = 'unit-test-hmac-secret';
const TEST_XOR_KEY = 'unit-test-xor-key';

describe('Gateway protocol signing & XOR+Base64 codec', () => {
  it('matches Node crypto HMAC-SHA256 byte-for-byte with Go-compatible canonicalization', () => {
    const payload: Record<string, unknown> = {
      event: 'GetPlayUrl',
      id: '228908',
      title: '晴天',
      album: '叶惠美',
      artist: '周杰伦',
      sourceId: '228908',
      sourceType: 1,
      refresh_origin: false,
      q: 2,
      emptyStr: '',
      nullVal: null,
      platform: 'android',
      version: '4.0.0',
      requestTime: 1796400000,
      requestNonce: '0123456789abcdef0123456789abcdef',
      signature: 'should-be-ignored',
    };

    const canonical = [
      'album=叶惠美',
      'artist=周杰伦',
      'event=GetPlayUrl',
      'id=228908',
      'platform=android',
      'q=2',
      'refresh_origin=false',
      'requestNonce=0123456789abcdef0123456789abcdef',
      'requestTime=1796400000',
      'sourceId=228908',
      'sourceType=1',
      'title=晴天',
      'version=4.0.0',
    ].join('&');

    const expected = createHmac('sha256', TEST_SECRET)
      .update(canonical, 'utf8')
      .digest('base64');

    expect(computeSignature(payload, TEST_SECRET)).toBe(expected);
  });

  it('canonicalizes nested objects with Go HTML escaping and key sorting', () => {
    const res = canonicalJson({ b: '<tag>&"ok"', a: [1, { d: true, c: 'x\u2028y' }] });
    expect(res).toBe('{"a":[1,{"c":"x\\u2028y","d":true}],"b":"\\u003ctag\\u003e\\u0026\\"ok\\""}');
  });

  it('round-trips UTF-8 JSON envelope through XOR + Base64', () => {
    const env = buildEnvelope(
      'Search',
      { key: '晴天 周杰伦', page: 1, pageSize: 10, searchType: 1, provider: 'kuwo' },
      {
        secretKey: TEST_SECRET,
        requestTime: 1796400000,
        requestNonce: 'abcdef0123456789abcdef0123456789',
      }
    );
    const encoded = encodeRequestBody(env, TEST_XOR_KEY);
    const decoded = JSON.parse(decodeResponseBody(encoded, TEST_XOR_KEY)) as Record<
      string,
      unknown
    >;
    expect(decoded.key).toBe('晴天 周杰伦');
    expect(decoded.signature).toBe(env.signature);
    expect(typeof decoded.signature).toBe('string');
    expect((decoded.signature as string).length).toBe(44);
  });

  it('prioritizes music_id over row id for playlist detailList items', () => {
    const song = normalizeSong({
      collection_id: '64347',
      id: '1769545',
      music_id: '64aa0fca217debfbd81558eab0136a76',
      source_id: '',
      source_type: '0',
    });
    expect(song.id).toBe('64aa0fca217debfbd81558eab0136a76');
    expect(song.uniqueId).toBe('64aa0fca217debfbd81558eab0136a76');
  });
});
