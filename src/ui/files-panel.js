import {
  buildTreeFromFileList,
  buildTreeFromDirectoryHandle,
  readTreeFile,
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearDirectoryHandle,
  checkDirectoryPermission,
  saveFileDirectoryMeta,
  removeSavedFileDirectory,
} from './directory.js';
import { escapeHtml, safeDecodeURIComponent } from '../shared/text.js';
import { ICONS } from './icons.js';

function filterTreeNodes(nodes, q) {
  if (!q) return nodes;
  const filtered = [];
  for (const node of nodes) {
    if (node.kind === 'file') {
      if (node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) {
        filtered.push(node);
      }
    } else {
      const children = filterTreeNodes(node.children || [], q);
      if (children.length > 0) {
        filtered.push({ ...node, children });
      }
    }
  }
  return filtered;
}

function findFileNodeByPath(nodes, targetPath) {
  const normTarget = String(targetPath || '').replace(/\\/g, '/').toLowerCase();
  for (const node of nodes || []) {
    if (node.kind === 'file') {
      if (String(node.path || '').replace(/\\/g, '/').toLowerCase() === normTarget) {
        return node;
      }
    } else if (node.children?.length) {
      const found = findFileNodeByPath(node.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

export function createFilesPanelController({
  mode,
  initialActiveFileKey,
  filesRootEl,
  fileTreeEl,
  openDirBtn,
  clearDirBtn,
  refreshDirBtn,
  dirInputEl,
  getSearchQuery,
  getCurrentBaseUrl,
  onOpenFolder,
  onFileSelect,
  onBeforeFileSelect,
  onDirectoryReady,
  onSwitchToFilesTab,
  onRenderDoc,
  isFilesTabActive,
}) {
  let dirState = null; // { rootName, sourceType, handle, dirUrl, children, fileCount, assetMap }
  let pendingHandle = null; // Saved FileSystemDirectoryHandle waiting for one-click reconnect
  let activeFileKey = initialActiveFileKey || '';
  const expandedDirs = new Set();

  function canRefreshDir() {
    return (
      dirState?.sourceType === 'handle' ||
      (Boolean(onOpenFolder) &&
        (dirState?.sourceType === 'file-url' || dirState?.sourceType === 'saved-file-url'))
    );
  }

  function render(query = '') {
    if (!dirState || !dirState.children || !dirState.children.length) {
      filesRootEl.textContent = dirState?.rootName || pendingHandle?.name || 'No folder open';
      filesRootEl.title = dirState?.rootName || pendingHandle?.name || 'No folder open';
      refreshDirBtn.hidden = !canRefreshDir();
      clearDirBtn.hidden = !(dirState || pendingHandle);

      if (!dirState && pendingHandle) {
        fileTreeEl.innerHTML = `<div class="mdr-files-empty">
          ${ICONS.folderLg}
          <p>Previously opened folder:<br/><strong>${escapeHtml(pendingHandle.name)}</strong></p>
          <button type="button" class="mdr-btn mdr-files-cta" data-action="reconnect-dir">Allow &amp; Reconnect</button>
          <button type="button" class="mdr-files-link-btn" data-action="empty-open-dir">Choose another folder</button>
          <span class="mdr-files-hint">Choose "Allow on every visit" in Chrome to skip this prompt next time.</span>
        </div>`;
        return;
      }

      const viewerHint =
        mode !== 'viewer'
          ? '<span class="mdr-files-hint">For saved folder access without prompts, use the extension Viewer tab.</span>'
          : '';

      fileTreeEl.innerHTML = dirState
        ? '<div class="mdr-files-empty"><p>No Markdown files found in this folder.</p><button type="button" class="mdr-btn" data-action="empty-open-dir">Choose Another Folder</button></div>'
        : `<div class="mdr-files-empty">${ICONS.folderLg}<p>Open a folder to browse and switch between <code>.md</code> files directly from this tab.</p><button type="button" class="mdr-btn mdr-files-cta" data-action="empty-open-dir">Open Folder</button>${viewerHint}</div>`;
      return;
    }

    filesRootEl.textContent = `${dirState.rootName} (${dirState.fileCount})`;
    filesRootEl.title = dirState.rootName;
    refreshDirBtn.hidden = !canRefreshDir();
    clearDirBtn.hidden = false;

    const q = query.trim().toLowerCase();
    const visibleNodes = filterTreeNodes(dirState.children, q);
    const frag = document.createDocumentFragment();

    const buildNodes = (nodes, depth) => {
      for (const node of nodes) {
        if (node.kind === 'dir') {
          const isExpanded = Boolean(q) || expandedDirs.has(node.path);
          const row = document.createElement('button');
          row.type = 'button';
          row.className = `mdr-tree-item mdr-tree-dir${isExpanded ? ' is-open' : ''}`;
          row.style.paddingLeft = `${8 + depth * 14}px`;
          row.title = node.path;
          row.innerHTML = `<span class="mdr-tree-chevron" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>${ICONS.folderSm}<span class="mdr-tree-label">${escapeHtml(node.name)}</span>`;
          row.addEventListener('click', () => {
            if (expandedDirs.has(node.path)) expandedDirs.delete(node.path);
            else expandedDirs.add(node.path);
            render(getSearchQuery());
          });
          frag.appendChild(row);

          if (isExpanded && node.children?.length) {
            buildNodes(node.children, depth + 1);
          }
        } else {
          const key = node.url || node.path;
          const isActive =
            key === activeFileKey ||
            (activeFileKey &&
              node.url &&
              safeDecodeURIComponent(node.url) === safeDecodeURIComponent(activeFileKey));
          const row = document.createElement('button');
          row.type = 'button';
          row.className = `mdr-tree-item mdr-tree-file${isActive ? ' is-active' : ''}`;
          row.style.paddingLeft = `${22 + depth * 14}px`;
          row.title = node.path;
          row.innerHTML = `${ICONS.fileSm}<span class="mdr-tree-label">${escapeHtml(node.name)}</span>`;
          row.addEventListener('click', () => openTreeNode(node));
          frag.appendChild(row);
        }
      }
    };

    buildNodes(visibleNodes, 0);
    fileTreeEl.innerHTML = '';
    if (!frag.childNodes.length) {
      fileTreeEl.innerHTML = '<div class="mdr-toc-empty">No matching files</div>';
    } else {
      fileTreeEl.appendChild(frag);
    }
  }

  function expandAncestorsForActiveFile(nodes, parentPaths = []) {
    if (!activeFileKey || !Array.isArray(nodes)) return false;
    const activeDecoded = safeDecodeURIComponent(activeFileKey);
    for (const node of nodes) {
      if (node.kind === 'file') {
        const key = node.url || node.path;
        if (
          key === activeFileKey ||
          (node.url && safeDecodeURIComponent(node.url) === activeDecoded)
        ) {
          parentPaths.forEach((p) => expandedDirs.add(p));
          return true;
        }
      } else if (node.children?.length) {
        if (expandAncestorsForActiveFile(node.children, [...parentPaths, node.path])) {
          return true;
        }
      }
    }
    return false;
  }

  async function openTreeNode(node, { scrollTop = true } = {}) {
    if (!node) return false;
    const key = node.url || node.path;

    if (onBeforeFileSelect && !onBeforeFileSelect(node)) {
      return false;
    }

    // In content mode on file:// pages, navigate natively so the browser URL bar,
    // Duplicate Tab, Refresh, Back/Forward, and auto-reload all stay on the new file.
    if (mode === 'content' && node.url && node.url.startsWith('file://')) {
      const currentClean = location.href.split('#')[0];
      if (safeDecodeURIComponent(node.url) === safeDecodeURIComponent(currentClean)) {
        if (scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
        return true;
      }
      location.href = node.url;
      return true;
    }

    try {
      const md = await readTreeFile(node);
      // If Chrome blocked fetching a saved file:// URL in-place, navigate directly
      if (md === null && node.url) {
        location.href = node.url;
        return true;
      }
      activeFileKey = key;
      const nextBaseUrl = node.url || getCurrentBaseUrl();
      const nextAssetMap = dirState?.assetMap || null;
      await onRenderDoc(md || '', {
        title: node.name,
        baseUrl: nextBaseUrl,
        assetMap: nextAssetMap,
        assetBasePath: node.path || '',
        skipHashScroll: true,
      });
      onFileSelect?.(md || '', {
        name: node.name,
        path: node.path,
        url: node.url || '',
        assetMap: nextAssetMap,
        handle: node.handle || null,
      });
      render(getSearchQuery());
      if (scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    } catch (err) {
      if (node.url && node.url.startsWith('file://')) {
        location.href = node.url;
        return true;
      }
      console.error('Failed to open file from sidebar:', err);
      return false;
    }
  }

  async function applyDirectory(nextDir, switchToFilesTab = true) {
    dirState = nextDir;
    if (nextDir) pendingHandle = null;
    // Auto-expand top-level folders when tree is small, and always reveal the active file
    if (nextDir?.children && nextDir.children.length <= 12) {
      nextDir.children.forEach((n) => {
        if (n.kind === 'dir') expandedDirs.add(n.path);
      });
    }
    if (nextDir?.children) {
      expandAncestorsForActiveFile(nextDir.children);
    }
    if (switchToFilesTab) {
      onSwitchToFilesTab();
    } else {
      render(getSearchQuery());
    }
    if (nextDir) {
      await onDirectoryReady?.(nextDir);
    }
  }

  async function restoreSavedDirectory() {
    if (typeof window.showDirectoryPicker !== 'function' || !window.isSecureContext) {
      return false;
    }
    const saved = await loadDirectoryHandle();
    if (!saved) return false;

    const perm = await checkDirectoryPermission(saved, false);
    if (perm === 'granted') {
      try {
        const currentUrl = location.protocol === 'file:' ? location.href : '';
        const nextDir = await buildTreeFromDirectoryHandle(saved, dirState?.assetMap || null, currentUrl);
        await applyDirectory(nextDir, false);
        return true;
      } catch {
        // Folder moved/deleted — clear stale handle
        await clearDirectoryHandle();
        return false;
      }
    }

    if (perm === 'prompt') {
      pendingHandle = saved;
      render(getSearchQuery());
      return true;
    }

    return false;
  }

  async function reconnectSavedDirectory() {
    if (!pendingHandle) return;
    let perm = await checkDirectoryPermission(pendingHandle, true, 'readwrite');
    if (perm !== 'granted') {
      perm = await checkDirectoryPermission(pendingHandle, true, 'read');
    }
    if (perm === 'granted') {
      try {
        const currentUrl = location.protocol === 'file:' ? location.href : '';
        const nextDir = await buildTreeFromDirectoryHandle(pendingHandle, dirState?.assetMap || null, currentUrl);
        if (nextDir.rootUrl) {
          nextDir.manual = true;
          await saveFileDirectoryMeta(nextDir);
        }
        await applyDirectory(nextDir, true);
      } catch {
        pendingHandle = null;
        await clearDirectoryHandle();
        render(getSearchQuery());
      }
    }
  }

  async function openFolderPicker() {
    // Prefer File System Access API when available on secure context (viewer.html)
    if (typeof window.showDirectoryPicker === 'function' && window.isSecureContext) {
      try {
        // Request readwrite upfront so edited files save directly without reopening Explorer.
        // Passing `id` lets Chrome remember the last folder path in the picker.
        const handle = await window.showDirectoryPicker({
          id: 'md-reader-folder',
          mode: 'readwrite',
        });
        await saveDirectoryHandle(handle);
        const currentUrl = location.protocol === 'file:' ? location.href : '';
        const nextDir = await buildTreeFromDirectoryHandle(handle, dirState?.assetMap || null, currentUrl);
        if (nextDir.rootUrl) {
          nextDir.manual = true;
          await saveFileDirectoryMeta(nextDir);
        }
        await applyDirectory(nextDir, true);
        return;
      } catch (err) {
        // User cancelled picker
        if (err?.name === 'AbortError') return;
        // Otherwise fall back to <input webkitdirectory>
      }
    }
    dirInputEl.value = '';
    dirInputEl.click();
  }

  async function refreshDirectory() {
    if (!dirState) return;
    if (dirState.sourceType === 'handle' && dirState.handle) {
      const currentUrl = dirState.rootUrl || (location.protocol === 'file:' ? location.href : '');
      const nextDir = await buildTreeFromDirectoryHandle(dirState.handle, dirState.assetMap, currentUrl);
      if (nextDir.rootUrl && dirState.manual) {
        nextDir.manual = true;
        await saveFileDirectoryMeta(nextDir);
      }
      await applyDirectory(nextDir, false);
    } else if (
      (dirState.sourceType === 'file-url' || dirState.sourceType === 'saved-file-url') &&
      onOpenFolder
    ) {
      const nextDir = await onOpenFolder('refresh', dirState);
      if (nextDir) {
        if (!nextDir.rootUrl && nextDir.dirUrl) nextDir.rootUrl = nextDir.dirUrl;
        if (dirState.manual) {
          nextDir.manual = true;
          if (nextDir.rootUrl) await saveFileDirectoryMeta(nextDir);
        }
        await applyDirectory(nextDir, false);
      }
    }
  }

  async function openFileByPath(relPath, opts = {}) {
    if (!dirState?.children || !relPath) return false;
    const node = findFileNodeByPath(dirState.children, relPath);
    if (!node) return false;
    activeFileKey = node.url || node.path;
    expandAncestorsForActiveFile(dirState.children);
    return openTreeNode(node, opts);
  }

  function setActiveFile(key) {
    activeFileKey = key || '';
    if (isFilesTabActive()) render(getSearchQuery());
  }

  openDirBtn.addEventListener('click', () => openFolderPicker());
  clearDirBtn.addEventListener('click', async () => {
    if (dirState?.rootUrl) await removeSavedFileDirectory(dirState.rootUrl);
    if (dirState?.handle || pendingHandle) await clearDirectoryHandle();
    dirState = null;
    pendingHandle = null;
    expandedDirs.clear();
    render('');
  });
  refreshDirBtn.addEventListener('click', () => refreshDirectory());
  fileTreeEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="empty-open-dir"]')) {
      openFolderPicker();
    } else if (e.target.closest('[data-action="reconnect-dir"]')) {
      reconnectSavedDirectory();
    }
  });
  dirInputEl.addEventListener('change', async (e) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    const currentUrl = location.protocol === 'file:' ? location.href : '';
    const nextDir = buildTreeFromFileList(files, dirState?.assetMap || null, currentUrl);
    if (nextDir.rootUrl) {
      nextDir.manual = true;
      await saveFileDirectoryMeta(nextDir);
    }
    await applyDirectory(nextDir, true);
  });

  // Initial empty state
  render('');

  return {
    render,
    applyDirectory,
    openFolderPicker,
    openFileByPath,
    restoreSavedDirectory,
    setActiveFile,
  };
}
