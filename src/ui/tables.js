import {
  extractTableData,
  renderTableChart,
  parseNumericCell,
} from '../renderer/charts.js';
import { escapeHtml } from '../shared/text.js';

const CHART_TYPES = [
  { id: 'bar', label: 'Bar' },
  { id: 'horizontalBar', label: 'H-Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Pie' },
  { id: 'doughnut', label: 'Doughnut' },
  { id: 'radar', label: 'Radar' },
];

export function createTableEnhancer({ articleEl, isDark }) {
  let activeChartPanels = [];

  function enhance() {
    activeChartPanels = [];
    const cards = articleEl.querySelectorAll('.mdr-table-card');
    cards.forEach((card) => {
      const table = card.querySelector('table.mdr-table');
      if (!table) return;
      const metaEl = card.querySelector('.mdr-table-meta');
      const chartBtn = card.querySelector('[data-action="toggle-table-chart"]');
      const chartPanel = card.querySelector('.mdr-table-chart-panel');

      const rowCount = table.querySelectorAll('tbody tr').length;
      const colCount = table.querySelectorAll('thead th').length;
      if (metaEl) {
        metaEl.textContent = `${rowCount} row${rowCount === 1 ? '' : 's'} × ${colCount} col${colCount === 1 ? '' : 's'}`;
      }

      // Bind column sorting
      const sortState = { col: -1, dir: 1 };
      const headers = table.querySelectorAll('thead th');
      headers.forEach((th, idx) => {
        th.classList.add('mdr-sortable');
        th.addEventListener('click', () => {
          const tbody = table.querySelector('tbody');
          if (!tbody) return;
          if (sortState.col === idx) {
            sortState.dir *= -1;
          } else {
            sortState.col = idx;
            sortState.dir = 1;
          }
          headers.forEach((h) => h.removeAttribute('data-sort'));
          th.setAttribute('data-sort', sortState.dir === 1 ? 'asc' : 'desc');

          const rows = Array.from(tbody.querySelectorAll('tr'));
          rows.sort((a, b) => {
            const aText = a.children[idx]?.textContent.trim() || '';
            const bText = b.children[idx]?.textContent.trim() || '';
            const aNum = parseNumericCell(aText);
            const bNum = parseNumericCell(bText);
            if (aNum !== null && bNum !== null) return (aNum - bNum) * sortState.dir;
            return aText.localeCompare(bText, undefined, { numeric: true }) * sortState.dir;
          });
          rows.forEach((r) => tbody.appendChild(r));

          // Update chart if panel is open
          const panelEntry = activeChartPanels.find((p) => p.card === card);
          if (panelEntry && !chartPanel.hidden) {
            panelEntry.refresh();
          }
        });
      });

      // Enable instant table charting if numeric columns exist
      const extracted = extractTableData(table);
      if (extracted && chartBtn && chartPanel) {
        chartBtn.hidden = false;
        let currentType = 'bar';
        let selectedSeries = [...extracted.seriesCols];

        const buildChartPanel = () => {
          chartPanel.innerHTML = `
            <div class="mdr-table-chart-controls">
              <div class="mdr-chip-group" data-role="type-chips">
                ${CHART_TYPES.map(
                  (t) =>
                    `<button type="button" class="mdr-chip ${t.id === currentType ? 'is-active' : ''}" data-chart-type="${t.id}">${t.label}</button>`
                ).join('')}
              </div>
              <div class="mdr-chip-group" data-role="series-chips">
                ${extracted.seriesCols
                  .map(
                    (colIdx) =>
                      `<button type="button" class="mdr-chip is-series ${selectedSeries.includes(colIdx) ? 'is-active' : ''}" data-series-col="${colIdx}">${escapeHtml(extracted.headers[colIdx])}</button>`
                  )
                  .join('')}
              </div>
              <button type="button" class="mdr-mini-btn" data-action="download-table-chart">PNG</button>
            </div>
            <div class="mdr-table-chart-wrap"><canvas></canvas></div>
          `;
          const canvas = chartPanel.querySelector('canvas');

          const draw = () => {
            const freshData = extractTableData(table);
            if (!freshData) return;
            renderTableChart(canvas, freshData, currentType, isDark(), selectedSeries);
          };

          chartPanel.querySelectorAll('[data-chart-type]').forEach((btn) => {
            btn.addEventListener('click', () => {
              currentType = btn.getAttribute('data-chart-type');
              chartPanel
                .querySelectorAll('[data-chart-type]')
                .forEach((b) => b.classList.toggle('is-active', b === btn));
              draw();
            });
          });

          chartPanel.querySelectorAll('[data-series-col]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const colIdx = Number(btn.getAttribute('data-series-col'));
              if (selectedSeries.includes(colIdx)) {
                if (selectedSeries.length === 1) return; // keep at least 1
                selectedSeries = selectedSeries.filter((c) => c !== colIdx);
              } else {
                selectedSeries = [...selectedSeries, colIdx];
              }
              btn.classList.toggle('is-active', selectedSeries.includes(colIdx));
              draw();
            });
          });

          chartPanel
            .querySelector('[data-action="download-table-chart"]')
            ?.addEventListener('click', () => {
              const a = document.createElement('a');
              a.download = 'table-chart.png';
              a.href = canvas.toDataURL('image/png');
              a.click();
            });

          activeChartPanels.push({ card, refresh: draw });
          draw();
        };

        chartBtn.addEventListener('click', () => {
          const willOpen = chartPanel.hidden;
          chartPanel.hidden = !willOpen;
          chartBtn.classList.toggle('is-active', willOpen);
          if (willOpen) {
            if (!chartPanel.querySelector('canvas')) {
              buildChartPanel();
            } else {
              const entry = activeChartPanels.find((p) => p.card === card);
              if (entry) entry.refresh();
            }
          }
        });
      }
    });
  }

  function refreshVisible() {
    activeChartPanels.forEach((p) => {
      if (!p.card.querySelector('.mdr-table-chart-panel')?.hidden) p.refresh();
    });
  }

  return { enhance, refreshVisible };
}
