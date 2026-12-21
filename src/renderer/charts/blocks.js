import { Chart, registerables } from 'chart.js';
import { escapeHtml } from '../../shared/text.js';
import { buildThemeOptions, deepMerge, applyDefaultColors } from './theme.js';

Chart.register(...registerables);

export const activeCharts = new WeakMap();

export function destroyChartOn(canvas) {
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
