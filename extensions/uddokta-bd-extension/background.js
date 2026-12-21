function getOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function urlMatchesDomain(rawUrl, domains) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return domains.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function getHostCandidates(hostname) {
  const parts = hostname.split(".");
  const baseDomain = parts.length >= 2 ? parts.slice(-2).join(".") : hostname;
  // Include exact host and base host variants; cookies/localStorage may live on any of these.
  return [...new Set([hostname, baseDomain, `www.${baseDomain}`])];
}

function getDomainCandidates(hostname) {
  const parts = hostname.split(".");
  const baseDomain = parts.length >= 2 ? parts.slice(-2).join(".") : hostname;
  return [...new Set([hostname, baseDomain, `.${baseDomain}`])];
}

function cookieUrlFromCookie(cookie, fallbackUrl) {
  if (cookie.url) return cookie.url;
  if (!cookie.domain) return fallbackUrl;
  const cleanDomain = cookie.domain.replace(/^\./, "");
  const isSecure = (fallbackUrl && fallbackUrl.startsWith("https://")) || !!cookie.secure;
  const protocol = isSecure ? "https://" : "http://";
  return `${protocol}${cleanDomain}${cookie.path || "/"}`;
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Timed out waiting for tab load"));
    }, timeoutMs);

    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function clearSiteDataForTarget(targetUrl) {
  const url = new URL(targetUrl);
  const hosts = getHostCandidates(url.hostname);
  const origins = [];
  for (const host of hosts) {
    origins.push(`https://${host}`);
    origins.push(`http://${host}`);
  }

  // Clear best-effort via browsingData. This avoids waiting for slow sites to fully load.
  await chrome.browsingData.remove(
    { origins },
    {
      cookies: true,
      localStorage: true,
      indexedDB: true,
      cacheStorage: true,
      serviceWorkers: true,
    }
  );
}

async function setCookies(targetUrl, cookieData) {
  const cookies = Array.isArray(cookieData) ? cookieData : cookieData?.cookies;
  if (!Array.isArray(cookies)) {
    throw new Error("Cookie payload must be an array or { cookies: [] }.");
  }

  for (const cookie of cookies) {
    if (!cookie?.name) continue;

    const cookieUrl = cookieUrlFromCookie(cookie, targetUrl);

    let cookieDomain = cookie.domain;
    let cookiePath = cookie.path || "/";
    let cookieSecure = !!cookie.secure;

    if (cookie.hostOnly) {
      cookieDomain = undefined;
    }

    if (cookie.name.startsWith("__Host-")) {
      cookieDomain = undefined;
      cookiePath = "/";
      cookieSecure = true;
    } else if (cookie.name.startsWith("__Secure-")) {
      cookieSecure = true;
    }

    await chrome.cookies.set({
      url: cookieUrl,
      name: cookie.name,
      value: cookie.value || "",
      domain: cookieDomain,
      path: cookiePath,
      secure: cookieSecure,
      httpOnly: !!cookie.httpOnly,
      sameSite: cookie.sameSite,
      expirationDate: cookie.expirationDate,
    });
  }
}

async function clearCookiesForTarget(targetUrl) {
  const url = new URL(targetUrl);
  const domainCandidates = getDomainCandidates(url.hostname);

  const cookieBuckets = await Promise.all([
    chrome.cookies.getAll({ url: targetUrl }),
    ...domainCandidates.map((domain) => chrome.cookies.getAll({ domain })),
  ]);

  const dedup = new Map();
  for (const cookie of cookieBuckets.flat()) {
    const key = `${cookie.storeId || ""}|${cookie.domain}|${cookie.path}|${cookie.name}`;
    if (!dedup.has(key)) dedup.set(key, cookie);
  }

  for (const cookie of dedup.values()) {
    await chrome.cookies.remove({
      url: cookieUrlFromCookie(cookie, targetUrl),
      name: cookie.name,
      storeId: cookie.storeId,
    });
  }
}

async function clearWebStorageAndIndexedDB(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: async () => {
      try {
        window.localStorage.clear();
      } catch {}
      try {
        window.sessionStorage.clear();
      } catch {}

      try {
        if (!("indexedDB" in window)) return;

        if (typeof indexedDB.databases === "function") {
          const dbs = await indexedDB.databases();
          await Promise.all(
            (dbs || [])
              .map((d) => d && d.name)
              .filter(Boolean)
              .map(
                (name) =>
                  new Promise((resolve) => {
                    const req = indexedDB.deleteDatabase(name);
                    req.onsuccess = () => resolve(true);
                    req.onerror = () => resolve(false);
                    req.onblocked = () => resolve(false);
                  })
              )
          );
        }
      } catch {}
    },
  });
}

async function setLocalStorage(tabId, storageData) {
  const entries = Array.isArray(storageData)
    ? storageData
    : Array.isArray(storageData?.items)
      ? storageData.items
      : Object.entries(storageData || {}).map(([key, value]) => ({ key, value }));

  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (items) => {
      const normalized = Array.isArray(items) ? items : [];
      normalized.forEach((item) => {
        if (!item) return;
        const key = item.key;
        if (typeof key !== "string" || !key.length) return;
        const value =
          typeof item.value === "string" ? item.value : JSON.stringify(item.value ?? "");
        window.localStorage.setItem(key, value);
      });
    },
    args: [entries],
  });
}

async function setIndexedDB(tabId, indexedDbData) {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: async (payload) => {
      const databases = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.databases)
          ? payload.databases
          : [];

      for (const dbSpec of databases) {
        if (!dbSpec?.name) continue;
        const stores = Array.isArray(dbSpec.stores) ? dbSpec.stores : [];
        const version = Number(dbSpec.version || 1);

        await new Promise((resolve, reject) => {
          const openReq = indexedDB.open(dbSpec.name, version);

          openReq.onupgradeneeded = () => {
            const db = openReq.result;
            stores.forEach((storeSpec) => {
              if (!storeSpec?.name) return;
              if (!db.objectStoreNames.contains(storeSpec.name)) {
                db.createObjectStore(storeSpec.name, {
                  keyPath: storeSpec.keyPath,
                  autoIncrement: !!storeSpec.autoIncrement,
                });
              }
            });
          };

          openReq.onerror = () => reject(openReq.error || new Error("Failed to open IndexedDB"));
          openReq.onsuccess = () => {
            const db = openReq.result;
            if (!stores.length) {
              db.close();
              resolve();
              return;
            }

            const storeNames = stores.map((s) => s.name).filter(Boolean);
            if (!storeNames.length) {
              db.close();
              resolve();
              return;
            }

            const tx = db.transaction(storeNames, "readwrite");

            stores.forEach((storeSpec) => {
              if (!storeSpec?.name) return;
              const store = tx.objectStore(storeSpec.name);
              const records = Array.isArray(storeSpec.records) ? storeSpec.records : [];
              const hasInlineKeyPath = !!storeSpec.keyPath;
              records.forEach((record) => {
                if (!record) return;

                const hasExplicitKey = Object.prototype.hasOwnProperty.call(record, "key");
                const rawValue = Object.prototype.hasOwnProperty.call(record, "value")
                  ? record.value
                  : record;

                if (hasInlineKeyPath) {
                  // For keyPath stores (e.g. Firebase), key must be inside the value object.
                  if (
                    hasExplicitKey &&
                    rawValue &&
                    typeof rawValue === "object" &&
                    typeof storeSpec.keyPath === "string" &&
                    !Object.prototype.hasOwnProperty.call(rawValue, storeSpec.keyPath)
                  ) {
                    rawValue[storeSpec.keyPath] = record.key;
                  }
                  store.put(rawValue);
                  return;
                }

                if (hasExplicitKey) {
                  store.put(rawValue, record.key);
                } else {
                  store.put(rawValue);
                }
              });
            });

            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error || new Error("Failed to write IndexedDB records"));
          };
        });
      }
    },
    args: [indexedDbData],
  });
}

