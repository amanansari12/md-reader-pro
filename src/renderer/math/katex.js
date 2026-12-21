import katex from 'katex';
import { escapeHtml, decodeBasicEntities } from '../../shared/text.js';

/**
 * Extracts clean plain text from Marked inline tokens without duplicating
 * KaTeX MathML + HTML output.
 */
export function extractPlainFromTokens(tokens) {
  if (!Array.isArray(tokens)) return '';
  let out = '';
  for (const token of tokens) {
    if (!token) continue;
    if (token.type?.startsWith('math')) {
      out += token.text || '';
    } else if (token.type === 'codespan' || token.type === 'escape' || token.type === 'image') {
      out += token.text || '';
    } else if (token.type === 'br') {
      out += ' ';
    } else if (Array.isArray(token.tokens)) {
      out += extractPlainFromTokens(token.tokens);
    } else if (typeof token.text === 'string') {
      out += token.text;
    } else if (typeof token.raw === 'string') {
      out += token.raw.replace(/<[^>]+>/g, '');
    }
  }
  return decodeBasicEntities(out.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

/**
 * Renders a LaTeX expression with KaTeX safely.
 */
export function renderKatex(tex, displayMode = false) {
  const trimmed = String(tex || '').trim();
  if (!trimmed) return '';
  try {
    return katex.renderToString(trimmed, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch (err) {
    return `<span class="mdr-math-error" title="${escapeHtml(err?.message || 'Invalid LaTeX')}">${escapeHtml(trimmed)}</span>`;
  }
}

export function countPrecedingBackslashes(str, idx) {
  let count = 0;
  for (let i = idx - 1; i >= 0 && str[i] === '\\'; i--) count++;
  return count;
}

/**
 * Finds the next occurrence of a marker that sits at the start of a line
 * (preceded by start-of-string or newline, with at most 3 leading spaces).
 */
export function findLineStart(src, marker) {
  let idx = src.indexOf(marker);
  while (idx !== -1) {
    const lineStart = src.lastIndexOf('\n', idx - 1) + 1;
    const prefix = src.slice(lineStart, idx);
    if (/^ {0,3}$/.test(prefix)) {
      return lineStart;
    }
    idx = src.indexOf(marker, idx + marker.length);
  }
  return undefined;
}

export function findUnescapedMarker(src, marker) {
  let idx = src.indexOf(marker);
  while (idx !== -1) {
    if (countPrecedingBackslashes(src, idx) % 2 === 1) {
      idx = src.indexOf(marker, idx + marker.length);
      continue;
    }
    return idx;
  }
  return undefined;
}

export function findClosingSingleDollar(src, startIdx) {
  if (startIdx >= src.length || /\s/.test(src[startIdx])) return -1;
  let i = startIdx;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === '\n' && src[i + 1] === '\n') return -1;
    if (ch === '$') {
      const prev = src[i - 1];
      const next = src[i + 1];
      if (!/\s/.test(prev) && (!next || !/[0-9]/.test(next))) {
        return i;
      }
      // Unescaped '$' is invalid inside KaTeX math mode, so this opening '$'
      // is likely a currency amount (e.g. "$5 and $x = 1$") rather than math.
      return -1;
    }
    i++;
  }
  return -1;
}

export function findClosingDoubleDollar(src, startIdx) {
  let i = startIdx;
  while (i < src.length - 1) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '$' && src[i + 1] === '$') {
      return i;
    }
    i++;
  }
  return -1;
}

export function findClosingInlineParen(src, startIdx) {
  let i = startIdx;
  while (i < src.length - 1) {
    if (src[i] === '\\' && src[i + 1] === ')') {
      return i;
    }
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    i++;
  }
  return -1;
}
