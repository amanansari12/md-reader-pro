export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  '.venv',
  'venv',
  '.next',
  '.cache',
]);

export const SAVED_FILE_DIR_KEY = 'savedFileDirectories';

export function isMarkdownFileName(name) {
  return /\.(md|markdown|mdown|mkd|mkdn|mdtxt)$/i.test(name || '');
}

const IMAGE_MIME_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  ico: 'image/x-icon',
};

export function isImageFileName(name) {
  return /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i.test(name || '');
}

export function getImageMimeType(name) {
  const ext = String(name || '').split('.').pop()?.toLowerCase() || '';
  return IMAGE_MIME_TYPES[ext] || '';
}
