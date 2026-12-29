"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ShieldCheck, ShieldAlert, Loader2, RefreshCw } from "lucide-react";

interface ToolAccessLauncherProps {
  toolId: string;
  toolName: string;
  loginMethod?: string;
}

type VpnWarnings = {
  vpnExtensions?: Array<{ id: string; name: string }>;
  proxyHijacked?: boolean;
};

type ExtCheckResult = {
  installed: boolean;
  version: string | null;
  id: string | null;
  installType: string | null;
  viaExternal: boolean;
  unofficialDetected?: boolean;
  vpnWarnings?: VpnWarnings | null;
};

type AccessResponse = {
  targetUrl: string;
  loginMethod: "none" | "cookies" | "localstorage" | "indexeddb" | "cloud";
  minExtensionVersion?: string;
  requireOfficialExtension?: boolean;
  loginData: any;
  extensionConfig?: any;
};

const DEFAULT_MIN_EXTENSION_VERSION = "2.1.0";

function compareSemver(a?: string | null, b?: string | null): number {
  if (!a || typeof a !== "string") return -1;
  if (!b || typeof b !== "string") return 1;
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((n) => {
        const num = parseInt(n, 10);
        return Number.isFinite(num) ? num : NaN;
      });
  const pa = parse(a);
  const pb = parse(b);
  if (pa.length === 0 || pa.some(Number.isNaN)) return -1;
  if (pb.length === 0 || pb.some(Number.isNaN)) return 1;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

// Official Chrome Web Store & local extracted backup extension IDs
const KNOWN_EXTENSION_IDS = [
  "naolbfdgjgfehcjeojagkoipnbokgjni", // Official Chrome Web Store ID
  "bmlbeboaildoiibdnkcighnpfkoobpph", // Current active unpacked development ID
  "ijdlbkhdajhkdlpjhjhddmnknjmnmlnp", // Backup unpacked extension ID
];
const OFFICIAL_EXTENSION_ID = "naolbfdgjgfehcjeojagkoipnbokgjni";


declare global {
  interface Window {
    chrome?: {
      runtime: {
        sendMessage: (
          extensionId: string,
          message: any,
          options?: any,
          responseCallback?: (response: any) => void
        ) => void;
        lastError?: any;
      };
    };
  }
}

import { useSession } from "next-auth/react";

type ProxySwitchState =
  | { status: "idle" }
  | { status: "switching" }
  | {
      status: "ready";
      proxyEnabled: boolean;
      proxyScope?: string;
      ip?: string;
      loc?: string;
      host?: string;
      port?: number;
      sameHostPortWarning?: boolean;
    }
  | {
      status: "error";
      error: string;
      restartRequired?: boolean;
      sameHostPortWarning?: boolean;
    };

export function ToolAccessLauncher({ toolId, toolName, loginMethod }: ToolAccessLauncherProps) {
  const [loading, setLoading] = useState(false);
  const [proxyState, setProxyState] = useState<ProxySwitchState>({ status: "idle" });
  const preSwitchStartedRef = useRef<string | null>(null);
  const { data: session } = useSession();

  // Send the userId to the extension so it can bind the device ledger and security logs
  useEffect(() => {
    if (session?.user?.id) {
      window.postMessage({ type: "UDDOKTABD_REGISTER_USER", userId: session.user.id }, "*");
      try {
        if (window.chrome?.runtime?.sendMessage) {
          window.chrome.runtime.sendMessage(
            OFFICIAL_EXTENSION_ID,
            { type: "REGISTER_USER_ID", userId: session.user.id, origin: window.location.origin },
            () => {
              void window.chrome?.runtime?.lastError;
            }
          );
        }
      } catch {}
    }
  }, [session?.user?.id]);

  const EXTENSION_READY_TIMEOUT_MS = 2500;
  const EXTENSION_RESULT_TIMEOUT_MS = 30000;
  const EXTENSION_ACK_TIMEOUT_MS = 1500;

  const getButtonText = () => {
    if (loading) return "Launching...";
    const nameLower = toolName.toLowerCase();
    if (nameLower.includes("chatgpt")) {
      return "Login to ChatGPT";
    }
    if (nameLower.includes("grok")) {
      return "Login to Grok";
    }
    if (loginMethod && loginMethod !== "none" && loginMethod !== "cloud") {
      return `Login to ${toolName}`;
    }
    return `Launch ${toolName}`;
  };

  async function waitForExtensionReady(timeoutMs: number): Promise<ExtCheckResult> {
    const requestId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    return await new Promise<ExtCheckResult>((resolve) => {
      const timeout = window.setTimeout(() => {
        window.removeEventListener("message", handler as EventListener);
        resolve({ installed: false, version: null, id: null, installType: null, viaExternal: false });
      }, timeoutMs);

      const handler = (event: MessageEvent) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data) return;

        if (
          (data.type === "SEO_TOOL_EXTENSION_READY" || data.type === "UDDOKTABD_EXTENSION_READY") &&
          (!data.requestId || data.requestId === requestId)
        ) {
          window.clearTimeout(timeout);
          window.removeEventListener("message", handler as EventListener);
          resolve({
            installed: true,
            version: typeof data.version === "string" ? data.version : null,
            id: typeof data.id === "string" ? data.id : null,
            installType: typeof data.installType === "string" ? data.installType : null,
            viaExternal: false,
            vpnWarnings: data.vpnWarnings || null,
          });
        }
      };

      window.addEventListener("message", handler as EventListener);
      window.postMessage({ type: "SEO_TOOL_EXTENSION_PING", requestId }, "*");
      window.postMessage({ type: "UDDOKTABD_EXTENSION_PING", requestId }, "*");
    });
  }

  async function checkExtensionInstalled(requireOfficial: boolean): Promise<ExtCheckResult> {
    if (typeof window === "undefined") {
      return { installed: false, version: null, id: null, installType: null, viaExternal: false };
    }

    const isLocalhost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

    return new Promise((resolve) => {
      if (window.chrome && window.chrome.runtime && window.chrome.runtime.sendMessage) {
        try {
          window.chrome.runtime.sendMessage(
            OFFICIAL_EXTENSION_ID,
            { type: "PING" },
            (response: any) => {
              if (!window.chrome?.runtime?.lastError && response && response.type === "PONG" && typeof response.version === "string") {
                const isDevInstall = response.installType === "development";
                if (requireOfficial && !isLocalhost && isDevInstall) {
                  resolve({
                    installed: false,
                    version: response.version,
                    id: response.id || OFFICIAL_EXTENSION_ID,
                    installType: response.installType || "development",
                    viaExternal: true,
                    unofficialDetected: true,
                    vpnWarnings: response.vpnWarnings || null,
                  });
                  return;
                }
                resolve({
                  installed: true,
                  version: response.version,
                  id: response.id || OFFICIAL_EXTENSION_ID,
                  installType: response.installType || "normal",
                  viaExternal: true,
                  vpnWarnings: response.vpnWarnings || null,
                });
                return;
              }

              waitForExtensionReady(requireOfficial && !isLocalhost ? 600 : EXTENSION_READY_TIMEOUT_MS).then((pmRes) => {
                if (requireOfficial && !isLocalhost && pmRes.installed) {
                  // Unpacked / unofficial extension answered via postMessage, but official ID did not
                  resolve({
                    ...pmRes,
                    installed: false,
                    unofficialDetected: true,
                  });
                  return;
                }
                resolve(pmRes);
              });
            }
          );
          return;
        } catch (e) {
          // fall through
        }
      }

      waitForExtensionReady(EXTENSION_READY_TIMEOUT_MS).then((pmRes) => {
        if (requireOfficial && !isLocalhost && pmRes.installed) {
          resolve({ ...pmRes, installed: false, unofficialDetected: true });
          return;
        }
        resolve(pmRes);
      });
    });
  }

  function showOutdatedExtensionToast(currentVer: string | null, minVer: string) {
    toast.error("Extension Update Required", {
      description: `Your extension${currentVer ? ` (v${currentVer})` : ""} is outdated and disabled. Please update to v${minVer} or newer.`,
      action: {
        label: "Update Extension",
        onClick: () => window.open("/download/extension", "_blank"),
      },
    });
  }

  function showUnofficialExtensionToast() {
    toast.error("Official Extension Required", {
      description: "Developer-mode or locally modified extensions are blocked. Please remove any unpacked extension and install the official Chrome Web Store extension.",
      action: {
        label: "Install Official",
        onClick: () => window.open("/download/extension", "_blank"),
      },
    });
  }

  function warnIfVpnDetected(vpnWarnings?: VpnWarnings | null) {
    const vpns = vpnWarnings?.vpnExtensions || [];
    const hijacked = Boolean(vpnWarnings?.proxyHijacked);
    if (!vpns.length && !hijacked) return;

    const names = vpns.map((v) => v.name).join(", ");
    toast.warning("VPN / Proxy Conflict Detected", {
      description: names
        ? `Please uninstall or disable "${names}" to avoid ChatGPT session logouts and proxy conflicts.`
        : "Another browser extension is controlling your proxy settings. Please disable or uninstall conflicting VPN/proxy extensions.",
      duration: 9000,
    });
  }

  async function handleLaunch() {
    try {
      setLoading(true);

      let requireOfficial = false;
      let policyMinVersion = DEFAULT_MIN_EXTENSION_VERSION;
      const isAdminUser = (session?.user as any)?.role === "admin";
      try {
        const settingsRes = await fetch("/api/settings", { cache: "no-store" });
        if (settingsRes.ok) {
          const settingsJson = await settingsRes.json();
          const mode = settingsJson?.extensionAccessMode;
          if (mode === "official_only") {
            requireOfficial = true;
          } else if (mode === "official_for_users") {
            requireOfficial = !isAdminUser;
          } else {
            requireOfficial = Boolean(settingsJson?.requireOfficialExtension);
          }
          if (typeof settingsJson?.minExtensionVersion === "string" && settingsJson.minExtensionVersion.trim()) {
            policyMinVersion = settingsJson.minExtensionVersion.trim();
          }
        }
      } catch {}

      const expectsExtension =
        Boolean(loginMethod && loginMethod !== "none" && loginMethod !== "cloud");

      let extStatus: ExtCheckResult = { installed: false, version: null, id: null, installType: null, viaExternal: false };
      if (expectsExtension) {
        extStatus = await checkExtensionInstalled(requireOfficial);
        if (extStatus.unofficialDetected) {
          showUnofficialExtensionToast();
          return;
        }
        if (!extStatus.installed) {
          toast.error("Extension Verification Failed", {
            description: "Please download and install the official UddoktaBD Premium Tools extension to access this tool.",
            action: {
              label: "Download",
              onClick: () => window.open("/download/extension", "_blank"),
            },
          });
          return;
        }
        if (!extStatus.version || compareSemver(extStatus.version, policyMinVersion) < 0) {
          showOutdatedExtensionToast(extStatus.version, policyMinVersion);
          return;
        }
        warnIfVpnDetected(extStatus.vpnWarnings);
      }

      const params = new URLSearchParams();
      if (extStatus.version) params.set("extVersion", extStatus.version);
      if (extStatus.id) params.set("extId", extStatus.id);
      if (extStatus.installType) params.set("installType", extStatus.installType);
      const accessQuery = params.toString() ? `?${params.toString()}` : "";

      const res = await fetch(`/api/user/tools/${toolId}/access${accessQuery}`, { cache: "no-store" });
      const payload = await res.json();

      if (!res.ok) {
        if (payload?.code === "EXTENSION_OUTDATED") {
          showOutdatedExtensionToast(extStatus.version, payload?.minExtensionVersion || policyMinVersion);
          return;
        }
        if (payload?.code === "UNOFFICIAL_EXTENSION") {
          showUnofficialExtensionToast();
          return;
        }
        throw new Error(payload?.error || "Failed to access tool");
      }

      const access = payload as AccessResponse;
      if (!access.targetUrl) {
        throw new Error("Tool target URL is not configured.");
      }

      if (!access.loginMethod || access.loginMethod === "none" || access.loginMethod === "cloud") {
        window.open(access.targetUrl, "_blank", "noopener,noreferrer");
        return;
      }

      const effectiveRequireOfficial = Boolean(access.extensionConfig?.requireOfficialExtension ?? requireOfficial);
      if (!extStatus.installed) {
        extStatus = await checkExtensionInstalled(effectiveRequireOfficial);
      }
      if (extStatus.unofficialDetected) {
        showUnofficialExtensionToast();
        return;
      }
      if (!extStatus.installed) {
        toast.error("Extension Verification Failed", {
          description: "Please download and install the official UddoktaBD Premium Tools extension to access this tool.",
          action: {
            label: "Download",
            onClick: () => window.open("/download/extension", "_blank"),
          },
        });
        return;
      }

      const requiredMinVersion = access.minExtensionVersion || policyMinVersion;
      if (!extStatus.version || compareSemver(extStatus.version, requiredMinVersion) < 0) {
        showOutdatedExtensionToast(extStatus.version, requiredMinVersion);
        return;
      }

      const extensionResult = extStatus.viaExternal && window.chrome?.runtime?.sendMessage
        ? await new Promise<{ ok: boolean; error?: string }>((resolve) => {
            const timeout = window.setTimeout(() => {
              resolve({ ok: false, error: "No response from official extension background worker (timed out)." });
            }, EXTENSION_RESULT_TIMEOUT_MS);

            try {
              window.chrome!.runtime.sendMessage(
                OFFICIAL_EXTENSION_ID,
                {
                  type: "APPLY_TOOL_ACCESS",
                  payload: access,
                },
                (resp: any) => {
                  window.clearTimeout(timeout);
                  if (window.chrome?.runtime?.lastError) {
                    resolve({ ok: false, error: window.chrome.runtime.lastError.message || "Official extension error" });
                    return;
                  }
                  resolve({ ok: !!resp?.ok, error: resp?.error });
                }
              );
            } catch (e: any) {
              window.clearTimeout(timeout);
              resolve({ ok: false, error: e?.message || "Failed to contact official extension" });
            }
          })
        : await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      const requestId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;

      let acked = false;

        const timeout = window.setTimeout(() => {
          window.removeEventListener("message", handler as EventListener);
          resolve({ ok: false, error: "No response from extension background worker (timed out)." });
        }, EXTENSION_RESULT_TIMEOUT_MS);

        const ackTimeout = window.setTimeout(() => {
          if (!acked) {
            window.clearTimeout(timeout);
            window.removeEventListener("message", handler as EventListener);
            resolve({
              ok: false,
              error:
                "Extension content script did not ACK. Check extension site access for this dashboard domain and reload the page.",
            });
          }
        }, EXTENSION_ACK_TIMEOUT_MS);

        const handler = (event: MessageEvent) => {
          if (event.source !== window) return;
          const data = event.data;

          if (
            (data?.type === "SEO_TOOL_ACCESS_ACK" || data?.type === "UDDOKTABD_ACCESS_ACK") &&
            data.requestId === requestId
          ) {
            acked = true;
            window.clearTimeout(ackTimeout);
            return;
          }

          if (
            !data ||
            (data.type !== "SEO_TOOL_ACCESS_RESULT" && data.type !== "UDDOKTABD_ACCESS_RESULT") ||
            data.requestId !== requestId
          )
            return;
          window.clearTimeout(timeout);
          window.clearTimeout(ackTimeout);
          window.removeEventListener("message", handler as EventListener);
          resolve({ ok: !!data.ok, error: data.error });
        };

        window.addEventListener("message", handler as EventListener);
        window.postMessage(
          {
            type: "SEO_TOOL_ACCESS_REQUEST",
            requestId,
            payload: access,
          },
          "*"
        );
        window.postMessage(
          {
            type: "UDDOKTABD_ACCESS_REQUEST",
            requestId,
            payload: access,
          },
          "*"
        );
      });

      if (!extensionResult.ok) {
        toast.error("Launch Failed", {
          description: extensionResult.error || "Failed to apply login data. Please try again.",
          action: {
            label: "Download Extension",
            onClick: () => window.open("/download/extension", "_blank"),
          },
        });
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to launch tool");
    } finally {
      setLoading(false);
    }
  }

  const sendSwitchProxyToExtension = useCallback(
    (
      extStatus: ExtCheckResult,
      payload: { toolId: string; targetUrl?: string; extensionConfig: any; forceReset?: boolean }
    ): Promise<any> => {
      if (extStatus.viaExternal && window.chrome?.runtime?.sendMessage) {
        return new Promise((resolve) => {
          const timeout = window.setTimeout(() => {
            resolve({ ok: false, error: "Proxy switch timed out waiting for extension." });
          }, EXTENSION_RESULT_TIMEOUT_MS);

          try {
            window.chrome!.runtime.sendMessage(
              OFFICIAL_EXTENSION_ID,
              { type: "SWITCH_TOOL_PROXY", payload },
              (resp: any) => {
                window.clearTimeout(timeout);
                if (window.chrome?.runtime?.lastError) {
                  resolve({ ok: false, error: window.chrome.runtime.lastError.message || "Extension error" });
                  return;
                }
                resolve(resp || { ok: false, error: "Empty proxy switch response" });
              }
            );
          } catch (e: any) {
            window.clearTimeout(timeout);
            resolve({ ok: false, error: e?.message || "Failed to contact extension" });
          }
        });
      }

      return new Promise((resolve) => {
        const requestId =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random()}`;

        const timeout = window.setTimeout(() => {
          window.removeEventListener("message", handler as EventListener);
          resolve({ ok: false, error: "Proxy switch timed out waiting for extension." });
        }, EXTENSION_RESULT_TIMEOUT_MS);

        const handler = (event: MessageEvent) => {
          if (event.source !== window) return;
          const data = event.data;
          if (!data || data.type !== "UDDOKTABD_SWITCH_PROXY_RESULT" || data.requestId !== requestId) {
            return;
          }
          window.clearTimeout(timeout);
          window.removeEventListener("message", handler as EventListener);
          resolve(data);
        };

        window.addEventListener("message", handler as EventListener);
        window.postMessage(
          {
            type: "UDDOKTABD_SWITCH_PROXY_REQUEST",
            requestId,
            payload,
          },
          "*"
        );
      });
    },
    []
  );

  const preSwitchProxy = useCallback(
    async (forceReset = false) => {
      const expectsExtension = Boolean(
        loginMethod && loginMethod !== "none" && loginMethod !== "cloud"
      );
      if (!expectsExtension) return;

      setProxyState({ status: "switching" });
      try {
        let requireOfficial = false;
        let policyMinVersion = DEFAULT_MIN_EXTENSION_VERSION;
        const isAdminUser = (session?.user as any)?.role === "admin";
        try {
          const settingsRes = await fetch("/api/settings", { cache: "no-store" });
          if (settingsRes.ok) {
            const settingsJson = await settingsRes.json();
            const mode = settingsJson?.extensionAccessMode;
            if (mode === "official_only") {
              requireOfficial = true;
            } else if (mode === "official_for_users") {
              requireOfficial = !isAdminUser;
            } else {
              requireOfficial = Boolean(settingsJson?.requireOfficialExtension);
            }
            if (
              typeof settingsJson?.minExtensionVersion === "string" &&
              settingsJson.minExtensionVersion.trim()
            ) {
              policyMinVersion = settingsJson.minExtensionVersion.trim();
            }
          }
        } catch {}

        const extStatus = await checkExtensionInstalled(requireOfficial);
        if (!extStatus.installed || extStatus.unofficialDetected) {
          setProxyState({ status: "idle" });
          return;
        }
        if (!extStatus.version || compareSemver(extStatus.version, policyMinVersion) < 0) {
          setProxyState({ status: "idle" });
          return;
        }
        // Only send pre-switch message to extension versions that implement SWITCH_TOOL_PROXY
        if (compareSemver(extStatus.version, "2.1.8") < 0) {
          setProxyState({ status: "idle" });
          return;
        }

        const params = new URLSearchParams();
        params.set("proxyOnly", "1");
        if (extStatus.version) params.set("extVersion", extStatus.version);
        if (extStatus.id) params.set("extId", extStatus.id);
        if (extStatus.installType) params.set("installType", extStatus.installType);

        const res = await fetch(`/api/user/tools/${toolId}/access?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => null);
          setProxyState({
            status: "error",
            error: errJson?.error || "Could not load tool proxy settings.",
          });
          return;
        }

        const data = await res.json();
        if (!data?.extensionConfig) {
          setProxyState({ status: "idle" });
          return;
        }

        const switchRes = await sendSwitchProxyToExtension(extStatus, {
          toolId,
          targetUrl: data.targetUrl,
          extensionConfig: data.extensionConfig,
          forceReset,
        });

        if (switchRes?.ok) {
          setProxyState({
            status: "ready",
            proxyEnabled: Boolean(switchRes.proxyEnabled),
            proxyScope: switchRes.proxyScope,
            ip: switchRes.ip,
            loc: switchRes.loc,
            host: switchRes.host,
            port: switchRes.port,
            sameHostPortWarning: Boolean(switchRes.sameHostPortWarning),
          });
        } else {
          setProxyState({
            status: "error",
            error: switchRes?.error || "Proxy verification failed.",
            restartRequired: Boolean(switchRes?.restartRequired),
            sameHostPortWarning: Boolean(switchRes?.sameHostPortWarning),
          });
        }
      } catch (e: any) {
        setProxyState({
          status: "error",
          error: e?.message || "Failed to switch proxy.",
        });
      }
    },
    [loginMethod, sendSwitchProxyToExtension, session?.user, toolId]
  );

  // Immediately pre-switch & verify proxy when user opens the tool access page
  useEffect(() => {
    const expectsExtension = Boolean(
      loginMethod && loginMethod !== "none" && loginMethod !== "cloud"
    );
    if (!expectsExtension || !session?.user?.id) return;
    const key = `${session.user.id}:${toolId}`;
    if (preSwitchStartedRef.current === key) return;
    preSwitchStartedRef.current = key;
    void preSwitchProxy(false);
  }, [loginMethod, preSwitchProxy, session?.user?.id, toolId]);

  const isChatGptTool = toolName.toLowerCase().includes("chatgpt");

  return (
    <div className="space-y-3">
      {proxyState.status !== "idle" && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            proxyState.status === "ready" && proxyState.proxyEnabled
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : proxyState.status === "error"
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-border bg-muted/50 text-muted-foreground"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {proxyState.status === "switching" && (
              <>
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span>Switching &amp; verifying proxy for {toolName}...</span>
              </>
            )}
            {proxyState.status === "ready" && proxyState.proxyEnabled && (
              <>
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Proxy Ready
                  {proxyState.ip ? `: ${proxyState.ip}` : ""}
                  {proxyState.loc ? ` (${proxyState.loc})` : ""}
                  {proxyState.proxyScope === "tool" ? " • Dedicated" : " • Global"}
                </span>
              </>
            )}
            {proxyState.status === "ready" && !proxyState.proxyEnabled && (
              <span>
                {isChatGptTool
                  ? "Proxy Off (Direct Connection)"
                  : "Extension Ready (No Proxy Required)"}
              </span>
            )}
            {proxyState.status === "error" && (
              <>
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate" title={proxyState.error}>
                  {proxyState.error}
                </span>
              </>
            )}
          </div>
          {proxyState.status === "error" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11px] shrink-0"
              onClick={() => void preSwitchProxy(true)}
            >
              <RefreshCw className="mr-1 h-3 w-3" />
              Retry
            </Button>
          )}
        </div>
      )}
      {proxyState.status === "ready" && proxyState.sameHostPortWarning && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
          Switched proxy account on the same host:port. If Chrome keeps using the previous session credentials, restart Chrome once or assign a different host:port per account.
        </div>
      )}
      <Button
        className="w-full h-12 text-lg text-white font-semibold bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 shadow-md hover:shadow-lg transition-all duration-200 ease-in-out transform hover:-translate-y-0.5 rounded-xl flex items-center justify-center gap-2"
        disabled={loading}
        onClick={handleLaunch}
      >
        {loading ? (
          <>
            <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Launching...
          </>
        ) : (
          getButtonText()
        )}
      </Button>
    </div>
  );
}
