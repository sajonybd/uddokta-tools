import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import PaymentAccount from "@/models/PaymentAccount";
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
    if (typeof body.provider === "string") update.provider = body.provider;
    if (typeof body.accountNumber === "string") update.accountNumber = body.accountNumber.trim();
    if (typeof body.accountType === "string") update.accountType = body.accountType;
    if (body.currency === "USD" || body.currency === "BDT") update.currency = body.currency;
    if (typeof body.openingBalance !== "undefined") update.openingBalance = Number(body.openingBalance) || 0;
    if (typeof body.instructions === "string") update.instructions = body.instructions.trim();
    if (typeof body.notes === "string") update.notes = body.notes.trim();
    if (typeof body.isActive === "boolean") update.isActive = body.isActive;
    if (typeof body.showOnCheckout === "boolean") update.showOnCheckout = body.showOnCheckout;

    const account = await PaymentAccount.findByIdAndUpdate(id, update, { new: true });
    if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    return NextResponse.json(account);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to update account" }, { status: 500 });
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await props.params;
    await dbConnect();
    const txCount = await LedgerTransaction.countDocuments({ accountId: id });
    if (txCount > 0) {
      return NextResponse.json(
        { error: `Cannot delete account with ${txCount} ledger entry(ies). Disable it instead.` },
        { status: 400 }
      );
    }
    const deleted = await PaymentAccount.findByIdAndDelete(id);
    if (!deleted) return NextResponse.json({ error: "Account not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to delete account" }, { status: 500 });
  }
}
