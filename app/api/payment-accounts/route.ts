import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import PaymentAccount from "@/models/PaymentAccount";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await dbConnect();
    const accounts = await PaymentAccount.find({
      isActive: true,
      showOnCheckout: true,
    })
      .select("name provider accountNumber accountType currency instructions")
      .sort({ provider: 1, createdAt: 1 })
      .lean();

    return NextResponse.json(accounts);
  } catch (error) {
    console.error("Failed to load payment accounts:", error);
    return NextResponse.json({ error: "Failed to load payment accounts" }, { status: 500 });
  }
}
