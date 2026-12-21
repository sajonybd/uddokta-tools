import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import LedgerTransaction from "@/models/LedgerTransaction";
import PaymentAccount from "@/models/PaymentAccount";
import User from "@/models/User";
import Tool from "@/models/Tool";
import Partner from "@/models/Partner";
import { getBdtExchangeRate, normalizeAmounts, sanitizeProofImage } from "@/lib/ledger-utils";

export const dynamic = "force-dynamic";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") return null;
  return user;
}

const SALES_CATS = new Set(["subscription_sale", "manual_access", "renewal", "other_income"]);
const PARTNER_DEBIT_CATS = new Set(["partner_withdrawal", "profit_payout"]);

export async function GET(req: Request) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await dbConnect();
    void PaymentAccount.modelName;
    void User.modelName;
    void Tool.modelName;
    void Partner.modelName;

    const url = new URL(req.url);
    const type = url.searchParams.get("type");
    const category = url.searchParams.get("category");
    const accountId = url.searchParams.get("accountId");
    const partnerId = url.searchParams.get("partnerId");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const q = (url.searchParams.get("q") || "").trim();

    const filter: Record<string, any> = {};
    if (type === "credit" || type === "debit") filter.type = type;
    if (category && category !== "all") filter.category = category;
    if (accountId && accountId !== "all" && mongoose.Types.ObjectId.isValid(accountId)) {
      filter.accountId = new mongoose.Types.ObjectId(accountId);
    }
    if (partnerId && partnerId !== "all" && mongoose.Types.ObjectId.isValid(partnerId)) {
      filter.partnerId = new mongoose.Types.ObjectId(partnerId);
    }
    if (from || to) {
      filter.date = {};
      if (from) filter.date.$gte = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        filter.date.$lte = end;
      }
    }
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { description: rx },
        { trxId: rx },
        { senderNumber: rx },
        { smsText: rx },
        { notes: rx },
        { customerName: rx },
        { toolName: rx },
        { investorName: rx },
        { durationLabel: rx },
        { "accountPurchase.serviceName": rx },
        { "accountPurchase.accountEmail": rx },
        { "accountPurchase.vendorSource": rx },
      ];
    }

    const [transactions, exchangeRate] = await Promise.all([
      LedgerTransaction.find(filter)
        .populate("accountId", "name provider accountNumber accountType currency")
        .populate("userId", "name email customId")
        .populate("toolId", "name")
        .populate("partnerId", "name shareMode sharePercent")
        .sort({ date: -1, createdAt: -1 })
        .limit(1000)
        .lean(),
      getBdtExchangeRate(),
    ]);

    let totalCreditBDT = 0;
    let totalCreditUSD = 0;
    let totalDebitBDT = 0;
    let totalDebitUSD = 0;
    let grossSalesBDT = 0;
    let grossSalesUSD = 0;
    let totalRefundBDT = 0;
    let totalRefundUSD = 0;
    let operatingExpenseBDT = 0;
    let operatingExpenseUSD = 0;
    let accountPurchaseBDT = 0;
    let accountPurchaseUSD = 0;
    let totalInvestmentBDT = 0;
    let totalInvestmentUSD = 0;
    let totalPartnerPayoutBDT = 0;
    let totalPartnerPayoutUSD = 0;

    const toolMap = new Map<
      string,
      {
        toolName: string;
        grossSalesBDT: number;
        grossSalesUSD: number;
        refundBDT: number;
        refundUSD: number;
        expenseBDT: number;
        expenseUSD: number;
        salesCount: number;
        refundCount: number;
      }
    >();

    for (const tx of transactions as any[]) {
      const bdt = Number(tx.amountBDT || 0);
      const usd = Number(tx.amountUSD || 0);
      const tName = (tx.toolId?.name || tx.toolName || tx.accountPurchase?.serviceName || "").trim();

      if (tx.type === "credit") {
        totalCreditBDT += bdt;
        totalCreditUSD += usd;
        if (tx.category === "investment") {
          totalInvestmentBDT += bdt;
          totalInvestmentUSD += usd;
        } else if (SALES_CATS.has(tx.category)) {
          grossSalesBDT += bdt;
          grossSalesUSD += usd;
          if (tName) {
            const cur = toolMap.get(tName) || {
              toolName: tName,
              grossSalesBDT: 0,
              grossSalesUSD: 0,
              refundBDT: 0,
              refundUSD: 0,
              expenseBDT: 0,
              expenseUSD: 0,
              salesCount: 0,
              refundCount: 0,
            };
            cur.grossSalesBDT += bdt;
            cur.grossSalesUSD += usd;
            cur.salesCount += 1;
            toolMap.set(tName, cur);
          }
        }
      } else {
        totalDebitBDT += bdt;
        totalDebitUSD += usd;
        if (tx.category === "refund") {
          totalRefundBDT += bdt;
          totalRefundUSD += usd;
          if (tName) {
            const cur = toolMap.get(tName) || {
              toolName: tName,
              grossSalesBDT: 0,
              grossSalesUSD: 0,
              refundBDT: 0,
              refundUSD: 0,
              expenseBDT: 0,
              expenseUSD: 0,
              salesCount: 0,
              refundCount: 0,
            };
            cur.refundBDT += bdt;
            cur.refundUSD += usd;
            cur.refundCount += 1;
            toolMap.set(tName, cur);
          }
        } else if (PARTNER_DEBIT_CATS.has(tx.category)) {
          totalPartnerPayoutBDT += bdt;
          totalPartnerPayoutUSD += usd;
        } else {
          operatingExpenseBDT += bdt;
          operatingExpenseUSD += usd;
          if (tx.category === "account_purchase") {
            accountPurchaseBDT += bdt;
            accountPurchaseUSD += usd;
          }
          if (tName) {
            const cur = toolMap.get(tName) || {
              toolName: tName,
              grossSalesBDT: 0,
              grossSalesUSD: 0,
              refundBDT: 0,
              refundUSD: 0,
              expenseBDT: 0,
              expenseUSD: 0,
              salesCount: 0,
              refundCount: 0,
            };
            cur.expenseBDT += bdt;
            cur.expenseUSD += usd;
            toolMap.set(tName, cur);
          }
        }
      }
    }

    const netRevenueBDT = grossSalesBDT - totalRefundBDT;
    const netRevenueUSD = grossSalesUSD - totalRefundUSD;
    const netProfitBDT = netRevenueBDT - operatingExpenseBDT;
    const netProfitUSD = netRevenueUSD - operatingExpenseUSD;

    const toolBreakdown = Array.from(toolMap.values())
      .map((row) => ({
        ...row,
        netRevenueBDT: Math.round((row.grossSalesBDT - row.refundBDT) * 100) / 100,
        netRevenueUSD: Math.round((row.grossSalesUSD - row.refundUSD) * 100) / 100,
        profitBDT: Math.round((row.grossSalesBDT - row.refundBDT - row.expenseBDT) * 100) / 100,
        profitUSD: Math.round((row.grossSalesUSD - row.refundUSD - row.expenseUSD) * 100) / 100,
      }))
      .sort((a, b) => b.netRevenueBDT - a.netRevenueBDT);

    return NextResponse.json({
      exchangeRate,
      summary: {
        totalCreditBDT: Math.round(totalCreditBDT * 100) / 100,
        totalCreditUSD: Math.round(totalCreditUSD * 100) / 100,
        totalDebitBDT: Math.round(totalDebitBDT * 100) / 100,
        totalDebitUSD: Math.round(totalDebitUSD * 100) / 100,
        netBDT: Math.round((totalCreditBDT - totalDebitBDT) * 100) / 100,
        netUSD: Math.round((totalCreditUSD - totalDebitUSD) * 100) / 100,
        grossSalesBDT: Math.round(grossSalesBDT * 100) / 100,
        grossSalesUSD: Math.round(grossSalesUSD * 100) / 100,
        totalRefundBDT: Math.round(totalRefundBDT * 100) / 100,
        totalRefundUSD: Math.round(totalRefundUSD * 100) / 100,
        netRevenueBDT: Math.round(netRevenueBDT * 100) / 100,
        netRevenueUSD: Math.round(netRevenueUSD * 100) / 100,
        operatingExpenseBDT: Math.round(operatingExpenseBDT * 100) / 100,
        operatingExpenseUSD: Math.round(operatingExpenseUSD * 100) / 100,
        netProfitBDT: Math.round(netProfitBDT * 100) / 100,
        netProfitUSD: Math.round(netProfitUSD * 100) / 100,
        accountPurchaseBDT: Math.round(accountPurchaseBDT * 100) / 100,
        accountPurchaseUSD: Math.round(accountPurchaseUSD * 100) / 100,
        totalInvestmentBDT: Math.round(totalInvestmentBDT * 100) / 100,
        totalInvestmentUSD: Math.round(totalInvestmentUSD * 100) / 100,
        totalPartnerPayoutBDT: Math.round(totalPartnerPayoutBDT * 100) / 100,
        totalPartnerPayoutUSD: Math.round(totalPartnerPayoutUSD * 100) / 100,
        count: transactions.length,
      },
      toolBreakdown,
      transactions,
    });
  } catch (error) {
    console.error("Failed to fetch ledger:", error);
    return NextResponse.json({ error: "Failed to fetch ledger" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await checkAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const type = body?.type === "debit" ? "debit" : "credit";
    const category = String(
      body?.category || (type === "debit" ? "account_purchase" : "other_income")
    );

    await dbConnect();
    const defaultRate = await getBdtExchangeRate();
    const exchangeRate =
      Number(body?.exchangeRate) > 0 ? Number(body.exchangeRate) : defaultRate;

    const normalized = normalizeAmounts({
      amount: body?.amount,
      currency: body?.currency || body?.originalCurrency,
      amountBDT: body?.amountBDT,
      amountUSD: body?.amountUSD,
      exchangeRate,
    });

    if (normalized.amountBDT <= 0 && normalized.amountUSD <= 0) {
      return NextResponse.json({ error: "Amount must be greater than 0" }, { status: 400 });
    }

    let proofImage = "";
    try {
      proofImage = sanitizeProofImage(body?.proofImage);
    } catch (imgErr: any) {
      return NextResponse.json({ error: imgErr.message }, { status: 400 });
    }

    let accountId: string | null = null;
    let paymentProvider = String(body?.paymentProvider || "");
    if (body?.accountId && mongoose.Types.ObjectId.isValid(body.accountId)) {
      const acc = (await PaymentAccount.findById(body.accountId).lean()) as any;
      if (acc) {
        accountId = String(acc._id);
        if (!paymentProvider) paymentProvider = acc.provider || "";
      }
    }

    let customerName = String(body?.customerName || "").trim();
    const userId =
      body?.userId && mongoose.Types.ObjectId.isValid(body.userId) ? body.userId : null;
    if (userId && !customerName) {
      const u = (await User.findById(userId).select("name email").lean()) as any;
      if (u) customerName = u.name || u.email || "";
    }

    let toolName = String(body?.toolName || "").trim();
    const toolId =
      body?.toolId && mongoose.Types.ObjectId.isValid(body.toolId) ? body.toolId : null;
    if (toolId && !toolName) {
      const t = (await Tool.findById(toolId).select("name").lean()) as any;
      if (t) toolName = t.name || "";
    }

    let investorName = String(body?.investorName || "").trim();
    const partnerId =
      body?.partnerId && mongoose.Types.ObjectId.isValid(body.partnerId) ? body.partnerId : null;
    if (partnerId && !investorName) {
      const p = (await Partner.findById(partnerId).select("name").lean()) as any;
      if (p) investorName = p.name || "";
    }

    const durationDays = Math.max(0, Math.round(Number(body?.durationDays || 0) || 0));
    const durationLabel = String(
      body?.durationLabel || (durationDays > 0 ? `${durationDays} Days` : "")
    ).trim();

    const ap = body?.accountPurchase || {};
    const tx = await LedgerTransaction.create({
      type,
      category,
      accountId,
      amountBDT: normalized.amountBDT,
      amountUSD: normalized.amountUSD,
      originalCurrency: normalized.originalCurrency,
      exchangeRate: normalized.exchangeRate,
      date: body?.date ? new Date(body.date) : new Date(),
      description: String(body?.description || "").trim(),
      userId,
      orderId:
        body?.orderId && mongoose.Types.ObjectId.isValid(body.orderId) ? body.orderId : null,
      toolId,
      customerName,
      toolName,
      durationDays,
      durationLabel,
      partnerId,
      investorName,
      paymentProvider,
      senderNumber: String(body?.senderNumber || "").trim(),
      trxId: String(body?.trxId || "").trim(),
      smsText: String(body?.smsText || "").trim(),
      proofImage,
      accountPurchase:
        category === "account_purchase"
          ? {
              serviceName: String(ap.serviceName || toolName || "").trim(),
              accountEmail: String(ap.accountEmail || "").trim(),
              accountPassword: String(ap.accountPassword || "").trim(),
              accountDetails: String(ap.accountDetails || "").trim(),
              vendorSource: String(ap.vendorSource || "").trim(),
              vendorContact: String(ap.vendorContact || "").trim(),
              purchasedAt: ap.purchasedAt ? new Date(ap.purchasedAt) : new Date(),
              expiresAt: ap.expiresAt ? new Date(ap.expiresAt) : null,
            }
          : undefined,
      notes: String(body?.notes || "").trim(),
      createdBy: admin.id || admin._id || null,
    });

    const populated = await LedgerTransaction.findById(tx._id)
      .populate("accountId", "name provider accountNumber accountType currency")
      .populate("userId", "name email customId")
      .populate("toolId", "name")
      .populate("partnerId", "name shareMode sharePercent")
      .lean();

    return NextResponse.json(populated, { status: 201 });
  } catch (error: any) {
    console.error("Create ledger tx failed:", error);
    return NextResponse.json({ error: error?.message || "Failed to create entry" }, { status: 500 });
  }
}
