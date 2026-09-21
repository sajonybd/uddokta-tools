import mongoose, { Document, Model } from 'mongoose';

export interface IAdminActivityLog extends Document {
  adminId: mongoose.Types.ObjectId;
  action: string;
  targetId?: mongoose.Types.ObjectId | string;
  targetModel?: string; // e.g. "User", "Order", "Device"
  details: Record<string, any>;
  ip: string;
  createdAt: Date;
}

const AdminActivityLogSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true },
  targetId: { type: mongoose.Schema.Types.Mixed },
  targetModel: { type: String },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  ip: { type: String, default: 'unknown' }
}, { 
  timestamps: { createdAt: true, updatedAt: false }
});

const AdminActivityLog: Model<IAdminActivityLog> = mongoose.models.AdminActivityLog || mongoose.model<IAdminActivityLog>('AdminActivityLog', AdminActivityLogSchema);
export default AdminActivityLog;
