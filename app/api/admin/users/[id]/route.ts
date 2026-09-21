import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import AdminActivityLog from "@/models/AdminActivityLog";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const { role, status, maxDevices } = body;

    await dbConnect();

    const user = await User.findByIdAndUpdate(
      id,
      { 
          ...(role && { role }), 
          ...(status && { status }),
          ...(maxDevices !== undefined && { maxDevices }) 
      },
      { new: true }
    );
    
    // Log admin action
    if (user) {
        let action = "UPDATED_USER";
        if (status === 'blocked') action = "BLOCKED_USER";
        else if (status === 'active') action = "UNBLOCKED_USER";
        else if (maxDevices !== undefined) action = "CHANGED_DEVICE_LIMIT";
        
        await AdminActivityLog.create({
            adminId: (session.user as any).id,
            action,
            targetId: user._id,
            targetModel: "User",
            details: { updates: body },
            ip: req.headers.get("x-forwarded-for") || "unknown"
        });
    }
    
    return NextResponse.json(user);
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to update user" },
      { status: 500 }
    );
  }
}
