import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

const PALETTE_LIGHT = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#e11d48',
  '#7c3aed',
  '#059669',
  '#0284c7',
  '#c026d3',
  '#ea580c',
  '#4f46e5',
];

const PALETTE_DARK = [
  '#60a5fa',
  '#2dd4bf',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
  '#34d399',
  '#38bdf8',
  '#e879f9',
  '#fb923c',
  '#818cf8',
];

const activeCharts = new WeakMap();

export function getPalette(isDark) {
  return isDark ? PALETTE_DARK : PALETTE_LIGHT;
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function destroyChartOn(canvas) {
  const existing = activeCharts.get(canvas);
  if (existing) {
    existing.destroy();
    activeCharts.delete(canvas);
  }
}

export function destroyAllCharts(root) {
  const canvases = root.querySelectorAll('canvas');
  canvases.forEach((canvas) => destroyChartOn(canvas));
}

function buildThemeOptions(type, isDark) {
  const textColor = isDark ? '#cbd5e1' : '#334155';
  const mutedColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.18)';
  const tooltipBg = isDark ? '#0f172a' : '#1e293b';

  const radialTypes = new Set(['pie', 'doughnut', 'polarArea']);
  const radarType = type === 'radar';

  const base = {
    responsive: true,
    maintainAspectRatio: true,
    aspectRatio: radialTypes.has(type) || radarType ? 1.8 : 2.1,
    animation: { duration: 300 },
    plugins: {
      legend: {
        labels: {
          color: textColor,
          font: {
            family:
              '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            size: 12,
          },
          usePointStyle: true,
          padding: 14,
        },
      },
      tooltip: {
        backgroundColor: tooltipBg,
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0',
        padding: 10,
        cornerRadius: 8,
      },
    },
  };

  if (radarType) {
    base.scales = {
      r: {
        angleLines: { color: gridColor },
        grid: { color: gridColor },
        pointLabels: { color: textColor, font: { size: 12 } },
        ticks: { color: mutedColor, backdropColor: 'transparent' },
      },
    };
  } else if (!radialTypes.has(type)) {
    base.scales = {
      x: {
        grid: { color: gridColor },
        ticks: { color: mutedColor },
      },
      y: {
        beginAtZero: true,
        grid: { color: gridColor },
        ticks: { color: mutedColor },
      },
    };
  }

  return base;
}

