import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name for this user.'],
    maxlength: [60, 'Name cannot be more than 60 characters'],
  },
  email: {
    type: String,
    required: [true, 'Please provide an email for this user.'],
    unique: true,
  },
  password: {
    type: String,
    select: false, // Don't return password by default
  },
  image: {
    type: String,
  },
  phone: {
    type: String,
    sparse: true,
    unique: true,
  },
  phoneVerified: {
    type: Boolean,
    default: false,
  },
  provider: {
    type: String,
    default: 'credentials',
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user',
  },
  status: {
    type: String,
    enum: ['active', 'blocked'],
    default: 'active',
  },
  customId: {
    type: Number,
    unique: true,
  },
  referredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  maxDevices: {
    type: Number,
    default: 1,
  },
  isLocked: { type: Boolean, default: false },
  lockedUntil: { type: Date, default: null },
  lockReason: { type: String, default: null },
  forcePurgePending: { type: Boolean, default: false },
  lastActiveDeviceId: { type: String, default: null },
});

export default mongoose.models.User || mongoose.model('User', UserSchema);
