import { Chart } from 'chart.js';
import { getPalette, hexToRgba, buildThemeOptions } from './theme.js';
import { activeCharts, destroyChartOn } from './blocks.js';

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
        : hexToRgba(
            color,
            effectiveType === 'line' || effectiveType === 'radar'
              ? isDark
                ? 0.24
                : 0.16
              : isDark
                ? 0.8
                : 0.84
          ),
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
