import { cloneHeadingContent } from './dom-utils.js';

export function createSeekbarController({
  articleEl,
  rawViewEl,
  vscrollEl,
  vscrollTrack,
  vscrollTicks,
  vscrollThumb,
  vscrollTip,
  scrollTopBtn,
  progressBar,
  isRawView,
  getHeadings,
  onScroll,
  onBeforeScroll,
  onJumpToHeading,
}) {
  let isScrubbing = false;
  let scrubGrabOffset = 0;
  let tickEntries = [];
  let thumbH = 36;
  let tickRaf = 0;

  function getActiveSectionEntry(scrollTop) {
    if (isRawView() || !tickEntries.length) return null;
    const marker = scrollTop + window.innerHeight * 0.25;
    let entry = tickEntries[0];
    for (const item of tickEntries) {
      if (item.top <= marker) entry = item;
      else break;
    }
    return entry;
  }

  function showSeekTip(ratio, scrollTop) {
    const pct = Math.round(ratio * 100);
    const entry = getActiveSectionEntry(scrollTop);
    vscrollTip.innerHTML = '';
    if (entry?.el) {
      const pctSpan = document.createElement('span');
      pctSpan.textContent = `${pct}% · `;
      vscrollTip.appendChild(pctSpan);
      const { frag } = cloneHeadingContent(entry.el);
      vscrollTip.appendChild(frag);
    } else if (entry?.text) {
      vscrollTip.textContent = `${pct}% · ${entry.text}`;
    } else {
      vscrollTip.textContent = `${pct}%`;
    }
    const trackH = vscrollTrack.clientHeight;
    const travel = Math.max(1, trackH - thumbH);
    const centerY = ratio * travel + thumbH / 2;
    const clampedY = Math.max(14, Math.min(trackH - 14, centerY));
    vscrollTip.style.top = `${clampedY}px`;
    vscrollTip.hidden = false;
  }

  function hideSeekTip() {
    if (!isScrubbing) vscrollTip.hidden = true;
  }

  function updateUI() {
    const docHeight = document.documentElement.scrollHeight;
    const winHeight = window.innerHeight;
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const max = Math.max(0, docHeight - winHeight);
    const ratio = max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 0;

    progressBar.style.width = `${ratio * 100}%`;
    scrollTopBtn.classList.toggle('is-visible', scrollTop > 320);

    const trackH = vscrollTrack.clientHeight;
    if (max <= 4 || trackH <= 0) {
      vscrollEl.classList.add('is-hidden');
      vscrollEl.setAttribute('aria-valuenow', '0');
      return;
    }

    vscrollEl.classList.remove('is-hidden');
    thumbH = Math.max(32, Math.min(trackH * 0.8, (winHeight / docHeight) * trackH));
    const travel = Math.max(1, trackH - thumbH);
    const thumbTop = ratio * travel;

    vscrollThumb.style.height = `${thumbH}px`;
    vscrollThumb.style.transform = `translateY(${thumbTop}px)`;
    vscrollEl.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));

    if (isScrubbing) {
      showSeekTip(ratio, scrollTop);
    }

    onScroll();
  }

  function rebuildTicks() {
    cancelAnimationFrame(tickRaf);
    tickRaf = requestAnimationFrame(() => {
      vscrollTicks.innerHTML = '';
      tickEntries = [];
      if (isRawView()) {
        updateUI();
        return;
      }

      const docHeight = document.documentElement.scrollHeight;
      const winHeight = window.innerHeight;
      const max = Math.max(0, docHeight - winHeight);
      if (max <= 4) {
        updateUI();
        return;
      }

      let headingEls = Array.from(articleEl.querySelectorAll('h1[id], h2[id], h3[id]'));
      if (headingEls.length > 28) {
        headingEls = Array.from(articleEl.querySelectorAll('h1[id], h2[id]'));
      }
      if (headingEls.length > 36) {
        headingEls = headingEls.slice(0, 36);
      }

      const headingTextMap = new Map(getHeadings().map((h) => [h.id, h.text]));
      const frag = document.createDocumentFragment();
      for (const h of headingEls) {
        const rect = h.getBoundingClientRect();
        const top = rect.top + (window.scrollY || document.documentElement.scrollTop);
        const text =
          headingTextMap.get(h.id) ||
          cloneHeadingContent(h).visibleText ||
          (h.textContent || '').replace(/^#\s*/, '').trim();
        const ratio = Math.min(1, Math.max(0, top / docHeight));
        const depth = Number(h.tagName.slice(1)) || 2;
        tickEntries.push({ el: h, top, text, ratio, depth });

        const tick = document.createElement('button');
        tick.type = 'button';
        tick.className = `mdr-vscroll-tick mdr-vscroll-tick-h${Math.min(3, depth)}`;
        tick.style.top = `${ratio * 100}%`;
        tick.title = text;
        tick.setAttribute('aria-label', `Jump to ${text}`);
        tick.addEventListener('pointerdown', (e) => e.stopPropagation());
        tick.addEventListener('click', (e) => {
          e.stopPropagation();
          onJumpToHeading(h, h.id);
        });
        frag.appendChild(tick);
      }
      vscrollTicks.appendChild(frag);
      updateUI();
    });
  }

  function seekByClientY(clientY, grabOffset = thumbH / 2) {
    const rect = vscrollTrack.getBoundingClientRect();
    const docHeight = document.documentElement.scrollHeight;
    const max = Math.max(0, docHeight - window.innerHeight);
    if (max <= 0 || rect.height <= 0) return;

    const travel = Math.max(1, rect.height - thumbH);
    const desiredTop = clientY - rect.top - grabOffset;
    const ratio = Math.min(1, Math.max(0, desiredTop / travel));
    const targetScroll = ratio * max;
    window.scrollTo({ top: targetScroll, behavior: 'instant' });
    showSeekTip(ratio, targetScroll);
  }

  vscrollTrack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    onBeforeScroll();
    isScrubbing = true;
    vscrollEl.classList.add('is-scrubbing');
    document.body.classList.add('mdr-is-scrubbing');

    if (e.target === vscrollThumb) {
      const thumbRect = vscrollThumb.getBoundingClientRect();
      scrubGrabOffset = e.clientY - thumbRect.top;
    } else {
      scrubGrabOffset = thumbH / 2;
      seekByClientY(e.clientY, scrubGrabOffset);
    }

    try {
      vscrollTrack.setPointerCapture(e.pointerId);
    } catch {
      // Fallback handled by window listeners
    }
  });

  vscrollTrack.addEventListener('pointermove', (e) => {
    if (isScrubbing) {
      seekByClientY(e.clientY, scrubGrabOffset);
      return;
    }
    const rect = vscrollTrack.getBoundingClientRect();
    const docHeight = document.documentElement.scrollHeight;
    const max = Math.max(0, docHeight - window.innerHeight);
    if (max <= 0 || rect.height <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    showSeekTip(ratio, ratio * max);
  });

  const endScrub = (e) => {
    if (!isScrubbing) return;
    isScrubbing = false;
    vscrollEl.classList.remove('is-scrubbing');
    document.body.classList.remove('mdr-is-scrubbing');
    try {
      if (e?.pointerId !== undefined) vscrollTrack.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    hideSeekTip();
  };

  vscrollTrack.addEventListener('pointerup', endScrub);
  vscrollTrack.addEventListener('pointercancel', endScrub);
  vscrollTrack.addEventListener('pointerleave', hideSeekTip);

  scrollTopBtn.addEventListener('click', () => {
    onBeforeScroll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Keep seekbar synced when article height changes (images load, charts expand, editor updates)
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => rebuildTicks());
    ro.observe(articleEl);
    ro.observe(rawViewEl);
  }

  return {
    updateUI,
    rebuildTicks,
  };
}
