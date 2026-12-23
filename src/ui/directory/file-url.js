import { SKIP_DIRS, isMarkdownFileName } from './constants.js';
import { safeDecodeURIComponent } from '../../shared/text.js';

/**
 * Given a FileList or relative path list and the currently open file:// URL,
 * attempts to infer the exact file:// root directory URL by matching the
 * folder name and relative path suffix.
 */
export function inferFileRootUrl(files, currentFileUrl, rootDirName = '') {
  if (!currentFileUrl || !currentFileUrl.startsWith('file://')) return '';
  let decodedPath;
  try {
    decodedPath = safeDecodeURIComponent(new URL(currentFileUrl).pathname)
      .replace(/\\/g, '/')
      .toLowerCase();
  } catch {
    return '';
  }

  const explicitRoot = String(rootDirName || '').trim().toLowerCase();
  for (const file of files) {
    const isString = typeof file === 'string';
    const rawRel = (isString ? file : file?.webkitRelativePath || file?.name || '').replace(/\\/g, '/');
    const parts = rawRel.split('/').filter(Boolean);
    if (!parts.length) continue;

    const hasTopDir = !isString && parts.length > 1;
    const dirName = explicitRoot || (hasTopDir ? parts[0].toLowerCase() : '');
    const rel = hasTopDir ? parts.slice(1).join('/') : parts.join('/');
    const relLower = rel.toLowerCase();
    // Require folder-name match when known so sibling folders sharing a filename
    // (e.g. a/README.md vs b/README.md) never produce a false rootUrl.
    const suffix = dirName && !/^[a-z]:$/i.test(dirName)
      ? `/${dirName}/${relLower}`
      : `/${relLower}`;

    if (decodedPath.endsWith(suffix)) {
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

/**
 * Fetches a file:// URL either directly or via the extension background worker.
 */
export async function fetchLocalUrl(url) {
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

function sortFileUrlNodes(nodes) {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  for (const node of nodes) {
    if (node.kind === 'dir' && node.children) sortFileUrlNodes(node.children);
  }
  return nodes;
}

function countFileUrlNodes(nodes) {
  let total = 0;
  for (const n of nodes) {
    if (n.kind === 'file') total++;
    else if (n.children) total += countFileUrlNodes(n.children);
  }
  return total;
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
    rootName = decodeURIComponent(dirUrl.replace(/\/+$/, '').split('/').pop() || 'Folder');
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

  const children = sortFileUrlNodes(rootChildren);
  return {
    rootName,
    sourceType: 'file-url',
    dirUrl,
    handle: null,
    children,
    fileCount: countFileUrlNodes(children),
    assetMap: null,
  };
}
