// content.js - Runs on member.digitavision.com

async function checkAndLogin() {
  // Check if we are on a login page (basic heuristic)
  const passwordInput = document.querySelector('input[type="password"]');
  if (passwordInput) {
    const data = await chrome.storage.local.get(['username', 'password']);
    
    if (data.username && data.password) {
      // Find the probable username/email input
      const usernameInput = document.querySelector('input[type="text"], input[type="email"]');
      
      if (usernameInput) {
        usernameInput.value = data.username;
        // Dispatch events to trigger React/Vue state if they are used
        usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      
      passwordInput.value = data.password;
      passwordInput.dispatchEvent(new Event('input', { bubbles: true }));

      // Find the submit button
      const submitBtn = document.querySelector('button[type="submit"], input[type="submit"]');
      if (submitBtn) {
        // Wait 2 seconds before clicking to simulate human behavior and avoid rate limits
        setTimeout(() => {
          submitBtn.click();
        }, 2000);
      }
    }
  } else {
    // We are probably logged in. Let the background script know we are ready
    chrome.runtime.sendMessage({ type: 'PAGE_READY', url: window.location.href });
  }
}

// Small delay to ensure any dynamic JS has loaded
setTimeout(checkAndLogin, 1500);
