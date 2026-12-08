"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Loader2, Save, RefreshCw, BarChart, Facebook, MousePointerClick, Palette, Phone, Percent, Shield } from "lucide-react";
import { toast } from "@/components/ui/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_EXTENSION_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

const UA_PRESETS = [
  {
    label: "Windows 10/11 (Chrome 158)",
    value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  {
    label: "macOS (Chrome 158)",
    value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  {
    label: "Linux (Chrome 158)",
    value: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
];

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resettingProjects, setResettingProjects] = useState(false);
  const [testingProxy, setTestingProxy] = useState(false);
  const [proxyTestResult, setProxyTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [settings, setSettings] = useState({
    siteName: "",
    siteTagline: "",
    logoUrl: "",
    faviconUrl: "",
    footerText: "",
    seoTitle: "",
    seoDescription: "",
    supportEmail: "",
    supportPhone: "",
    whatsappNumber: "",
    facebookChatUrl: "",
    whatsappMessage: "",
    websiteUrl: "",
    contactAddress: "",
    affiliateUrl: "",
    extensionDownloadUrl: "",
    affiliateFirstPurchasePercentage: 20,
    affiliateRecurringPercentage: 10,
    gtmId: "",
    ga4MeasurementId: "",
    facebookPixelId: "",
    facebookCapiToken: "",
    microsoftClarityId: "",
    extensionUserAgent: DEFAULT_EXTENSION_UA,
    chatgptProxyEnabled: false,
    chatgptProxyScheme: "http",
    chatgptProxyHost: "",
    chatgptProxyPort: 0,
    chatgptProxyUsername: "",
    chatgptProxyPassword: "",
    chatgptProjectIsolationEnabled: true,
    minExtensionVersion: "2.1.0",
    requireOfficialExtension: false,
    extensionAccessMode: "both"
  });

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/settings');
      if (res.ok) {
        const data = await res.json();
        if (data) {
          setSettings({
            siteName: data.siteName || "",
            siteTagline: data.siteTagline || "",
            logoUrl: data.logoUrl || "",
            faviconUrl: data.faviconUrl || "",
            footerText: data.footerText || "",
            seoTitle: data.seoTitle || "",
            seoDescription: data.seoDescription || "",
            supportEmail: data.supportEmail || "",
            supportPhone: data.supportPhone || "",
            whatsappNumber: data.whatsappNumber || "",
            facebookChatUrl: data.facebookChatUrl || "",
            whatsappMessage: data.whatsappMessage || "",
            websiteUrl: data.websiteUrl || "",
            contactAddress: data.contactAddress || "",
            affiliateUrl: data.affiliateUrl || "",
            extensionDownloadUrl: data.extensionDownloadUrl || "",
            affiliateFirstPurchasePercentage: data.affiliateFirstPurchasePercentage ?? 20,
            affiliateRecurringPercentage: data.affiliateRecurringPercentage ?? 10,
            gtmId: data.gtmId || "",
            ga4MeasurementId: data.ga4MeasurementId || "",
            facebookPixelId: data.facebookPixelId || "",
            facebookCapiToken: data.facebookCapiToken || "",
            microsoftClarityId: data.microsoftClarityId || "",
            extensionUserAgent: data.extensionUserAgent || DEFAULT_EXTENSION_UA,
            chatgptProxyEnabled: Boolean(data.chatgptProxyEnabled),
            chatgptProxyScheme: data.chatgptProxyScheme || "http",
            chatgptProxyHost: data.chatgptProxyHost || "",
            chatgptProxyPort: data.chatgptProxyPort ?? 0,
            chatgptProxyUsername: data.chatgptProxyUsername || "",
            chatgptProxyPassword: data.chatgptProxyPassword || "",
            chatgptProjectIsolationEnabled: data.chatgptProjectIsolationEnabled ?? true,
            minExtensionVersion: data.minExtensionVersion || "2.1.0",
            requireOfficialExtension: Boolean(data.requireOfficialExtension),
            extensionAccessMode:
              data.extensionAccessMode || (data.requireOfficialExtension ? "official_only" : "both")
          });
        }
      }
    } catch (e) {
      console.error(e);
      toast({ title: "Failed to load settings", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      
      if(res.ok) {
        toast({ title: "Settings updated successfully" });
      } else {
        throw new Error("Failed");
      }
    } catch (e) {
      toast({ title: "Failed to update settings", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleResetChatGptProjects = async () => {
    setResettingProjects(true);
    try {
      const res = await fetch('/api/admin/chatgpt-projects/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed");
      toast({
        title: "ChatGPT user projects reset",
        description: `Cleared ${data.deletedCount ?? 0} saved project mapping(s). Users will automatically get fresh projects on the current ChatGPT account.`,
      });
    } catch {
      toast({ title: "Failed to reset ChatGPT projects", variant: "destructive" });
    } finally {
      setResettingProjects(false);
    }
  };

  const handleTestProxy = async () => {
    setTestingProxy(true);
    setProxyTestResult(null);
    try {
      const res = await fetch('/api/admin/proxy/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheme: settings.chatgptProxyScheme,
          host: settings.chatgptProxyHost,
          port: settings.chatgptProxyPort,
          username: settings.chatgptProxyUsername,
          password: settings.chatgptProxyPassword,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        const msg = `Proxy connected to chatgpt.com (IP: ${data.ip || "OK"}${data.loc ? `, Country: ${data.loc}` : ""})`;
        setProxyTestResult({ ok: true, message: msg });
        toast({ title: "Proxy Working", description: msg });
      } else {
        const msg = data.error || "Proxy connection failed";
        setProxyTestResult({ ok: false, message: msg });
        toast({ title: "Proxy Test Failed", description: msg, variant: "destructive" });
      }
    } catch {
      setProxyTestResult({ ok: false, message: "Request failed while testing proxy" });
      toast({ title: "Proxy Test Failed", variant: "destructive" });
    } finally {
      setTestingProxy(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setSettings((prev) => ({ ...prev, [e.target.id]: e.target.value }));
  };

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="animate-spin" /></div>;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Site Settings</h2>
        <p className="text-muted-foreground">Manage branding, contact details, SEO defaults, and tracking integrations.</p>
      </div>

      <Tabs defaultValue="branding" className="w-full">
        <TabsList className="grid w-full grid-cols-7 mb-4">
          <TabsTrigger value="branding"><Palette className="w-4 h-4 mr-2"/>Branding</TabsTrigger>
          <TabsTrigger value="contact"><Phone className="w-4 h-4 mr-2"/>Contact</TabsTrigger>
          <TabsTrigger value="extension"><Shield className="w-4 h-4 mr-2"/>Extension</TabsTrigger>
          <TabsTrigger value="affiliate"><Percent className="w-4 h-4 mr-2"/>Affiliate</TabsTrigger>
          <TabsTrigger value="google"><BarChart className="w-4 h-4 mr-2"/>Google</TabsTrigger>
          <TabsTrigger value="facebook"><Facebook className="w-4 h-4 mr-2"/>Facebook / Meta</TabsTrigger>
          <TabsTrigger value="clarity"><MousePointerClick className="w-4 h-4 mr-2"/>Clarity</TabsTrigger>
        </TabsList>

        <TabsContent value="branding" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Branding & SEO</CardTitle>
              <CardDescription>Use the same codebase across multiple sites by changing these settings per deployment.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="siteName">Website Name</Label>
                <Input id="siteName" placeholder="Your brand name" value={settings.siteName} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="siteTagline">Website Tagline</Label>
                <Input id="siteTagline" placeholder="Short brand tagline" value={settings.siteTagline} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="logoUrl">Logo URL</Label>
                <Input id="logoUrl" placeholder="/logo.png or https://..." value={settings.logoUrl} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="faviconUrl">Favicon URL</Label>
                <Input id="faviconUrl" placeholder="/favicon.ico or https://..." value={settings.faviconUrl} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="seoTitle">Default SEO Title</Label>
                <Input id="seoTitle" placeholder="Brand - Main offer" value={settings.seoTitle} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="seoDescription">Default SEO Description</Label>
                <Textarea id="seoDescription" placeholder="Describe the site for search engines." value={settings.seoDescription} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="footerText">Footer Text</Label>
                <Input id="footerText" placeholder="© 2026 Brand. All rights reserved." value={settings.footerText} onChange={handleChange} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="contact" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Support & Contact</CardTitle>
              <CardDescription>These values power the floating contact widget and shared support links.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="supportEmail">Support Email</Label>
                <Input id="supportEmail" placeholder="support@example.com" value={settings.supportEmail} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="supportPhone">Support Phone</Label>
                <Input id="supportPhone" placeholder="01940268500" value={settings.supportPhone} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="whatsappNumber">WhatsApp Number</Label>
                <Input id="whatsappNumber" placeholder="8801XXXXXXXXX" value={settings.whatsappNumber} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="whatsappMessage">WhatsApp Default Message</Label>
                <Textarea id="whatsappMessage" placeholder="Hello! I need support." value={settings.whatsappMessage} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="facebookChatUrl">Facebook Chat URL</Label>
                <Input id="facebookChatUrl" placeholder="https://m.me/your-page" value={settings.facebookChatUrl} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="websiteUrl">Website URL</Label>
                <Input id="websiteUrl" placeholder="https://tools.uddoktabd.com" value={settings.websiteUrl} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="affiliateUrl">Affiliate Link</Label>
                <Input id="affiliateUrl" placeholder="/affiliate-program or https://..." value={settings.affiliateUrl} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contactAddress">Business Address</Label>
                <Textarea id="contactAddress" placeholder="Dhaka, Dhaka, Bangladesh, 1219" value={settings.contactAddress} onChange={handleChange} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="extensionDownloadUrl">Extension Download URL (Restricted)</Label>
                <Input id="extensionDownloadUrl" placeholder="https://chromewebstore.google.com/..." value={settings.extensionDownloadUrl} onChange={handleChange} />
                <p className="text-xs text-muted-foreground">Used by /download/extension. Only active subscribers can access the redirect.</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="extension" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Official Extension Enforcement &amp; Version Policy</CardTitle>
              <CardDescription>
                Control whether subscribers and admins must use the official Chrome Web Store extension or can use developer-mode/unpacked builds, plus minimum required version.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="extensionAccessMode">Extension Source Policy</Label>
                <Select
                  value={settings.extensionAccessMode}
                  onValueChange={(val) =>
                    setSettings((prev) => ({
                      ...prev,
                      extensionAccessMode: val,
                      requireOfficialExtension: val !== "both",
                    }))
                  }
                >
                  <SelectTrigger id="extensionAccessMode">
                    <SelectValue placeholder="Select extension policy" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="both">
                      Allow Both (Official Chrome Web Store + Developer Mode)
                    </SelectItem>
                    <SelectItem value="official_for_users">
                      Official Store Only for Users (Allow Admin Developer Mode Testing)
                    </SelectItem>
                    <SelectItem value="official_only">
                      Official Store Only for Everyone (Strict — Users &amp; Admins)
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Official Chrome Web Store ID: <code>naolbfdgjgfehcjeojagkoipnbokgjni</code>. Use &quot;Official Store Only for Users&quot; so subscribers cannot use unpacked/edited extensions while admins can still test developer-mode updates.
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t">
                <Label htmlFor="minExtensionVersion">Minimum Required Extension Version</Label>
                <Input
                  id="minExtensionVersion"
                  placeholder="2.1.0"
                  value={settings.minExtensionVersion}
                  onChange={handleChange}
                />
                <p className="text-xs text-muted-foreground">
                  Extensions older than this version are automatically blocked from launching tools and purged on sync.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Unified Browser User-Agent</CardTitle>
              <CardDescription>
                Applies the exact same User-Agent header and browser fingerprint across ChatGPT, Canva, and all extension-managed tools.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="extensionUserAgent">Extension User-Agent</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {UA_PRESETS.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSettings((prev) => ({ ...prev, extensionUserAgent: preset.value }))}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <Textarea
                  id="extensionUserAgent"
                  rows={2}
                  placeholder={DEFAULT_EXTENSION_UA}
                  value={settings.extensionUserAgent}
                  onChange={handleChange}
                />
                <p className="text-xs text-muted-foreground">
                  Synced automatically to active user extensions so every subscriber shares the exact same browser User-Agent.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>ChatGPT Dedicated Proxy (HTTP / HTTPS)</CardTitle>
              <CardDescription>
                Routes only ChatGPT &amp; OpenAI traffic through your dedicated proxy via PAC script to prevent IP-mismatch session logouts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <Label htmlFor="chatgptProxyEnabled">Enable ChatGPT Proxy</Label>
                  <p className="text-xs text-muted-foreground">
                    Only chatgpt.com and openai.com use this proxy; static assets (oaistatic.com), file downloads (oaiusercontent.com), and all other sites stay direct.
                  </p>
                </div>
                <Switch
                  id="chatgptProxyEnabled"
                  checked={settings.chatgptProxyEnabled}
                  onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, chatgptProxyEnabled: checked }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="chatgptProxyScheme">Protocol</Label>
                  <Select
                    value={settings.chatgptProxyScheme}
                    onValueChange={(val) => setSettings((prev) => ({ ...prev, chatgptProxyScheme: val }))}
                  >
                    <SelectTrigger id="chatgptProxyScheme">
                      <SelectValue placeholder="HTTP" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="http">HTTP</SelectItem>
                      <SelectItem value="https">HTTPS</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="chatgptProxyHost">Proxy Host / IP</Label>
                  <Input
                    id="chatgptProxyHost"
                    placeholder="123.45.67.89"
                    value={settings.chatgptProxyHost}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="chatgptProxyPort">Proxy Port</Label>
                  <Input
                    id="chatgptProxyPort"
                    type="number"
                    min="0"
                    max="65535"
                    placeholder="8080"
                    value={settings.chatgptProxyPort || ""}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        chatgptProxyPort: parseInt(e.target.value || "0", 10) || 0,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="chatgptProxyUsername">Proxy Username</Label>
                  <Input
                    id="chatgptProxyUsername"
                    placeholder="proxy_user"
                    value={settings.chatgptProxyUsername}
                    onChange={handleChange}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="chatgptProxyPassword">Proxy Password</Label>
                  <Input
                    id="chatgptProxyPassword"
                    type="password"
                    placeholder="••••••••"
                    value={settings.chatgptProxyPassword}
                    onChange={handleChange}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                <div className="text-xs">
                  {proxyTestResult ? (
                    <span className={proxyTestResult.ok ? "text-green-600 font-medium" : "text-destructive font-medium"}>
                      {proxyTestResult.message}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Test tunnel connectivity &amp; credentials directly against chatgpt.com.</span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingProxy || !settings.chatgptProxyHost || !settings.chatgptProxyPort}
                  onClick={handleTestProxy}
                >
                  {testingProxy && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                  Test Proxy
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>ChatGPT Project Isolation &amp; Privacy</CardTitle>
              <CardDescription>
                Hides shared account chats, other projects, and account details; automatically creates and locks each user to their own separate ChatGPT Project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <Label htmlFor="chatgptProjectIsolationEnabled">Enforce Separate Project Per User</Label>
                  <p className="text-xs text-muted-foreground">
                    Each user only sees and uses their own dedicated project so subscribers never see another user&apos;s chats or usage.
                  </p>
                </div>
                <Switch
                  id="chatgptProjectIsolationEnabled"
                  checked={settings.chatgptProjectIsolationEnabled}
                  onCheckedChange={(checked) =>
                    setSettings((prev) => ({ ...prev, chatgptProjectIsolationEnabled: checked }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 bg-muted/30">
                <div className="space-y-0.5">
                  <div className="text-sm font-medium">Switched ChatGPT Account?</div>
                  <p className="text-xs text-muted-foreground">
                    Clear cached per-user project links if you switched to a different ChatGPT account (the extension also auto-detects account changes).
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={resettingProjects}
                  onClick={handleResetChatGptProjects}
                >
                  {resettingProjects && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                  Reset Saved Projects
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="affiliate" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Affiliate commission settings</CardTitle>
              <CardDescription>Define how much reward affiliates get when referring new subscribers.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="affiliateFirstPurchasePercentage">First Purchase Commission Percentage (%)</Label>
                <Input 
                  id="affiliateFirstPurchasePercentage" 
                  type="number"
                  min="0"
                  max="100"
                  placeholder="20" 
                  value={settings.affiliateFirstPurchasePercentage} 
                  onChange={handleChange} 
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="affiliateRecurringPercentage">Recurring Purchase Commission Percentage (%)</Label>
                <Input 
                  id="affiliateRecurringPercentage" 
                  type="number"
                  min="0"
                  max="100"
                  placeholder="10" 
                  value={settings.affiliateRecurringPercentage} 
                  onChange={handleChange} 
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="google" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Google Analytics & Tag Manager</CardTitle>
              <CardDescription>Configure Google tags for tracking website traffic and behavior.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="gtmId">Google Tag Manager ID (GTM-XXXXXXX)</Label>
                <Input 
                  id="gtmId" 
                  placeholder="GTM-XXXXXXX" 
                  value={settings.gtmId} 
                  onChange={handleChange} 
                />
                <p className="text-xs text-muted-foreground">Used for managing all your website tags.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ga4MeasurementId">GA4 Measurement ID (G-XXXXXXXXXX)</Label>
                <Input 
                  id="ga4MeasurementId" 
                  placeholder="G-XXXXXXXXXX" 
                  value={settings.ga4MeasurementId} 
                  onChange={handleChange} 
                />
                <p className="text-xs text-muted-foreground">Used for direct Google Analytics 4 tracking. Optional if you are injecting GA4 via GTM.</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="facebook" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Facebook / Meta Pixel & CAPI</CardTitle>
              <CardDescription>Configure Facebook tracking for ads and commerce manager.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="facebookPixelId">Meta Pixel ID</Label>
                <Input 
                  id="facebookPixelId" 
                  placeholder="123456789012345" 
                  value={settings.facebookPixelId} 
                  onChange={handleChange} 
                />
                <p className="text-xs text-muted-foreground">Standard browser-side pixel tracking.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="facebookCapiToken">Conversions API (CAPI) Token</Label>
                <Input 
                  id="facebookCapiToken" 
                  type="password"
                  placeholder="EAAB..." 
                  value={settings.facebookCapiToken} 
                  onChange={handleChange} 
                />
                <p className="text-xs text-muted-foreground">For server-side event tracking (e.g., Purchase events). Recommended for maximum accuracy.</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="clarity" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Microsoft Clarity</CardTitle>
              <CardDescription>Configure Clarity for heatmaps and session recordings.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="microsoftClarityId">Project ID</Label>
                <Input 
                  id="microsoftClarityId" 
                  placeholder="xxxxxxxxx" 
                  value={settings.microsoftClarityId} 
                  onChange={handleChange} 
                />
                <p className="text-xs text-muted-foreground">Find this in your Clarity dashboard under Settings &gt; Overview.</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <div className="flex justify-end gap-2 mt-6">
        <Button onClick={fetchSettings} variant="outline" disabled={loading || saving}>
          <RefreshCw className="mr-2 h-4 w-4" /> Reset
        </Button>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save Settings
        </Button>
      </div>
    </div>
  );
}
