import { NextResponse } from "next/server";
import crypto from "node:crypto";
import dbConnect from "@/lib/mongodb";
import Setting from "@/models/Setting";
import { testHttpConnectProxy } from "@/lib/proxy-pool";

function parseSingleProxy(input: unknown): {
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
} | null {
  if (!input) return null;
  if (typeof input === "object") {
    const rec = input as Record<string, any>;
    const host = String(rec.host || "").trim();
    const port = parseInt(String(rec.port || "0"), 10);
    if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) return null;
    return {
      scheme: rec.scheme === "https" ? "https" : "http",
      host,
      port,
      username: String(rec.username || ""),
      password: String(rec.password || ""),
    };
  }

  const line = String(input).trim();
  if (!line) return null;

  let scheme: "http" | "https" = "http";
  let host = "";
  let port = 0;
  let username = "";
  let password = "";

  if (/^https?:\/\//i.test(line)) {
    try {
      const u = new URL(line);
      scheme = u.protocol === "https:" ? "https" : "http";
      host = u.hostname;
      port = parseInt(u.port || "0", 10);
      username = decodeURIComponent(u.username || "");
      password = decodeURIComponent(u.password || "");
    } catch {
      return null;
    }
  } else if (line.includes("@")) {
    const [left, right] = line.split("@");
    const leftParts = left.split(":");
    const rightParts = right.split(":");
    if (/^\d+$/.test(rightParts[1] || "")) {
      username = leftParts[0] || "";
      password = leftParts.slice(1).join(":");
      host = rightParts[0] || "";
      port = parseInt(rightParts[1] || "0", 10);
    } else {
      host = leftParts[0] || "";
      port = parseInt(leftParts[1] || "0", 10);
      username = rightParts[0] || "";
      password = rightParts.slice(1).join(":");
    }
  } else {
    const parts = line.split(":");
    if (parts.length >= 2) {
      host = parts[0].trim();
      port = parseInt(parts[1].trim(), 10);
      username = (parts[2] || "").trim();
      password = parts.slice(3).join(":").trim();
    }
  }

  if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) return null;
  return { scheme, host, port, username, password };
}

function formatStatusText(res: Awaited<ReturnType<typeof testHttpConnectProxy>>): string {
  if (res.ok) {
    return `OK (${res.ip || "Connected"}${res.loc ? ` - ${res.loc}` : ""})`;
  }
  if (res.statusCode === 402) return "HTTP 402 (Quota Finished)";
  if (res.statusCode === 407) return "Auth Failed (407)";
  if (res.statusCode) return `HTTP ${res.statusCode}`;
  return res.error || "Connection Failed";
}

function keysMatch(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const providedKey = String(body?.key || req.headers.get("x-proxy-sheet-key") || "").trim();

    await dbConnect();
    const setting = (await Setting.findOne({}).select("proxySheetApiKey").lean()) as any;
    const expectedKey = String(setting?.proxySheetApiKey || "").trim();

    if (!expectedKey || !keysMatch(expectedKey, providedKey)) {
      return NextResponse.json({ ok: false, error: "Invalid sheet API key" }, { status: 401 });
    }

    if (Array.isArray(body?.proxies)) {
      const batch = body.proxies.slice(0, 25);
      const results = await Promise.all(
        batch.map(async (raw: unknown) => {
          const parsed = parseSingleProxy(raw);
          if (!parsed) {
            return { ok: false, statusText: "Invalid proxy format", error: "Invalid proxy format" };
          }
          const res = await testHttpConnectProxy(parsed);
          return { ...res, statusText: formatStatusText(res) };
        })
      );
      return NextResponse.json({ ok: true, results });
    }

    const parsed = parseSingleProxy(body?.proxy ?? body);
    if (!parsed) {
      return NextResponse.json(
        { ok: false, statusText: "Invalid proxy format", error: "Invalid proxy format" },
        { status: 400 }
      );
    }

    const res = await testHttpConnectProxy(parsed);
    return NextResponse.json({
      ...res,
      statusText: formatStatusText(res),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, statusText: "Server Error", error: error?.message || "Failed" },
      { status: 500 }
    );
  }
}
