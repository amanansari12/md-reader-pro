import { createReaderApp } from './ui/app.js';
import { createEditorController } from './ui/editor/index.js';
import {
  tryLoadFileDirectory,
  loadSavedFileDirectoryFor,
  saveFileDirectoryMeta,
  saveFileHandle,
  loadFileHandle,
} from './ui/directory.js';

/**
 * Checks whether the current page is a raw Markdown / plain-text document
 * rather than an HTML web application (like GitHub's rendered page view).
 */
function extractRawMarkdown() {
  // Never interfere if already initialized
  if (document.documentElement.dataset.mdrInjected) return null;

  const contentType = (document.contentType || '').toLowerCase();
  const isPlainType =
    contentType.startsWith('text/plain') ||
    contentType.startsWith('text/markdown') ||
    contentType.startsWith('text/x-markdown') ||
    contentType === '' ||
    location.protocol === 'file:';

  if (!isPlainType) return null;

  const body = document.body;
  if (!body) return null;

  // Chrome wraps raw text/markdown files in a single <pre> element inside <body>
  const nonEmptyChildren = Array.from(body.childNodes).filter(
    (node) => !(node.nodeType === Node.TEXT_NODE && !node.textContent.trim())
  );

  if (
    nonEmptyChildren.length === 1 &&
    nonEmptyChildren[0].nodeName === 'PRE'
  ) {
    return nonEmptyChildren[0].textContent || '';
  }

  // Fallback for some file:// responses where content is directly inside body text
  if (location.protocol === 'file:' && body.children.length === 0) {
    return body.textContent || '';
  }

  return null;
}

function getFileNameFromUrl() {
  try {
    const pathname = decodeURIComponent(location.pathname);
    const parts = pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || 'document.md';
  } catch {
    return 'document.md';
  }
}

