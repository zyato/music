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
};

const DB_NAME = 'music-download-fs.v1';
const STORE_NAME = 'handles';
const DIR_HANDLE_KEY = 'download-directory';

export interface DownloadStorageCapabilities {
  supportsDirectoryPicker: boolean;
}

export function getDownloadStorageCapabilities(): DownloadStorageCapabilities {
  if (typeof window === 'undefined') {
    return {
      supportsDirectoryPicker: false,
    };
  }

  const win = window as WindowWithFsAccess;
  const supportsDirectoryPicker = typeof win.showDirectoryPicker === 'function';

  return {
    supportsDirectoryPicker,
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
    throw new Error('当前浏览器不支持绑定本地下载目录');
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

export type SaveFileOutcome =
  | { status: 'saved'; locationLabel: string }
  | { status: 'awaiting_save'; reason: 'permission'; dirName?: string }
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

  triggerBrowserDownload(bytes, filename, mimeType);
  return { status: 'saved', locationLabel: '浏览器默认下载' };
}
