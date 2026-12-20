// Directory browser helpers for MD Reader Pro sidebar.
// Supports:
//   1. File System Access API (window.showDirectoryPicker) in chrome-extension:// viewer
//   2. Native <input type="file" webkitdirectory multiple> on any page (including file://)
//   3. Automatic sibling directory listing on file:// pages when Chrome allows fetch()

export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  '.venv',
  'venv',
  '.next',
  '.cache',
]);

export function isMarkdownFileName(name) {
  return /\.(md|markdown|mdown|mkd|mkdn|mdtxt)$/i.test(name || '');
}

export function isImageFileName(name) {
  return /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i.test(name || '');
}

function sortNodes(nodes) {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  for (const node of nodes) {
    if (node.kind === 'dir' && node.children) {
      sortNodes(node.children);
    }
  }
  return nodes;
}

function insertPath(rootChildren, relPath, leafMeta) {
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length) return;

  let current = rootChildren;
  let accum = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    accum = accum ? `${accum}/${part}` : part;
    const isLast = i === parts.length - 1;

    if (isLast) {
      if (!current.some((n) => n.kind === 'file' && n.path === accum)) {
        current.push({
          kind: 'file',
          name: part,
          path: accum,
          ...leafMeta,
        });
      }
    } else {
      let dir = current.find((n) => n.kind === 'dir' && n.name === part);
      if (!dir) {
        dir = {
          kind: 'dir',
          name: part,
          path: accum,
          children: [],
        };
        current.push(dir);
      }
      current = dir.children;
    }
  }
}

export function revokeAssetMap(map) {
  if (!map) return;
  for (const url of map.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore
    }
  }
  map.clear();
}

/**
 * Removes directories that contain no markdown files anywhere inside them.
 */
function pruneEmptyDirs(nodes) {
  const kept = [];
  for (const node of nodes) {
    if (node.kind === 'file') {
      kept.push(node);
    } else if (node.kind === 'dir') {
      node.children = pruneEmptyDirs(node.children || []);
      if (node.children.length > 0) kept.push(node);
    }
  }
  return kept;
}

function countFiles(nodes) {
  let total = 0;
  for (const n of nodes) {
    if (n.kind === 'file') total++;
    else if (n.children) total += countFiles(n.children);
  }
  return total;
}

const SAVED_FILE_DIR_KEY = 'savedFileDirectories';

/**
 * Given a FileList chosen via <input webkitdirectory> on a file:// page,
 * attempts to infer the exact file:// root directory URL by matching the
 * currently open file's URL suffix against the folder's relative paths.
 */
export function inferFileRootUrl(files, currentFileUrl) {
  if (!currentFileUrl || !currentFileUrl.startsWith('file://')) return '';
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(new URL(currentFileUrl).pathname).replace(/\\/g, '/').toLowerCase();
  } catch {
    return '';
  }

  for (const file of files) {
    const rawRel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const parts = rawRel.split('/').filter(Boolean);
    if (!parts.length) continue;
    const rel = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
    const relLower = rel.toLowerCase();

    if (decodedPath.endsWith(`/${relLower}`)) {
      const segments = rel.split('/').filter(Boolean);
      // Walk up (segments.length - 1) directories from the current file URL
      const upPrefix = segments.length > 1 ? '../'.repeat(segments.length - 1) : './';
      try {
        const rootUrl = new URL(upPrefix, currentFileUrl).href;
        return rootUrl.endsWith('/') ? rootUrl : `${rootUrl}/`;
      } catch {
        return '';
      }
    }
  }
  return '';
}