async function handleApplyToolAccess(payload) {
  const selfInfo = await getSelfExtensionSecurityInfo();
  const isLocalBackend = BACKEND_URL.includes("localhost") || BACKEND_URL.includes("127.0.0.1");
  if (payload?.extensionConfig?.requireOfficialExtension && !isLocalBackend && !selfInfo.isOfficial) {
    return {
      ok: false,
      error: "Official Extension Required: Developer-mode or locally edited extensions are blocked. Please install the official extension from Chrome Web Store.",
    };
  }

  const hostile = await scanForHostileExtensions();
  if (hostile) {
    return {
      ok: false,
      error: `Security Policy Violation: You cannot launch tools while '${hostile.name}' is installed. Please remove it and try again.`,
    };
  }

  payload = payload || {};
  let targetUrl = payload.targetUrl;
  const loginMethod = payload.loginMethod || "none";
  const loginData = payload.loginData;

  if (!targetUrl) {
    throw new Error("Missing target URL");
  }

  if (!getOrigin(targetUrl)) {
    throw new Error("Invalid target URL");
  }

  if (payload.extensionConfig) {
    const incomingCfg =
      payload.toolId && !payload.extensionConfig.activeToolId
        ? { ...payload.extensionConfig, activeToolId: String(payload.toolId) }
        : payload.extensionConfig;
    await applyAndSaveExtensionConfig(incomingCfg);
    await chrome.storage.local.set({
      uddoktabd_last_sync: Date.now(),
      uddoktabd_sync_status: "synced",
      uddoktabd_proxy_restart_required: false,
    });
  }

  // If launching ChatGPT and user already has an assigned project, open it directly
  const isChatGptLaunch = urlMatchesDomain(targetUrl, ["chatgpt.com"]);
  const activeConfig = payload.extensionConfig || (await getStoredExtensionConfig());
  if (
    isChatGptLaunch &&
    activeConfig?.projectIsolationEnabled !== false &&
    activeConfig?.chatgptProject?.projectUrl
  ) {
    try {
      const parsedTarget = new URL(targetUrl);
      if (parsedTarget.pathname === "/" || parsedTarget.pathname === "") {
        targetUrl = activeConfig.chatgptProject.projectUrl;
      }
    } catch {}
  }

  // Clear existing site data without relying on a fully loaded tab.
  try {
    await clearSiteDataForTarget(targetUrl);
  } catch {
    // Fallback: cookies at least.
    await clearCookiesForTarget(targetUrl);
  }

  // Cookies-only flow: avoid waiting for tab "complete" (slow sites can exceed 15s).
  if (loginMethod === "cookies") {
    await setCookies(targetUrl, loginData);
    await chrome.tabs.create({ url: targetUrl, active: true });
    return { ok: true };
  }

  const newTab = await chrome.tabs.create({ url: targetUrl, active: true });
  if (!newTab?.id) {
    throw new Error("Failed to create target tab");
  }

  // For localStorage/IndexedDB injection we still prefer a loaded document, but allow more time.
  await waitForTabComplete(newTab.id, 60000);

  if (loginMethod === "cookies") {
    await setCookies(targetUrl, loginData);
  } else if (loginMethod === "localstorage") {
    await setLocalStorage(newTab.id, loginData);
  } else if (loginMethod === "indexeddb") {
    await setIndexedDB(newTab.id, loginData);
  }

  await chrome.tabs.reload(newTab.id);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "APPLY_TOOL_ACCESS") return false;

  (async () => {
    try {
      const result = await handleApplyToolAccess(message.payload);
      sendResponse(result);
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || "Failed to apply tool access data" });
    }
  })();

  return true;
});

// Intercept direct navigation to ChatGPT/Grok/Canva logout url and guard protected domains against hostile extensions
chrome.webNavigation.onBeforeNavigate.addListener(
  async (details) => {
    if (!details.url) return;

    let parsedPath = "";
    try {
      parsedPath = new URL(details.url).pathname.toLowerCase();
    } catch {}
    const isLogoutPath = parsedPath.includes("/auth/logout") || parsedPath === "/logout" || parsedPath.startsWith("/logout/");

    if (urlMatchesDomain(details.url, ["chatgpt.com"]) && isLogoutPath) {
      chrome.tabs.update(details.tabId, { url: "https://chatgpt.com/" });
      return;
    } else if (urlMatchesDomain(details.url, ["grok.com"]) && isLogoutPath) {
      chrome.tabs.update(details.tabId, { url: "https://grok.com/" });
      return;
    } else if (urlMatchesDomain(details.url, ["canva.com"]) && isLogoutPath) {
      chrome.tabs.update(details.tabId, { url: "https://www.canva.com/" });
      return;
    }

    if (details.frameId === 0) {
      const protectedHosts = ["chatgpt.com", "openai.com", "canva.com", "grok.com", "x.ai", "semrush.com", "grammarly.com", "toolsfrog.com", "1clkaccess.store", "digitavision.com"];
      const isProtected = urlMatchesDomain(details.url, protectedHosts);
      if (isProtected) {
        const hostile = await scanForHostileExtensions();
        if (hostile) {
          console.warn(`[UddoktaBD Security] Blocked tool navigation due to prohibited extension: ${hostile.name}`);
          await purgeAllToolData();
          chrome.tabs.update(details.tabId, { 
            url: `${BACKEND_URL}/dashboard?security_violation=prohibited_extension&ext=${encodeURIComponent(hostile.name)}` 
          });
          return;
        }

        // Hostile extension checks are enforced here. Normal browsing/login to tools
        // is allowed; shared sessions are protected because cookies are only injected
        // via authorized dashboard launch and purged on UddoktaBD logout.
      }
    }
  }
);



// --- UDDOKTABD UNIFIED USER-AGENT & CHATGPT PROXY MODULE ---
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

const TOOL_REQUEST_DOMAINS = [
  "chatgpt.com",
  "openai.com",
  "oaistatic.com",
  "oaiusercontent.com",
  "canva.com",
  "grok.com",
  "x.ai",
  "grammarly.com",
  "digitavision.com",
  "toolsfrog.com",
  "1clkaccess.store",
  "semrush.com",
];

const UA_RULE_ID = 1001;
const proxyAuthRetries = new Map();
const HARD_PROXY_TUNNEL_ERRORS = new Set([
  "net::ERR_TUNNEL_CONNECTION_FAILED",
  "net::ERR_PROXY_CONNECTION_FAILED",
  "net::ERR_PROXY_AUTH_UNSUPPORTED",
  "net::ERR_UNEXPECTED_PROXY_AUTH",
  "net::ERR_MANDATORY_PROXY_CONFIGURATION_FAILED",
  "net::ERR_PROXY_CERTIFICATE_INVALID",
]);
const SOFT_PROXY_ERRORS = new Set([
  "net::ERR_HTTP_RESPONSE_CODE_FAILURE",
  "net::ERR_EMPTY_RESPONSE",
  "net::ERR_CONNECTION_CLOSED",
  "net::ERR_CONNECTION_RESET",
  "net::ERR_TIMED_OUT",
  "net::ERR_CONNECTION_TIMED_OUT",
]);
let proxyFailoverPromise = null;
let lastProxyFailoverAt = 0;
let pendingMainFrameReloadTabId = null;
let pacRevision = 0;
let lastAppliedProxyKey = null;

function getProxyKey(p) {
  const scheme = p?.scheme === "https" ? "https" : "http";
  const host = String(p?.host || "").trim().toLowerCase();
  const port = parseInt(String(p?.port || "0"), 10) || 0;
  const username = String(p?.username || "");
  return `${scheme}://${host}:${port}|${username}`;
}

function deriveClientHintsFromUA(ua) {
  const fullMatch = String(ua || "").match(/(?:Chrome|CriOS)\/([\d.]+)/i);
  const fullVer = fullMatch ? fullMatch[1] : "158.0.0.0";
  const major = fullVer.split(".")[0] || "158";
  const secChUa = `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not.A/Brand";v="99"`;
  const secChUaFullVersionList = `"Chromium";v="${fullVer}", "Google Chrome";v="${fullVer}", "Not.A/Brand";v="99.0.0.0"`;

  let secChUaPlatform = `"Windows"`;
  let secChUaPlatformVersion = `"15.0.0"`;
  if (/Macintosh|Mac OS X/i.test(ua)) {
    secChUaPlatform = `"macOS"`;
    secChUaPlatformVersion = `"15.0.0"`;
  } else if (/Android/i.test(ua)) {
    secChUaPlatform = `"Android"`;
    secChUaPlatformVersion = `"10.0.0"`;
  } else if (/iPhone|iPad|iOS/i.test(ua)) {
    secChUaPlatform = `"iOS"`;
    secChUaPlatformVersion = `"18.7.0"`;
  } else if (/Linux/i.test(ua)) {
    secChUaPlatform = `"Linux"`;
    secChUaPlatformVersion = `"6.5.0"`;
  }

  const secChUaMobile = /Mobile|Android|iPhone|iPad/i.test(ua) ? "?1" : "?0";
  return { secChUa, secChUaFullVersionList, secChUaPlatform, secChUaPlatformVersion, secChUaMobile };
}

