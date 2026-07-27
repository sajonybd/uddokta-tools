// background.js

let monitorTabId = null;
let currentToolTimeout = null;

// Allow the side panel to open when clicking the extension icon
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

async function setMonitoringState(isMonitoring) {
  await chrome.storage.local.set({ isMonitoring });
  chrome.runtime.sendMessage({ type: 'MONITOR_STATE', isMonitoring }).catch(() => {});
}

function updateStatus(text) {
  console.log(text);
  chrome.storage.local.set({ statusMsg: text });
  chrome.runtime.sendMessage({ type: 'STATUS_UPDATE', text }).catch(() => {});
}

chrome.runtime.onMessage.addListener(async (msg, sender, sendResponse) => {
  if (msg.type === 'START_MONITOR') {
    const data = await chrome.storage.local.get(['checkInterval']);
    const interval = parseInt(data.checkInterval) || 5;
    
    // Create alarm
    chrome.alarms.create('monitorLoop', { periodInMinutes: interval });
    await setMonitoringState(true);
    
    updateStatus(`Monitor started! Running every ${interval} minutes. First check starting now...`);
    startMonitorCycle();
  } 
  else if (msg.type === 'STOP_MONITOR') {
    chrome.alarms.clear('monitorLoop');
    await setMonitoringState(false);
    updateStatus('Monitor stopped.');
    if (monitorTabId) {
      chrome.tabs.remove(monitorTabId).catch(()=>{});
      monitorTabId = null;
    }
  }
  else if (msg.type === 'PAGE_READY') {
    handlePageReady(sender.tab, msg.url);
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'monitorLoop') {
    startMonitorCycle();
  }
});

async function startMonitorCycle() {
  const data = await chrome.storage.local.get(['toolsConfig']);
  let queue = [];
  try {
    queue = JSON.parse(data.toolsConfig || "[]");
  } catch (e) {
    updateStatus("Error: Invalid JSON config.");
    return;
  }
  
  if (queue.length === 0) {
    updateStatus("Queue is empty. Add tools in settings.");
    return;
  }
  
  await chrome.storage.session.set({ 
    queue: queue,
    queueIndex: 0,
    currentFlow: 'init'
  });
  
  // Create or reuse monitor tab
  if (monitorTabId) {
    try {
      await chrome.tabs.get(monitorTabId);
    } catch (e) {
      monitorTabId = null; // Tab was closed
    }
  }

  if (!monitorTabId) {
    const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
    monitorTabId = tab.id;
  }

  processNextTool(monitorTabId);
}

async function processNextTool(tabId) {
  const { queue, queueIndex } = await chrome.storage.session.get(['queue', 'queueIndex']);
  
  if (!queue || queueIndex >= queue.length) {
    updateStatus("Monitor cycle finished. Waiting for next interval...");
    await chrome.storage.session.remove(['queue', 'queueIndex', 'currentFlow', 'targetTool']);
    if (monitorTabId) {
      chrome.tabs.remove(monitorTabId).catch(()=>{});
      monitorTabId = null;
    }
    return;
  }
  
  const currentTool = queue[queueIndex];
  
  if (!currentTool.checkUrl) {
    updateStatus(`[${queueIndex + 1}/${queue.length}] Skipping ${currentTool.code}: No checkUrl provided.`);
    await skipToNextTool(tabId);
    return;
  }

  updateStatus(`[${queueIndex + 1}/${queue.length}] Checking ${currentTool.code} validity...`);
  
  await chrome.storage.session.set({ 
    currentFlow: 'checking',
    targetTool: currentTool
  });
  
  if (currentToolTimeout) clearTimeout(currentToolTimeout);
  currentToolTimeout = setTimeout(async () => {
    updateStatus(`[${queueIndex + 1}/${queue.length}] Tool check timed out for ${currentTool.code}. Assuming DEAD.`);
    await triggerToolUpdateFlow(tabId, currentTool);
  }, 15000);

  chrome.tabs.update(tabId, { url: currentTool.checkUrl });
}

async function skipToNextTool(tabId) {
  const { queueIndex } = await chrome.storage.session.get(['queueIndex']);
  await chrome.storage.session.set({ queueIndex: (queueIndex || 0) + 1 });
  processNextTool(tabId);
}

async function clearCookiesForTool(tool) {
  if (!tool.checkUrl) return;
  try {
    const urlObj = new URL(tool.checkUrl);
    const domain = urlObj.hostname.replace('www.', '');
    const cookies = await chrome.cookies.getAll({ domain });
    for (const c of cookies) {
       let protocol = c.secure ? "https://" : "http://";
       let cookieDomain = c.domain.startsWith('.') ? c.domain.substring(1) : c.domain;
       let url = protocol + cookieDomain + c.path;
       await chrome.cookies.remove({ url, name: c.name });
    }
  } catch(e) {
    console.error("Failed to clear cookies", e);
  }
}

