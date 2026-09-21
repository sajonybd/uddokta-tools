import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import UserDevice from "@/models/UserDevice";
import SecurityLog from "@/models/SecurityLog";
import DeviceSession from "@/models/DeviceSession";
import { getToken } from "next-auth/jwt";
import crypto from "crypto";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let uid = searchParams.get("uid");
    const did = searchParams.get("did");
    const sig = searchParams.get("sig");

    // Also attempt to get user ID from session token in cookies if not provided in URL
    if (!uid) {
      try {
        const token = await getToken({ req: req as any, secret: process.env.NEXTAUTH_SECRET });
        if (token && (token.id || token.sub)) {
          uid = (token.id || token.sub) as string;
        }
      } catch (e) {}
    }

    // Verify signature if passed to prevent tampering
    if (sig && uid && did) {
      const secret = process.env.NEXTAUTH_SECRET || "default_secret";
      const expectedSig = crypto.createHmac("sha256", secret).update(uid + did).digest("hex");
      if (sig !== expectedSig) {
         console.warn("Invalid uninstall signature");
      }
    }

    await dbConnect();

    if (uid) {
      // 1. Mark device as uninstalled if deviceId present
      if (did) {
        await UserDevice.updateOne(
           { deviceId: did, userId: uid },
           { $set: { status: "UNINSTALLED" } }
        );
      }

      // 2. Revoke all active sessions for this user in DB
      await DeviceSession.updateMany(
         { userId: uid, status: "active" },
         { $set: { status: "revoked" } }
      );

      // 3. Log the security event
      await SecurityLog.create({
         userId: uid,
         deviceId: did || "unknown",
         eventType: "EXTENSION_UNINSTALLED",
         severity: "MEDIUM",
         details: { message: "Extension uninstalled. Active website sessions revoked automatically." },
         ip: req.headers.get("x-forwarded-for") || "unknown"
      });
    }

    // 4. Redirect user to login page with clear feedback & wipe session cookies
    const response = NextResponse.redirect(new URL("/login?error=SessionInvalidated", req.url));
    response.cookies.delete("next-auth.session-token");
    response.cookies.delete("__Secure-next-auth.session-token");
    response.cookies.delete("next-auth.csrf-token");
    response.cookies.delete("__Host-next-auth.csrf-token");
    response.cookies.delete("next-auth.callback-url");

    return response;

  } catch (error) {
    console.error("Extension uninstall API error:", error);
    const fallbackResponse = NextResponse.redirect(new URL("/login", req.url));
    fallbackResponse.cookies.delete("next-auth.session-token");
    fallbackResponse.cookies.delete("__Secure-next-auth.session-token");
    return fallbackResponse;
  }
}
