import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import SecurityLog from "@/models/SecurityLog";
import AdminActivityLog from "@/models/AdminActivityLog";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await dbConnect();

    // Fetch the 50 most recent security logs
    const securityLogs = await SecurityLog.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .populate("userId", "name customId email")
      .lean();

    // Fetch the 50 most recent admin activity logs
    const adminLogs = await AdminActivityLog.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .populate("adminId", "name customId email")
      .lean();

    // Combine and sort
    const combinedLogs = [
      ...securityLogs.map(log => ({ ...log, source: "SECURITY" })),
      ...adminLogs.map(log => ({ ...log, source: "ADMIN_ACTION" }))
    ].sort((a, b) => new Date(b.createdAt as Date).getTime() - new Date(a.createdAt as Date).getTime())
     .slice(0, 50);

    return NextResponse.json(combinedLogs);
  } catch (error) {
    console.error("Failed to fetch global logs:", error);
    return NextResponse.json({ error: "Failed to fetch logs" }, { status: 500 });
  }
}
