import { SKIP_DIRS, isMarkdownFileName, isImageFileName, getImageMimeType } from './constants.js';
import { inferFileRootUrl, fetchLocalUrl } from './file-url.js';

export function createImageBlobUrl(file) {
  // Windows can report an empty or non-image MIME type (notably for .svg), which blocks <img> blob rendering.
  const mime = getImageMimeType(file?.name);
  if (mime && (!file.type || !file.type.startsWith('image/'))) {
    return URL.createObjectURL(new Blob([file], { type: mime }));
  }
  return URL.createObjectURL(file);
}

export function sortNodes(nodes) {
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

export function countFiles(nodes) {
  let total = 0;
  for (const n of nodes) {
    if (n.kind === 'file') total++;
    else if (n.children) total += countFiles(n.children);
  }
  return total;
}

export function serializeNodes(nodes, rootUrl) {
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
      const url = createImageBlobUrl(file);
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
export async function buildTreeFromDirectoryHandle(
  dirHandle,
  existingAssetMap = null,
  currentFileUrl = ''
) {
  const assetMap = existingAssetMap || new Map();
  revokeAssetMap(assetMap);

  const rootChildren = [];
  const allRelPaths = [];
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
        allRelPaths.push(rel);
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
            const url = createImageBlobUrl(f);
            assetMap.set(rel, url);
            if (dirHandle.name) assetMap.set(`${dirHandle.name}/${rel}`, url);
            if (!assetMap.has(name)) assetMap.set(name, url);
          } catch {
            // Skip unreadable image file
          }
        }
      }
    }
  }

  await walk(dirHandle, '', rootChildren);
  const rootUrl = inferFileRootUrl(allRelPaths, currentFileUrl, dirHandle.name || '');
  if (rootUrl) {
    const attachUrls = (nodes) => {
      for (const node of nodes) {
        if (node.kind === 'dir' && node.children) {
          attachUrls(node.children);
        } else if (node.kind === 'file') {
          const relEncoded = node.path.split('/').map((s) => encodeURIComponent(s)).join('/');
          try {
            node.url = new URL(relEncoded, rootUrl).href;
          } catch {
            // Ignore invalid URL
          }
        }
      }
    };
    attachUrls(rootChildren);
  }
  const children = sortNodes(rootChildren);
  return {
    rootName: dirHandle.name || 'Folder',
    rootUrl,
    sourceType: 'handle',
    handle: dirHandle,
    children,
    fileCount: countFiles(children),
    assetMap,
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
    return fetchLocalUrl(node.url);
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
