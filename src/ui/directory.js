// Public barrel for sidebar directory browser helpers.
// Supports:
//   1. File System Access API (window.showDirectoryPicker) in chrome-extension:// viewer
//   2. Native <input type="file" webkitdirectory multiple> on any page (including file://)
//   3. Automatic sibling directory listing on file:// pages when Chrome allows fetch()
export {
  SKIP_DIRS,
  isMarkdownFileName,
  isImageFileName,
  getImageMimeType,
} from './directory/constants.js';
export {
  inferFileRootUrl,
  fetchLocalUrl,
  parseChromeDirHtml,
  tryLoadFileDirectory,
} from './directory/file-url.js';
export {
  revokeAssetMap,
  createImageBlobUrl,
  buildTreeFromFileList,
  buildTreeFromDirectoryHandle,
  readTreeFile,
  scopedAssetMap,
} from './directory/tree.js';
export {
  saveFileDirectoryMeta,
  loadSavedFileDirectoryFor,
  removeSavedFileDirectory,
  saveDirectoryHandle,
  loadDirectoryHandle,
  clearDirectoryHandle,
  saveFileHandle,
  loadFileHandle,
  removeFileHandle,
  checkDirectoryPermission,
} from './directory/storage.js';
