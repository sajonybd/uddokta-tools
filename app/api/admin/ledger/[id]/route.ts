import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import LedgerTransaction from "@/models/LedgerTransaction";
import PaymentAccount from "@/models/PaymentAccount";
import { getBdtExchangeRate, normalizeAmounts, sanitizeProofImage } from "@/lib/ledger-utils";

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

    const existing = await LedgerTransaction.findById(id);
    if (!existing) return NextResponse.json({ error: "Entry not found" }, { status: 404 });

    const defaultRate = await getBdtExchangeRate();
    const exchangeRate =
      Number(body?.exchangeRate) > 0
        ? Number(body.exchangeRate)
        : Number(existing.exchangeRate || defaultRate);

    if (
      typeof body?.amount !== "undefined" ||
      typeof body?.amountBDT !== "undefined" ||
      typeof body?.amountUSD !== "undefined"
    ) {
      const normalized = normalizeAmounts({
        amount: body?.amount,
        currency: body?.currency || body?.originalCurrency || existing.originalCurrency,
        amountBDT: body?.amountBDT,
        amountUSD: body?.amountUSD,
        exchangeRate,
      });
      existing.amountBDT = normalized.amountBDT;
      existing.amountUSD = normalized.amountUSD;
      existing.originalCurrency = normalized.originalCurrency;
      existing.exchangeRate = normalized.exchangeRate;
    }

    if (body?.type === "credit" || body?.type === "debit") existing.type = body.type;
    if (typeof body?.category === "string") existing.category = body.category;
    if (typeof body?.date === "string" && body.date) existing.date = new Date(body.date);
    if (typeof body?.description === "string") existing.description = body.description.trim();
    if (typeof body?.customerName === "string") existing.customerName = body.customerName.trim();
    if (typeof body?.toolName === "string") existing.toolName = body.toolName.trim();
    if (typeof body?.investorName === "string") existing.investorName = body.investorName.trim();
    if (typeof body?.durationDays !== "undefined") {
      existing.durationDays = Math.max(0, Math.round(Number(body.durationDays) || 0));
    }
    if (typeof body?.durationLabel === "string") existing.durationLabel = body.durationLabel.trim();
    if (typeof body?.senderNumber === "string") existing.senderNumber = body.senderNumber.trim();
    if (typeof body?.trxId === "string") existing.trxId = body.trxId.trim();
    if (typeof body?.smsText === "string") existing.smsText = body.smsText.trim();
    if (typeof body?.notes === "string") existing.notes = body.notes.trim();

    if (typeof body?.accountId !== "undefined") {
      if (body.accountId && mongoose.Types.ObjectId.isValid(body.accountId)) {
        const acc = (await PaymentAccount.findById(body.accountId).lean()) as any;
        existing.accountId = acc ? acc._id : null;
        if (acc) existing.paymentProvider = acc.provider || "";
      } else {
        existing.accountId = null;
      }
    }
    if (typeof body?.userId !== "undefined") {
      existing.userId =
        body.userId && mongoose.Types.ObjectId.isValid(body.userId) ? body.userId : null;
    }
    if (typeof body?.toolId !== "undefined") {
      existing.toolId =
        body.toolId && mongoose.Types.ObjectId.isValid(body.toolId) ? body.toolId : null;
    }
    if (typeof body?.partnerId !== "undefined") {
      existing.partnerId =
        body.partnerId && mongoose.Types.ObjectId.isValid(body.partnerId) ? body.partnerId : null;
    }
    if (typeof body?.proofImage !== "undefined") {
      try {
        existing.proofImage = sanitizeProofImage(body.proofImage);
      } catch (imgErr: any) {
        return NextResponse.json({ error: imgErr.message }, { status: 400 });
      }
    }
    if (body?.accountPurchase && typeof body.accountPurchase === "object") {
      const ap = body.accountPurchase;
      existing.accountPurchase = {
        serviceName: String(ap.serviceName || "").trim(),
        accountEmail: String(ap.accountEmail || "").trim(),
        accountPassword: String(ap.accountPassword || "").trim(),
        accountDetails: String(ap.accountDetails || "").trim(),
        vendorSource: String(ap.vendorSource || "").trim(),
        vendorContact: String(ap.vendorContact || "").trim(),
        purchasedAt: ap.purchasedAt ? new Date(ap.purchasedAt) : existing.accountPurchase?.purchasedAt || new Date(),
        expiresAt: ap.expiresAt ? new Date(ap.expiresAt) : null,
      };
    }

    await existing.save();

    const populated = await LedgerTransaction.findById(existing._id)
      .populate("accountId", "name provider accountNumber accountType currency")
      .populate("userId", "name email customId")
      .populate("toolId", "name")
      .populate("partnerId", "name shareMode sharePercent")
      .lean();

    return NextResponse.json(populated);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to update entry" }, { status: 500 });
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await props.params;
    await dbConnect();
    const deleted = await LedgerTransaction.findByIdAndDelete(id);
    if (!deleted) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to delete entry" }, { status: 500 });
  }
}
