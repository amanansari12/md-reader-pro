import faviconDataUri from '../generated/favicon.js';

export function csvCell(text) {
  const s = String(text ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Extracts clean text from a table cell without duplicating KaTeX MathML + HTML output.
 */
export function extractCellText(cell) {
  if (!cell) return '';
  if (typeof cell.querySelector !== 'function' || !cell.querySelector('.katex')) {
    return cell.textContent || '';
  }
  const clone = cell.cloneNode(true);
  clone.querySelectorAll('.katex').forEach((node) => {
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (tex !== undefined && tex !== null) {
      node.replaceWith(tex);
    } else {
      node.querySelectorAll('.katex-mathml').forEach((m) => m.remove());
    }
  });
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}

export function tableToCsv(table) {
  const lines = [];
  const headCells = table.querySelectorAll(':scope > thead > tr > th, :scope > thead > tr > td');
  const head = Array.from(headCells).map((th) => csvCell(extractCellText(th)));
  if (head.length) lines.push(head.join(','));
  table.querySelectorAll(':scope > tbody > tr').forEach((tr) => {
    const row = Array.from(tr.querySelectorAll(':scope > td, :scope > th')).map((td) =>
      csvCell(extractCellText(td))
    );
    lines.push(row.join(','));
  });
  return lines.join('\n');
}

const copyFeedbackState = new WeakMap();

export async function copyText(text, btn, tempLabel = 'Copied!') {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = Boolean(document.execCommand('copy'));
      ta.remove();
    } catch {
      copied = false;
    }
  }
  if (btn) {
    const prev = copyFeedbackState.get(btn);
    if (prev?.timer) clearTimeout(prev.timer);
    const orig = prev?.origLabel ?? btn.textContent;
    btn.textContent = copied ? tempLabel : 'Copy failed';
    btn.classList.toggle('is-copied', copied);
    const timer = setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove('is-copied');
      copyFeedbackState.delete(btn);
    }, 1400);
    copyFeedbackState.set(btn, { origLabel: orig, timer });
  }
  return copied;
}

export function ensureFavicon() {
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
 * Clones sanitized heading contents for display inside TOC links or tooltips,
 * removing anchor links and duplicate IDs and unwrapping nested <a> tags.
 */
export function cloneHeadingContent(headingEl) {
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

  const hasMath = Boolean(
    clone.querySelector('.katex, .mdr-math-inline, .mdr-math-inline-display, .mdr-math-error')
  );
  const textClone = clone.cloneNode(true);
  textClone.querySelectorAll('.katex-mathml').forEach((n) => n.remove());
  const visibleText = (textClone.textContent || '').replace(/\s+/g, ' ').trim();

  while (clone.firstChild) frag.appendChild(clone.firstChild);
  return { frag, hasMath, visibleText };
}
