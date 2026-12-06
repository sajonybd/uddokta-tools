"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface ToolAccessLauncherProps {
  toolId: string;
  toolName: string;
  loginMethod?: string;
}

type AccessResponse = {
  targetUrl: string;
  loginMethod: "none" | "cookies" | "localstorage" | "indexeddb" | "cloud";
  minExtensionVersion?: string;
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

export function ToolAccessLauncher({ toolId, toolName, loginMethod }: ToolAccessLauncherProps) {
  const [loading, setLoading] = useState(false);
  const { data: session } = useSession();

  // Send the userId to the extension so it can bind the device ledger and security logs
  useEffect(() => {
    if (session?.user?.id) {
      window.postMessage({ type: "UDDOKTABD_REGISTER_USER", userId: session.user.id }, "*");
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

  async function waitForExtensionReady(timeoutMs: number): Promise<{ installed: boolean; version: string | null }> {
    const requestId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    return await new Promise<{ installed: boolean; version: string | null }>((resolve) => {
      const timeout = window.setTimeout(() => {
        window.removeEventListener("message", handler as EventListener);
        resolve({ installed: false, version: null });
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
          });
        }
      };

      window.addEventListener("message", handler as EventListener);
      window.postMessage({ type: "SEO_TOOL_EXTENSION_PING", requestId }, "*");
      window.postMessage({ type: "UDDOKTABD_EXTENSION_PING", requestId }, "*");
    });
  }

  async function checkExtensionInstalled(): Promise<{ installed: boolean; version: string | null }> {
    if (typeof window === "undefined") return { installed: false, version: null };

    return new Promise((resolve) => {
      if (window.chrome && window.chrome.runtime && window.chrome.runtime.sendMessage) {
        try {
          window.chrome.runtime.sendMessage(
            OFFICIAL_EXTENSION_ID,
            { type: "PING" },
            (response: any) => {
              if (window.chrome?.runtime?.lastError) {
                waitForExtensionReady(EXTENSION_READY_TIMEOUT_MS).then(resolve);
              } else if (response && response.type === "PONG" && typeof response.version === "string") {
                resolve({ installed: true, version: response.version });
              } else {
                waitForExtensionReady(EXTENSION_READY_TIMEOUT_MS).then(resolve);
              }
            }
          );
          return;
        } catch (e) {
          // fall through
        }
      }

      waitForExtensionReady(EXTENSION_READY_TIMEOUT_MS).then(resolve);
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

  async function handleLaunch() {
    try {
      setLoading(true);

      const expectsExtension =
        Boolean(loginMethod && loginMethod !== "none" && loginMethod !== "cloud");

      let extStatus: { installed: boolean; version: string | null } = { installed: false, version: null };
      if (expectsExtension) {
        extStatus = await checkExtensionInstalled();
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
        if (!extStatus.version || compareSemver(extStatus.version, DEFAULT_MIN_EXTENSION_VERSION) < 0) {
          showOutdatedExtensionToast(extStatus.version, DEFAULT_MIN_EXTENSION_VERSION);
          return;
        }
      }

      const accessQuery = extStatus.version
        ? `?extVersion=${encodeURIComponent(extStatus.version)}`
        : "";
      const res = await fetch(`/api/user/tools/${toolId}/access${accessQuery}`, { cache: "no-store" });
      const payload = await res.json();

      if (!res.ok) {
        if (payload?.code === "EXTENSION_OUTDATED") {
          showOutdatedExtensionToast(extStatus.version, payload?.minExtensionVersion || DEFAULT_MIN_EXTENSION_VERSION);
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

      if (!extStatus.installed) {
        extStatus = await checkExtensionInstalled();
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

      const requiredMinVersion = access.minExtensionVersion || DEFAULT_MIN_EXTENSION_VERSION;
      if (!extStatus.version || compareSemver(extStatus.version, requiredMinVersion) < 0) {
        showOutdatedExtensionToast(extStatus.version, requiredMinVersion);
        return;
      }

      const requestId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;

      const extensionResult = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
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

  return (
    <div className="space-y-3">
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
