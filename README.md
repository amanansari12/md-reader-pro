# MD Reader Pro

A sleek, **fully offline** Manifest V3 Chrome extension for reading Markdown (`.md`, `.markdown`, `.mdown`, `.mkd`) files with rich support for **images**, **LaTeX math (KaTeX)**, **sortable tables**, **interactive Chart.js table charts**, **Mermaid diagrams**, and a **persistent sidebar file browser** — styled in a minimalist **Windows 11 Mica Dark** theme.

---

## Features

- **Minimalist Mica Dark UI (No Top Bar)**
  - Deep charcoal base with subtle cool Mica ambient gradients, frosted translucent cards, and Windows 11 Fluent sky-blue accents (`#60cdff`).
  - Also supports **Light** and **System** themes (switchable anytime from the `⋮` menu or popup).
  - **Borderless reading canvas**: Only two floating corner controls — the **sidebar toggle** on the top-left and a **`⋮` vertical options dropdown** on the top-right (`Raw markdown`, `Reading width`, `Theme`, `Auto-reload`, `Split editor`, `Open file`, `Print / Export PDF`).
- **Right-Edge Vertical Scrollbar & Section Seekbar**
  - Always-visible custom vertical seekbar with 1:1 drag scrubbing and click-to-jump.
  - Displays subtle **heading tick marks** (`H1` / `H2` / `H3`) along the rail — click any tick to jump straight to that section.
  - Live hover/drag tooltip showing scroll percentage and current section title, plus a subtle bottom-right **scroll-to-top (`↑`)** button.
