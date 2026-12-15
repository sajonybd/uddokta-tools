import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import crypto from "node:crypto";

export interface ProxyPoolEntry {
  id: string;
  label?: string;
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
  enabled: boolean;
  status: "healthy" | "exhausted" | "error" | "unknown";
  lastError?: string;
  lastIp?: string;
  lastLoc?: string;
  lastCheckedAt?: string | null;
  cooldownUntil?: string | null;
}

export interface ProxyTestResult {
  ok: boolean;
  statusCode?: number;
  ip?: string;
  loc?: string;
  error?: string;
  isQuotaError?: boolean;
}

export function proxyIdentityKey(p: {
  scheme?: string;
  host?: string;
  port?: number | string;
  username?: string;
}): string {
  const scheme = p?.scheme === "https" ? "https" : "http";
  const host = String(p?.host || "").trim().toLowerCase();
  const port = parseInt(String(p?.port || "0"), 10) || 0;
  const username = String(p?.username || "").trim();
  return `${scheme}://${host}:${port}|${username}`;
}

export function sanitizeProxyPool(rawPool: unknown): ProxyPoolEntry[] {
  if (!Array.isArray(rawPool)) return [];
  const seen = new Set<string>();
  const result: ProxyPoolEntry[] = [];

  for (const item of rawPool) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, any>;
    const scheme = rec.scheme === "https" ? "https" : "http";
    const host = String(rec.host || "")
      .trim()
      .replace(/[^a-zA-Z0-9.\-:[\]]/g, "");
    const port = parseInt(String(rec.port || "0"), 10);
    if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) continue;

    const username = String(rec.username || "");
    const password = String(rec.password || "");
    const key = proxyIdentityKey({ scheme, host, port, username });
    if (seen.has(key)) continue;
    seen.add(key);

    const status =
      rec.status === "healthy" || rec.status === "exhausted" || rec.status === "error"
        ? rec.status
        : "unknown";

    result.push({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : crypto.randomUUID(),
      label: typeof rec.label === "string" ? rec.label.trim().slice(0, 60) : "",
      scheme,
      host,
      port,
      username,
      password,
      enabled: rec.enabled !== false,
      status,
      lastError: typeof rec.lastError === "string" ? rec.lastError.slice(0, 200) : "",
      lastIp: typeof rec.lastIp === "string" ? rec.lastIp.slice(0, 64) : "",
      lastLoc: typeof rec.lastLoc === "string" ? rec.lastLoc.slice(0, 16) : "",
      lastCheckedAt: rec.lastCheckedAt ? new Date(rec.lastCheckedAt).toISOString() : null,
      cooldownUntil: rec.cooldownUntil ? new Date(rec.cooldownUntil).toISOString() : null,
    });
  }

  return result;
}

export function isProxyOnCooldown(entry: Pick<ProxyPoolEntry, "cooldownUntil" | "status">, nowMs = Date.now()): boolean {
  if (!entry.cooldownUntil) return false;
  const cd = new Date(entry.cooldownUntil).getTime();
  return Number.isFinite(cd) && cd > nowMs;
}

