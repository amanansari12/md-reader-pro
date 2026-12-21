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

const UNSAFE_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function getPalette(isDark) {
  return isDark ? PALETTE_DARK : PALETTE_LIGHT;
}

export function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildThemeOptions(type, isDark) {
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
            family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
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

export function applyDefaultColors(config, isDark) {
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
