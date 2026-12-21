import faviconDataUri from '../generated/favicon.js';
import { escapeHtml } from '../shared/text.js';
import { ICONS } from './icons.js';

export function buildShellHtml({ mode, title, showAutoReload, hasEditor = false }) {
  return `
    <div class="mdr-float-left">
      <button type="button" class="mdr-float-btn" data-ui="toggle-toc" title="Toggle Sidebar (T)" aria-label="Toggle Sidebar">
        ${ICONS.sidebar}
      </button>
    </div>
    <div class="mdr-float-right">
      <div class="mdr-menu-anchor">
        <button type="button" class="mdr-float-btn" data-ui="toggle-menu" title="Options" aria-label="Options" aria-haspopup="menu" aria-expanded="false">
          ${ICONS.more}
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
          ${mode === 'viewer' ? `<button type="button" class="mdr-menu-item" data-ui="open-file" role="menuitem"><span class="mdr-menu-item-left">${ICONS.folder}<span>Open file</span></span></button>` : ''}
          ${hasEditor ? `<button type="button" class="mdr-menu-item" data-ui="toggle-editor" role="menuitem"><span class="mdr-menu-item-left">${ICONS.edit}<span>Edit markdown</span></span><span class="mdr-menu-kbd">E</span></button>` : ''}
          ${showAutoReload ? `<button type="button" class="mdr-menu-item" data-ui="toggle-reload" role="menuitem"><span class="mdr-menu-item-left">${ICONS.refresh}<span>Auto-reload</span></span><span class="mdr-menu-badge" data-ui="reload-value">Off</span></button>` : ''}
          <button type="button" class="mdr-menu-item" data-ui="toggle-raw" role="menuitem"><span class="mdr-menu-item-left">${ICONS.code}<span>Raw markdown</span></span><span class="mdr-menu-kbd">R</span></button>
          <button type="button" class="mdr-menu-item" data-ui="cycle-width" role="menuitem"><span class="mdr-menu-item-left">${ICONS.width}<span>Reading width</span></span><span class="mdr-menu-badge" data-ui="width-value">Standard</span></button>
          <button type="button" class="mdr-menu-item" data-ui="toggle-theme" role="menuitem"><span class="mdr-menu-item-left"><span class="mdr-menu-theme-icon" data-ui="theme-icon"></span><span>Theme</span></span><span class="mdr-menu-badge" data-ui="theme-value">Mica Dark</span></button>
          <div class="mdr-menu-divider"></div>
          <button type="button" class="mdr-menu-item" data-ui="print" role="menuitem"><span class="mdr-menu-item-left">${ICONS.print}<span>Print / Export PDF</span></span></button>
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
            ${ICONS.search}
          </button>
        </div>
        <div class="mdr-toc-search-box" data-ui="search-box" hidden>
          <div class="mdr-search-input-wrap">
            ${ICONS.searchSm}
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
                ${ICONS.refreshSm}
              </button>
              <button type="button" class="mdr-files-icon-btn" data-ui="open-dir" title="Open folder" aria-label="Open folder">
                ${ICONS.folderAdd}
              </button>
              <button type="button" class="mdr-files-icon-btn" data-ui="clear-dir" title="Forget saved folder" aria-label="Forget saved folder" hidden>
                ${ICONS.closeSm}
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
      ${ICONS.chevronUp}
    </button>

    <div class="mdr-progress" data-ui="progress"></div>
  `;
}

export function queryShellElements(rootEl) {
  const el = (name) => rootEl.querySelector(`[data-ui="${name}"]`);
  const rawViewEl = el('raw-view');
  return {
    el,
    articleEl: el('article'),
    rawViewEl,
    rawCodeEl: rawViewEl.querySelector('code'),
    toggleTocBtn: el('toggle-toc'),
    tocEl: el('toc'),
    tocListEl: el('toc-list'),
    tabTocBtn: el('tab-toc'),
    tabFilesBtn: el('tab-files'),
    filesPane: el('files-pane'),
    filesRootEl: el('files-root'),
    fileTreeEl: el('file-tree'),
    openDirBtn: el('open-dir'),
    clearDirBtn: el('clear-dir'),
    refreshDirBtn: el('refresh-dir'),
    dirInputEl: el('dir-input'),
    searchToggleBtn: el('toggle-search'),
    searchBox: el('search-box'),
    searchInput: el('search-input'),
    searchClearBtn: el('search-clear'),
    searchMeta: el('search-meta'),
    searchCountEl: el('search-count'),
    searchPrevBtn: el('search-prev'),
    searchNextBtn: el('search-next'),
    docTitleEl: el('doc-title'),
    docStatsEl: el('doc-stats'),
    menuBtn: el('toggle-menu'),
    menuDropdown: el('menu-dropdown'),
    themeBtn: el('toggle-theme'),
    themeIconEl: el('theme-icon'),
    themeValueEl: el('theme-value'),
    widthBtn: el('cycle-width'),
    widthValueEl: el('width-value'),
    rawBtn: el('toggle-raw'),
    reloadBtn: el('toggle-reload'),
    reloadValueEl: el('reload-value'),
    printBtn: el('print'),
    openFileBtn: el('open-file'),
    toggleEditorBtn: el('toggle-editor'),
    editorPane: el('editor-pane'),
    lightbox: el('lightbox'),
    lightboxCloseBtn: el('lightbox-close'),
    lightboxBody: el('lightbox-body'),
    lightboxCaption: el('lightbox-caption'),
    vscrollEl: el('vscroll'),
    vscrollTrack: el('vscroll-track'),
    vscrollTicks: el('vscroll-ticks'),
    vscrollThumb: el('vscroll-thumb'),
    vscrollTip: el('vscroll-tip'),
    scrollTopBtn: el('scroll-top'),
    progressBar: el('progress'),
  };
}
