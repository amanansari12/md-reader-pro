export const DEFAULT_SETTINGS = {
  theme: 'dark',
  width: 'standard',
  tocOpen: true,
  sidebarTab: 'toc',
  autoReload: false,
  autoReloadMs: 2000,
};

export const THEME_ORDER = ['system', 'light', 'dark'];
export const THEME_LABELS = {
  dark: 'Mica Dark',
  light: 'Light',
  system: 'System',
};

export const WIDTH_ORDER = ['standard', 'wide', 'full'];
export const WIDTH_LABELS = {
  standard: 'Standard',
  wide: 'Wide',
  full: 'Full',
};

export async function loadSettings() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
      return { ...DEFAULT_SETTINGS, ...stored };
    }
  } catch {
    // Fallback
  }
  try {
    const raw = localStorage.getItem('mdr-settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // Ignore
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(partial) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set(partial);
      return;
    }
  } catch {
    // Fallback
  }
  try {
    const cur = await loadSettings();
    localStorage.setItem('mdr-settings', JSON.stringify({ ...cur, ...partial }));
  } catch {
    // Ignore
  }
}

export function resolveIsDark(themePref) {
  if (themePref === 'dark') return true;
  if (themePref === 'light') return false;
  return (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}
