import { escapeHtml } from '../../shared/text.js';
import {
  renderKatex,
  findLineStart,
  findUnescapedMarker,
  countPrecedingBackslashes,
  findClosingSingleDollar,
} from './katex.js';

/**
 * Custom marked extensions for LaTeX math:
 * - Block: $$...$$, \[...\], and \begin{env}...\end{env}
 * - Inline: $$...$$, \(...\), and $...$ (Pandoc/GitHub-style rules)
 */
export function createMathExtensions() {
  const blockDollar = {
    name: 'mathBlockDollar',
    level: 'block',
    start(src) {
      return findLineStart(src, '$$');
    },
    tokenizer(src) {
      const match = /^ {0,3}\$\$([\s\S]*?)\$\$[ \t]*(?:\n+|$)/.exec(src);
      if (match) {
        return {
          type: 'mathBlockDollar',
          raw: match[0],
          text: match[1].trim(),
        };
      }
      return undefined;
    },
    renderer(token) {
      return `<div class="mdr-math-block" data-tex="${escapeHtml(token.text)}">${renderKatex(token.text, true)}</div>\n`;
    },
  };

  const blockBracket = {
    name: 'mathBlockBracket',
    level: 'block',
    start(src) {
      return findLineStart(src, '\\[');
    },
    tokenizer(src) {
      const match = /^ {0,3}\\\[([\s\S]*?)\\\][ \t]*(?:\n+|$)/.exec(src);
      if (match) {
        return {
          type: 'mathBlockBracket',
          raw: match[0],
          text: match[1].trim(),
        };
      }
      return undefined;
    },
    renderer(token) {
      return `<div class="mdr-math-block" data-tex="${escapeHtml(token.text)}">${renderKatex(token.text, true)}</div>\n`;
    },
  };

  const blockEnv = {
    name: 'mathBlockEnv',
    level: 'block',
    start(src) {
      return findLineStart(src, '\\begin{');
    },
    tokenizer(src) {
      const match = /^ {0,3}(\\begin\{(equation\*?|align\*?|alignat\*?|gather\*?|multline\*?|eqnarray\*?|cases|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|CD)\}[\s\S]*?\\end\{\2\})[ \t]*(?:\n+|$)/.exec(src);
      if (match) {
        return {
          type: 'mathBlockEnv',
          raw: match[0],
          text: match[1].trim(),
        };
      }
      return undefined;
    },
    renderer(token) {
      return `<div class="mdr-math-block" data-tex="${escapeHtml(token.text)}">${renderKatex(token.text, true)}</div>\n`;
    },
  };

  const inlineDoubleDollar = {
    name: 'mathInlineDouble',
    level: 'inline',
    start(src) {
      return findUnescapedMarker(src, '$$');
    },
    tokenizer(src) {
      const match = /^\$\$([^\n]+?)\$\$/.exec(src);
      if (match && match[1].trim()) {
        return {
          type: 'mathInlineDouble',
          raw: match[0],
          text: match[1].trim(),
        };
      }
      return undefined;
    },
    renderer(token) {
      return `<span class="mdr-math-inline-display">${renderKatex(token.text, true)}</span>`;
    },
  };

  const inlineParen = {
    name: 'mathInlineParen',
    level: 'inline',
    start(src) {
      return findUnescapedMarker(src, '\\(');
    },
    tokenizer(src) {
      const match = /^\\\(([\s\S]+?)\\\)/.exec(src);
      if (match) {
        return {
          type: 'mathInlineParen',
          raw: match[0],
          text: match[1].trim(),
        };
      }
      return undefined;
    },
    renderer(token) {
      return `<span class="mdr-math-inline">${renderKatex(token.text, false)}</span>`;
    },
  };

  const inlineDollar = {
    name: 'mathInlineDollar',
    level: 'inline',
    start(src) {
      let idx = src.indexOf('$');
      while (idx !== -1) {
        if (countPrecedingBackslashes(src, idx) % 2 === 1) {
          idx = src.indexOf('$', idx + 1);
          continue;
        }
        if (src[idx + 1] === '$') {
          idx = src.indexOf('$', idx + 2);
          continue;
        }
        return idx;
      }
      return undefined;
    },
    tokenizer(src) {
      if (!src.startsWith('$') || src.startsWith('$$')) return undefined;
      const closeIdx = findClosingSingleDollar(src, 1);
      if (closeIdx === -1) return undefined;
      const content = src.slice(1, closeIdx);
      return {
        type: 'mathInlineDollar',
        raw: src.slice(0, closeIdx + 1),
        text: content.trim(),
      };
    },
    renderer(token) {
      return `<span class="mdr-math-inline">${renderKatex(token.text, false)}</span>`;
    },
  };

  return [
    blockDollar,
    blockBracket,
    blockEnv,
    inlineDoubleDollar,
    inlineParen,
    inlineDollar,
  ];
}
