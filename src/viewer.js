import { createReaderApp } from './ui/app.js';
import { createEditorController } from './ui/editor/index.js';
import { pickMarkdownFileWithHandle } from './ui/editor/file-io.js';
import { SAMPLE_MARKDOWN } from './renderer/sample.js';
import {
  buildTreeFromFileList,
  buildTreeFromDirectoryHandle,
  saveDirectoryHandle,
  isMarkdownFileName,
  isImageFileName,
  createImageBlobUrl,
  revokeAssetMap,
  SKIP_DIRS,
} from './ui/directory.js';

const mount = document.getElementById('app');
const fileInput = document.getElementById('file-input');
const dropOverlay = document.getElementById('drop-overlay');

let currentMarkdown = SAMPLE_MARKDOWN;
let currentTitle = 'Showcase.md';
let currentFileHandle = null;
let currentAssetBasePath = '';
let assetMap = new Map();
let pendingRequestedFile = new URLSearchParams(location.search).get('file') || '';
let openedFromQuery = false;
let reloadMs = 1000;
let reloadTimer = null;
let autoReloadActive = false;
let isPolling = false;
let lastFileSig = '';

async function checkForUpdates(force = false) {
  if (!autoReloadActive || !currentFileHandle || isPolling || editor.isDirty()) return;
  isPolling = true;
  try {
    const file = await currentFileHandle.getFile();
    const sig = `${file.lastModified}:${file.size}`;
    if (!force && sig === lastFileSig) return;
    lastFileSig = sig;
    const fresh = await file.text();
    if (fresh !== currentMarkdown) {
      currentMarkdown = fresh;
      editor.setDocument(fresh, { title: currentTitle, handle: currentFileHandle });
      const scrollY = window.scrollY;
      await app.render(currentMarkdown, {
        title: currentTitle,
        assetMap,
        assetBasePath: currentAssetBasePath,
        baseUrl: '',
        skipHashScroll: true,
      });
      window.scrollTo({ top: scrollY });
    }
  } catch {
    // Ignore transient read errors while editors save atomically
  } finally {
    isPolling = false;
  }
}

function startAutoReload() {
  stopAutoReload();
  autoReloadActive = true;
  reloadTimer = setInterval(() => checkForUpdates(false), reloadMs);
}

function stopAutoReload() {
  autoReloadActive = false;
  if (reloadTimer) {
    clearInterval(reloadTimer);
    reloadTimer = null;
  }
}

window.addEventListener('focus', () => {
  if (autoReloadActive) checkForUpdates(true);
});
document.addEventListener('visibilitychange', () => {
  if (autoReloadActive && document.visibilityState === 'visible') checkForUpdates(true);
});

function setViewerFileQuery(relPath) {
  try {
    const url = new URL(location.href);
    if (relPath) {
      url.searchParams.set('file', relPath);
      url.hash = '';
    } else {
      url.searchParams.delete('file');
    }
    history.replaceState(null, '', url.href);
  } catch {
    // Ignore history errors
  }
}

function isMarkdownFile(file) {
  return isMarkdownFileName(file.name) || /\.txt$/i.test(file.name);
}

function isImageFile(file) {
  return file.type.startsWith('image/') || isImageFileName(file.name);
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const mdFiles = files.filter(isMarkdownFile);
  const imgFiles = files.filter(isImageFile);

  if (imgFiles.length > 0) {
    // Keep existing assets if only adding images, otherwise reset when loading a new md file
    if (mdFiles.length > 0) revokeAssetMap(assetMap);
    for (const img of imgFiles) {
      const rel = (img.webkitRelativePath || img.name).replace(/\\/g, '/');
      const url = createImageBlobUrl(img);
      assetMap.set(rel, url);
      assetMap.set(img.name, url);
      // Also store path without top-level folder when dropping a folder
      const slashIdx = rel.indexOf('/');
      if (slashIdx >= 0) {
        assetMap.set(rel.slice(slashIdx + 1), url);
      }
    }
  }

  if (mdFiles.length > 0) {
    const mdFile = mdFiles[0];
    currentMarkdown = await mdFile.text();
    currentTitle = mdFile.name;
    currentFileHandle = null;
    lastFileSig = '';
    currentAssetBasePath = '';
    pendingRequestedFile = '';
    setViewerFileQuery('');
    editor.setDocument(currentMarkdown, { title: currentTitle, handle: null });
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      assetBasePath: currentAssetBasePath,
      baseUrl: '',
      skipHashScroll: true,
    });
  } else if (imgFiles.length > 0) {
    // Re-render current doc with newly dropped images
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      assetBasePath: currentAssetBasePath,
      baseUrl: '',
      skipHashScroll: true,
    });
  }
}

