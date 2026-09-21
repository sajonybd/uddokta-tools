import mongoose, { Schema, Document } from "mongoose";

export interface ISecurityLog extends Document {
  userId?: mongoose.Types.ObjectId;
  deviceId?: string;
  eventType: 
    | "DEVICE_LIMIT_EXCEEDED" 
    | "MALICIOUS_EXTENSION_DETECTED" 
    | "REVERSE_ENGINEERING_ATTEMPT" 
    | "UNAUTHORIZED_OFFLINE_ACCESS"
    | "EXTENSION_UNINSTALLED";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  details: Record<string, any>;
  ip?: string;
  createdAt: Date;
}

const SecurityLogSchema = new Schema<ISecurityLog>({
  userId: { type: Schema.Types.ObjectId, ref: "User", index: true },
  deviceId: { type: String, index: true },
  eventType: { type: String, required: true, index: true },
  severity: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"], default: "MEDIUM" },
  details: { type: Schema.Types.Mixed },
  ip: { type: String },
  createdAt: { type: Date, default: Date.now, expires: "90d" } // 90 days auto-cleanup TTL
});

export default mongoose.models.SecurityLog || mongoose.model<ISecurityLog>("SecurityLog", SecurityLogSchema);
