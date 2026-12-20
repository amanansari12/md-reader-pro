import { createReaderApp } from './ui/app.js';
import { SAMPLE_MARKDOWN } from './renderer/sample.js';
import {
  buildTreeFromFileList,
  isMarkdownFileName,
  isImageFileName,
  revokeAssetMap,
  SKIP_DIRS,
} from './ui/directory.js';

const mount = document.getElementById('app');
const fileInput = document.getElementById('file-input');
const dropOverlay = document.getElementById('drop-overlay');

let currentMarkdown = SAMPLE_MARKDOWN;
let currentTitle = 'Showcase.md';
let assetMap = new Map();
let editorOpen = false;
let editorTextarea = null;
let renderTimer = null;
let pendingRequestedFile = new URLSearchParams(location.search).get('file') || '';
let openedFromQuery = false;

function setViewerFileQuery(relPath) {
  try {
    const url = new URL(location.href);
    if (relPath) {
      url.searchParams.set('file', relPath);
      url.hash = '';
    } else {
      url.searchParams.delete('file');
    }
    history.replaceState(null, '', url.href);
  } catch {
    // Ignore history errors
  }
}

function isMarkdownFile(file) {
  return isMarkdownFileName(file.name) || /\.txt$/i.test(file.name);
}

function isImageFile(file) {
  return file.type.startsWith('image/') || isImageFileName(file.name);
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const mdFiles = files.filter(isMarkdownFile);
  const imgFiles = files.filter(isImageFile);

  if (imgFiles.length > 0) {
    // Keep existing assets if only adding images, otherwise reset when loading a new md file
    if (mdFiles.length > 0) revokeAssetMap(assetMap);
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
    pendingRequestedFile = '';
    setViewerFileQuery('');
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
    if (meta.path) {
      pendingRequestedFile = '';
      setViewerFileQuery(meta.path);
    }
    if (editorTextarea) editorTextarea.value = md;
  },
  async onDirectoryReady() {
    if (!pendingRequestedFile) return;
    const target = pendingRequestedFile;
    pendingRequestedFile = '';
    openedFromQuery = await app.openFileByPath(target, { scrollTop: false });
  },
});

fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
});

// Recursively read dropped folders (supports local images in subfolders!)
async function readEntryFiles(entry, prefix = '', state = { seen: 0, max: 2500 }) {
  if (state.seen >= state.max) return [];
  if (entry.isFile) {
    state.seen++;
    return new Promise((resolve) => {
      entry.file(
        (file) => {
          Object.defineProperty(file, 'webkitRelativePath', {
            value: prefix ? `${prefix}/${file.name}` : file.name,
            configurable: true,
          });
          resolve([file]);
        },
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    if (SKIP_DIRS.has(entry.name)) return [];
    const reader = entry.createReader();
    const collected = [];
    const readBatch = () =>
      new Promise((resolve) => {
        reader.readEntries(
          async (entries) => {
            if (!entries.length || state.seen >= state.max) {
              resolve(collected);
              return;
            }
            for (const child of entries) {
              if (state.seen >= state.max) break;
              const sub = await readEntryFiles(
                child,
                prefix ? `${prefix}/${entry.name}` : entry.name,
                state
              );
              collected.push(...sub);
            }
            resolve(await readBatch());
          },
          () => resolve(collected)
        );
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
    const walkState = { seen: 0, max: 2500 };
    for (const entry of entries) {
      allFiles.push(...(await readEntryFiles(entry, '', walkState)));
    }
    const dir = buildTreeFromFileList(allFiles, assetMap);
    await app.setDirectory(dir, true);
    const mdFile = allFiles.find((f) => isMarkdownFileName(f.name)) || allFiles.find(isMarkdownFile);
    if (mdFile) {
      const rel = (mdFile.webkitRelativePath || mdFile.name).replace(/\\/g, '/');
      const parts = rel.split('/').filter(Boolean);
      const relTrimmed = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
      currentMarkdown = await mdFile.text();
      currentTitle = mdFile.name;
      pendingRequestedFile = '';
      setViewerFileQuery(relTrimmed);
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
  // Silently restore previously granted folder handle (no prompt if already granted).
  // If ?file=... is present (e.g. duplicated or refreshed tab), onDirectoryReady opens it.
  await app.restoreSavedDirectory();
  if (!openedFromQuery) {
    await app.render(currentMarkdown, {
      title: currentTitle,
      assetMap,
      baseUrl: '',
    });
  }
})();
