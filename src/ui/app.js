import { renderInto, rethemeVisuals, getBlockSource } from '../renderer/index.js';
import {
  extractTableData,
  renderTableChart,
  parseNumericCell,
} from '../renderer/charts.js';
import {
  buildTreeFromFileList,
  buildTreeFromDirectoryHandle,
  readTreeFile,
  scopedAssetMap,
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearDirectoryHandle,
  checkDirectoryPermission,
  saveFileDirectoryMeta,
  loadSavedFileDirectoryFor,
  removeSavedFileDirectory,
} from './directory.js';
import faviconDataUri from '../generated/favicon.js';

const CHART_TYPES = [
  { id: 'bar', label: 'Bar' },
  { id: 'horizontalBar', label: 'H-Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Pie' },
  { id: 'doughnut', label: 'Doughnut' },
  { id: 'radar', label: 'Radar' },
];

function safeDecodeURIComponent(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return String(str ?? '');
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvCell(text) {
  const s = String(text ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function tableToCsv(table) {
  const lines = [];
  const head = Array.from(table.querySelectorAll('thead th')).map((th) =>
    csvCell(th.textContent)
  );
  if (head.length) lines.push(head.join(','));
  table.querySelectorAll('tbody tr').forEach((tr) => {
    const row = Array.from(tr.querySelectorAll('td, th')).map((td) =>
      csvCell(td.textContent)
    );
    lines.push(row.join(','));
  });
  return lines.join('\n');
}

async function copyText(text, btn, tempLabel = 'Copied!') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (btn) {
    const orig = btn.textContent;
    btn.textContent = tempLabel;
    btn.classList.add('is-copied');
    setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove('is-copied');
    }, 1400);
  }
}

export async function loadSettings() {
  const defaults = {
    theme: 'dark',
    width: 'standard',
    tocOpen: true,
    sidebarTab: 'toc',
    autoReload: false,
    autoReloadMs: 2000,
  };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const stored = await chrome.storage.local.get(Object.keys(defaults));
      return { ...defaults, ...stored };
    }
  } catch {
    // Fallback
  }
  try {
    const raw = localStorage.getItem('mdr-settings');
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    // Ignore
  }
  return defaults;
}

export async function saveSettings(partial) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set(partial);
      return;
    }
  } catch {
    // Fallback
  }
  try {
    const cur = await loadSettings();
    localStorage.setItem('mdr-settings', JSON.stringify({ ...cur, ...partial }));
  } catch {
    // Ignore
  }
}

export function resolveIsDark(themePref) {
  if (themePref === 'dark') return true;
  if (themePref === 'light') return false;
  return (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function ensureFavicon() {
  if (typeof document === 'undefined') return;
  const head = document.head || document.documentElement;
  if (!head) return;

  // Remove any stale favicons so Chrome consistently renders the extension logo
  head.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"]').forEach((el) => {
    if (!el.dataset.mdrFavicon) el.remove();
  });

  if (head.querySelector('link[data-mdr-favicon="inline"]')) return;

  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/png';
  link.sizes = '32x32';
  link.href = faviconDataUri;
  link.dataset.mdrFavicon = 'inline';
  head.appendChild(link);
}

/**
 * Sets up the complete MD Reader Pro shell UI around a container.
 */
