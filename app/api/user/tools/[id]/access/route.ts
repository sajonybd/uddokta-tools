import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import Tool from "@/models/Tool";
import Package from "@/models/Package";
import Subscription from "@/models/Subscription";
import User from "@/models/User";
import { OFFICIAL_EXTENSION_ID, compareSemver, getExtensionConfigForUser } from "@/lib/extension-config";

export const dynamic = "force-dynamic";

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = await props.params;
  const toolId = params.id;
  const user = session.user as any;

  await dbConnect();

  const dbUser = await User.findById(user.id || user._id);
  if (dbUser?.isLocked && dbUser.lockedUntil && dbUser.lockedUntil > new Date() && dbUser.role !== 'admin') {
    return NextResponse.json({ error: "Your account is temporarily locked due to a security violation." }, { status: 403 });
  }


  const tool = await Tool.findById(toolId);
  if (!tool) {
    return NextResponse.json({ error: "Tool not found" }, { status: 404 });
  }

  if (tool.status !== "active" && user.role !== "admin") {
    return NextResponse.json({ error: "Tool is currently unavailable" }, { status: 403 });
  }

  let hasAccess = user.role === "admin";

  if (!hasAccess) {
    void Package.modelName;
    const subs = await Subscription.find({
      user: user.id || user._id,
      status: "active",
      endDate: { $gt: new Date() },
    }).populate({
      path: "packageId",
      strictPopulate: false,
      populate: {
        path: "tools",
        strictPopulate: false,
      },
    });

    hasAccess = subs.some((sub: any) => {
      if (!sub.packageId) return false;

      if (sub.itemType === "Tool") {
        return sub.packageId._id?.toString() === toolId || sub.packageId.toString() === toolId;
      }

      if (sub.itemType === "Package" && sub.packageId.tools) {
        return sub.packageId.tools.some((t: any) => t._id?.toString() === toolId || t.toString() === toolId);
      }

      return false;
    });
  }

  if (!hasAccess) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const extensionConfig = await getExtensionConfigForUser({
    userId: String(dbUser?._id || user.id || user._id),
    customId: dbUser?.customId ?? null,
    includeProxy: true,
    isAdmin: (dbUser?.role || user.role) === "admin",
    toolId,
  });

  const reqUrl = new URL(req.url);
  const proxyOnly = reqUrl.searchParams.get("proxyOnly") === "1";

  const requiresExtension =
    tool.loginMethod === "cookies" || tool.loginMethod === "localstorage" || tool.loginMethod === "indexeddb";

  if (requiresExtension) {
    const extVersion = reqUrl.searchParams.get("extVersion") || req.headers.get("x-extension-version") || "";
    if (!extVersion || compareSemver(extVersion, extensionConfig.minExtensionVersion) < 0) {
      return NextResponse.json(
        {
          error: `Outdated extension version${extVersion ? ` (v${extVersion})` : ""}. Please update to v${extensionConfig.minExtensionVersion} or newer.`,
          code: "EXTENSION_OUTDATED",
          minExtensionVersion: extensionConfig.minExtensionVersion,
        },
        { status: 426 }
      );
    }

    const reqHost = (req.headers.get("host") || "").toLowerCase();
    const isLocalhost = reqHost.includes("localhost") || reqHost.startsWith("127.0.0.1");
    if (extensionConfig.requireOfficialExtension && !isLocalhost) {
      const extId = reqUrl.searchParams.get("extId") || "";
      const installType = reqUrl.searchParams.get("installType") || "";
      if (extId !== OFFICIAL_EXTENSION_ID || installType === "development") {
        return NextResponse.json(
          {
            error: "Developer-mode or locally edited extensions are not allowed. Please install the official Chrome Web Store extension.",
            code: "UNOFFICIAL_EXTENSION",
          },
          { status: 403 }
        );
      }
    }
  }

  // Proxy-only pre-switch mode: returns extensionConfig WITHOUT loginData (cookies)
  if (proxyOnly) {
    return NextResponse.json(
      {
        toolId: tool._id,
        toolName: tool.name,
        targetUrl: tool.url,
        loginMethod: tool.loginMethod || "none",
        minExtensionVersion: extensionConfig.minExtensionVersion,
        extensionConfig,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let loginData = tool.loginData ?? null;

  if (tool.loginMethod === "cookies" && loginData) {
    const sanitizeCookies = (cookies: any[]) =>
      cookies.map((cookie) => {
        if (cookie.name?.startsWith("__Host-")) {
          const { domain, ...rest } = cookie;
          return { ...rest, path: "/", secure: true };
        }
        if (cookie.name?.startsWith("__Secure-")) {
          return { ...cookie, secure: true };
        }
        return cookie;
      });

    if (Array.isArray(loginData)) {
      loginData = sanitizeCookies(loginData);
    } else if (Array.isArray(loginData.cookies)) {
      loginData.cookies = sanitizeCookies(loginData.cookies);
    }
  }

  return NextResponse.json(
    {
      toolId: tool._id,
      toolName: tool.name,
      targetUrl: tool.url,
      loginMethod: tool.loginMethod || "none",
      minExtensionVersion: extensionConfig.minExtensionVersion,
      loginData,
      extensionConfig,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
