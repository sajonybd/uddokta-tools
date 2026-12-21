import mongoose from "mongoose";
import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import SecurityLog from "@/models/SecurityLog";
import Subscription from "@/models/Subscription";
import Package from "@/models/Package";
import Tool from "@/models/Tool";
import {
  OFFICIAL_EXTENSION_ID,
  compareSemver,
  getExtensionConfigForUser,
  getMinExtensionVersion,
  resolveExtensionAccessMode,
  shouldEnforceOfficialForUser,
} from "@/lib/extension-config";
import {
  extractProxySourceFromSetting,
  extractProxySourceFromTool,
  proxyIdentityKey,
  verifyAndRotateProxyPool,
} from "@/lib/proxy-pool";
import Setting from "@/models/Setting";

const SYNC_HEALTH_CHECK_INTERVAL_MS = 2 * 60 * 1000;
const syncHealthCheckLocks = new Map<string, number>();

async function maybeAutoHealProxyOnSync(settingDoc: any, toolDoc: any | null) {
  const useToolProxy = Boolean(toolDoc?.useCustomProxy);
  const lockKey = useToolProxy ? `tool:${String(toolDoc._id)}` : "global";
  const nowMs = Date.now();
  const lastLock = syncHealthCheckLocks.get(lockKey) || 0;
  if (nowMs - lastLock < SYNC_HEALTH_CHECK_INTERVAL_MS) return;

  const source = useToolProxy
    ? extractProxySourceFromTool(toolDoc, Number(settingDoc?.chatgptProxyCooldownHours || 6))
    : extractProxySourceFromSetting(settingDoc);

  if (!source.enabled || !source.host || !source.port || source.pool.length <= 1) return;

  const activeKey = proxyIdentityKey({
    scheme: source.scheme,
    host: source.host,
    port: source.port,
    username: source.username,
  });
  const activeEntry = source.pool.find((p) => proxyIdentityKey(p) === activeKey);
  if (activeEntry?.lastCheckedAt) {
    const checkedMs = new Date(activeEntry.lastCheckedAt).getTime();
    if (Number.isFinite(checkedMs) && nowMs - checkedMs < SYNC_HEALTH_CHECK_INTERVAL_MS) {
      syncHealthCheckLocks.set(lockKey, checkedMs);
      return;
    }
  }

  syncHealthCheckLocks.set(lockKey, nowMs);
  try {
    const rotation = await verifyAndRotateProxyPool({
      source,
      failedKey: activeKey,
      clientError: "sync_health_check",
      timeoutMs: 4500,
    });
    if (useToolProxy) {
      toolDoc.proxyPool = rotation.pool;
      if (rotation.promoted) {
        toolDoc.proxyScheme = rotation.promoted.scheme;
        toolDoc.proxyHost = rotation.promoted.host;
        toolDoc.proxyPort = rotation.promoted.port;
        toolDoc.proxyUsername = rotation.promoted.username;
        toolDoc.proxyPassword = rotation.promoted.password;
      }
      await toolDoc.save();
    } else if (settingDoc) {
      settingDoc.chatgptProxyPool = rotation.pool;
      if (rotation.promoted) {
        settingDoc.chatgptProxyScheme = rotation.promoted.scheme;
        settingDoc.chatgptProxyHost = rotation.promoted.host;
        settingDoc.chatgptProxyPort = rotation.promoted.port;
        settingDoc.chatgptProxyUsername = rotation.promoted.username;
        settingDoc.chatgptProxyPassword = rotation.promoted.password;
      }
      settingDoc.updatedAt = new Date();
      await settingDoc.save();
    }
  } catch (e) {
    console.warn("[sync] Auto-heal proxy check failed:", e);
  }
}

