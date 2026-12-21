import { cloneHeadingContent } from './dom-utils.js';

export function createTocController({
  articleEl,
  tocListEl,
  isRawView,
  onVisibilityChange,
}) {
  let currentHeadings = [];
  let tocHeadingEls = [];
  let tocLinkMap = new Map();
  let activeTocId = null;
  let tocClickLockId = null;
  let isProgrammaticScroll = false;
  let scrollEndTimer = null;
  let markerOffset = 40;
  let spyRaf = 0;

  function releaseLock() {
    clearTimeout(scrollEndTimer);
    scrollEndTimer = null;
    isProgrammaticScroll = false;
    tocClickLockId = null;
  }

  function setActiveLink(id) {
    if (!id || id === activeTocId) return;
    activeTocId = id;
    let activeLink = null;
    tocLinkMap.forEach((a, key) => {
      const isMatch = key === id;
      a.classList.toggle('is-active', isMatch);
      if (isMatch) activeLink = a;
    });
    if (activeLink && !tocListEl.hidden) {
      const listRect = tocListEl.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      if (listRect.height > 0) {
        if (linkRect.top < listRect.top + 8) {
          tocListEl.scrollTop += linkRect.top - listRect.top - 16;
        } else if (linkRect.bottom > listRect.bottom - 8) {
          tocListEl.scrollTop += linkRect.bottom - listRect.bottom + 16;
        }
      }
    }
  }

  function findActiveHeadingId() {
    if (!tocHeadingEls.length || isRawView()) return null;
    const marker = markerOffset;
    let lo = 0;
    let hi = tocHeadingEls.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tocHeadingEls[mid].getBoundingClientRect().top <= marker) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best >= 0 ? tocHeadingEls[best].id : tocHeadingEls[0].id;
  }

  function updateActiveHeading() {
    if (tocClickLockId) {
      setActiveLink(tocClickLockId);
      return;
    }
    const id = findActiveHeadingId();
    if (id) setActiveLink(id);
  }

  function scheduleScrollSpyUpdate() {
    if (spyRaf) return;
    spyRaf = requestAnimationFrame(() => {
      spyRaf = 0;
      updateActiveHeading();
    });
  }

  function lockForProgrammaticScroll(id, delayMs = 180) {
    tocClickLockId = id;
    isProgrammaticScroll = true;
    clearTimeout(scrollEndTimer);
    scrollEndTimer = setTimeout(() => {
      isProgrammaticScroll = false;
      scrollEndTimer = null;
    }, delayMs);
    setActiveLink(id);
  }

  function scrollToHeading(target, id, behavior = 'smooth') {
    if (!target || !id) return;
    lockForProgrammaticScroll(id, 180);
    target.scrollIntoView({ behavior, block: 'start' });
    history.replaceState(null, '', `#${encodeURIComponent(id)}`);
  }

  function filterByQuery(query) {
    const q = query.trim().toLowerCase();
    const links = tocListEl.querySelectorAll('.mdr-toc-link');
    links.forEach((link) => {
      const text = (link.getAttribute('data-search-text') || link.textContent || '').toLowerCase();
      link.hidden = Boolean(q && !text.includes(q));
    });
  }

  function setupScrollSpy() {
    tocHeadingEls = Array.from(
      articleEl.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
    );
    tocLinkMap = new Map();
    tocListEl.querySelectorAll('.mdr-toc-link').forEach((a) => {
      tocLinkMap.set(a.getAttribute('data-target'), a);
    });
    if (!tocHeadingEls.length) return;

    const scrollMarginTop = parseFloat(getComputedStyle(tocHeadingEls[0]).scrollMarginTop) || 20;
    markerOffset = scrollMarginTop + 20;
    updateActiveHeading();
  }

  function build(headings) {
    currentHeadings = headings;
    releaseLock();
    activeTocId = null;
    if (!headings.length) {
      tocHeadingEls = [];
      tocLinkMap = new Map();
      tocListEl.innerHTML = '<div class="mdr-toc-empty">No headings found</div>';
      onVisibilityChange();
      return;
    }
    const minDepth = Math.min(...headings.map((h) => h.depth));
    const headingElMap = new Map();
    articleEl
      .querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
      .forEach((el) => headingElMap.set(el.id, el));

    const frag = document.createDocumentFragment();
    for (const h of headings) {
      const level = Math.max(0, Math.min(4, h.depth - minDepth));
      const a = document.createElement('a');
      a.className = `mdr-toc-link mdr-toc-l${level}`;
      a.href = `#${h.id}`;
      a.setAttribute('data-target', h.id);
      a.title = h.text;

      const sourceEl = headingElMap.get(h.id);
      if (sourceEl) {
        const { frag: content, hasMath, visibleText } = cloneHeadingContent(sourceEl);
        if (hasMath) a.classList.add('has-math');
        a.appendChild(content);
        const searchParts = [h.text];
        if (visibleText && visibleText.toLowerCase() !== h.text.toLowerCase()) {
          searchParts.push(visibleText);
        }
        a.setAttribute('data-search-text', searchParts.join(' '));
      } else {
        a.textContent = h.text;
        a.setAttribute('data-search-text', h.text);
      }

      frag.appendChild(a);
    }

    tocListEl.innerHTML = '';
    tocListEl.appendChild(frag);
    onVisibilityChange();
    setupScrollSpy();
  }

  function handleScroll() {
    if (isProgrammaticScroll) {
      clearTimeout(scrollEndTimer);
      scrollEndTimer = setTimeout(() => {
        isProgrammaticScroll = false;
        scrollEndTimer = null;
      }, 160);
    } else {
      tocClickLockId = null;
      scheduleScrollSpyUpdate();
    }
  }

  function handleScrollEnd() {
    clearTimeout(scrollEndTimer);
    scrollEndTimer = null;
    isProgrammaticScroll = false;
  }

  function handleResize() {
    if (tocHeadingEls.length) {
      const scrollMarginTop = parseFloat(getComputedStyle(tocHeadingEls[0]).scrollMarginTop) || 20;
      markerOffset = scrollMarginTop + 20;
    }
  }

  // Smooth TOC scrolling
  tocListEl.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-target]');
    if (!link) return;
    e.preventDefault();
    const id = link.getAttribute('data-target');
    const target = document.getElementById(id);
    if (target) {
      scrollToHeading(target, id, 'smooth');
    }
  });

  return {
    build,
    filterByQuery,
    releaseLock,
    lockForProgrammaticScroll,
    scrollToHeading,
    handleScroll,
    handleScrollEnd,
    handleResize,
    getHeadings: () => currentHeadings,
    hasHeadings: () => currentHeadings.length > 0,
  };
}