function serializeNodes(nodes, rootUrl) {
  return nodes.map((node) => {
    if (node.kind === 'dir') {
      return {
        kind: 'dir',
        name: node.name,
        path: node.path,
        children: serializeNodes(node.children || [], rootUrl),
      };
    }
    const relEncoded = node.path
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    let url = node.url || '';
    if (!url && rootUrl) {
      try {
        url = new URL(relEncoded, rootUrl).href;
      } catch {
        url = '';
      }
    }
    return {
      kind: 'file',
      name: node.name,
      path: node.path,
      url,
    };
  });
}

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
    const targetLower = decodeURIComponent(fileUrl).toLowerCase();

    let best = null;
    for (const item of list) {
      if (!item?.rootUrl || !Array.isArray(item.children)) continue;
      let rootLower;
      try {
        rootLower = decodeURIComponent(item.rootUrl).toLowerCase();
      } catch {
        rootLower = item.rootUrl.toLowerCase();
      }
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

/**
 * Fetches a file:// URL either directly or via the extension background worker.
 */
async function fetchLocalUrl(url) {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok || res.status === 0) {
      return await res.text();
    }
  } catch {
    // Try background worker fallback below
  }
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const reply = await chrome.runtime.sendMessage({ type: 'FETCH_LOCAL_URL', url });
      if (reply?.ok && typeof reply.text === 'string') {
        return reply.text;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Builds a directory tree + image assetMap from a FileList (from <input webkitdirectory>).
 */
export function buildTreeFromFileList(fileList, existingAssetMap = null, currentFileUrl = '') {
  const files = Array.from(fileList || []);
  const assetMap = existingAssetMap || new Map();
  revokeAssetMap(assetMap);

  const rootUrl = inferFileRootUrl(files, currentFileUrl);
  const rootChildren = [];
  let rootName = 'Folder';

  for (const file of files) {
    const rawRel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const parts = rawRel.split('/').filter(Boolean);
    if (!parts.length) continue;

    // Skip heavy/hidden directories
    if (parts.slice(0, -1).some((seg) => SKIP_DIRS.has(seg))) continue;

    if (parts.length > 1 && rootName === 'Folder') {
      rootName = parts[0];
    }

    // Strip the top-level chosen folder name for clean relative paths
    const rel = parts.length > 1 ? parts.slice(1).join('/') : parts[0];

    if (isImageFileName(file.name)) {
      const url = URL.createObjectURL(file);
      assetMap.set(rel, url);
      assetMap.set(rawRel, url);
      if (!assetMap.has(file.name)) assetMap.set(file.name, url);
    } else if (isMarkdownFileName(file.name)) {
      let fileUrl = '';
      if (rootUrl) {
        const relEncoded = rel.split('/').map((s) => encodeURIComponent(s)).join('/');
        try {
          fileUrl = new URL(relEncoded, rootUrl).href;
        } catch {
          fileUrl = '';
        }
      }
      insertPath(rootChildren, rel, { file, url: fileUrl });
    }
  }

  const children = sortNodes(pruneEmptyDirs(rootChildren));
  return {
    rootName,
    rootUrl,
    sourceType: rootUrl ? 'saved-file-url' : 'filelist',
    handle: null,
    children,
    fileCount: countFiles(children),
    assetMap,
  };
}

/**
 * Builds a directory tree + image assetMap from a FileSystemDirectoryHandle.
 */
export async function buildTreeFromDirectoryHandle(dirHandle, existingAssetMap = null) {
  const assetMap = existingAssetMap || new Map();
  revokeAssetMap(assetMap);

  const rootChildren = [];
  const maxEntries = 2500;
  let seen = 0;

  async function walk(handle, prefix, targetChildren) {
    for await (const [name, entry] of handle.entries()) {
      if (seen >= maxEntries) return;
      seen++;
      if (entry.kind === 'directory') {
        if (SKIP_DIRS.has(name)) continue;
        const subChildren = [];
        const subPath = prefix ? `${prefix}/${name}` : name;
        await walk(entry, subPath, subChildren);
        if (subChildren.length > 0) {
          targetChildren.push({
            kind: 'dir',
            name,
            path: subPath,
            children: subChildren,
          });
        }
      } else if (entry.kind === 'file') {
        const rel = prefix ? `${prefix}/${name}` : name;
        if (isMarkdownFileName(name)) {
          targetChildren.push({
            kind: 'file',
            name,
            path: rel,
            handle: entry,
          });
        } else if (isImageFileName(name)) {
          try {
            const f = await entry.getFile();
            const url = URL.createObjectURL(f);
            assetMap.set(rel, url);
            if (!assetMap.has(name)) assetMap.set(name, url);
          } catch {
            // Skip unreadable image file
          }
        }
      }
    }
  }

  await walk(dirHandle, '', rootChildren);
  const children = sortNodes(rootChildren);
  return {
    rootName: dirHandle.name || 'Folder',
    sourceType: 'handle',
    handle: dirHandle,
    children,
    fileCount: countFiles(children),
    assetMap,
  };
}

const IDB_NAME = 'mdr-reader-db';
const IDB_STORE = 'handles';
const IDB_DIR_KEY = 'lastDirectory';

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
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
 * Checks read permission on a persisted directory handle without prompting,
 * or requests it inside a user gesture when `request` is true.
 */
export async function checkDirectoryPermission(dirHandle, request = false) {
  if (!dirHandle) return 'denied';
  const opts = { mode: 'read' };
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

/**
 * Parses Chrome's file:// directory listing HTML (`addRow(...)` calls).
 */
export function parseChromeDirHtml(html, dirUrl) {
  const entries = [];
  // Chrome outputs: <script>addRow("name","url",isDir,size,"sizeStr",date,"dateStr");</script>
  const regex = /addRow\("((?:\\.|[^"])*)","((?:\\.|[^"])*)",([01]),/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const rawName = match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    const rawUrl = match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    const isDir = match[3] === '1';
    if (!rawName || rawName === '.' || rawName === '..') continue;
    let resolvedUrl;
    try {
      resolvedUrl = new URL(rawUrl, dirUrl).href;
    } catch {
      continue;
    }
    // Chrome omits trailing "/" on directory rows; ensure it's present so nested URLs resolve inside it
    if (isDir && !resolvedUrl.endsWith('/')) {
      resolvedUrl += '/';
    }
    entries.push({ name: rawName, url: resolvedUrl, isDir });
  }
  return entries;
}

/**
 * Attempts to auto-read the parent directory listing on file:// pages.
 * Returns null gracefully if Chrome blocks directory fetch().
 */
export async function tryLoadFileDirectory(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith('file://')) return null;

  let dirUrl;
  try {
    dirUrl = new URL('./', fileUrl).href;
  } catch {
    return null;
  }

  let rootName = 'Folder';
  try {
    rootName = decodeURIComponent(
      dirUrl.replace(/\/+$/, '').split('/').pop() || 'Folder'
    );
  } catch {
    rootName = dirUrl.replace(/\/+$/, '').split('/').pop() || 'Folder';
  }

  const visited = new Set();
  const rootChildren = [];
  let maxDirs = 20;

  async function scanDir(url, prefix, targetChildren, depth) {
    if (depth > 3 || maxDirs <= 0 || visited.has(url)) return;
    visited.add(url);
    maxDirs--;

    const html = await fetchLocalUrl(url);
    if (!html || !html.includes('addRow(')) return;

    const entries = parseChromeDirHtml(html, url);
    for (const entry of entries) {
      if (entry.isDir) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        const subChildren = [];
        const subPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        await scanDir(entry.url, subPath, subChildren, depth + 1);
        if (subChildren.length > 0) {
          targetChildren.push({
            kind: 'dir',
            name: entry.name,
            path: subPath,
            url: entry.url,
            children: subChildren,
          });
        }
      } else if (isMarkdownFileName(entry.name)) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        targetChildren.push({
          kind: 'file',
          name: entry.name,
          path: rel,
          url: entry.url,
        });
      }
    }
  }

  await scanDir(dirUrl, '', rootChildren, 0);
  if (!rootChildren.length) return null;

  const children = sortNodes(rootChildren);
  return {
    rootName,
    sourceType: 'file-url',
    dirUrl,
    handle: null,
    children,
    fileCount: countFiles(children),
    assetMap: null,
  };
}

