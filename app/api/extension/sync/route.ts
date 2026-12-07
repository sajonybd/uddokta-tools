import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import SecurityLog from "@/models/SecurityLog";
import Subscription from "@/models/Subscription";
import {
  OFFICIAL_EXTENSION_ID,
  compareSemver,
  getExtensionConfigForUser,
  getMinExtensionVersion,
  resolveExtensionAccessMode,
  shouldEnforceOfficialForUser,
} from "@/lib/extension-config";
import Setting from "@/models/Setting";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { uid, deviceId, version, extensionId, installType, logs, action } = body;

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

    const extensionConfig = await getExtensionConfigForUser({
      userId: String(user._id),
      customId: user.customId ?? null,
      includeProxy: hasActiveSub && device.status === "ACTIVE",
      isAdmin: user.role === "admin",
    });

    return NextResponse.json({ status: "ok", extensionConfig });
    
  } catch (error) {
    console.error("Extension sync API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
