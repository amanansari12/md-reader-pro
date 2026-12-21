// Public barrel for Chart.js block & table chart rendering modules.
export { getPalette, deepMerge } from './charts/theme.js';
export { destroyAllCharts, renderChartBlocks } from './charts/blocks.js';
export {
  parseNumericCell,
  extractTableData,
  renderTableChart,
} from './charts/table-chart.js';
