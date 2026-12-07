"use client";

import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ShieldAlert, LogOut, AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { handleSecureLogout } from "@/lib/client-utils";

export function SessionListener() {
  const { data: session } = useSession();
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [lockedUntilDate, setLockedUntilDate] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<string | null>(null);

  const [revokedSession, setRevokedSession] = useState(false);
  const [revokedCountdown, setRevokedCountdown] = useState(10);
  const [vpnWarningNames, setVpnWarningNames] = useState<string[]>([]);
  const [proxyHijacked, setProxyHijacked] = useState(false);
  const [vpnDismissed, setVpnDismissed] = useState(false);

  useEffect(() => {
    if ((session as any)?.error === "SessionRevoked") {
      // 1. Immediately tell extension to purge cookies & reload tool tabs
      try {
        window.postMessage({ type: "UDDOKTABD_LOGOUT" }, "*");
      } catch (_) {}
      
      // 2. Show the security warning modal
      setRevokedSession(true);
    } else if ((session as any)?.error === "AccountLocked") {
      setLockedReason((session as any).lockReason || "unusual activity");
      if ((session as any).lockedUntil) {
        setLockedUntilDate(new Date((session as any).lockedUntil));
      }
    }

    if (session?.user && (session.user as any).id) {
      window.postMessage({ type: "UDDOKTABD_REGISTER_USER", userId: (session.user as any).id }, "*");
      try {
        if ((window as any).chrome?.runtime?.sendMessage) {
          (window as any).chrome.runtime.sendMessage(
            "naolbfdgjgfehcjeojagkoipnbokgjni",
            { type: "REGISTER_USER_ID", userId: (session.user as any).id, origin: window.location.origin },
            () => {
              void (window as any).chrome?.runtime?.lastError;
            }
          );
        }
      } catch {}
    }
  }, [session]);

  // Listen for VPN / Proxy conflict warnings reported by the extension
  useEffect(() => {
    const applyWarnings = (vpnWarnings: any) => {
      const names = Array.isArray(vpnWarnings?.vpnExtensions)
        ? vpnWarnings.vpnExtensions.map((v: any) => v?.name).filter(Boolean)
        : [];
      const hijacked = Boolean(vpnWarnings?.proxyHijacked);
      if (names.length > 0 || hijacked) {
        setVpnWarningNames(names);
        setProxyHijacked(hijacked);
      } else {
        setVpnWarningNames([]);
        setProxyHijacked(false);
      }
    };

    const handler = (event: MessageEvent) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === "UDDOKTABD_EXTENSION_READY" && event.data.vpnWarnings) {
        applyWarnings(event.data.vpnWarnings);
      }
    };

    window.addEventListener("message", handler);
    window.postMessage({ type: "UDDOKTABD_EXTENSION_PING", requestId: `sl-${Date.now()}` }, "*");

    try {
      if ((window as any).chrome?.runtime?.sendMessage) {
        (window as any).chrome.runtime.sendMessage(
          "naolbfdgjgfehcjeojagkoipnbokgjni",
          { type: "PING" },
          (res: any) => {
            if (!(window as any).chrome?.runtime?.lastError && res?.vpnWarnings) {
              applyWarnings(res.vpnWarnings);
            }
          }
        );
      }
    } catch {}

    return () => window.removeEventListener("message", handler);
  }, []);

  // Countdown timer for session revoked modal
  useEffect(() => {
    if (!revokedSession) return;
    
    if (revokedCountdown <= 0) {
      handleSecureLogout("/login?error=SessionRevoked");
      return;
    }

    const timer = setTimeout(() => {
      setRevokedCountdown((prev) => prev - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [revokedSession, revokedCountdown]);

  useEffect(() => {
    if (!lockedUntilDate) return;

    const updateTimer = () => {
      const now = new Date().getTime();
      const target = lockedUntilDate.getTime();
      const diff = target - now;

      if (diff <= 0) {
        setTimeLeft("You can try logging in now!");
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((diff % (1000 * 60)) / 1000);

      let timeStr = "";
      if (days > 0) timeStr += `${days}d `;
      if (hours > 0) timeStr += `${hours}h `;
      if (mins > 0) timeStr += `${mins}m `;
      timeStr += `${secs}s remaining`;

      setTimeLeft(timeStr);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [lockedUntilDate]);

  if (revokedSession) {
    return (
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/95 backdrop-blur-sm p-4">
        <div className="max-w-md w-full bg-card border-2 border-destructive/50 rounded-xl p-8 shadow-2xl flex flex-col items-center text-center animate-in fade-in zoom-in duration-300">
          <div className="w-16 h-16 bg-destructive/10 rounded-full flex items-center justify-center mb-6">
            <ShieldAlert className="w-8 h-8 text-destructive" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground mb-2">
            Session Revoked
          </h2>
          <p className="text-muted-foreground mb-4 leading-relaxed">
            Your UddoktaBD account was just logged into from another device or browser.
          </p>
          <div className="bg-destructive/10 border border-destructive/20 text-destructive text-sm p-3 rounded-lg w-full mb-6 font-medium">
            To enforce our single-device policy, this session has been revoked and all active tool sessions have been closed.
          </div>
          
          <p className="text-xs text-muted-foreground mb-6">
            Auto-redirecting to login in <span className="font-bold text-destructive tabular-nums">{revokedCountdown}s</span>...
          </p>

          <Button 
            variant="destructive" 
            size="lg" 
            className="w-full gap-2"
            onClick={() => handleSecureLogout("/login?error=SessionRevoked")}
          >
            <LogOut className="w-4 h-4" />
            Sign In Again
          </Button>
        </div>
      </div>
    );
  }

  if (lockedReason) {
    return (
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/95 backdrop-blur-sm p-4">
        <div className="max-w-md w-full bg-destructive/10 border-2 border-destructive rounded-xl p-8 shadow-2xl flex flex-col items-center text-center animate-in fade-in zoom-in duration-300">
          <div className="w-16 h-16 bg-destructive/20 rounded-full flex items-center justify-center mb-6">
            <ShieldAlert className="w-8 h-8 text-destructive" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground mb-2">
            Security Lockout
          </h2>
          <p className="text-muted-foreground mb-6 leading-relaxed">
            Your account has been temporarily locked by our security system due to the following reason:
          </p>
          <div className="bg-background/80 border border-border w-full p-4 rounded-lg text-sm font-mono text-destructive mb-6">
            {lockedReason}
          </div>
          
          {timeLeft && (
            <p className="text-sm font-medium text-foreground mb-6">
              You can try again in: <br/>
              <span className="text-destructive font-bold text-lg tabular-nums">{timeLeft}</span>
            </p>
          )}

          <p className="text-xs text-muted-foreground mb-8">
            Make sure to log out of other devices or uninstall prohibited extensions before trying again, or contact an Admin.
          </p>

          <Button 
            variant="default" 
            size="lg" 
            className="w-full gap-2"
            onClick={() => handleSecureLogout("/login")}
          >
            <LogOut className="w-4 h-4" />
            Back to Login
          </Button>
        </div>
      </div>
    );
  }

  if (!vpnDismissed && (vpnWarningNames.length > 0 || proxyHijacked)) {
    return (
      <div className="fixed bottom-4 right-4 z-[9990] max-w-md rounded-xl border border-amber-500/50 bg-amber-950/95 text-amber-50 p-4 shadow-2xl backdrop-blur">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 text-xs leading-relaxed">
            <div className="font-semibold text-sm text-amber-200 mb-1">
              VPN / Proxy Extension Detected
            </div>
            <p className="text-amber-100/90">
              {vpnWarningNames.length > 0
                ? `Detected: ${vpnWarningNames.join(", ")}. Please disable or uninstall VPN/proxy extensions to avoid ChatGPT session logouts and proxy conflicts.`
                : "Another browser extension is controlling your proxy settings. Please disable or uninstall it to avoid session issues."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss VPN warning"
            onClick={() => setVpnDismissed(true)}
            className="text-amber-300 hover:text-white p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
