import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import SecurityLog from "@/models/SecurityLog";
import DeviceSession from "@/models/DeviceSession";
import AdminActivityLog from "@/models/AdminActivityLog";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    await dbConnect();
    const user = await User.findById(id).select("isLocked lockedUntil lockReason forcePurgePending maxDevices");
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const devices = await UserDevice.find({ userId: id }).sort({ lastSeenAt: -1 });
    const logs = await SecurityLog.find({ userId: id }).sort({ createdAt: -1 }).limit(20);
    const sessions = await DeviceSession.find({ userId: id, status: 'active' });

    let aiBadge = "GREEN";
    const recentLogs = logs.filter(l => l.createdAt > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    
    if (user.isLocked) {
       aiBadge = "RED";
    } else if (recentLogs.some(l => l.severity === "CRITICAL" || l.severity === "HIGH")) {
       aiBadge = "RED";
    } else if (recentLogs.length > 0 || devices.length > user.maxDevices) {
       aiBadge = "YELLOW";
    }

    return NextResponse.json({
      user,
      devices,
      logs,
      sessions,
      aiBadge
    });
  } catch (error) {
    console.error("Error fetching security status:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { action } = await req.json();
    await dbConnect();
    
    const user = await User.findById(id);
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    if (action === "RESET_UNLOCK") {
      // Clear locks
      user.isLocked = false;
      user.lockedUntil = null;
      user.lockReason = null;
      user.forcePurgePending = false;
      await user.save();
      
      // Clear devices
      await UserDevice.updateMany({ userId: id }, { $set: { status: "REVOKED" } });
      
      // Clear sessions
      await DeviceSession.updateMany({ userId: id, status: 'active' }, { $set: { status: 'revoked' } });
      
      await AdminActivityLog.create({
          adminId: (session.user as any).id,
          action: "RESET_UNLOCK_USER",
          targetId: user._id,
          targetModel: "User",
          details: { customId: user.customId },
          ip: req.headers.get("x-forwarded-for") || "unknown"
      });
      
      return NextResponse.json({ ok: true, message: "User unlocked and devices reset." });
    }

    if (action === "FORCE_PURGE") {
      user.forcePurgePending = true;
      user.isLocked = true; // Lock them out as well
      user.lockedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours lock
      user.lockReason = "ADMIN_FORCE_PURGE";
      await user.save();
      
      await DeviceSession.updateMany({ userId: id, status: 'active' }, { $set: { status: 'revoked' } });
      
      await AdminActivityLog.create({
          adminId: (session.user as any).id,
          action: "REMOTE_FORCE_PURGE",
          targetId: user._id,
          targetModel: "User",
          details: { customId: user.customId },
          ip: req.headers.get("x-forwarded-for") || "unknown"
      });
      
      return NextResponse.json({ ok: true, message: "Force purge initiated. Extension will wipe tools within 2 mins." });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  } catch (error) {
    console.error("Error in security action:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
