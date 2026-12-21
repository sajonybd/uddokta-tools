import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import Partner from "@/models/Partner";
import LedgerTransaction from "@/models/LedgerTransaction";

export const dynamic = "force-dynamic";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") return null;
  return user;
}

const SALES_CATS = new Set(["subscription_sale", "manual_access", "renewal", "other_income"]);
const NON_OPERATING_DEBITS = new Set(["refund", "partner_withdrawal", "profit_payout"]);

export async function GET() {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await dbConnect();
    const [partners, transactions] = await Promise.all([
      Partner.find({}).sort({ isActive: -1, createdAt: 1 }).lean(),
      LedgerTransaction.find({})
        .select("type category amountBDT amountUSD partnerId")
        .lean(),
    ]);

    let grossSalesBDT = 0;
    let grossSalesUSD = 0;
    let totalRefundBDT = 0;
    let totalRefundUSD = 0;
    let operatingExpenseBDT = 0;
    let operatingExpenseUSD = 0;
    let totalInvestedBDT = 0;
    let totalInvestedUSD = 0;

    const pStats = new Map<
      string,
      {
        investedBDT: number;
        investedUSD: number;
        withdrawnBDT: number;
        withdrawnUSD: number;
        profitPaidBDT: number;
        profitPaidUSD: number;
      }
    >();

    for (const tx of transactions as any[]) {
      const bdt = Number(tx.amountBDT || 0);
      const usd = Number(tx.amountUSD || 0);
      const pid = tx.partnerId ? String(tx.partnerId) : null;

      if (tx.type === "credit") {
        if (tx.category === "investment") {
          totalInvestedBDT += bdt;
          totalInvestedUSD += usd;
          if (pid) {
            const cur = pStats.get(pid) || {
              investedBDT: 0,
              investedUSD: 0,
              withdrawnBDT: 0,
              withdrawnUSD: 0,
              profitPaidBDT: 0,
              profitPaidUSD: 0,
            };
            cur.investedBDT += bdt;
            cur.investedUSD += usd;
            pStats.set(pid, cur);
          }
        } else if (SALES_CATS.has(tx.category)) {
          grossSalesBDT += bdt;
          grossSalesUSD += usd;
        }
      } else {
        if (tx.category === "refund") {
          totalRefundBDT += bdt;
          totalRefundUSD += usd;
        } else if (tx.category === "partner_withdrawal" || tx.category === "profit_payout") {
          if (pid) {
            const cur = pStats.get(pid) || {
              investedBDT: 0,
              investedUSD: 0,
              withdrawnBDT: 0,
              withdrawnUSD: 0,
              profitPaidBDT: 0,
              profitPaidUSD: 0,
            };
            if (tx.category === "partner_withdrawal") {
              cur.withdrawnBDT += bdt;
              cur.withdrawnUSD += usd;
            } else {
              cur.profitPaidBDT += bdt;
              cur.profitPaidUSD += usd;
            }
            pStats.set(pid, cur);
          }
        } else if (!NON_OPERATING_DEBITS.has(tx.category)) {
          operatingExpenseBDT += bdt;
          operatingExpenseUSD += usd;
        }
      }
    }

    const netProfitBDT = grossSalesBDT - totalRefundBDT - operatingExpenseBDT;
    const netProfitUSD = grossSalesUSD - totalRefundUSD - operatingExpenseUSD;

    const activePartners = partners.filter((p: any) => p.isActive !== false);
    const fixedSum = activePartners
      .filter((p: any) => p.shareMode === "fixed")
      .reduce((acc: number, p: any) => acc + Number(p.sharePercent || 0), 0);

    const enriched = partners.map((p: any) => {
      const s = pStats.get(String(p._id)) || {
        investedBDT: 0,
        investedUSD: 0,
        withdrawnBDT: 0,
        withdrawnUSD: 0,
        profitPaidBDT: 0,
        profitPaidUSD: 0,
      };
      const autoPercent =
        totalInvestedBDT > 0 ? (s.investedBDT / totalInvestedBDT) * 100 : 0;
      const effectiveSharePercent =
        p.shareMode === "fixed" ? Number(p.sharePercent || 0) : autoPercent;
      const profitShareBDT = (netProfitBDT * effectiveSharePercent) / 100;
      const profitShareUSD = (netProfitUSD * effectiveSharePercent) / 100;
      const netCapitalBDT = s.investedBDT - s.withdrawnBDT;
      const netCapitalUSD = s.investedUSD - s.withdrawnUSD;
      const payableProfitBDT = profitShareBDT - s.profitPaidBDT;
      const payableProfitUSD = profitShareUSD - s.profitPaidUSD;

      return {
        ...p,
        stats: {
          investedBDT: Math.round(s.investedBDT * 100) / 100,
          investedUSD: Math.round(s.investedUSD * 100) / 100,
          withdrawnBDT: Math.round(s.withdrawnBDT * 100) / 100,
          withdrawnUSD: Math.round(s.withdrawnUSD * 100) / 100,
          profitPaidBDT: Math.round(s.profitPaidBDT * 100) / 100,
          profitPaidUSD: Math.round(s.profitPaidUSD * 100) / 100,
          effectiveSharePercent: Math.round(effectiveSharePercent * 100) / 100,
          profitShareBDT: Math.round(profitShareBDT * 100) / 100,
          profitShareUSD: Math.round(profitShareUSD * 100) / 100,
          netCapitalBDT: Math.round(netCapitalBDT * 100) / 100,
          netCapitalUSD: Math.round(netCapitalUSD * 100) / 100,
          payableProfitBDT: Math.round(payableProfitBDT * 100) / 100,
          payableProfitUSD: Math.round(payableProfitUSD * 100) / 100,
        },
      };
    });

    const totalShareAssigned = enriched
      .filter((p: any) => p.isActive !== false)
      .reduce((acc: number, p: any) => acc + p.stats.effectiveSharePercent, 0);

    return NextResponse.json({
      partners: enriched,
      totals: {
        totalInvestedBDT: Math.round(totalInvestedBDT * 100) / 100,
        totalInvestedUSD: Math.round(totalInvestedUSD * 100) / 100,
        netProfitBDT: Math.round(netProfitBDT * 100) / 100,
        netProfitUSD: Math.round(netProfitUSD * 100) / 100,
        fixedShareSum: Math.round(fixedSum * 100) / 100,
        totalShareAssigned: Math.round(totalShareAssigned * 100) / 100,
      },
    });
  } catch (error) {
    console.error("Failed to fetch partners:", error);
    return NextResponse.json({ error: "Failed to fetch partners" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "Partner name is required" }, { status: 400 });
    }
    await dbConnect();
    const partner = await Partner.create({
      name,
      phone: String(body?.phone || "").trim(),
      email: String(body?.email || "").trim(),
      shareMode: body?.shareMode === "fixed" ? "fixed" : "auto_by_invest",
      sharePercent: Math.max(0, Math.min(100, Number(body?.sharePercent || 0) || 0)),
      notes: String(body?.notes || "").trim(),
      isActive: body?.isActive !== false,
    });
    return NextResponse.json(partner, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to create partner" }, { status: 500 });
  }
}
