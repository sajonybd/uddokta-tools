(function () {
  const iconUrl = chrome.runtime.getURL("icons/32x32.png");
  document.documentElement.setAttribute("data-uddoktabd-icon", iconUrl);

  // 1. Inject CSS early to hide unwanted elements and prevent UI flickering
  const style = document.createElement("style");
  style.textContent = `
    /* Hide specific upgrade/plan buttons and banners on ChatGPT */
    a[href*="/auth/logout"],
    a[href*="/settings"],
    button[data-testid*="upgrade"],
    a[data-testid*="upgrade"],
    [data-testid*="my-plan-button"],
    [data-testid*="settings"],
    .bg-token-main-surface-primary a[href*="/auth/logout"],
    /* Direct targets in profile popup */
    [role="menuitem"] a[href*="/auth/logout"],
    [role="menuitem"]:has(a[href*="/auth/logout"]),
    [role="menuitem"]:has([data-testid*="settings"]),
    [role="menuitem"]:has([data-testid*="plan"]),
    /* General hide fallback for specific elements */
    .uddoktabd-blocked-element {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
  `;
  document.documentElement.appendChild(style);

  // 2. Intercept direct logout navigation
  function checkAndBlockLogout() {
    if (
      window.location.href.includes("/auth/logout") ||
      window.location.pathname.includes("/auth/logout") ||
      window.location.pathname.includes("/logout")
    ) {
      window.stop();
      window.location.replace(window.location.origin + "/");
    }
  }
  checkAndBlockLogout();
  window.addEventListener("hashchange", checkAndBlockLogout);
  window.addEventListener("popstate", checkAndBlockLogout);

  // 3. Monitor DOM updates to customize profile menu, replace avatar and hide specific menu items
  const observer = new MutationObserver((mutations) => {
    checkAndBlockLogout();

    // Prevent clicking or navigating to logout/settings links
    document.querySelectorAll("a").forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (href.includes("/auth/logout") || href.includes("/settings")) {
        link.classList.add("uddoktabd-blocked-element");
        link.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
        }, true);
      }
    });

    // Replace avatar and text in profile/account button
    const profileBtn = document.querySelector('[data-testid="accounts-profile-button"]');
    if (profileBtn) {
      // 1. Update aria-label to prevent original name from showing on hover
      const ariaLabel = profileBtn.getAttribute("aria-label") || "";
      if (ariaLabel && !ariaLabel.includes("UddoktaBD.Com")) {
        profileBtn.setAttribute("aria-label", "UddoktaBD.Com Premium, open profile menu");
      }

      // 2. Find the avatar img or svg directly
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

      // 3. Find the username element (which is always a div with class truncate inside the profile button)
      const nameEl = profileBtn.querySelector("div.truncate");
      if (nameEl && nameEl.textContent.trim() !== "UddoktaBD.Com") {
        nameEl.textContent = "UddoktaBD.Com";
      }

      // 4. Find the plan level text (e.g. Go, Plus, Free, Pro) and replace it
      const textNodes = profileBtn.querySelectorAll("span, div");
      textNodes.forEach((node) => {
        // Only target leaf text elements to avoid destroying layout structures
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
        text.includes("custom instructions")
      ) {
        item.classList.add("uddoktabd-blocked-element");
      }
    });
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // Periodically re-verify logout interception and DOM branding
  setInterval(() => {
    checkAndBlockLogout();
  }, 500);

  // --- ANTI-TAMPER & DEVTOOLS BLOCKER ---
  // Disable Right-Click
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  // Disable DevTools shortcuts
  document.addEventListener("keydown", (e) => {
    // F12
    if (e.key === "F12") {
      e.preventDefault();
    }
    // Ctrl+Shift+I / Cmd+Option+I
    if ((e.ctrlKey || e.metaKey) && (e.shiftKey || e.altKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
    }
    // Ctrl+Shift+J / Cmd+Option+J
    if ((e.ctrlKey || e.metaKey) && (e.shiftKey || e.altKey) && e.key.toLowerCase() === "j") {
      e.preventDefault();
    }
    // Ctrl+U / Cmd+U (View Source)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") {
      e.preventDefault();
    }
  });

  // Debugger Trap & Window Dimension Check
  let devtoolsOpen = false;
  const threshold = 160; // Usually DevTools takes up more than 160px when opened attached to window
  
  setInterval(() => {
    const widthDiff = window.outerWidth - window.innerWidth;
    const heightDiff = window.outerHeight - window.innerHeight;
    
    if (widthDiff > threshold || heightDiff > threshold) {
      if (!devtoolsOpen) {
        devtoolsOpen = true;
        // Alert backend
        try {
          chrome.runtime.sendMessage({
            type: "SECURITY_LOG",
            log: {
              type: "REVERSE_ENGINEERING_ATTEMPT",
              severity: "HIGH",
              details: { message: "DevTools window dimension anomaly detected." }
            }
          });
        } catch(e) {}
        
        // Auto-refresh or destroy page
        document.body.innerHTML = "<h1>Security Violation Detected. Closing session...</h1>";
        setTimeout(() => window.location.replace("https://tools.uddoktabd.com"), 1000);
      }
    }
    
    // Debugger execution delay trap
    const start = performance.now();
    debugger; // If DevTools is open, this pauses execution and the time difference will be large
    const end = performance.now();
    if (end - start > 100) {
      if (!devtoolsOpen) {
        devtoolsOpen = true;
        try {
          chrome.runtime.sendMessage({
            type: "SECURITY_LOG",
            log: {
              type: "REVERSE_ENGINEERING_ATTEMPT",
              severity: "HIGH",
              details: { message: "Debugger trap triggered." }
            }
          });
        } catch(e) {}
        
        document.body.innerHTML = "<h1>Security Violation Detected. Closing session...</h1>";
        setTimeout(() => window.location.replace("https://tools.uddoktabd.com"), 1000);
      }
    }
  }, 1000);

  // 5. Anti-Tamper & Extension Liveness Heartbeat
  // If the user disables or uninstalls the extension, Chrome invalidates the runtime context.
  // We detect this immediately, clear page storage, and revoke tool access.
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