async function applyUserAgentRules(userAgent) {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const ua = typeof userAgent === "string" && userAgent.trim() ? userAgent.trim() : DEFAULT_USER_AGENT;
  const {
    secChUa,
    secChUaFullVersionList,
    secChUaPlatform,
    secChUaPlatformVersion,
    secChUaMobile,
  } = deriveClientHintsFromUA(ua);

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [UA_RULE_ID],
      addRules: [
        {
          id: UA_RULE_ID,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "User-Agent", operation: "set", value: ua },
              { header: "Sec-CH-UA", operation: "set", value: secChUa },
              { header: "Sec-CH-UA-Full-Version-List", operation: "set", value: secChUaFullVersionList },
              { header: "Sec-CH-UA-Mobile", operation: "set", value: secChUaMobile },
              { header: "Sec-CH-UA-Platform", operation: "set", value: secChUaPlatform },
              { header: "Sec-CH-UA-Platform-Version", operation: "set", value: secChUaPlatformVersion },
            ],
          },
          condition: {
            requestDomains: TOOL_REQUEST_DOMAINS,
            resourceTypes: [
              "main_frame",
              "sub_frame",
              "stylesheet",
              "script",
              "image",
              "font",
              "object",
              "xmlhttprequest",
              "ping",
              "media",
              "websocket",
              "other",
            ],
          },
        },
      ],
    });
  } catch (e) {
    console.warn("[UddoktaBD] Failed to update User-Agent DNR rule:", e);
  }
}

async function clearProxySettings() {
  if (!chrome.proxy?.settings?.clear) return;
  try {
    await chrome.proxy.settings.clear({ scope: "regular" });
  } catch (e) {
    console.warn("[UddoktaBD] Failed to clear proxy settings:", e);
  }
}

async function applyProxySettings(proxyConfig, options = {}) {
  if (!chrome.proxy?.settings?.set) return;

  const host = String(proxyConfig?.host || "").trim().replace(/[^a-zA-Z0-9.\-:[\]]/g, "");
  const port = parseInt(String(proxyConfig?.port || "0"), 10);
  const enabled = Boolean(proxyConfig?.enabled && host && Number.isFinite(port) && port > 0 && port <= 65535);

  if (!enabled) {
    lastAppliedProxyKey = null;
    await clearProxySettings();
    return;
  }

  const nextKey = getProxyKey(proxyConfig);
  const proxyChanged = Boolean(options.forceReset || (lastAppliedProxyKey && lastAppliedProxyKey !== nextKey));
  if (proxyChanged) {
    proxyAuthRetries.clear();
    await clearProxySettings();
    try {
      if (chrome.webRequest?.handlerBehaviorChanged) {
        chrome.webRequest.handlerBehaviorChanged();
      }
    } catch {}
  }

  pacRevision += 1;
  const pacDirective = proxyConfig?.scheme === "https" ? "HTTPS" : "PROXY";
  const pacData = `
    // rev=${pacRevision}-${Date.now()}
    function FindProxyForURL(url, host) {
      host = (host || "").toLowerCase();
      if (
        host === "chatgpt.com" || shExpMatch(host, "*.chatgpt.com") ||
        host === "openai.com" || shExpMatch(host, "*.openai.com")
      ) {
        return "${pacDirective} ${host}:${port}";
      }
      return "DIRECT";
    }
  `;

  try {
    await chrome.proxy.settings.set({
      value: {
        mode: "pac_script",
        pacScript: { data: pacData },
      },
      scope: "regular",
    });
    lastAppliedProxyKey = nextKey;
  } catch (e) {
    console.warn("[UddoktaBD] Failed to apply ChatGPT proxy settings:", e);
  }
}

async function getStoredExtensionConfig() {
  const res = await chrome.storage.local.get("uddoktabd_extension_config");
  return (
    res?.uddoktabd_extension_config || {
      userAgent: DEFAULT_USER_AGENT,
      projectIsolationEnabled: true,
      proxy: { enabled: false },
      chatgptProject: {
        accountKey: "default",
        projectId: null,
        projectUrl: null,
        projectName: null,
        projectIds: [],
        chatIds: [],
      },
      chatgptProjects: {},
    }
  );
}

async function applyAndSaveExtensionConfig(incomingConfig) {
  const existing = await getStoredExtensionConfig();
  const hasIncomingProject = Boolean(incomingConfig?.chatgptProject);
  const incomingProjects =
    incomingConfig?.chatgptProjects && typeof incomingConfig.chatgptProjects === "object"
      ? incomingConfig.chatgptProjects
      : null;

  const merged = {
    isAdmin:
      typeof incomingConfig?.isAdmin === "boolean"
        ? incomingConfig.isAdmin
        : Boolean(existing.isAdmin),
    activeToolId:
      incomingConfig && Object.prototype.hasOwnProperty.call(incomingConfig, "activeToolId")
        ? incomingConfig.activeToolId || null
        : existing.activeToolId || null,
    userAgent:
      typeof incomingConfig?.userAgent === "string" && incomingConfig.userAgent.trim()
        ? incomingConfig.userAgent.trim()
        : existing.userAgent || DEFAULT_USER_AGENT,
    projectIsolationEnabled:
      typeof incomingConfig?.projectIsolationEnabled === "boolean"
        ? incomingConfig.projectIsolationEnabled
        : existing.projectIsolationEnabled ?? true,
    proxy: incomingConfig?.proxy !== null && incomingConfig?.proxy !== undefined ? incomingConfig.proxy : existing.proxy,
    chatgptProject: hasIncomingProject
      ? {
          accountKey: incomingConfig.chatgptProject.accountKey || "default",
          projectId: incomingConfig.chatgptProject.projectId ?? null,
          projectUrl: incomingConfig.chatgptProject.projectUrl ?? null,
          projectName: incomingConfig.chatgptProject.projectName ?? existing.chatgptProject?.projectName ?? null,
          projectIds: Array.isArray(incomingConfig.chatgptProject.projectIds)
            ? incomingConfig.chatgptProject.projectIds
            : incomingConfig.chatgptProject.projectId
              ? [incomingConfig.chatgptProject.projectId]
              : [],
          chatIds: Array.isArray(incomingConfig.chatgptProject.chatIds)
            ? incomingConfig.chatgptProject.chatIds
            : [],
        }
      : existing.chatgptProject,
    chatgptProjects: incomingProjects !== null ? incomingProjects : existing.chatgptProjects || {},
  };

  await chrome.storage.local.set({ uddoktabd_extension_config: merged });
  await applyUserAgentRules(merged.userAgent);
  if (merged.proxy) {
    await applyProxySettings(merged.proxy);
  }
  console.log(
    `[UddoktaBD] Config applied (Proxy: ${merged.proxy?.enabled ? `${merged.proxy.scheme}://${merged.proxy.host}:${merged.proxy.port}` : "off"}, UA: ${merged.userAgent})`
  );
  return merged;
}

