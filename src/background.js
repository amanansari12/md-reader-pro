// Minimal MV3 service worker for MD Reader Pro

const DEFAULT_SETTINGS = {
  enabled: true,
  theme: 'dark', // 'dark' (Mica Dark) | 'light' | 'system'
  width: 'standard', // 'standard' | 'wide' | 'full'
  tocOpen: true,
  autoReload: false,
  autoReloadMs: 2000,
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const toSet = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) {
      toSet[key] = value;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'OPEN_VIEWER') {
    const query = message.sample ? '?sample=1' : '';
    const url = chrome.runtime.getURL(`viewer.html${query}`);
    chrome.tabs.create({ url });
    sendResponse({ ok: true });
    return true;
  }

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