export function createReaderApp(rootEl, options = {}) {
  const {
    mode = 'content', // 'content' | 'viewer'
    title = 'Markdown Document',
    onOpenFile = null,
    onToggleEditor = null,
    onToggleAutoReload = null,
    onFileSelect = null,
    onOpenFolder = null,
    onDirectoryReady = null,
    showAutoReload = false,
  } = options;

  let currentMarkdown = '';
  let currentBaseUrl = options.baseUrl || '';
  let currentAssetMap = options.assetMap || null;
  let currentHeadings = [];
  let settings = {
    theme: 'dark',
    width: 'standard',
    tocOpen: true,
    autoReload: false,
    autoReloadMs: 2000,
  };
  let renderSeq = 0;
  let showRaw = false;
  let activeChartPanels = []; // Track open table charts for theme re-render
  let tocHeadingEls = [];
  let tocLinkMap = new Map();
  let activeTocId = null;
  let tocClickLockId = null;
  let isTocProgrammaticScroll = false;
  let tocScrollEndTimer = null;
  let tocMarkerOffset = 40;
  let tocSpyRaf = 0;
  let searchOpen = false;
  let searchHits = [];
  let searchHitsCapped = false;
  let fallbackMarks = [];
  let activeHitIdx = -1;
  let lastSearchQuery = '';
  let searchDebounce = null;
  const SEARCH_HIT_HIGHLIGHT = 'mdr-search-hit';
  const SEARCH_CURRENT_HIGHLIGHT = 'mdr-search-current';
  const SEARCH_SKIP_SELECTOR =
    'script, style, svg, canvas, .katex, .mdr-diagram-toolbar, .mdr-code-header, .mdr-table-toolbar, .mdr-table-chart-panel, .mdr-heading-anchor';
  const MAX_SEARCH_HITS = 5000;
  const MAX_HIGHLIGHT_RANGES = 1000;
  const MAX_FALLBACK_MARKS = 500;
  const supportsCustomHighlight =
    typeof CSS !== 'undefined' &&
    typeof CSS.highlights !== 'undefined' &&
    typeof Highlight === 'function';
  let sidebarTab = 'toc'; // 'toc' | 'files'
  let dirState = null; // { rootName, sourceType, handle, dirUrl, children, fileCount, assetMap }
  let pendingHandle = null; // Saved FileSystemDirectoryHandle waiting for one-click reconnect
  let activeFileKey = options.baseUrl || '';
  const expandedDirs = new Set();

  ensureFavicon();
  document.documentElement.classList.add('mdr-active');
  document.body?.classList.add('mdr-active');

  rootEl.classList.add('mdr-root');
  rootEl.innerHTML = `
    <div class="mdr-float-left">
      <button type="button" class="mdr-float-btn" data-ui="toggle-toc" title="Toggle Sidebar (T)" aria-label="Toggle Sidebar">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3.5" width="18" height="17" rx="4.2"/><line x1="8.25" y1="8.25" x2="8.25" y2="15.75"/></svg>
      </button>
    </div>
    <div class="mdr-float-right">
      <div class="mdr-menu-anchor">
        <button type="button" class="mdr-float-btn" data-ui="toggle-menu" title="Options" aria-label="Options" aria-haspopup="menu" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="12" cy="18.5" r="1.75"/></svg>
        </button>
        <div class="mdr-menu-dropdown" data-ui="menu-dropdown" role="menu" hidden>
          <div class="mdr-menu-header">
            <img class="mdr-brand-logo" src="${faviconDataUri}" alt="" width="20" height="20" />
            <div class="mdr-menu-header-text">
              <span class="mdr-doc-title" data-ui="doc-title">${escapeHtml(title)}</span>
              <span class="mdr-stats" data-ui="doc-stats"></span>
            </div>
          </div>
          <div class="mdr-menu-divider"></div>
          ${mode === 'viewer' ? `<button type="button" class="mdr-menu-item" data-ui="open-file" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span>Open file</span></span></button>` : ''}
          ${mode === 'viewer' ? `<button type="button" class="mdr-menu-item" data-ui="toggle-editor" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg><span>Split editor</span></span><span class="mdr-menu-kbd">E</span></button>` : ''}
          ${showAutoReload ? `<button type="button" class="mdr-menu-item" data-ui="toggle-reload" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg><span>Auto-reload</span></span><span class="mdr-menu-badge" data-ui="reload-value">Off</span></button>` : ''}
          <button type="button" class="mdr-menu-item" data-ui="toggle-raw" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg><span>Raw markdown</span></span><span class="mdr-menu-kbd">R</span></button>
          <button type="button" class="mdr-menu-item" data-ui="cycle-width" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg><span>Reading width</span></span><span class="mdr-menu-badge" data-ui="width-value">Standard</span></button>
          <button type="button" class="mdr-menu-item" data-ui="toggle-theme" role="menuitem"><span class="mdr-menu-item-left"><span class="mdr-menu-theme-icon" data-ui="theme-icon"></span><span>Theme</span></span><span class="mdr-menu-badge" data-ui="theme-value">Mica Dark</span></button>
          <div class="mdr-menu-divider"></div>
          <button type="button" class="mdr-menu-item" data-ui="print" role="menuitem"><span class="mdr-menu-item-left"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg><span>Print / Export PDF</span></span></button>
        </div>
      </div>
    </div>

    <div class="mdr-workspace">
      <aside class="mdr-toc" data-ui="toc" aria-label="Sidebar">
        <div class="mdr-toc-header">
          <div class="mdr-sidebar-tabs" role="tablist" aria-label="Sidebar view">
            <button type="button" class="mdr-sidebar-tab is-active" data-ui="tab-toc" role="tab" aria-selected="true">Contents</button>
            <button type="button" class="mdr-sidebar-tab" data-ui="tab-files" role="tab" aria-selected="false">Files</button>
          </div>
          <button type="button" class="mdr-toc-search-btn" data-ui="toggle-search" title="Search headings, files & document (/)" aria-label="Search">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>
          </button>
        </div>
        <div class="mdr-toc-search-box" data-ui="search-box" hidden>
          <div class="mdr-search-input-wrap">
            <svg class="mdr-search-inline-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>
            <input type="text" class="mdr-search-input" data-ui="search-input" placeholder="Search document..." autocomplete="off" spellcheck="false" />
            <button type="button" class="mdr-search-clear" data-ui="search-clear" title="Clear search (Esc)" aria-label="Clear search" hidden>&times;</button>
          </div>
          <div class="mdr-search-meta" data-ui="search-meta" hidden>
            <span class="mdr-search-count" data-ui="search-count">0 matches</span>
            <div class="mdr-search-nav">
              <button type="button" class="mdr-search-nav-btn" data-ui="search-prev" title="Previous match (Shift+Enter)" aria-label="Previous match">↑</button>
              <button type="button" class="mdr-search-nav-btn" data-ui="search-next" title="Next match (Enter)" aria-label="Next match">↓</button>
            </div>
          </div>
        </div>
        <nav class="mdr-toc-list" data-ui="toc-list"></nav>
        <div class="mdr-files-pane" data-ui="files-pane" hidden>
          <div class="mdr-files-toolbar">
            <span class="mdr-files-root" data-ui="files-root" title="No folder open">No folder open</span>
            <div class="mdr-files-actions">
              <button type="button" class="mdr-files-icon-btn" data-ui="refresh-dir" title="Refresh folder" aria-label="Refresh folder" hidden>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
              </button>
              <button type="button" class="mdr-files-icon-btn" data-ui="open-dir" title="Open folder" aria-label="Open folder">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>
              </button>
              <button type="button" class="mdr-files-icon-btn" data-ui="clear-dir" title="Forget saved folder" aria-label="Forget saved folder" hidden>
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
          <div class="mdr-file-tree" data-ui="file-tree"></div>
          <input type="file" data-ui="dir-input" webkitdirectory directory multiple hidden />
        </div>
      </aside>
      <div class="mdr-split-pane" data-ui="editor-pane" hidden></div>
      <main class="mdr-main" data-ui="main">
        <article class="mdr-article" data-ui="article"></article>
        <pre class="mdr-raw-view" data-ui="raw-view" hidden><code></code></pre>
      </main>
    </div>

    <div class="mdr-lightbox" data-ui="lightbox" hidden role="dialog" aria-modal="true" aria-label="Media preview">
      <button type="button" class="mdr-lightbox-close" data-ui="lightbox-close" aria-label="Close preview">&times;</button>
      <div class="mdr-lightbox-body" data-ui="lightbox-body"></div>
      <div class="mdr-lightbox-caption" data-ui="lightbox-caption"></div>
    </div>

    <div class="mdr-vscroll is-hidden" data-ui="vscroll" role="scrollbar" aria-orientation="vertical" aria-label="Document scrollbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="mdr-vscroll-track" data-ui="vscroll-track">
        <div class="mdr-vscroll-ticks" data-ui="vscroll-ticks"></div>
        <div class="mdr-vscroll-thumb" data-ui="vscroll-thumb"></div>
      </div>
      <div class="mdr-vscroll-tip" data-ui="vscroll-tip" hidden></div>
    </div>

    <button type="button" class="mdr-scroll-top" data-ui="scroll-top" title="Scroll to top" aria-label="Scroll to top">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
    </button>

    <div class="mdr-progress" data-ui="progress"></div>
  `;

  const el = (name) => rootEl.querySelector(`[data-ui="${name}"]`);
  const articleEl = el('article');
  const rawViewEl = el('raw-view');
  const rawCodeEl = rawViewEl.querySelector('code');
  const tocEl = el('toc');
  const tocListEl = el('toc-list');
  const tabTocBtn = el('tab-toc');
  const tabFilesBtn = el('tab-files');
  const filesPane = el('files-pane');
  const filesRootEl = el('files-root');
  const fileTreeEl = el('file-tree');
  const openDirBtn = el('open-dir');
  const clearDirBtn = el('clear-dir');
  const refreshDirBtn = el('refresh-dir');
  const dirInputEl = el('dir-input');
  const searchToggleBtn = el('toggle-search');
  const searchBox = el('search-box');
  const searchInput = el('search-input');
  const searchClearBtn = el('search-clear');
  const searchMeta = el('search-meta');
  const searchCountEl = el('search-count');
  const searchPrevBtn = el('search-prev');
  const searchNextBtn = el('search-next');
  const docTitleEl = el('doc-title');
  const docStatsEl = el('doc-stats');
  const menuBtn = el('toggle-menu');
  const menuDropdown = el('menu-dropdown');
  const themeBtn = el('toggle-theme');
  const themeIconEl = el('theme-icon');
  const themeValueEl = el('theme-value');
  const widthBtn = el('cycle-width');
  const widthValueEl = el('width-value');
  const rawBtn = el('toggle-raw');
  const reloadBtn = el('toggle-reload');
  const reloadValueEl = el('reload-value');
  const editorPane = el('editor-pane');
  const lightbox = el('lightbox');
  const lightboxBody = el('lightbox-body');
  const lightboxCaption = el('lightbox-caption');
  const vscrollEl = el('vscroll');
  const vscrollTrack = el('vscroll-track');
  const vscrollTicks = el('vscroll-ticks');
  const vscrollThumb = el('vscroll-thumb');
  const vscrollTip = el('vscroll-tip');
  const scrollTopBtn = el('scroll-top');
  const progressBar = el('progress');

  function applyTheme() {
    const isDark = resolveIsDark(settings.theme);
    rootEl.setAttribute('data-mdr-theme', isDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-mdr-theme', isDark ? 'dark' : 'light');

    const icons = {
      light:
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',
      dark:
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
      system:
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    };
    const labels = { dark: 'Mica Dark', light: 'Light', system: 'System' };
    if (themeIconEl) themeIconEl.innerHTML = icons[settings.theme] || icons.system;
    if (themeValueEl) themeValueEl.textContent = labels[settings.theme] || 'System';
    return isDark;
  }

  function applyWidth() {
    rootEl.setAttribute('data-mdr-width', settings.width);
    const labels = { standard: 'Standard', wide: 'Wide', full: 'Full' };
    if (widthValueEl) widthValueEl.textContent = labels[settings.width] || 'Standard';
  }

  function closeMenu() {
    menuDropdown.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.classList.remove('is-active');
  }

  function toggleMenu() {
    const willOpen = menuDropdown.hidden;
    menuDropdown.hidden = !willOpen;
    menuBtn.setAttribute('aria-expanded', String(willOpen));
    menuBtn.classList.toggle('is-active', willOpen);
  }

  function applyTocVisibility() {
    const hasHeadings = currentHeadings.length > 0;
    const hasContent = hasHeadings || sidebarTab === 'files' || searchOpen;
    const open = settings.tocOpen && hasContent;
    tocEl.classList.toggle('is-open', open);
    rootEl.classList.toggle('mdr-has-toc', open);
  }

  function setSidebarTab(tab, persist = true) {
    sidebarTab = tab === 'files' ? 'files' : 'toc';
    const isFiles = sidebarTab === 'files';
    tabTocBtn.classList.toggle('is-active', !isFiles);
    tabTocBtn.setAttribute('aria-selected', String(!isFiles));
    tabFilesBtn.classList.toggle('is-active', isFiles);
    tabFilesBtn.setAttribute('aria-selected', String(isFiles));
    tocListEl.hidden = isFiles;
    filesPane.hidden = !isFiles;
    searchInput.placeholder = isFiles ? 'Filter files...' : 'Search document...';
    if (isFiles) {
      clearSearchHighlights();
      lastSearchQuery = '';
      searchMeta.hidden = true;
      renderFileTree(searchInput.value);
    } else if (searchOpen) {
      runDocumentSearch(searchInput.value, { autoScroll: false });
    } else {
      filterTocByQuery('');
    }
    applyTocVisibility();
    if (persist) {
      settings.sidebarTab = sidebarTab;
      saveSettings({ sidebarTab });
    }
  }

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

  function canRefreshDir() {
    return (
      dirState?.sourceType === 'handle' ||
      (Boolean(onOpenFolder) &&
        (dirState?.sourceType === 'file-url' || dirState?.sourceType === 'saved-file-url'))
    );
  }

  function renderFileTree(query = '') {
    if (!dirState || !dirState.children || !dirState.children.length) {
      filesRootEl.textContent = dirState?.rootName || pendingHandle?.name || 'No folder open';
      filesRootEl.title = dirState?.rootName || pendingHandle?.name || 'No folder open';
      refreshDirBtn.hidden = !canRefreshDir();
      clearDirBtn.hidden = !(dirState || pendingHandle);

      if (!dirState && pendingHandle) {
        fileTreeEl.innerHTML = `<div class="mdr-files-empty">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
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
        : `<div class="mdr-files-empty"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><p>Open a folder to browse and switch between <code>.md</code> files directly from this tab.</p><button type="button" class="mdr-btn mdr-files-cta" data-action="empty-open-dir">Open Folder</button>${viewerHint}</div>`;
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
          row.innerHTML = `<span class="mdr-tree-chevron" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span><svg class="mdr-tree-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span class="mdr-tree-label">${escapeHtml(node.name)}</span>`;
          row.addEventListener('click', () => {
            if (expandedDirs.has(node.path)) expandedDirs.delete(node.path);
            else expandedDirs.add(node.path);
            renderFileTree(searchInput.value);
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
          row.innerHTML = `<svg class="mdr-tree-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><span class="mdr-tree-label">${escapeHtml(node.name)}</span>`;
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
      const nextBaseUrl = node.url || currentBaseUrl;
      const nextAssetMap = dirState?.assetMap
        ? scopedAssetMap(dirState.assetMap, node.path)
        : null;
      await renderDoc(md || '', {
        title: node.name,
        baseUrl: nextBaseUrl,
        assetMap: nextAssetMap,
        skipHashScroll: true,
      });
      onFileSelect?.(md || '', {
        name: node.name,
        path: node.path,
        url: node.url || '',
        assetMap: nextAssetMap,
      });
      renderFileTree(searchInput.value);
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
      setSidebarTab('files');
    } else {
      renderFileTree(searchInput.value);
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
        const nextDir = await buildTreeFromDirectoryHandle(saved, dirState?.assetMap || null);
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
      renderFileTree(searchInput.value);
      return true;
    }

    return false;
  }

  async function reconnectSavedDirectory() {
    if (!pendingHandle) return;
    const perm = await checkDirectoryPermission(pendingHandle, true);
    if (perm === 'granted') {
      try {
        const nextDir = await buildTreeFromDirectoryHandle(pendingHandle, dirState?.assetMap || null);
        await applyDirectory(nextDir, true);
      } catch {
        pendingHandle = null;
        await clearDirectoryHandle();
        renderFileTree(searchInput.value);
      }
    }
  }

  async function openFolderPicker() {
    // Prefer File System Access API when available on secure context (viewer.html)
    if (typeof window.showDirectoryPicker === 'function' && window.isSecureContext) {
      try {
        // Passing `id` lets Chrome remember the last folder path in the picker
        const handle = await window.showDirectoryPicker({
          id: 'md-reader-folder',
          mode: 'read',
        });
        await saveDirectoryHandle(handle);
        const nextDir = await buildTreeFromDirectoryHandle(handle, dirState?.assetMap || null);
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
      const nextDir = await buildTreeFromDirectoryHandle(dirState.handle, dirState.assetMap);
      await applyDirectory(nextDir, false);
    } else if ((dirState.sourceType === 'file-url' || dirState.sourceType === 'saved-file-url') && onOpenFolder) {
      const nextDir = await onOpenFolder('refresh', dirState);
      if (nextDir) {
        if (!nextDir.rootUrl && nextDir.dirUrl) nextDir.rootUrl = nextDir.dirUrl;
        if (nextDir.rootUrl) await saveFileDirectoryMeta(nextDir);
        await applyDirectory(nextDir, false);
      }
    }
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function findMatchOffsets(text, lower, trimmed, lowerQuery, maxRemaining) {
    const offsets = [];
    if (maxRemaining <= 0) return offsets;
    const qLen = trimmed.length;

    if (lower.length === text.length && lowerQuery.length === qLen) {
      let start = 0;
      let matchIdx = lower.indexOf(lowerQuery, start);
      while (matchIdx !== -1 && offsets.length < maxRemaining) {
        offsets.push([matchIdx, matchIdx + qLen]);
        start = matchIdx + qLen;
        matchIdx = lower.indexOf(lowerQuery, start);
      }
      return offsets;
    }

    // Rare Unicode case-folding fallback where lowercased length differs from UTF-16 length
    const re = new RegExp(escapeRegExp(trimmed), 'gi');
    let match;
    while ((match = re.exec(text)) !== null && offsets.length < maxRemaining) {
      if (!match[0].length) {
        re.lastIndex++;
        continue;
      }
      offsets.push([match.index, match.index + match[0].length]);
    }
    return offsets;
  }

  function clearSearchHighlights() {
    if (supportsCustomHighlight) {
      CSS.highlights.delete(SEARCH_HIT_HIGHLIGHT);
      CSS.highlights.delete(SEARCH_CURRENT_HIGHLIGHT);
    }
    if (fallbackMarks.length > 0) {
      const parents = new Set();
      for (let i = 0; i < fallbackMarks.length; i++) {
        const mark = fallbackMarks[i];
        const parent = mark.parentNode;
        if (!parent) continue;
        parents.add(parent);
        parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      }
      for (const parent of parents) {
        parent.normalize();
      }
      fallbackMarks = [];
    }
    searchHits = [];
    searchHitsCapped = false;
    activeHitIdx = -1;
  }

  function filterTocByQuery(query) {
    const q = query.trim().toLowerCase();
    const links = tocListEl.querySelectorAll('.mdr-toc-link');
    links.forEach((link) => {
      const text = (link.getAttribute('data-search-text') || link.textContent || '').toLowerCase();
      link.hidden = Boolean(q && !text.includes(q));
    });
  }

  function formatMatchCount(activeIndex, total, capped) {
    const suffix = capped ? '+' : '';
    if (!total) return '0 matches';
    return `${(activeIndex + 1).toLocaleString()} / ${total.toLocaleString()}${suffix}`;
  }

  function scrollRangeIntoView(range) {
    if (!range?.startContainer?.isConnected) return;
    const rect = range.getBoundingClientRect();
    releaseTocLock();
    if (rect.width === 0 && rect.height === 0) {
      range.startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // Skip scrolling if the match is already comfortably visible
    if (rect.top >= 80 && rect.bottom <= window.innerHeight - 40) return;
    const targetTop =
      (window.scrollY || document.documentElement.scrollTop) +
      rect.top -
      Math.max(80, window.innerHeight * 0.35);
    window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }

  function createHitRange(hit) {
    if (!hit?.node?.isConnected) return null;
    const len = hit.node.nodeValue?.length ?? 0;
    if (hit.start < 0 || hit.end > len || hit.start >= hit.end) return null;
    const range = document.createRange();
    range.setStart(hit.node, hit.start);
    range.setEnd(hit.node, hit.end);
    return range;
  }

  function setActiveHit(index, shouldScroll = true) {
    if (!searchHits.length) {
      activeHitIdx = -1;
      searchCountEl.textContent = '0 matches';
      return;
    }

    const nextIdx = ((index % searchHits.length) + searchHits.length) % searchHits.length;

    if (supportsCustomHighlight) {
      activeHitIdx = nextIdx;
      const hit = searchHits[activeHitIdx];
      const range = hit.range || createHitRange(hit);
      if (range) {
        const currentHighlight = new Highlight();
        currentHighlight.priority = 1;
        currentHighlight.add(range);
        CSS.highlights.set(SEARCH_CURRENT_HIGHLIGHT, currentHighlight);
        if (shouldScroll) scrollRangeIntoView(range);
      }
      searchCountEl.textContent = formatMatchCount(activeHitIdx, searchHits.length, searchHitsCapped);
      return;
    }

    if (activeHitIdx >= 0 && searchHits[activeHitIdx]) {
      searchHits[activeHitIdx].classList.remove('is-current');
    }
    activeHitIdx = nextIdx;
    const hit = searchHits[activeHitIdx];
    hit.classList.add('is-current');
    searchCountEl.textContent = formatMatchCount(activeHitIdx, searchHits.length, searchHitsCapped);
    if (shouldScroll) {
      releaseTocLock();
      hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function collectSearchTextNodes(root) {
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.hidden || node.matches(SEARCH_SKIP_SELECTOR)) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          if (!node.nodeValue || !node.nodeValue.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }
    return nodes;
  }

  function runDocumentSearch(query, { autoScroll = true } = {}) {
    clearTimeout(searchDebounce);
    searchDebounce = null;
    clearSearchHighlights();
    lastSearchQuery = query;

    const trimmed = query.trim();
    searchClearBtn.hidden = !query;

    if (sidebarTab === 'files') {
      searchMeta.hidden = true;
      renderFileTree(trimmed);
      return;
    }

    filterTocByQuery(trimmed);

    if (!trimmed) {
      searchMeta.hidden = true;
      return;
    }

    searchMeta.hidden = false;
    const lowerQuery = trimmed.toLowerCase();
    const textNodes = collectSearchTextNodes(articleEl);

    if (supportsCustomHighlight) {
      const allHighlight = new Highlight();
      allHighlight.priority = 0;
      let highlightedCount = 0;

      for (let i = 0; i < textNodes.length; i++) {
        const node = textNodes[i];
        const text = node.nodeValue;
        const lower = text.toLowerCase();
        if (!lower.includes(lowerQuery)) continue;

        const remaining = MAX_SEARCH_HITS - searchHits.length;
        if (remaining <= 0) {
          searchHitsCapped = true;
          break;
        }

        const offsets = findMatchOffsets(text, lower, trimmed, lowerQuery, remaining + 1);
        for (let j = 0; j < offsets.length; j++) {
          if (searchHits.length >= MAX_SEARCH_HITS) {
            searchHitsCapped = true;
            break;
          }
          const [start, end] = offsets[j];
          const hit = { node, start, end, range: null };
          if (highlightedCount < MAX_HIGHLIGHT_RANGES) {
            const range = document.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            hit.range = range;
            allHighlight.add(range);
            highlightedCount++;
          }
          searchHits.push(hit);
        }
        if (searchHitsCapped) break;
      }

      if (highlightedCount > 0) {
        CSS.highlights.set(SEARCH_HIT_HIGHLIGHT, allHighlight);
      }
    } else {
      for (let i = 0; i < textNodes.length; i++) {
        const node = textNodes[i];
        const text = node.nodeValue;
        const lower = text.toLowerCase();
        if (!lower.includes(lowerQuery)) continue;

        const remaining = MAX_FALLBACK_MARKS - searchHits.length;
        if (remaining <= 0) {
          searchHitsCapped = true;
          break;
        }

        const offsets = findMatchOffsets(text, lower, trimmed, lowerQuery, remaining + 1);
        if (!offsets.length) continue;

        const frag = document.createDocumentFragment();
        let cursor = 0;
        for (let j = 0; j < offsets.length; j++) {
          if (searchHits.length >= MAX_FALLBACK_MARKS) {
            searchHitsCapped = true;
            break;
          }
          const [start, end] = offsets[j];
          if (start > cursor) {
            frag.appendChild(document.createTextNode(text.slice(cursor, start)));
          }
          const mark = document.createElement('mark');
          mark.className = 'mdr-search-hit';
          mark.textContent = text.slice(start, end);
          frag.appendChild(mark);
          searchHits.push(mark);
          fallbackMarks.push(mark);
          cursor = end;
        }
        if (cursor < text.length) {
          frag.appendChild(document.createTextNode(text.slice(cursor)));
        }
        node.parentNode?.replaceChild(frag, node);
        if (searchHitsCapped) break;
      }
    }

    if (searchHits.length > 0) {
      setActiveHit(0, autoScroll && !showRaw);
    } else {
      searchCountEl.textContent = '0 matches';
    }
  }

  function openSearch(focusInput = true) {
    searchOpen = true;
    searchBox.hidden = false;
    searchToggleBtn.classList.add('is-active');
    if (!settings.tocOpen) {
      settings.tocOpen = true;
    }
    applyTocVisibility();
    if (focusInput) {
      requestAnimationFrame(() => {
        searchInput.focus();
        searchInput.select();
      });
    }
  }

  function closeSearch() {
    clearTimeout(searchDebounce);
    searchDebounce = null;
    lastSearchQuery = '';
    searchOpen = false;
    searchBox.hidden = true;
    searchToggleBtn.classList.remove('is-active');
    searchInput.value = '';
    searchClearBtn.hidden = true;
    searchMeta.hidden = true;
    clearSearchHighlights();
    filterTocByQuery('');
    if (sidebarTab === 'files') {
      renderFileTree('');
    }
    applyTocVisibility();
  }

  function updateStats(md) {
    const words = md.trim() ? md.trim().split(/\s+/).length : 0;
    const mins = Math.max(1, Math.round(words / 220));
    docStatsEl.textContent = words ? `${words.toLocaleString()} words · ${mins} min read` : '';
  }

  function releaseTocLock() {
    clearTimeout(tocScrollEndTimer);
    tocScrollEndTimer = null;
    isTocProgrammaticScroll = false;
    tocClickLockId = null;
  }

  function setActiveTocLink(id) {
    if (!id || id === activeTocId) return;
    activeTocId = id;
    let activeLink = null;
    tocLinkMap.forEach((a, key) => {
      const isMatch = key === id;
      a.classList.toggle('is-active', isMatch);
      if (isMatch) activeLink = a;
    });
    if (activeLink && !tocListEl.hidden) {
      const listRect = tocListEl.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      if (listRect.height > 0) {
        if (linkRect.top < listRect.top + 8) {
          tocListEl.scrollTop += linkRect.top - listRect.top - 16;
        } else if (linkRect.bottom > listRect.bottom - 8) {
          tocListEl.scrollTop += linkRect.bottom - listRect.bottom + 16;
        }
      }
    }
  }

  function findActiveHeadingId() {
    if (!tocHeadingEls.length || showRaw) return null;
    const marker = tocMarkerOffset;
    let lo = 0;
    let hi = tocHeadingEls.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tocHeadingEls[mid].getBoundingClientRect().top <= marker) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best >= 0 ? tocHeadingEls[best].id : tocHeadingEls[0].id;
  }

  function updateActiveHeading() {
    if (tocClickLockId) {
      setActiveTocLink(tocClickLockId);
      return;
    }
    const id = findActiveHeadingId();
    if (id) setActiveTocLink(id);
  }

  function scheduleScrollSpyUpdate() {
    if (tocSpyRaf) return;
    tocSpyRaf = requestAnimationFrame(() => {
      tocSpyRaf = 0;
      updateActiveHeading();
    });
  }

  function scrollToHeading(target, id, behavior = 'smooth') {
    if (!target || !id) return;
    tocClickLockId = id;
    isTocProgrammaticScroll = true;
    clearTimeout(tocScrollEndTimer);
    tocScrollEndTimer = setTimeout(() => {
      isTocProgrammaticScroll = false;
      tocScrollEndTimer = null;
    }, 180);
    setActiveTocLink(id);
    target.scrollIntoView({ behavior, block: 'start' });
    history.replaceState(null, '', `#${encodeURIComponent(id)}`);
  }

  /**
   * Clones sanitized heading contents for display inside TOC links or tooltips,
   * removing anchor links and duplicate IDs and unwrapping nested <a> tags.
   */
  function cloneHeadingContent(headingEl) {
    const frag = document.createDocumentFragment();
    if (!headingEl) return { frag, hasMath: false, visibleText: '' };

    const clone = headingEl.cloneNode(true);
    clone.querySelectorAll('.mdr-heading-anchor').forEach((n) => n.remove());
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    // Unwrap nested links so we never nest <a> inside <a class="mdr-toc-link">
    clone.querySelectorAll('a').forEach((a) => {
      while (a.firstChild) a.parentNode.insertBefore(a.firstChild, a);
      a.remove();
    });

    const hasMath = Boolean(clone.querySelector('.katex, .mdr-math-inline, .mdr-math-inline-display, .mdr-math-error'));
    const textClone = clone.cloneNode(true);
    textClone.querySelectorAll('.katex-mathml').forEach((n) => n.remove());
    const visibleText = (textClone.textContent || '').replace(/\s+/g, ' ').trim();

    while (clone.firstChild) frag.appendChild(clone.firstChild);
    return { frag, hasMath, visibleText };
  }

  function buildToc(headings) {
    currentHeadings = headings;
    releaseTocLock();
    activeTocId = null;
    if (!headings.length) {
      tocHeadingEls = [];
      tocLinkMap = new Map();
      tocListEl.innerHTML = '<div class="mdr-toc-empty">No headings found</div>';
      applyTocVisibility();
      return;
    }
    const minDepth = Math.min(...headings.map((h) => h.depth));
    const headingElMap = new Map();
    articleEl
      .querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
      .forEach((el) => headingElMap.set(el.id, el));

    const frag = document.createDocumentFragment();
    for (const h of headings) {
      const level = Math.max(0, Math.min(4, h.depth - minDepth));
      const a = document.createElement('a');
      a.className = `mdr-toc-link mdr-toc-l${level}`;
      a.href = `#${h.id}`;
      a.setAttribute('data-target', h.id);
      a.title = h.text;

      const sourceEl = headingElMap.get(h.id);
      if (sourceEl) {
        const { frag: content, hasMath, visibleText } = cloneHeadingContent(sourceEl);
        if (hasMath) a.classList.add('has-math');
        a.appendChild(content);
        const searchParts = [h.text];
        if (visibleText && visibleText.toLowerCase() !== h.text.toLowerCase()) {
          searchParts.push(visibleText);
        }
        a.setAttribute('data-search-text', searchParts.join(' '));
      } else {
        a.textContent = h.text;
        a.setAttribute('data-search-text', h.text);
      }

      frag.appendChild(a);
    }

    tocListEl.innerHTML = '';
    tocListEl.appendChild(frag);
    applyTocVisibility();
    setupScrollSpy();
  }

  function setupScrollSpy() {
    tocHeadingEls = Array.from(
      articleEl.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
    );
    tocLinkMap = new Map();
    tocListEl.querySelectorAll('.mdr-toc-link').forEach((a) => {
      tocLinkMap.set(a.getAttribute('data-target'), a);
    });
    if (!tocHeadingEls.length) return;

    const scrollMarginTop = parseFloat(getComputedStyle(tocHeadingEls[0]).scrollMarginTop) || 20;
    tocMarkerOffset = scrollMarginTop + 20;
    updateActiveHeading();
  }

  function enhanceTables() {
    activeChartPanels = [];
    const cards = articleEl.querySelectorAll('.mdr-table-card');
    cards.forEach((card) => {
      const table = card.querySelector('table.mdr-table');
      if (!table) return;
      const metaEl = card.querySelector('.mdr-table-meta');
      const chartBtn = card.querySelector('[data-action="toggle-table-chart"]');
      const chartPanel = card.querySelector('.mdr-table-chart-panel');

      const rowCount = table.querySelectorAll('tbody tr').length;
      const colCount = table.querySelectorAll('thead th').length;
      if (metaEl) {
        metaEl.textContent = `${rowCount} row${rowCount === 1 ? '' : 's'} × ${colCount} col${colCount === 1 ? '' : 's'}`;
      }

      // Bind column sorting
      const sortState = { col: -1, dir: 1 };
      const headers = table.querySelectorAll('thead th');
      headers.forEach((th, idx) => {
        th.classList.add('mdr-sortable');
        th.addEventListener('click', () => {
          const tbody = table.querySelector('tbody');
          if (!tbody) return;
          if (sortState.col === idx) {
            sortState.dir *= -1;
          } else {
            sortState.col = idx;
            sortState.dir = 1;
          }
          headers.forEach((h) => h.removeAttribute('data-sort'));
          th.setAttribute('data-sort', sortState.dir === 1 ? 'asc' : 'desc');

          const rows = Array.from(tbody.querySelectorAll('tr'));
          rows.sort((a, b) => {
            const aText = a.children[idx]?.textContent.trim() || '';
            const bText = b.children[idx]?.textContent.trim() || '';
            const aNum = parseNumericCell(aText);
            const bNum = parseNumericCell(bText);
            if (aNum !== null && bNum !== null) return (aNum - bNum) * sortState.dir;
            return aText.localeCompare(bText, undefined, { numeric: true }) * sortState.dir;
          });
          rows.forEach((r) => tbody.appendChild(r));

          // Update chart if panel is open
          const panelEntry = activeChartPanels.find((p) => p.card === card);
          if (panelEntry && !chartPanel.hidden) {
            panelEntry.refresh();
          }
        });
      });

      // Enable instant table charting if numeric columns exist
      const extracted = extractTableData(table);
      if (extracted && chartBtn && chartPanel) {
        chartBtn.hidden = false;
        let currentType = 'bar';
        let selectedSeries = [...extracted.seriesCols];

        const buildChartPanel = () => {
          chartPanel.innerHTML = `
            <div class="mdr-table-chart-controls">
              <div class="mdr-chip-group" data-role="type-chips">
                ${CHART_TYPES.map(
                  (t) =>
                    `<button type="button" class="mdr-chip ${t.id === currentType ? 'is-active' : ''}" data-chart-type="${t.id}">${t.label}</button>`
                ).join('')}
              </div>
              <div class="mdr-chip-group" data-role="series-chips">
                ${extracted.seriesCols
                  .map(
                    (colIdx) =>
                      `<button type="button" class="mdr-chip is-series ${selectedSeries.includes(colIdx) ? 'is-active' : ''}" data-series-col="${colIdx}">${escapeHtml(extracted.headers[colIdx])}</button>`
                  )
                  .join('')}
              </div>
              <button type="button" class="mdr-mini-btn" data-action="download-table-chart">PNG</button>
            </div>
            <div class="mdr-table-chart-wrap"><canvas></canvas></div>
          `;
          const canvas = chartPanel.querySelector('canvas');

          const draw = () => {
            const freshData = extractTableData(table);
            if (!freshData) return;
            const isDark = resolveIsDark(settings.theme);
            renderTableChart(canvas, freshData, currentType, isDark, selectedSeries);
          };

          chartPanel.querySelectorAll('[data-chart-type]').forEach((btn) => {
            btn.addEventListener('click', () => {
              currentType = btn.getAttribute('data-chart-type');
              chartPanel
                .querySelectorAll('[data-chart-type]')
                .forEach((b) => b.classList.toggle('is-active', b === btn));
              draw();
            });
          });

          chartPanel.querySelectorAll('[data-series-col]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const colIdx = Number(btn.getAttribute('data-series-col'));
              if (selectedSeries.includes(colIdx)) {
                if (selectedSeries.length === 1) return; // keep at least 1
                selectedSeries = selectedSeries.filter((c) => c !== colIdx);
              } else {
                selectedSeries = [...selectedSeries, colIdx];
              }
              btn.classList.toggle('is-active', selectedSeries.includes(colIdx));
              draw();
            });
          });

          chartPanel
            .querySelector('[data-action="download-table-chart"]')
            ?.addEventListener('click', () => {
              const a = document.createElement('a');
              a.download = 'table-chart.png';
              a.href = canvas.toDataURL('image/png');
              a.click();
            });

          activeChartPanels.push({ card, refresh: draw });
          draw();
        };

        chartBtn.addEventListener('click', () => {
          const willOpen = chartPanel.hidden;
          chartPanel.hidden = !willOpen;
          chartBtn.classList.toggle('is-active', willOpen);
          if (willOpen) {
            if (!chartPanel.querySelector('canvas')) {
              buildChartPanel();
            } else {
              const entry = activeChartPanels.find((p) => p.card === card);
              if (entry) entry.refresh();
            }
          }
        });
      }
    });
  }

  function openLightbox(contentEl, captionText = '') {
    lightboxBody.innerHTML = '';
    lightboxBody.appendChild(contentEl);
    lightboxCaption.textContent = captionText;
    lightboxCaption.hidden = !captionText;
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxBody.innerHTML = '';
    document.body.style.overflow = '';
  }

  // Event delegation for code copy, diagram actions, table CSV, and image zoom
  articleEl.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      const action = btn.getAttribute('data-action');
      if (action === 'copy-code') {
        const code = btn.closest('.mdr-code-block')?.querySelector('code')?.textContent || '';
        copyText(code, btn);
        return;
      }
      if (action === 'copy-source') {
        const host = btn.closest('[data-block-id], [data-source]');
        const src = getBlockSource(host);
        copyText(src, btn);
        return;
      }
      if (action === 'copy-svg') {
        const svg = btn.closest('.mdr-mermaid-host')?.querySelector('svg');
        if (svg) copyText(svg.outerHTML, btn);
        return;
      }
      if (action === 'expand-diagram') {
        const svg = btn.closest('.mdr-mermaid-host')?.querySelector('svg');
        if (svg) {
          const clone = svg.cloneNode(true);
          clone.removeAttribute('style');
          clone.classList.add('mdr-lightbox-svg');
          openLightbox(clone, 'Mermaid Diagram');
        }
        return;
      }
      if (action === 'download-chart') {
        const canvas = btn.closest('.mdr-chart-host')?.querySelector('canvas');
        if (canvas) {
          const a = document.createElement('a');
          a.download = 'chart.png';
          a.href = canvas.toDataURL('image/png');
          a.click();
        }
        return;
      }
      if (action === 'copy-csv') {
        const table = btn.closest('.mdr-table-card')?.querySelector('table.mdr-table');
        if (table) copyText(tableToCsv(table), btn, 'CSV Copied!');
        return;
      }
      return;
    }

    const img = event.target.closest('img.mdr-img');
    if (img && !img.classList.contains('mdr-img-broken')) {
      const clone = document.createElement('img');
      clone.src = img.currentSrc || img.src;
      clone.alt = img.alt || '';
      clone.className = 'mdr-lightbox-img';
      openLightbox(clone, img.alt || '');
    }
  });

  // Lightbox close
  el('lightbox-close').addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox || e.target === lightboxBody) closeLightbox();
  });

  // Toolbar & sidebar search actions
  // Sidebar tab, directory picker, and search actions
  tabTocBtn.addEventListener('click', () => setSidebarTab('toc'));
  tabFilesBtn.addEventListener('click', () => setSidebarTab('files'));

  openDirBtn.addEventListener('click', () => openFolderPicker());
  clearDirBtn.addEventListener('click', async () => {
    if (dirState?.rootUrl) await removeSavedFileDirectory(dirState.rootUrl);
    if (dirState?.handle || pendingHandle) await clearDirectoryHandle();
    dirState = null;
    pendingHandle = null;
    expandedDirs.clear();
    renderFileTree('');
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
      await saveFileDirectoryMeta(nextDir);
    }
    await applyDirectory(nextDir, true);
  });

  el('toggle-toc').addEventListener('click', async () => {
    settings.tocOpen = !settings.tocOpen;
    applyTocVisibility();
    await saveSettings({ tocOpen: settings.tocOpen });
  });

  searchToggleBtn.addEventListener('click', () => {
    if (searchOpen) closeSearch();
    else openSearch(true);
  });

  searchInput.addEventListener('input', () => {
    searchClearBtn.hidden = !searchInput.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => runDocumentSearch(searchInput.value), 180);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchInput.value === lastSearchQuery && searchHits.length > 0) {
        setActiveHit(activeHitIdx + (e.shiftKey ? -1 : 1), true);
      } else {
        runDocumentSearch(searchInput.value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (searchInput.value) {
        searchInput.value = '';
        runDocumentSearch('');
      } else {
        closeSearch();
      }
    }
  });

  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    runDocumentSearch('');
    searchInput.focus();
  });

  searchPrevBtn.addEventListener('click', () => {
    if (searchHits.length > 0) setActiveHit(activeHitIdx - 1, true);
  });

  searchNextBtn.addEventListener('click', () => {
    if (searchHits.length > 0) setActiveHit(activeHitIdx + 1, true);
  });

  themeBtn.addEventListener('click', async () => {
    const order = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    settings.theme = next;
    const isDark = applyTheme();
    await saveSettings({ theme: next });
    await rethemeVisuals(articleEl, isDark);
    activeChartPanels.forEach((p) => {
      if (!p.card.querySelector('.mdr-table-chart-panel')?.hidden) p.refresh();
    });
  });

  widthBtn.addEventListener('click', async () => {
    const order = ['standard', 'wide', 'full'];
    const next = order[(order.indexOf(settings.width) + 1) % order.length];
    settings.width = next;
    applyWidth();
    await saveSettings({ width: next });
  });

  rawBtn.addEventListener('click', () => {
    showRaw = !showRaw;
    articleEl.hidden = showRaw;
    rawViewEl.hidden = !showRaw;
    rawBtn.classList.toggle('is-active', showRaw);
    rebuildSeekTicks();
  });

  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMenu();
  });

  document.addEventListener('click', (e) => {
    if (!menuDropdown.hidden && !e.target.closest('.mdr-menu-anchor')) {
      closeMenu();
    }
  });

  el('print').addEventListener('click', () => {
    closeMenu();
    window.print();
  });

  if (reloadBtn && onToggleAutoReload) {
    reloadBtn.addEventListener('click', async () => {
      settings.autoReload = !settings.autoReload;
      reloadBtn.classList.toggle('is-active', settings.autoReload);
      if (reloadValueEl) reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
      await saveSettings({ autoReload: settings.autoReload });
      onToggleAutoReload(settings.autoReload);
    });
  }

  if (mode === 'viewer') {
    el('open-file')?.addEventListener('click', () => {
      closeMenu();
      onOpenFile?.();
    });
    el('toggle-editor')?.addEventListener('click', (e) => {
      const active = onToggleEditor?.(editorPane);
      e.currentTarget.classList.toggle('is-active', Boolean(active));
      closeMenu();
    });
  }

  // Smooth TOC scrolling
  tocListEl.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-target]');
    if (!link) return;
    e.preventDefault();
    const id = link.getAttribute('data-target');
    const target = document.getElementById(id);
    if (target) {
      scrollToHeading(target, id, 'smooth');
    }
  });

  // Reading progress bar, right-edge vertical seekbar & scroll-to-top button
  let isScrubbing = false;
  let scrubGrabOffset = 0;
  let tickEntries = [];
  let thumbH = 36;
  let tickRaf = 0;

  const getActiveSectionEntry = (scrollTop) => {
    if (showRaw || !tickEntries.length) return null;
    const marker = scrollTop + window.innerHeight * 0.25;
    let entry = tickEntries[0];
    for (const item of tickEntries) {
      if (item.top <= marker) entry = item;
      else break;
    }
    return entry;
  };

  const showSeekTip = (ratio, scrollTop) => {
    const pct = Math.round(ratio * 100);
    const entry = getActiveSectionEntry(scrollTop);
    vscrollTip.innerHTML = '';
    if (entry?.el) {
      const pctSpan = document.createElement('span');
      pctSpan.textContent = `${pct}% · `;
      vscrollTip.appendChild(pctSpan);
      const { frag } = cloneHeadingContent(entry.el);
      vscrollTip.appendChild(frag);
    } else if (entry?.text) {
      vscrollTip.textContent = `${pct}% · ${entry.text}`;
    } else {
      vscrollTip.textContent = `${pct}%`;
    }
    const trackH = vscrollTrack.clientHeight;
    const travel = Math.max(1, trackH - thumbH);
    const centerY = ratio * travel + thumbH / 2;
    const clampedY = Math.max(14, Math.min(trackH - 14, centerY));
    vscrollTip.style.top = `${clampedY}px`;
    vscrollTip.hidden = false;
  };

  const hideSeekTip = () => {
    if (!isScrubbing) vscrollTip.hidden = true;
  };

  const updateScrollUI = () => {
    const docHeight = document.documentElement.scrollHeight;
    const winHeight = window.innerHeight;
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const max = Math.max(0, docHeight - winHeight);
    const ratio = max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 0;

    progressBar.style.width = `${ratio * 100}%`;
    scrollTopBtn.classList.toggle('is-visible', scrollTop > 320);

    const trackH = vscrollTrack.clientHeight;
    if (max <= 4 || trackH <= 0) {
      vscrollEl.classList.add('is-hidden');
      vscrollEl.setAttribute('aria-valuenow', '0');
      return;
    }

    vscrollEl.classList.remove('is-hidden');
    thumbH = Math.max(32, Math.min(trackH * 0.8, (winHeight / docHeight) * trackH));
    const travel = Math.max(1, trackH - thumbH);
    const thumbTop = ratio * travel;

    vscrollThumb.style.height = `${thumbH}px`;
    vscrollThumb.style.transform = `translateY(${thumbTop}px)`;
    vscrollEl.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));

    if (isScrubbing) {
      showSeekTip(ratio, scrollTop);
    }

    if (isTocProgrammaticScroll) {
      clearTimeout(tocScrollEndTimer);
      tocScrollEndTimer = setTimeout(() => {
        isTocProgrammaticScroll = false;
        tocScrollEndTimer = null;
      }, 160);
    } else {
      tocClickLockId = null;
      scheduleScrollSpyUpdate();
    }
  };

  const rebuildSeekTicks = () => {
    cancelAnimationFrame(tickRaf);
    tickRaf = requestAnimationFrame(() => {
      vscrollTicks.innerHTML = '';
      tickEntries = [];
      if (showRaw) {
        updateScrollUI();
        return;
      }

      const docHeight = document.documentElement.scrollHeight;
      const winHeight = window.innerHeight;
      const max = Math.max(0, docHeight - winHeight);
      if (max <= 4) {
        updateScrollUI();
        return;
      }

      let headingEls = Array.from(articleEl.querySelectorAll('h1[id], h2[id], h3[id]'));
      if (headingEls.length > 28) {
        headingEls = Array.from(articleEl.querySelectorAll('h1[id], h2[id]'));
      }
      if (headingEls.length > 36) {
        headingEls = headingEls.slice(0, 36);
      }

      const headingTextMap = new Map(currentHeadings.map((h) => [h.id, h.text]));
      const frag = document.createDocumentFragment();
      for (const h of headingEls) {
        const rect = h.getBoundingClientRect();
        const top = rect.top + (window.scrollY || document.documentElement.scrollTop);
        const text =
          headingTextMap.get(h.id) ||
          cloneHeadingContent(h).visibleText ||
          (h.textContent || '').replace(/^#\s*/, '').trim();
        const ratio = Math.min(1, Math.max(0, top / docHeight));
        const depth = Number(h.tagName.slice(1)) || 2;
        tickEntries.push({ el: h, top, text, ratio, depth });

        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = `mdr-vscroll-tick mdr-vscroll-tick-h${Math.min(3, depth)}`;
        tick.style.top = `${ratio * 100}%`;
        tick.title = text;
        tick.setAttribute('aria-label', `Jump to ${text}`);
        tick.addEventListener('pointerdown', (e) => e.stopPropagation());
        tick.addEventListener('click', (e) => {
          e.stopPropagation();
          scrollToHeading(h, h.id, 'smooth');
        });
        frag.appendChild(tick);
      }
      vscrollTicks.appendChild(frag);
      updateScrollUI();
    });
  };

  const seekByClientY = (clientY, grabOffset = thumbH / 2) => {
    const rect = vscrollTrack.getBoundingClientRect();
    const docHeight = document.documentElement.scrollHeight;
    const max = Math.max(0, docHeight - window.innerHeight);
    if (max <= 0 || rect.height <= 0) return;

    const travel = Math.max(1, rect.height - thumbH);
    const desiredTop = clientY - rect.top - grabOffset;
    const ratio = Math.min(1, Math.max(0, desiredTop / travel));
    const targetScroll = ratio * max;
    window.scrollTo({ top: targetScroll, behavior: 'instant' });
    showSeekTip(ratio, targetScroll);
  };

  vscrollTrack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    releaseTocLock();
    isScrubbing = true;
    vscrollEl.classList.add('is-scrubbing');
    document.body.classList.add('mdr-is-scrubbing');

    if (e.target === vscrollThumb) {
      const thumbRect = vscrollThumb.getBoundingClientRect();
      scrubGrabOffset = e.clientY - thumbRect.top;
    } else {
      scrubGrabOffset = thumbH / 2;
      seekByClientY(e.clientY, scrubGrabOffset);
    }

    try {
      vscrollTrack.setPointerCapture(e.pointerId);
    } catch {
      // Fallback handled by window listeners
    }
  });

  vscrollTrack.addEventListener('pointermove', (e) => {
    if (isScrubbing) {
      seekByClientY(e.clientY, scrubGrabOffset);
      return;
    }
    const rect = vscrollTrack.getBoundingClientRect();
    const docHeight = document.documentElement.scrollHeight;
    const max = Math.max(0, docHeight - window.innerHeight);
    if (max <= 0 || rect.height <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    showSeekTip(ratio, ratio * max);
  });

  const endScrub = (e) => {
    if (!isScrubbing) return;
    isScrubbing = false;
    vscrollEl.classList.remove('is-scrubbing');
    document.body.classList.remove('mdr-is-scrubbing');
    try {
      if (e?.pointerId !== undefined) vscrollTrack.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    hideSeekTip();
  };

  vscrollTrack.addEventListener('pointerup', endScrub);
  vscrollTrack.addEventListener('pointercancel', endScrub);
  vscrollTrack.addEventListener('pointerleave', hideSeekTip);

  window.addEventListener('scroll', updateScrollUI, { passive: true });
  window.addEventListener('scrollend', () => {
    clearTimeout(tocScrollEndTimer);
    tocScrollEndTimer = null;
    isTocProgrammaticScroll = false;
  }, { passive: true });
  window.addEventListener('wheel', releaseTocLock, { passive: true });
  window.addEventListener('touchstart', releaseTocLock, { passive: true });
  window.addEventListener('resize', () => {
    if (tocHeadingEls.length) {
      const scrollMarginTop = parseFloat(getComputedStyle(tocHeadingEls[0]).scrollMarginTop) || 20;
      tocMarkerOffset = scrollMarginTop + 20;
    }
    rebuildSeekTicks();
  }, { passive: true });
  scrollTopBtn.addEventListener('click', () => {
    releaseTocLock();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Keep seekbar synced when article height changes (images load, charts expand, editor updates)
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => rebuildSeekTicks());
    ro.observe(articleEl);
    ro.observe(rawViewEl);
  }

  const updateProgress = () => rebuildSeekTicks();

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!lightbox.hidden) {
        closeLightbox();
        return;
      }
      if (!menuDropdown.hidden) {
        closeMenu();
        return;
      }
    }
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'PageDown' ||
      e.key === 'PageUp' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === ' '
    ) {
      releaseTocLock();
    }

    if (e.key === 't' || e.key === 'T') {
      el('toggle-toc').click();
    } else if (e.key === '/') {
      e.preventDefault();
      openSearch(true);
    } else if (e.key === 'r' || e.key === 'R') {
      rawBtn.click();
    } else if (e.key === 'w' || e.key === 'W') {
      widthBtn.click();
    } else if (e.key === 'e' || e.key === 'E') {
      el('toggle-editor')?.click();
    }
  });

  // React to OS theme changes when set to 'system'
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', async () => {
      if (settings.theme === 'system') {
        const isDark = applyTheme();
        await rethemeVisuals(articleEl, isDark);
        activeChartPanels.forEach((p) => {
          if (!p.card.querySelector('.mdr-table-chart-panel')?.hidden) p.refresh();
        });
      }
    });
  }

  // React to popup theme / settings changes live
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(async (changes, area) => {
        if (area !== 'local') return;
        let themeChanged = false;
        if (changes.theme) {
          settings.theme = changes.theme.newValue;
          themeChanged = true;
        }
        if (changes.width) {
          settings.width = changes.width.newValue;
          applyWidth();
        }
        if (changes.tocOpen) {
          settings.tocOpen = changes.tocOpen.newValue;
          applyTocVisibility();
        }
        if (changes.autoReload && reloadBtn) {
          settings.autoReload = changes.autoReload.newValue;
          reloadBtn.classList.toggle('is-active', settings.autoReload);
          if (reloadValueEl) reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
          onToggleAutoReload?.(settings.autoReload);
        }
        if (themeChanged) {
          const isDark = applyTheme();
          await rethemeVisuals(articleEl, isDark);
          activeChartPanels.forEach((p) => {
            if (!p.card.querySelector('.mdr-table-chart-panel')?.hidden) p.refresh();
          });
        }
      });
    }
  } catch {
    // Ignore
  }

  async function renderDoc(markdown, meta = {}) {
    const seq = ++renderSeq;
    currentMarkdown = markdown || '';
    if (meta.title !== undefined) {
      docTitleEl.textContent = meta.title;
      document.title = `${meta.title} — MD Reader Pro`;
    }
    if (meta.baseUrl !== undefined) currentBaseUrl = meta.baseUrl;
    if (meta.assetMap !== undefined) currentAssetMap = meta.assetMap;
    if (meta.activeFileKey !== undefined) activeFileKey = meta.activeFileKey;

    rawCodeEl.textContent = currentMarkdown;
    updateStats(currentMarkdown);

    const isDark = resolveIsDark(settings.theme);
    const { headings, stale } = await renderInto(articleEl, currentMarkdown, {
      isDark,
      baseUrl: currentBaseUrl,
      assetMap: currentAssetMap,
    });
    if (stale || seq !== renderSeq) return;
    enhanceTables();
    buildToc(headings);
    if (searchOpen && searchInput.value.trim()) {
      runDocumentSearch(searchInput.value, { autoScroll: false });
    }
    updateProgress();

    // Scroll to hash if present
    if (window.location.hash && !meta.skipHashScroll) {
      const id = safeDecodeURIComponent(window.location.hash.slice(1));
      const target = document.getElementById(id);
      if (target) {
        tocClickLockId = id;
        isTocProgrammaticScroll = true;
        clearTimeout(tocScrollEndTimer);
        tocScrollEndTimer = setTimeout(() => {
          isTocProgrammaticScroll = false;
          tocScrollEndTimer = null;
        }, 180);
        setActiveTocLink(id);
        target.scrollIntoView();
      }
    }
  }

  // Initial empty state for Files pane
  renderFileTree('');

  return {
    editorPane,
    async init() {
      settings = await loadSettings();
      applyTheme();
      applyWidth();
      if (settings.sidebarTab === 'files') {
        setSidebarTab('files', false);
      }
      if (reloadBtn) {
        reloadBtn.classList.toggle('is-active', Boolean(settings.autoReload));
        if (reloadValueEl) reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
      }
      return settings;
    },
    render: renderDoc,
    setDirectory(nextDir, switchToFiles = false) {
      return applyDirectory(nextDir, switchToFiles);
    },
    setActiveFile(key) {
      activeFileKey = key || '';
      if (sidebarTab === 'files') renderFileTree(searchInput.value);
    },
    openFolder() {
      return openFolderPicker();
    },
    async openFileByPath(relPath, opts = {}) {
      if (!dirState?.children || !relPath) return false;
      const node = findFileNodeByPath(dirState.children, relPath);
      if (!node) return false;
      activeFileKey = node.url || node.path;
      expandAncestorsForActiveFile(dirState.children);
      return openTreeNode(node, opts);
    },
    restoreSavedDirectory,
    getSettings() {
      return { ...settings };
    },
    setTitle(newTitle) {
      docTitleEl.textContent = newTitle;
      document.title = `${newTitle} — MD Reader Pro`;
    },
  };
}
