import { Tokenizer } from 'marked';
import {
  countPrecedingBackslashes,
  findClosingSingleDollar,
  findClosingDoubleDollar,
  findClosingInlineParen,
} from './katex.js';

function escapeBarePipes(segment) {
  let out = '';
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === '|' && countPrecedingBackslashes(segment, i) % 2 === 0) {
      out += '\\|';
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Escapes unescaped `|` characters inside inline math ($...$, $$...$$, \(...\))
 * and inline code spans (`...`) on a GFM table line so Marked does not split
 * through formulas such as $|x|$ or $P(A|B)$.
 */
export function protectTablePipes(line) {
  let out = '';
  let i = 0;
  const len = line.length;

  while (i < len) {
    const ch = line[i];

    if (ch === '\\' && i + 1 < len) {
      if (line[i + 1] === '(') {
        const end = findClosingInlineParen(line, i + 2);
        if (end !== -1) {
          out += escapeBarePipes(line.slice(i, end + 2));
          i = end + 2;
          continue;
        }
      }
      out += line[i] + line[i + 1];
      i += 2;
      continue;
    }

    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < len && line[i + tickLen] === '`') tickLen++;
      const fence = line.slice(i, i + tickLen);
      let j = i + tickLen;
      let closeIdx = -1;
      while (j < len) {
        const found = line.indexOf(fence, j);
        if (found === -1) break;
        const beforeOk = found === 0 || line[found - 1] !== '`';
        const afterOk = found + tickLen >= len || line[found + tickLen] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = found;
          break;
        }
        j = found + 1;
      }
      if (closeIdx !== -1) {
        out += escapeBarePipes(line.slice(i, closeIdx + tickLen));
        i = closeIdx + tickLen;
        continue;
      }
      out += fence;
      i += tickLen;
      continue;
    }

    if (ch === '$' && line[i + 1] === '$') {
      const end = findClosingDoubleDollar(line, i + 2);
      if (end !== -1 && line.slice(i + 2, end).trim()) {
        out += escapeBarePipes(line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
      out += '$$';
      i += 2;
      continue;
    }

    if (ch === '$') {
      const end = findClosingSingleDollar(line, i + 1);
      if (end !== -1) {
        out += escapeBarePipes(line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Custom Marked `table` tokenizer wrapper that protects unescaped `|` characters
 * inside inline math and inline code spans before delegating to Marked's table parser.
 */
export function createTableTokenizer() {
  return function table(src) {
    const nl1 = src.indexOf('\n');
    if (nl1 === -1) return false;
    const line1 = src.slice(0, nl1);
    if (!line1.includes('|')) return false;

    const nl2 = src.indexOf('\n', nl1 + 1);
    const line2 = nl2 === -1 ? src.slice(nl1 + 1) : src.slice(nl1 + 1, nl2);
    if (!/^ {0,3}\|?[\s:]*-+[\s:]*(?:\|[\s:]*-+[\s:]*)*\|?[ \t]*$/.test(line2)) {
      return false;
    }

    const origLines = src.split('\n');
    const rewrittenLines = [];
    let changed = false;
    for (let i = 0; i < origLines.length; i++) {
      const line = origLines[i];
      if (i === 1) {
        rewrittenLines.push(line);
        continue;
      }
      if (i > 1 && (!line.trim() || !line.includes('|'))) {
        break;
      }
      const safe = protectTablePipes(line);
      if (safe !== line) changed = true;
      rewrittenLines.push(safe);
    }

    if (!changed) return false;

    const rewrittenBlock = rewrittenLines.join('\n');
    const suffix = origLines.length > rewrittenLines.length ? '\n' : '';
    const token = Tokenizer.prototype.table.call(this, rewrittenBlock + suffix);
    if (!token) return false;

    // Restore exact original raw slice length so Marked's lexer advances correctly.
    const hasTrailingNl = token.raw.endsWith('\n');
    const consumedLines = (hasTrailingNl ? token.raw.slice(0, -1) : token.raw).split('\n').length;
    token.raw = origLines.slice(0, consumedLines).join('\n') + (hasTrailingNl ? '\n' : '');
    return token;
  };
}