/**
 * Reads the Markdown text of a tree file node.
 * Returns null if a file:// URL could not be fetched (caller can navigate to node.url).
 */
export async function readTreeFile(node) {
  if (!node) return '';
  if (node.handle) {
    const file = await node.handle.getFile();
    return file.text();
  }
  if (node.file) {
    return node.file.text();
  }
  if (node.url) {
    const text = await fetchLocalUrl(node.url);
    return text;
  }
  return '';
}

/**
 * Resolves a relative assetMap subset for a file sitting inside a subfolder.
 * Keeps full relative paths AND adds paths relative to the file's directory so
 * `![img](./pic.png)` inside `notes/guide.md` matches `notes/pic.png` cleanly.
 */
export function scopedAssetMap(baseAssetMap, fileRelPath) {
  if (!baseAssetMap || !baseAssetMap.size) return baseAssetMap;
  const parts = String(fileRelPath || '').replace(/\\/g, '/').split('/');
  if (parts.length <= 1) return baseAssetMap;

  const fileDir = parts.slice(0, -1).join('/') + '/';
  const scoped = new Map(baseAssetMap);
  for (const [key, url] of baseAssetMap.entries()) {
    const norm = key.replace(/\\/g, '/');
    if (norm.startsWith(fileDir)) {
      scoped.set(norm.slice(fileDir.length), url);
    }
  }
  return scoped;
}
