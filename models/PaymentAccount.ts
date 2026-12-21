import mongoose from "mongoose";

const PaymentAccountSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Account name is required"],
      trim: true,
    },
    provider: {
      type: String,
      enum: ["bkash", "nagad", "rocket", "bank", "card", "crypto", "cash", "other"],
      default: "bkash",
      required: true,
    },
    accountNumber: {
      type: String,
      default: "",
      trim: true,
    },
    accountType: {
      type: String,
      enum: ["personal", "agent", "merchant", "bank", "wallet", "other"],
      default: "personal",
    },
    currency: {
      type: String,
      enum: ["BDT", "USD"],
      default: "BDT",
    },
    openingBalance: {
      type: Number,
      default: 0,
    },
    instructions: {
      type: String,
      default: "",
    },
    notes: {
      type: String,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    showOnCheckout: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.models.PaymentAccount ||
  mongoose.model("PaymentAccount", PaymentAccountSchema);