async function resolveAuthorizedToolDoc(userId: string, role: string, toolId?: unknown) {
  if (!toolId || typeof toolId !== "string" || !mongoose.Types.ObjectId.isValid(toolId)) {
    return null;
  }
  if (role === "admin") {
    return Tool.findById(toolId);
  }
  void Package.modelName;
  const subs = await Subscription.find({
    user: userId,
    status: "active",
    endDate: { $gt: new Date() },
  })
    .populate({ path: "packageId", strictPopulate: false, select: "tools" })
    .lean();

  const allowed = subs.some((sub: any) => {
    if (!sub.packageId) return false;
    if (sub.itemType === "Tool") {
      return String(sub.packageId._id || sub.packageId) === toolId;
    }
    if (sub.itemType === "Package" && Array.isArray(sub.packageId.tools)) {
      return sub.packageId.tools.some((t: any) => String(t?._id || t) === toolId);
    }
    return false;
  });

  return allowed ? Tool.findById(toolId) : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { uid, deviceId, version, extensionId, installType, logs, action, toolId } = body;

    if (!uid || !deviceId) {
      return NextResponse.json({ error: "Missing identifiers" }, { status: 400 });
    }

    await dbConnect();
    
    // 1. Update or Create UserDevice
    let device = await UserDevice.findOne({ deviceId });
    if (!device) {
       device = await UserDevice.create({
          deviceId,
          userId: uid,
          extensionVersion: version || "unknown",
          status: "ACTIVE"
       });
    } else {
       device.lastSeenAt = new Date();
       device.status = "ACTIVE"; // If they are heartbeating, it's active
       if (version) device.extensionVersion = version;
       await device.save();
    }

    // 2. Ingest Security Logs (Offline tracking or tampering)
    let shouldLockUser = false;
    let lockReason = "";

    if (logs && Array.isArray(logs) && logs.length > 0) {
       for (const log of logs) {
          await SecurityLog.create({
             userId: uid,
             deviceId,
             eventType: log.type || "UNKNOWN_EVENT",
             severity: log.severity || "MEDIUM",
             details: log.details || {},
             ip: req.headers.get("x-forwarded-for") || "unknown"
          });
          
          if (log.severity === "CRITICAL" || log.type === "MALICIOUS_EXTENSION_DETECTED") {
              shouldLockUser = true;
              lockReason = log.type;
          }
       }
    }

    // 3. Check User status for actions
    const user = await User.findById(uid).select("role status isLocked lockedUntil forcePurgePending lockReason customId");
    if (!user) {
       return NextResponse.json({ action: "PURGE" }); // User deleted
    }

    // Reject outdated extension versions immediately (even before ACK_PURGE) and trigger purge
    const [minExtensionVersion, settingDoc] = await Promise.all([
      getMinExtensionVersion(),
      Setting.findOne({}).select("requireOfficialExtension extensionAccessMode").lean(),
    ]);
    if (!version || compareSemver(version, minExtensionVersion) < 0) {
       return NextResponse.json({
         action: "PURGE",
         reason: "OUTDATED_EXTENSION",
         minExtensionVersion,
       });
    }

    const accessMode = resolveExtensionAccessMode(settingDoc);
    const requireOfficial = shouldEnforceOfficialForUser(accessMode, user.role === "admin");
    const reqHost = (req.headers.get("host") || "").toLowerCase();
    const isLocalhost = reqHost.includes("localhost") || reqHost.startsWith("127.0.0.1");
    if (requireOfficial && !isLocalhost) {
      const origin = (req.headers.get("origin") || "").toLowerCase();
      const originExtId = origin.startsWith("chrome-extension://")
        ? origin.replace("chrome-extension://", "").split("/")[0]
        : "";
      const isOfficialOrigin = !originExtId || originExtId === OFFICIAL_EXTENSION_ID;
      const isOfficialId = extensionId === OFFICIAL_EXTENSION_ID;
      const isNotDevInstall = installType !== "development";

      if (!isOfficialOrigin || !isOfficialId || !isNotDevInstall) {
        await SecurityLog.create({
          userId: uid,
          deviceId,
          eventType: "UNOFFICIAL_EXTENSION_DETECTED",
          severity: "HIGH",
          details: {
            extensionId: extensionId || originExtId || "unknown",
            installType: installType || "unknown",
            origin,
          },
          ip: req.headers.get("x-forwarded-for") || "unknown",
        });
        return NextResponse.json({
          action: "PURGE",
          reason: "UNOFFICIAL_EXTENSION",
        });
      }
    }

    if (shouldLockUser && !user.isLocked && user.role !== 'admin') {
       user.isLocked = true;
       user.lockedUntil = new Date(Date.now() + 60 * 60 * 1000); // 1 hour block for prohibited extension
       user.lockReason = "AUTO_BAN: " + lockReason;
       await user.save();
    }

    if (user.status === 'blocked' || (user.isLocked && user.lockedUntil && user.lockedUntil > new Date())) {
       return NextResponse.json({ action: "PURGE" });
    }

    if (user.forcePurgePending) {
       // If the extension acknowledges the purge
       if (action === "ACK_PURGE") {
          user.forcePurgePending = false;
          await user.save();
          return NextResponse.json({ status: "ok" });
       }
       return NextResponse.json({ action: "PURGE" });
    }

    // 4. Check if user has an active session
    const DeviceSession = (await import("@/models/DeviceSession")).default;
    const activeSession = await DeviceSession.findOne({ userId: uid, status: "active" });
    if (!activeSession) {
       return NextResponse.json({ action: "PURGE" });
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

    const includeProxy = hasActiveSub && device.status === "ACTIVE";
    const authorizedToolDoc = includeProxy
      ? await resolveAuthorizedToolDoc(String(user._id), user.role, toolId)
      : null;

    if (includeProxy) {
      const fullSettingDoc = await Setting.findOne({});
      if (fullSettingDoc) {
        await maybeAutoHealProxyOnSync(fullSettingDoc, authorizedToolDoc);
      }
    }

    const extensionConfig = await getExtensionConfigForUser({
      userId: String(user._id),
      customId: user.customId ?? null,
      includeProxy,
      isAdmin: user.role === "admin",
      toolId: authorizedToolDoc ? String(authorizedToolDoc._id) : null,
    });

    return NextResponse.json({ status: "ok", extensionConfig });
    
  } catch (error) {
    console.error("Extension sync API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
