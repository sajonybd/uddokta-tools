import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import Tool from "@/models/Tool";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

import { sanitizeProxyPool } from "@/lib/proxy-pool";

export async function GET(req: Request) {
  await dbConnect();
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  const isAdmin = user?.role === 'admin';

  let query: any = { status: { $ne: 'inactive' } }; // Default: show everything except inactive

  if (!isAdmin) {
    query.visibility = 'public';
    query.status = { $in: ['active', 'maintenance', 'down', 'stock_out'] };
  }

  try {
    const toolQuery = Tool.find(query);
    if (!isAdmin) {
      toolQuery.select("-loginData -proxyUsername -proxyPassword -proxyPool");
    }
    const tools = await toolQuery.sort({ position: 1, createdAt: -1 });
    return NextResponse.json(tools);
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch tools" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  
  if (user?.role !== 'admin') {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await dbConnect();
  try {
    const body = await req.json();
    if (typeof body.proxyPort !== "undefined") {
      const p = parseInt(String(body.proxyPort), 10);
      body.proxyPort = Number.isFinite(p) && p > 0 && p <= 65535 ? p : 0;
    }
    if (typeof body.proxyHost === "string") body.proxyHost = body.proxyHost.trim();
    if (typeof body.proxyScheme === "string") body.proxyScheme = body.proxyScheme === "https" ? "https" : "http";
    if (Array.isArray(body.proxyPool)) body.proxyPool = sanitizeProxyPool(body.proxyPool);
    if (typeof body.proxyCooldownHours !== "undefined") {
      const cd = Number(body.proxyCooldownHours);
      body.proxyCooldownHours = Number.isFinite(cd) && cd >= 1 && cd <= 72 ? Math.round(cd) : 6;
    }
    if (typeof body.extensionUserAgent === "string") {
      body.extensionUserAgent = body.extensionUserAgent.trim();
    }
    const tool = await Tool.create(body);
    return NextResponse.json(tool, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to create tool" }, { status: 500 });
  }
}
