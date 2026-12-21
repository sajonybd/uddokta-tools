import { NextResponse } from "next/server";
import mongoose from "mongoose";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import DeviceSession from "@/models/DeviceSession";
import Subscription from "@/models/Subscription";
import Package from "@/models/Package";
import Setting from "@/models/Setting";
import Tool from "@/models/Tool";
import {
  compareSemver,
  getExtensionConfigForUser,
  getMinExtensionVersion,
} from "@/lib/extension-config";
import {
  extractProxySourceFromSetting,
  extractProxySourceFromTool,
  getEffectiveProxyCandidatesFromSource,
  proxyIdentityKey,
  verifyAndRotateProxyPool,
} from "@/lib/proxy-pool";

async function userCanAccessTool(userId: string, role: string, toolId: string): Promise<boolean> {
  if (role === "admin") return true;
  if (!mongoose.Types.ObjectId.isValid(toolId)) return false;
  void Package.modelName;
  const subs = await Subscription.find({
    user: userId,
    status: "active",
    endDate: { $gt: new Date() },
  })
    .populate({ path: "packageId", strictPopulate: false, select: "tools" })
    .lean();

  return subs.some((sub: any) => {
    if (!sub.packageId) return false;
    if (sub.itemType === "Tool") {
      return String(sub.packageId._id || sub.packageId) === toolId;
    }
    if (sub.itemType === "Package" && Array.isArray(sub.packageId.tools)) {
      return sub.packageId.tools.some((t: any) => String(t?._id || t) === toolId);
    }
    return false;
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { uid, deviceId, version, failedProxy, clientError, toolId } = body || {};

    if (!uid || !deviceId || !failedProxy?.host || !failedProxy?.port) {
      return NextResponse.json({ error: "Missing required parameters" }, { status: 400 });
    }

    await dbConnect();

    const minExtensionVersion = await getMinExtensionVersion();
    if (!version || compareSemver(version, minExtensionVersion) < 0) {
      return NextResponse.json({ error: "Outdated extension version" }, { status: 426 });
    }

    const [user, device, activeSession] = await Promise.all([
      User.findById(uid).select("role status isLocked lockedUntil customId"),
      UserDevice.findOne({ deviceId, userId: uid, status: "ACTIVE" }),
      DeviceSession.findOne({ userId: uid, status: "active" }),
    ]);

    if (!user || !device || !activeSession) {
      return NextResponse.json({ error: "Unauthorized device or session" }, { status: 401 });
    }

    if (user.status === "blocked" || (user.isLocked && user.lockedUntil && user.lockedUntil > new Date())) {
      return NextResponse.json({ error: "Account locked or blocked" }, { status: 403 });
    }

    const hasActiveSub =
      user.role === "admin" ||
      Boolean(
        await Subscription.exists({
          user: uid,
          status: "active",
          endDate: { $gt: new Date() },
        })
      );

    if (!hasActiveSub) {
      return NextResponse.json({ error: "No active subscription" }, { status: 403 });
    }

    const setting = await Setting.findOne({});
    if (!setting) {
      return NextResponse.json({ ok: false, error: "Settings not found" }, { status: 200 });
    }

    let authorizedToolId: string | null = null;
    let toolDoc: any = null;
    if (toolId && typeof toolId === "string" && mongoose.Types.ObjectId.isValid(toolId)) {
      const allowed = await userCanAccessTool(String(user._id), user.role, toolId);
      if (allowed) {
        authorizedToolId = toolId;
        toolDoc = await Tool.findById(toolId);
      }
    }

    const failedKey = proxyIdentityKey({
      scheme: failedProxy.scheme,
      host: failedProxy.host,
      port: failedProxy.port,
      username: failedProxy.username,
    });

    const useToolProxy = Boolean(toolDoc?.useCustomProxy);
    let rotated = false;
    let verifiedFailed = false;
    let activeHost: string | null = null;
    let sameHostPortRotated = false;
    const now = new Date();

    if (useToolProxy) {
      const source = extractProxySourceFromTool(toolDoc, Number((setting as any).chatgptProxyCooldownHours || 6));
      if (!source.enabled) {
        return NextResponse.json({ ok: false, error: "Tool proxy disabled" }, { status: 200 });
      }
      const prevHostPort = `${source.host.toLowerCase()}:${source.port}`;
      const rotation = await verifyAndRotateProxyPool({
        source,
        failedKey,
        clientError,
        timeoutMs: 5000,
      });
      verifiedFailed = rotation.verifiedFailed;
      rotated = rotation.rotated;

      toolDoc.proxyPool = rotation.pool;
      if (rotation.promoted) {
        toolDoc.proxyScheme = rotation.promoted.scheme;
        toolDoc.proxyHost = rotation.promoted.host;
        toolDoc.proxyPort = rotation.promoted.port;
        toolDoc.proxyUsername = rotation.promoted.username;
        toolDoc.proxyPassword = rotation.promoted.password;
        sameHostPortRotated =
          `${rotation.promoted.host.toLowerCase()}:${rotation.promoted.port}` === prevHostPort;
      }
      await toolDoc.save();

      const updatedSource = extractProxySourceFromTool(toolDoc, Number((setting as any).chatgptProxyCooldownHours || 6));
      activeHost = getEffectiveProxyCandidatesFromSource(updatedSource)[0]?.host || null;
    } else {
      if (!setting.chatgptProxyEnabled) {
        return NextResponse.json({ ok: false, error: "Proxy disabled" }, { status: 200 });
      }
      const source = extractProxySourceFromSetting(setting);
      const prevHostPort = `${source.host.toLowerCase()}:${source.port}`;
      const rotation = await verifyAndRotateProxyPool({
        source,
        failedKey,
        clientError,
        timeoutMs: 5000,
      });
      verifiedFailed = rotation.verifiedFailed;
      rotated = rotation.rotated;

      (setting as any).chatgptProxyPool = rotation.pool;
      if (rotation.promoted) {
        setting.chatgptProxyScheme = rotation.promoted.scheme;
        setting.chatgptProxyHost = rotation.promoted.host;
        setting.chatgptProxyPort = rotation.promoted.port;
        setting.chatgptProxyUsername = rotation.promoted.username;
        setting.chatgptProxyPassword = rotation.promoted.password;
        sameHostPortRotated =
          `${rotation.promoted.host.toLowerCase()}:${rotation.promoted.port}` === prevHostPort;
      }
      setting.updatedAt = now;
      await setting.save();

      const updatedSource = extractProxySourceFromSetting(setting);
      activeHost = getEffectiveProxyCandidatesFromSource(updatedSource)[0]?.host || null;
    }

    const extensionConfig = await getExtensionConfigForUser({
      userId: String(user._id),
      customId: user.customId ?? null,
      includeProxy: true,
      isAdmin: user.role === "admin",
      toolId: authorizedToolId,
    });

    return NextResponse.json({
      ok: true,
      verifiedFailed,
      rotated,
      sameHostPortRotated,
      activeHost,
      extensionConfig,
    });
  } catch (error: any) {
    console.error("Proxy failover error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