if (chrome.webRequest?.onAuthRequired) {
  chrome.webRequest.onAuthRequired.addListener(
    (details, callback) => {
      if (!details.isProxy) {
        callback({});
        return;
      }

      (async () => {
        try {
          const now = Date.now();
          const retryKey = `${details.requestId}|${details.challenger?.host || ""}|${details.url || ""}`;
          const prev = proxyAuthRetries.get(retryKey);
          if (prev && now - prev.ts < 15000 && prev.count >= 4) {
            callback({ cancel: true });
            return;
          }
          proxyAuthRetries.set(retryKey, {
            count: prev && now - prev.ts < 15000 ? prev.count + 1 : 1,
            ts: now,
          });
          if (proxyAuthRetries.size > 100) {
            for (const [k, v] of proxyAuthRetries.entries()) {
              if (now - v.ts > 30000) proxyAuthRetries.delete(k);
            }
          }

          const config = await getStoredExtensionConfig();
          const proxy = config?.proxy;
          if (proxy?.enabled) {
            const chalHost = String(details.challenger?.host || "").toLowerCase();
            const chalPort = Number(details.challenger?.port || 0);
            const activeHost = String(proxy.host || "").toLowerCase();
            const activePort = Number(proxy.port || 0);
            const activeMatches =
              (!chalHost || chalHost === activeHost) &&
              (!chalPort || chalPort === activePort);

            let creds = null;
            if (activeMatches && (proxy.username || proxy.password)) {
              // ALWAYS prioritize the active selected/rotated proxy credentials first.
              // Critical when multiple Webshare free accounts share the same host:port.
              creds = proxy;
            } else {
              const pool = Array.isArray(proxy.pool) ? proxy.pool : [];
              const matchedPool =
                chalHost && chalPort
                  ? pool.find(
                      (p) =>
                        String(p?.host || "").toLowerCase() === chalHost &&
                        Number(p?.port || 0) === chalPort
                    )
                  : null;
              creds = matchedPool || proxy;
            }
            if (creds?.username || creds?.password) {
              callback({
                authCredentials: {
                  username: String(creds.username || ""),
                  password: String(creds.password || ""),
                },
              });
              return;
            }
          }
          callback({});
        } catch {
          callback({});
        }
      })();
    },
    { urls: ["<all_urls>"] },
    ["asyncBlocking"]
  );
}

async function notifyBackendProxyFailover(userId, failedEntry, reason, toolId) {
  if (!userId || !failedEntry?.host || !failedEntry?.port) return null;
  try {
    if (!currentDeviceId) currentDeviceId = await getOrCreateDeviceId();
    const notifyRes = await fetch(`${BACKEND_URL}/api/extension/proxy-failover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: userId,
        deviceId: currentDeviceId,
        version: chrome.runtime.getManifest().version,
        toolId: toolId || null,
        failedProxy: failedEntry,
        clientError: String(reason || "tunnel_failed"),
      }),
    });
    if (notifyRes.ok) {
      return await notifyRes.json().catch(() => null);
    }
  } catch {}
  return null;
}

async function probeChatGptTrace(timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const traceRes = await fetch(`https://chatgpt.com/cdn-cgi/trace?t=${Date.now()}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (traceRes.ok) {
      const traceText = await traceRes.text();
      if (traceText.includes("ip=")) {
        return { ok: true, traceText };
      }
    }
    return { ok: false, status: traceRes.status };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: err?.message || "probe_failed" };
  }
}

async function failoverToNextWorkingProxy(reason, options = {}) {
  if (proxyFailoverPromise) return proxyFailoverPromise;

  proxyFailoverPromise = (async () => {
    try {
      const storage = await chrome.storage.local.get([
        "uddoktabd_user_id",
        "uddoktabd_extension_config",
        "uddoktabd_proxy_cooldowns",
      ]);
      const config = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
      const proxy = config?.proxy;
      if (!proxy?.enabled) {
        return { ok: false, rotated: false };
      }

      // For softer network errors (e.g. reset/timeout), verify ChatGPT trace really fails first
      if (options.verifyFirst) {
        const probe = await probeChatGptTrace(4500);
        if (probe.ok) {
          return { ok: true, rotated: false, traceText: probe.traceText };
        }
      }

      const pool = Array.isArray(proxy?.pool) ? proxy.pool : [];
      const activeToolId = config?.activeToolId || proxy?.toolId || null;
      const now = Date.now();
      const cooldowns = { ...(storage.uddoktabd_proxy_cooldowns || {}) };
      const failedEntry = {
        scheme: proxy.scheme || "http",
        host: proxy.host,
        port: proxy.port,
        username: proxy.username || "",
        password: proxy.password || "",
      };
      const failedKey = getProxyKey(failedEntry);
      cooldowns[failedKey] = now + 15 * 60 * 1000;

      // Always ask server to verify & rotate too when pool is small or local tries fail
      if (pool.length <= 1) {
        const notifyData = await notifyBackendProxyFailover(storage.uddoktabd_user_id, failedEntry, reason, activeToolId);
        if (notifyData?.extensionConfig && notifyData.rotated) {
          lastProxyFailoverAt = Date.now();
          await applyAndSaveExtensionConfig(notifyData.extensionConfig);
          await chrome.storage.local.set({
            uddoktabd_proxy_cooldowns: cooldowns,
            uddoktabd_proxy_restart_required: Boolean(notifyData.sameHostPortRotated),
          });
          return { ok: true, rotated: true, proxy: notifyData.extensionConfig.proxy, restartRequired: Boolean(notifyData.sameHostPortRotated) };
        }
        return { ok: false, rotated: false };
      }

      const others = pool.filter((p) => getProxyKey(p) !== failedKey);
      const nonCooled = others.filter((p) => !cooldowns[getProxyKey(p)] || cooldowns[getProxyKey(p)] <= now);
      const cooled = others.filter((p) => cooldowns[getProxyKey(p)] > now);
      const orderedCandidates = [...nonCooled, ...cooled];
      const failedHostPort = `${String(failedEntry.host || "").toLowerCase()}:${Number(failedEntry.port || 0)}`;

      for (const candidate of orderedCandidates) {
        const reorderedPool = [
          candidate,
          ...pool.filter((p) => getProxyKey(p) !== getProxyKey(candidate) && getProxyKey(p) !== failedKey),
        ];
        const nextProxy = {
          ...proxy,
          enabled: true,
          scheme: candidate.scheme === "https" ? "https" : "http",
          host: candidate.host,
          port: candidate.port,
          username: candidate.username || "",
          password: candidate.password || "",
          pool: reorderedPool,
        };
        await chrome.storage.local.set({
          uddoktabd_extension_config: { ...config, proxy: nextProxy },
        });
        await applyProxySettings(nextProxy, { forceReset: true });
        await new Promise((r) => setTimeout(r, 300));

        const probe = await probeChatGptTrace(6000);
        if (probe.ok) {
          lastProxyFailoverAt = Date.now();
          await chrome.storage.local.set({
            uddoktabd_proxy_cooldowns: cooldowns,
            uddoktabd_proxy_restart_required: false,
          });
          console.warn(`[UddoktaBD] Proxy failover succeeded: switched to ${candidate.host}:${candidate.port} (${candidate.username || "no-auth"})`);

          const notifyData = await notifyBackendProxyFailover(storage.uddoktabd_user_id, failedEntry, reason, activeToolId);
          if (notifyData?.extensionConfig && notifyData.rotated) {
            await applyAndSaveExtensionConfig(notifyData.extensionConfig);
          }
          return { ok: true, rotated: true, proxy: nextProxy, traceText: probe.traceText };
        }

        cooldowns[getProxyKey(candidate)] = Date.now() + 15 * 60 * 1000;
      }

      // Local tries all failed (often Chrome HttpAuthCache pinning old user:pass on same host:port).
      // Still notify the backend so the server verifies & rotates globally!
      const notifyData = await notifyBackendProxyFailover(storage.uddoktabd_user_id, failedEntry, reason, activeToolId);
      if (notifyData?.extensionConfig && notifyData.rotated) {
        lastProxyFailoverAt = Date.now();
        await applyAndSaveExtensionConfig(notifyData.extensionConfig);
        const newHostPort = `${String(notifyData.extensionConfig?.proxy?.host || "").toLowerCase()}:${Number(notifyData.extensionConfig?.proxy?.port || 0)}`;
        const sameHp = Boolean(notifyData.sameHostPortRotated || (failedHostPort && failedHostPort === newHostPort));
        await chrome.storage.local.set({
          uddoktabd_proxy_cooldowns: cooldowns,
          uddoktabd_proxy_restart_required: sameHp,
        });
        console.warn(
          `[UddoktaBD] Server rotated proxy to ${notifyData.extensionConfig?.proxy?.host}:${notifyData.extensionConfig?.proxy?.port} (${notifyData.extensionConfig?.proxy?.username || ""}). Restart required: ${sameHp}`
        );
        return {
          ok: !sameHp,
          rotated: true,
          restartRequired: sameHp,
          proxy: notifyData.extensionConfig.proxy,
        };
      }

      // Truly all proxies failed -> restore original proxy config
      await chrome.storage.local.set({ uddoktabd_extension_config: config });
      await applyProxySettings(proxy, { forceReset: true });
      return { ok: false, rotated: false };
    } finally {
      const reloadTabId = pendingMainFrameReloadTabId;
      pendingMainFrameReloadTabId = null;
      proxyFailoverPromise = null;
      if (reloadTabId !== null && Date.now() - lastProxyFailoverAt < 5000) {
        try {
          await chrome.tabs.reload(reloadTabId);
        } catch {}
      }
    }
  })();

  return proxyFailoverPromise;
}

