import katex from 'katex';

/**
 * Escapes HTML special characters for safe fallback display.
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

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
 * Finds the next occurrence of a marker that sits at the start of a line
 * (preceded by start-of-string or newline, with at most 3 leading spaces).
 */
function findLineStart(src, marker) {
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
      const idx = src.indexOf('$$');
      return idx >= 0 ? idx : undefined;
    },
    tokenizer(src) {
      const match = /^\$\$([^\n]+?)\$\$/.exec(src);
      if (match) {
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
      const idx = src.indexOf('\\(');
      return idx >= 0 ? idx : undefined;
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
        if (idx > 0 && src[idx - 1] === '\\') {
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
      if (src.length < 3 || /\s/.test(src[1])) return undefined;

      let i = 1;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '\\' && i + 1 < src.length) {
          i += 2;
          continue;
        }
        if (ch === '\n' && src[i + 1] === '\n') return undefined;
        if (ch === '$') {
          const prev = src[i - 1];
          const next = src[i + 1];
          if (!/\s/.test(prev) && (!next || !/[0-9]/.test(next))) {
            const content = src.slice(1, i);
            return {
              type: 'mathInlineDollar',
              raw: src.slice(0, i + 1),
              text: content.trim(),
            };
          }
        }
        i++;
      }
      return undefined;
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
