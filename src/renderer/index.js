import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import { createMathExtensions, createTableTokenizer, extractPlainFromTokens, tryRenderInlineCodeFormula } from './math.js';
import { renderMermaidBlocks } from './mermaid.js';
import { renderChartBlocks, destroyAllCharts } from './charts.js';
import { injectKatexFonts } from './fonts.js';
import {
  escapeHtml,
  decodeBasicEntities,
  safeDecodeURIComponent,
  slugify,
} from '../shared/text.js';

function collapsePathSegments(path) {
  const parts = [];
  for (const seg of String(path || '').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
      else parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function lookupAsset(assetMap, key) {
  if (!key) return null;
  if (assetMap.has(key)) return assetMap.get(key);
  const lower = key.toLowerCase();
  for (const [k, blobUrl] of assetMap.entries()) {
    if (k.toLowerCase() === lower) return blobUrl;
  }
  return null;
}

/**
 * Resolves a relative image or link URL against baseUrl or a local assetMap (blob URLs from drag-and-drop).
 */
export function resolveAssetUrl(rawUrl, baseUrl, assetMap, assetBasePath = '') {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('chrome-extension://') ||
    trimmed.startsWith('#')
  ) {
    return trimmed;
  }

  // Decode percent-encoded Windows backslashes (%5C emitted by marked) before resolving paths
  const slashed = trimmed.replace(/\\/g, '/').replace(/%5c/gi, '/');
  if (/^[a-zA-Z]:\//.test(slashed)) {
    try {
      return new URL(`file:///${slashed}`).href;
    } catch {
      return trimmed;
    }
  }

  // Check drag-and-drop / folder asset map (file-relative, root-relative, then basename fallback)
  if (assetMap && assetMap.size > 0) {
    // Strip ?query/#hash before decoding so encoded %23 stays part of the filename
    const pathOnly = slashed.split(/[?#]/)[0];
    const decoded = safeDecodeURIComponent(pathOnly).replace(/\\/g, '/');
    const isRootRelative = decoded.startsWith('/');
    const directKey = collapsePathSegments(decoded);

    if (!isRootRelative && assetBasePath) {
      const baseDir = collapsePathSegments(assetBasePath.replace(/\\/g, '/'))
        .split('/')
        .slice(0, -1)
        .join('/');
      const resolvedKey = collapsePathSegments(baseDir ? `${baseDir}/${decoded}` : decoded);
      const hit = lookupAsset(assetMap, resolvedKey);
      if (hit) return hit;
    }

    const directHit =
      lookupAsset(assetMap, directKey) ||
      (directKey !== decoded ? lookupAsset(assetMap, decoded) : null);
    if (directHit) return directHit;

    const baseName = directKey.toLowerCase().split('/').pop();
    if (baseName) {
      for (const [key, blobUrl] of assetMap.entries()) {
        if (key.toLowerCase().split('/').pop() === baseName) return blobUrl;
      }
    }
  }

  if (baseUrl) {
    try {
      return new URL(slashed, baseUrl).href;
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}

// WeakMap storing raw Mermaid & Chart.js block sources outside DOM attributes
// so DOMPurify never strips arrows (`-->`), quotes, or HTML-like syntax.
const blockSourceMap = new WeakMap();
const renderSeqMap = new WeakMap();

export function getBlockSource(el) {
  if (!el) return '';
  return blockSourceMap.get(el) || el.getAttribute('data-source') || '';
}

/**
 * Parses Markdown into sanitized HTML + extracted TOC headings + raw visual block sources.
 */
export function parseMarkdown(markdown, { baseUrl = '', assetMap = null, assetBasePath = '' } = {}) {
  const normalizedMd = String(markdown || '').replace(/\r\n?/g, '\n');
  const headings = [];
  const usedSlugs = new Map();
  const blocks = new Map();
  let blockSeq = 0;

  const uniqueSlug = (text) => {
    const base = slugify(text);
    const count = usedSlugs.get(base) || 0;
    usedSlugs.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  const markedInstance = new Marked({
    gfm: true,
    breaks: false,
    pedantic: false,
  });

  markedInstance.use({
    extensions: createMathExtensions(),
    tokenizer: {
      table: createTableTokenizer(),
    },
    renderer: {
      codespan({ text }) {
        const rendered = tryRenderInlineCodeFormula(text);
        return rendered || false;
      },

      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const plain =
          extractPlainFromTokens(tokens) ||
          decodeBasicEntities(html.replace(/<[^>]+>/g, '').trim());
        const id = uniqueSlug(plain);
        headings.push({ id, text: plain, depth });
        return `<h${depth} id="${escapeHtml(id)}"><a class="mdr-heading-anchor" href="#${escapeHtml(id)}" aria-label="Link to ${escapeHtml(plain)}">#</a>${html}</h${depth}>\n`;
      },

      code({ text, lang }) {
        const language = (lang || '').trim().toLowerCase().split(/\s+/)[0];

        if (language === 'mermaid') {
          const blockId = `mdr-b-${++blockSeq}`;
          blocks.set(blockId, text);
          return `<div class="mdr-diagram-card mdr-mermaid-host" data-block-id="${blockId}">
            <div class="mdr-diagram-toolbar">
              <span class="mdr-diagram-badge">Mermaid</span>
              <div class="mdr-diagram-actions">
                <button type="button" class="mdr-mini-btn" data-action="copy-source" title="Copy Mermaid source">Source</button>
                <button type="button" class="mdr-mini-btn" data-action="copy-svg" title="Copy SVG code">Copy SVG</button>
                <button type="button" class="mdr-mini-btn" data-action="download-svg" title="Download SVG file">SVG</button>
                <button type="button" class="mdr-mini-btn" data-action="expand-diagram" title="Expand diagram">Expand</button>
              </div>
            </div>
            <div class="mdr-mermaid-canvas"></div>
          </div>\n`;
        }

        if (language === 'chart' || language === 'chartjs') {
          const blockId = `mdr-b-${++blockSeq}`;
          blocks.set(blockId, text);
          return `<div class="mdr-diagram-card mdr-chart-host" data-block-id="${blockId}">
            <div class="mdr-diagram-toolbar">
              <span class="mdr-diagram-badge">Chart.js</span>
              <div class="mdr-diagram-actions">
                <button type="button" class="mdr-mini-btn" data-action="copy-source" title="Copy chart JSON">JSON</button>
                <button type="button" class="mdr-mini-btn" data-action="download-chart" title="Download chart PNG">PNG</button>
              </div>
            </div>
            <div class="mdr-chart-canvas-wrap"><canvas></canvas></div>
          </div>\n`;
        }

        let highlighted;
        let displayLang = language || 'text';
        if (language && hljs.getLanguage(language)) {
          try {
            highlighted = hljs.highlight(text, { language }).value;
          } catch {
            highlighted = escapeHtml(text);
          }
        } else {
          try {
            const auto = hljs.highlightAuto(text);
            highlighted = auto.value;
            if (!language && auto.language) displayLang = auto.language;
          } catch {
            highlighted = escapeHtml(text);
          }
        }

        return `<div class="mdr-code-block" data-lang="${escapeHtml(displayLang)}">
          <div class="mdr-code-header">
            <span class="mdr-code-lang">${escapeHtml(displayLang)}</span>
            <button type="button" class="mdr-mini-btn" data-action="copy-code">Copy</button>
          </div>
          <pre><code class="hljs language-${escapeHtml(displayLang)}">${highlighted}</code></pre>
        </div>\n`;
      },

      image({ href, title, text }) {
        const resolved = resolveAssetUrl(href, baseUrl, assetMap, assetBasePath);
        const alt = escapeHtml(text || '');
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        const captionHtml = text
          ? `<figcaption class="mdr-img-caption">${alt}</figcaption>`
          : '';
        return `<figure class="mdr-img-figure"><img class="mdr-img" src="${escapeHtml(resolved)}" alt="${alt}"${titleAttr} data-orig-src="${escapeHtml(href || '')}" loading="lazy" />${captionHtml}</figure>`;
      },

      table(token) {
        const headerHtml = token.header
          .map((cell, idx) => {
            const align = token.align[idx];
            const alignAttr = align ? ` style="text-align:${align}"` : '';
            return `<th${alignAttr} data-col-idx="${idx}"><span class="mdr-th-inner">${this.parser.parseInline(cell.tokens)}<span class="mdr-sort-icon" aria-hidden="true"></span></span></th>`;
          })
          .join('');

        const bodyHtml = token.rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell, idx) => {
                  const align = token.align[idx];
                  const alignAttr = align ? ` style="text-align:${align}"` : '';
                  return `<td${alignAttr}>${this.parser.parseInline(cell.tokens)}</td>`;
                })
                .join('')}</tr>`
          )
          .join('');

        return `<div class="mdr-table-card">
          <div class="mdr-table-toolbar">
            <span class="mdr-table-meta"></span>
            <div class="mdr-table-actions">
              <button type="button" class="mdr-mini-btn" data-action="toggle-table-chart" hidden>Chart</button>
              <button type="button" class="mdr-mini-btn" data-action="copy-csv">Copy CSV</button>
            </div>
          </div>
          <div class="mdr-table-scroll">
            <table class="mdr-table">
              <thead><tr>${headerHtml}</tr></thead>
              <tbody>${bodyHtml}</tbody>
            </table>
          </div>
          <div class="mdr-table-chart-panel" hidden></div>
        </div>\n`;
      },

      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const rawHref = href || '';
        const isAnchor = rawHref.startsWith('#');
        const resolved = isAnchor ? rawHref : resolveAssetUrl(rawHref, baseUrl, assetMap, assetBasePath);
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        const externalAttr =
          !isAnchor && /^https?:\/\//i.test(resolved)
            ? ' target="_blank" rel="noopener noreferrer"'
            : '';
        return `<a href="${escapeHtml(resolved)}"${titleAttr}${externalAttr}>${text}</a>`;
      },
    },
  });

  const rawHtml = markedInstance.parse(normalizedMd);

  // Sanitize HTML while allowing KaTeX MathML/SVG, data: images, and our structural attributes
  const sanitized = DOMPurify.sanitize(rawHtml, {
    ADD_TAGS: [
      'math',
      'semantics',
      'mrow',
      'mi',
      'mo',
      'mn',
      'msup',
      'msub',
      'msubsup',
      'mfrac',
      'mroot',
      'msqrt',
      'mtable',
      'mtr',
      'mtd',
      'mtext',
      'mspace',
      'mover',
      'munder',
      'munderover',
      'mpadded',
      'menclose',
      'mstyle',
      'annotation',
      'svg',
      'path',
      'line',
      'rect',
      'circle',
      'polygon',
      'polyline',
      'g',
      'use',
      'defs',
      'canvas',
      'figure',
      'figcaption',
      'button',
      'input',
    ],
    ADD_ATTR: [
      'target',
      'rel',
      'data-block-id',
      'data-source',
      'data-action',
      'data-lang',
      'data-tex',
      'data-col-idx',
      'data-orig-src',
      'aria-hidden',
      'aria-label',
      'loading',
      'hidden',
      'viewBox',
      'xmlns',
      'preserveAspectRatio',
      'd',
      'fill',
      'stroke',
      'stroke-width',
      'stroke-linecap',
      'stroke-linejoin',
      'x',
      'y',
      'x1',
      'x2',
      'y1',
      'y2',
      'width',
      'height',
      'rx',
      'ry',
      'cx',
      'cy',
      'r',
      'transform',
      'encoding',
      'checked',
      'disabled',
      'type',
      'colspan',
      'rowspan',
      'style',
    ],
    ALLOW_DATA_ATTR: true,
    ADD_URI_SAFE_ATTR: ['d', 'viewBox', 'preserveAspectRatio', 'transform'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|file|data|blob|chrome-extension):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  });

  return { html: sanitized, headings, blocks };
}

/**
 * Rewrites any raw HTML <img> tags inside the rendered container (e.g. from inline HTML in Markdown).
 */
export function enhanceImages(root, { baseUrl = '', assetMap = null, assetBasePath = '' } = {}) {
  const imgs = root.querySelectorAll('img');
  imgs.forEach((img) => {
    const raw = img.getAttribute('data-orig-src') || img.getAttribute('src') || '';
    if (raw && !img.getAttribute('src')?.startsWith('blob:')) {
      const resolved = resolveAssetUrl(raw, baseUrl, assetMap, assetBasePath);
      if (resolved && resolved !== img.getAttribute('src')) {
        img.setAttribute('src', resolved);
      }
    }
    img.classList.add('mdr-img');

    if (img.dataset.mdrImgBound) return;
    img.dataset.mdrImgBound = '1';

    img.addEventListener('error', () => {
      if (img.dataset.mdrFailed) return;
      img.dataset.mdrFailed = '1';
      img.classList.add('mdr-img-broken');
      const fallback = document.createElement('div');
      fallback.className = 'mdr-img-fallback';
      const orig = img.getAttribute('data-orig-src') || img.getAttribute('src') || '';
      const alt = img.getAttribute('alt') || 'Image';
      fallback.innerHTML = `<span class="mdr-img-fallback-icon">🖼</span><div><strong>${escapeHtml(alt)}</strong><div class="mdr-img-fallback-src">Could not load: <code>${escapeHtml(orig)}</code></div></div>`;
      img.replaceWith(fallback);
    });
  });
}

/**
 * Full async post-render pipeline: fonts, HTML injection, image resolution, Chart.js, Mermaid.
 */
export async function renderInto(container, markdown, options = {}) {
  injectKatexFonts();
  const seq = (renderSeqMap.get(container) || 0) + 1;
  renderSeqMap.set(container, seq);
  const isCancelled = () => renderSeqMap.get(container) !== seq;

  const { isDark = false, baseUrl = '', assetMap = null, assetBasePath = '' } = options;
  const { html, headings, blocks } = parseMarkdown(markdown, { baseUrl, assetMap, assetBasePath });

  destroyAllCharts(container);
  container.innerHTML = html;

  // Bind raw Mermaid & Chart.js sources via WeakMap (immune to DOMPurify attribute filtering)
  container.querySelectorAll('[data-block-id]').forEach((el) => {
    const id = el.getAttribute('data-block-id');
    if (id && blocks.has(id)) {
      blockSourceMap.set(el, blocks.get(id));
    }
  });

  enhanceImages(container, { baseUrl, assetMap, assetBasePath });
  renderChartBlocks(container, isDark, getBlockSource);
  await renderMermaidBlocks(container, isDark, getBlockSource, isCancelled);
  return { headings, stale: isCancelled() };
}

/**
 * Re-renders theme-sensitive visualizations (Mermaid + Chart.js) without re-parsing Markdown.
 */
export async function rethemeVisuals(container, isDark) {
  renderChartBlocks(container, isDark, getBlockSource);
  await renderMermaidBlocks(container, isDark, getBlockSource);
}
