import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import Package from "@/models/Package";
import Tool from "@/models/Tool";
import Subscription from "@/models/Subscription";
import PaymentAccount from "@/models/PaymentAccount";
import LedgerTransaction from "@/models/LedgerTransaction";
import { getBdtExchangeRate, normalizeAmounts, sanitizeProofImage } from "@/lib/ledger-utils";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  
  if (!session || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = params;
  const body = await req.json();
  const { packageId, durationDays, isTrial, itemType, recordPayment } = body;

  await dbConnect();

  // Helper to count active users for a tool
  const getActiveUserCountForTool = async (toolId: string) => {
    const activeSubs = await Subscription.find({
      status: "active",
      endDate: { $gt: new Date() }
    }).lean();

    const packages = await Package.find({}).lean();
    
    const parentPackageIds = packages
      .filter((pkg: any) => pkg.tools && pkg.tools.map((id: any) => id.toString()).includes(toolId))
      .map((pkg: any) => pkg._id.toString());

    const matchingSubs = activeSubs.filter((sub: any) => {
      const targetIdStr = sub.packageId?.toString();
      if (sub.itemType === 'Tool') {
        return targetIdStr === toolId;
      } else {
        return parentPackageIds.includes(targetIdStr);
      }
    });

    const uniqueUsers = new Set(matchingSubs.map((sub: any) => sub.user?.toString()));
    return uniqueUsers.size;
  };

  try {
    const targetItem = itemType === 'Tool' 
        ? await Tool.findById(packageId)
        : await Package.findById(packageId);

    if (!targetItem) {
        return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    // Check for existing active subscription
    const existingSub = await Subscription.findOne({
        user: id,
        packageId: targetItem._id,
        status: 'active'
    });

    // Enforce max_slots check
    if (itemType === 'Tool') {
        if (targetItem.max_slots > 0) {
            const activeCount = await getActiveUserCountForTool(targetItem._id.toString());
            const userHasActiveSub = existingSub ? true : false;
            if (!userHasActiveSub && activeCount >= targetItem.max_slots) {
                return NextResponse.json({ error: `Tool ${targetItem.name} has reached its maximum user limit of ${targetItem.max_slots} active users.` }, { status: 400 });
            }
        }
    } else {
        for (const toolId of (targetItem.tools || [])) {
            const tool = await Tool.findById(toolId);
            if (tool && tool.max_slots > 0) {
                const activeCount = await getActiveUserCountForTool(tool._id.toString());
                const userHasActiveSub = existingSub ? true : false;
                if (!userHasActiveSub && activeCount >= tool.max_slots) {
                    return NextResponse.json({ error: `Tool ${tool.name} (included in package) has reached its maximum user limit of ${tool.max_slots} active users.` }, { status: 400 });
                }
            }
        }
    }

    // Calculate dates
    const startDate = new Date();
    const endDate = new Date();
    
    if (durationDays) {
        endDate.setDate(startDate.getDate() + Number(durationDays));
    } else {
        // Standard package duration logic
        if (targetItem.interval === 'lifetime') {
            endDate.setFullYear(startDate.getFullYear() + 100);
        } else if (targetItem.interval === 'yearly' || targetItem.price === 0 || targetItem.isTrial) {
            endDate.setFullYear(startDate.getFullYear() + 1);
        } else {
            endDate.setMonth(startDate.getMonth() + 1);
        }
    }
    let savedSubId: any = null;
    if (existingSub) {
        const currentEnd = new Date(existingSub.endDate);
        const extendFrom = currentEnd > startDate ? currentEnd : startDate;
        const newEnd = new Date(extendFrom);
        newEnd.setDate(newEnd.getDate() + (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
        existingSub.endDate = newEnd;
        await existingSub.save();
        savedSubId = existingSub._id;
    } else {
        const createdSub = await Subscription.create({
            user: id,
            packageId: targetItem._id,
            itemType: itemType || 'Package',
            startDate: startDate,
            endDate: endDate,
            status: 'active',
            autoRenew: false
        });
        savedSubId = createdSub._id;
    }

    // Optional: record manual payment directly in Debit/Credit ledger
    if (recordPayment && Number(recordPayment.amount) > 0) {
        try {
            const rate = await getBdtExchangeRate();
            const amounts = normalizeAmounts({
                amount: recordPayment.amount,
                currency: recordPayment.currency || "BDT",
                exchangeRate: rate,
            });
            let proofImage = "";
            try {
                proofImage = sanitizeProofImage(recordPayment.proofImage);
            } catch {}

            let provider = "";
            if (recordPayment.accountId) {
                const acc = (await PaymentAccount.findById(recordPayment.accountId).lean()) as any;
                if (acc) provider = acc.provider || "";
            }
            const adminUser = session.user as any;
            const targetUser = (await User.findById(id).select("name email").lean()) as any;
            const daysNum = Number(durationDays || 30);
            const durLabel =
              daysNum >= 36500
                ? "Lifetime"
                : daysNum === 365
                ? "1 Year"
                : daysNum % 30 === 0
                ? `${daysNum / 30} Month${daysNum / 30 > 1 ? "s" : ""}`
                : `${daysNum} Days`;
            await LedgerTransaction.create({
                type: "credit",
                category: "manual_access",
                accountId: recordPayment.accountId || null,
                amountBDT: amounts.amountBDT,
                amountUSD: amounts.amountUSD,
                originalCurrency: amounts.originalCurrency,
                exchangeRate: amounts.exchangeRate,
                date: new Date(),
                description: `Manual access: ${targetItem.name} (${durLabel})`,
                userId: id,
                subscriptionId: savedSubId,
                toolId: itemType === "Tool" ? targetItem._id : null,
                customerName: targetUser?.name || targetUser?.email || "",
                toolName: targetItem.name || "",
                durationDays: daysNum,
                durationLabel: durLabel,
                paymentProvider: provider,
                senderNumber: String(recordPayment.senderNumber || "").trim(),
                trxId: String(recordPayment.trxId || "").trim(),
                smsText: String(recordPayment.smsText || "").trim(),
                proofImage,
                notes: String(recordPayment.notes || "").trim(),
                createdBy: adminUser?.id || adminUser?._id || null,
            });
        } catch (ledgerErr) {
            console.error("Failed to record manual access payment in ledger:", ledgerErr);
        }
    }

    // Return user with populated subscription details from the new collection
    const user = await User.findById(id).lean();
    const subscriptions = await Subscription.find({ user: id }).populate('packageId');
    
    return NextResponse.json({ ...user, subscriptions });

  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to assign subscription" }, { status: 500 });
  }
}

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
    const params = await props.params;
    const session = await getServerSession(authOptions);
  
    if (!session || (session.user as any).role !== "admin") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await dbConnect();
    const user = await User.findById(params.id).lean();
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const subscriptions = await Subscription.find({ user: params.id }).populate('packageId');
    
    return NextResponse.json({ ...user, subscriptions });
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = params;
  const body = await req.json();
  const { subId } = body;

  await dbConnect();
  try {
      await Subscription.findByIdAndDelete(subId);
      
      const user = await User.findById(id).lean();
      const subscriptions = await Subscription.find({ user: id }).populate('packageId');
      return NextResponse.json({ ...user, subscriptions });
  } catch(e) {
      return NextResponse.json({ error: "Failed to delete subscription" }, { status: 500 });
  }
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any).role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  
  const { id } = params;
  const body = await req.json();
  const { subId, endDate, status } = body;

  await dbConnect();
  try {
        await Subscription.findByIdAndUpdate(subId, { 
            endDate: new Date(endDate),
            status: status
        });

        const user = await User.findById(id).lean();
        const subscriptions = await Subscription.find({ user: id }).populate('packageId');
        return NextResponse.json({ ...user, subscriptions });
  } catch (e) {
      console.error(e);
      return NextResponse.json({ error: "Failed to update subscription" }, { status: 500 });
  }
}