if (chrome.webRequest?.onErrorOccurred) {
  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      const isHard = HARD_PROXY_TUNNEL_ERRORS.has(details.error);
      const isSoft = SOFT_PROXY_ERRORS.has(details.error);
      if (!isHard && !isSoft) return;

      if (details.type === "main_frame" && details.tabId >= 0) {
        pendingMainFrameReloadTabId = details.tabId;
      }
      if (proxyFailoverPromise) return;
      if (Date.now() - lastProxyFailoverAt < 8000) return;

      (async () => {
        const config = await getStoredExtensionConfig();
        if (!config?.proxy?.enabled) return;

        const res = await failoverToNextWorkingProxy(details.error, { verifyFirst: !isHard });
        if (res?.rotated && !res?.restartRequired && details.type === "main_frame" && details.tabId >= 0) {
          try {
            await chrome.tabs.reload(details.tabId);
          } catch {}
        }
      })();
    },
    { urls: ["*://*.chatgpt.com/*", "*://*.openai.com/*"] }
  );
}

// --- UDDOKTABD SECURITY MODULE ---
// Defaults to live production, but automatically adapts if accessed from localhost:3003
let BACKEND_URL = "https://tools.uddoktabd.com";
chrome.storage.local.get("uddoktabd_backend_url").then((res) => {
  if (res && res.uddoktabd_backend_url) {
    BACKEND_URL = res.uddoktabd_backend_url;
  }
});
let currentDeviceId = null;
const OFFICIAL_EXTENSION_ID = "naolbfdgjgfehcjeojagkoipnbokgjni";

async function getSelfExtensionSecurityInfo() {
  let selfInfo = null;
  try {
    if (chrome.management?.getSelf) {
      selfInfo = await chrome.management.getSelf();
    }
  } catch {}
  const extId = selfInfo?.id || chrome.runtime.id;
  const installType = selfInfo?.installType || "unknown";
  const isOfficial = extId === OFFICIAL_EXTENSION_ID && installType !== "development";
  return { extId, installType, isOfficial };
}

const VPN_EXTENSION_PATTERNS = [
  /\bvpn\b/i,
  /nordvpn/i,
  /expressvpn/i,
  /surfshark/i,
  /proton\s?vpn/i,
  /urban\s?vpn/i,
  /hola\s?vpn/i,
  /browsec/i,
  /veepn/i,
  /touch\s?vpn/i,
  /setupvpn/i,
  /zenmate/i,
  /windscribe/i,
  /tunnelbear/i,
  /cyberghost/i,
  /private internet access/i,
  /mullvad/i,
  /hotspot\s?shield/i,
  /betternet/i,
  /hide\.?me/i,
  /planet\s?vpn/i,
  /1clickvpn/i,
  /adguard\s?vpn/i,
  /switchyomega/i,
  /foxyproxy/i,
  /proxy\s?(helper|manager|switcher|vpn)/i,
];

async function scanForVpnExtensions() {
  const vpnExtensions = [];
  try {
    if (chrome.management?.getAll) {
      const extensions = await chrome.management.getAll();
      for (const ext of extensions) {
        if (!ext || !ext.enabled || ext.id === chrome.runtime.id) continue;
        const text = `${ext.name || ""} ${ext.shortName || ""} ${ext.description || ""}`;
        if (VPN_EXTENSION_PATTERNS.some((p) => p.test(text))) {
          vpnExtensions.push({ id: ext.id, name: ext.name || ext.shortName || "VPN Extension" });
        }
      }
    }
  } catch {}

  let proxyHijacked = false;
  try {
    if (chrome.proxy?.settings?.get) {
      const proxyState = await chrome.proxy.settings.get({});
      if (proxyState?.levelOfControl === "controlled_by_other_extension") {
        proxyHijacked = true;
      }
    }
  } catch {}

  return { vpnExtensions, proxyHijacked };
}

// Known extension IDs of hostile cookie scrapers / editors / header modifiers
const HOSTILE_EXTENSION_IDS = [
  "hlkenndednhfkekhgcdicdfddnkalmdm", // Cookie-Editor (Official moustachauve)
  "fngmhnnpilhplaeedifhccceomclgfbg", // EditThisCookie
  "idgpnmonknjnojddfkpgkljpfnnfcklj", // ModHeader
  "caljgklbbfbcjjanaijlacgncafpegll", // Cookie-Editor alternative
  "ennkfpdagdmalddaajipgggmbfikjmha", // J2TEAM Cookies
  "lopnbnndgihiknakflpepnccipnmignc", // Cookie AutoDelete
  "bfbameneiokkgbdmiekhjnmfkcnldjon", // Web Developer Tools
];

// Broad regex patterns to match any cookie editing, dumping, or storage scraping extensions
const HOSTILE_PATTERNS = [
  /cookie[-_\s]?editor/i,
  /edit[-_\s]?this[-_\s]?cookie/i,
  /cookie[-_\s]?manager/i,
  /cookie[-_\s]?exporter/i,
  /export.*cookie/i,
  /cookie.*export/i,
  /get[-_\s]?cookies/i,
  /cookie[-_\s]?dump/i,
  /dump[-_\s]?cookies/i,
  /storage[-_\s]?area[-_\s]?explorer/i,
  /modheader/i,
  /j2team[-_\s]?cookies/i,
  /web[-_\s]?developer[-_\s]?tools/i,
  /tampermonkey/i,
  /violentmonkey/i
];

function isHostileExtension(ext) {
  if (!ext || !ext.enabled) return false;
  // Never flag our own extension
  if (ext.id === chrome.runtime.id) return false;

  // 1. Check known IDs
  if (HOSTILE_EXTENSION_IDS.includes(ext.id)) return true;

  // 2. Check Name and ShortName against patterns
  const name = ext.name || "";
  const shortName = ext.shortName || "";
  for (const pattern of HOSTILE_PATTERNS) {
    if (pattern.test(name) || pattern.test(shortName)) {
      return true;
    }
  }

  // 3. Check Description
  const desc = ext.description || "";
  if (
    /edit(ing)?\s+cookies/i.test(desc) ||
    /export(ing)?\s+cookies/i.test(desc) ||
    /cookie\s+manager/i.test(desc) ||
    /cookie\s+editor/i.test(desc)
  ) {
    return true;
  }

  return false;
}

async function scanForHostileExtensions() {
  if (!chrome.management || !chrome.management.getAll) {
    console.warn("[UddoktaBD Security] chrome.management API not available (please reload unpacked extension at chrome://extensions)");
    return null;
  }
  try {
    const extensions = await chrome.management.getAll();
    const hostile = extensions.find(isHostileExtension);
    if (hostile) {
      console.warn(`[UddoktaBD Security] PROHIBITED EXTENSION DETECTED: "${hostile.name}" (ID: ${hostile.id})`);
    }
    return hostile || null;
  } catch (e) {
    console.error("[UddoktaBD Security] Error scanning extensions:", e);
    return null;
  }
}

// Real-time detection when user installs or enables a prohibited extension
try {
  if (chrome.management && chrome.management.onInstalled) {
    chrome.management.onInstalled.addListener(async (info) => {
      if (isHostileExtension(info)) {
        console.warn("[UddoktaBD Security] Hostile extension installed in real-time:", info.name);
        await performSync();
      }
    });
  }
  if (chrome.management && chrome.management.onEnabled) {
    chrome.management.onEnabled.addListener(async (info) => {
      if (isHostileExtension(info)) {
        console.warn("[UddoktaBD Security] Hostile extension enabled in real-time:", info.name);
        await performSync();
      }
    });
  }
} catch (e) {}


async function getOrCreateDeviceId() {
  const result = await chrome.storage.local.get("uddoktabd_device_id");
  if (result.uddoktabd_device_id) {
    return result.uddoktabd_device_id;
  }
  const newId = crypto.randomUUID();
  await chrome.storage.local.set({ uddoktabd_device_id: newId });
  return newId;
}

