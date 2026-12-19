// Showcase Markdown document demonstrating images, LaTeX, tables, table charts, Mermaid, and code highlighting

const SAMPLE_HERO_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 260">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="55%" stop-color="#1e3a8a"/>
      <stop offset="100%" stop-color="#0d9488"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#60a5fa"/>
      <stop offset="100%" stop-color="#2dd4bf"/>
    </linearGradient>
  </defs>
  <rect width="920" height="260" rx="18" fill="url(#bg)"/>
  <circle cx="770" cy="60" r="110" fill="#38bdf8" fill-opacity="0.12"/>
  <circle cx="840" cy="210" r="95" fill="#2dd4bf" fill-opacity="0.16"/>
  <g stroke="rgba(255,255,255,0.09)" stroke-width="1">
    <line x1="0" y1="65" x2="920" y2="65"/>
    <line x1="0" y1="130" x2="920" y2="130"/>
    <line x1="0" y1="195" x2="920" y2="195"/>
    <line x1="184" y1="0" x2="184" y2="260"/>
    <line x1="368" y1="0" x2="368" y2="260"/>
    <line x1="552" y1="0" x2="552" y2="260"/>
    <line x1="736" y1="0" x2="736" y2="260"/>
  </g>
  <rect x="48" y="48" width="124" height="28" rx="14" fill="rgba(255,255,255,0.14)"/>
  <text x="110" y="67" text-anchor="middle" fill="#e0f2fe" font-family="system-ui,sans-serif" font-size="13" font-weight="600">MD READER PRO</text>
  <text x="48" y="128" fill="#ffffff" font-family="system-ui,sans-serif" font-size="40" font-weight="800">Markdown, Evolved.</text>
  <text x="48" y="166" fill="#bae6fd" font-family="system-ui,sans-serif" font-size="18">Offline images • KaTeX LaTeX • Sortable tables • Interactive charts • Mermaid</text>
  <rect x="48" y="196" width="210" height="6" rx="3" fill="url(#accent)"/>
</svg>`);

export const SAMPLE_MARKDOWN = `# MD Reader Pro — Feature Showcase

![MD Reader Pro Banner — Click to zoom](${SAMPLE_HERO_SVG})

Welcome to **MD Reader Pro**, a fully offline Chrome extension for viewing Markdown files with crisp **images**, **LaTeX math (KaTeX)**, **sortable tables**, **one-click table charts**, **Chart.js data charts**, **Mermaid diagrams**, and **syntax-highlighted code**.

> **Tip:** Click the banner image above to open the zoom lightbox, hover over any table to click **Chart** or **Copy CSV**, and toggle Light / Dark theme in the top toolbar to watch charts and diagrams adapt automatically.

---

## 1. LaTeX Mathematics (KaTeX)

Inline math blends seamlessly into prose: Euler's identity is $e^{i\\pi} + 1 = 0$, the quadratic roots are \\(x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\\), and regular prices like \\$49 or $5 and $10 stay untouched.

### Block Equations

The Gaussian integral:

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

Maxwell's equations in differential form using \`align*\`:

\\begin{align*}
\\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\
\\nabla \\cdot \\mathbf{B} &= 0 \\\\
\\nabla \\times \\mathbf{E} &= -\\frac{\\partial \\mathbf{B}}{\\partial t} \\\\
\\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t}
\\end{align*}

A 3×3 rotation matrix with \`\\[ ... \\]\`:

\\[
R_z(\\theta) = \\begin{bmatrix}
\\cos\\theta & -\\sin\\theta & 0 \\\\
\\sin\\theta & \\cos\\theta & 0 \\\\
0 & 0 & 1
\\end{bmatrix}
\\]

---

## 2. Sortable Tables with Instant Table Charts

Click any column header to sort numerically or alphabetically. Click **Chart** above the table to turn it into an interactive Bar, Line, Area, Pie, Doughnut, or Radar chart!

| Quarter | Revenue ($k) | Expenses ($k) | Profit ($k) | Users (k) |
| :--- | ---: | ---: | ---: | ---: |
| Q1 2025 | 142 | 98 | 44 | 18.4 |
| Q2 2025 | 186 | 112 | 74 | 25.1 |
| Q3 2025 | 234 | 129 | 105 | 34.8 |
| Q4 2025 | 310 | 158 | 152 | 47.2 |
| Q1 2026 | 368 | 176 | 192 | 61.5 |
| Q2 2026 | 425 | 194 | 231 | 78.9 |

---

## 3. Native Chart.js Data Blocks

Embed live interactive charts directly inside Markdown with \`\\\`\\\`\\\`chart\` JSON blocks:

\`\`\`chart
{
  "type": "bar",
  "data": {
    "labels": ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
    "datasets": [
      {
        "label": "Active Readers",
        "data": [1200, 1950, 2600, 3100, 4250, 5400]
      },
      {
        "label": "Docs Rendered",
        "data": [3400, 4800, 6100, 7900, 10200, 13600]
      }
    ]
  }
}
\`\`\`

\`\`\`chart
{
  "type": "doughnut",
  "data": {
    "labels": ["Markdown + Tables", "LaTeX Math", "Mermaid Diagrams", "Chart.js Blocks", "Images"],
    "datasets": [
      {
        "label": "Usage Share",
        "data": [38, 24, 18, 12, 8]
      }
    ]
  }
}
\`\`\`

---

## 4. Mermaid Diagrams & Charts

### Rendering Pipeline Flowchart

\`\`\`mermaid
flowchart LR
    A[Markdown File] --> B[Marked Parser + Math]
    B --> C[DOMPurify Sanitizer]
    C --> D[KaTeX LaTeX]
    C --> E[Images + Lightbox]
    C --> F[Tables + Chart Toggle]
    C --> G[Chart.js Canvas]
    C --> H[Mermaid SVG]
\`\`\`

### Project Timeline (Gantt)

\`\`\`mermaid
gantt
    title Release Roadmap
    dateFormat  YYYY-MM-DD
    section Core
    Markdown & GFM        :done, a1, 2026-01-01, 10d
    KaTeX Math Engine     :done, a2, after a1, 8d
    section Visuals
    Table Charts & CSV    :active, b1, 2026-01-19, 10d
    Mermaid & Lightbox    :b2, after b1, 7d
\`\`\`

### Mermaid Pie Chart

\`\`\`mermaid
pie title Reader Platform Breakdown
    "Chrome (Desktop)" : 68
    "Edge (Chromium)" : 19
    "Brave / Arc" : 13
\`\`\`

---

## 5. Syntax Highlighting & Task Lists

\`\`\`javascript
// Sort and visualize any Markdown table in milliseconds
function summarizeRevenue(rows) {
  return rows.reduce(
    (acc, row) => ({
      revenue: acc.revenue + row.revenue,
      profit: acc.profit + row.profit,
    }),
    { revenue: 0, profit: 0 }
  );
}
\`\`\`

### Checklist

- [x] Offline KaTeX LaTeX rendering (bundled fonts, zero CDN)
- [x] Local & remote images with click-to-zoom lightbox
- [x] Sortable GFM tables with Copy CSV & instant Chart.js visualization
- [x] Mermaid diagrams (flowchart, sequence, Gantt, pie, ER, class, state)
- [x] Light / Dark / System themes with Print / Export PDF support
- [ ] Drop your own \`.md\` file into the viewer or open any local \`.md\` file!
`;
