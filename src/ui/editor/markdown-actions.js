/**
 * Textarea editing & Markdown formatting helpers for the MD Reader Pro editor.
 * Every helper preserves undo history where possible via setRangeText() / execCommand fallback.
 */

function applyEdit(textarea, start, end, replacement, selectStartOffset = null, selectEndOffset = null) {
  textarea.focus();
  textarea.setSelectionRange(start, end);

  // execCommand('insertText') keeps browser native Ctrl+Z undo stack intact in Chromium.
  let inserted = false;
  try {
    if (typeof document.execCommand === 'function') {
      inserted = document.execCommand('insertText', false, replacement);
    }
  } catch {
    inserted = false;
  }
  if (!inserted) {
    textarea.setRangeText(replacement, start, end, 'end');
  }

  if (selectStartOffset !== null && selectEndOffset !== null) {
    textarea.setSelectionRange(start + selectStartOffset, start + selectEndOffset);
  }
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

export function wrapSelection(textarea, prefix, suffix = prefix, placeholder = 'text') {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  const selected = value.slice(start, end);

  // Toggle off if selection is already wrapped inside prefix...suffix
  if (
    start >= prefix.length &&
    value.slice(start - prefix.length, start) === prefix &&
    value.slice(end, end + suffix.length) === suffix
  ) {
    applyEdit(
      textarea,
      start - prefix.length,
      end + suffix.length,
      selected,
      0,
      selected.length
    );
    return;
  }

  const inner = selected || placeholder;
  const replacement = `${prefix}${inner}${suffix}`;
  applyEdit(
    textarea,
    start,
    end,
    replacement,
    prefix.length,
    prefix.length + inner.length
  );
}

export function toggleLinePrefix(textarea, prefix, { cycleHeadings = false } = {}) {
  const value = textarea.value;
  const selStart = textarea.selectionStart;
  const selEnd = textarea.selectionEnd;
  const lineStart = value.lastIndexOf('\n', selStart - 1) + 1;
  const nlAfter = value.indexOf('\n', selEnd);
  const lineEnd = nlAfter === -1 ? value.length : nlAfter;
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  let updated;
  if (cycleHeadings) {
    updated = lines.map((line) => {
      const m = /^(#{1,6})\s+/.exec(line);
      if (!m) return `# ${line}`;
      const nextLevel = m[1].length >= 3 ? 0 : m[1].length + 1;
      const body = line.slice(m[0].length);
      return nextLevel === 0 ? body : `${'#'.repeat(nextLevel)} ${body}`;
    });
  } else {
    const allHavePrefix = lines.every((l) => !l.trim() || l.startsWith(prefix));
    updated = lines.map((line) => {
      if (!line.trim()) return line;
      if (allHavePrefix) return line.slice(prefix.length);
      return `${prefix}${line}`;
    });
  }

  const nextBlock = updated.join('\n');
  applyEdit(textarea, lineStart, lineEnd, nextBlock, 0, nextBlock.length);
}

export function insertOrderedList(textarea) {
  const value = textarea.value;
  const selStart = textarea.selectionStart;
  const selEnd = textarea.selectionEnd;
  const lineStart = value.lastIndexOf('\n', selStart - 1) + 1;
  const nlAfter = value.indexOf('\n', selEnd);
  const lineEnd = nlAfter === -1 ? value.length : nlAfter;
  const lines = value.slice(lineStart, lineEnd).split('\n');

  const allNumbered = lines.every((l) => !l.trim() || /^\d+\.\s/.test(l));
  let counter = 1;
  const updated = lines.map((line) => {
    if (!line.trim()) return line;
    if (allNumbered) return line.replace(/^\d+\.\s+/, '');
    return `${counter++}. ${line.replace(/^\d+\.\s+/, '')}`;
  });
  const nextBlock = updated.join('\n');
  applyEdit(textarea, lineStart, lineEnd, nextBlock, 0, nextBlock.length);
}

export function insertBlockSnippet(textarea, snippet, cursorStart = null, cursorEnd = null) {
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const needLeadNl = before.length > 0 && !before.endsWith('\n\n')
    ? before.endsWith('\n')
      ? '\n'
      : '\n\n'
    : '';
  const needTrailNl = after.length > 0 && !after.startsWith('\n') ? '\n\n' : '\n';
  const full = `${needLeadNl}${snippet}${needTrailNl}`;
  const off = needLeadNl.length;
  applyEdit(
    textarea,
    start,
    end,
    full,
    cursorStart !== null ? off + cursorStart : off + snippet.length,
    cursorEnd !== null ? off + cursorEnd : off + snippet.length
  );
}

export function insertLink(textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = textarea.value.slice(start, end);
  if (/^https?:\/\//i.test(selected.trim())) {
    const replacement = `[link text](${selected.trim()})`;
    applyEdit(textarea, start, end, replacement, 1, 10);
  } else {
    const label = selected || 'link text';
    const replacement = `[${label}](https://)`;
    const urlStart = label.length + 3;
    applyEdit(textarea, start, end, replacement, urlStart, urlStart + 8);
  }
}

export const SNIPPETS = {
  codeBlock: {
    text: '```javascript\n// code here\n```',
    selStart: 14,
    selEnd: 26,
  },
  mathBlock: {
    text: '$$\nE = mc^2\n$$',
    selStart: 3,
    selEnd: 11,
  },
  table: {
    text: '| Column A | Column B | Value |\n| --- | --- | ---: |\n| Item 1 | Detail | 100 |\n| Item 2 | Detail | 240 |',
    selStart: 2,
    selEnd: 10,
  },
  mermaid: {
    text: '```mermaid\nflowchart LR\n    A[Start] --> B[Process]\n    B --> C[Done]\n```',
    selStart: 11,
    selEnd: 69,
  },
  chart: {
    text: '```chart\n{\n  "type": "bar",\n  "data": {\n    "labels": ["Q1", "Q2", "Q3", "Q4"],\n    "datasets": [\n      { "label": "Value", "data": [12, 19, 15, 28] }\n    ]\n  }\n}\n```',
    selStart: 12,
    selEnd: 162,
  },
  hr: {
    text: '---',
    selStart: 3,
    selEnd: 3,
  },
};

/**
 * Handles Tab / Shift+Tab indentation for single or multi-line selections.
 */
export function handleTabIndent(textarea, shiftKey) {
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;

  if (start === end && !shiftKey) {
    applyEdit(textarea, start, end, '  ', 2, 2);
    return;
  }

  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const nlAfter = value.indexOf('\n', end);
  const lineEnd = nlAfter === -1 ? value.length : nlAfter;
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const nextLines = shiftKey
    ? lines.map((l) => l.replace(/^ {1,2}|\t/, ''))
    : lines.map((l) => `  ${l}`);
  const nextBlock = nextLines.join('\n');
  applyEdit(textarea, lineStart, lineEnd, nextBlock, 0, nextBlock.length);
}

/**
 * Continues bullet, numbered, task list, and blockquote prefixes when pressing Enter.
 * Returns true if the event was handled.
 */
export function handleSmartEnter(textarea) {
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start !== end) return false;

  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const lineBefore = value.slice(lineStart, start);

  // Task list: "- [ ] item" or "- [x] item"
  const taskMatch = /^(\s*)([-*+])\s\[[ xX]\]\s(.*)$/.exec(lineBefore);
  if (taskMatch) {
    if (!taskMatch[3].trim()) {
      applyEdit(textarea, lineStart, start, '', 0, 0);
      return true;
    }
    const next = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
    applyEdit(textarea, start, end, next, next.length, next.length);
    return true;
  }

  // Unordered list: "- item"
  const ulMatch = /^(\s*)([-*+])\s(.*)$/.exec(lineBefore);
  if (ulMatch) {
    if (!ulMatch[3].trim()) {
      applyEdit(textarea, lineStart, start, '', 0, 0);
      return true;
    }
    const next = `\n${ulMatch[1]}${ulMatch[2]} `;
    applyEdit(textarea, start, end, next, next.length, next.length);
    return true;
  }

  // Ordered list: "1. item"
  const olMatch = /^(\s*)(\d+)\.\s(.*)$/.exec(lineBefore);
  if (olMatch) {
    if (!olMatch[3].trim()) {
      applyEdit(textarea, lineStart, start, '', 0, 0);
      return true;
    }
    const next = `\n${olMatch[1]}${Number(olMatch[2]) + 1}. `;
    applyEdit(textarea, start, end, next, next.length, next.length);
    return true;
  }

  // Blockquote: "> line"
  const bqMatch = /^(\s*>+\s?)(.*)$/.exec(lineBefore);
  if (bqMatch) {
    if (!bqMatch[2].trim()) {
      applyEdit(textarea, lineStart, start, '', 0, 0);
      return true;
    }
    const next = `\n${bqMatch[1]}`;
    applyEdit(textarea, start, end, next, next.length, next.length);
    return true;
  }

  return false;
}

export function getCursorStats(textarea) {
  const value = textarea.value || '';
  const start = textarea.selectionStart || 0;
  const end = textarea.selectionEnd || 0;
  const before = value.slice(0, start);
  const line = before.split('\n').length;
  const col = start - before.lastIndexOf('\n');
  const lines = value.split('\n').length;
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const selected = Math.max(0, end - start);
  return { line, col, lines, words, selected };
}
