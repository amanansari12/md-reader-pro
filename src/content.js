import { createReaderApp } from './ui/app.js';
import {
  tryLoadFileDirectory,
  loadSavedFileDirectoryFor,
  saveFileDirectoryMeta,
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
  let lastText = rawMd;
  let reloadTimer = null;

  document.body.innerHTML = '';
  document.body.classList.add('mdr-active');

  const mount = document.createElement('div');
  document.body.appendChild(mount);

  const isLocalFile = location.protocol === 'file:';

  const startAutoReload = () => {
    stopAutoReload();
    if (!isLocalFile) return;
    reloadTimer = setInterval(async () => {
      try {
        const res = await fetch(`${location.href.split('#')[0]}?mdr_ts=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok && res.status !== 0) return;
        const fresh = await res.text();
        if (fresh !== lastText) {
          lastText = fresh;
          const scrollY = window.scrollY;
          await app.render(fresh, {
            title: fileName,
            baseUrl: location.href,
            skipHashScroll: true,
          });
          window.scrollTo({ top: scrollY });
        }
      } catch {
        // Ignore transient read errors while editors save atomically
      }
    }, 2000);
  };

  const stopAutoReload = () => {
    if (reloadTimer) {
      clearInterval(reloadTimer);
      reloadTimer = null;
    }
  };

  const app = createReaderApp(mount, {
    mode: 'content',
    title: fileName,
    baseUrl: location.href,
    showAutoReload: isLocalFile,
    onToggleAutoReload(active) {
      if (active) startAutoReload();
      else stopAutoReload();
    },
    onOpenFolder(reason) {
      if (reason === 'refresh' && isLocalFile) {
        return tryLoadFileDirectory(location.href);
      }
      return null;
    },
    onFileSelect(md, meta) {
      lastText = md;
      if (meta?.url) {
        app.setActiveFile(meta.url);
      }
    },
  });

  const settings = await app.init();
  await app.render(rawMd, {
    title: fileName,
    baseUrl: location.href,
    activeFileKey: location.href,
  });

  // Auto-restore saved file:// folder tree immediately (zero prompts across reloads!),
  // and silently scan sibling directory if allowed by Chrome.
  if (isLocalFile) {
    loadSavedFileDirectoryFor(location.href)
      .then((saved) => {
        if (saved) {
          app.setDirectory(saved, false);
        }
        return tryLoadFileDirectory(location.href);
      })
      .then((fresh) => {
        if (fresh) {
          fresh.rootUrl = fresh.dirUrl;
          saveFileDirectoryMeta(fresh);
          app.setDirectory(fresh, false);
        }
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