const editor = createEditorController({
  getInitialMarkdown: () => currentMarkdown,
  getTitle: () => currentTitle,
  getHandle: () => currentFileHandle,
  onChange(md) {
    currentMarkdown = md;
    app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      assetBasePath: currentAssetBasePath,
      baseUrl: '',
      skipHashScroll: true,
    });
  },
  onSaved({ content, name, handle }) {
    currentMarkdown = content;
    lastFileSig = '';
    if (name) {
      currentTitle = name;
      app.setTitle(name);
    }
    if (handle) currentFileHandle = handle;
  },
  onClose() {
    app.setEditorActive(false);
  },
});

const app = createReaderApp(mount, {
  mode: 'viewer',
  title: currentTitle,
  showAutoReload: true,
  onToggleAutoReload(active) {
    if (active) startAutoReload();
    else stopAutoReload();
  },
  async onOpenFile() {
    if (editor.isDirty() && !window.confirm('You have unsaved changes. Discard and open another file?')) {
      return;
    }
    const picked = await pickMarkdownFileWithHandle();
    if (picked?.supported) {
      if (picked.cancelled) return;
      currentMarkdown = picked.text;
      currentTitle = picked.name;
      currentFileHandle = picked.handle;
      lastFileSig = '';
      currentAssetBasePath = '';
      pendingRequestedFile = '';
      setViewerFileQuery('');
      editor.setDocument(currentMarkdown, { title: currentTitle, handle: currentFileHandle });
      await app.render(currentMarkdown, {
        title: currentTitle,
        assetMap,
        assetBasePath: currentAssetBasePath,
        baseUrl: '',
        skipHashScroll: true,
      });
      return;
    }
    fileInput.value = '';
    fileInput.click();
  },
  onToggleEditor(pane) {
    return editor.toggle(pane);
  },
  onBeforeFileSelect() {
    if (!editor.isDirty()) return true;
    return window.confirm('You have unsaved changes. Discard and switch files?');
  },
  onFileSelect(md, meta) {
    currentMarkdown = md;
    currentTitle = meta.name || currentTitle;
    currentFileHandle = meta.handle || null;
    lastFileSig = '';
    currentAssetBasePath = meta.path || '';
    if (meta.assetMap) assetMap = meta.assetMap;
    if (meta.path) {
      pendingRequestedFile = '';
      setViewerFileQuery(meta.path);
    }
    editor.setDocument(md, { title: currentTitle, handle: currentFileHandle });
  },
  async onDirectoryReady() {
    if (!pendingRequestedFile) return;
    const target = pendingRequestedFile;
    pendingRequestedFile = '';
    openedFromQuery = await app.openFileByPath(target, { scrollTop: false });
  },
});

fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
});