async function boot() {
  // Check if auto-rendering is enabled
  let enabled = true;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(['enabled']);
      if (res.enabled === false) enabled = false;
    }
  } catch {
    // Default true
  }
  if (!enabled) return;

  const rawMd = extractRawMarkdown();
  if (rawMd === null) return;

  document.documentElement.dataset.mdrInjected = '1';
  document.documentElement.classList.add('mdr-active');

  // Ensure viewport meta exists for responsive layout
  if (!document.querySelector('meta[name="viewport"]')) {
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1.0';
    (document.head || document.documentElement).appendChild(meta);
  }

  const fileName = getFileNameFromUrl();
  let currentUrl = location.href;
  let currentTitle = fileName;
  let currentFileHandle = null;
  let reloadMs = 2000;
  let lastText = rawMd;
  let reloadTimer = null;
  const cleanFileKey = (url) => String(url || '').split('#')[0];

  document.body.innerHTML = '';
  document.body.classList.add('mdr-active');

  const mount = document.createElement('div');
  document.body.appendChild(mount);

  const isLocalFile = location.protocol === 'file:';

  const buildReloadUrl = (base) => {
    const clean = base.split('#')[0];
    try {
      const url = new URL(clean);
      url.searchParams.set('mdr_ts', String(Date.now()));
      return url.href;
    } catch {
      const sep = clean.includes('?') ? '&' : '?';
      return `${clean}${sep}mdr_ts=${Date.now()}`;
    }
  };

  const startAutoReload = () => {
    stopAutoReload();
    if (!isLocalFile) return;
    reloadTimer = setInterval(async () => {
      if (editor.isDirty()) return; // Never overwrite active unsaved edits
      try {
        const res = await fetch(buildReloadUrl(currentUrl), {
          cache: 'no-store',
        });
        if (!res.ok && res.status !== 0) return;
        const fresh = await res.text();
        if (fresh !== lastText) {
          lastText = fresh;
          editor.setDocument(fresh, { title: currentTitle });
          const scrollY = window.scrollY;
          await app.render(fresh, {
            title: currentTitle,
            baseUrl: currentUrl,
            activeFileKey: currentUrl,
            skipHashScroll: true,
          });
          window.scrollTo({ top: scrollY });
        }
      } catch {
        // Ignore transient read errors while editors save atomically
      }
    }, reloadMs);
  };

  const stopAutoReload = () => {
    if (reloadTimer) {
      clearInterval(reloadTimer);
      reloadTimer = null;
    }
  };

  const editor = createEditorController({
    getInitialMarkdown: () => lastText,
    getTitle: () => currentTitle,
    getHandle: () => currentFileHandle,
    onChange(md) {
      app.render(md, {
        title: currentTitle,
        baseUrl: currentUrl,
        activeFileKey: currentUrl,
        skipHashScroll: true,
      });
    },
    async onSaved({ content, name, handle }) {
      lastText = content;
      if (name) {
        currentTitle = name;
        app.setTitle(name);
      }
      if (handle) {
        currentFileHandle = handle;
        await saveFileHandle(cleanFileKey(currentUrl), handle);
      }
    },
    onClose() {
      app.setEditorActive(false);
    },
  });

  const app = createReaderApp(mount, {
    mode: 'content',
    title: fileName,
    baseUrl: location.href,
    showAutoReload: isLocalFile,
    onToggleAutoReload(active) {
      if (active) startAutoReload();
      else stopAutoReload();
    },
    onToggleEditor(pane) {
      return editor.toggle(pane);
    },
    onBeforeFileSelect() {
      if (!editor.isDirty()) return true;
      return window.confirm('You have unsaved changes. Discard and switch files?');
    },
    onOpenFolder(reason, currentDir) {
      if (reason === 'refresh' && isLocalFile) {
        return tryLoadFileDirectory(currentDir?.rootUrl || currentUrl);
      }
      return null;
    },
    async onFileSelect(md, meta) {
      lastText = md;
      if (meta?.url) {
        currentUrl = meta.url;
        currentTitle = meta.name || currentTitle;
        app.setActiveFile(meta.url);
      }
      currentFileHandle = meta?.handle || (await loadFileHandle(cleanFileKey(currentUrl)));
      editor.setDocument(md, { title: currentTitle, handle: currentFileHandle });
    },
  });

  const settings = await app.init();
  if (typeof settings.autoReloadMs === 'number' && settings.autoReloadMs >= 500) {
    reloadMs = settings.autoReloadMs;
  }
  await app.render(rawMd, {
    title: fileName,
    baseUrl: location.href,
    activeFileKey: location.href,
  });

  // Auto-restore saved file:// folder tree immediately (zero prompts across reloads!),
  // and restore any previously linked writable file handle for direct Ctrl+S saving.
  if (isLocalFile) {
    loadFileHandle(cleanFileKey(currentUrl))
      .then((savedHandle) => {
        if (savedHandle) {
          currentFileHandle = savedHandle;
          editor.setDocument(lastText, { title: currentTitle, handle: savedHandle });
        }
      })
      .catch(() => {});

    const safeLower = (url) => {
      try {
        return decodeURIComponent(url).toLowerCase();
      } catch {
        return String(url || '').toLowerCase();
      }
    };
    let savedDir = null;
    loadSavedFileDirectoryFor(location.href)
      .then((saved) => {
        savedDir = saved;
        if (saved) {
          app.setDirectory(saved, false);
        }
        return tryLoadFileDirectory(saved?.rootUrl || location.href);
      })
      .then((fresh) => {
        if (!fresh) return;
        fresh.rootUrl = fresh.dirUrl;
        if (
          savedDir?.rootUrl &&
          safeLower(fresh.rootUrl).startsWith(safeLower(savedDir.rootUrl)) &&
          safeLower(fresh.rootUrl).length > safeLower(savedDir.rootUrl).length
        ) {
          return;
        }
        saveFileDirectoryMeta(fresh);
        app.setDirectory(fresh, false);
      })
      .catch(() => {});
  }

  if (settings.autoReload && isLocalFile) {
    startAutoReload();
  }

  // Allow popup to toggle extension off/on
  try {
    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === 'local' && changes.enabled && changes.enabled.newValue === false) {
        stopAutoReload();
        location.reload();
      }
    });
  } catch {
    // Ignore
  }
}

boot();
