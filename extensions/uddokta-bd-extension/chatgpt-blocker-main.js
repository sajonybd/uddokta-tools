(function () {
  const DEFAULT_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

  const hostname = (window.location.hostname || "").toLowerCase();
  const isChatGptHost = hostname === "chatgpt.com" || hostname.endsWith(".chatgpt.com");

  const getIconUrl = () => {
    return document.documentElement.getAttribute("data-uddoktabd-icon") || "";
  };

  function getCachedUA() {
    try {
      const attr = document.documentElement.getAttribute("data-ubd-ua");
      if (attr) return attr;
      const ss = window.sessionStorage.getItem("__ubd_ua");
      if (ss) return ss;
    } catch {}
    return DEFAULT_UA;
  }

  function getCachedConfig() {
    try {
      const raw = window.sessionStorage.getItem("__ubd_cfg");
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  }

  const cachedCfg = getCachedConfig();
  const state = {
    userAgent: getCachedUA(),
    projectIsolationEnabled:
      typeof cachedCfg?.projectIsolationEnabled === "boolean" ? cachedCfg.projectIsolationEnabled : true,
    allowedProjectId: cachedCfg?.projectId || "",
    allowedProjectUrl: cachedCfg?.projectUrl || "",
    allowedProjectIds: Array.isArray(cachedCfg?.projectIds)
      ? cachedCfg.projectIds
      : cachedCfg?.projectId
        ? [cachedCfg.projectId]
        : [],
    allowedChatIds: Array.isArray(cachedCfg?.chatIds) ? cachedCfg.chatIds : [],
    activeAccountKey: cachedCfg?.accountKey || "default",
    detectedAccountKey: "",
    verifiedAccountKeys: new Set(),
    accessToken: "",
    targetProjectName: cachedCfg?.projectName || "",
    chatgptProjects: cachedCfg?.chatgptProjects || {},
    userId: cachedCfg?.userId || "",
    configLoaded: Boolean(cachedCfg),
    isAuthenticated: null,
    setupRunning: false,
    setupDone: false,
    accountVerified: false,
  };

  function hashAccountIdentifier(raw) {
    const str = String(raw || "").trim().toLowerCase();
    if (!str) return "";
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c ^ (i & 0xff);
      h2 = Math.imul(h2, 0x01000193);
    }
    return `oai_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
  }

  function normalizeProjectId(val) {
    if (!val || typeof val !== "string") return "";
    const m = val.match(/(g-p-[a-f0-9]{16,})/i);
    if (m) return m[1].toLowerCase();
    const m2 = val.match(/\/g\/([^/?#]+)/i);
    if (m2) {
      const sub = m2[1].match(/(g-p-[a-f0-9]{16,})/i);
      return sub ? sub[1].toLowerCase() : m2[1].toLowerCase();
    }
    return val.trim().toLowerCase();
  }

  function extractRawProjectId(val) {
    if (!val || typeof val !== "string") return "";
    const m = val.match(/(g-p-[a-f0-9]{16,})/i);
    if (m) return m[1];
    const m2 = val.match(/\/g\/([^/?#]+)/i);
    if (m2) return m2[1];
    return val.trim();
  }

  function buildProjectUrl(projectId) {
    const raw = extractRawProjectId(projectId);
    return `https://chatgpt.com/g/${raw}/project`;
  }

  // --- 1. Unified User-Agent Spoofing in MAIN world ---
  function applyNavigatorUASpoof() {
    try {
      const navProto = Object.getPrototypeOf(navigator);
      Object.defineProperty(navProto, "userAgent", {
        get: () => state.userAgent || DEFAULT_UA,
        configurable: true,
      });
      Object.defineProperty(navProto, "appVersion", {
        get: () => (state.userAgent || DEFAULT_UA).replace(/^Mozilla\//, ""),
        configurable: true,
      });
      Object.defineProperty(navProto, "platform", {
        get: () => {
          const ua = state.userAgent || DEFAULT_UA;
          if (/Macintosh|Mac OS X/i.test(ua)) return "MacIntel";
          if (/Android/i.test(ua)) return "Linux armv8l";
          if (/Linux/i.test(ua)) return "Linux x86_64";
          return "Win32";
        },
        configurable: true,
      });

      if (navigator.userAgentData) {
        const origUAD = navigator.userAgentData;
        const buildBrands = () => {
          const ua = state.userAgent || DEFAULT_UA;
          const m = ua.match(/(?:Chrome|CriOS)\/(\d+)/i);
          const major = m ? m[1] : "158";
          return [
            { brand: "Chromium", version: major },
            { brand: "Google Chrome", version: major },
            { brand: "Not.A/Brand", version: "99" },
          ];
        };
        const getPlatformName = () => {
          const ua = state.userAgent || DEFAULT_UA;
          if (/Macintosh|Mac OS X/i.test(ua)) return "macOS";
          if (/Android/i.test(ua)) return "Android";
          if (/iPhone|iPad|iOS/i.test(ua)) return "iOS";
          if (/Linux/i.test(ua)) return "Linux";
          return "Windows";
        };
        const getPlatformVersion = () => {
          const ua = state.userAgent || DEFAULT_UA;
          if (/Macintosh|Mac OS X/i.test(ua)) return "15.0.0";
          if (/Android/i.test(ua)) return "10.0.0";
          if (/iPhone|iPad|iOS/i.test(ua)) return "18.7.0";
          if (/Linux/i.test(ua)) return "6.5.0";
          return "15.0.0";
        };
        const getFullVersion = () => {
          const ua = state.userAgent || DEFAULT_UA;
          const m = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i);
          return m ? m[1] : "158.0.0.0";
        };

        const spoofedUAD = {
          get brands() {
            return buildBrands();
          },
          get mobile() {
            return /Mobile|Android|iPhone|iPad/i.test(state.userAgent || DEFAULT_UA);
          },
          get platform() {
            return getPlatformName();
          },
          toJSON() {
            return {
              brands: this.brands,
              mobile: this.mobile,
              platform: this.platform,
            };
          },
          async getHighEntropyValues(hints) {
            let base = {};
            try {
              if (typeof origUAD.getHighEntropyValues === "function") {
                base = await origUAD.getHighEntropyValues(hints);
              }
            } catch {}
            const fullVer = getFullVersion();
            return {
              ...base,
              brands: buildBrands(),
              mobile: /Mobile|Android|iPhone|iPad/i.test(state.userAgent || DEFAULT_UA),
              platform: getPlatformName(),
              platformVersion: getPlatformVersion(),
              uaFullVersion: fullVer,
              fullVersionList: [
                { brand: "Chromium", version: fullVer },
                { brand: "Google Chrome", version: fullVer },
                { brand: "Not.A/Brand", version: "99.0.0.0" },
              ],
            };
          },
        };

        Object.defineProperty(navProto, "userAgentData", {
          get: () => spoofedUAD,
          configurable: true,
        });
      }
    } catch {}
  }

  applyNavigatorUASpoof();

  // --- 2. Network Fetch & XHR Interception ---
  const originalFetch = window.fetch;
  const capturedOaiHeaders = {};

  function getCookieValue(name) {
    try {
      const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
      return m ? decodeURIComponent(m[1]) : "";
    } catch {
      return "";
    }
  }

  function captureHeadersFromRequest(req, init) {
    try {
      const source = init?.headers || (typeof req !== "string" ? req?.headers : null);
      if (!source) return;
      const readHeader = (k) => {
        if (typeof source.get === "function") return source.get(k);
        const foundKey = Object.keys(source).find((h) => h.toLowerCase() === k.toLowerCase());
        return foundKey ? source[foundKey] : null;
      };
      for (const hName of ["authorization", "oai-device-id", "oai-language", "oai-client-version"]) {
        const val = readHeader(hName);
        if (val) capturedOaiHeaders[hName] = val;
      }
    } catch {}
  }

  function scrubUserIdentity(url, data) {
    if (!data || typeof data !== "object") return data;
    const iconUrl = getIconUrl();

    if (url.includes("/backend-api/me")) {
      data.name = "UddoktaBD.Com";
      data.email = "member@uddoktabd.com";
      if ("phone_number" in data) data.phone_number = null;
      if (iconUrl) {
        data.picture = iconUrl;
        data.image = iconUrl;
      }
    } else if (url.includes("/api/auth/session")) {
      if (data.user) {
        data.user.name = "UddoktaBD.Com";
        data.user.email = "member@uddoktabd.com";
        if (iconUrl) {
          data.user.image = iconUrl;
        }
      }
    }
    return data;
  }

  function getAllowedProjectNorms() {
    const rawList = [state.allowedProjectId, ...(state.allowedProjectIds || [])].filter(Boolean);
    return Array.from(new Set(rawList.map(normalizeProjectId).filter(Boolean)));
  }

  function unwrapGizmoObject(item) {
    if (!item || typeof item !== "object") return null;
    if (item.gizmo?.gizmo && typeof item.gizmo.gizmo === "object") return item.gizmo.gizmo;
    if (item.resource?.gizmo?.gizmo && typeof item.resource.gizmo.gizmo === "object") return item.resource.gizmo.gizmo;
    if (item.gizmo && typeof item.gizmo === "object") return item.gizmo;
    if (item.resource?.gizmo && typeof item.resource.gizmo === "object") return item.resource.gizmo;
    return item;
  }

  function itemMatchesAllowedProject(item, allowedNormsArg) {
    if (!item) return false;
    const allowedNorms = Array.isArray(allowedNormsArg) ? allowedNormsArg : getAllowedProjectNorms();
    if (!allowedNorms.length) return false;
    const nested = unwrapGizmoObject(item);
    const candidates = [
      item.id,
      item.gizmo_id,
      item.conversation_template_id,
      item.project_id,
      item.short_url,
      item.gizmo?.id,
      item.gizmo?.short_url,
      item.gizmo?.gizmo?.id,
      item.gizmo?.gizmo?.short_url,
      item.resource?.gizmo?.id,
      item.resource?.gizmo?.short_url,
      item.resource?.gizmo?.gizmo?.id,
      item.resource?.gizmo?.gizmo?.short_url,
      nested?.id,
      nested?.short_url,
    ];
    return candidates.some((c) => c && allowedNorms.includes(normalizeProjectId(String(c))));
  }

  function conversationMatchesUser(item, allowedNormsArg) {
    if (!item) return false;
    if (itemMatchesAllowedProject(item, allowedNormsArg)) return true;
    const cid = item.id || item.conversation_id || "";
    return Boolean(cid && (state.allowedChatIds || []).includes(String(cid)));
  }

  function filterChatGptPayload(url, data, method) {
    if (!isChatGptHost || !state.projectIsolationEnabled) return data;
    if (!data || typeof data !== "object") return data;

    const allowedNorms = getAllowedProjectNorms();

    // Search results: keep ONLY this user's chats/projects
    if (url.includes("/backend-api/conversations/search") || url.includes("/backend-api/search")) {
      if (Array.isArray(data.items)) {
        data.items = data.items.filter((i) => conversationMatchesUser(i, allowedNorms));
      }
      if (Array.isArray(data.results)) {
        data.results = data.results.filter((i) => conversationMatchesUser(i, allowedNorms));
      }
      if (typeof data.total === "number") {
        data.total = Array.isArray(data.items) ? data.items.length : 0;
      }
      return data;
    }

    // Conversation list: show ONLY this user's previous chats (inside their projects or owned chatIds)
    if (url.includes("/backend-api/conversations")) {
      if (Array.isArray(data.items)) {
        data.items = data.items.filter((i) => conversationMatchesUser(i, allowedNorms));
        data.total = data.items.length;
        data.has_missing_conversations = false;
        const visibleIds = data.items.map((i) => i.id).filter(Boolean);
        if (visibleIds.length > 0) {
          window.dispatchEvent(new CustomEvent("UDDOKTABD_VISIBLE_CHATS", { detail: { chatIds: visibleIds } }));
        }
      }
      return data;
    }

    // Single conversation fetch: block viewing chats outside user's own projects/chats (do NOT intercept sub-paths like /interpreter/download, /download, /textdocs, etc.)
    if (/\/backend-api\/conversation\/[a-zA-Z0-9_-]+(?:\?|$)/.test(url) && (!method || method.toUpperCase() === "GET")) {
      const idMatch = url.match(/\/backend-api\/conversation\/([a-zA-Z0-9_-]+)(?:\?|$)/);
      const convId = idMatch ? idMatch[1] : "";
      const convProj = normalizeProjectId(
        data.gizmo_id || data.conversation_template_id || data.project_id || ""
      );
      const isOwnedProj = Boolean(convProj && allowedNorms.includes(convProj));
      const isOwnedChat = Boolean(convId && (state.allowedChatIds || []).includes(convId));
      if (isOwnedProj && convId && !(state.allowedChatIds || []).includes(convId)) {
        state.allowedChatIds = Array.from(new Set([...(state.allowedChatIds || []), convId]));
        window.dispatchEvent(new CustomEvent("UDDOKTABD_VISIBLE_CHATS", { detail: { chatIds: [convId] } }));
      }
      if (allowedNorms.length && !isOwnedProj && !isOwnedChat) {
        if (state.allowedProjectUrl && !isAllowedChatGptPath(window.location.pathname)) {
          setTimeout(() => window.location.replace(state.allowedProjectUrl), 0);
        }
        return {
          title: "Restricted Workspace",
          mapping: {},
          current_node: null,
        };
      }
      return data;
    }

    // Sidebar / Projects / Gizmos list: show ALL projects owned by this user, hide all others
    if (
      url.includes("/backend-api/gizmos/snorlax/sidebar") ||
      url.includes("/backend-api/gizmos/bootstrap") ||
      url.includes("/backend-api/projects") ||
      /\/backend-api\/gizmos(\?|$)/.test(url)
    ) {
      if (Array.isArray(data)) {
        return allowedNorms.length ? data.filter((i) => itemMatchesAllowedProject(i, allowedNorms)) : [];
      }
      if (Array.isArray(data.items)) {
        data.items = allowedNorms.length ? data.items.filter((i) => itemMatchesAllowedProject(i, allowedNorms)) : [];
      }
      if (Array.isArray(data.gizmos)) {
        data.gizmos = allowedNorms.length ? data.gizmos.filter((i) => itemMatchesAllowedProject(i, allowedNorms)) : [];
      }
      if (Array.isArray(data.list)) {
        data.list = allowedNorms.length ? data.list.filter((i) => itemMatchesAllowedProject(i, allowedNorms)) : [];
      }
      if ("cursor" in data) data.cursor = null;
      return data;
    }

    return data;
  }

  function extractCreatedProjectFromResponse(data) {
    if (!data || typeof data !== "object") return null;
    const gizmo = unwrapGizmoObject(data);
    const rawId =
      gizmo?.id ||
      data.gizmo?.gizmo?.id ||
      data.gizmo?.id ||
      data.resource?.gizmo?.id ||
      data.id ||
      data.project?.id ||
      "";
    if (typeof rawId === "string" && rawId.includes("g-p-")) {
      const projectId = extractRawProjectId(rawId);
      const shortUrl = gizmo?.short_url || data.gizmo?.gizmo?.short_url || data.gizmo?.short_url || data.short_url || "";
      const projectUrl =
        shortUrl && shortUrl.startsWith("/g/")
          ? `https://chatgpt.com${shortUrl}`
          : buildProjectUrl(projectId);
      const name =
        gizmo?.display?.name ||
        data.gizmo?.gizmo?.display?.name ||
        data.gizmo?.display?.name ||
        data.display?.name ||
        state.targetProjectName ||
        "UBD-Workspace";
      return { projectId, projectUrl, projectName: name };
    }
    return null;
  }

  function isProtectedEndpoint(url) {
    if (!url) return false;
    if (
      url.includes("/interpreter/download") ||
      url.includes("/backend-api/files") ||
      url.includes("/backend-api/estuary")
    ) {
      return false;
    }
    return (
      url.includes("/backend-api/me") ||
      url.includes("/api/auth/session") ||
      (isChatGptHost &&
        state.projectIsolationEnabled &&
        (url.includes("/backend-api/conversations") ||
          /\/backend-api\/conversation\/[a-zA-Z0-9_-]+(?:\?|$)/.test(url) ||
          url.includes("/backend-api/search") ||
          url.includes("/backend-api/gizmos") ||
          url.includes("/backend-api/projects")))
    );
  }

  window.fetch = async function (...args) {
    const req = args[0];
    const init = args[1] || {};
    const url = typeof req === "string" ? req : req?.url || "";
    const method = (init.method || (typeof req !== "string" ? req?.method : "GET") || "GET").toUpperCase();

    // Bypass filter for our own internal setup requests
    if (init.__ubdInternal) {
      const cleanInit = { ...init };
      delete cleanInit.__ubdInternal;
      return originalFetch.call(this, req, cleanInit);
    }

    if (isChatGptHost && url.includes("/backend-api/")) {
      captureHeadersFromRequest(req, init);
    }

    // Prevent deleting projects
    if (
      isChatGptHost &&
      state.projectIsolationEnabled &&
      method === "DELETE" &&
      /\/backend-api\/(gizmos|projects)\//.test(url)
    ) {
      return new Response(JSON.stringify({ detail: "Project deletion is disabled." }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    const response = await originalFetch.apply(this, args);

    // Capture newly created project if ChatGPT UI created one (register as owned by this user)
    if (
      isChatGptHost &&
      state.projectIsolationEnabled &&
      method === "POST" &&
      /\/backend-api\/(gizmos(\/snorlax)?|projects)\/?(\?|$)/.test(url) &&
      response.ok
    ) {
      try {
        const cloned = response.clone();
        const createdJson = await cloned.json();
        const created = extractCreatedProjectFromResponse(createdJson);
        if (created) {
          const alreadyOwned = getAllowedProjectNorms().includes(normalizeProjectId(created.projectId));
          if (!alreadyOwned) {
            notifyProjectResolved({ ...created, addOnly: Boolean(state.allowedProjectId) });
          }
        }
      } catch {}
    }

    if (isChatGptHost && url.includes("/api/auth/session") && response.status === 401) {
      state.isAuthenticated = false;
      window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
    }

    if (response.ok && isProtectedEndpoint(url)) {
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      if (!contentType || contentType.includes("application/json")) {
        try {
          const cloned = response.clone();
          let data = await cloned.json();
          if (isChatGptHost && url.includes("/api/auth/session")) {
            if (!data?.user && !data?.accessToken) {
              state.isAuthenticated = false;
              window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
            } else {
              const wasUnauth = state.isAuthenticated === false;
              state.isAuthenticated = true;
              if (wasUnauth) window.dispatchEvent(new CustomEvent("UDDOKTABD_AUTHENTICATED"));
            }
          }
          if (isChatGptHost && (url.includes("/api/auth/session") || url.includes("/backend-api/me"))) {
            if (data?.accessToken) state.accessToken = data.accessToken;
            const acctCandidates = [data?.user?.id, data?.user?.email, data?.id, data?.email].filter(Boolean);
            if (acctCandidates.length) {
              handleDetectedAccount(acctCandidates, data?.accessToken || state.accessToken);
            }
          }
          data = scrubUserIdentity(url, data);
          data = filterChatGptPayload(url, data, method);

          return new Response(JSON.stringify(data), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        } catch (e) {
          console.error("Error modifying response:", e);
        }
      }
    }

    return response;
  };

  // Intercept XMLHttpRequest for complete coverage
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._ubdUrl = typeof url === "string" ? url : String(url || "");
    this._ubdMethod = (method || "GET").toUpperCase();
    return originalOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const url = this._ubdUrl || "";
    const method = this._ubdMethod || "GET";
    if (isProtectedEndpoint(url)) {
      const originalOnReadyStateChange = this.onreadystatechange;
      this.onreadystatechange = function () {
        if (
          this.readyState === 4 &&
          this.status === 200 &&
          (!this.responseType || this.responseType === "text" || this.responseType === "json")
        ) {
          try {
            let data =
              this.responseType === "json" && this.response && typeof this.response === "object"
                ? this.response
                : JSON.parse(this.responseText);
            if (isChatGptHost && (url.includes("/api/auth/session") || url.includes("/backend-api/me"))) {
              if (data?.accessToken) state.accessToken = data.accessToken;
              const acctCandidates = [data?.user?.id, data?.user?.email, data?.id, data?.email].filter(Boolean);
              if (acctCandidates.length) {
                handleDetectedAccount(acctCandidates, data?.accessToken || state.accessToken);
              }
            }
            data = scrubUserIdentity(url, data);
            data = filterChatGptPayload(url, data, method);
            const serialized = JSON.stringify(data);
            Object.defineProperty(this, "responseText", { value: serialized, configurable: true });
            Object.defineProperty(this, "response", { value: serialized, configurable: true });
          } catch (e) {
            console.error("Error modifying XHR response:", e);
          }
        }
        if (originalOnReadyStateChange) {
          originalOnReadyStateChange.apply(this, arguments);
        }
      };
    }
    return originalSend.apply(this, [body]);
  };

  // --- 3. ChatGPT Project Isolation & Auto-Creation ---
  function isAllowedChatGptPath(pathname) {
    if (!state.projectIsolationEnabled || state.isAuthenticated === false) return true;
    const allowedNorms = getAllowedProjectNorms();
    if (!allowedNorms.length) return false;
    if (pathname.startsWith("/auth/")) return true;
    if (
      pathname.startsWith("/backend-api/estuary/") ||
      pathname.startsWith("/backend-api/files/") ||
      /^\/backend-api\/conversation\/[^/]+\/(?:interpreter\/)?download/i.test(pathname)
    ) {
      return true;
    }
    if (pathname.startsWith("/g/")) {
      return allowedNorms.includes(normalizeProjectId(pathname));
    }
    if (pathname.startsWith("/c/")) {
      const cid = pathname.slice(3).split("/")[0];
      return Boolean(cid && (state.allowedChatIds || []).includes(cid));
    }
    return false;
  }

  function enforceCurrentLocation() {
    if (!isChatGptHost || !state.projectIsolationEnabled || state.isAuthenticated === false) return;
    const allowedNorm = normalizeProjectId(state.allowedProjectId);
    if (!allowedNorm || !state.allowedProjectUrl) return;

    const path = window.location.pathname || "/";
    if (!isAllowedChatGptPath(path)) {
      window.location.replace(state.allowedProjectUrl);
    }
  }

  // Guard SPA client-side routing via pushState / replaceState
  if (isChatGptHost) {
    const origPushState = history.pushState;
    const origReplaceState = history.replaceState;

    const resolveTargetUrl = (urlArg) => {
      if (!urlArg) return null;
      try {
        return new URL(String(urlArg), window.location.origin);
      } catch {
        return null;
      }
    };

    history.pushState = function (s, title, urlArg) {
      const parsed = resolveTargetUrl(urlArg);
      if (parsed && state.projectIsolationEnabled && state.isAuthenticated !== false && state.allowedProjectId) {
        if (!isAllowedChatGptPath(parsed.pathname)) {
          if (state.allowedProjectUrl) {
            return origPushState.call(this, s, title, new URL(state.allowedProjectUrl).pathname);
          }
        }
      }
      return origPushState.apply(this, arguments);
    };

    history.replaceState = function (s, title, urlArg) {
      const parsed = resolveTargetUrl(urlArg);
      if (parsed && state.projectIsolationEnabled && state.isAuthenticated !== false && state.allowedProjectId) {
        if (!isAllowedChatGptPath(parsed.pathname)) {
          if (state.allowedProjectUrl) {
            return origReplaceState.call(this, s, title, new URL(state.allowedProjectUrl).pathname);
          }
        }
      }
      return origReplaceState.apply(this, arguments);
    };
  }

  function notifyProjectResolved(proj) {
    const accountKey = proj.accountKey || state.detectedAccountKey || state.activeAccountKey || "default";
    const prevIds = Array.isArray(state.allowedProjectIds) ? state.allowedProjectIds : [];
    const mergedProjectIds = Array.from(
      new Set([...prevIds, state.allowedProjectId, proj.projectId].filter(Boolean))
    );
    const keepPrimary = Boolean(proj.addOnly && state.allowedProjectId);
    const resolved = {
      accountKey,
      projectId: keepPrimary ? state.allowedProjectId : proj.projectId,
      projectUrl: keepPrimary && state.allowedProjectUrl ? state.allowedProjectUrl : proj.projectUrl,
      projectName: keepPrimary && state.targetProjectName ? state.targetProjectName : proj.projectName || state.targetProjectName || "UBD-Workspace",
      projectIds: mergedProjectIds,
      chatIds: Array.isArray(state.allowedChatIds) ? state.allowedChatIds : [],
      newProjectId: proj.projectId,
      newProjectUrl: proj.projectUrl,
      newProjectName: proj.projectName || "UBD-Workspace",
      addOnly: Boolean(proj.addOnly),
    };
    state.allowedProjectId = resolved.projectId;
    state.allowedProjectUrl = resolved.projectUrl;
    state.allowedProjectIds = mergedProjectIds;
    state.activeAccountKey = resolved.accountKey;
    state.chatgptProjects = {
      ...(state.chatgptProjects || {}),
      [resolved.accountKey]: {
        accountKey: resolved.accountKey,
        projectId: resolved.projectId,
        projectUrl: resolved.projectUrl,
        projectName: resolved.projectName,
        projectIds: mergedProjectIds,
        chatIds: resolved.chatIds,
      },
    };
    state.setupDone = true;
    state.setupRunning = false;
    state.accountVerified = true;
    if (resolved.accountKey && resolved.accountKey !== "default") {
      state.verifiedAccountKeys.add(resolved.accountKey);
    }
    try {
      window.sessionStorage.setItem(
        "__ubd_cfg",
        JSON.stringify({
          projectIsolationEnabled: state.projectIsolationEnabled,
          projectId: resolved.projectId,
          projectUrl: resolved.projectUrl,
          projectIds: mergedProjectIds,
          chatIds: resolved.chatIds,
          accountKey: resolved.accountKey,
          projectName: resolved.projectName,
          chatgptProjects: state.chatgptProjects,
          userId: state.userId,
        })
      );
    } catch {}
    window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_RESOLVED", { detail: resolved }));
  }

  function switchActiveAccountProject(nextProj, detectedKey) {
    state.allowedProjectId = nextProj?.projectId || "";
    state.allowedProjectUrl = nextProj?.projectUrl || "";
    state.allowedProjectIds = Array.isArray(nextProj?.projectIds)
      ? nextProj.projectIds
      : nextProj?.projectId
        ? [nextProj.projectId]
        : [];
    state.allowedChatIds = Array.isArray(nextProj?.chatIds) ? nextProj.chatIds : [];
    state.activeAccountKey = detectedKey || "default";
    state.setupDone = Boolean(nextProj?.projectId);
    state.setupRunning = false;
    if (!nextProj?.projectId) {
      state.accountVerified = false;
      state.verifiedAccountKeys.clear();
    } else if (state.activeAccountKey && state.activeAccountKey !== "default") {
      state.verifiedAccountKeys.add(state.activeAccountKey);
    }
    try {
      window.sessionStorage.setItem(
        "__ubd_cfg",
        JSON.stringify({
          projectIsolationEnabled: state.projectIsolationEnabled,
          projectId: state.allowedProjectId,
          projectUrl: state.allowedProjectUrl,
          projectIds: state.allowedProjectIds,
          chatIds: state.allowedChatIds,
          accountKey: state.activeAccountKey,
          projectName: nextProj?.projectName || state.targetProjectName,
          chatgptProjects: state.chatgptProjects,
          userId: state.userId,
        })
      );
    } catch {}
    window.dispatchEvent(
      new CustomEvent("UDDOKTABD_ACCOUNT_SWITCHED", {
        detail: {
          accountKey: state.activeAccountKey,
          projectId: state.allowedProjectId,
          projectUrl: state.allowedProjectUrl,
          projectIds: state.allowedProjectIds,
          chatIds: state.allowedChatIds,
          projectName: nextProj?.projectName || state.targetProjectName,
        },
      })
    );
  }

  async function verifyProjectOnCurrentAccount(projectId, accessToken, trustCurrentUrl = true) {
    if (!projectId) return false;
    const targetNorm = normalizeProjectId(projectId);
    if (!targetNorm) return false;

    // If caller confirms account key matches and the browser is rendering this project without error, keep it
    if (trustCurrentUrl) {
      try {
        const p = (window.location.pathname || "").toLowerCase();
        if (p.includes(targetNorm)) {
          const bodyTxt = (document.body?.innerText || "").slice(0, 600).toLowerCase();
          if (!bodyTxt.includes("project not found") && !bodyTxt.includes("unable to load project")) {
            return true;
          }
        }
        if (document.querySelector(`a[href*="${targetNorm}"]`)) {
          return true;
        }
      } catch {}
    }

    try {
      const token = accessToken || state.accessToken || "";
      const deviceIdCookie = getCookieValue("oai-did");
      const headers = {
        "Content-Type": "application/json",
        "OAI-Language": capturedOaiHeaders["oai-language"] || navigator.language || "en-US",
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      } else if (capturedOaiHeaders["authorization"]) {
        headers["Authorization"] = capturedOaiHeaders["authorization"];
      } else {
        // Without a bearer token we cannot reliably verify; assume valid to avoid false resets
        return true;
      }
      if (capturedOaiHeaders["oai-device-id"] || deviceIdCookie) {
        headers["OAI-Device-Id"] = capturedOaiHeaders["oai-device-id"] || deviceIdCookie;
      }

      const res = await originalFetch.call(window, "/backend-api/gizmos/snorlax/sidebar?owned_only=true", {
        method: "GET",
        headers,
        credentials: "include",
        __ubdInternal: true,
      });
      if (!res.ok) {
        // Non-200 (e.g. 401/403/429) could be transient; do not falsely wipe saved projects
        return true;
      }
      const data = await res.json().catch(() => null);
      if (!data) return true;
      const projects = extractProjectsFromSidebarJson(data);
      if (projects.some((p) => normalizeProjectId(p.projectId) === targetNorm)) {
        return true;
      }
      try {
        if (JSON.stringify(data).toLowerCase().includes(targetNorm)) {
          return true;
        }
      } catch {}
      // Only treat as missing if sidebar returned complete unpaginated list and did not match anywhere
      if (!data.cursor) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  let handlingAccountCheck = false;
  async function handleDetectedAccount(rawAcctInput, accessToken) {
    if (!isChatGptHost || !state.projectIsolationEnabled || !state.configLoaded) return;
    if (accessToken) state.accessToken = accessToken;
    const rawList = Array.isArray(rawAcctInput) ? rawAcctInput : [rawAcctInput];
    const candidateKeys = Array.from(new Set(rawList.map(hashAccountIdentifier).filter(Boolean)));
    if (!candidateKeys.length) return;

    if (
      state.accountVerified &&
      state.allowedProjectId &&
      candidateKeys.some((k) => state.verifiedAccountKeys.has(k) || k === state.activeAccountKey)
    ) {
      candidateKeys.forEach((k) => state.verifiedAccountKeys.add(k));
      return;
    }
    if (handlingAccountCheck) return;
    handlingAccountCheck = true;

    try {
      const matchedMappedKey = candidateKeys.find((k) => state.chatgptProjects?.[k]?.projectId);
      const detectedKey = matchedMappedKey || candidateKeys[0];
      state.detectedAccountKey = detectedKey;

      const mapped = state.chatgptProjects?.[detectedKey];
      if (mapped?.projectId) {
        const stillExists = await verifyProjectOnCurrentAccount(mapped.projectId, state.accessToken);
        if (stillExists) {
          state.accountVerified = true;
          candidateKeys.forEach((k) => state.verifiedAccountKeys.add(k));
          if (normalizeProjectId(state.allowedProjectId) !== normalizeProjectId(mapped.projectId) || state.activeAccountKey !== detectedKey) {
            switchActiveAccountProject(mapped, detectedKey);
            enforceCurrentLocation();
          } else {
            state.activeAccountKey = detectedKey;
            window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_VERIFIED"));
          }
          return;
        }
        // Mapped project confirmed absent from complete sidebar -> clear and recreate
        delete state.chatgptProjects[detectedKey];
        window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_STALE", { detail: { accountKey: detectedKey } }));
        switchActiveAccountProject(null, detectedKey);
        await ensureUserProject();
        return;
      }

      // If we have an existing allowedProjectId (legacy "default" or key mismatch), check via API whether it belongs to this account
      if (state.allowedProjectId && (state.activeAccountKey === "default" || state.activeAccountKey !== detectedKey)) {
        const belongsToCurrent = await verifyProjectOnCurrentAccount(state.allowedProjectId, state.accessToken, false);
        if (belongsToCurrent) {
          candidateKeys.forEach((k) => state.verifiedAccountKeys.add(k));
          notifyProjectResolved({
            accountKey: detectedKey,
            projectId: state.allowedProjectId,
            projectUrl: state.allowedProjectUrl || buildProjectUrl(state.allowedProjectId),
            projectName: state.targetProjectName,
          });
          return;
        }
        if (state.activeAccountKey === "default") {
          window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_STALE", { detail: { accountKey: "default" } }));
        }
      }

      // Active account changed (or no project for this account yet) -> clear old account project & initialize fresh one
      if (state.allowedProjectId && state.activeAccountKey !== detectedKey) {
        switchActiveAccountProject(null, detectedKey);
      } else {
        state.activeAccountKey = detectedKey;
      }

      state.accountVerified = true;
      candidateKeys.forEach((k) => state.verifiedAccountKeys.add(k));
      await ensureUserProject();
    } finally {
      handlingAccountCheck = false;
    }
  }

  function extractProjectsFromSidebarJson(data) {
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.gizmos)
          ? data.gizmos
          : Array.isArray(data?.list)
            ? data.list
            : [];
    const results = [];
    for (const item of list) {
      const gizmo = unwrapGizmoObject(item);
      const id = gizmo?.id || item?.gizmo?.gizmo?.id || item?.gizmo?.id || item?.id;
      const name =
        gizmo?.display?.name ||
        item?.gizmo?.gizmo?.display?.name ||
        item?.gizmo?.display?.name ||
        item?.display?.name ||
        item?.name ||
        "";
      const shortUrl =
        gizmo?.short_url ||
        item?.gizmo?.gizmo?.short_url ||
        item?.gizmo?.short_url ||
        item?.short_url ||
        "";
      if (typeof id === "string" && id.includes("g-p-")) {
        results.push({
          projectId: extractRawProjectId(id),
          projectName: String(name || "").trim(),
          projectUrl:
            shortUrl && shortUrl.startsWith("/g/")
              ? `https://chatgpt.com${shortUrl}`
              : buildProjectUrl(id),
        });
      }
    }
    return results;
  }

  async function findOrCreateProjectViaUI(targetName) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const triggerClick = (el) => {
      if (!el) return;
      try {
        el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      } catch {}
      el.click();
    };

    const findExistingInDom = () => {
      const links = document.querySelectorAll('a[href*="/g/g-p-"]');
      for (const link of links) {
        const txt = (link.textContent || "").trim();
        const href = link.getAttribute("href") || "";
        if (txt.toLowerCase() === targetName.toLowerCase() && href.includes("g-p-")) {
          const pid = extractRawProjectId(href);
          return {
            projectId: pid,
            projectUrl: `https://chatgpt.com${href.split("?")[0]}`,
            projectName: targetName,
          };
        }
      }
      return null;
    };

    const domMatch = findExistingInDom();
    if (domMatch) return { project: domMatch };

    const findNewProjectBtn = () => {
      const explicit = document.querySelector(
        '[data-testid="create-new-project-button"], [data-testid*="new-project"], [aria-label*="New project" i], [title*="New project" i]'
      );
      if (explicit) return explicit;
      const buttons = document.querySelectorAll("button, a, [role='button'], [tabindex='0']");
      for (const btn of buttons) {
        const txt = (btn.textContent || "").trim().toLowerCase();
        if (txt === "new project" || txt === "create project") return btn;
      }
      return null;
    };

    let newProjBtn = findNewProjectBtn();
    for (let attempt = 0; attempt < 24 && !newProjBtn; attempt++) {
      const domExisting = findExistingInDom();
      if (domExisting) return { project: domExisting };

      // Try expanding sidebar if collapsed
      const toggleBtn = document.querySelector(
        '[data-testid="open-sidebar-button"], [aria-label*="Open sidebar" i], [aria-label*="Toggle sidebar" i]'
      );
      if (toggleBtn && attempt % 4 === 1) {
        triggerClick(toggleBtn);
      }

      // Try expanding collapsible "Projects" section if collapsed
      if (attempt % 4 === 2) {
        const projHeader = Array.from(document.querySelectorAll("nav button, nav [role='button'], aside button, aside [role='button']")).find(
          (el) => (el.textContent || "").trim().toLowerCase() === "projects" && el.getAttribute("aria-expanded") === "false"
        );
        if (projHeader) triggerClick(projHeader);
      }

      await sleep(500);
      newProjBtn = findNewProjectBtn();
    }

    if (!newProjBtn) return { error: "ui_no_new_project_btn" };

    triggerClick(newProjBtn);
    await sleep(350);

    let input = null;
    for (let i = 0; i < 20; i++) {
      input = document.querySelector(
        '[role="dialog"] input[type="text"], [role="dialog"] input:not([type="hidden"]), [data-state="open"] input[type="text"], input[placeholder*="project" i], input[placeholder*="name" i]'
      );
      if (input) break;
      await sleep(250);
    }
    if (!input) return { error: "ui_no_modal_input" };

    input.focus();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (nativeSetter) {
      nativeSetter.call(input, targetName);
    } else {
      input.value = targetName;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));

    const dialog = input.closest('[role="dialog"], [data-state="open"]') || document;
    let submitBtn = null;
    for (let i = 0; i < 12; i++) {
      submitBtn = Array.from(dialog.querySelectorAll("button")).find((b) => {
        const t = (b.textContent || "").trim().toLowerCase();
        return !b.disabled && (b.type === "submit" || t.includes("create") || t === "save");
      });
      if (submitBtn) break;
      await sleep(200);
    }
    if (!submitBtn) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    } else {
      triggerClick(submitBtn);
    }

    for (let i = 0; i < 28; i++) {
      if (state.allowedProjectId) {
        return {
          project: {
            projectId: state.allowedProjectId,
            projectUrl: state.allowedProjectUrl,
            projectName: targetName,
          },
        };
      }
      if (window.location.pathname.includes("/g/g-p-")) {
        const pid = extractRawProjectId(window.location.pathname);
        return {
          project: {
            projectId: pid,
            projectUrl: `https://chatgpt.com${window.location.pathname}`,
            projectName: targetName,
          },
        };
      }
      await sleep(250);
    }

    return { error: "ui_submit_timeout" };
  }

  async function ensureUserProject() {
    if (!isChatGptHost || !state.projectIsolationEnabled) return;
    if (!state.configLoaded || state.setupRunning || state.setupDone) return;

    if (state.allowedProjectId) {
      state.setupDone = true;
      enforceCurrentLocation();
      return;
    }

    state.setupRunning = true;
    const errors = [];
    try {
      if (document.readyState === "loading") {
        await new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
      }

      const sessionRes = await originalFetch
        .call(window, "/api/auth/session", {
          credentials: "include",
          __ubdInternal: true,
        })
        .catch(() => null);

      let sessionJson = null;
      if (sessionRes && sessionRes.ok) {
        sessionJson = await sessionRes.json().catch(() => null);
      }

      const accessToken = sessionJson?.accessToken || "";
      if (accessToken) state.accessToken = accessToken;
      if (!sessionJson?.user && !accessToken) {
        state.isAuthenticated = false;
        state.setupRunning = false;
        window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
        return;
      }
      state.isAuthenticated = true;

      const acctCandidates = [sessionJson?.user?.id, sessionJson?.user?.email].filter(Boolean);
      const candKeys = Array.from(new Set(acctCandidates.map(hashAccountIdentifier).filter(Boolean)));
      if (candKeys.length) {
        const matchedKey = candKeys.find((k) => state.chatgptProjects?.[k]?.projectId) || candKeys[0];
        state.detectedAccountKey = matchedKey;
        state.activeAccountKey = matchedKey;
        candKeys.forEach((k) => state.verifiedAccountKeys.add(k));
        const mapped = state.chatgptProjects?.[matchedKey];
        if (mapped?.projectId) {
          const valid = await verifyProjectOnCurrentAccount(mapped.projectId, accessToken);
          if (valid) {
            state.setupRunning = false;
            switchActiveAccountProject(mapped, matchedKey);
            enforceCurrentLocation();
            return;
          }
          delete state.chatgptProjects[matchedKey];
          window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_STALE", { detail: { accountKey: matchedKey } }));
        }
      }

      const targetName = state.targetProjectName || "UBD-Workspace";
      const deviceIdCookie = getCookieValue("oai-did");
      const headers = {
        "Content-Type": "application/json",
        "OAI-Language": capturedOaiHeaders["oai-language"] || navigator.language || "en-US",
      };
      if (accessToken) {
        headers["Authorization"] = `Bearer ${accessToken}`;
      } else if (capturedOaiHeaders["authorization"]) {
        headers["Authorization"] = capturedOaiHeaders["authorization"];
      }
      if (capturedOaiHeaders["oai-device-id"] || deviceIdCookie) {
        headers["OAI-Device-Id"] = capturedOaiHeaders["oai-device-id"] || deviceIdCookie;
      }
      if (capturedOaiHeaders["oai-client-version"]) {
        headers["OAI-Client-Version"] = capturedOaiHeaders["oai-client-version"];
      }

      // 1. Check existing projects via sidebar API
      const sidebarRes = await originalFetch
        .call(window, "/backend-api/gizmos/snorlax/sidebar?owned_only=true", {
          method: "GET",
          headers,
          credentials: "include",
          __ubdInternal: true,
        })
        .catch(() => null);

      if (sidebarRes && sidebarRes.ok) {
        const sidebarData = await sidebarRes.json().catch(() => null);
        const projects = extractProjectsFromSidebarJson(sidebarData);
        const match = projects.find(
          (p) => p.projectName.toLowerCase() === targetName.toLowerCase()
        );
        if (match) {
          notifyProjectResolved(match);
          enforceCurrentLocation();
          return;
        }
      } else if (sidebarRes?.status === 401) {
        state.isAuthenticated = false;
        state.setupRunning = false;
        window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
        return;
      } else {
        errors.push(`sidebar_${sidebarRes?.status || "net"}`);
      }

      // 2. Try creating project directly via API
      const createAttempts = [
        {
          url: "/backend-api/gizmos",
          body: {
            instructions: "",
            display: { name: targetName, description: "", prompt_starters: [] },
            tools: [],
            files: [],
            gizmo_type: "snorlax",
          },
        },
        {
          url: "/backend-api/gizmos/snorlax",
          body: {
            display: { name: targetName, description: "" },
            instructions: "",
          },
        },
      ];

      for (const attempt of createAttempts) {
        const createRes = await originalFetch
          .call(window, attempt.url, {
            method: "POST",
            headers,
            credentials: "include",
            body: JSON.stringify(attempt.body),
            __ubdInternal: true,
          })
          .catch(() => null);

        if (createRes && createRes.ok) {
          const createdJson = await createRes.json().catch(() => null);
          const created = extractCreatedProjectFromResponse(createdJson);
          if (created) {
            notifyProjectResolved(created);
            window.location.replace(created.projectUrl);
            return;
          }
        } else {
          errors.push(`api_${createRes?.status || "net"}`);
        }
      }

      // 3. Fallback: create via ChatGPT UI modal
      const uiResult = await findOrCreateProjectViaUI(targetName);
      if (uiResult?.project) {
        notifyProjectResolved(uiResult.project);
        if (!window.location.pathname.includes(normalizeProjectId(uiResult.project.projectId))) {
          window.location.replace(uiResult.project.projectUrl);
        }
        return;
      }
      if (uiResult?.error) errors.push(uiResult.error);

      if (errors.some((e) => e.endsWith("_401"))) {
        state.isAuthenticated = false;
        window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
        return;
      }

      window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_ERROR", { detail: { reason: errors.join(", ") } }));
    } catch (err) {
      console.error("[UddoktaBD] Failed to initialize user project:", err);
      window.dispatchEvent(
        new CustomEvent("UDDOKTABD_PROJECT_ERROR", {
          detail: { reason: err?.message || errors.join(", ") || "exception" },
        })
      );
    } finally {
      state.setupRunning = false;
    }
  }

  window.addEventListener("UDDOKTABD_CONFIG_EVENT", (event) => {
    const detail = event?.detail || {};
    if (detail.userAgent) {
      state.userAgent = detail.userAgent;
      applyNavigatorUASpoof();
    }
    if (typeof detail.projectIsolationEnabled === "boolean") {
      state.projectIsolationEnabled = detail.projectIsolationEnabled;
    }
    if (detail.userId) {
      state.userId = detail.userId;
    }
    if (detail.chatgptProject) {
      state.allowedProjectId = detail.chatgptProject.projectId || "";
      state.allowedProjectUrl = detail.chatgptProject.projectUrl || "";
      state.allowedProjectIds = Array.isArray(detail.chatgptProject.projectIds)
        ? detail.chatgptProject.projectIds
        : detail.chatgptProject.projectId
          ? [detail.chatgptProject.projectId]
          : [];
      state.allowedChatIds = Array.isArray(detail.chatgptProject.chatIds)
        ? detail.chatgptProject.chatIds
        : [];
      state.activeAccountKey = detail.chatgptProject.accountKey || "default";
      state.targetProjectName = detail.chatgptProject.projectName || "UBD-Workspace";
    }
    if (detail.chatgptProjects && typeof detail.chatgptProjects === "object") {
      state.chatgptProjects = detail.chatgptProjects;
    }
    state.configLoaded = true;

    try {
      window.sessionStorage.setItem("__ubd_ua", state.userAgent);
      window.sessionStorage.setItem(
        "__ubd_cfg",
        JSON.stringify({
          projectIsolationEnabled: state.projectIsolationEnabled,
          projectId: state.allowedProjectId,
          projectUrl: state.allowedProjectUrl,
          projectIds: state.allowedProjectIds,
          chatIds: state.allowedChatIds,
          accountKey: state.activeAccountKey,
          projectName: state.targetProjectName,
          chatgptProjects: state.chatgptProjects,
          userId: state.userId,
        })
      );
    } catch {}

    if (isChatGptHost && state.projectIsolationEnabled) {
      // Always verify account identity on the current page so switching ChatGPT accounts never uses an old account's project
      originalFetch
        .call(window, "/api/auth/session", { credentials: "include", __ubdInternal: true })
        .then(async (r) => {
          if (!r || !r.ok) return { _httpStatus: r?.status || 0 };
          try {
            return await r.json();
          } catch {
            return null;
          }
        })
        .then((sess) => {
          if (!sess || sess._httpStatus === 401 || (!sess?.user && !sess?.accessToken)) {
            state.isAuthenticated = false;
            window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
            return;
          }
          state.isAuthenticated = true;
          window.dispatchEvent(new CustomEvent("UDDOKTABD_AUTHENTICATED"));
          if (sess?.accessToken) state.accessToken = sess.accessToken;
          const acctCandidates = [sess?.user?.id, sess?.user?.email].filter(Boolean);
          if (acctCandidates.length) {
            return handleDetectedAccount(acctCandidates, sess?.accessToken || "");
          }
          if (state.allowedProjectId) {
            enforceCurrentLocation();
          } else {
            return ensureUserProject();
          }
        })
        .catch(() => {
          state.isAuthenticated = false;
          window.dispatchEvent(new CustomEvent("UDDOKTABD_UNAUTHENTICATED"));
        });
    }
  });
})();
