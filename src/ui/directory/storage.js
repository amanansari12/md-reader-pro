import { SAVED_FILE_DIR_KEY } from './constants.js';
import { countFiles, serializeNodes } from './tree.js';
import { safeDecodeURIComponent } from '../../shared/text.js';

const IDB_NAME = 'mdr-reader-db';
const IDB_VERSION = 2;
const IDB_STORE = 'handles';
const IDB_FILE_STORE = 'fileHandles';
const IDB_DIR_KEY = 'lastDirectory';

/**
 * Persists a file:// folder tree in chrome.storage.local so reloading the
 * page (or opening any sibling .md file) immediately restores the sidebar tree
 * without asking the user to pick the folder again.
 */
export async function saveFileDirectoryMeta(dirState) {
  if (!dirState || !dirState.rootUrl || !dirState.children?.length) return;
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const existing = await chrome.storage.local.get({ [SAVED_FILE_DIR_KEY]: [] });
    const list = Array.isArray(existing[SAVED_FILE_DIR_KEY])
      ? existing[SAVED_FILE_DIR_KEY]
      : [];

    const entry = {
      rootName: dirState.rootName,
      rootUrl: dirState.rootUrl,
      fileCount: dirState.fileCount,
      children: serializeNodes(dirState.children, dirState.rootUrl),
      manual: Boolean(dirState.manual),
      updatedAt: Date.now(),
    };

    const filtered = list.filter(
      (item) => item.rootUrl.toLowerCase() !== entry.rootUrl.toLowerCase()
    );
    filtered.unshift(entry);
    // Keep up to 12 remembered local folders
    await chrome.storage.local.set({ [SAVED_FILE_DIR_KEY]: filtered.slice(0, 12) });
  } catch {
    // Ignore storage errors
  }
}

/**
 * Finds the best saved local folder tree containing `fileUrl`.
 */
export async function loadSavedFileDirectoryFor(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith('file://')) return null;
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
    const res = await chrome.storage.local.get({ [SAVED_FILE_DIR_KEY]: [] });
    const list = Array.isArray(res[SAVED_FILE_DIR_KEY]) ? res[SAVED_FILE_DIR_KEY] : [];
    const targetLower = safeDecodeURIComponent(fileUrl).toLowerCase();

    let best = null;
    for (const item of list) {
      if (!item?.rootUrl || !Array.isArray(item.children)) continue;
      // Only restore folders explicitly selected via "Open Folder".
      // Auto-loaded or legacy file:// entries must not hijack subfolders
      // (e.g. Downloads/folder/file.md should stay scoped to folder/).
      if (!item.manual) continue;
      const rawRoot = safeDecodeURIComponent(item.rootUrl).toLowerCase();
      const rootLower = rawRoot.endsWith('/') ? rawRoot : `${rawRoot}/`;
      if (targetLower.startsWith(rootLower)) {
        if (!best || rootLower.length > best.rootLowerLen) {
          best = { ...item, rootLowerLen: rootLower.length };
        }
      }
    }
    if (!best) return null;
    return {
      rootName: best.rootName,
      rootUrl: best.rootUrl,
      sourceType: 'saved-file-url',
      manual: true,
      handle: null,
      children: best.children,
      fileCount: best.fileCount || countFiles(best.children),
      assetMap: null,
    };
  } catch {
    return null;
  }
}

export async function removeSavedFileDirectory(rootUrl) {
  if (!rootUrl) return;
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const res = await chrome.storage.local.get({ [SAVED_FILE_DIR_KEY]: [] });
    const list = Array.isArray(res[SAVED_FILE_DIR_KEY]) ? res[SAVED_FILE_DIR_KEY] : [];
    const next = list.filter((item) => item.rootUrl.toLowerCase() !== rootUrl.toLowerCase());
    await chrome.storage.local.set({ [SAVED_FILE_DIR_KEY]: next });
  } catch {
    // Ignore
  }
}

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_FILE_STORE)) {
        db.createObjectStore(IDB_FILE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Persists a FileSystemDirectoryHandle in IndexedDB so the user doesn't have
 * to re-pick the folder on every reload or new tab.
 */
export async function saveDirectoryHandle(dirHandle) {
  if (!dirHandle) return;
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dirHandle, IDB_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage errors silently
  }
}

export async function loadDirectoryHandle() {
  try {
    const db = await openHandleDb();
    const handle = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DIR_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function clearDirectoryHandle() {
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

/**
 * Persists a writable FileSystemFileHandle keyed by file URL or logical key
 * so future Ctrl+S saves overwrite the file directly without opening Explorer.
 */
export async function saveFileHandle(key, fileHandle) {
  if (!key || !fileHandle) return;
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_FILE_STORE, 'readwrite');
      tx.objectStore(IDB_FILE_STORE).put(fileHandle, String(key));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage errors silently
  }
}

export async function loadFileHandle(key) {
  if (!key) return null;
  try {
    const db = await openHandleDb();
    const handle = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_FILE_STORE, 'readonly');
      const req = tx.objectStore(IDB_FILE_STORE).get(String(key));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

export async function removeFileHandle(key) {
  if (!key) return;
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_FILE_STORE, 'readwrite');
      tx.objectStore(IDB_FILE_STORE).delete(String(key));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

/**
 * Checks permission on a persisted directory handle without prompting,
 * or requests it inside a user gesture when `request` is true.
 */
export async function checkDirectoryPermission(dirHandle, request = false, mode = 'read') {
  if (!dirHandle) return 'denied';
  const opts = { mode };
  try {
    if (typeof dirHandle.queryPermission === 'function') {
      const state = await dirHandle.queryPermission(opts);
      if (state === 'granted') return 'granted';
      if (!request) return state;
    }
    if (request && typeof dirHandle.requestPermission === 'function') {
      return await dirHandle.requestPermission(opts);
    }
  } catch {
    return 'denied';
  }
  return 'prompt';
}
