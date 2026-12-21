import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import PaymentAccount from "@/models/PaymentAccount";
import LedgerTransaction from "@/models/LedgerTransaction";

export const dynamic = "force-dynamic";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") return null;
  return user;
}

export async function GET() {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await dbConnect();
    const [accounts, aggregates] = await Promise.all([
      PaymentAccount.find({}).sort({ isActive: -1, createdAt: 1 }).lean(),
      LedgerTransaction.aggregate([
        { $match: { accountId: { $ne: null } } },
        {
          $group: {
            _id: { accountId: "$accountId", type: "$type" },
            totalBDT: { $sum: "$amountBDT" },
            totalUSD: { $sum: "$amountUSD" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const statMap = new Map<
      string,
      { creditBDT: number; debitBDT: number; creditUSD: number; debitUSD: number; txCount: number }
    >();

    for (const row of aggregates) {
      const accId = String(row._id.accountId);
      const cur = statMap.get(accId) || {
        creditBDT: 0,
        debitBDT: 0,
        creditUSD: 0,
        debitUSD: 0,
        txCount: 0,
      };
      if (row._id.type === "credit") {
        cur.creditBDT += row.totalBDT || 0;
        cur.creditUSD += row.totalUSD || 0;
      } else {
        cur.debitBDT += row.totalBDT || 0;
        cur.debitUSD += row.totalUSD || 0;
      }
      cur.txCount += row.count || 0;
      statMap.set(accId, cur);
    }

    const enriched = accounts.map((acc: any) => {
      const s = statMap.get(String(acc._id)) || {
        creditBDT: 0,
        debitBDT: 0,
        creditUSD: 0,
        debitUSD: 0,
        txCount: 0,
      };
      const opening = Number(acc.openingBalance || 0);
      const isUsd = acc.currency === "USD";
      const currentBalance = isUsd
        ? opening + s.creditUSD - s.debitUSD
        : opening + s.creditBDT - s.debitBDT;
      return {
        ...acc,
        stats: {
          creditBDT: Math.round(s.creditBDT * 100) / 100,
          debitBDT: Math.round(s.debitBDT * 100) / 100,
          creditUSD: Math.round(s.creditUSD * 100) / 100,
          debitUSD: Math.round(s.debitUSD * 100) / 100,
          txCount: s.txCount,
          currentBalance: Math.round(currentBalance * 100) / 100,
        },
      };
    });

    return NextResponse.json(enriched);
  } catch (error) {
    console.error("Failed to fetch accounts:", error);
    return NextResponse.json({ error: "Failed to fetch accounts" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "Account name is required" }, { status: 400 });
    }

    await dbConnect();
    const account = await PaymentAccount.create({
      name,
      provider: body?.provider || "bkash",
      accountNumber: String(body?.accountNumber || "").trim(),
      accountType: body?.accountType || "personal",
      currency: body?.currency === "USD" ? "USD" : "BDT",
      openingBalance: Number(body?.openingBalance || 0) || 0,
      instructions: String(body?.instructions || "").trim(),
      notes: String(body?.notes || "").trim(),
      isActive: body?.isActive !== false,
      showOnCheckout: body?.showOnCheckout !== false,
    });

    return NextResponse.json(account, { status: 201 });
  } catch (error: any) {
    console.error("Create account failed:", error);
    return NextResponse.json({ error: error?.message || "Failed to create account" }, { status: 500 });
  }
}
