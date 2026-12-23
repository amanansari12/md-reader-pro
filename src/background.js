// Minimal MV3 service worker for MD Reader Pro

const DEFAULT_SETTINGS = {
  enabled: true,
  theme: 'dark', // 'dark' (Mica Dark) | 'light' | 'system'
  width: 'standard', // 'standard' | 'wide' | 'full'
  tocOpen: true,
  autoReload: true,
  autoReloadMs: 1000,
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([...Object.keys(DEFAULT_SETTINGS), 'autoReloadDefaultV2']);
  const toSet = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) {
      toSet[key] = value;
    }
  }
  // One-time upgrade so existing installs get live auto-reload enabled by default
  if (!existing.autoReloadDefaultV2) {
    toSet.autoReload = true;
    toSet.autoReloadDefaultV2 = true;
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'FETCH_LOCAL_URL' && typeof message.url === 'string') {
    if (!message.url.startsWith('file://')) {
      sendResponse({ ok: false, error: 'Not a file URL' });
      return false;
    }
    fetch(message.url, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok && res.status !== 0) {
          sendResponse({ ok: false, error: `HTTP ${res.status}` });
          return;
        }
        const text = await res.text();
        sendResponse({ ok: true, text });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err?.message || 'Fetch failed' });
      });
    return true;
  }

  return false;
});
