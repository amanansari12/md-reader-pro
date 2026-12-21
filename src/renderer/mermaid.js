import mermaid from 'mermaid';

let currentThemeKey = null;
let renderCounter = 0;

function getThemeVariables(isDark) {
  if (isDark) {
    return {
      darkMode: true,
      background: '#1e2024',
      // Primary nodes — Mica sky-blue accent
      primaryColor: '#1b3146',
      primaryTextColor: '#f3f7fb',
      primaryBorderColor: '#60cdff',
      // Secondary nodes — subtle teal accent
      secondaryColor: '#163536',
      secondaryTextColor: '#e6fffa',
      secondaryBorderColor: '#2dd4bf',
      // Clusters / subgraphs / tertiary
      tertiaryColor: '#24272f',
      tertiaryTextColor: '#e2e8f0',
      tertiaryBorderColor: '#3f4b5e',
      // General text, nodes, lines & arrowheads
      textColor: '#f1f5f9',
      mainBkg: '#1b3146',
      nodeBorder: '#60cdff',
      nodeTextColor: '#f3f7fb',
      lineColor: '#60cdff',
      arrowheadColor: '#60cdff',
      edgeLabelBackground: '#24272f',
      clusterBkg: '#20232a',
      clusterBorder: '#3f4b5e',
      titleColor: '#f8fafc',
      // Sequence diagrams
      actorBkg: '#1b3146',
      actorBorder: '#60cdff',
      actorTextColor: '#f3f7fb',
      actorLineColor: '#52627a',
      signalColor: '#7dd3fc',
      signalTextColor: '#f1f5f9',
      labelBoxBkgColor: '#24272f',
      labelBoxBorderColor: '#3f4b5e',
      labelTextColor: '#e2e8f0',
      noteBkgColor: '#232f42',
      noteBorderColor: '#60cdff',
      noteTextColor: '#f1f5f9',
      // Gantt & Pie
      taskBkgColor: '#1f4e79',
      taskBorderColor: '#60cdff',
      taskTextColor: '#f8fafc',
      taskTextDarkColor: '#f3f7fb',
      taskTextOutsideColor: '#e2e8f0',
      sectionBkgColor: '#20232a',
      pieTitleTextColor: '#f8fafc',
      pieSectionTextColor: '#f8fafc',
      pieLegendTextColor: '#e2e8f0',
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      fontSize: '14px',
    };
  }

  return {
    darkMode: false,
    background: '#ffffff',
    // Primary nodes — Fluent blue accent
    primaryColor: '#eff6ff',
    primaryTextColor: '#0f172a',
    primaryBorderColor: '#2563eb',
    // Secondary nodes — Fluent teal accent
    secondaryColor: '#f0fdfa',
    secondaryTextColor: '#0f172a',
    secondaryBorderColor: '#0d9488',
    // Clusters / subgraphs / tertiary
    tertiaryColor: '#f8fafc',
    tertiaryTextColor: '#1e293b',
    tertiaryBorderColor: '#cbd5e1',
    // General text, nodes, lines & arrowheads
    textColor: '#0f172a',
    mainBkg: '#eff6ff',
    nodeBorder: '#2563eb',
    nodeTextColor: '#0f172a',
    lineColor: '#2563eb',
    arrowheadColor: '#2563eb',
    edgeLabelBackground: '#f8fafc',
    clusterBkg: '#f8fafc',
    clusterBorder: '#cbd5e1',
    titleColor: '#0f172a',
    // Sequence diagrams
    actorBkg: '#eff6ff',
    actorBorder: '#2563eb',
    actorTextColor: '#0f172a',
    actorLineColor: '#94a3b8',
    signalColor: '#2563eb',
    signalTextColor: '#0f172a',
    labelBoxBkgColor: '#f1f5f9',
    labelBoxBorderColor: '#cbd5e1',
    labelTextColor: '#0f172a',
    noteBkgColor: '#fef9c3',
    noteBorderColor: '#eab308',
    noteTextColor: '#0f172a',
    // Gantt & Pie
    taskBkgColor: '#2563eb',
    taskBorderColor: '#1d4ed8',
    taskTextColor: '#ffffff',
    taskTextDarkColor: '#0f172a',
    taskTextOutsideColor: '#1e293b',
    sectionBkgColor: '#f1f5f9',
    pieTitleTextColor: '#0f172a',
    pieSectionTextColor: '#ffffff',
    pieLegendTextColor: '#1e293b',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    fontSize: '14px',
  };
}

function ensureMermaid(isDark) {
  const targetKey = isDark ? 'dark' : 'light';
  if (currentThemeKey === targetKey) return;
  currentThemeKey = targetKey;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    flowchart: { useMaxWidth: true, htmlLabels: true, curve: 'basis' },
    sequence: { useMaxWidth: true },
    gantt: { useMaxWidth: true },
    themeVariables: getThemeVariables(isDark),
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders a single Mermaid diagram cleanly with a unique DOM id.
 * Returns the rendered `<svg>` element (or throws on syntax error).
 */
export async function renderMermaidSvg(code, isDark, prefix = 'mdr-mermaid') {
  ensureMermaid(isDark);
  const id = `${prefix}-${++renderCounter}-${Date.now()}`;
  try {
    const { svg } = await mermaid.render(id, code);
    return svg;
  } catch (err) {
    const orphan = document.getElementById(`d${id}`) || document.getElementById(id);
    if (orphan) orphan.remove();
    throw err;
  }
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
