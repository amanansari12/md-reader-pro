import { EDITOR_ICONS } from './icons.js';
import {
  wrapSelection,
  toggleLinePrefix,
  insertOrderedList,
  insertBlockSnippet,
  insertLink,
  handleTabIndent,
  handleSmartEnter,
  getCursorStats,
  SNIPPETS,
} from './markdown-actions.js';
import { saveMarkdownFile, downloadMarkdown, canUseFilePicker } from './file-io.js';

const DEFAULT_WIDTH_PCT = 46;
const MIN_WIDTH_PX = 320;
const WIDTH_STORAGE_KEY = 'editorWidthPct';

function loadSavedWidthPct() {
  try {
    const raw = localStorage.getItem(`mdr-${WIDTH_STORAGE_KEY}`);
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 26 && n <= 76) return n;
  } catch {
    // Ignore
  }
  return DEFAULT_WIDTH_PCT;
}

function saveWidthPct(pct) {
  try {
    localStorage.setItem(`mdr-${WIDTH_STORAGE_KEY}`, String(Math.round(pct * 10) / 10));
  } catch {
    // Ignore
  }
}

function buildEditorHtml() {
  const toolBtn = (cmd, icon, title) =>
    `<button type="button" class="mdr-ed-tool" data-cmd="${cmd}" title="${title}" aria-label="${title}">${icon}</button>`;

  return `
    <div class="mdr-editor-shell">
      <div class="mdr-editor-header">
        <div class="mdr-editor-file">
          <span class="mdr-editor-file-icon" aria-hidden="true">${EDITOR_ICONS.file}</span>
          <span class="mdr-editor-filename" data-ed="filename">document.md</span>
          <span class="mdr-editor-dirty-dot" data-ed="dirty-dot" title="Unsaved changes" hidden></span>
        </div>

        <div class="mdr-ed-segmented" role="group" aria-label="Editor layout">
          <button type="button" class="mdr-ed-seg is-active" data-ed-mode="split" title="Split view (Editor + Preview)">Split</button>
          <button type="button" class="mdr-ed-seg" data-ed-mode="focus" title="Focus view (Editor only)">Focus</button>
        </div>

        <div class="mdr-editor-header-actions">
          <button type="button" class="mdr-ed-icon-btn" data-ed="download" title="Download copy (.md)" aria-label="Download copy">
            ${EDITOR_ICONS.download}
          </button>
          <button type="button" class="mdr-ed-save-btn" data-ed="save" title="Save to disk (Ctrl+S)">
            ${EDITOR_ICONS.save}
            <span data-ed="save-label">Save</span>
          </button>
          <button type="button" class="mdr-ed-icon-btn" data-ed="close" title="Close editor (E)" aria-label="Close editor">
            ${EDITOR_ICONS.close}
          </button>
        </div>
      </div>

      <div class="mdr-editor-toolbar" role="toolbar" aria-label="Markdown formatting">
        <div class="mdr-ed-tool-group">
          ${toolBtn('bold', EDITOR_ICONS.bold, 'Bold (Ctrl+B)')}
          ${toolBtn('italic', EDITOR_ICONS.italic, 'Italic (Ctrl+I)')}
          ${toolBtn('strike', EDITOR_ICONS.strike, 'Strikethrough')}
          ${toolBtn('inlineCode', EDITOR_ICONS.inlineCode, 'Inline code')}
          ${toolBtn('link', EDITOR_ICONS.link, 'Link (Ctrl+K)')}
        </div>
        <span class="mdr-ed-sep" aria-hidden="true"></span>
        <div class="mdr-ed-tool-group">
          ${toolBtn('heading', EDITOR_ICONS.heading, 'Cycle Heading (H1 / H2 / H3)')}
          ${toolBtn('quote', EDITOR_ICONS.quote, 'Blockquote')}
          ${toolBtn('ul', EDITOR_ICONS.ul, 'Bullet list')}
          ${toolBtn('ol', EDITOR_ICONS.ol, 'Numbered list')}
          ${toolBtn('task', EDITOR_ICONS.task, 'Task list')}
        </div>
        <span class="mdr-ed-sep" aria-hidden="true"></span>
        <div class="mdr-ed-tool-group">
          ${toolBtn('table', EDITOR_ICONS.table, 'Insert table')}
          ${toolBtn('math', EDITOR_ICONS.math, 'Insert LaTeX math block')}
          ${toolBtn('codeBlock', EDITOR_ICONS.codeBlock, 'Insert code block')}
          ${toolBtn('mermaid', EDITOR_ICONS.mermaid, 'Insert Mermaid diagram')}
          ${toolBtn('chart', EDITOR_ICONS.chart, 'Insert Chart.js block')}
          ${toolBtn('hr', EDITOR_ICONS.hr, 'Insert divider')}
        </div>
        <div class="mdr-ed-toolbar-spacer"></div>
        <button type="button" class="mdr-ed-tool is-active" data-ed="sync-scroll" title="Toggle scroll sync with preview" aria-label="Toggle scroll sync">
          ${EDITOR_ICONS.sync}
        </button>
      </div>

      <div class="mdr-editor-body">
        <textarea
          class="mdr-editor-textarea"
          data-ed="textarea"
          spellcheck="false"
          autocomplete="off"
          placeholder="Write Markdown with LaTeX ($...$, $$...$$), tables, chart blocks, or Mermaid diagrams..."
        ></textarea>
        <div class="mdr-editor-toast" data-ed="toast" role="status" aria-live="polite" hidden></div>
      </div>

      <div class="mdr-editor-footer">
        <div class="mdr-ed-footer-left">
          <span class="mdr-ed-stat" data-ed="cursor">Ln 1, Col 1</span>
          <span class="mdr-ed-stat" data-ed="counts">0 words · 1 line</span>
        </div>
        <div class="mdr-ed-footer-right">
          <span class="mdr-ed-target" data-ed="save-target">Ctrl+S to save</span>
        </div>
      </div>
    </div>
    <div class="mdr-split-resizer" data-ed="resizer" role="separator" aria-orientation="vertical" title="Drag to resize (double-click to reset)"></div>
  `;
}

