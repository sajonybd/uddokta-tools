import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import Tool from "@/models/Tool";
import Package from "@/models/Package";
import Subscription from "@/models/Subscription";
import Order from "@/models/Order"; // Ensure model registered
import User from "@/models/User"; // Ensure model registered
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

// Prevent tree-shaking of model imports
const _models = [Order, User];

export const dynamic = 'force-dynamic';

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  
  if (!session || (session.user as any).role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await dbConnect();

  try {
    const toolId = params.id;
    const tool = await Tool.findById(toolId);
    if (!tool) {
      return NextResponse.json({ error: "Tool not found" }, { status: 404 });
    }

    const { downtimeStart, downtimeEnd, preview } = await req.json();

    if (!downtimeStart || !downtimeEnd) {
      return NextResponse.json({ error: "Downtime start and end dates are required" }, { status: 400 });
    }

    const dStart = new Date(downtimeStart);
    const dEnd = new Date(downtimeEnd);

    if (isNaN(dStart.getTime()) || isNaN(dEnd.getTime())) {
      return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
    }

    if (dStart >= dEnd) {
      return NextResponse.json({ error: "Downtime start date must be before end date" }, { status: 400 });
    }

    // Find all packages containing this tool
    const packages = await Package.find({ tools: toolId }).lean();
    const packageIds = packages.map(pkg => pkg._id);

    // Find all subscriptions that overlap with the downtime window and are status: "active"
    // Overlap condition: subscription start before downtime end AND subscription end after downtime start
    const affectedSubscriptions = await Subscription.find({
      status: "active",
      startDate: { $lt: dEnd },
      endDate: { $gt: dStart },
      $or: [
        { packageId: toolId, itemType: "Tool" },
        { packageId: { $in: packageIds }, itemType: "Package" }
      ]
    }).populate("user", "name email");

    let updatedCount = 0;
    const results = [];

    for (const sub of affectedSubscriptions) {
      // Skip deleted users
      if (sub.user == null) continue;

      const sStart = new Date(sub.startDate);
      const sEnd = new Date(sub.endDate);

      // Overlap period in milliseconds
      const overlapStart = sStart > dStart ? sStart : dStart;
      const overlapEnd = sEnd < dEnd ? sEnd : dEnd;
      const overlapMs = overlapEnd.getTime() - overlapStart.getTime();

      if (overlapMs <= 0) continue;

      // Convert overlap to days (fractional, rounded up to the nearest integer)
      const overlapDays = Math.ceil(overlapMs / (1000 * 60 * 60 * 24));

      // Calculate new end date:
      let newEnd: Date;
      if (sEnd < dEnd) {
        // Already expired during downtime (or before downtimeEnd/today).
        // Extend starting from dEnd (activation date) by the overlap days
        newEnd = new Date(dEnd.getTime() + overlapDays * 24 * 60 * 60 * 1000);
      } else {
        // Still active. Extend its current end date by the overlap days
        newEnd = new Date(sEnd.getTime() + overlapDays * 24 * 60 * 60 * 1000);
      }

      if (!preview) {
        sub.endDate = newEnd;
        sub.status = "active";
        await sub.save();
      }

      updatedCount++;

      results.push({
        subscriptionId: sub._id,
        user: sub.user,
        originalEnd: sEnd,
        newEnd: newEnd,
        overlapDays,
        itemType: sub.itemType,
        wasExpired: sEnd < dEnd
      });
    }

    if (!preview && updatedCount > 0) {
      // If the tool is down/inactive/maintenance, set status to active
      if (tool.status !== 'active') {
        tool.status = 'active';
        await tool.save();
      }
    }

    return NextResponse.json({
      success: true,
      preview: !!preview,
      message: preview 
        ? `Found ${updatedCount} subscriptions to compensate.` 
        : `Successfully compensated ${updatedCount} subscriptions.`,
      updatedCount,
      details: results
    });

  } catch (error: any) {
    console.error("Downtime compensation error:", error);
    return NextResponse.json({ error: error.message || "Compensation failed" }, { status: 500 });
  }
}
