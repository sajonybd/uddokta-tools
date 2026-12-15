import mongoose from 'mongoose';

const SettingSchema = new mongoose.Schema({
  siteName: {
    type: String,
    default: "UddoktaBD Premium Tools",
  },
  siteTagline: {
    type: String,
    default: "Trusted Premium digital tools by UddoktaBD",
  },
  logoUrl: {
    type: String,
    default: "/logo.png",
  },
  faviconUrl: {
    type: String,
    default: "/favicon.ico",
  },
  footerText: {
    type: String,
    default: "",
  },
  seoTitle: {
    type: String,
    default: "UddoktaBD Premium Tools - Trusted Premium Digital Tools",
  },
  seoDescription: {
    type: String,
    default: "Shop trusted premium digital tools with hands-on support from UddoktaBD.",
  },
  supportEmail: {
    type: String,
    default: "support@uddoktabd.com",
  },
  supportPhone: {
    type: String,
    default: "01316-414532",
  },
  whatsappNumber: {
    type: String,
    default: "8801316414532",
  },
  facebookChatUrl: {
    type: String,
    default:
      "https://www.facebook.com/profile.php?id=61588189935634",
  },
  whatsappMessage: {
    type: String,
    default: "Hello! I need support with UddoktaBD Premium Tools.",
  },
  websiteUrl: {
    type: String,
    default: "https://tools.uddoktabd.com",
  },
  contactAddress: {
    type: String,
    default: "Dhaka, Dhaka, Bangladesh, 1219",
  },
  affiliateUrl: {
    type: String,
    default: "/affiliate-program",
  },
  extensionDownloadUrl: {
    type: String,
    default: "",
  },
  affiliateFirstPurchasePercentage: {
    type: Number,
    default: 20,
  },
  affiliateRecurringPercentage: {
    type: Number,
    default: 10,
  },
  // Google Analytics & Tag Manager
  gtmId: {
    type: String,
    default: "",
  },
  ga4MeasurementId: {
    type: String,
    default: "",
  },
  // Meta / Facebook Pixel & CAPI
  facebookPixelId: {
    type: String,
    default: "",
  },
  facebookCapiToken: {
    type: String,
    default: "",
  },
  // Microsoft Clarity
  microsoftClarityId: {
    type: String,
    default: "",
  },
  // Extension User-Agent, ChatGPT Proxy & Isolation
  extensionUserAgent: {
    type: String,
    default:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  chatgptProxyEnabled: {
    type: Boolean,
    default: false,
  },
  chatgptProxyScheme: {
    type: String,
    enum: ["http", "https"],
    default: "http",
  },
  chatgptProxyHost: {
    type: String,
    default: "",
  },
  chatgptProxyPort: {
    type: Number,
    default: 0,
  },
  chatgptProxyUsername: {
    type: String,
    default: "",
  },
  chatgptProxyPassword: {
    type: String,
    default: "",
  },
  chatgptProxyPool: {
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
  chatgptProxyCooldownHours: {
    type: Number,
    default: 6,
  },
  proxySheetApiKey: {
    type: String,
    default: "",
  },
  chatgptProjectIsolationEnabled: {
    type: Boolean,
    default: true,
  },
  minExtensionVersion: {
    type: String,
    default: "2.1.0",
  },
  requireOfficialExtension: {
    type: Boolean,
    default: false,
  },
  extensionAccessMode: {
    type: String,
    enum: ["both", "official_for_users", "official_only"],
    default: "both",
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

if (mongoose.models.Setting) {
  const schema = mongoose.models.Setting.schema;
  const fieldsToAdd: Record<string, any> = {};

  if (!schema.path('siteName')) {
    Object.assign(fieldsToAdd, {
      siteName: { type: String, default: "UddoktaBD Premium Tools" },
      siteTagline: {
        type: String,
        default: "Trusted Premium digital tools by UddoktaBD",
      },
      logoUrl: { type: String, default: "/logo.png" },
      faviconUrl: { type: String, default: "/favicon.ico" },
      footerText: { type: String, default: "" },
      seoTitle: {
        type: String,
        default: "UddoktaBD Premium Tools - Trusted Premium Digital Tools",
      },
      seoDescription: {
        type: String,
        default: "Shop trusted premium digital tools with hands-on support from UddoktaBD.",
      },
      supportEmail: { type: String, default: "support@uddoktabd.com" },
      supportPhone: { type: String, default: "01316-414532" },
      whatsappNumber: { type: String, default: "8801316414532" },
      facebookChatUrl: {
        type: String,
        default: "https://www.facebook.com/profile.php?id=61588189935634",
      },
      whatsappMessage: {
        type: String,
        default: "Hello! I need support with UddoktaBD Premium Tools.",
      },
      websiteUrl: { type: String, default: "https://tools.uddoktabd.com" },
      contactAddress: {
        type: String,
        default: "Dhaka, Dhaka, Bangladesh, 1219",
      },
      affiliateUrl: { type: String, default: "/affiliate-program" },
      extensionDownloadUrl: { type: String, default: "" },
    });
  }

  if (!schema.path('affiliateFirstPurchasePercentage')) {
    Object.assign(fieldsToAdd, {
      affiliateFirstPurchasePercentage: { type: Number, default: 20 },
      affiliateRecurringPercentage: { type: Number, default: 10 },
    });
  }

  if (!schema.path('websiteUrl')) {
    Object.assign(fieldsToAdd, {
      websiteUrl: { type: String, default: "https://tools.uddoktabd.com" },
    });
  }

  if (!schema.path('contactAddress')) {
    Object.assign(fieldsToAdd, {
      contactAddress: {
        type: String,
        default: "Dhaka, Dhaka, Bangladesh, 1219",
      },
    });
  }

  if (!schema.path('affiliateUrl')) {
    Object.assign(fieldsToAdd, {
      affiliateUrl: { type: String, default: "/affiliate-program" },
    });
  }

  if (!schema.path('extensionUserAgent')) {
    Object.assign(fieldsToAdd, {
      extensionUserAgent: {
        type: String,
        default:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
      },
      chatgptProxyEnabled: { type: Boolean, default: false },
      chatgptProxyScheme: { type: String, enum: ["http", "https"], default: "http" },
      chatgptProxyHost: { type: String, default: "" },
      chatgptProxyPort: { type: Number, default: 0 },
      chatgptProxyUsername: { type: String, default: "" },
      chatgptProxyPassword: { type: String, default: "" },
      chatgptProxyPool: { type: Array, default: [] },
      chatgptProxyCooldownHours: { type: Number, default: 6 },
      chatgptProjectIsolationEnabled: { type: Boolean, default: true },
      minExtensionVersion: { type: String, default: "2.1.0" },
      requireOfficialExtension: { type: Boolean, default: false },
      extensionAccessMode: {
        type: String,
        enum: ["both", "official_for_users", "official_only"],
        default: "both",
      },
    });
  }

  if (!schema.path('chatgptProxyPool')) {
    Object.assign(fieldsToAdd, {
      chatgptProxyPool: { type: Array, default: [] },
      chatgptProxyCooldownHours: { type: Number, default: 6 },
    });
  }

  if (!schema.path('proxySheetApiKey')) {
    Object.assign(fieldsToAdd, {
      proxySheetApiKey: { type: String, default: "" },
    });
  }

  if (Object.keys(fieldsToAdd).length > 0) {
    schema.add({
      ...fieldsToAdd,
    });
  }
}

export default mongoose.models.Setting || mongoose.model('Setting', SettingSchema);