async function purgeAllToolCookies() {
  const TOOL_KEYWORDS = ["chatgpt", "openai", "oaistatic", "oaiusercontent", "canva", "grok", "x.ai", "semrush", "grammarly", "digitavision", "toolsfrog", "1clkaccess"];
  try {
    const allCookies = await chrome.cookies.getAll({});
    let removedCount = 0;
    for (const cookie of allCookies) {
      const isToolCookie = TOOL_KEYWORDS.some(kw => (cookie.domain || "").toLowerCase().includes(kw));
      if (isToolCookie) {
        const cleanDomain = cookie.domain.replace(/^\./, "");
        const paths = [cookie.path || "/", "/"];
        const protocols = [cookie.secure ? "https://" : "http://", "https://", "http://"];
        for (const proto of protocols) {
          for (const p of paths) {
            try {
              await chrome.cookies.remove({
                url: `${proto}${cleanDomain}${p}`,
                name: cookie.name,
                storeId: cookie.storeId
              });
              removedCount++;
            } catch (_) {}
          }
        }
      }
    }
    console.log(`[UddoktaBD Security] Cleaned ${removedCount} tool session cookies.`);
  } catch (e) {
    console.error("[UddoktaBD Security] Error purging all cookies:", e);
  }
}

async function purgeAllToolBrowsingData() {
  const origins = [
    "https://chatgpt.com",
    "https://www.chatgpt.com",
    "https://auth.openai.com",
    "https://platform.openai.com",
    "https://openai.com",
    "https://canva.com",
    "https://www.canva.com",
    "https://grok.com",
    "https://x.ai",
    "https://semrush.com",
    "https://www.semrush.com",
    "https://app.grammarly.com",
    "https://grammarly.com",
    "https://digitavision.com",
    "https://toolsfrog.com",
    "https://1clkaccess.store"
  ];

  try {
    if (chrome.browsingData && chrome.browsingData.remove) {
      await chrome.browsingData.remove(
        { origins },
        {
          cookies: true,
          localStorage: true,
          indexedDB: true,
          serviceWorkers: true,
          cacheStorage: true,
          fileSystems: true
        }
      );
      console.log("[UddoktaBD Security] Cleaned browsingData (localStorage/indexedDB) for tool origins.");
    }
  } catch (e) {
    console.warn("[UddoktaBD Security] browsingData.remove warning:", e);
  }
}

async function reloadAllToolTabs() {
  const TOOL_DOMAINS = ["chatgpt.com", "openai.com", "canva.com", "grok.com", "x.ai", "semrush.com", "grammarly.com", "digitavision.com", "toolsfrog.com", "1clkaccess.store"];
  try {
    if (chrome.tabs && chrome.tabs.query) {
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        const tabUrl = tab.url || tab.pendingUrl || "";
        if (urlMatchesDomain(tabUrl, TOOL_DOMAINS)) {
          console.log(`[UddoktaBD Security] Reloading tool tab ${tab.id} (${tabUrl}) to show logged-out state`);
          try {
            await chrome.tabs.reload(tab.id);
          } catch (_) {}
        }
      }
    }
  } catch (e) {
    console.warn("[UddoktaBD Security] Failed to reload tool tabs:", e);
  }
}

async function purgeAllToolData() {
  console.log("[UddoktaBD Security] >>> PURGING ALL TOOL SESSIONS, COOKIES & RELOADING TABS <<<");
  await clearProxySettings();
  await purgeAllToolCookies();
  await purgeAllToolBrowsingData();
  await reloadAllToolTabs();
}


