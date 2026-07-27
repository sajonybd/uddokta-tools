// background.js

function updateStatus(text) {
  console.log(text);
  chrome.storage.local.set({ statusMsg: text });
  chrome.runtime.sendMessage({ type: 'STATUS_UPDATE', text }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'TEST_FLOW') {
    startFlow(msg.tool);
  } else if (msg.type === 'PAGE_READY') {
    handlePageReady(sender.tab, msg.url);
  }
});

async function startFlow(toolName) {
  updateStatus(`Starting flow for ${toolName}...`);
  await chrome.storage.session.set({ 
    currentFlow: 'hub', 
    targetTool: toolName 
  });
  
  chrome.tabs.create({ url: 'https://member.digitavision.com/page/semrush2' });
}

async function handlePageReady(tab, url) {
  const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);
  
  if (currentFlow === 'hub' && url.includes('member.digitavision.com/page')) {
    updateStatus(`Hub loaded. Waiting 3 seconds before clicking tool...`);
    
    // Give it 3 seconds to ensure session is fully set
    setTimeout(async () => {
      updateStatus(`Navigating to tool: ${targetTool}`);
      await chrome.storage.session.set({ currentFlow: 'extracting' });
      chrome.tabs.update(tab.id, { url: `https://member.digitavision.com/oneclick.php?tool=${targetTool}` });
    }, 3000);
  }
}

// Monitor navigation to see when we land on the final tool site (1clkaccess.store)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url && tab.url.includes('1clkaccess.store')) {
    const { currentFlow, targetTool } = await chrome.storage.session.get(['currentFlow', 'targetTool']);
    
    if (currentFlow === 'extracting') {
      updateStatus(`Reached target site! Extracting cookies in 3 seconds...`);
      
      setTimeout(async () => {
        await extractAndSendCookies(tab.url, targetTool);
        await chrome.storage.session.remove(['currentFlow', 'targetTool']);
      }, 3000);
    }
  }
});

async function extractAndSendCookies(url, targetTool) {
  try {
    const urlObj = new URL(url);
    // Get all cookies for this domain
    const cookies = await chrome.cookies.getAll({ domain: urlObj.hostname.replace('www.', '') });
    
    // Or just all cookies for the store domain in general
    // const cookies = await chrome.cookies.getAll({ domain: ".1clkaccess.store" });

    updateStatus(`Extracted ${cookies.length} cookies. Sending to webhook...`);

    const { apiKey, webhookUrl } = await chrome.storage.local.get(['apiKey', 'webhookUrl']);
    
    if (!webhookUrl || !apiKey) {
      updateStatus('Error: Webhook URL or API Key missing in settings!');
      return;
    }

    // Prepare payload. The backend expects { loginData: [...] }
    // You might need to map the targetTool name to your actual MongoDB tool ID
    // For now, we will append the targetTool as the ID. e.g. /api/tools/[targetTool]/update-cookies
    
    // We convert extension cookies format to the format expected by the backend (mostly the same)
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

    // Assume webhookUrl is something like https://yourdomain.com/api/tools
    // We append the tool ID and /update-cookies
    const finalWebhook = `${webhookUrl}/${targetTool}/update-cookies`.replace(/([^:]\/)\/+/g, "$1");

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
      updateStatus(`Success! Cookies updated for ${targetTool}.`);
    } else {
      updateStatus(`Failed to update webhook: ${response.status}`);
    }
  } catch (err) {
    console.error(err);
    updateStatus(`Error extracting/sending cookies: ${err.message}`);
  }
}

// Optional: Automatically detect 403s
chrome.webRequest.onHeadersReceived.addListener(
  function(details) {
    if (details.statusCode === 403 && details.type === 'main_frame') {
      // In the future, you can automatically call startFlow('toolId') here!
      console.log('Detected 403 Forbidden on:', details.url);
      updateStatus(`Detected 403 on ${details.url}. Needs update.`);
    }
  },
  { urls: ["*://*.1clkaccess.store/*"] }
);