const UNSAFE_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function deepMerge(target, source) {
  const out = { ...target };
  if (!source || typeof source !== 'object') return out;
  for (const [key, val] of Object.entries(source)) {
    if (UNSAFE_MERGE_KEYS.has(key)) continue;
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      out[key] &&
      typeof out[key] === 'object' &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMerge(out[key], val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function applyDefaultColors(config, isDark) {
  const palette = getPalette(isDark);
  const data = config.data || {};
  const datasets = Array.isArray(data.datasets) ? data.datasets : [];
  const type = config.type || 'bar';
  const multiColor = ['pie', 'doughnut', 'polarArea'].includes(type);

  datasets.forEach((ds, idx) => {
    const color = palette[idx % palette.length];
    if (multiColor) {
      if (!ds.backgroundColor) {
        const len = Array.isArray(ds.data) ? ds.data.length : palette.length;
        ds.backgroundColor = Array.from(
          { length: len },
          (_, i) => hexToRgba(palette[i % palette.length], isDark ? 0.82 : 0.85)
        );
      }
      if (!ds.borderColor) {
        ds.borderColor = isDark ? '#0f172a' : '#ffffff';
        ds.borderWidth = ds.borderWidth ?? 2;
      }
    } else {
      if (!ds.borderColor) ds.borderColor = color;
      if (!ds.backgroundColor) {
        ds.backgroundColor =
          type === 'line' || type === 'radar'
            ? hexToRgba(color, isDark ? 0.22 : 0.16)
            : hexToRgba(color, isDark ? 0.78 : 0.82);
      }
      if (type === 'bar' && ds.borderRadius === undefined) {
        ds.borderRadius = 5;
      }
      if (type === 'line' && ds.tension === undefined) {
        ds.tension = 0.3;
      }
    }
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders all ```chart / ```chartjs blocks inside root.
 */
export function renderChartBlocks(root, isDark, getSource) {
  const hosts = root.querySelectorAll('.mdr-chart-host');
  hosts.forEach((host) => {
    const source = getSource ? getSource(host) : host.getAttribute('data-source') || '';
    const canvasWrap = host.querySelector('.mdr-chart-canvas-wrap');
    if (!canvasWrap) return;

    let rawConfig;
    try {
      rawConfig = JSON.parse(source);
    } catch (err) {
      host.classList.add('mdr-diagram-error');
      canvasWrap.innerHTML = `<div class="mdr-diagram-error-msg"><strong>Chart JSON error:</strong> ${escapeHtml(err?.message || String(err))}<pre><code>${escapeHtml(source)}</code></pre></div>`;
      return;
    }

    if (!rawConfig || typeof rawConfig !== 'object' || !rawConfig.data) {
      host.classList.add('mdr-diagram-error');
      canvasWrap.innerHTML = `<div class="mdr-diagram-error-msg"><strong>Chart config error:</strong> Expected a JSON object with <code>"type"</code> and <code>"data"</code> properties.</div>`;
      return;
    }

    host.classList.remove('mdr-diagram-error');
    const config = structuredClone(rawConfig);
    config.type = config.type || 'bar';

    // Support friendly 'area' alias
    if (config.type === 'area') {
      config.type = 'line';
      if (Array.isArray(config.data?.datasets)) {
        config.data.datasets.forEach((ds) => {
          if (ds.fill === undefined) ds.fill = true;
        });
      }
    }

    applyDefaultColors(config, isDark);
    const themeOptions = buildThemeOptions(config.type, isDark);
    config.options = deepMerge(themeOptions, config.options);

    let canvas = canvasWrap.querySelector('canvas');
    if (!canvas) {
      canvasWrap.innerHTML = '';
      canvas = document.createElement('canvas');
      canvasWrap.appendChild(canvas);
    } else {
      destroyChartOn(canvas);
    }

    try {
      const chart = new Chart(canvas, config);
      activeCharts.set(canvas, chart);
    } catch (err) {
      host.classList.add('mdr-diagram-error');
      canvasWrap.innerHTML = `<div class="mdr-diagram-error-msg"><strong>Chart render error:</strong> ${escapeHtml(err?.message || String(err))}</div>`;
    }
  });
}

/**
 * Parses a numeric cell value (handles $, €, £, %, commas, parentheses for negatives).
 */
export function parseNumericCell(text) {
  if (!text) return null;
  let cleaned = String(text).trim();
  if (!cleaned) return null;
  // Ignore plain dashes
  if (/^[-–—]$/.test(cleaned)) return null;
  let negative = false;
  if (/^\(.*\)$/.test(cleaned)) {
    negative = true;
    cleaned = cleaned.slice(1, -1);
  }
  cleaned = cleaned.replace(/[$€£¥₹,\s%]/g, '');
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return negative ? -num : num;
}

/**
 * Extracts structured chartable data from an HTML <table> element.
 * Returns null if the table has fewer than 2 rows or no numeric columns.
 */
export function extractTableData(table) {
  const headerCells = Array.from(table.querySelectorAll('thead th'));
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
  if (!headerCells.length || bodyRows.length < 1) return null;

  const headers = headerCells.map((th) => th.textContent.trim());
  const rows = bodyRows.map((tr) =>
    Array.from(tr.querySelectorAll('td, th')).map((td) => td.textContent.trim())
  );

  // Identify numeric columns (at least 60% of non-empty values parse as numbers)
  const numericCols = [];
  for (let c = 0; c < headers.length; c++) {
    let valid = 0;
    let nonEmpty = 0;
    for (const row of rows) {
      const val = row[c] ?? '';
      if (val.trim()) {
        nonEmpty++;
        if (parseNumericCell(val) !== null) valid++;
      }
    }
    if (nonEmpty > 0 && valid / nonEmpty >= 0.6) {
      numericCols.push(c);
    }
  }

  if (!numericCols.length) return null;

  // Prefer first non-numeric column as label column, else column 0
  const labelCol =
    headers.findIndex((_, idx) => !numericCols.includes(idx)) >= 0
      ? headers.findIndex((_, idx) => !numericCols.includes(idx))
      : 0;

  // If labelCol was numeric and there are other numeric cols, exclude labelCol from series
  const seriesCols = numericCols.filter((c) => c !== labelCol);
  if (!seriesCols.length) return null;

  return { headers, rows, labelCol, seriesCols };
}

/**
 * Renders an interactive Chart.js chart derived from extracted table data.
 */
export function renderTableChart(canvas, tableData, chartType, isDark, selectedSeriesCols) {
  destroyChartOn(canvas);

  const { headers, rows, labelCol, seriesCols } = tableData;
  const activeCols =
    Array.isArray(selectedSeriesCols) && selectedSeriesCols.length > 0
      ? selectedSeriesCols
      : seriesCols;

  const labels = rows.map((r, i) => r[labelCol] || `Row ${i + 1}`);
  const palette = getPalette(isDark);

  let effectiveType = chartType;
  let fill = false;
  let indexAxis = 'x';

  if (chartType === 'area') {
    effectiveType = 'line';
    fill = true;
  } else if (chartType === 'horizontalBar') {
    effectiveType = 'bar';
    indexAxis = 'y';
  }

  const radial = ['pie', 'doughnut', 'polarArea'].includes(effectiveType);

  const colsToUse = radial ? [activeCols[0]] : activeCols;
  const datasets = colsToUse.map((colIdx, i) => {
    const color = palette[i % palette.length];
    return {
      label: headers[colIdx] || `Series ${i + 1}`,
      data: rows.map((r) => parseNumericCell(r[colIdx]) ?? 0),
      fill,
      borderColor: radial ? (isDark ? '#0f172a' : '#ffffff') : color,
      backgroundColor: radial
        ? labels.map((_, idx) => hexToRgba(palette[idx % palette.length], isDark ? 0.82 : 0.86))
        : hexToRgba(color, effectiveType === 'line' || effectiveType === 'radar' ? (isDark ? 0.24 : 0.16) : isDark ? 0.8 : 0.84),
      borderWidth: radial ? 2 : effectiveType === 'line' ? 2.5 : 1,
      borderRadius: effectiveType === 'bar' ? 5 : 0,
      tension: effectiveType === 'line' ? 0.3 : 0,
    };
  });

  const options = buildThemeOptions(effectiveType, isDark);
  if (indexAxis === 'y') {
    options.indexAxis = 'y';
  }

  const chart = new Chart(canvas, {
    type: effectiveType,
    data: { labels, datasets },
    options,
  });
  activeCharts.set(canvas, chart);
  return chart;
}
