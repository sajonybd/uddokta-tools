import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import Package from "@/models/Package";
import Tool from "@/models/Tool";
import Subscription from "@/models/Subscription";
import crypto from "crypto";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const uid = searchParams.get("uid");
    const sig = searchParams.get("sig"); // Signature for security

    if (!uid) {
      return NextResponse.json({ error: "Missing uid" }, { status: 400 });
    }

    // Optional: Verify signature if provided to prevent public scraping
    // sig = HMAC(uid, NEXTAUTH_SECRET)
    if (sig) {
      const secret = process.env.NEXTAUTH_SECRET || "default_secret";
      const expectedSig = crypto.createHmac("sha256", secret).update(uid).digest("hex");
      if (sig !== expectedSig) {
         return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
      }
    }

    await dbConnect();
    
    const user = await User.findById(uid).select("status isLocked lockedUntil forcePurgePending");
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (user.status === 'blocked' || (user.isLocked && user.lockedUntil && user.lockedUntil > new Date())) {
      return NextResponse.json({ 
        active: false, 
        reason: user.isLocked ? "LOCKED" : "BLOCKED",
        forcePurge: true 
      });
    }

    // Check force purge flag
    if (user.forcePurgePending) {
        // We do not clear it here because this is a GET request and multiple devices might need to see it
        // The sync API (POST) will clear it
        return NextResponse.json({ active: false, forcePurge: true, reason: "FORCE_PURGE" });
    }

    // Get active subscriptions
    void Package.modelName;
    void Tool.modelName;
    const subscriptions = await Subscription.find({ 
      user: uid,
      status: 'active',
      endDate: { $gt: new Date() }
    }).populate('packageId');

    // For now, return basic active status and tools list
    return NextResponse.json({
      active: true,
      subscriptions: subscriptions.map(s => ({
         id: s._id,
         itemType: s.itemType,
         package: s.packageId,
         endDate: s.endDate
      }))
    });

  } catch (error) {
    console.error("Extension status API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
