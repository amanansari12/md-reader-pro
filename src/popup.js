const enabledToggle = document.getElementById('enabled-toggle');
const themeBtns = Array.from(document.querySelectorAll('#theme-group button'));
const widthBtns = Array.from(document.querySelectorAll('#width-group button'));
const openViewerBtn = document.getElementById('open-viewer');

function markActive(btns, attr, value) {
  btns.forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute(attr) === value);
  });
}

async function init() {
  const settings = await chrome.storage.local.get({
    enabled: true,
    theme: 'dark',
    width: 'standard',
  });

  enabledToggle.checked = Boolean(settings.enabled);
  markActive(themeBtns, 'data-theme', settings.theme);
  markActive(widthBtns, 'data-width', settings.width);
}

enabledToggle.addEventListener('change', async () => {
  await chrome.storage.local.set({ enabled: enabledToggle.checked });
});

themeBtns.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const theme = btn.getAttribute('data-theme');
    markActive(themeBtns, 'data-theme', theme);
    await chrome.storage.local.set({ theme });
  });
});

widthBtns.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const width = btn.getAttribute('data-width');
    markActive(widthBtns, 'data-width', width);
    await chrome.storage.local.set({ width });
  });
});

openViewerBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html') });
  window.close();
});

init();
