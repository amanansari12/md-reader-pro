import { renderInto, rethemeVisuals, getBlockSource } from '../renderer/index.js';
import { safeDecodeURIComponent } from '../shared/text.js';
import {
  DEFAULT_SETTINGS,
  THEME_ORDER,
  THEME_LABELS,
  WIDTH_ORDER,
  WIDTH_LABELS,
  loadSettings,
  saveSettings,
  resolveIsDark,
} from './settings.js';
import { THEME_ICONS } from './icons.js';
import { tableToCsv, copyText, ensureFavicon } from './dom-utils.js';
import { buildShellHtml, queryShellElements } from './template.js';
import { createLightboxController } from './lightbox.js';
import { createTableEnhancer } from './tables.js';
import { createTocController } from './toc.js';
import { createSearchController } from './search.js';
import { createFilesPanelController } from './files-panel.js';
import { createSeekbarController } from './seekbar.js';

export { loadSettings, saveSettings, resolveIsDark };

const NAV_RELEASE_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'PageDown',
  'PageUp',
  'Home',
  'End',
  ' ',
]);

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
  let currentAssetBasePath = options.assetBasePath || '';
  let settings = { ...DEFAULT_SETTINGS };
  let renderSeq = 0;
  let showRaw = false;
  let sidebarTab = 'toc'; // 'toc' | 'files'

  ensureFavicon();
  document.documentElement.classList.add('mdr-active');
  document.body?.classList.add('mdr-active');

  rootEl.classList.add('mdr-root');
  rootEl.innerHTML = buildShellHtml({
    mode,
    title,
    showAutoReload,
    hasEditor: Boolean(onToggleEditor),
  });

  const ui = queryShellElements(rootEl);

  const isDarkNow = () => resolveIsDark(settings.theme);

  function applyTheme() {
    const isDark = isDarkNow();
    rootEl.setAttribute('data-mdr-theme', isDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-mdr-theme', isDark ? 'dark' : 'light');
    if (ui.themeIconEl) ui.themeIconEl.innerHTML = THEME_ICONS[settings.theme] || THEME_ICONS.system;
    if (ui.themeValueEl) ui.themeValueEl.textContent = THEME_LABELS[settings.theme] || 'System';
    return isDark;
  }

  function applyWidth() {
    rootEl.setAttribute('data-mdr-width', settings.width);
    if (ui.widthValueEl) ui.widthValueEl.textContent = WIDTH_LABELS[settings.width] || 'Standard';
  }

  function closeMenu() {
    ui.menuDropdown.hidden = true;
    ui.menuBtn.setAttribute('aria-expanded', 'false');
    ui.menuBtn.classList.remove('is-active');
  }

  function toggleMenu() {
    const willOpen = ui.menuDropdown.hidden;
    ui.menuDropdown.hidden = !willOpen;
    ui.menuBtn.setAttribute('aria-expanded', String(willOpen));
    ui.menuBtn.classList.toggle('is-active', willOpen);
  }

  function updateStats(md) {
    const words = md.trim() ? md.trim().split(/\s+/).length : 0;
    const mins = Math.max(1, Math.round(words / 220));
    ui.docStatsEl.textContent = words ? `${words.toLocaleString()} words · ${mins} min read` : '';
  }

  async function rethemeAllVisuals() {
    const isDark = applyTheme();
    await rethemeVisuals(ui.articleEl, isDark);
    tables.refreshVisible();
  }

  const lightbox = createLightboxController(ui);
  const tables = createTableEnhancer({
    articleEl: ui.articleEl,
    isDark: isDarkNow,
  });

  // Late-bound helpers because toc/search/files/seekbar mutually notify visibility & state
  let toc;
  let search;
  let filesPanel;
  let seekbar;

  function applyTocVisibility() {
    const hasContent = toc?.hasHeadings() || sidebarTab === 'files' || search?.isOpen();
    const open = Boolean(settings.tocOpen && hasContent);
    ui.tocEl.classList.toggle('is-open', open);
    rootEl.classList.toggle('mdr-has-toc', open);
  }

  function setSidebarTab(tab, persist = true) {
    sidebarTab = tab === 'files' ? 'files' : 'toc';
    const isFiles = sidebarTab === 'files';
    ui.tabTocBtn.classList.toggle('is-active', !isFiles);
    ui.tabTocBtn.setAttribute('aria-selected', String(!isFiles));
    ui.tabFilesBtn.classList.toggle('is-active', isFiles);
    ui.tabFilesBtn.setAttribute('aria-selected', String(isFiles));
    ui.tocListEl.hidden = isFiles;
    ui.filesPane.hidden = !isFiles;
    search.setPlaceholder(isFiles ? 'Filter files...' : 'Search document...');
    if (isFiles) {
      search.resetForFilesTab();
      filesPanel.render(search.getQuery());
    } else if (search.isOpen()) {
      search.run(search.getQuery(), { autoScroll: false });
    } else {
      toc.filterByQuery('');
    }
    applyTocVisibility();
    if (persist) {
      settings.sidebarTab = sidebarTab;
      saveSettings({ sidebarTab });
    }
  }

  toc = createTocController({
    articleEl: ui.articleEl,
    tocListEl: ui.tocListEl,
    isRawView: () => showRaw,
    onVisibilityChange: applyTocVisibility,
  });

  search = createSearchController({
    articleEl: ui.articleEl,
    searchToggleBtn: ui.searchToggleBtn,
    searchBox: ui.searchBox,
    searchInput: ui.searchInput,
    searchClearBtn: ui.searchClearBtn,
    searchMeta: ui.searchMeta,
    searchCountEl: ui.searchCountEl,
    searchPrevBtn: ui.searchPrevBtn,
    searchNextBtn: ui.searchNextBtn,
    getSidebarTab: () => sidebarTab,
    isRawView: () => showRaw,
    onFilterToc: (q) => toc.filterByQuery(q),
    onFilterFiles: (q) => filesPanel.render(q),
    onBeforeScroll: () => toc.releaseLock(),
    onEnsureSidebarOpen: () => {
      if (!settings.tocOpen) settings.tocOpen = true;
    },
    onVisibilityChange: applyTocVisibility,
  });

  filesPanel = createFilesPanelController({
    mode,
    initialActiveFileKey: options.baseUrl || '',
    filesRootEl: ui.filesRootEl,
    fileTreeEl: ui.fileTreeEl,
    openDirBtn: ui.openDirBtn,
    clearDirBtn: ui.clearDirBtn,
    refreshDirBtn: ui.refreshDirBtn,
    dirInputEl: ui.dirInputEl,
    getSearchQuery: () => search.getQuery(),
    getCurrentBaseUrl: () => currentBaseUrl,
    onOpenFolder,
    onFileSelect,
    onBeforeFileSelect: options.onBeforeFileSelect,
    onDirectoryReady,
    onSwitchToFilesTab: () => setSidebarTab('files'),
    onRenderDoc: (md, meta) => renderDoc(md, meta),
    isFilesTabActive: () => sidebarTab === 'files',
  });

  seekbar = createSeekbarController({
    articleEl: ui.articleEl,
    rawViewEl: ui.rawViewEl,
    vscrollEl: ui.vscrollEl,
    vscrollTrack: ui.vscrollTrack,
    vscrollTicks: ui.vscrollTicks,
    vscrollThumb: ui.vscrollThumb,
    vscrollTip: ui.vscrollTip,
    scrollTopBtn: ui.scrollTopBtn,
    progressBar: ui.progressBar,
    isRawView: () => showRaw,
    getHeadings: () => toc.getHeadings(),
    onScroll: () => toc.handleScroll(),
    onBeforeScroll: () => toc.releaseLock(),
    onJumpToHeading: (el, id) => toc.scrollToHeading(el, id, 'smooth'),
  });

  // Event delegation for code copy, diagram actions, table CSV, and image zoom
  ui.articleEl.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (btn) {
      const action = btn.getAttribute('data-action');
      if (action === 'copy-code') {
        const code = btn.closest('.mdr-code-block')?.querySelector('code')?.textContent || '';
        copyText(code, btn);
      } else if (action === 'copy-source') {
        const host = btn.closest('[data-block-id], [data-source]');
        copyText(getBlockSource(host), btn);
      } else if (action === 'copy-svg') {
        const svg = btn.closest('.mdr-mermaid-host')?.querySelector('svg');
        if (svg) copyText(svg.outerHTML, btn);
      } else if (action === 'download-svg') {
        const svg = btn.closest('.mdr-mermaid-host')?.querySelector('svg');
        if (svg) {
          const clone = svg.cloneNode(true);
          if (!clone.getAttribute('xmlns')) {
            clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          }
          if (clone.outerHTML.includes('xlink:') && !clone.getAttribute('xmlns:xlink')) {
            clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
          }
          const markup = `<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`;
          const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.download = 'mermaid-diagram.svg';
          a.href = url;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      } else if (action === 'expand-diagram') {
        const host = btn.closest('.mdr-mermaid-host');
        const svg = host?.querySelector('svg');
        const source = getBlockSource(host);
        if (svg || source) {
          lightbox.openMermaid(source, isDarkNow(), svg, 'Mermaid Diagram');
        }
      } else if (action === 'download-chart') {
        const canvas = btn.closest('.mdr-chart-host')?.querySelector('canvas');
        if (canvas) {
          const a = document.createElement('a');
          a.download = 'chart.png';
          a.href = canvas.toDataURL('image/png');
          a.click();
        }
      } else if (action === 'copy-csv') {
        const table = btn.closest('.mdr-table-card')?.querySelector('table.mdr-table');
        if (table) copyText(tableToCsv(table), btn, 'CSV Copied!');
      }
      return;
    }

    const img = event.target.closest('img.mdr-img');
    if (img && !img.classList.contains('mdr-img-broken')) {
      const clone = document.createElement('img');
      clone.src = img.currentSrc || img.src;
      clone.alt = img.alt || '';
      clone.className = 'mdr-lightbox-img';
      lightbox.open(clone, img.alt || '');
    }
  });

  // Sidebar tab & toggle actions
  ui.tabTocBtn.addEventListener('click', () => setSidebarTab('toc'));
  ui.tabFilesBtn.addEventListener('click', () => setSidebarTab('files'));

  ui.toggleTocBtn.addEventListener('click', async () => {
    settings.tocOpen = !settings.tocOpen;
    applyTocVisibility();
    await saveSettings({ tocOpen: settings.tocOpen });
  });

  // Dropdown menu actions
  ui.themeBtn.addEventListener('click', async () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(settings.theme) + 1) % THEME_ORDER.length];
    settings.theme = next;
    applyTheme();
    await saveSettings({ theme: next });
    await rethemeAllVisuals();
  });

  ui.widthBtn.addEventListener('click', async () => {
    const next = WIDTH_ORDER[(WIDTH_ORDER.indexOf(settings.width) + 1) % WIDTH_ORDER.length];
    settings.width = next;
    applyWidth();
    await saveSettings({ width: next });
  });

  ui.rawBtn.addEventListener('click', () => {
    showRaw = !showRaw;
    ui.articleEl.hidden = showRaw;
    ui.rawViewEl.hidden = !showRaw;
    ui.rawBtn.classList.toggle('is-active', showRaw);
    seekbar.rebuildTicks();
  });

  ui.menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMenu();
  });

  document.addEventListener('click', (e) => {
    if (!ui.menuDropdown.hidden && !e.target.closest('.mdr-menu-anchor')) {
      closeMenu();
    }
  });

  ui.printBtn.addEventListener('click', () => {
    closeMenu();
    window.print();
  });

  if (ui.reloadBtn && onToggleAutoReload) {
    ui.reloadBtn.addEventListener('click', async () => {
      settings.autoReload = !settings.autoReload;
      ui.reloadBtn.classList.toggle('is-active', settings.autoReload);
      if (ui.reloadValueEl) ui.reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
      await saveSettings({ autoReload: settings.autoReload });
      onToggleAutoReload(settings.autoReload);
    });
  }

  if (mode === 'viewer') {
    ui.openFileBtn?.addEventListener('click', () => {
      closeMenu();
      onOpenFile?.();
    });
  }

  if (onToggleEditor) {
    ui.toggleEditorBtn?.addEventListener('click', (e) => {
      const active = onToggleEditor(ui.editorPane);
      e.currentTarget.classList.toggle('is-active', Boolean(active));
      closeMenu();
    });
  }

  // Global scroll & resize listeners
  window.addEventListener('scroll', () => seekbar.updateUI(), { passive: true });
  window.addEventListener('scrollend', () => toc.handleScrollEnd(), { passive: true });
  window.addEventListener('wheel', () => toc.releaseLock(), { passive: true });
  window.addEventListener('touchstart', () => toc.releaseLock(), { passive: true });
  window.addEventListener('resize', () => {
    toc.handleResize();
    seekbar.rebuildTicks();
  }, { passive: true });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (lightbox.isOpen()) {
        lightbox.close();
        return;
      }
      if (!ui.menuDropdown.hidden) {
        closeMenu();
        return;
      }
    }
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (NAV_RELEASE_KEYS.has(e.key)) {
      toc.releaseLock();
    }

    if (e.key === 't' || e.key === 'T') {
      ui.toggleTocBtn.click();
    } else if (e.key === '/') {
      e.preventDefault();
      search.open(true);
    } else if (e.key === 'r' || e.key === 'R') {
      ui.rawBtn.click();
    } else if (e.key === 'w' || e.key === 'W') {
      ui.widthBtn.click();
    } else if (e.key === 'e' || e.key === 'E') {
      ui.toggleEditorBtn?.click();
    }
  });

  // React to OS theme changes when set to 'system'
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', async () => {
      if (settings.theme === 'system') {
        await rethemeAllVisuals();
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
        if (changes.autoReload && ui.reloadBtn) {
          settings.autoReload = changes.autoReload.newValue;
          ui.reloadBtn.classList.toggle('is-active', settings.autoReload);
          if (ui.reloadValueEl) ui.reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
          onToggleAutoReload?.(settings.autoReload);
        }
        if (themeChanged) {
          await rethemeAllVisuals();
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
      ui.docTitleEl.textContent = meta.title;
      document.title = `${meta.title} — MD Reader Pro`;
    }
    if (meta.baseUrl !== undefined) currentBaseUrl = meta.baseUrl;
    if (meta.assetMap !== undefined) currentAssetMap = meta.assetMap;
    if (meta.assetBasePath !== undefined) currentAssetBasePath = meta.assetBasePath;
    if (meta.activeFileKey !== undefined) filesPanel.setActiveFile(meta.activeFileKey);

    ui.rawCodeEl.textContent = currentMarkdown;
    updateStats(currentMarkdown);

    const { headings, stale } = await renderInto(ui.articleEl, currentMarkdown, {
      isDark: isDarkNow(),
      baseUrl: currentBaseUrl,
      assetMap: currentAssetMap,
      assetBasePath: currentAssetBasePath,
    });
    if (stale || seq !== renderSeq) return;
    tables.enhance();
    toc.build(headings);
    if (search.isOpen() && search.getQuery().trim()) {
      search.run(search.getQuery(), { autoScroll: false });
    }
    seekbar.rebuildTicks();

    // Scroll to hash if present
    if (window.location.hash && !meta.skipHashScroll) {
      const id = safeDecodeURIComponent(window.location.hash.slice(1));
      const target = document.getElementById(id);
      if (target) {
        toc.lockForProgrammaticScroll(id, 180);
        target.scrollIntoView();
      }
    }
  }

  return {
    editorPane: ui.editorPane,
    async init() {
      settings = await loadSettings();
      applyTheme();
      applyWidth();
      if (settings.sidebarTab === 'files') {
        setSidebarTab('files', false);
      }
      if (ui.reloadBtn) {
        ui.reloadBtn.classList.toggle('is-active', Boolean(settings.autoReload));
        if (ui.reloadValueEl) ui.reloadValueEl.textContent = settings.autoReload ? 'On' : 'Off';
      }
      return settings;
    },
    render: renderDoc,
    setDirectory(nextDir, switchToFiles = false) {
      return filesPanel.applyDirectory(nextDir, switchToFiles);
    },
    setActiveFile(key) {
      filesPanel.setActiveFile(key);
    },
    openFolder() {
      return filesPanel.openFolderPicker();
    },
    openFileByPath(relPath, opts = {}) {
      return filesPanel.openFileByPath(relPath, opts);
    },
    restoreSavedDirectory: () => filesPanel.restoreSavedDirectory(),
    getSettings() {
      return { ...settings };
    },
    setTitle(newTitle) {
      ui.docTitleEl.textContent = newTitle;
      document.title = `${newTitle} — MD Reader Pro`;
    },
    setEditorActive(active) {
      ui.toggleEditorBtn?.classList.toggle('is-active', Boolean(active));
    },
  };
}