// Recursively read dropped folders (supports local images in subfolders!)
async function readEntryFiles(entry, prefix = '', state = { seen: 0, max: 2500 }) {
  if (state.seen >= state.max) return [];
  if (entry.isFile) {
    state.seen++;
    return new Promise((resolve) => {
      entry.file(
        (file) => {
          Object.defineProperty(file, 'webkitRelativePath', {
            value: prefix ? `${prefix}/${file.name}` : file.name,
            configurable: true,
          });
          resolve([file]);
        },
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    if (SKIP_DIRS.has(entry.name)) return [];
    const reader = entry.createReader();
    const collected = [];
    const readBatch = () =>
      new Promise((resolve) => {
        reader.readEntries(
          async (entries) => {
            if (!entries.length || state.seen >= state.max) {
              resolve(collected);
              return;
            }
            for (const child of entries) {
              if (state.seen >= state.max) break;
              const sub = await readEntryFiles(
                child,
                prefix ? `${prefix}/${entry.name}` : entry.name,
                state
              );
              collected.push(...sub);
            }
            resolve(await readBatch());
          },
          () => resolve(collected)
        );
      });
    return readBatch();
  }
  return [];
}

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;

  const items = Array.from(e.dataTransfer?.items || []);
  // Snapshot FileSystemEntry objects synchronously before any await clears DataTransfer
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);

  // Prefer File System Access handles on drag-and-drop so Ctrl+S saves directly back to disk
  // with zero Explorer dialog!
  const handlePromises = items
    .filter((item) => item.kind === 'file' && typeof item.getAsFileSystemHandle === 'function')
    .map((item) => item.getAsFileSystemHandle().catch(() => null));

  if (handlePromises.length > 0) {
    const handles = (await Promise.all(handlePromises)).filter(Boolean);
    const hasFiles = handles.some((h) => h.kind === 'file');
    const hasDirs = handles.some((h) => h.kind === 'directory');
    const dirHandle = !hasFiles ? handles.find((h) => h.kind === 'directory') : null;
    if (dirHandle) {
      try {
        await saveDirectoryHandle(dirHandle);
        const dir = await buildTreeFromDirectoryHandle(dirHandle, assetMap);
        await app.setDirectory(dir, true);
        const findFirstMd = (nodes) => {
          for (const n of nodes || []) {
            if (n.kind === 'file') return n;
            const found = findFirstMd(n.children);
            if (found) return found;
          }
          return null;
        };
        const firstNode = findFirstMd(dir.children);
        if (firstNode) {
          await app.openFileByPath(firstNode.path, { scrollTop: false });
        }
        return;
      } catch {
        // Fall through to legacy webkitGetAsEntry path below
      }
    }

    const mdFileHandle = !hasDirs
      ? handles.find(
          (h) => h.kind === 'file' && (isMarkdownFileName(h.name) || /\.txt$/i.test(h.name))
        )
      : null;
    if (mdFileHandle) {
      try {
        const imgHandles = handles.filter((h) => h.kind === 'file' && isImageFileName(h.name));
        if (imgHandles.length > 0) {
          revokeAssetMap(assetMap);
          for (const ih of imgHandles) {
            const img = await ih.getFile();
            const url = createImageBlobUrl(img);
            assetMap.set(img.name, url);
          }
        }
        const mdFile = await mdFileHandle.getFile();
        currentMarkdown = await mdFile.text();
        currentTitle = mdFile.name;
        currentFileHandle = mdFileHandle;
        lastFileSig = `${mdFile.lastModified}:${mdFile.size}`;
        currentAssetBasePath = '';
        pendingRequestedFile = '';
        setViewerFileQuery('');
        editor.setDocument(currentMarkdown, { title: currentTitle, handle: currentFileHandle });
        await app.render(currentMarkdown, {
          title: currentTitle,
          assetMap,
          assetBasePath: currentAssetBasePath,
          baseUrl: '',
          skipHashScroll: true,
        });
        return;
      } catch {
        // Fall through to handleFiles below
      }
    }
  }

  if (entries.length > 0 && entries.some((en) => en.isDirectory)) {
    const allFiles = [];
    const walkState = { seen: 0, max: 2500 };
    for (const entry of entries) {
      allFiles.push(...(await readEntryFiles(entry, '', walkState)));
    }
    const dir = buildTreeFromFileList(allFiles, assetMap);
    await app.setDirectory(dir, true);
    const mdFile = allFiles.find((f) => isMarkdownFileName(f.name)) || allFiles.find(isMarkdownFile);
    if (mdFile) {
      const rel = (mdFile.webkitRelativePath || mdFile.name).replace(/\\/g, '/');
      const parts = rel.split('/').filter(Boolean);
      const relTrimmed = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
      currentMarkdown = await mdFile.text();
      currentTitle = mdFile.name;
      currentFileHandle = null;
      lastFileSig = '';
      currentAssetBasePath = relTrimmed;
      pendingRequestedFile = '';
      setViewerFileQuery(relTrimmed);
      editor.setDocument(currentMarkdown, { title: currentTitle, handle: null });
      await app.render(currentMarkdown, {
        title: currentTitle,
        assetMap: dir.assetMap,
        assetBasePath: currentAssetBasePath,
        baseUrl: '',
        activeFileKey: relTrimmed,
        skipHashScroll: true,
      });
    }
  } else {
    await handleFiles(e.dataTransfer?.files);
  }
});

// Boot viewer
(async () => {
  const settings = await app.init();
  if (typeof settings.autoReloadMs === 'number' && settings.autoReloadMs >= 500) {
    reloadMs = settings.autoReloadMs;
  }
  // Silently restore previously granted folder handle (no prompt if already granted).
  // If ?file=... is present (e.g. duplicated or refreshed tab), onDirectoryReady opens it.
  await app.restoreSavedDirectory();
  if (!openedFromQuery) {
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      baseUrl: '',
    });
  }
  if (settings.autoReload) {
    startAutoReload();
  }
})();
