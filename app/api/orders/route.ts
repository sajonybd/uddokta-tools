import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import Order from "@/models/Order";
import Package from "@/models/Package";
import Tool from "@/models/Tool";
import Coupon from "@/models/Coupon";
import Subscription from "@/models/Subscription";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import Setting from "@/models/Setting";
import PaymentAccount from "@/models/PaymentAccount";
import { sendCapiEvent } from "@/lib/capi";
import { sanitizeProofImage } from "@/lib/ledger-utils";

export async function GET(req: Request) {
  await dbConnect();
  const session = await getServerSession(authOptions);
  
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  
  const user = session.user as any;

  try {
    void Package.modelName;
    void Tool.modelName;
    void Coupon.modelName;
    const orders = await Order.find({ user: user.id })
      .populate('items.package')
      .populate('couponApplied')
      .sort({ createdAt: -1 });
    return NextResponse.json(orders);
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch orders" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  await dbConnect();
  const session = await getServerSession(authOptions);
  
  if (!session) {
      return NextResponse.json({ error: "Please login to place an order" }, { status: 401 });
  }
  
  const user = session.user as any;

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
    const {
      items,
      paymentMethod,
      paymentProof,
      couponCode,
      paymentAccountId,
      paymentProvider,
      senderNumber,
      trxId,
      proofSms,
      proofImage,
    } = await req.json();
    // items should be [{ packageId, ... }]

    // 1. Calculate Totals Server-Side for Security
    let totalAmount = 0;
    const finalItems = [];

    for (const item of items) {
        // Try Package first
        let targetItem = await Package.findById(item._id);
        let itemType = 'Package';
        
        if (!targetItem) {
            // Try Tool if Package not found
            targetItem = await Tool.findById(item._id);
            itemType = 'Tool';
        }

        if (!targetItem) continue;

        // Check if user already has an active subscription to this item
        const existingSub = await Subscription.findOne({
            user: user.id,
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
                        return NextResponse.json({ error: `Tool ${tool.name} (included in package ${targetItem.name}) has reached its maximum user limit of ${tool.max_slots} active users.` }, { status: 400 });
                    }
                }
            }
        }

        const durationMonths = item.durationMonths || 1;
        const pricePerMonth = targetItem.price;
        const subtotal = pricePerMonth * durationMonths;
        
        totalAmount += subtotal;
        finalItems.push({
            package: targetItem._id, 
            itemType: itemType,
            durationMonths: durationMonths,
            name: item.name || targetItem.name,
            price: pricePerMonth // Store per-month price for record
        });
    }

    // 2. Apply Coupon
    let discountAmount = 0;
    let couponId = null;

    if (couponCode) {
        const coupon = await Coupon.findOne({ code: couponCode });
        // TODO: Re-verify coupon validity here (call validate logic or duplicate it)
        // For now, assuming validated or trusting basic check + simple re-calc
        if (coupon && coupon.status === 'active') {
            couponId = coupon._id;
            if (coupon.discountType === 'flat') {
                discountAmount = coupon.discountAmount;
            } else {
                discountAmount = (totalAmount * coupon.discountAmount) / 100;
            }
            // Update used count
            await Coupon.findByIdAndUpdate(coupon._id, { $inc: { usedCount: 1 } });
        }
    }

    if (discountAmount > totalAmount) discountAmount = totalAmount; // Prevent negative
    const finalAmount = totalAmount - discountAmount;

    // 3. Determine Status
    // If Free (Total 0), auto-approve.
    // If Offline, status 'pending'.
    let status = 'pending';
    if (finalAmount === 0 || paymentMethod === 'free') {
        status = 'approved';
    }

    let safeProofImage = "";
    try {
      safeProofImage = sanitizeProofImage(proofImage);
    } catch (imgErr: any) {
      return NextResponse.json({ error: imgErr.message }, { status: 400 });
    }

    let resolvedAccountId: string | null = null;
    let resolvedProvider = typeof paymentProvider === "string" ? paymentProvider.trim() : "";
    if (paymentAccountId && typeof paymentAccountId === "string") {
      try {
        const acc = (await PaymentAccount.findById(paymentAccountId).lean()) as any;
        if (acc) {
          resolvedAccountId = String(acc._id);
          if (!resolvedProvider) resolvedProvider = acc.provider || "";
        }
      } catch {}
    }

    const cleanTrxId = typeof trxId === "string" ? trxId.trim() : "";
    const cleanSender = typeof senderNumber === "string" ? senderNumber.trim() : "";
    const cleanSms = typeof proofSms === "string" ? proofSms.trim() : "";
    const combinedProof =
      (typeof paymentProof === "string" && paymentProof.trim()) ||
      cleanTrxId ||
      cleanSms ||
      "";

    // 4. Create Order
    const order = await Order.create({
        user: user.id,
        items: finalItems,
        totalAmount,
        discountAmount,
        finalAmount,
        paymentMethod: finalAmount === 0 ? 'free' : paymentMethod,
        paymentProof: combinedProof,
        paymentAccountId: resolvedAccountId,
        paymentProvider: resolvedProvider,
        senderNumber: cleanSender,
        trxId: cleanTrxId,
        proofSms: cleanSms,
        proofImage: safeProofImage,
        status,
        couponApplied: couponId
    });

    // 5. If Approved (Free), Activate Subscription Immediately
    if (status === 'approved') {
        for (const item of finalItems) {
             const targetItem = item.itemType === 'Tool' 
                ? await Tool.findById(item.package)
                : await Package.findById(item.package);

             if (!targetItem) continue;

             // Calculate duration
             let durationDays = 30; // Default base
             
             if (targetItem.interval === 'lifetime') {
                 durationDays = 36500; // 100 years
             } else if (targetItem.interval === 'yearly') {
                 durationDays = 365 * (item.durationMonths || 1); // Respect year multipliers if any
             } else if (targetItem.interval === 'weekly') {
                 durationDays = 7 * (item.durationMonths || 1);
             } else if (targetItem.isTrial && (targetItem as any).trialDurationDays) {
                 durationDays = (targetItem as any).trialDurationDays;
             } else if (targetItem.isTrial || targetItem.price === 0) {
                 durationDays = 365; // User requested year instead of month for free tools
             } else {
                 // Monthly (default)
                 durationDays = 30 * (item.durationMonths || 1);
             }

            const startDate = new Date();
            const endDate = new Date();
            endDate.setDate(startDate.getDate() + durationDays);

            // Check if user already has an active subscription for this package in dedicated collection
            const existingSub = await Subscription.findOne({
                user: user.id,
                packageId: targetItem._id,
                status: 'active'
            });

            if (existingSub) {
                // Extend existing subscription
                const currentEnd = new Date(existingSub.endDate);
                const extendFrom = currentEnd > startDate ? currentEnd : startDate;
                const newEnd = new Date(extendFrom);
                newEnd.setDate(newEnd.getDate() + durationDays);
                existingSub.endDate = newEnd;
                existingSub.orderId = order._id;
                await existingSub.save();
            } else {
                // Create new subscription in dedicated collection
                await Subscription.create({
                    user: user.id,
                    packageId: targetItem._id,
                    itemType: item.itemType,
                    startDate,
                    endDate,
                    status: 'active',
                    orderId: order._id
                });
            }
        }
        try {
            const { processAffiliateCommission } = await import("@/lib/affiliate-utils");
            await processAffiliateCommission(order._id.toString());
        } catch (affErr) {
            console.error("Failed to process affiliate commission:", affErr);
        }
    }

    // 6. Server-Side CAPI Tracking (Purchase)
    try {
        const setting = await Setting.findOne({});
        if (setting && setting.facebookPixelId && setting.facebookCapiToken) {
            await sendCapiEvent(
                "Purchase",
                setting.facebookPixelId,
                setting.facebookCapiToken,
                {
                    email: user.email,
                    userId: user.id || user._id,
                    clientIp: req.headers.get("x-forwarded-for") || undefined,
                    userAgent: req.headers.get("user-agent") || undefined
                },
                {
                    value: finalAmount,
                    currency: "USD",
                    content_ids: finalItems.map(i => i.package.toString()),
                    content_type: "product",
                    order_id: order._id.toString()
                }
            );
        }
    } catch (e) {
        console.error("CAPI Tracking Error:", e);
    }

    return NextResponse.json({ success: true, orderId: order._id, status }, { status: 201 });

  } catch (error) {
    console.error("Order creation failed:", error);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}
