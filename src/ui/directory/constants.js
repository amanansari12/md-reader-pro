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

export function isImageFileName(name) {
  return /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i.test(name || '');
}
