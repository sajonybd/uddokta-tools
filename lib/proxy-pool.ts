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

export interface NormalizedProxySource {
  enabled: boolean;
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
  pool: ProxyPoolEntry[];
  cooldownHours: number;
}

export function extractProxySourceFromSetting(setting: any): NormalizedProxySource {
  const port = parseInt(String(setting?.chatgptProxyPort || "0"), 10);
  return {
    enabled: Boolean(setting?.chatgptProxyEnabled),
    scheme: setting?.chatgptProxyScheme === "https" ? "https" : "http",
    host: typeof setting?.chatgptProxyHost === "string" ? setting.chatgptProxyHost.trim() : "",
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 0,
    username: typeof setting?.chatgptProxyUsername === "string" ? setting.chatgptProxyUsername : "",
    password: typeof setting?.chatgptProxyPassword === "string" ? setting.chatgptProxyPassword : "",
    pool: sanitizeProxyPool(setting?.chatgptProxyPool),
    cooldownHours: Math.max(1, Number(setting?.chatgptProxyCooldownHours || 6)),
  };
}

export function extractProxySourceFromTool(tool: any, fallbackCooldownHours = 6): NormalizedProxySource {
  const port = parseInt(String(tool?.proxyPort || "0"), 10);
  return {
    enabled: tool?.proxyEnabled !== false,
    scheme: tool?.proxyScheme === "https" ? "https" : "http",
    host: typeof tool?.proxyHost === "string" ? tool.proxyHost.trim() : "",
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : 0,
    username: typeof tool?.proxyUsername === "string" ? tool.proxyUsername : "",
    password: typeof tool?.proxyPassword === "string" ? tool.proxyPassword : "",
    pool: sanitizeProxyPool(tool?.proxyPool),
    cooldownHours: Math.max(1, Number(tool?.proxyCooldownHours || fallbackCooldownHours || 6)),
  };
}

export function buildPoolWithPrimary(source: NormalizedProxySource): ProxyPoolEntry[] {
  let pool = sanitizeProxyPool(source.pool);
  if (source.host && source.port > 0 && source.port <= 65535) {
    const primaryKey = proxyIdentityKey({
      scheme: source.scheme,
      host: source.host,
      port: source.port,
      username: source.username,
    });
    if (!pool.some((p) => proxyIdentityKey(p) === primaryKey)) {
      pool = sanitizeProxyPool([
        {
          id: "primary",
          label: "Primary",
          scheme: source.scheme,
          host: source.host,
          port: source.port,
          username: source.username,
          password: source.password,
          enabled: true,
          status: "unknown",
        },
        ...pool,
      ]);
    }
  }
  return pool;
}

