import mermaid from 'mermaid';

let currentTheme = null;
let renderCounter = 0;

function ensureMermaid(isDark) {
  const targetTheme = isDark ? 'dark' : 'default';
  if (currentTheme === targetTheme) return;
  currentTheme = targetTheme;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: targetTheme,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    flowchart: { useMaxWidth: true, htmlLabels: true, curve: 'basis' },
    sequence: { useMaxWidth: true },
    gantt: { useMaxWidth: true },
    themeVariables: isDark
      ? {
          background: 'transparent',
          primaryColor: '#253547',
          primaryTextColor: '#f3f3f3',
          primaryBorderColor: '#60cdff',
          lineColor: '#9898a1',
          secondaryColor: '#2d2d31',
          tertiaryColor: '#232326',
        }
      : {
          background: 'transparent',
          primaryColor: '#dbeafe',
          primaryTextColor: '#0f172a',
          primaryBorderColor: '#2563eb',
          lineColor: '#475569',
          secondaryColor: '#f1f5f9',
          tertiaryColor: '#e2e8f0',
        },
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders all .mdr-mermaid-host elements inside root using Mermaid.
 */
export async function renderMermaidBlocks(root, isDark, getSource, isCancelled = null) {
  const hosts = root.querySelectorAll('.mdr-mermaid-host');
  if (!hosts.length) return;

  ensureMermaid(isDark);

  for (const host of hosts) {
    if (isCancelled?.()) return;
    const code = getSource ? getSource(host) : host.getAttribute('data-source') || '';
    const canvas = host.querySelector('.mdr-mermaid-canvas');
    if (!canvas || !code.trim()) continue;

    const id = `mdr-mermaid-${++renderCounter}-${Date.now()}`;
    try {
      const { svg } = await mermaid.render(id, code);
      if (isCancelled?.()) {
        const orphan = document.getElementById(`d${id}`) || document.getElementById(id);
        if (orphan) orphan.remove();
        return;
      }
      canvas.innerHTML = svg;
      host.classList.remove('mdr-diagram-error');
      const errBox = host.querySelector('.mdr-diagram-error-msg');
      if (errBox) errBox.remove();
    } catch (err) {
      // Clean up any orphaned Mermaid temp element on error
      const orphan = document.getElementById(`d${id}`) || document.getElementById(id);
      if (orphan) orphan.remove();
      if (isCancelled?.()) return;

      host.classList.add('mdr-diagram-error');
      canvas.innerHTML = `<div class="mdr-diagram-error-msg"><strong>Mermaid error:</strong> ${escapeHtml(err?.message || String(err))}<pre><code>${escapeHtml(code)}</code></pre></div>`;
    }
  }
}