- **Images & Click-to-Zoom Lightbox**
  - Supports remote (`http://`, `https://`), `data:` URIs, and relative local images (`./img/pic.png`, including Windows `\` paths and drag-and-drop folders).
  - Click any image (or Mermaid diagram) to expand it in a fullscreen lightbox; broken images show a clean fallback card.
- **LaTeX Mathematics (KaTeX — 100% Offline)**
  - Inline math (`$...$`, `\(...\)`) and block equations (`$$...$$`, `\[...\]`, `\begin{align*}...\end{align*}`, `equation`, `matrix`, `bmatrix`, `cases`, etc.).
  - All 20 KaTeX `.woff2` fonts are bundled locally inside `dist/fonts/` and injected at runtime — **zero CDN requests**.
  - Currency values (`$5 and $10`, `\$49`), code spans, and fenced code blocks are never mis-parsed as math.
- **Sortable Tables & Instant Table Charts**
  - Click any column header to sort numerically (handles `$`, `€`, `%`, commas, parentheses) or alphabetically.
  - One-click **Copy CSV** button.
  - Automatic **Chart** button on any table with numeric columns — turn tables into interactive **Bar**, **Horizontal Bar**, **Line**, **Area**, **Pie**, **Doughnut**, or **Radar** charts with series toggles and PNG export.
- **Chart.js Data Blocks & Mermaid Diagrams**
  - Embed live charts directly using ` ```chart ` or ` ```chartjs ` JSON blocks (with PNG export & JSON copy).
  - Renders ` ```mermaid ` diagrams (flowcharts, sequence diagrams, Gantt charts, pie charts, ER, class, state, etc.) with theme-aware colors, **Source** copy, **Copy SVG**, **SVG** download, and **Expand**.
- **Sidebar: Table of Contents, Persistent Directory Browser & Search**
  - **Contents tab**: Collapsible heading outline with scroll-spy active highlighting.
  - **Files tab**: Browse folders and switch between `.md` files directly from the same tab.
    - Remembers selected `file://` folder trees in `chrome.storage.local` so reloading keeps your folder tree open without re-prompting.
    - Uses IndexedDB (`FileSystemDirectoryHandle`) in the standalone Viewer tab with one-click reconnect or automatic zero-prompt loading when **"Allow on every visit"** is granted.
    - Automatically indexes images in subfolders so relative image paths keep working.
  - **Search (`/` icon or `/` key)**: Filters TOC headings + highlights full-text document matches with `↑` / `↓` navigation (skips KaTeX/SVG/Canvas internals), or filters filenames when on the **Files** tab.
- **Syntax Highlighting & Task Lists**
  - `highlight.js` dark theme with language badge and Copy button.
- **Standalone Viewer & Live Split Editor**
  - Open from the extension popup (**Open Viewer & Showcase**) to drag & drop `.md` files or entire folders (with images), explore the built-in showcase, or edit Markdown side-by-side with live preview and `.md` export.
- **Print / Export PDF**
  - Clean `@media print` styles automatically hide UI chrome and keep charts, tables, code blocks, and equations intact across pages.

---

## How to Add the Extension to Chrome

The compiled, ready-to-load extension lives inside the **`dist/`** folder — you do **not** need to build it first to install.

### Step 1: Download or Clone the Repository

```bash
git clone https://github.com/amanansari12/md-reader-pro.git
```

*(Or click **Code → Download ZIP** on GitHub and extract the archive.)*

### Step 2: Open Chrome Extensions

1. Open Google Chrome (also works in Edge, Brave, and Arc).
2. Navigate to:
   ```
   chrome://extensions/
   ```
3. Turn **ON** **Developer mode** using the toggle in the top-right corner.

### Step 3: Load the `dist/` Folder (Unpacked)

1. Click **Load unpacked** in the top-left corner.
2. Select the **`dist`** folder inside the cloned/extracted repository:
   ```
   md-reader-pro/dist
   ```
   > **Important:** Select **`dist`**, **not** the root `md-reader-pro` folder (loading the root folder will show a `Could not load background script` error because the compiled scripts and assets live in `dist/`).

### Step 4: Enable Local File Access (Required for Local `.md` Files)

1. On the **MD Reader Pro** card in `chrome://extensions/`, click **Details**.
2. Scroll down and turn **ON** **Allow access to file URLs**.

### Step 5: Open a Markdown File or the Viewer

- Open any local `.md` file directly in Chrome (for example, drag `sample.md` into a browser tab) — it will render automatically with images, LaTeX, tables, charts, and Mermaid diagrams.
- *(Optional)* Click the puzzle-piece **Extensions** icon in Chrome's toolbar and pin **MD Reader Pro**, then click it → **Open Viewer & Showcase** to test the full feature showcase and live split editor.

### Updating After Pulling Changes

1. Pull the latest changes (and run `npm run build` if you edited `src/`).
2. Go to `chrome://extensions/` and click the **Reload** (↻) icon on **MD Reader Pro**.
3. Refresh any open `.md` or Viewer tab.

---

## Markdown Syntax Examples

### LaTeX Math

```markdown
Inline math: $e^{i\pi} + 1 = 0$ or \(E = mc^2\)

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$
```

### Chart.js Block

````markdown
```chart
{
  "type": "bar",
  "data": {
    "labels": ["Q1", "Q2", "Q3", "Q4"],
    "datasets": [
      { "label": "Revenue ($k)", "data": [142, 186, 234, 310] },
      { "label": "Profit ($k)", "data": [44, 74, 105, 152] }
    ]
  }
}
```
````

### Mermaid Diagram

````markdown
```mermaid
flowchart LR
    A[Markdown File] --> B[Marked + KaTeX]
    B --> C[DOMPurify]
    C --> D[Tables & Chart.js]
    C --> E[Mermaid SVG]
```
````

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `T` | Toggle sidebar (`Contents` / `Files`) |
| `/` | Open search in sidebar |
| `Enter` / `Shift+Enter` | Next / Previous search match |
| `R` | Toggle Raw / Rendered Markdown view |
| `W` | Cycle reading width (`Standard` / `Wide` / `Full`) |
| `E` | Toggle Markdown Editor *(Split / Focus mode)* |
| `Ctrl+S` | Save file directly to disk *(or download fallback)* |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+K` | Bold / Italic / Link *(inside editor)* |
| `Esc` | Close lightbox, menu dropdown, or search |

---

## Build from Source & Test

Requires [Node.js](https://nodejs.org/) (v18+ recommended).

```bash
npm install     # Install dependencies
npm run build   # Bundle JS, CSS, KaTeX fonts, favicon & icons into dist/
npm test        # Run smoke tests (manifest, fonts, CSP scan, math & directory helpers)
```

---

## Project Structure

```text
md-reader-pro/
├── build.mjs               # esbuild bundler, KaTeX font extractor, icon & favicon generator
├── manifest.json           # Source Manifest V3 definition
├── package.json
├── sample.md               # Local sample file with relative image, LaTeX, table & charts
├── sample-assets/
│   └── banner.svg
├── src/
│   ├── background.js       # MV3 service worker (defaults, viewer launcher, local fetch fallback)
│   ├── content.js          # Auto-renders raw .md pages + auto-reload for file:// files
│   ├── icons.mjs           # Pure-Node PNG icon generator (16, 32, 48, 128 px)
│   ├── popup.html/css/js   # Extension popup (enable toggle, theme, width, open viewer)
│   ├── viewer.html/js      # Standalone drop-zone viewer & live split editor
│   ├── shared/
│   │   └── text.js         # Shared HTML escape, decode, regex, and slug helpers
│   ├── renderer/
│   │   ├── index.js        # Marked + DOMPurify + highlight.js + WeakMap block storage
│   │   ├── math.js         # Barrel re-export for math/ modules
│   │   ├── math/           # katex.js, table-pipes.js, inline-formula.js, extensions.js
│   │   ├── charts.js       # Barrel re-export for charts/ modules
│   │   ├── charts/         # theme.js, blocks.js, table-chart.js
│   │   ├── mermaid.js      # Mermaid v13 renderer with light/dark theme variables
│   │   ├── fonts.js        # Runtime KaTeX @font-face injector via chrome.runtime.getURL
│   │   └── sample.js       # Built-in feature showcase document
│   └── ui/
│       ├── app.js          # Shell orchestrator composing UI controllers
│       ├── settings.js     # Theme/width constants & chrome.storage/localStorage persistence
│       ├── icons.js        # Shared inline SVG icons
│       ├── dom-utils.js    # CSV export, clipboard copy, favicon, heading clone helpers
│       ├── template.js     # Shell HTML template & element lookup
│       ├── lightbox.js     # Fullscreen image & Mermaid diagram lightbox
│       ├── toc.js          # Table of contents builder, filter & scroll-spy
│       ├── search.js       # Custom Highlight API + <mark> fallback search
│       ├── files-panel.js  # Sidebar directory tree UI & folder picker/reconnect
│       ├── tables.js       # Sortable tables & interactive Chart.js table panels
│       ├── seekbar.js      # Right-edge vertical seekbar, ticks & scroll-to-top
│       ├── editor/         # Modern Mica Markdown editor (formatting, direct disk save, Split/Focus)
│       ├── directory.js    # Barrel re-export for directory/ modules
│       ├── directory/      # constants.js, file-url.js, tree.js, storage.js
│       ├── styles.css      # CSS entry manifest (@import directives resolved at build time)
│       └── styles/         # Modular CSS partials (tokens, base, seekbar, sidebar, ...)
├── test/
│   └── smoke.mjs           # Smoke & regression test suite
└── dist/                   # Ready-to-load unpacked Chrome extension
```

---

## Fonts

- **UI & Document text**: System sans-serif stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`)
- **Code & Editor**: System monospace stack (`ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`)
- **Math**: 20 locally bundled **KaTeX** `.woff2` fonts in `dist/fonts/`
