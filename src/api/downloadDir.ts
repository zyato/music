import type { DownloadSaveMode } from '../types/music';

interface FileSystemWritableStreamLike {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable(): Promise<FileSystemWritableStreamLike>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike>;
}

type WindowWithFsAccess = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandleLike>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandleLike>;
};

const DB_NAME = 'music-download-fs.v1';
const STORE_NAME = 'handles';
const DIR_HANDLE_KEY = 'download-directory';

export interface DownloadStorageCapabilities {
  supportsDirectoryPicker: boolean;
  supportsSaveFilePicker: boolean;
  supportsFileShare: boolean;
  isSecureContext: boolean;
  isMobile: boolean;
}

export function getDownloadStorageCapabilities(): DownloadStorageCapabilities {
  if (typeof window === 'undefined') {
    return {
      supportsDirectoryPicker: false,
      supportsSaveFilePicker: false,
      supportsFileShare: false,
      isSecureContext: false,
      isMobile: false,
    };
  }

  const win = window as WindowWithFsAccess;
  const isSecureContext = Boolean(window.isSecureContext);
  const supportsDirectoryPicker = typeof win.showDirectoryPicker === 'function';
  const supportsSaveFilePicker = typeof win.showSaveFilePicker === 'function';

  let supportsFileShare = false;
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const probe = new File([new Uint8Array([0])], 'probe.mp3', { type: 'audio/mpeg' });
      supportsFileShare = navigator.canShare({ files: [probe] });
    } catch {
      supportsFileShare = false;
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MiuiBrowser/i.test(ua) || coarsePointer;

  return {
    supportsDirectoryPicker,
    supportsSaveFilePicker,
    supportsFileShare,
    isSecureContext,
    isMobile,
  };
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getSavedDirectoryHandle(): Promise<FileSystemDirectoryHandleLike | null> {
  const db = await openHandleDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DIR_HANDLE_KEY);
      req.onsuccess = () => {
        const val = req.result as FileSystemDirectoryHandleLike | undefined;
        resolve(val && typeof val.getFileHandle === 'function' ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandleLike): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function pickDownloadDirectory(): Promise<{ name: string } | null> {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithFsAccess;
  if (typeof win.showDirectoryPicker !== 'function') {
    throw new Error('当前浏览器不支持直接绑定目录，请使用「手机文件管理器保存」模式');
  }

  try {
    let handle: FileSystemDirectoryHandleLike;
    try {
      handle = await win.showDirectoryPicker({
        id: 'music-download-dir',
        mode: 'readwrite',
        startIn: 'music',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      handle = await win.showDirectoryPicker({ mode: 'readwrite' });
    }
    await saveDirectoryHandle(handle);
    return { name: handle.name || '已选目录' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw err;
  }
}

export function triggerBrowserDownload(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): void {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}

async function writeToDirectoryHandle(
  handle: FileSystemDirectoryHandleLike,
  bytes: Uint8Array,
  filename: string,
  allowPermissionPrompt: boolean
): Promise<'saved' | 'needs-permission' | 'failed'> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        if (!allowPermissionPrompt || typeof handle.requestPermission !== 'function') {
          return 'needs-permission';
        }
        const granted = await handle.requestPermission({ mode: 'readwrite' });
        if (granted !== 'granted') {
          return 'needs-permission';
        }
      }
    }

    const fileHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    await writable.write(new Blob([buffer]));
    await writable.close();
    return 'saved';
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      return 'needs-permission';
    }
    return 'failed';
  }
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '.mp3';
}

