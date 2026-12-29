(function () {
  if (window.__UDDOKTABD_TOOLS_BRIDGE_INSTALLED__) return;

  const ALLOWED_ORIGINS = ["https://tools.uddoktabd.com"];
  const currentOrigin = window.location.origin;
  const isAllowed = ALLOWED_ORIGINS.includes(currentOrigin) || /^http:\/\/localhost(:\d+)?$/.test(currentOrigin);
  if (!isAllowed) return;

  window.__UDDOKTABD_TOOLS_BRIDGE_INSTALLED__ = true;

  // Announce extension presence to the dashboard page safely
  try {
    window.postMessage({ type: "UDDOKTABD_EXTENSION_READY" }, currentOrigin);
  } catch {}

  window.addEventListener("message", async (event) => {
    // Only accept window messages coming explicitly from your official site
    if (event.source !== window || !event.data || event.origin !== currentOrigin) return;

    if (event.data.type === "UDDOKTABD_EXTENSION_PING") {
      const extVersion = (typeof chrome !== "undefined" && chrome.runtime?.getManifest) ? chrome.runtime.getManifest()?.version || "2.1.7" : "2.1.7";
      (async () => {
        let pingInfo = null;
        try {
          pingInfo = await chrome.runtime.sendMessage({ type: "GET_PING_INFO" });
        } catch {}
        window.postMessage(
          {
            type: "UDDOKTABD_EXTENSION_READY",
            requestId: event.data.requestId,
            version: pingInfo?.version || extVersion,
            id: pingInfo?.id || (typeof chrome !== "undefined" ? chrome.runtime?.id : null) || null,
            installType: pingInfo?.installType || null,
            vpnWarnings: pingInfo?.vpnWarnings || null,
          },
          currentOrigin
        );
      })();
      return;
    }

    if (event.data.type === "UDDOKTABD_REGISTER_USER") {
      try {
        chrome.runtime.sendMessage({ 
          type: "REGISTER_USER_ID", 
          userId: event.data.userId,
          origin: currentOrigin 
        });
      } catch (e) {}
      return;
    }

    if (event.data.type === "UDDOKTABD_LOGOUT") {
      (async () => {
        try {
          await chrome.runtime.sendMessage({ type: "LOGOUT", origin: currentOrigin });
        } catch (e) {}
        try {
          window.postMessage({ type: "UDDOKTABD_LOGOUT_DONE" }, currentOrigin);
        } catch (e) {}
      })();
      return;
    }

    if (event.data.type === "UDDOKTABD_SWITCH_PROXY_REQUEST") {
      const requestId = event.data.requestId;
      const payload = event.data.payload;

      try {
        const response = await chrome.runtime.sendMessage({
          type: "SWITCH_TOOL_PROXY",
          requestId,
          payload,
        });

        window.postMessage(
          {
            type: "UDDOKTABD_SWITCH_PROXY_RESULT",
            requestId,
            ...(response || { ok: false, error: "Empty proxy switch response" }),
          },
          currentOrigin
        );
      } catch (error) {
        window.postMessage(
          {
            type: "UDDOKTABD_SWITCH_PROXY_RESULT",
            requestId,
            ok: false,
            error: error?.message || "Failed to switch proxy via extension",
          },
          currentOrigin
        );
      }
      return;
    }

    if (event.data.type !== "UDDOKTABD_ACCESS_REQUEST") return;

    const requestId = event.data.requestId;
    const payload = event.data.payload;

    try {
      window.postMessage({ type: "UDDOKTABD_ACCESS_ACK", requestId }, currentOrigin);

      const response = await chrome.runtime.sendMessage({
        type: "APPLY_TOOL_ACCESS",
        requestId,
        payload,
      });

      window.postMessage(
        {
          type: "UDDOKTABD_ACCESS_RESULT",
          requestId,
          ok: !!response?.ok,
          error: response?.error || null,
        },
        currentOrigin
      );
    } catch (error) {
      window.postMessage(
        {
          type: "UDDOKTABD_ACCESS_RESULT",
          requestId,
          ok: false,
          error: error?.message || "UddoktaBD extension pipeline error",
        },
        currentOrigin
      );
    }
  });
})();