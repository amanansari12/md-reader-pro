import { createReaderApp } from './ui/app.js';
import { SAMPLE_MARKDOWN } from './renderer/sample.js';
import { buildTreeFromFileList } from './ui/directory.js';

const mount = document.getElementById('app');
const fileInput = document.getElementById('file-input');
const dropOverlay = document.getElementById('drop-overlay');

let currentMarkdown = SAMPLE_MARKDOWN;
let currentTitle = 'Showcase.md';
let assetMap = new Map();
let editorOpen = false;
let editorTextarea = null;
let renderTimer = null;

function revokeAssetMap() {
  for (const url of assetMap.values()) {
    URL.revokeObjectURL(url);
  }
  assetMap.clear();
}

function isMarkdownFile(file) {
  return /\.(md|markdown|mdown|mkd|mkdn|mdtxt|txt)$/i.test(file.name);
}

function isImageFile(file) {
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i.test(file.name)
  );
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const mdFiles = files.filter(isMarkdownFile);
  const imgFiles = files.filter(isImageFile);

  if (imgFiles.length > 0) {
    // Keep existing assets if only adding images, otherwise reset when loading a new md file
    if (mdFiles.length > 0) revokeAssetMap();
    for (const img of imgFiles) {
      const rel = (img.webkitRelativePath || img.name).replace(/\\/g, '/');
      const url = URL.createObjectURL(img);
      assetMap.set(rel, url);
      assetMap.set(img.name, url);
      // Also store path without top-level folder when dropping a folder
      const slashIdx = rel.indexOf('/');
      if (slashIdx >= 0) {
        assetMap.set(rel.slice(slashIdx + 1), url);
      }
    }
  }

  if (mdFiles.length > 0) {
    const mdFile = mdFiles[0];
    currentMarkdown = await mdFile.text();
    currentTitle = mdFile.name;
    if (editorTextarea) editorTextarea.value = currentMarkdown;
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      baseUrl: '',
      skipHashScroll: true,
    });
  } else if (imgFiles.length > 0) {
    // Re-render current doc with newly dropped images
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      baseUrl: '',
      skipHashScroll: true,
    });
  }
}

function buildEditor(pane) {
  pane.innerHTML = `
    <div class="mdr-editor-header">
      <span>Live Markdown Editor</span>
      <button type="button" class="mdr-mini-btn" id="mdr-download-md">Save .md</button>
    </div>
    <textarea class="mdr-editor-textarea" id="mdr-editor" spellcheck="false" placeholder="Type or paste Markdown with LaTeX ($...$, $$...$$), tables, chart blocks, or Mermaid diagrams..."></textarea>
  `;
  editorTextarea = pane.querySelector('#mdr-editor');
  editorTextarea.value = currentMarkdown;
  editorTextarea.addEventListener('input', () => {
    currentMarkdown = editorTextarea.value;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      app.render(currentMarkdown, {
        title: currentTitle,
        assetMap,
        baseUrl: '',
        skipHashScroll: true,
      });
    }, 180);
  });

  pane.querySelector('#mdr-download-md').addEventListener('click', () => {
    const blob = new Blob([currentMarkdown], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = currentTitle.endsWith('.md') ? currentTitle : `${currentTitle}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

const app = createReaderApp(mount, {
  mode: 'viewer',
  title: currentTitle,
  onOpenFile() {
    fileInput.value = '';
    fileInput.click();
  },
  onToggleEditor(pane) {
    editorOpen = !editorOpen;
    pane.hidden = !editorOpen;
    if (editorOpen && !editorTextarea) {
      buildEditor(pane);
    } else if (editorOpen && editorTextarea) {
      editorTextarea.value = currentMarkdown;
    }
    return editorOpen;
  },
  onFileSelect(md, meta) {
    currentMarkdown = md;
    currentTitle = meta.name || currentTitle;
    if (meta.assetMap) assetMap = meta.assetMap;
    if (editorTextarea) editorTextarea.value = md;
  },
});

fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
});

// Recursively read dropped folders (supports local images in subfolders!)
async function readEntryFiles(entry, prefix = '') {
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file((file) => {
        Object.defineProperty(file, 'webkitRelativePath', {
          value: prefix ? `${prefix}/${file.name}` : file.name,
          configurable: true,
        });
        resolve([file]);
      });
    });
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const collected = [];
    const readBatch = () =>
      new Promise((resolve) => {
        reader.readEntries(async (entries) => {
          if (!entries.length) {
            resolve(collected);
            return;
          }
          for (const child of entries) {
            const sub = await readEntryFiles(
              child,
              prefix ? `${prefix}/${entry.name}` : entry.name
            );
            collected.push(...sub);
          }
          resolve(await readBatch());
        });
      });
    return readBatch();
  }
  return [];
}

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;

  const items = Array.from(e.dataTransfer?.items || []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);

  if (entries.length > 0 && entries.some((en) => en.isDirectory)) {
    const allFiles = [];
    for (const entry of entries) {
      allFiles.push(...(await readEntryFiles(entry)));
    }
    const dir = buildTreeFromFileList(allFiles, assetMap);
    await app.setDirectory(dir, true);
    const mdFile = allFiles.find(isMarkdownFile);
    if (mdFile) {
      const rel = (mdFile.webkitRelativePath || mdFile.name).replace(/\\/g, '/');
      const parts = rel.split('/').filter(Boolean);
      const relTrimmed = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
      currentMarkdown = await mdFile.text();
      currentTitle = mdFile.name;
      if (editorTextarea) editorTextarea.value = currentMarkdown;
      await app.render(currentMarkdown, {
        title: currentTitle,
        assetMap: dir.assetMap,
        baseUrl: '',
        activeFileKey: relTrimmed,
        skipHashScroll: true,
      });
    }
  } else {
    await handleFiles(e.dataTransfer?.files);
  }
});

// Boot viewer
(async () => {
  await app.init();
  await app.render(currentMarkdown, {
    title: currentTitle,
    assetMap,
    baseUrl: '',
  });
  // Silently restore previously granted folder handle (no prompt if already granted)
  await app.restoreSavedDirectory();
})();