export function getEffectiveProxyCandidates(setting: any): ProxyPoolEntry[] {
  const nowMs = Date.now();
  const pool = sanitizeProxyPool(setting?.chatgptProxyPool);
  const seen = new Set(pool.map((p) => proxyIdentityKey(p)));

  const primaryHost = typeof setting?.chatgptProxyHost === "string" ? setting.chatgptProxyHost.trim() : "";
  const primaryPort = parseInt(String(setting?.chatgptProxyPort || "0"), 10);
  const combined = [...pool];

  if (primaryHost && Number.isFinite(primaryPort) && primaryPort > 0 && primaryPort <= 65535) {
    const primary: ProxyPoolEntry = {
      id: "primary",
      label: "Primary",
      scheme: setting?.chatgptProxyScheme === "https" ? "https" : "http",
      host: primaryHost,
      port: primaryPort,
      username: typeof setting?.chatgptProxyUsername === "string" ? setting.chatgptProxyUsername : "",
      password: typeof setting?.chatgptProxyPassword === "string" ? setting.chatgptProxyPassword : "",
      enabled: true,
      status: "unknown",
      lastError: "",
      lastIp: "",
      lastLoc: "",
      lastCheckedAt: null,
      cooldownUntil: null,
    };
    const pKey = proxyIdentityKey(primary);
    if (!seen.has(pKey)) {
      combined.unshift(primary);
    }
  }

  const enabled = combined.filter((p) => p.enabled);
  const available = enabled.filter((p) => !isProxyOnCooldown(p, nowMs));
  const cooledDown = enabled.filter((p) => isProxyOnCooldown(p, nowMs));

  const primaryKey =
    primaryHost && Number.isFinite(primaryPort) && primaryPort > 0 && primaryPort <= 65535
      ? proxyIdentityKey({
          scheme: setting?.chatgptProxyScheme === "https" ? "https" : "http",
          host: primaryHost,
          port: primaryPort,
          username: typeof setting?.chatgptProxyUsername === "string" ? setting.chatgptProxyUsername : "",
        })
      : "";

  const rank = (p: ProxyPoolEntry) => {
    if (primaryKey && proxyIdentityKey(p) === primaryKey && p.status !== "exhausted" && p.status !== "error") {
      return -1;
    }
    if (p.status === "healthy") return 0;
    if (p.status === "unknown") return 1;
    if (p.status === "error") return 2;
    return 3;
  };

  available.sort((a, b) => rank(a) - rank(b));
  return [...available, ...cooledDown];
}

export function testHttpConnectProxy({
  scheme,
  host,
  port,
  username,
  password,
}: {
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
}): Promise<ProxyTestResult> {
  return new Promise((resolve) => {
    const authHeader =
      username || password
        ? `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`
        : null;

    const connectHeaders: Record<string, string> = {
      Host: "chatgpt.com:443",
    };
    if (authHeader) {
      connectHeaders["Proxy-Authorization"] = authHeader;
    }

    const requestFn = scheme === "https" ? https.request : http.request;
    const req = requestFn({
      host,
      port,
      method: "CONNECT",
      path: "chatgpt.com:443",
      headers: connectHeaders,
      timeout: 10000,
    });

    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: "Proxy connection timed out after 10s" });
    });

    req.on("error", (err: any) => {
      resolve({ ok: false, error: err?.message || "Failed to connect to proxy" });
    });

    req.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        if (res.statusCode === 407) {
          resolve({ ok: false, statusCode: 407, error: "Proxy authentication failed (407)" });
          return;
        }
        const isQuotaError = res.statusCode === 402 || res.statusCode === 429;
        resolve({
          ok: false,
          statusCode: res.statusCode,
          isQuotaError,
          error: `Proxy rejected CONNECT tunnel with HTTP ${res.statusCode}`,
        });
        return;
      }

      const tlsSocket = tls.connect(
        {
          socket,
          servername: "chatgpt.com",
        },
        () => {
          const traceReq = https.request(
            {
              hostname: "chatgpt.com",
              path: "/cdn-cgi/trace",
              method: "GET",
              createConnection: () => tlsSocket,
              headers: {
                Host: "chatgpt.com",
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
              },
              timeout: 10000,
            },
            (traceRes) => {
              let body = "";
              traceRes.on("data", (chunk) => {
                body += chunk.toString();
              });
              traceRes.on("end", () => {
                tlsSocket.destroy();
                const ipMatch = body.match(/^ip=(.+)$/m);
                const locMatch = body.match(/^loc=(.+)$/m);
                if (ipMatch) {
                  resolve({
                    ok: true,
                    statusCode: traceRes.statusCode,
                    ip: ipMatch[1].trim(),
                    loc: locMatch?.[1]?.trim() || "",
                  });
                } else {
                  resolve({
                    ok: traceRes.statusCode ? traceRes.statusCode < 500 : true,
                    statusCode: traceRes.statusCode,
                    ip: "Connected",
                  });
                }
              });
            }
          );

          traceReq.on("error", (err: any) => {
            tlsSocket.destroy();
            resolve({ ok: false, error: err?.message || "Tunnel TLS request failed" });
          });

          traceReq.end();
        }
      );

      tlsSocket.on("error", (err: any) => {
        socket.destroy();
        resolve({ ok: false, error: err?.message || "TLS handshake failed through proxy" });
      });
    });

    req.end();
  });
}
