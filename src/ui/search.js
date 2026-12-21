import { escapeRegExp } from '../shared/text.js';

const SEARCH_HIT_HIGHLIGHT = 'mdr-search-hit';
const SEARCH_CURRENT_HIGHLIGHT = 'mdr-search-current';
const SEARCH_SKIP_SELECTOR =
  'script, style, svg, canvas, .katex, .mdr-diagram-toolbar, .mdr-code-header, .mdr-table-toolbar, .mdr-table-chart-panel, .mdr-heading-anchor';
const MAX_SEARCH_HITS = 5000;
const MAX_HIGHLIGHT_RANGES = 1000;
const MAX_FALLBACK_MARKS = 500;

export function createSearchController({
  articleEl,
  searchToggleBtn,
  searchBox,
  searchInput,
  searchClearBtn,
  searchMeta,
  searchCountEl,
  searchPrevBtn,
  searchNextBtn,
  getSidebarTab,
  isRawView,
  onFilterToc,
  onFilterFiles,
  onBeforeScroll,
  onEnsureSidebarOpen,
  onVisibilityChange,
}) {
  const supportsCustomHighlight =
    typeof CSS !== 'undefined' &&
    typeof CSS.highlights !== 'undefined' &&
    typeof Highlight === 'function';

  let searchOpen = false;
  let searchHits = [];
  let searchHitsCapped = false;
  let fallbackMarks = [];
  let activeHitIdx = -1;
  let lastSearchQuery = '';
  let searchDebounce = null;

  function findMatchOffsets(text, lower, trimmed, lowerQuery, maxRemaining) {
    const offsets = [];
    if (maxRemaining <= 0) return offsets;
    const qLen = trimmed.length;

    if (lower.length === text.length && lowerQuery.length === qLen) {
      let start = 0;
      let matchIdx = lower.indexOf(lowerQuery, start);
      while (matchIdx !== -1 && offsets.length < maxRemaining) {
        offsets.push([matchIdx, matchIdx + qLen]);
        start = matchIdx + qLen;
        matchIdx = lower.indexOf(lowerQuery, start);
      }
      return offsets;
    }

    // Rare Unicode case-folding fallback where lowercased length differs from UTF-16 length
    const re = new RegExp(escapeRegExp(trimmed), 'gi');
    let match;
    while ((match = re.exec(text)) !== null && offsets.length < maxRemaining) {
      if (!match[0].length) {
        re.lastIndex++;
        continue;
      }
      offsets.push([match.index, match.index + match[0].length]);
    }
    return offsets;
  }

  function clearHighlights() {
    if (supportsCustomHighlight) {
      CSS.highlights.delete(SEARCH_HIT_HIGHLIGHT);
      CSS.highlights.delete(SEARCH_CURRENT_HIGHLIGHT);
    }
    if (fallbackMarks.length > 0) {
      const parents = new Set();
      for (let i = 0; i < fallbackMarks.length; i++) {
        const mark = fallbackMarks[i];
        const parent = mark.parentNode;
        if (!parent) continue;
        parents.add(parent);
        parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      }
      for (const parent of parents) {
        parent.normalize();
      }
      fallbackMarks = [];
    }
    searchHits = [];
    searchHitsCapped = false;
    activeHitIdx = -1;
  }

  function formatMatchCount(activeIndex, total, capped) {
    const suffix = capped ? '+' : '';
    if (!total) return '0 matches';
    return `${(activeIndex + 1).toLocaleString()} / ${total.toLocaleString()}${suffix}`;
  }

  function scrollRangeIntoView(range) {
    if (!range?.startContainer?.isConnected) return;
    const rect = range.getBoundingClientRect();
    onBeforeScroll();
    if (rect.width === 0 && rect.height === 0) {
      range.startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // Skip scrolling if the match is already comfortably visible
    if (rect.top >= 80 && rect.bottom <= window.innerHeight - 40) return;
    const targetTop =
      (window.scrollY || document.documentElement.scrollTop) +
      rect.top -
      Math.max(80, window.innerHeight * 0.35);
    window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }

  function createHitRange(hit) {
    if (!hit?.node?.isConnected) return null;
    const len = hit.node.nodeValue?.length ?? 0;
    if (hit.start < 0 || hit.end > len || hit.start >= hit.end) return null;
    const range = document.createRange();
    range.setStart(hit.node, hit.start);
    range.setEnd(hit.node, hit.end);
    return range;
  }

  function setActiveHit(index, shouldScroll = true) {
    if (!searchHits.length) {
      activeHitIdx = -1;
      searchCountEl.textContent = '0 matches';
      return;
    }

    const nextIdx = ((index % searchHits.length) + searchHits.length) % searchHits.length;

    if (supportsCustomHighlight) {
      activeHitIdx = nextIdx;
      const hit = searchHits[activeHitIdx];
      const range = hit.range || createHitRange(hit);
      if (range) {
        const currentHighlight = new Highlight();
        currentHighlight.priority = 1;
        currentHighlight.add(range);
        CSS.highlights.set(SEARCH_CURRENT_HIGHLIGHT, currentHighlight);
        if (shouldScroll) scrollRangeIntoView(range);
      }
      searchCountEl.textContent = formatMatchCount(activeHitIdx, searchHits.length, searchHitsCapped);
      return;
    }

    if (activeHitIdx >= 0 && searchHits[activeHitIdx]) {
      searchHits[activeHitIdx].classList.remove('is-current');
    }
    activeHitIdx = nextIdx;
    const hit = searchHits[activeHitIdx];
    hit.classList.add('is-current');
    searchCountEl.textContent = formatMatchCount(activeHitIdx, searchHits.length, searchHitsCapped);
    if (shouldScroll) {
      onBeforeScroll();
      hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function collectSearchTextNodes(root) {
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.hidden || node.matches(SEARCH_SKIP_SELECTOR)) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          if (!node.nodeValue || !node.nodeValue.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }
    return nodes;
  }

  function run(query, { autoScroll = true } = {}) {
    clearTimeout(searchDebounce);
    searchDebounce = null;
    clearHighlights();
    lastSearchQuery = query;

    const trimmed = query.trim();
    searchClearBtn.hidden = !query;

    if (getSidebarTab() === 'files') {
      searchMeta.hidden = true;
      onFilterFiles(trimmed);
      return;
    }

    onFilterToc(trimmed);

    if (!trimmed) {
      searchMeta.hidden = true;
      return;
    }

    searchMeta.hidden = false;
    const lowerQuery = trimmed.toLowerCase();
    const textNodes = collectSearchTextNodes(articleEl);

    if (supportsCustomHighlight) {
      const allHighlight = new Highlight();
      allHighlight.priority = 0;
      let highlightedCount = 0;

      for (let i = 0; i < textNodes.length; i++) {
        const node = textNodes[i];
        const text = node.nodeValue;
        const lower = text.toLowerCase();
        if (!lower.includes(lowerQuery)) continue;

        const remaining = MAX_SEARCH_HITS - searchHits.length;
        if (remaining <= 0) {
          searchHitsCapped = true;
          break;
        }

        const offsets = findMatchOffsets(text, lower, trimmed, lowerQuery, remaining + 1);
        for (let j = 0; j < offsets.length; j++) {
          if (searchHits.length >= MAX_SEARCH_HITS) {
            searchHitsCapped = true;
            break;
          }
          const [start, end] = offsets[j];
          const hit = { node, start, end, range: null };
          if (highlightedCount < MAX_HIGHLIGHT_RANGES) {
            const range = document.createRange();
            range.setStart(node, start);
            range.setEnd(node, end);
            hit.range = range;
            allHighlight.add(range);
            highlightedCount++;
          }
          searchHits.push(hit);
        }
        if (searchHitsCapped) break;
      }

      if (highlightedCount > 0) {
        CSS.highlights.set(SEARCH_HIT_HIGHLIGHT, allHighlight);
      }
    } else {
      for (let i = 0; i < textNodes.length; i++) {
        const node = textNodes[i];
        const text = node.nodeValue;
        const lower = text.toLowerCase();
        if (!lower.includes(lowerQuery)) continue;

        const remaining = MAX_FALLBACK_MARKS - searchHits.length;
        if (remaining <= 0) {
          searchHitsCapped = true;
          break;
        }

        const offsets = findMatchOffsets(text, lower, trimmed, lowerQuery, remaining + 1);
        if (!offsets.length) continue;

        const frag = document.createDocumentFragment();
        let cursor = 0;
        for (let j = 0; j < offsets.length; j++) {
          if (searchHits.length >= MAX_FALLBACK_MARKS) {
            searchHitsCapped = true;
            break;
          }
          const [start, end] = offsets[j];
          if (start > cursor) {
            frag.appendChild(document.createTextNode(text.slice(cursor, start)));
          }
          const mark = document.createElement('mark');
          mark.className = 'mdr-search-hit';
          mark.textContent = text.slice(start, end);
          frag.appendChild(mark);
          searchHits.push(mark);
          fallbackMarks.push(mark);
          cursor = end;
        }
        if (cursor < text.length) {
          frag.appendChild(document.createTextNode(text.slice(cursor)));
        }
        node.parentNode?.replaceChild(frag, node);
        if (searchHitsCapped) break;
      }
    }

    if (searchHits.length > 0) {
      setActiveHit(0, autoScroll && !isRawView());
    } else {
      searchCountEl.textContent = '0 matches';
    }
  }

  function open(focusInput = true) {
    searchOpen = true;
    searchBox.hidden = false;
    searchToggleBtn.classList.add('is-active');
    onEnsureSidebarOpen();
    onVisibilityChange();
    if (focusInput) {
      requestAnimationFrame(() => {
        searchInput.focus();
        searchInput.select();
      });
    }
  }

  function close() {
    clearTimeout(searchDebounce);
    searchDebounce = null;
    lastSearchQuery = '';
    searchOpen = false;
    searchBox.hidden = true;
    searchToggleBtn.classList.remove('is-active');
    searchInput.value = '';
    searchClearBtn.hidden = true;
    searchMeta.hidden = true;
    clearHighlights();
    onFilterToc('');
    if (getSidebarTab() === 'files') {
      onFilterFiles('');
    }
    onVisibilityChange();
  }

  function resetForFilesTab() {
    clearHighlights();
    lastSearchQuery = '';
    searchMeta.hidden = true;
  }

  searchToggleBtn.addEventListener('click', () => {
    if (searchOpen) close();
    else open(true);
  });

  searchInput.addEventListener('input', () => {
    searchClearBtn.hidden = !searchInput.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => run(searchInput.value), 180);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchInput.value === lastSearchQuery && searchHits.length > 0) {
        setActiveHit(activeHitIdx + (e.shiftKey ? -1 : 1), true);
      } else {
        run(searchInput.value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (searchInput.value) {
        searchInput.value = '';
        run('');
      } else {
        close();
      }
    }
  });

  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    run('');
    searchInput.focus();
  });

  searchPrevBtn.addEventListener('click', () => {
    if (searchHits.length > 0) setActiveHit(activeHitIdx - 1, true);
  });

  searchNextBtn.addEventListener('click', () => {
    if (searchHits.length > 0) setActiveHit(activeHitIdx + 1, true);
  });

  return {
    open,
    close,
    run,
    clearHighlights,
    resetForFilesTab,
    isOpen: () => searchOpen,
    getQuery: () => searchInput.value,
    setPlaceholder: (text) => {
      searchInput.placeholder = text;
    },
  };
}
