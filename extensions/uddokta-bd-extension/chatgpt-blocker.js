(function () {
  const iconUrl = chrome.runtime.getURL("icons/32x32.png");
  document.documentElement.setAttribute("data-uddoktabd-icon", iconUrl);

  const hostname = (window.location.hostname || "").toLowerCase();
  const isChatGptHost = hostname === "chatgpt.com" || hostname.endsWith(".chatgpt.com");
  const isCanvaHost = hostname === "canva.com" || hostname.endsWith(".canva.com");

  let currentConfig = null;
  let allowedNorm = "";
  let allowedProjectUrl = "";
  let isolationEnabled = isChatGptHost;
  let shieldEl = null;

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

  // --- 1. Early CSS Isolation & Branding ---
  const style = document.createElement("style");
  if (isCanvaHost) {
    style.textContent = `
      a[href*="/logout"],
      a[href*="/auth/logout"],
      .uddoktabd-blocked-element {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
    `;
  } else {
    style.textContent = `
      /* Hide upgrade/plan/settings/logout buttons across ChatGPT & tools */
      a[href*="/auth/logout"],
      a[href*="/settings"],
      button[data-testid*="upgrade"],
      a[data-testid*="upgrade"],
      [data-testid*="my-plan-button"],
      [data-testid*="settings"],
      .bg-token-main-surface-primary a[href*="/auth/logout"],
      [role="menuitem"] a[href*="/auth/logout"],
      [role="menuitem"]:has(a[href*="/auth/logout"]),
      [role="menuitem"]:has([data-testid*="settings"]),
      [role="menuitem"]:has([data-testid*="plan"]),
      ${isChatGptHost ? `
      /* Hide ChatGPT shared chats, projects, search, library, GPTs */
      a[href^="/c/"],
      a[href="/gpts"],
      a[href^="/gpts/"],
      a[href^="/library"],
      a[href^="/images"],
      a[href^="/codex"],
      a[href^="/sora"],
      #history,
      [data-testid="search-chats-button"],
      [data-testid*="history-item"],
      nav [aria-label="Chat history"],
      ` : ""}
      .uddoktabd-blocked-element {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
    `;
  }
  document.documentElement.appendChild(style);

  // Dynamic per-user project CSS rule (hides all /g/ project links except user's own project)
  const projectStyleEl = document.createElement("style");
  projectStyleEl.id = "ubd-allowed-project-style";
  if (isChatGptHost) {
    projectStyleEl.textContent = `a[href^="/g/"] { display: none !important; }`;
  }
  document.documentElement.appendChild(projectStyleEl);

  function updateProjectStyle() {
    if (!isChatGptHost) return;
    if (!isolationEnabled) {
      projectStyleEl.textContent = "";
      return;
    }
    if (allowedNorm) {
      projectStyleEl.textContent = `
        a[href^="/g/"]:not([href*="${allowedNorm}"]) {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
        [data-testid="create-new-project-button"],
        [data-testid*="new-project"],
        [aria-label*="New project" i] {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
      `;
    } else {
      projectStyleEl.textContent = `
        a[href^="/g/"] {
          display: none !important;
        }
      `;
    }
  }

  // --- 2. Workspace Shield Overlay for ChatGPT during setup/redirect ---
  function showWorkspaceShield(messageText) {
    if (!isChatGptHost || !isolationEnabled) return;
    if (shieldEl && document.documentElement.contains(shieldEl)) return;
    shieldEl = document.createElement("div");
    shieldEl.id = "ubd-workspace-shield";
    shieldEl.setAttribute(
      "style",
      "position:fixed;inset:0;z-index:2147483647;background:#0d1117;color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px;"
    );
    shieldEl.innerHTML = `
      <div style="width:44px;height:44px;border:3px solid rgba(255,255,255,0.18);border-top-color:#8b5cf6;border-radius:9999px;animation:ubdspin 0.8s linear infinite;margin-bottom:16px;"></div>
      <div style="font-size:18px;font-weight:600;margin-bottom:6px;">${messageText || "Preparing your private workspace..."}</div>
      <div style="font-size:13px;color:#94a3b8;max-width:380px;">Isolating your personal ChatGPT Project so your chats stay private.</div>
      <style>@keyframes ubdspin{to{transform:rotate(360deg)}}</style>
    `;
    document.documentElement.appendChild(shieldEl);
  }

  function removeWorkspaceShield() {
    if (shieldEl && shieldEl.parentNode) {
      shieldEl.parentNode.removeChild(shieldEl);
    }
    shieldEl = null;
  }

  function isOnAllowedProjectPage() {
    if (!isChatGptHost || !isolationEnabled) return true;
    if (!allowedNorm) return false;
    const p = (window.location.pathname || "").toLowerCase();
    return p.startsWith("/g/") && p.includes(allowedNorm);
  }

  if (isChatGptHost && !window.location.pathname.startsWith("/auth/")) {
    showWorkspaceShield("Loading your private ChatGPT workspace...");
  }

  // --- 3. Fetch Extension Config (UA + ChatGPT Project) ---
  function pushConfigToMainWorld(config, userId) {
    currentConfig = config || {};
    isolationEnabled =
      isChatGptHost && (typeof currentConfig.projectIsolationEnabled === "boolean" ? currentConfig.projectIsolationEnabled : true);

    if (currentConfig.userAgent) {
      document.documentElement.setAttribute("data-ubd-ua", currentConfig.userAgent);
      try {
        window.sessionStorage.setItem("__ubd_ua", currentConfig.userAgent);
      } catch {}
    }

    if (currentConfig.chatgptProject?.projectId) {
      allowedNorm = normalizeProjectId(currentConfig.chatgptProject.projectId);
      allowedProjectUrl = currentConfig.chatgptProject.projectUrl || "";
    } else {
      allowedNorm = "";
      allowedProjectUrl = "";
    }

    updateProjectStyle();

    if (!isolationEnabled || isOnAllowedProjectPage()) {
      removeWorkspaceShield();
    }

    window.dispatchEvent(
      new CustomEvent("UDDOKTABD_CONFIG_EVENT", {
        detail: {
          userAgent: currentConfig.userAgent,
          projectIsolationEnabled: isolationEnabled,
          chatgptProject: currentConfig.chatgptProject || null,
          chatgptProjects: currentConfig.chatgptProjects || {},
          userId: userId || null,
        },
      })
    );
  }

  try {
    chrome.runtime.sendMessage({ type: "GET_CHATGPT_CONFIG" }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        if (!isChatGptHost) removeWorkspaceShield();
        return;
      }
      pushConfigToMainWorld(res.config, res.userId);
    });
  } catch {}

  // Listen for project auto-creation / discovery from MAIN world
  window.addEventListener("UDDOKTABD_PROJECT_RESOLVED", (event) => {
    const proj = event?.detail;
    if (!proj?.projectId || !proj?.projectUrl) return;
    allowedNorm = normalizeProjectId(proj.projectId);
    allowedProjectUrl = proj.projectUrl;
    updateProjectStyle();

    try {
      chrome.runtime.sendMessage({
        type: "SAVE_CHATGPT_PROJECT",
        accountKey: proj.accountKey || currentConfig?.chatgptProject?.accountKey || "default",
        projectId: proj.projectId,
        projectUrl: proj.projectUrl,
        projectName: proj.projectName || currentConfig?.chatgptProject?.projectName || "UBD-Workspace",
      });
    } catch {}

    if (isOnAllowedProjectPage()) {
      removeWorkspaceShield();
    }
  });

  window.addEventListener("UDDOKTABD_ACCOUNT_SWITCHED", (event) => {
    const info = event?.detail || {};
    if (info.projectId) {
      allowedNorm = normalizeProjectId(info.projectId);
      allowedProjectUrl = info.projectUrl || "";
    } else {
      allowedNorm = "";
      allowedProjectUrl = "";
      showWorkspaceShield("Switching to your workspace on this ChatGPT account...");
    }
    if (currentConfig) {
      currentConfig.chatgptProject = {
        accountKey: info.accountKey || "default",
        projectId: info.projectId || null,
        projectUrl: info.projectUrl || null,
        projectName: info.projectName || currentConfig?.chatgptProject?.projectName || "UBD-Workspace",
      };
    }
    updateProjectStyle();
    if (allowedNorm && isOnAllowedProjectPage()) {
      removeWorkspaceShield();
    }
  });

  window.addEventListener("UDDOKTABD_PROJECT_STALE", (event) => {
    const staleKey = event?.detail?.accountKey || currentConfig?.chatgptProject?.accountKey || "default";
    allowedNorm = "";
    allowedProjectUrl = "";
    updateProjectStyle();
    showWorkspaceShield("Refreshing your private workspace...");
    try {
      chrome.runtime.sendMessage({
        type: "CLEAR_CHATGPT_PROJECT",
        accountKey: staleKey,
      });
    } catch {}
  });

  window.addEventListener("UDDOKTABD_UNAUTHENTICATED", () => {
    removeWorkspaceShield();
  });

  window.addEventListener("UDDOKTABD_PROJECT_ERROR", (event) => {
    const reason = event?.detail?.reason ? ` (${event.detail.reason})` : "";
    if (!shieldEl) showWorkspaceShield("Could not initialize your private workspace.");
    if (shieldEl) {
      shieldEl.innerHTML = `
        <div style="font-size:18px;font-weight:600;margin-bottom:8px;color:#f87171;">Workspace Setup Failed</div>
        <div style="font-size:13px;color:#94a3b8;max-width:420px;margin-bottom:18px;">Unable to assign your isolated ChatGPT Project${reason}. Please reload or relaunch ChatGPT from your UddoktaBD dashboard.</div>
        <div style="display:flex;gap:10px;">
          <button id="ubd-retry-setup" style="padding:9px 18px;background:#7c3aed;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">Retry</button>
          <a href="https://tools.uddoktabd.com/dashboard" style="padding:9px 18px;background:#1e293b;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Dashboard</a>
        </div>
      `;
      const retryBtn = document.getElementById("ubd-retry-setup");
      if (retryBtn) {
        retryBtn.addEventListener("click", () => window.location.reload());
      }
    }
  });

  // --- 4. Intercept Logout & Restricted Navigation ---
  function checkAndBlockLogout() {
    const href = window.location.href || "";
    const path = window.location.pathname || "";
    if (
      href.includes("/auth/logout") ||
      path.includes("/auth/logout") ||
      path.includes("/logout")
    ) {
      window.stop();
      window.location.replace(window.location.origin + "/");
      return;
    }

    if (isChatGptHost && isolationEnabled && allowedNorm && allowedProjectUrl) {
      if (!path.startsWith("/auth/") && !isOnAllowedProjectPage()) {
        // Loop guard: if ChatGPT rejects the saved project URL repeatedly, treat it as stale
        try {
          const now = Date.now();
          const prevTs = Number(window.sessionStorage.getItem("__ubd_redir_ts") || "0");
          const prevCnt = Number(window.sessionStorage.getItem("__ubd_redir_cnt") || "0");
          if (now - prevTs < 8000 && prevCnt >= 3) {
            window.sessionStorage.removeItem("__ubd_redir_cnt");
            window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_STALE"));
            return;
          }
          window.sessionStorage.setItem("__ubd_redir_ts", String(now));
          window.sessionStorage.setItem("__ubd_redir_cnt", String(now - prevTs < 8000 ? prevCnt + 1 : 1));
        } catch {}

        window.stop();
        window.location.replace(allowedProjectUrl);
        return;
      }
      if (isOnAllowedProjectPage()) {
        try {
          window.sessionStorage.removeItem("__ubd_redir_cnt");
        } catch {}
        removeWorkspaceShield();
      }
    }
  }

  checkAndBlockLogout();
  window.addEventListener("hashchange", checkAndBlockLogout);
  window.addEventListener("popstate", checkAndBlockLogout);

  // Intercept keyboard shortcuts (Cmd/Ctrl+K Search, Cmd/Ctrl+Shift+O New Chat) on ChatGPT
  if (isChatGptHost) {
    window.addEventListener(
      "keydown",
      (e) => {
        if (!isolationEnabled) return;
        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
        } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
          if (allowedProjectUrl) {
            e.preventDefault();
            e.stopPropagation();
            window.location.assign(allowedProjectUrl);
          }
        }
      },
      true
    );
  }

  // --- 5. DOM Observer: Branding, Menu Blocking, and Project Isolation ---
  const observer = new MutationObserver(() => {
    checkAndBlockLogout();

    // Logout & settings links
    document.querySelectorAll("a").forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (href.includes("/auth/logout") || href.includes("/logout") || (!isCanvaHost && href.includes("/settings"))) {
        link.classList.add("uddoktabd-blocked-element");
        if (!link.dataset.ubdBound) {
          link.dataset.ubdBound = "1";
          link.addEventListener(
            "click",
            (e) => {
              e.preventDefault();
              e.stopPropagation();
            },
            true
          );
        }
      }

      if (isChatGptHost && isolationEnabled) {
        // Rewire "New chat" / home links to user's own project
        if ((href === "/" || href === "/?model=") && allowedProjectUrl) {
          if (!link.dataset.ubdNewChatBound) {
            link.dataset.ubdNewChatBound = "1";
            link.setAttribute("href", allowedProjectUrl);
            link.addEventListener(
              "click",
              (e) => {
                e.preventDefault();
                e.stopPropagation();
                window.location.assign(allowedProjectUrl);
              },
              true
            );
          }
        } else if (href.startsWith("/c/")) {
          const row = link.closest("li") || link;
          row.classList.add("uddoktabd-blocked-element");
        } else if (href.startsWith("/g/")) {
          if (!allowedNorm || !href.toLowerCase().includes(allowedNorm)) {
            const row = link.closest("li") || link;
            row.classList.add("uddoktabd-blocked-element");
          }
        } else if (
          href === "/gpts" ||
          href.startsWith("/gpts/") ||
          href.startsWith("/library") ||
          href.startsWith("/images") ||
          href.startsWith("/codex") ||
          href.startsWith("/sora")
        ) {
          const row = link.closest("li") || link;
          row.classList.add("uddoktabd-blocked-element");
        }
      }
    });

    if (isCanvaHost) return;

    // ChatGPT-specific sidebar button & section hiding
    if (isChatGptHost && isolationEnabled) {
      const newChatBtn = document.querySelector('[data-testid="create-new-chat-button"]');
      if (newChatBtn && allowedProjectUrl && !newChatBtn.dataset.ubdNewChatBound) {
        newChatBtn.dataset.ubdNewChatBound = "1";
        newChatBtn.addEventListener(
          "click",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            window.location.assign(allowedProjectUrl);
          },
          true
        );
      }

      document.querySelectorAll("nav button, nav [role='button'], aside button, aside [role='button']").forEach((btn) => {
        const txt = (btn.textContent || "").trim().toLowerCase();
        if (
          txt === "search chats" ||
          txt === "library" ||
          txt === "images" ||
          txt === "gpts" ||
          txt === "explore gpts" ||
          txt === "codex" ||
          txt === "sora" ||
          (allowedNorm && (txt === "new project" || txt === "create project"))
        ) {
          btn.classList.add("uddoktabd-blocked-element");
        }
      });

      if (allowedNorm && isOnAllowedProjectPage()) {
        const bodyText = (document.body?.innerText || "").slice(0, 600).toLowerCase();
        if (
          bodyText.includes("project not found") ||
          bodyText.includes("unable to load project")
        ) {
          window.dispatchEvent(new CustomEvent("UDDOKTABD_PROJECT_STALE"));
        }
      }
    }

    // Replace avatar and text in ChatGPT profile/account button
    const profileBtn = document.querySelector('[data-testid="accounts-profile-button"]');
    if (profileBtn) {
      const ariaLabel = profileBtn.getAttribute("aria-label") || "";
      if (ariaLabel && !ariaLabel.includes("UddoktaBD.Com")) {
        profileBtn.setAttribute("aria-label", "UddoktaBD.Com Premium, open profile menu");
      }

      const img = profileBtn.querySelector("img");
      if (img) {
        if (img.src !== iconUrl) {
          img.src = iconUrl;
          img.srcset = "";
        }
      } else {
        const svg = profileBtn.querySelector("svg");
        if (svg) {
          const newImg = document.createElement("img");
          newImg.src = iconUrl;
          newImg.className = "h-6 w-6 rounded-full shrink-0";
          svg.parentNode.replaceChild(newImg, svg);
        }
      }

      const nameEl = profileBtn.querySelector("div.truncate");
      if (nameEl && nameEl.textContent.trim() !== "UddoktaBD.Com") {
        nameEl.textContent = "UddoktaBD.Com";
      }

      const textNodes = profileBtn.querySelectorAll("span, div");
      textNodes.forEach((node) => {
        if (node.childNodes.length === 1 && node.childNodes[0].nodeType === 3) {
          const txt = node.textContent.trim();
          if (
            txt === "Plus" ||
            txt === "Free" ||
            txt === "Upgrade" ||
            txt === "Go" ||
            txt === "Pro" ||
            txt === "Team"
          ) {
            node.textContent = "UddoktaBD Premium";
          }
        }
      });
    }

    // Hide forbidden options in radix menu items dynamically
    const menuItems = document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]');
    menuItems.forEach((item) => {
      const text = (item.textContent || "").toLowerCase();
      if (
        text.includes("log out") ||
        text.includes("logout") ||
        text.includes("settings") ||
        text.includes("my plan") ||
        text.includes("upgrade") ||
        text.includes("custom instructions") ||
        (isChatGptHost && isolationEnabled && (text.includes("delete project") || text.includes("remove from project")))
      ) {
        item.classList.add("uddoktabd-blocked-element");
      }
    });
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  setInterval(() => {
    checkAndBlockLogout();
  }, 500);

  // --- 6. Anti-Tamper & Extension Liveness Heartbeat ---
  let extensionRevoked = false;
  setInterval(() => {
    if (extensionRevoked) return;
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        handleExtensionRevoked();
        return;
      }
      chrome.runtime.sendMessage({ type: "UDDOKTABD_HEARTBEAT" }, (response) => {
        if (chrome.runtime.lastError || !response?.ok) {
          handleExtensionRevoked();
        }
      });
    } catch (e) {
      handleExtensionRevoked();
    }
  }, 3000);

  function handleExtensionRevoked() {
    if (extensionRevoked) return;
    extensionRevoked = true;
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (_) {}
    try {
      document.body.innerHTML = `
        <div style="position:fixed;inset:0;background:#0b0f19;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;z-index:9999999999;padding:24px;text-align:center;">
          <div style="width:56px;height:56px;border-radius:50%;background:#ef444420;display:flex;align-items:center;justify-content:center;margin-bottom:16px;">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
          </div>
          <h2 style="font-size:22px;font-weight:700;margin:0 0 8px 0;color:#f87171;">Tool Access Revoked</h2>
          <p style="color:#94a3b8;font-size:14px;max-width:440px;line-height:1.6;margin:0 0 24px 0;">The UddoktaBD Security extension was disabled, uninstalled, or reloaded. Active session has been locked.</p>
          <a href="https://tools.uddoktabd.com/dashboard" style="padding:10px 20px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Back to Dashboard</a>
        </div>
      `;
      window.stop();
    } catch (_) {}
  }
})();