export function getEffectiveProxyCandidatesFromSource(source: NormalizedProxySource): ProxyPoolEntry[] {
  const nowMs = Date.now();
  const combined = buildPoolWithPrimary(source);

  const enabled = combined.filter((p) => p.enabled);
  const available = enabled.filter((p) => !isProxyOnCooldown(p, nowMs));
  const cooledDown = enabled.filter((p) => isProxyOnCooldown(p, nowMs));

  const primaryKey =
    source.host && source.port > 0 && source.port <= 65535
      ? proxyIdentityKey({
          scheme: source.scheme,
          host: source.host,
          port: source.port,
          username: source.username,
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

export function getEffectiveProxyCandidates(setting: any): ProxyPoolEntry[] {
  return getEffectiveProxyCandidatesFromSource(extractProxySourceFromSetting(setting));
}

export async function verifyAndRotateProxyPool({
  source,
  failedKey,
  clientError,
  timeoutMs = 5000,
  forceRotate = false,
}: {
  source: NormalizedProxySource;
  failedKey?: string;
  clientError?: string;
  timeoutMs?: number;
  forceRotate?: boolean;
}): Promise<{
  verifiedFailed: boolean;
  rotated: boolean;
  pool: ProxyPoolEntry[];
  promoted: ProxyPoolEntry | null;
  activeResult: ProxyTestResult | null;
}> {
  let pool = buildPoolWithPrimary(source);
  const targetKey =
    failedKey ||
    (source.host && source.port > 0
      ? proxyIdentityKey({
          scheme: source.scheme,
          host: source.host,
          port: source.port,
          username: source.username,
        })
      : "");

  const targetEntry = pool.find((p) => proxyIdentityKey(p) === targetKey);
  if (!targetEntry) {
    return { verifiedFailed: false, rotated: false, pool, promoted: null, activeResult: null };
  }

  const now = new Date();
  const verifyFailed = await testHttpConnectProxy({
    scheme: targetEntry.scheme,
    host: targetEntry.host,
    port: targetEntry.port,
    username: targetEntry.username,
    password: targetEntry.password,
    timeoutMs,
  });

  if (verifyFailed.ok && !forceRotate) {
    pool = pool.map((p) =>
      proxyIdentityKey(p) === targetKey
        ? {
            ...p,
            status: "healthy",
            lastError: "",
            lastIp: verifyFailed.ip || p.lastIp || "",
            lastLoc: verifyFailed.loc || p.lastLoc || "",
            lastCheckedAt: now.toISOString(),
            cooldownUntil: null,
          }
        : p
    );
    return { verifiedFailed: false, rotated: false, pool, promoted: null, activeResult: verifyFailed };
  }

  if (verifyFailed.ok) {
    return { verifiedFailed: false, rotated: false, pool, promoted: null, activeResult: verifyFailed };
  }

  const cooldownMs = verifyFailed.isQuotaError
    ? source.cooldownHours * 60 * 60 * 1000
    : 15 * 60 * 1000;

  pool = pool.map((p) =>
    proxyIdentityKey(p) === targetKey
      ? {
          ...p,
          status: verifyFailed.isQuotaError ? "exhausted" : "error",
          lastError: verifyFailed.error || String(clientError || "Failed"),
          lastCheckedAt: now.toISOString(),
          cooldownUntil: new Date(now.getTime() + cooldownMs).toISOString(),
        }
      : p
  );

  // Prefer enabled non-cooled candidates first; if all are on cooldown, retry cooled ones too
  const othersEnabled = pool.filter((p) => p.enabled && proxyIdentityKey(p) !== targetKey);
  const nonCooled = othersEnabled.filter((p) => !isProxyOnCooldown(p, now.getTime()));
  const cooled = othersEnabled.filter((p) => isProxyOnCooldown(p, now.getTime()));
  const candidatesToCheck = (nonCooled.length > 0 ? nonCooled : cooled).slice(0, 10);

  let promoted: ProxyPoolEntry | null = null;
  if (candidatesToCheck.length > 0) {
    const checkResults = await Promise.all(
      candidatesToCheck.map(async (candidate) => ({
        key: proxyIdentityKey(candidate),
        candidate,
        res: await testHttpConnectProxy({
          scheme: candidate.scheme,
          host: candidate.host,
          port: candidate.port,
          username: candidate.username,
          password: candidate.password,
          timeoutMs,
        }),
      }))
    );

    const resultMap = new Map(checkResults.map((r) => [r.key, r.res]));
    const firstOk = checkResults.find((r) => r.res.ok);

    pool = pool.map((p) => {
      const k = proxyIdentityKey(p);
      const r = resultMap.get(k);
      if (!r) return p;
      if (r.ok) {
        const nextEntry: ProxyPoolEntry = {
          ...p,
          status: "healthy",
          lastError: "",
          lastIp: r.ip || "",
          lastLoc: r.loc || "",
          lastCheckedAt: now.toISOString(),
          cooldownUntil: null,
        };
        if (firstOk && k === firstOk.key) {
          promoted = nextEntry;
        }
        return nextEntry;
      }
      return {
        ...p,
        status: r.isQuotaError ? "exhausted" : "error",
        lastError: r.error || "Failed",
        lastCheckedAt: now.toISOString(),
        cooldownUntil: new Date(
          now.getTime() + (r.isQuotaError ? source.cooldownHours * 60 : 15) * 60 * 1000
        ).toISOString(),
      };
    });
  }

  return {
    verifiedFailed: true,
    rotated: Boolean(promoted),
    pool,
    promoted,
    activeResult: verifyFailed,
  };
}

export function testHttpConnectProxy({
  scheme,
  host,
  port,
  username,
  password,
  timeoutMs = 10000,
}: {
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
  timeoutMs?: number;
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
      timeout: timeoutMs,
    });

    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: `Proxy connection timed out after ${Math.round(timeoutMs / 1000)}s` });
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
              timeout: timeoutMs,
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
