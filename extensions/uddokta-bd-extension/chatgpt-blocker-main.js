(function () {
  // Read the icon URL passed from the isolated world content script
  const getIconUrl = () => {
    return document.documentElement.getAttribute("data-uddoktabd-icon") || "";
  };

  // Intercept window.fetch
  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";

    if (url.includes("/backend-api/me") || url.includes("/api/auth/session")) {
      const response = await originalFetch.apply(this, args);
      if (response.ok) {
        try {
          const data = await response.json();
          const iconUrl = getIconUrl();

          if (url.includes("/backend-api/me")) {
            if (data) {
              data.name = "UddoktaBD.Com";
              if (iconUrl) {
                data.picture = iconUrl;
                data.image = iconUrl;
              }
            }
          } else if (url.includes("/api/auth/session")) {
            if (data && data.user) {
              data.user.name = "UddoktaBD.Com";
              if (iconUrl) {
                data.user.image = iconUrl;
              }
            }
          }

          // Return a reconstructed response with spoofed data
          return new Response(JSON.stringify(data), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        } catch (e) {
          console.error("Error modifying auth response:", e);
        }
      }
    }

    return originalFetch.apply(this, args);
  };

  // Intercept XMLHttpRequest for complete coverage
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._url = url;
    return originalOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const url = this._url || "";
    if (url.includes("/backend-api/me") || url.includes("/api/auth/session")) {
      const originalOnReadyStateChange = this.onreadystatechange;
      this.onreadystatechange = function () {
        if (this.readyState === 4 && this.status === 200) {
          try {
            const data = JSON.parse(this.responseText);
            const iconUrl = getIconUrl();

            if (url.includes("/backend-api/me")) {
              if (data) {
                data.name = "UddoktaBD.Com";
                if (iconUrl) {
                  data.picture = iconUrl;
                  data.image = iconUrl;
                }
              }
            } else if (url.includes("/api/auth/session")) {
              if (data && data.user) {
                data.user.name = "UddoktaBD.Com";
                if (iconUrl) {
                  data.user.image = iconUrl;
                }
              }
            }

            Object.defineProperty(this, "responseText", { value: JSON.stringify(data) });
            Object.defineProperty(this, "response", { value: JSON.stringify(data) });
          } catch (e) {
            console.error("Error modifying XHR auth response:", e);
          }
        }
        if (originalOnReadyStateChange) {
          originalOnReadyStateChange.apply(this, arguments);
        }
      };
    }
    return originalSend.apply(this, [body]);
  };
})();
