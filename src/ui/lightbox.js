import { renderMermaidSvg } from '../renderer/mermaid.js';

function getSvgDimensions(svg) {
  const vb = svg.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) {
    return { width: vb.width, height: vb.height };
  }
  const attr = svg.getAttribute('viewBox');
  if (attr) {
    const parts = attr.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const rect = svg.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height };
  }
  try {
    const bbox = svg.getBBox();
    if (bbox.width > 0 && bbox.height > 0) {
      return { width: bbox.width, height: bbox.height };
    }
  } catch {
    // Ignore if hidden/detached
  }
  return { width: 800, height: 450 };
}

function sizeSvgToViewport(svgEl) {
  const { width: natW, height: natH } = getSvgDimensions(svgEl);
  if (!svgEl.getAttribute('viewBox') && natW > 0 && natH > 0) {
    svgEl.setAttribute('viewBox', `0 0 ${natW} ${natH}`);
  }

  const maxW = Math.max(240, window.innerWidth * 0.86 - 48);
  const maxH = Math.max(180, window.innerHeight * 0.78 - 48);
  const fitScale = Math.min(maxW / natW, maxH / natH);
  const scale = Math.min(fitScale, 3);
  const targetW = Math.max(1, Math.round(natW * scale));
  const targetH = Math.max(1, Math.round(natH * scale));

  svgEl.setAttribute('width', String(targetW));
  svgEl.setAttribute('height', String(targetH));
  svgEl.style.width = `${targetW}px`;
  svgEl.style.height = `${targetH}px`;
  svgEl.style.maxWidth = 'none';
  svgEl.style.maxHeight = 'none';
  svgEl.classList.add('mdr-lightbox-svg');
}

export function createLightboxController({ lightbox, lightboxCloseBtn, lightboxBody, lightboxCaption }) {
  function open(contentEl, captionText = '') {
    lightboxBody.innerHTML = '';
    lightboxBody.appendChild(contentEl);
    lightboxCaption.textContent = captionText;
    lightboxCaption.hidden = !captionText;
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  /**
   * Opens a Mermaid diagram by re-rendering it natively with a fresh unique ID
   * so all Mermaid <style> selectors, text colors, markers, and arrowheads stay intact.
   */
  async function openMermaid(source, isDark, fallbackSvg = null, captionText = 'Mermaid Diagram') {
    const frame = document.createElement('div');
    frame.className = 'mdr-lightbox-svg-frame';

    if (source && source.trim()) {
      try {
        const svgMarkup = await renderMermaidSvg(source, isDark, 'mdr-mermaid-lb');
        frame.innerHTML = svgMarkup;
        const svgEl = frame.querySelector('svg');
        if (svgEl) {
          open(frame, captionText);
          sizeSvgToViewport(svgEl);
          return;
        }
      } catch {
        // Fall through to clone fallback below
      }
    }

    if (fallbackSvg) {
      const clone = fallbackSvg.cloneNode(true);
      frame.appendChild(clone);
      open(frame, captionText);
      sizeSvgToViewport(clone);
    }
  }

  function close() {
    lightbox.hidden = true;
    lightboxBody.innerHTML = '';
    document.body.style.overflow = '';
  }

  lightboxCloseBtn.addEventListener('click', close);
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox || e.target === lightboxBody) close();
  });

  return {
    open,
    openMermaid,
    close,
    isOpen: () => !lightbox.hidden,
  };
}
