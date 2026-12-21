import mongoose from "mongoose";

const LedgerTransactionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["credit", "debit"],
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: [
        "subscription_sale",
        "manual_access",
        "renewal",
        "investment",
        "other_income",
        "account_purchase",
        "proxy_cost",
        "server_domain",
        "marketing",
        "affiliate_payout",
        "refund",
        "partner_withdrawal",
        "profit_payout",
        "other_expense",
      ],
      required: true,
      index: true,
    },
    accountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentAccount",
      default: null,
      index: true,
    },
    amountBDT: {
      type: Number,
      default: 0,
    },
    amountUSD: {
      type: Number,
      default: 0,
    },
    originalCurrency: {
      type: String,
      enum: ["BDT", "USD"],
      default: "BDT",
    },
    exchangeRate: {
      type: Number,
      default: 120,
    },
    date: {
      type: Date,
      default: Date.now,
      index: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    // Customer / Access credit metadata
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subscription",
      default: null,
    },
    toolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tool",
      default: null,
    },
    customerName: {
      type: String,
      default: "",
      trim: true,
    },
    toolName: {
      type: String,
      default: "",
      trim: true,
    },
    durationDays: {
      type: Number,
      default: 0,
    },
    durationLabel: {
      type: String,
      default: "",
      trim: true,
    },
    partnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Partner",
      default: null,
      index: true,
    },
    investorName: {
      type: String,
      default: "",
      trim: true,
    },
    paymentProvider: {
      type: String,
      default: "",
    },
    senderNumber: {
      type: String,
      default: "",
      trim: true,
    },
    trxId: {
      type: String,
      default: "",
      trim: true,
    },
    smsText: {
      type: String,
      default: "",
    },
    proofImage: {
      type: String,
      default: "",
    },
    // Admin account purchase debit metadata
    accountPurchase: {
      serviceName: { type: String, default: "" },
      accountEmail: { type: String, default: "" },
      accountPassword: { type: String, default: "" },
      accountDetails: { type: String, default: "" },
      vendorSource: { type: String, default: "" },
      vendorContact: { type: String, default: "" },
      purchasedAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
    },
    notes: {
      type: String,
      default: "",
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

LedgerTransactionSchema.index({ date: -1, createdAt: -1 });

export default mongoose.models.LedgerTransaction ||
  mongoose.model("LedgerTransaction", LedgerTransactionSchema);