async function saveViaMobileOrSystemPicker(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): Promise<'saved' | 'cancelled' | 'needs-gesture' | 'unsupported'> {
  const win = typeof window !== 'undefined' ? (window as WindowWithFsAccess) : null;
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;

  if (win && typeof win.showSaveFilePicker === 'function') {
    try {
      const ext = getFileExtension(filename);
      let handle: FileSystemFileHandleLike;
      try {
        handle = await win.showSaveFilePicker({
          suggestedName: filename,
          types: [
            {
              description: ext === '.lrc' ? '歌词文件' : '音频文件',
              accept: { [mimeType.split(';')[0] || 'application/octet-stream']: [ext] },
            },
          ],
        });
      } catch (innerErr) {
        if (
          innerErr instanceof DOMException &&
          (innerErr.name === 'AbortError' ||
            innerErr.name === 'NotAllowedError' ||
            innerErr.name === 'SecurityError')
        ) {
          throw innerErr;
        }
        handle = await win.showSaveFilePicker({ suggestedName: filename });
      }
      const writable = await handle.createWritable();
      await writable.write(new Blob([buffer], { type: mimeType }));
      await writable.close();
      return 'saved';
    } catch (err) {
      if (err instanceof DOMException) {
        if (err.name === 'AbortError') return 'cancelled';
        if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
          return 'needs-gesture';
        }
      }
    }
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function'
  ) {
    const mimeCandidates =
      mimeType === 'audio/mp4' ? [mimeType, 'audio/x-m4a'] : [mimeType];
    for (const candidateMime of mimeCandidates) {
      try {
        const file = new File([buffer], filename, { type: candidateMime });
        if (!navigator.canShare({ files: [file] })) continue;
        await navigator.share({
          files: [file],
          title: filename,
        });
        return 'saved';
      } catch (err) {
        if (err instanceof DOMException) {
          if (err.name === 'AbortError') return 'cancelled';
          if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
            return 'needs-gesture';
          }
        }
      }
    }
  }

  return 'unsupported';
}

export async function testFileManagerPicker(): Promise<
  'opened' | 'cancelled' | 'unsupported' | 'insecure'
> {
  if (typeof window === 'undefined') return 'unsupported';
  const caps = getDownloadStorageCapabilities();
  if (!caps.isSecureContext && !caps.supportsSaveFilePicker && !caps.supportsFileShare) {
    return 'insecure';
  }
  const bytes = new TextEncoder().encode('Music 下载目录测试文件，可安全删除。\n');
  const res = await saveViaMobileOrSystemPicker(bytes, 'music-save-test.txt', 'text/plain');
  if (res === 'saved') return 'opened';
  if (res === 'cancelled') return 'cancelled';
  return 'unsupported';
}

export type SaveFileOutcome =
  | { status: 'saved'; locationLabel: string }
  | { status: 'awaiting_save'; reason: 'file-manager' | 'permission'; dirName?: string }
  | { status: 'cancelled' };

export async function saveDownloadedFile(
  mode: DownloadSaveMode | undefined,
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
  options?: { fromUserGesture?: boolean }
): Promise<SaveFileOutcome> {
  const effectiveMode: DownloadSaveMode = mode || 'default';
  const fromUserGesture = Boolean(options?.fromUserGesture);

  if (effectiveMode === 'directory') {
    const handle = await getSavedDirectoryHandle();
    if (handle) {
      const res = await writeToDirectoryHandle(handle, bytes, filename, fromUserGesture);
      if (res === 'saved') {
        return { status: 'saved', locationLabel: `目录「${handle.name}」` };
      }
      if (res === 'needs-permission') {
        return { status: 'awaiting_save', reason: 'permission', dirName: handle.name };
      }
    }
  }

  if (effectiveMode === 'file-manager') {
    const caps = getDownloadStorageCapabilities();
    if (!fromUserGesture && (caps.supportsSaveFilePicker || caps.supportsFileShare)) {
      return { status: 'awaiting_save', reason: 'file-manager' };
    }
    const res = await saveViaMobileOrSystemPicker(bytes, filename, mimeType);
    if (res === 'saved') {
      return { status: 'saved', locationLabel: '文件管理器' };
    }
    if (res === 'cancelled') {
      return { status: 'cancelled' };
    }
    if (res === 'needs-gesture') {
      return { status: 'awaiting_save', reason: 'file-manager' };
    }
  }

  triggerBrowserDownload(bytes, filename, mimeType);
  return { status: 'saved', locationLabel: '浏览器默认下载' };
}