async function performSync() {
  if (!currentDeviceId) currentDeviceId = await getOrCreateDeviceId();
  const storage = await chrome.storage.local.get(["uddoktabd_user_id", "uddoktabd_offline_logs", "uddoktabd_extension_config"]);
  const currentUserId = storage.uddoktabd_user_id;
  const activeToolId = storage.uddoktabd_extension_config?.activeToolId || storage.uddoktabd_extension_config?.proxy?.toolId || null;
  
  if (currentUserId) {
    chrome.runtime.setUninstallURL(`${BACKEND_URL}/api/extension/uninstalled?did=${currentDeviceId}&uid=${currentUserId}`);
  }

  const [hostile, selfInfo, vpnWarnings] = await Promise.all([
    scanForHostileExtensions(),
    getSelfExtensionSecurityInfo(),
    scanForVpnExtensions(),
  ]);
  await chrome.storage.local.set({ uddoktabd_vpn_warnings: vpnWarnings });
  const logs = storage.uddoktabd_offline_logs || [];
  
  if (hostile) {
    logs.push({
      type: "MALICIOUS_EXTENSION_DETECTED",
      severity: "CRITICAL",
      details: { extensionName: hostile.name }
    });
    // Actively purge all tool cookies, site data, and close tabs as zero-tolerance action
    await purgeAllToolData();
  }

  if (!currentUserId && logs.length === 0) return; // Nothing to sync if no user

  try {
    const res = await fetch(`${BACKEND_URL}/api/extension/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: currentUserId,
        deviceId: currentDeviceId,
        version: chrome.runtime.getManifest().version,
        extensionId: selfInfo.extId,
        installType: selfInfo.installType,
        toolId: activeToolId,
        logs: logs
      })
    });
    
    if (res.ok) {
       const data = await res.json();
       if (data.action === "PURGE") {
         await purgeAllToolData();
         await chrome.storage.local.remove(["uddoktabd_user_id", "uddoktabd_extension_config", "uddoktabd_last_sync"]);
         await chrome.storage.local.set({ uddoktabd_sync_status: data.reason || "purged" });
         
         await fetch(`${BACKEND_URL}/api/extension/sync`, {
           method: "POST",
           headers: { "Content-Type": "application/json" },
           body: JSON.stringify({ uid: currentUserId, deviceId: currentDeviceId, version: chrome.runtime.getManifest().version, action: "ACK_PURGE" })
         });
       } else if (data.extensionConfig) {
         await applyAndSaveExtensionConfig(data.extensionConfig);
         await chrome.storage.local.set({
           uddoktabd_last_sync: Date.now(),
           uddoktabd_sync_status: "synced",
         });
       }
       
       if (logs.length > 0) {
         await chrome.storage.local.remove(["uddoktabd_offline_logs"]);
       }
    } else {
      await chrome.storage.local.set({ uddoktabd_sync_status: `http_${res.status}` });
    }
  } catch(e) {
    console.error("Sync failed", e);
    await chrome.storage.local.set({ uddoktabd_sync_status: "error" });
  }
}

async function setupSecurity() {
  currentDeviceId = await getOrCreateDeviceId();
  const existingConfig = await getStoredExtensionConfig();
  await applyUserAgentRules(existingConfig?.userAgent || DEFAULT_USER_AGENT);
  if (existingConfig?.proxy?.enabled) {
    await applyProxySettings(existingConfig.proxy);
  }
  
  chrome.alarms.create("sync_heartbeat", { periodInMinutes: 2 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "sync_heartbeat") {
      performSync();
    }
  });

  performSync();
}

// Add listener to register userId when website sends it
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
  if (message.origin && (message.origin.includes("localhost") || message.origin.includes("uddoktabd.com"))) {
    BACKEND_URL = message.origin;
    chrome.storage.local.set({ uddoktabd_backend_url: message.origin });
  }

  if (message.type === "UDDOKTABD_HEARTBEAT") {
    sendResponse({ ok: true, active: true });
    return true;
  } else if (message.type === "GET_PING_INFO") {
    (async () => {
      const [selfInfo, vpnWarnings] = await Promise.all([
        getSelfExtensionSecurityInfo(),
        scanForVpnExtensions(),
      ]);
      sendResponse({
        ok: true,
        version: chrome.runtime.getManifest()?.version || "2.1.7",
        id: selfInfo.extId,
        installType: selfInfo.installType,
        isOfficial: selfInfo.isOfficial,
        vpnWarnings,
      });
    })();
    return true;
  } else if (message.type === "GET_EXTENSION_STATUS") {
    (async () => {
      try {
        const [storage, selfInfo, vpnWarnings] = await Promise.all([
          chrome.storage.local.get([
            "uddoktabd_user_id",
            "uddoktabd_extension_config",
            "uddoktabd_last_sync",
            "uddoktabd_sync_status",
            "uddoktabd_proxy_restart_required",
          ]),
          getSelfExtensionSecurityInfo(),
          scanForVpnExtensions(),
        ]);
        const config = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
        let proxyControlled = false;
        let proxyMode = "system";
        if (chrome.proxy?.settings?.get) {
          const proxyState = await chrome.proxy.settings.get({});
          proxyControlled = proxyState?.levelOfControl === "controlled_by_this_extension";
          proxyMode = proxyState?.value?.mode || "system";
        }
        sendResponse({
          ok: true,
          isAdmin: Boolean(config?.isAdmin),
          extensionId: selfInfo.extId,
          installType: selfInfo.installType,
          isOfficial: selfInfo.isOfficial,
          vpnWarnings,
          synced: Boolean(storage.uddoktabd_user_id && storage.uddoktabd_last_sync),
          userId: storage.uddoktabd_user_id || null,
          lastSyncAt: storage.uddoktabd_last_sync || null,
          syncStatus: storage.uddoktabd_sync_status || "not_synced",
          userAgent: config?.userAgent || DEFAULT_USER_AGENT,
          proxyEnabled: Boolean(config?.proxy?.enabled),
          proxyControlled,
          proxyMode,
          proxyRestartRequired: Boolean(storage.uddoktabd_proxy_restart_required),
          projectName: config?.chatgptProject?.projectName || null,
          hasProject: Boolean(config?.chatgptProject?.projectId),
        });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Status check failed" });
      }
    })();
    return true;
  } else if (message.type === "SYNC_AND_TEST_PROXY") {
    (async () => {
      try {
        await performSync();
        const [storage, selfInfo, vpnWarnings] = await Promise.all([
          chrome.storage.local.get([
            "uddoktabd_user_id",
            "uddoktabd_extension_config",
            "uddoktabd_last_sync",
            "uddoktabd_sync_status",
            "uddoktabd_proxy_restart_required",
          ]),
          getSelfExtensionSecurityInfo(),
          scanForVpnExtensions(),
        ]);
        const config = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
        let proxyControlled = false;
        if (chrome.proxy?.settings?.get) {
          const proxyState = await chrome.proxy.settings.get({});
          proxyControlled = proxyState?.levelOfControl === "controlled_by_this_extension";
        }
        let chatgptIp = null;
        let chatgptLoc = null;
        let proxyTestError = null;
        let proxyRestartRequired = false;
        try {
          const traceRes = await fetch(`https://chatgpt.com/cdn-cgi/trace?t=${Date.now()}`, { cache: "no-store" });
          const traceText = await traceRes.text();
          const ipM = traceText.match(/^ip=(.+)$/m);
          const locM = traceText.match(/^loc=(.+)$/m);
          chatgptIp = ipM ? ipM[1].trim() : null;
          chatgptLoc = locM ? locM[1].trim() : null;
          if (chatgptIp) {
            await chrome.storage.local.set({ uddoktabd_proxy_restart_required: false });
          }
        } catch (err) {
          const failoverRes = await failoverToNextWorkingProxy(err?.message || "sync_test_failed");
          if (failoverRes?.rotated && failoverRes?.traceText) {
            const ipM = failoverRes.traceText.match(/^ip=(.+)$/m);
            const locM = failoverRes.traceText.match(/^loc=(.+)$/m);
            chatgptIp = ipM ? ipM[1].trim() : null;
            chatgptLoc = locM ? locM[1].trim() : null;
          } else if (failoverRes?.restartRequired) {
            proxyRestartRequired = true;
            proxyTestError = "Proxy rotated to a fresh quota account on the same host:port. Please restart Chrome once to clear cached proxy auth.";
          } else {
            proxyTestError = err?.message || "ChatGPT trace request failed";
          }
        }
        sendResponse({
          ok: true,
          isAdmin: Boolean(config?.isAdmin),
          extensionId: selfInfo.extId,
          installType: selfInfo.installType,
          isOfficial: selfInfo.isOfficial,
          vpnWarnings,
          synced: Boolean(storage.uddoktabd_user_id && storage.uddoktabd_last_sync),
          syncStatus: storage.uddoktabd_sync_status || "not_synced",
          lastSyncAt: storage.uddoktabd_last_sync || null,
          userAgent: config?.userAgent || DEFAULT_USER_AGENT,
          proxyEnabled: Boolean(config?.proxy?.enabled),
          proxyControlled,
          proxyRestartRequired,
          chatgptIp,
          chatgptLoc,
          proxyTestError,
        });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Sync test failed" });
      }
    })();
    return true;
  } else if (message.type === "ADMIN_EXPORT_TAB_COOKIES") {
    (async () => {
      try {
        const config = await getStoredExtensionConfig();
        if (!config?.isAdmin) {
          sendResponse({ ok: false, error: "Admin session required." });
          return;
        }
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.url || !tab.url.startsWith("http")) {
          sendResponse({ ok: false, error: "Open a tool website tab first (e.g. chatgpt.com)." });
          return;
        }
        const parsed = new URL(tab.url);
        const parts = parsed.hostname.split(".");
        const baseDomain = parts.length >= 2 ? parts.slice(-2).join(".") : parsed.hostname;
        const domainsToFetch =
          baseDomain === "chatgpt.com" || baseDomain === "openai.com"
            ? ["chatgpt.com", "openai.com"]
            : [baseDomain];

        const buckets = await Promise.all(
          domainsToFetch.map((d) => chrome.cookies.getAll({ domain: d }))
        );
        const dedup = new Map();
        for (const c of buckets.flat()) {
          const key = `${c.storeId || ""}|${c.domain}|${c.path}|${c.name}`;
          if (!dedup.has(key)) dedup.set(key, c);
        }

        const formatted = Array.from(dedup.values()).map((c) => ({
          domain: c.domain,
          expirationDate: c.expirationDate,
          hostOnly: Boolean(c.hostOnly),
          httpOnly: Boolean(c.httpOnly),
          name: c.name,
          path: c.path,
          sameSite: c.sameSite,
          secure: Boolean(c.secure),
          session: Boolean(c.session),
          storeId: c.storeId ?? null,
          value: c.value,
        }));

        sendResponse({
          ok: true,
          domain: baseDomain,
          count: formatted.length,
          json: JSON.stringify(formatted, null, 2),
        });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Failed to export cookies" });
      }
    })();
    return true;
  } else if (message.type === "ADMIN_CLEAR_TAB_SESSION") {
    (async () => {
      try {
        const config = await getStoredExtensionConfig();
        if (!config?.isAdmin) {
          sendResponse({ ok: false, error: "Admin session required." });
          return;
        }
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.url || !tab.url.startsWith("http")) {
          sendResponse({ ok: false, error: "Open a tool website tab first." });
          return;
        }
        if (urlMatchesDomain(tab.url, ["uddoktabd.com"]) || tab.url.includes("localhost")) {
          sendResponse({ ok: false, error: "Cannot clear dashboard tab session here." });
          return;
        }
        try {
          await clearSiteDataForTarget(tab.url);
        } catch {
          await clearCookiesForTarget(tab.url);
        }
        await chrome.tabs.reload(tab.id);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Failed to clear tab session" });
      }
    })();
    return true;
  } else if (message.type === "GET_CHATGPT_CONFIG") {
    (async () => {
      const [storage, vpnWarnings] = await Promise.all([
        chrome.storage.local.get(["uddoktabd_user_id", "uddoktabd_extension_config"]),
        scanForVpnExtensions(),
      ]);
      const config = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
      sendResponse({ ok: true, userId: storage.uddoktabd_user_id || null, config, vpnWarnings });
    })();
    return true;
  } else if (message.type === "SAVE_CHATGPT_PROJECT") {
    (async () => {
      try {
        if (!currentDeviceId) currentDeviceId = await getOrCreateDeviceId();
        const storage = await chrome.storage.local.get(["uddoktabd_user_id", "uddoktabd_extension_config"]);
        const currentUserId = storage.uddoktabd_user_id;
        const existingConfig = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
        const acctKey = message.accountKey || existingConfig?.chatgptProject?.accountKey || "default";
        const prevEntry = existingConfig?.chatgptProjects?.[acctKey] || existingConfig?.chatgptProject || {};
        const mergedIds = Array.from(
          new Set([
            ...(Array.isArray(prevEntry?.projectIds) ? prevEntry.projectIds : []),
            prevEntry?.projectId,
            message.projectId,
          ].filter(Boolean))
        );
        const primaryId = message.addOnly && prevEntry?.projectId ? prevEntry.projectId : message.projectId;
        const primaryUrl = message.addOnly && prevEntry?.projectUrl ? prevEntry.projectUrl : message.projectUrl;
        const updatedProject = {
          accountKey: acctKey,
          projectId: primaryId,
          projectUrl: primaryUrl,
          projectName:
            (message.addOnly && prevEntry?.projectName) ||
            message.projectName ||
            existingConfig?.chatgptProject?.projectName ||
            "UBD-Workspace",
          projectIds: mergedIds,
          chatIds: Array.isArray(prevEntry?.chatIds) ? prevEntry.chatIds : [],
        };
        const updatedProjectsMap = {
          ...(existingConfig?.chatgptProjects || {}),
          [updatedProject.accountKey]: updatedProject,
        };
        const nextConfig = {
          ...existingConfig,
          chatgptProject: updatedProject,
          chatgptProjects: updatedProjectsMap,
        };
        await chrome.storage.local.set({ uddoktabd_extension_config: nextConfig });

        if (currentUserId) {
          await fetch(`${BACKEND_URL}/api/extension/chatgpt-project`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uid: currentUserId,
              deviceId: currentDeviceId,
              version: chrome.runtime.getManifest().version,
              accountKey: acctKey,
              projectId: message.projectId,
              projectUrl: message.projectUrl,
              projectName: message.projectName || updatedProject.projectName,
              addOnly: Boolean(message.addOnly),
            }),
          });
        }
        sendResponse({ ok: true, chatgptProject: updatedProject });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Failed to save ChatGPT project" });
      }
    })();
    return true;
  } else if (message.type === "SAVE_CHATGPT_CHAT") {
    (async () => {
      try {
        if (!currentDeviceId) currentDeviceId = await getOrCreateDeviceId();
        const storage = await chrome.storage.local.get(["uddoktabd_user_id", "uddoktabd_extension_config"]);
        const currentUserId = storage.uddoktabd_user_id;
        const existingConfig = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
        const acctKey = message.accountKey || existingConfig?.chatgptProject?.accountKey || "default";
        const prevEntry = existingConfig?.chatgptProjects?.[acctKey] || existingConfig?.chatgptProject || {};
        const mergedChatIds = Array.from(
          new Set([...(Array.isArray(prevEntry?.chatIds) ? prevEntry.chatIds : []), message.chatId].filter(Boolean))
        );
        const updatedProject = {
          ...prevEntry,
          accountKey: acctKey,
          chatIds: mergedChatIds,
        };
        await chrome.storage.local.set({
          uddoktabd_extension_config: {
            ...existingConfig,
            chatgptProject: updatedProject,
            chatgptProjects: {
              ...(existingConfig?.chatgptProjects || {}),
              [acctKey]: updatedProject,
            },
          },
        });
        if (currentUserId && message.chatId) {
          await fetch(`${BACKEND_URL}/api/extension/chatgpt-project`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uid: currentUserId,
              deviceId: currentDeviceId,
              version: chrome.runtime.getManifest().version,
              accountKey: acctKey,
              chatId: message.chatId,
            }),
          });
        }
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Failed to save ChatGPT chat" });
      }
    })();
    return true;
  } else if (message.type === "CLEAR_CHATGPT_PROJECT") {
    (async () => {
      try {
        if (!currentDeviceId) currentDeviceId = await getOrCreateDeviceId();
        const storage = await chrome.storage.local.get(["uddoktabd_user_id", "uddoktabd_extension_config"]);
        const currentUserId = storage.uddoktabd_user_id;
        const existingConfig = storage.uddoktabd_extension_config || (await getStoredExtensionConfig());
        const accountKey = message.accountKey || existingConfig?.chatgptProject?.accountKey || "default";
        const clearedProject = {
          accountKey,
          projectId: null,
          projectUrl: null,
          projectName: existingConfig?.chatgptProject?.projectName || null,
        };
        const updatedProjectsMap = { ...(existingConfig?.chatgptProjects || {}) };
        delete updatedProjectsMap[accountKey];
        await chrome.storage.local.set({
          uddoktabd_extension_config: {
            ...existingConfig,
            chatgptProject: clearedProject,
            chatgptProjects: updatedProjectsMap,
          },
        });
        if (currentUserId) {
          await fetch(`${BACKEND_URL}/api/extension/chatgpt-project`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uid: currentUserId,
              deviceId: currentDeviceId,
              version: chrome.runtime.getManifest().version,
              accountKey,
              clear: true,
            }),
          });
        }
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || "Failed to clear ChatGPT project" });
      }
    })();
    return true;
  } else if (message.type === "REGISTER_USER_ID") {
    chrome.storage.local.set({ uddoktabd_user_id: message.userId });
    if (currentDeviceId) {
      chrome.runtime.setUninstallURL(`${BACKEND_URL}/api/extension/uninstalled?did=${currentDeviceId}&uid=${message.userId}`);
    }
    performSync(); // immediate sync
    sendResponse({ ok: true });
  } else if (message.type === "LOGOUT") {
    console.log("[UddoktaBD Security] LOGOUT message received from website bridge");
    chrome.storage.local.remove(["uddoktabd_user_id", "uddoktabd_extension_config"]);
    purgeAllToolData().then(() => {
      sendResponse({ ok: true });
    });
    return true; // async response
  } else if (message.type === "SECURITY_LOG") {
    chrome.storage.local.get("uddoktabd_offline_logs").then(storage => {
      const logs = storage.uddoktabd_offline_logs || [];
      logs.push(message.log);
      chrome.storage.local.set({ uddoktabd_offline_logs: logs });
    });
  }
});