async function triggerToolUpdateFlow(tabId, tool) {
  updateStatus(`[Tool ${tool.code} DEAD] Updating via Digitavision...`);
  await chrome.storage.session.set({ currentFlow: 'updating_hub' });
  
  if (currentToolTimeout) clearTimeout(currentToolTimeout);
  // Failsafe timeout for the whole update process
  currentToolTimeout = setTimeout(async () => {
    updateStatus(`Update flow timed out for ${tool.code}. Skipping...`);
    await clearCookiesForTool(tool); // Clear local cookies so it retries next time!
    await skipToNextTool(tabId);
  }, 45000); // Increased timeout to 45s for slow captchas

  chrome.tabs.update(tabId, { url: `https://member.digitavision.com/page/semrush2` });
}

async function handlePageReady(tab, url) {
  const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);
  
  if (currentFlow === 'updating_hub' && url.includes('member.digitavision.com/page')) {
    updateStatus(`Hub loaded. Clicking tool in 3 seconds...`);
    setTimeout(async () => {
      await chrome.storage.session.set({ currentFlow: 'extracting' });
      chrome.tabs.update(tab.id, { url: `https://member.digitavision.com/oneclick.php?tool=${targetTool.code}` });
    }, 3000);
  }
}

// Intercept HTTP headers to detect 403 or redirects on checkUrl
chrome.webRequest.onHeadersReceived.addListener(
  async function(details) {
    if (details.tabId !== monitorTabId || details.type !== 'main_frame') return;

    const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);
    if (currentFlow !== 'checking') return;

    // If it's a 403, 401, or a redirect (3xx) to a login page, it's dead
    if (details.statusCode === 403 || details.statusCode === 401) {
      if (currentToolTimeout) clearTimeout(currentToolTimeout);
      await chrome.storage.session.set({ currentFlow: 'decision_made' });
      triggerToolUpdateFlow(details.tabId, targetTool);
    }
  },
  { urls: ["<all_urls>"] },
  ['responseHeaders']
);

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tabId !== monitorTabId || changeInfo.status !== 'complete') return;
  
  const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);

  // CHECKING PHASE: If the page loads successfully (and webRequest didn't catch a 403)
  if (currentFlow === 'checking') {
    // Basic check: did the URL change to a known login page?
    if (tab.url.includes('login') || tab.url.includes('digitavision')) {
      if (currentToolTimeout) clearTimeout(currentToolTimeout);
      await chrome.storage.session.set({ currentFlow: 'decision_made' });
      updateStatus(`Detected login redirect for ${targetTool.code}. Tool is DEAD.`);
      await triggerToolUpdateFlow(tabId, targetTool);
    } else {
      // It loaded fine on the target domain!
      if (currentToolTimeout) clearTimeout(currentToolTimeout);
      await chrome.storage.session.set({ currentFlow: 'decision_made' });
      updateStatus(`Tool ${targetTool.code} is ALIVE. Syncing working cookies to server...`);
      await extractAndSendCookies(tab.url, targetTool);
      await skipToNextTool(tabId);
    }
  }
  
  // EXTRACTING PHASE: Wait for target domain after Digitavision click
  if (currentFlow === 'extracting' && tab.url && !tab.url.includes('digitavision.com')) {
    await chrome.storage.session.set({ currentFlow: 'extracting_wait' });
    if (currentToolTimeout) clearTimeout(currentToolTimeout);
    
    updateStatus(`Target site reached for ${targetTool.code}! Extracting cookies in 3 seconds...`);
    
    setTimeout(async () => {
      await extractAndSendCookies(tab.url, targetTool);
      await skipToNextTool(tabId);
    }, 3000);
  }
});

async function extractAndSendCookies(url, targetTool) {
  try {
    const urlObj = new URL(url);
    const domainToExtract = urlObj.hostname.replace('www.', '');
    
    const cookies = await chrome.cookies.getAll({ domain: domainToExtract });
    updateStatus(`Extracted ${cookies.length} cookies for ${domainToExtract}. Sending...`);

    const { apiKey, webhookUrl } = await chrome.storage.local.get(['apiKey', 'webhookUrl']);
    
    if (!webhookUrl || !apiKey) {
      updateStatus('Error: Webhook URL or API Key missing!');
      return;
    }

    const formattedCookies = cookies.map(c => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      secure: c.secure,
      httpOnly: c.httpOnly,
      sameSite: c.sameSite,
      expirationDate: c.expirationDate
    }));

    const finalWebhook = `${webhookUrl}/${targetTool.id}/update-cookies`.replace(/([^:]\/)\/+/g, "$1");

    const response = await fetch(finalWebhook, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({ loginData: formattedCookies })
    });

    if (response.ok) {
      updateStatus(`Success! Cookies updated for ${targetTool.code}.`);
    } else {
      updateStatus(`Failed to update webhook: ${response.status}`);
      await clearCookiesForTool(targetTool);
    }
  } catch (err) {
    console.error(err);
    updateStatus(`Error extracting/sending cookies: ${err.message}`);
    await clearCookiesForTool(targetTool);
  }
}
