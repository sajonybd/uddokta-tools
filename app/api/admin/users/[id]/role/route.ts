import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import AdminActivityLog from "@/models/AdminActivityLog";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { role } = await req.json();
    if (!role || (role !== "admin" && role !== "user")) {
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }

    await dbConnect();

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const oldRole = targetUser.role;
    targetUser.role = role;
    await targetUser.save();

    // Log the admin action
    await AdminActivityLog.create({
        adminId: (session.user as any).id,
        action: role === "admin" ? "PROMOTED_ADMIN" : "DEMOTED_ADMIN",
        targetId: targetUser._id,
        targetModel: "User",
        details: { oldRole, newRole: role, customId: targetUser.customId },
        ip: req.headers.get("x-forwarded-for") || "unknown"
    });

    return NextResponse.json({ status: "success", role: targetUser.role });
  } catch (error) {
    console.error("Failed to update user role:", error);
    return NextResponse.json(
      { error: "Failed to update user role" },
      { status: 500 }
    );
  }
}