/**
 * Modern Mica-themed Markdown editor controller shared by viewer.html and content.js.
 */
export function createEditorController({
  getInitialMarkdown,
  getTitle,
  getHandle = () => null,
  onChange,
  onSaved,
  onClose,
}) {
  let pane = null;
  let rootEl = null;
  let textarea = null;
  let filenameEl = null;
  let dirtyDot = null;
  let saveBtn = null;
  let saveLabelEl = null;
  let cursorEl = null;
  let countsEl = null;
  let saveTargetEl = null;
  let syncBtn = null;
  let toastEl = null;
  let resizer = null;

  let isOpen = false;
  let editorMode = 'split'; // 'split' | 'focus'
  let syncScroll = true;
  let savedMarkdown = '';
  let currentHandle = null;
  let currentFileName = 'document.md';
  let renderTimer = null;
  let toastTimer = null;
  let isSaving = false;
  let widthPct = loadSavedWidthPct();

  function isDirty() {
    return isOpen && textarea ? textarea.value !== savedMarkdown : false;
  }

  function showToast(message, variant = 'ok') {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.className = `mdr-editor-toast is-${variant}`;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.hidden = true;
    }, 2200);
  }

  function updateSaveTargetLabel() {
    if (!saveTargetEl) return;
    if (currentHandle) {
      saveTargetEl.textContent = 'Direct disk save · Ctrl+S';
      saveTargetEl.classList.add('is-linked');
    } else if (canUseFilePicker()) {
      saveTargetEl.textContent = 'Link once to save directly · Ctrl+S';
      saveTargetEl.classList.remove('is-linked');
    } else {
      saveTargetEl.textContent = 'Downloads copy · Ctrl+S';
      saveTargetEl.classList.remove('is-linked');
    }
  }

  function updateDirtyUI() {
    const dirty = textarea ? textarea.value !== savedMarkdown : false;
    if (dirtyDot) dirtyDot.hidden = !dirty;
    if (saveBtn) {
      saveBtn.classList.toggle('is-dirty', dirty);
      saveBtn.title = currentHandle
        ? 'Save directly to disk (Ctrl+S)'
        : canUseFilePicker()
          ? 'Link this file once — future Ctrl+S saves directly without asking'
          : 'Download updated Markdown file (Ctrl+S)';
    }
    if (saveLabelEl) {
      if (isSaving) {
        saveLabelEl.textContent = 'Saving…';
      } else if (!currentHandle && canUseFilePicker()) {
        saveLabelEl.textContent = dirty ? 'Link & Save*' : 'Link & Save';
      } else {
        saveLabelEl.textContent = dirty ? 'Save*' : 'Save';
      }
    }
    if (filenameEl) filenameEl.textContent = currentFileName;
    updateSaveTargetLabel();
  }

  function updateStats() {
    if (!textarea || !cursorEl || !countsEl) return;
    const { line, col, lines, words, selected } = getCursorStats(textarea);
    cursorEl.textContent = selected
      ? `Ln ${line}, Col ${col} (${selected.toLocaleString()} sel)`
      : `Ln ${line}, Col ${col}`;
    countsEl.textContent = `${words.toLocaleString()} word${words === 1 ? '' : 's'} · ${lines.toLocaleString()} line${lines === 1 ? '' : 's'}`;
  }

  function applyLayoutMode(nextMode) {
    editorMode = nextMode === 'focus' ? 'focus' : 'split';
    if (!pane) return;
    rootEl?.classList.toggle('mdr-editor-focus', editorMode === 'focus');
    pane.classList.toggle('is-focus', editorMode === 'focus');
    if (editorMode === 'focus') {
      pane.style.width = '';
    } else {
      pane.style.width = `${widthPct}%`;
    }
    pane.querySelectorAll('[data-ed-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-ed-mode') === editorMode);
    });
  }

  function runCommand(cmd) {
    if (!textarea) return;
    switch (cmd) {
      case 'bold':
        wrapSelection(textarea, '**', '**', 'bold');
        break;
      case 'italic':
        wrapSelection(textarea, '*', '*', 'italic');
        break;
      case 'strike':
        wrapSelection(textarea, '~~', '~~', 'text');
        break;
      case 'inlineCode':
        wrapSelection(textarea, '`', '`', 'code');
        break;
      case 'link':
        insertLink(textarea);
        break;
      case 'heading':
        toggleLinePrefix(textarea, '# ', { cycleHeadings: true });
        break;
      case 'quote':
        toggleLinePrefix(textarea, '> ');
        break;
      case 'ul':
        toggleLinePrefix(textarea, '- ');
        break;
      case 'ol':
        insertOrderedList(textarea);
        break;
      case 'task':
        toggleLinePrefix(textarea, '- [ ] ');
        break;
      case 'table':
      case 'math':
      case 'codeBlock':
      case 'mermaid':
      case 'chart':
      case 'hr': {
        const key = cmd === 'math' ? 'mathBlock' : cmd;
        const snip = SNIPPETS[key];
        insertBlockSnippet(textarea, snip.text, snip.selStart, snip.selEnd);
        break;
      }
      default:
        break;
    }
    updateStats();
  }

  async function save(forceSaveAs = false) {
    if (!textarea || isSaving) return false;
    isSaving = true;
    updateDirtyUI();
    const content = textarea.value;
    const result = await saveMarkdownFile({
      content,
      fileName: currentFileName,
      handle: currentHandle,
      forceSaveAs,
    });
    isSaving = false;

    if (result.ok) {
      savedMarkdown = content;
      if (result.handle) currentHandle = result.handle;
      if (result.name) currentFileName = result.name;
      updateDirtyUI();
      showToast(
        result.method === 'handle'
          ? `Saved ${result.name} to disk`
          : `Downloaded ${result.name}`,
        'ok'
      );
      onSaved?.({
        content,
        name: currentFileName,
        handle: currentHandle,
        method: result.method,
      });
      return true;
    }

    updateDirtyUI();
    if (!result.aborted) {
      showToast(result.error || 'Could not save file', 'error');
    }
    return false;
  }

  function bindResizer() {
    if (!resizer || !pane) return;
    let dragging = false;

    resizer.addEventListener('pointerdown', (e) => {
      if (editorMode !== 'split' || e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      resizer.classList.add('is-dragging');
      document.body.classList.add('mdr-is-resizing-editor');
      try {
        resizer.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    });

    resizer.addEventListener('pointermove', (e) => {
      if (!dragging || !pane) return;
      const paneRect = pane.getBoundingClientRect();
      const maxPx = Math.max(MIN_WIDTH_PX, window.innerWidth * 0.78);
      const nextPx = Math.max(MIN_WIDTH_PX, Math.min(maxPx, e.clientX - paneRect.left));
      widthPct = (nextPx / window.innerWidth) * 100;
      pane.style.width = `${widthPct}%`;
    });

    const stopDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('is-dragging');
      document.body.classList.remove('mdr-is-resizing-editor');
      try {
        if (e?.pointerId !== undefined) resizer.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      saveWidthPct(widthPct);
    };

    resizer.addEventListener('pointerup', stopDrag);
    resizer.addEventListener('pointercancel', stopDrag);
    resizer.addEventListener('dblclick', () => {
      widthPct = DEFAULT_WIDTH_PCT;
      pane.style.width = `${widthPct}%`;
      saveWidthPct(widthPct);
    });
  }

  function mount(targetPane) {
    pane = targetPane;
    rootEl = pane.closest('.mdr-root');
    pane.innerHTML = buildEditorHtml();

    textarea = pane.querySelector('[data-ed="textarea"]');
    filenameEl = pane.querySelector('[data-ed="filename"]');
    dirtyDot = pane.querySelector('[data-ed="dirty-dot"]');
    saveBtn = pane.querySelector('[data-ed="save"]');
    saveLabelEl = pane.querySelector('[data-ed="save-label"]');
    cursorEl = pane.querySelector('[data-ed="cursor"]');
    countsEl = pane.querySelector('[data-ed="counts"]');
    saveTargetEl = pane.querySelector('[data-ed="save-target"]');
    syncBtn = pane.querySelector('[data-ed="sync-scroll"]');
    toastEl = pane.querySelector('[data-ed="toast"]');
    resizer = pane.querySelector('[data-ed="resizer"]');

    // Formatting toolbar buttons
    pane.querySelectorAll('[data-cmd]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => e.preventDefault()); // Preserve textarea selection
      btn.addEventListener('click', () => runCommand(btn.getAttribute('data-cmd')));
    });

    // Mode switcher (Split / Focus)
    pane.querySelectorAll('[data-ed-mode]').forEach((btn) => {
      btn.addEventListener('click', () => applyLayoutMode(btn.getAttribute('data-ed-mode')));
    });

    // Header buttons
    saveBtn.addEventListener('click', () => save(false));
    pane.querySelector('[data-ed="download"]').addEventListener('click', () => {
      const name = downloadMarkdown(textarea.value, currentFileName);
      showToast(`Downloaded ${name}`, 'ok');
    });
    pane.querySelector('[data-ed="close"]').addEventListener('click', () => {
      close();
      onClose?.();
    });

    syncBtn.addEventListener('click', () => {
      syncScroll = !syncScroll;
      syncBtn.classList.toggle('is-active', syncScroll);
    });

    // Live input → debounced preview render + dirty tracking
    textarea.addEventListener('input', () => {
      updateDirtyUI();
      updateStats();
      const val = textarea.value;
      clearTimeout(renderTimer);
      renderTimer = setTimeout(() => {
        onChange?.(val);
      }, 150);
    });

    textarea.addEventListener('keyup', updateStats);
    textarea.addEventListener('click', updateStats);
    textarea.addEventListener('select', updateStats);

    // Editor keyboard shortcuts
    textarea.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        runCommand('bold');
        return;
      }
      if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        runCommand('italic');
        return;
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        runCommand('link');
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        handleTabIndent(textarea, e.shiftKey);
        return;
      }
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) {
        if (handleSmartEnter(textarea)) {
          e.preventDefault();
        }
      }
    });

    // Proportional scroll sync to main preview viewport
    let scrollSyncRaf = 0;
    textarea.addEventListener('scroll', () => {
      if (!syncScroll || editorMode !== 'split' || scrollSyncRaf) return;
      scrollSyncRaf = requestAnimationFrame(() => {
        scrollSyncRaf = 0;
        const edMax = textarea.scrollHeight - textarea.clientHeight;
        const docMax = document.documentElement.scrollHeight - window.innerHeight;
        if (edMax <= 4 || docMax <= 4) return;
        const ratio = textarea.scrollTop / edMax;
        window.scrollTo({ top: ratio * docMax, behavior: 'instant' });
      });
    }, { passive: true });

    bindResizer();
  }

  function syncFromExternalDocument() {
    currentFileName = getTitle() || 'document.md';
    currentHandle = getHandle() || null;
    savedMarkdown = getInitialMarkdown() || '';
    if (textarea) {
      textarea.value = savedMarkdown;
      updateDirtyUI();
      updateStats();
    }
  }

  function open(targetPane) {
    if (!pane && targetPane) mount(targetPane);
    if (!pane) return false;
    isOpen = true;
    pane.hidden = false;
    rootEl?.classList.add('mdr-has-editor');
    syncFromExternalDocument();
    applyLayoutMode(editorMode);
    requestAnimationFrame(() => textarea?.focus());
    return true;
  }

  function close() {
    if (!pane) return false;
    isOpen = false;
    pane.hidden = true;
    pane.classList.remove('is-focus');
    rootEl?.classList.remove('mdr-has-editor', 'mdr-editor-focus');
    return false;
  }

  function toggle(targetPane) {
    return isOpen ? close() : open(targetPane);
  }

  function setDocument(markdown, { title, handle } = {}) {
    if (title !== undefined) currentFileName = title;
    if (handle !== undefined) currentHandle = handle;
    savedMarkdown = markdown ?? '';
    if (textarea) {
      // Avoid resetting cursor while user is typing identical text
      if (textarea.value !== savedMarkdown) {
        textarea.value = savedMarkdown;
      }
      updateDirtyUI();
      updateStats();
    }
  }

  // Warn before closing tab with unsaved edits
  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Allow Ctrl+S from anywhere while editor is open
  document.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save(e.shiftKey);
    }
  });

  return {
    open,
    close,
    toggle,
    save,
    setDocument,
    isOpen: () => isOpen,
    isDirty,
    getValue: () => (textarea ? textarea.value : ''),
  };
}