// Clear all tool cookies on install, reload or update to ensure a clean, secure slate
chrome.runtime.onInstalled.addListener(async (details) => {
  console.log(`[UddoktaBD Security] Extension lifecycle event: ${details.reason}. Purging tool cookies.`);
  await purgeAllToolData();
});

// Clear tool cookies on browser restart if user is not authenticated
chrome.runtime.onStartup.addListener(async () => {
  console.log("[UddoktaBD Security] Browser started. Purging tool cookies for safety.");
  await purgeAllToolData();
});

setupSecurity();

// Direct external bridge from authorized dashboard origins (used to enforce official extension ID)
if (chrome.runtime.onMessageExternal) {
  chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    const senderUrl = sender?.url || "";
    const isAuthorizedSender =
      senderUrl.startsWith("https://tools.uddoktabd.com/") ||
      /^http:\/\/localhost(:\d+)?\//.test(senderUrl);
    if (!isAuthorizedSender || !message) {
      sendResponse({ ok: false, error: "Unauthorized sender" });
      return false;
    }

    if (message.origin && (message.origin.includes("localhost") || message.origin.includes("uddoktabd.com"))) {
      BACKEND_URL = message.origin;
      chrome.storage.local.set({ uddoktabd_backend_url: message.origin });
    }

    if (message.type === "PING") {
      (async () => {
        const [selfInfo, vpnWarnings] = await Promise.all([
          getSelfExtensionSecurityInfo(),
          scanForVpnExtensions(),
        ]);
        sendResponse({
          type: "PONG",
          version: chrome.runtime.getManifest()?.version || "2.1.7",
          id: selfInfo.extId,
          installType: selfInfo.installType,
          isOfficial: selfInfo.isOfficial,
          vpnWarnings,
        });
      })();
      return true;
    }

    if (message.type === "REGISTER_USER_ID") {
      chrome.storage.local.set({ uddoktabd_user_id: message.userId });
      if (currentDeviceId) {
        chrome.runtime.setUninstallURL(`${BACKEND_URL}/api/extension/uninstalled?did=${currentDeviceId}&uid=${message.userId}`);
      }
      performSync();
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === "LOGOUT") {
      chrome.storage.local.remove(["uddoktabd_user_id", "uddoktabd_extension_config"]);
      purgeAllToolData().then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === "APPLY_TOOL_ACCESS") {
      (async () => {
        try {
          const result = await handleApplyToolAccess(message.payload);
          sendResponse(result);
        } catch (error) {
          sendResponse({ ok: false, error: error?.message || "Failed to apply tool access data" });
        }
      })();
      return true;
    }

    return false;
  });
}


