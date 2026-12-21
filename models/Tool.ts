import mongoose from 'mongoose';

const ToolSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name for this tool.'],
    maxlength: [60, 'Name cannot be more than 60 characters'],
  },
  description: {
    type: String,
    required: [true, 'Please provide a description.'],
  },
  url: {
    type: String,
    // URL is optional if linkedPage is present. Logic handled in validation or application layer.
  },
  linkedPage: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CustomPage',
  },
  loginMethod: {
    type: String,
    enum: ['none', 'cookies', 'localstorage', 'indexeddb', 'cloud'],
    default: 'none',
  },
  loginData: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  icon: {
    type: String,
    // Store URL or icon name
  },
  category: {
    type: String,
    required: [true, 'Please provide a category.'],
  },
  status: {
    type: String,
    enum: ['active', 'maintenance', 'inactive', 'down', 'stock_out'],
    default: 'active',
  },
  visibility: {
    type: String,
    enum: ['public', 'private'],
    default: 'public',
  },
  available_slots: {
    type: Number,
    default: 0,
  },
  price: {
    type: Number,
    default: 0,
  },
  interval: {
    type: String,
    enum: ['weekly', 'monthly', 'yearly', 'lifetime'],
    default: 'monthly',
  },
  packageId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Package',
  },
  max_slots: {
    type: Number,
    default: 0,
  },
  position: {
    type: Number,
    default: 0,
  },
  maintenance_message: {
    type: String,
  },
  image: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  thirdPartyUpdateUrl: {
    type: String,
    default: "",
  },
  // Per-tool (per-account) User-Agent & dedicated Proxy / Auto-Failover Pool
  extensionUserAgent: {
    type: String,
    default: "",
  },
  useCustomProxy: {
    type: Boolean,
    default: false,
  },
  proxyEnabled: {
    type: Boolean,
    default: true,
  },
  proxyScheme: {
    type: String,
    enum: ["http", "https"],
    default: "http",
  },
  proxyHost: {
    type: String,
    default: "",
  },
  proxyPort: {
    type: Number,
    default: 0,
  },
  proxyUsername: {
    type: String,
    default: "",
  },
  proxyPassword: {
    type: String,
    default: "",
  },
  proxyPool: {
    type: [
      {
        _id: false,
        id: { type: String, required: true },
        label: { type: String, default: "" },
        scheme: { type: String, enum: ["http", "https"], default: "http" },
        host: { type: String, required: true },
        port: { type: Number, required: true },
        username: { type: String, default: "" },
        password: { type: String, default: "" },
        enabled: { type: Boolean, default: true },
        status: {
          type: String,
          enum: ["healthy", "exhausted", "error", "unknown"],
          default: "unknown",
        },
        lastError: { type: String, default: "" },
        lastIp: { type: String, default: "" },
        lastLoc: { type: String, default: "" },
        lastCheckedAt: { type: Date, default: null },
        cooldownUntil: { type: Date, default: null },
      },
    ],
    default: [],
  },
  proxyCooldownHours: {
    type: Number,
    default: 6,
  },
});

// Fix for Next.js hot reload: ensure new fields are added to cached model
if (mongoose.models.Tool) {
    const schema = mongoose.models.Tool.schema;
    if (!schema.path('price')) {
        schema.add({ 
            price: { type: Number, default: 0 },
            interval: { type: String, enum: ['weekly', 'monthly', 'yearly', 'lifetime'], default: 'monthly' },
            packageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Package' }
        });
        console.log("Hot-patched Tool schema with new fields");
    }
    if (!schema.path('loginMethod')) {
        schema.add({
            loginMethod: { type: String, enum: ['none', 'cookies', 'localstorage', 'indexeddb', 'cloud'], default: 'none' },
            loginData: { type: mongoose.Schema.Types.Mixed, default: null }
        });
    }
    if (!schema.path('position')) {
        schema.add({
            position: { type: Number, default: 0 }
        });
    }
    if (!schema.path('thirdPartyUpdateUrl')) {
        schema.add({
            thirdPartyUpdateUrl: { type: String, default: "" }
        });
    }
    if (!schema.path('useCustomProxy')) {
        schema.add({
            extensionUserAgent: { type: String, default: "" },
            useCustomProxy: { type: Boolean, default: false },
            proxyEnabled: { type: Boolean, default: true },
            proxyScheme: { type: String, enum: ["http", "https"], default: "http" },
            proxyHost: { type: String, default: "" },
            proxyPort: { type: Number, default: 0 },
            proxyUsername: { type: String, default: "" },
            proxyPassword: { type: String, default: "" },
            proxyPool: { type: Array, default: [] },
            proxyCooldownHours: { type: Number, default: 6 },
        });
    }
}

export default mongoose.models.Tool || mongoose.model('Tool', ToolSchema);
