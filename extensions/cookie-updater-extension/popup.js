document.addEventListener('DOMContentLoaded', async () => {
  const apiKeyInput = document.getElementById('apiKey');
  const webhookUrlInput = document.getElementById('webhookUrl');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const toolsConfigInput = document.getElementById('toolsConfig');
  const saveBtn = document.getElementById('saveBtn');
  const saveStatus = document.getElementById('save-status');
  const testBtn = document.getElementById('testBtn');
  const statusText = document.getElementById('statusText');

  // Load existing settings
  const data = await chrome.storage.local.get(['apiKey', 'webhookUrl', 'username', 'password', 'toolsConfig', 'statusMsg']);
  if (data.apiKey) apiKeyInput.value = data.apiKey;
  if (data.webhookUrl) webhookUrlInput.value = data.webhookUrl;
  if (data.username) usernameInput.value = data.username;
  if (data.password) passwordInput.value = data.password;
  if (data.toolsConfig) toolsConfigInput.value = typeof data.toolsConfig === 'string' ? data.toolsConfig : JSON.stringify(data.toolsConfig, null, 2);
  if (data.statusMsg) statusText.innerText = data.statusMsg;

  // Listen for status updates from background
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'STATUS_UPDATE') {
      statusText.innerText = msg.text;
    }
  });

  saveBtn.addEventListener('click', async () => {
    let parsedConfig = [];
    try {
      parsedConfig = JSON.parse(toolsConfigInput.value || "[]");
    } catch (e) {
      alert("Invalid JSON in Tools Config. Please fix.");
      return;
    }

    await chrome.storage.local.set({
      apiKey: apiKeyInput.value,
      webhookUrl: webhookUrlInput.value,
      username: usernameInput.value,
      password: passwordInput.value,
      toolsConfig: toolsConfigInput.value // Store as string for easy editing
    });
    
    saveStatus.style.display = 'block';
    setTimeout(() => {
      saveStatus.style.display = 'none';
    }, 2000);
  });

  testBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'START_QUEUE' });
  });
});
