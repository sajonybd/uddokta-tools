document.addEventListener('DOMContentLoaded', () => {
  const openToolsBtn = document.getElementById('open-tools-btn');
  const whatsappBtn = document.getElementById('whatsapp-btn');
  const facebookBtn = document.getElementById('facebook-btn');
  const versionEl = document.getElementById('extension-version') || document.querySelector('.version');
  const syncStatusEl = document.getElementById('sync-status');
  const proxyStatusEl = document.getElementById('proxy-status');
  const uaStatusEl = document.getElementById('ua-status');
  const testSyncBtn = document.getElementById('test-sync-btn');
  const proxyTestResultEl = document.getElementById('proxy-test-result');

  // Dynamically display version from manifest.json
  if (versionEl && chrome.runtime?.getManifest) {
    try {
      const manifest = chrome.runtime.getManifest();
      versionEl.textContent = `v${manifest.version}`;
    } catch (e) {
      versionEl.textContent = 'v2.1.0';
    }
  }

  function formatShortUA(ua) {
    if (!ua) return '—';
    const ver = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i)?.[1] || '158.0.0.0';
    let os = 'Win';
    if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad/i.test(ua)) os = 'iOS';
    else if (/Linux/i.test(ua)) os = 'Linux';
    return `Chrome ${ver} (${os})`;
  }

  function renderStatus(res) {
    if (!res?.ok) return;
    if (syncStatusEl) {
      if (res.synced) {
        syncStatusEl.textContent = 'Synced';
        syncStatusEl.className = 'status-badge ok';
      } else {
        syncStatusEl.textContent = 'Open Dashboard';
        syncStatusEl.className = 'status-badge warn';
      }
    }
    if (proxyStatusEl) {
      if (res.proxyEnabled && res.proxyControlled) {
        proxyStatusEl.textContent = 'Active (PAC)';
        proxyStatusEl.className = 'status-badge ok';
      } else if (res.proxyEnabled) {
        proxyStatusEl.textContent = 'Enabled';
        proxyStatusEl.className = 'status-badge warn';
      } else {
        proxyStatusEl.textContent = 'Off';
        proxyStatusEl.className = 'status-badge neutral';
      }
    }
    if (uaStatusEl) {
      uaStatusEl.textContent = formatShortUA(res.userAgent);
      uaStatusEl.title = res.userAgent || '';
    }
  }

  function loadStatus() {
    try {
      chrome.runtime.sendMessage({ type: 'GET_EXTENSION_STATUS' }, (res) => {
        if (!chrome.runtime.lastError && res?.ok) {
          renderStatus(res);
        }
      });
    } catch {}
  }

  loadStatus();

  if (testSyncBtn) {
    testSyncBtn.addEventListener('click', () => {
      testSyncBtn.disabled = true;
      testSyncBtn.textContent = 'Checking...';
      if (proxyTestResultEl) {
        proxyTestResultEl.className = 'proxy-test-result visible';
        proxyTestResultEl.textContent = 'Syncing with dashboard and testing ChatGPT connection...';
      }
      chrome.runtime.sendMessage({ type: 'SYNC_AND_TEST_PROXY' }, (res) => {
        testSyncBtn.disabled = false;
        testSyncBtn.textContent = 'Sync & Test Proxy';
        if (chrome.runtime.lastError || !res?.ok) {
          if (proxyTestResultEl) {
            proxyTestResultEl.className = 'proxy-test-result visible err';
            proxyTestResultEl.textContent = res?.error || 'Could not contact extension service worker.';
          }
          return;
        }
        renderStatus(res);
        if (proxyTestResultEl) {
          if (res.proxyTestError) {
            proxyTestResultEl.className = 'proxy-test-result visible err';
            proxyTestResultEl.textContent = `Proxy check failed: ${res.proxyTestError}`;
          } else if (res.chatgptIp) {
            const label = res.proxyEnabled && res.proxyControlled ? 'Proxy IP' : 'Direct IP';
            proxyTestResultEl.className = 'proxy-test-result visible ok';
            proxyTestResultEl.textContent = `${label}: ${res.chatgptIp}${res.chatgptLoc ? ` (${res.chatgptLoc})` : ''}`;
          } else {
            proxyTestResultEl.className = 'proxy-test-result visible';
            proxyTestResultEl.textContent = res.synced ? 'Synced successfully.' : 'Log in on dashboard to sync.';
          }
        }
      });
    });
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
