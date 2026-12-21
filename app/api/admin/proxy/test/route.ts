import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import Setting from "@/models/Setting";
import Tool from "@/models/Tool";
import {
  proxyIdentityKey,
  sanitizeProxyPool,
  testHttpConnectProxy,
  type ProxyPoolEntry,
} from "@/lib/proxy-pool";

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();

    // Batch mode: test every enabled proxy in the pool and promote the first healthy one
    if (body?.testAll) {
      await dbConnect();
      const toolId =
        typeof body?.toolId === "string" && mongoose.Types.ObjectId.isValid(body.toolId)
          ? body.toolId
          : null;
      const setting = await Setting.findOne({});
      const toolDoc = toolId ? await Tool.findById(toolId) : null;

      if (toolId && !toolDoc) {
        return NextResponse.json({ ok: false, error: "Tool not found" }, { status: 404 });
      }
      if (!toolId && !setting) {
        return NextResponse.json({ ok: false, error: "Settings not found" }, { status: 404 });
      }

      const incomingPool: ProxyPoolEntry[] = Array.isArray(body?.pool)
        ? sanitizeProxyPool(body.pool)
        : sanitizeProxyPool(toolDoc ? (toolDoc as any).proxyPool : (setting as any).chatgptProxyPool);

      const cooldownHours = Math.max(
        1,
        Number(
          toolDoc
            ? (toolDoc as any).proxyCooldownHours || (setting as any)?.chatgptProxyCooldownHours || 6
            : (setting as any).chatgptProxyCooldownHours || 6
        )
      );
      const now = new Date();
      const results: Array<{ id: string; host: string; port: number; ok: boolean; ip?: string; loc?: string; error?: string }> = [];
      let firstWorking: ProxyPoolEntry | null = null;

      const updatedPool = await Promise.all(
        incomingPool.map(async (entry) => {
          if (!entry.enabled) {
            return entry;
          }
          const res = await testHttpConnectProxy({
            scheme: entry.scheme,
            host: entry.host,
            port: entry.port,
            username: entry.username,
            password: entry.password,
          });
          results.push({
            id: entry.id,
            host: entry.host,
            port: entry.port,
            ok: res.ok,
            ip: res.ip,
            loc: res.loc,
            error: res.error,
          });
          if (res.ok) {
            const nextEntry: ProxyPoolEntry = {
              ...entry,
              status: "healthy",
              lastError: "",
              lastIp: res.ip || "",
              lastLoc: res.loc || "",
              lastCheckedAt: now.toISOString(),
              cooldownUntil: null,
            };
            if (!firstWorking) firstWorking = nextEntry;
            return nextEntry;
          }
          const status = res.isQuotaError ? "exhausted" : "error";
          return {
            ...entry,
            status,
            lastError: res.error || "Failed",
            lastCheckedAt: now.toISOString(),
            cooldownUntil: res.isQuotaError
              ? new Date(now.getTime() + cooldownHours * 60 * 60 * 1000).toISOString()
              : new Date(now.getTime() + 15 * 60 * 1000).toISOString(),
          } satisfies ProxyPoolEntry;
        })
      );

      if (toolDoc) {
        (toolDoc as any).proxyPool = updatedPool;
        if (firstWorking) {
          const w = firstWorking as ProxyPoolEntry;
          (toolDoc as any).proxyScheme = w.scheme;
          (toolDoc as any).proxyHost = w.host;
          (toolDoc as any).proxyPort = w.port;
          (toolDoc as any).proxyUsername = w.username;
          (toolDoc as any).proxyPassword = w.password;
        }
        await toolDoc.save();
      } else if (setting) {
        (setting as any).chatgptProxyPool = updatedPool;
        if (firstWorking) {
          const w = firstWorking as ProxyPoolEntry;
          setting.chatgptProxyScheme = w.scheme;
          setting.chatgptProxyHost = w.host;
          setting.chatgptProxyPort = w.port;
          setting.chatgptProxyUsername = w.username;
          setting.chatgptProxyPassword = w.password;
        }
        setting.updatedAt = now;
        await setting.save();
      }

      return NextResponse.json({
        ok: Boolean(firstWorking),
        activeProxy: firstWorking,
        pool: updatedPool,
        results,
        error: firstWorking ? undefined : "No working proxies found in pool",
      });
    }

    const scheme = body?.scheme === "https" ? "https" : "http";
    const host = String(body?.host || "").trim();
    const port = parseInt(String(body?.port || "0"), 10);
    const username = String(body?.username || "");
    const password = String(body?.password || "");

    if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) {
      return NextResponse.json({ ok: false, error: "Valid proxy host and port are required" }, { status: 400 });
    }

    const result = await testHttpConnectProxy({ scheme, host, port, username, password });

    // Optionally persist status back to matching pool item if requested
    if (body?.persistStatus) {
      await dbConnect();
      const toolId =
        typeof body?.toolId === "string" && mongoose.Types.ObjectId.isValid(body.toolId)
          ? body.toolId
          : null;
      const targetKey = proxyIdentityKey({ scheme, host, port, username });
      const now = new Date();
      if (toolId) {
        const toolDoc = await Tool.findById(toolId);
        if (toolDoc && Array.isArray((toolDoc as any).proxyPool)) {
          const cooldownHours = Math.max(1, Number((toolDoc as any).proxyCooldownHours || 6));
          (toolDoc as any).proxyPool = sanitizeProxyPool((toolDoc as any).proxyPool).map((p) => {
            if (proxyIdentityKey(p) !== targetKey) return p;
            return {
              ...p,
              status: result.ok ? "healthy" : result.isQuotaError ? "exhausted" : "error",
              lastError: result.ok ? "" : result.error || "Failed",
              lastIp: result.ok ? result.ip || "" : p.lastIp || "",
              lastLoc: result.ok ? result.loc || "" : p.lastLoc || "",
              lastCheckedAt: now.toISOString(),
              cooldownUntil: result.ok
                ? null
                : new Date(
                    now.getTime() + (result.isQuotaError ? cooldownHours * 60 : 15) * 60 * 1000
                  ).toISOString(),
            };
          });
          await toolDoc.save();
        }
      } else {
        const setting = await Setting.findOne({});
        if (setting && Array.isArray((setting as any).chatgptProxyPool)) {
          const cooldownHours = Math.max(1, Number((setting as any).chatgptProxyCooldownHours || 6));
          (setting as any).chatgptProxyPool = sanitizeProxyPool((setting as any).chatgptProxyPool).map((p) => {
            if (proxyIdentityKey(p) !== targetKey) return p;
            return {
              ...p,
              status: result.ok ? "healthy" : result.isQuotaError ? "exhausted" : "error",
              lastError: result.ok ? "" : result.error || "Failed",
              lastIp: result.ok ? result.ip || "" : p.lastIp || "",
              lastLoc: result.ok ? result.loc || "" : p.lastLoc || "",
              lastCheckedAt: now.toISOString(),
              cooldownUntil: result.ok
                ? null
                : new Date(
                    now.getTime() + (result.isQuotaError ? cooldownHours * 60 : 15) * 60 * 1000
                  ).toISOString(),
            };
          });
          await setting.save();
        }
      }
    }

    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Proxy test failed" }, { status: 500 });
  }
}
