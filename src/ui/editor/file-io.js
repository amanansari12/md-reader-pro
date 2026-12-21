/**
 * Direct-to-disk saving & file opening helpers using the File System Access API
 * with graceful fallback to standard Blob download / <input type="file">.
 */

const MD_FILE_TYPES = [
  {
    description: 'Markdown Files',
    accept: {
      'text/markdown': ['.md', '.markdown', '.mdown', '.mkd', '.mkdn', '.mdtxt'],
      'text/plain': ['.txt'],
    },
  },
];

export function canUseFilePicker() {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export function canUseOpenPicker() {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

export function normalizeMarkdownFileName(name) {
  const base = String(name || 'document.md').trim() || 'document.md';
  return /\.(md|markdown|mdown|mkd|mkdn|mdtxt|txt)$/i.test(base) ? base : `${base}.md`;
}

async function ensureWritePermission(handle) {
  if (!handle) return false;
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
    }
    if (typeof handle.requestPermission === 'function') {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

async function writeToHandle(handle, content) {
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (err) {
    try {
      await writable.abort?.();
    } catch {
      // Ignore abort failure
    }
    throw err;
  }
}

export function downloadMarkdown(content, fileName) {
  const finalName = normalizeMarkdownFileName(fileName);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return finalName;
}

/**
 * Opens a Markdown file via File System Access API so future Ctrl+S saves
 * write straight back to disk. Returns null if cancelled or unavailable.
 */
export async function pickMarkdownFileWithHandle() {
  if (!canUseOpenPicker()) return { supported: false };
  try {
    const [handle] = await window.showOpenFilePicker({
      id: 'md-reader-edit-file',
      multiple: false,
      types: MD_FILE_TYPES,
    });
    if (!handle) return { supported: true, cancelled: true };
    const file = await handle.getFile();
    const text = await file.text();
    return { supported: true, cancelled: false, handle, name: file.name, text };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { supported: true, cancelled: true };
    }
    return { supported: false, error: err };
  }
}

/**
 * Saves Markdown content straight to disk when possible:
 *  1. Existing FileSystemFileHandle (zero-prompt Ctrl+S overwrite)
 *  2. window.showSaveFilePicker (links a handle for future zero-prompt saves)
 *  3. Blob download fallback (for restricted contexts such as some file:// pages)
 */
export async function saveMarkdownFile({
  content,
  fileName,
  handle = null,
  forceSaveAs = false,
}) {
  const suggestedName = normalizeMarkdownFileName(fileName);

  // 1. Write directly to the already-linked file handle
  if (handle && !forceSaveAs) {
    const ok = await ensureWritePermission(handle);
    if (!ok) {
      return { ok: false, error: 'Write permission denied.' };
    }
    try {
      await writeToHandle(handle, content);
      return { ok: true, method: 'handle', handle, name: handle.name || suggestedName };
    } catch (err) {
      return { ok: false, error: err?.message || 'Failed to write file.' };
    }
  }

  // 2. Ask the user once where to save via showSaveFilePicker so subsequent saves are instant
  if (canUseFilePicker()) {
    try {
      const nextHandle = await window.showSaveFilePicker({
        id: 'md-reader-save-file',
        suggestedName,
        types: MD_FILE_TYPES,
      });
      await writeToHandle(nextHandle, content);
      return { ok: true, method: 'handle', handle: nextHandle, name: nextHandle.name || suggestedName };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, aborted: true };
      }
      // SecurityError / NotAllowedError on restricted origins -> fall back to download
    }
  }

  // 3. Fallback: trigger browser download
  const savedName = downloadMarkdown(content, suggestedName);
  return { ok: true, method: 'download', handle: null, name: savedName };
}
