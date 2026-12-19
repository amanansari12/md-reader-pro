// Runtime injector for KaTeX @font-face declarations using chrome.runtime.getURL.
// This ensures KaTeX fonts load properly on file://, http(s)://, and chrome-extension:// pages.

import katexFontRules from '../generated/katex-fonts.js';

let injected = false;

export function injectKatexFonts() {
  if (injected) return;
  injected = true;

  if (typeof document === 'undefined') return;
  const styleId = 'mdr-katex-fonts';
  if (document.getElementById(styleId)) return;

  const getUrl = (file) => {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
        return chrome.runtime.getURL(`fonts/${file}`);
      }
    } catch {
      // Fallback for non-extension preview
    }
    return `fonts/${file}`;
  };

  const css = katexFontRules
    .map(
      (f) =>
        `@font-face{font-family:${f.family};font-style:${f.style};font-weight:${f.weight};font-display:swap;src:url("${getUrl(f.file)}") format("woff2");}`
    )
    .join('\n');

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
}
