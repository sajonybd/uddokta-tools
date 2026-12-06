document.addEventListener('DOMContentLoaded', () => {
  const openToolsBtn = document.getElementById('open-tools-btn');
  const whatsappBtn = document.getElementById('whatsapp-btn');
  const facebookBtn = document.getElementById('facebook-btn');
  const versionEl = document.getElementById('extension-version') || document.querySelector('.version');

  // Dynamically display version from manifest.json
  if (versionEl && chrome.runtime?.getManifest) {
    try {
      const manifest = chrome.runtime.getManifest();
      versionEl.textContent = `v${manifest.version}`;
    } catch (e) {
      versionEl.textContent = 'v2.1.0';
    }
  }
  
  if (openToolsBtn) {
    openToolsBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://tools.uddoktabd.com/dashboard' });
    });
  }

  if (whatsappBtn) {
    whatsappBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://chat.whatsapp.com/C7yTniitq2f2qUZjtvB90B?mode=gi_t' });
    });
  }

  if (facebookBtn) {
    facebookBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'https://www.facebook.com/UddoktaSaaS' });
    });
  }
});

