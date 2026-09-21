import mongoose, { Schema, Document } from "mongoose";

export interface IUserDevice extends Document {
  deviceId: string; // Persistent UUID from chrome.storage.local
  userId: mongoose.Types.ObjectId;
  browserInfo?: string;
  osInfo?: string;
  lastIp?: string;
  extensionVersion?: string;
  status: "ACTIVE" | "INACTIVE" | "UNINSTALLED" | "REVOKED";
  lastSeenAt: Date;
  createdAt: Date;
}

const UserDeviceSchema = new Schema<IUserDevice>({
  deviceId: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  browserInfo: { type: String },
  osInfo: { type: String },
  lastIp: { type: String },
  extensionVersion: { type: String, default: "1.0.5" },
  status: { 
    type: String, 
    enum: ["ACTIVE", "INACTIVE", "UNINSTALLED", "REVOKED"], 
    default: "ACTIVE" 
  },
  lastSeenAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});

UserDeviceSchema.index({ userId: 1, status: 1 });
export default mongoose.models.UserDevice || mongoose.model<IUserDevice>("UserDevice", UserDeviceSchema);
