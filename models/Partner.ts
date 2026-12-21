import mongoose from "mongoose";

const PartnerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Partner/Investor name is required"],
      trim: true,
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    email: {
      type: String,
      default: "",
      trim: true,
    },
    shareMode: {
      type: String,
      enum: ["auto_by_invest", "fixed"],
      default: "auto_by_invest",
    },
    sharePercent: {
      type: Number,
      default: 0,
    },
    notes: {
      type: String,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.models.Partner || mongoose.model("Partner", PartnerSchema);
