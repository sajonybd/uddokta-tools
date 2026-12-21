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
  const adminCardEl = document.getElementById('admin-tools-card');
  const copyCookiesBtn = document.getElementById('copy-cookies-btn');
  const clearTabBtn = document.getElementById('clear-tab-btn');
  const adminCookieResultEl = document.getElementById('admin-cookie-result');
  const vpnWarningCardEl = document.getElementById('vpn-warning-card');
  const vpnWarningTextEl = document.getElementById('vpn-warning-text');
  const openExtensionsBtn = document.getElementById('open-extensions-btn');

  // Dynamically display version from manifest.json
  if (versionEl && chrome.runtime?.getManifest) {
    try {
      const manifest = chrome.runtime.getManifest();
      versionEl.textContent = `v${manifest.version}`;
    } catch (e) {
      versionEl.textContent = 'v2.1.7';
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
      if (res.proxyRestartRequired) {
        proxyStatusEl.textContent = 'Restart Chrome';
        proxyStatusEl.className = 'status-badge warn';
        if (proxyTestResultEl && !proxyTestResultEl.classList.contains('visible')) {
          proxyTestResultEl.className = 'proxy-test-result visible err';
          proxyTestResultEl.textContent = 'Proxy rotated to a fresh account on the same host:port. Restart Chrome once to apply.';
        }
      } else if (res.proxyEnabled && res.proxyControlled) {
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
    if (adminCardEl) {
      adminCardEl.style.display = res.isAdmin ? 'flex' : 'none';
    }
    if (vpnWarningCardEl && vpnWarningTextEl) {
      const vpns = Array.isArray(res.vpnWarnings?.vpnExtensions) ? res.vpnWarnings.vpnExtensions : [];
      const hijacked = Boolean(res.vpnWarnings?.proxyHijacked);
      if (vpns.length > 0 || hijacked) {
        const names = vpns.map((v) => v.name).filter(Boolean).join(', ');
        vpnWarningTextEl.textContent = names
          ? `Detected: ${names}. Please uninstall or disable VPN extensions to avoid ChatGPT session logouts and proxy conflicts.`
          : 'Another extension is controlling your browser proxy. Please uninstall or disable conflicting VPN/proxy extensions.';
        vpnWarningCardEl.style.display = 'flex';
      } else {
        vpnWarningCardEl.style.display = 'none';
      }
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

  if (copyCookiesBtn) {
    copyCookiesBtn.addEventListener('click', () => {
      copyCookiesBtn.disabled = true;
      copyCookiesBtn.textContent = 'Exporting...';
      chrome.runtime.sendMessage({ type: 'ADMIN_EXPORT_TAB_COOKIES' }, async (res) => {
        copyCookiesBtn.disabled = false;
        copyCookiesBtn.textContent = 'Copy Active Tab Cookies JSON';
        if (chrome.runtime.lastError || !res?.ok) {
          if (adminCookieResultEl) {
            adminCookieResultEl.className = 'proxy-test-result visible err';
            adminCookieResultEl.textContent = res?.error || 'Failed to export cookies.';
          }
          return;
        }
        try {
          await navigator.clipboard.writeText(res.json);
          if (adminCookieResultEl) {
            adminCookieResultEl.className = 'proxy-test-result visible ok';
            adminCookieResultEl.textContent = `Copied ${res.count} cookies for ${res.domain} to clipboard!`;
          }
        } catch {
          if (adminCookieResultEl) {
            adminCookieResultEl.className = 'proxy-test-result visible err';
            adminCookieResultEl.textContent = 'Clipboard write failed. Check browser focus.';
          }
        }
      });
    });
  }

  if (clearTabBtn) {
    clearTabBtn.addEventListener('click', () => {
      clearTabBtn.disabled = true;
      clearTabBtn.textContent = 'Clearing...';
      chrome.runtime.sendMessage({ type: 'ADMIN_CLEAR_TAB_SESSION' }, (res) => {
        clearTabBtn.disabled = false;
        clearTabBtn.textContent = 'Fresh Login (Clear Tab Cookies)';
        if (adminCookieResultEl) {
          if (chrome.runtime.lastError || !res?.ok) {
            adminCookieResultEl.className = 'proxy-test-result visible err';
            adminCookieResultEl.textContent = res?.error || 'Failed to clear tab session.';
          } else {
            adminCookieResultEl.className = 'proxy-test-result visible ok';
            adminCookieResultEl.textContent = 'Cleared tab cookies (proxy & UA kept active). Log in now!';
          }
        }
      });
    });
  }
  
  if (openExtensionsBtn) {
    openExtensionsBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: 'chrome://extensions' });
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
