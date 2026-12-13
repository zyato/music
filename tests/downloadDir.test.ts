import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getDownloadStorageCapabilities,
  saveDownloadedFile,
  testFileManagerPicker,
} from '../src/api/downloadDir';

describe('downloadDir mobile file-manager flow', () => {
  const originalWindow = globalThis.window;
  const originalNavigator = globalThis.navigator;
  const originalFile = globalThis.File;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'File', {
      value: originalFile,
      configurable: true,
      writable: true,
    });
  });

  function mockMobileShareEnv(opts: {
    canShare?: (data: { files?: File[] }) => boolean;
    share?: (data: { files?: File[]; title?: string }) => Promise<void>;
    isSecureContext?: boolean;
  }) {
    class MockFile {
      name: string;
      type: string;
      size: number;
      constructor(parts: BlobPart[], name: string, options?: FilePropertyBag) {
        this.name = name;
        this.type = options?.type || '';
        this.size = parts.length;
      }
    }
    Object.defineProperty(globalThis, 'File', {
      value: MockFile,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        isSecureContext: opts.isSecureContext ?? true,
        matchMedia: () => ({ matches: true }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        canShare: opts.canShare ?? (() => true),
        share: opts.share ?? (async () => undefined),
      },
      configurable: true,
      writable: true,
    });
  }

  it('defers to awaiting_save when file-manager mode finishes without a fresh user gesture', async () => {
    const shareSpy = vi.fn(async () => undefined);
    mockMobileShareEnv({ share: shareSpy });

    const caps = getDownloadStorageCapabilities();
    expect(caps.isMobile).toBe(true);
    expect(caps.supportsDirectoryPicker).toBe(false);
    expect(caps.supportsFileShare).toBe(true);
    expect(caps.isSecureContext).toBe(true);

    const outcome = await saveDownloadedFile(
      'file-manager',
      new Uint8Array([1, 2, 3]),
      'test.mp3',
      'audio/mpeg',
      { fromUserGesture: false }
    );

    expect(outcome).toEqual({ status: 'awaiting_save', reason: 'file-manager' });
    expect(shareSpy).not.toHaveBeenCalled();
  });

  it('invokes navigator.share when triggered from user gesture and handles cancel', async () => {
    const shareSpy = vi.fn(async () => undefined);
    mockMobileShareEnv({ share: shareSpy });

    const saved = await saveDownloadedFile(
      'file-manager',
      new Uint8Array([1, 2, 3]),
      'song.mp3',
      'audio/mpeg',
      { fromUserGesture: true }
    );
    expect(saved).toEqual({ status: 'saved', locationLabel: '文件管理器' });
    expect(shareSpy).toHaveBeenCalledTimes(1);

    const cancelSpy = vi.fn(async () => {
      throw new DOMException('cancelled', 'AbortError');
    });
    mockMobileShareEnv({ share: cancelSpy });

    const cancelled = await saveDownloadedFile(
      'file-manager',
      new Uint8Array([1, 2, 3]),
      'song.mp3',
      'audio/mpeg',
      { fromUserGesture: true }
    );
    expect(cancelled).toEqual({ status: 'cancelled' });
  });

  it('retries audio/x-m4a if audio/mp4 is rejected by canShare', async () => {
    const shareSpy = vi.fn(async () => undefined);
    mockMobileShareEnv({
      canShare: (data) => data.files?.[0]?.type === 'audio/x-m4a' || data.files?.[0]?.type === 'audio/mpeg',
      share: shareSpy,
    });

    const res = await saveDownloadedFile(
      'file-manager',
      new Uint8Array([1, 2, 3]),
      'track.m4a',
      'audio/mp4',
      { fromUserGesture: true }
    );
    expect(res).toEqual({ status: 'saved', locationLabel: '文件管理器' });
    expect(shareSpy).toHaveBeenCalledTimes(1);
  });

  it('testFileManagerPicker reports cancelled as successful popup test and insecure on HTTP', async () => {
    mockMobileShareEnv({
      share: async () => {
        throw new DOMException('user dismissed', 'AbortError');
      },
    });
    expect(await testFileManagerPicker()).toBe('cancelled');

    Object.defineProperty(globalThis, 'window', {
      value: { isSecureContext: false, matchMedia: () => ({ matches: true }) },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Android Mobile' },
      configurable: true,
      writable: true,
    });
    expect(await testFileManagerPicker()).toBe('insecure');
  });
});
