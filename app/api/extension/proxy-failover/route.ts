import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import DeviceSession from "@/models/DeviceSession";
import Subscription from "@/models/Subscription";
import Setting from "@/models/Setting";
import {
  compareSemver,
  getExtensionConfigForUser,
  getMinExtensionVersion,
} from "@/lib/extension-config";
import {
  getEffectiveProxyCandidates,
  isProxyOnCooldown,
  proxyIdentityKey,
  sanitizeProxyPool,
  testHttpConnectProxy,
  type ProxyPoolEntry,
} from "@/lib/proxy-pool";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { uid, deviceId, version, failedProxy, clientError } = body || {};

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
    if (!setting || !setting.chatgptProxyEnabled) {
      return NextResponse.json({ ok: false, error: "Proxy disabled" }, { status: 200 });
    }

    const failedKey = proxyIdentityKey({
      scheme: failedProxy.scheme,
      host: failedProxy.host,
      port: failedProxy.port,
      username: failedProxy.username,
    });

    // Build pool including primary so primary failures are also persisted
    let pool = sanitizeProxyPool((setting as any).chatgptProxyPool);
    const primaryHost = typeof setting.chatgptProxyHost === "string" ? setting.chatgptProxyHost.trim() : "";
    const primaryPort = parseInt(String(setting.chatgptProxyPort || "0"), 10);
    if (primaryHost && Number.isFinite(primaryPort) && primaryPort > 0) {
      const primaryKey = proxyIdentityKey({
        scheme: setting.chatgptProxyScheme,
        host: primaryHost,
        port: primaryPort,
        username: setting.chatgptProxyUsername,
      });
      if (!pool.some((p) => proxyIdentityKey(p) === primaryKey)) {
        pool = sanitizeProxyPool([
          {
            id: "primary",
            label: "Primary",
            scheme: setting.chatgptProxyScheme === "https" ? "https" : "http",
            host: primaryHost,
            port: primaryPort,
            username: setting.chatgptProxyUsername || "",
            password: setting.chatgptProxyPassword || "",
            enabled: true,
            status: "unknown",
          },
          ...pool,
        ]);
      }
    }

    const targetEntry = pool.find((p) => proxyIdentityKey(p) === failedKey);
    let rotated = false;

    if (targetEntry) {
      // Server-verify that the reported proxy truly failed before rotating globally
      const verifyFailed = await testHttpConnectProxy({
        scheme: targetEntry.scheme,
        host: targetEntry.host,
        port: targetEntry.port,
        username: targetEntry.username,
        password: targetEntry.password,
      });

      if (!verifyFailed.ok) {
        const now = new Date();
        const cooldownHours = Math.max(1, Number((setting as any).chatgptProxyCooldownHours || 6));
        const cooldownMs = verifyFailed.isQuotaError ? cooldownHours * 60 * 60 * 1000 : 15 * 60 * 1000;

        pool = pool.map((p) =>
          proxyIdentityKey(p) === failedKey
            ? {
                ...p,
                status: verifyFailed.isQuotaError ? "exhausted" : "error",
                lastError: verifyFailed.error || String(clientError || "Failed"),
                lastCheckedAt: now.toISOString(),
                cooldownUntil: new Date(now.getTime() + cooldownMs).toISOString(),
              }
            : p
        );

        // Find first working fallback candidate and promote it
        const remaining = pool.filter(
          (p) => p.enabled && proxyIdentityKey(p) !== failedKey && !isProxyOnCooldown(p, now.getTime())
        );

        let promoted: ProxyPoolEntry | null = null;
        for (const candidate of remaining) {
          const testRes = await testHttpConnectProxy({
            scheme: candidate.scheme,
            host: candidate.host,
            port: candidate.port,
            username: candidate.username,
            password: candidate.password,
          });
          if (testRes.ok) {
            promoted = {
              ...candidate,
              status: "healthy",
              lastError: "",
              lastIp: testRes.ip || "",
              lastLoc: testRes.loc || "",
              lastCheckedAt: now.toISOString(),
              cooldownUntil: null,
            };
            pool = pool.map((p) => (proxyIdentityKey(p) === proxyIdentityKey(candidate) ? promoted! : p));
            break;
          } else {
            pool = pool.map((p) =>
              proxyIdentityKey(p) === proxyIdentityKey(candidate)
                ? {
                    ...p,
                    status: testRes.isQuotaError ? "exhausted" : "error",
                    lastError: testRes.error || "Failed",
                    lastCheckedAt: now.toISOString(),
                    cooldownUntil: new Date(
                      now.getTime() + (testRes.isQuotaError ? cooldownHours * 60 : 15) * 60 * 1000
                    ).toISOString(),
                  }
                : p
            );
          }
        }

        (setting as any).chatgptProxyPool = pool;
        if (promoted) {
          setting.chatgptProxyScheme = promoted.scheme;
          setting.chatgptProxyHost = promoted.host;
          setting.chatgptProxyPort = promoted.port;
          setting.chatgptProxyUsername = promoted.username;
          setting.chatgptProxyPassword = promoted.password;
          rotated = true;
        }
        setting.updatedAt = now;
        await setting.save();
      }
    }

    const extensionConfig = await getExtensionConfigForUser({
      userId: String(user._id),
      customId: user.customId ?? null,
      includeProxy: true,
      isAdmin: user.role === "admin",
    });

    const activeCandidates = getEffectiveProxyCandidates(setting);
    return NextResponse.json({
      ok: true,
      rotated,
      activeHost: activeCandidates[0]?.host || null,
      extensionConfig,
    });
  } catch (error: any) {
    console.error("Proxy failover error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
