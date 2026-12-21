import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import Partner from "@/models/Partner";
import LedgerTransaction from "@/models/LedgerTransaction";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") return null;
  return user;
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await props.params;
    const body = await req.json();
    await dbConnect();

    const update: Record<string, any> = {};
    if (typeof body.name === "string") update.name = body.name.trim();
    if (typeof body.phone === "string") update.phone = body.phone.trim();
    if (typeof body.email === "string") update.email = body.email.trim();
    if (body.shareMode === "fixed" || body.shareMode === "auto_by_invest") update.shareMode = body.shareMode;
    if (typeof body.sharePercent !== "undefined") {
      update.sharePercent = Math.max(0, Math.min(100, Number(body.sharePercent) || 0));
    }
    if (typeof body.notes === "string") update.notes = body.notes.trim();
    if (typeof body.isActive === "boolean") update.isActive = body.isActive;

    const partner = await Partner.findByIdAndUpdate(id, update, { new: true });
    if (!partner) return NextResponse.json({ error: "Partner not found" }, { status: 404 });
    return NextResponse.json(partner);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to update partner" }, { status: 500 });
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await props.params;
    await dbConnect();
    const txCount = await LedgerTransaction.countDocuments({ partnerId: id });
    if (txCount > 0) {
      return NextResponse.json(
        { error: `Cannot delete partner with ${txCount} ledger entry(ies). Disable instead.` },
        { status: 400 }
      );
    }
    const deleted = await Partner.findByIdAndDelete(id);
    if (!deleted) return NextResponse.json({ error: "Partner not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to delete partner" }, { status: 500 });
  }
}
