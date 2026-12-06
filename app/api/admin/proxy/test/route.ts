import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";

function testHttpConnectProxy({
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
}): Promise<{ ok: boolean; statusCode?: number; ip?: string; loc?: string; error?: string }> {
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
        resolve({
          ok: false,
          statusCode: res.statusCode,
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

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const scheme = body?.scheme === "https" ? "https" : "http";
    const host = String(body?.host || "").trim();
    const port = parseInt(String(body?.port || "0"), 10);
    const username = String(body?.username || "");
    const password = String(body?.password || "");

    if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) {
      return NextResponse.json({ ok: false, error: "Valid proxy host and port are required" }, { status: 400 });
    }

    const result = await testHttpConnectProxy({ scheme, host, port, username, password });
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Proxy test failed" }, { status: 500 });
  }
}
