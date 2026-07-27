// background.js

let extractionTimeout = null;

function updateStatus(text) {
  console.log(text);
  chrome.storage.local.set({ statusMsg: text });
  chrome.runtime.sendMessage({ type: 'STATUS_UPDATE', text }).catch(() => {});
}

chrome.runtime.onMessage.addListener(async (msg, sender, sendResponse) => {
  if (msg.type === 'START_QUEUE') {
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
      currentFlow: 'hub'
    });
    
    updateStatus(`Starting queue with ${queue.length} tools. Opening hub...`);
    chrome.tabs.create({ url: 'https://member.digitavision.com/page/semrush2' });
  } 
  else if (msg.type === 'PAGE_READY') {
    handlePageReady(sender.tab, msg.url);
  }
});

async function processNextTool(tabId) {
  const { queue, queueIndex } = await chrome.storage.session.get(['queue', 'queueIndex']);
  
  if (!queue || queueIndex >= queue.length) {
    updateStatus("All tools in the queue have been processed!");
    await chrome.storage.session.remove(['queue', 'queueIndex', 'currentFlow', 'targetTool']);
    return;
  }
  
  const currentTool = queue[queueIndex];
  updateStatus(`[${queueIndex + 1}/${queue.length}] Navigating to tool: ${currentTool.code}`);
  
  await chrome.storage.session.set({ 
    currentFlow: 'extracting',
    targetTool: currentTool
  });
  
  // Clear any existing timeout just in case
  if (extractionTimeout) clearTimeout(extractionTimeout);
  
  // Set a 15-second timeout for this tool
  extractionTimeout = setTimeout(async () => {
    updateStatus(`[${queueIndex + 1}/${queue.length}] Timeout or Captcha detected for ${currentTool.code}. Skipping to next...`);
    await skipToNextTool(tabId);
  }, 15000);

  chrome.tabs.update(tabId, { url: `https://member.digitavision.com/oneclick.php?tool=${currentTool.code}` });
}

async function skipToNextTool(tabId) {
  const { queueIndex } = await chrome.storage.session.get(['queueIndex']);
  await chrome.storage.session.set({ queueIndex: (queueIndex || 0) + 1 });
  processNextTool(tabId);
}

async function handlePageReady(tab, url) {
  const { currentFlow } = await chrome.storage.session.get(['currentFlow']);
  
  if (currentFlow === 'hub' && url.includes('member.digitavision.com/page')) {
    updateStatus(`Hub loaded. Waiting 3 seconds before starting queue...`);
    setTimeout(() => {
      processNextTool(tab.id);
    }, 3000);
  }
}

// Monitor navigation to see when we land on the final tool site (not digitavision)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url && !tab.url.includes('digitavision.com')) {
    const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);
    
    // Check if we reached a tool page (but exclude common captcha pages if we can identify them)
    if (currentFlow === 'extracting') {
      // Clear the timeout so it doesn't skip while we extract
      if (extractionTimeout) clearTimeout(extractionTimeout);
      
      updateStatus(`Reached target site! Extracting cookies in 3 seconds...`);
      
      setTimeout(async () => {
        await extractAndSendCookies(tab.url, targetTool);
        await skipToNextTool(tabId);
      }, 3000);
    }
  }
});

async function extractAndSendCookies(url, targetTool) {
  try {
    const urlObj = new URL(url);
    const domainToExtract = urlObj.hostname.replace('www.', '');
    
    const cookies = await chrome.cookies.getAll({ domain: domainToExtract });
    updateStatus(`Extracted ${cookies.length} cookies for ${domainToExtract}. Sending to webhook...`);

    const { apiKey, webhookUrl } = await chrome.storage.local.get(['apiKey', 'webhookUrl']);
    
    if (!webhookUrl || !apiKey) {
      updateStatus('Error: Webhook URL or API Key missing in settings!');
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

    // Append the MongoDB tool ID to the webhook URL
    const finalWebhook = `${webhookUrl}/${targetTool.id}/update-cookies`.replace(/([^:]\/)\/+/g, "$1");

    const response = await fetch(finalWebhook, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        loginData: formattedCookies
      })
    });

    if (response.ok) {
      updateStatus(`Success! Cookies updated for ${targetTool.code}.`);
    } else {
      updateStatus(`Failed to update webhook: ${response.status}`);
    }
  } catch (err) {
    console.error(err);
    updateStatus(`Error extracting/sending cookies: ${err.message}`);
  }
}
