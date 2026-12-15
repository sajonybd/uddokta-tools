"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Loader2, Save, RefreshCw, BarChart, Facebook, MousePointerClick, Palette, Phone, Percent, Shield, Plus, Trash2, CheckCircle2, AlertTriangle, Copy } from "lucide-react";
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

interface ProxyPoolItem {
  id: string;
  label?: string;
  scheme: "http" | "https";
  host: string;
  port: number;
  username: string;
  password: string;
  enabled: boolean;
  status?: "healthy" | "exhausted" | "error" | "unknown";
  lastError?: string;
  lastIp?: string;
  lastLoc?: string;
  lastCheckedAt?: string | null;
  cooldownUntil?: string | null;
}

function parseProxyLines(rawText: string): ProxyPoolItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const out: ProxyPoolItem[] = [];
  for (const line of lines) {
    let scheme: "http" | "https" = "http";
    let host = "";
    let port = 0;
    let username = "";
    let password = "";

    if (/^https?:\/\//i.test(line)) {
      try {
        const u = new URL(line);
        scheme = u.protocol === "https:" ? "https" : "http";
        host = u.hostname;
        port = parseInt(u.port || "0", 10);
        username = decodeURIComponent(u.username || "");
        password = decodeURIComponent(u.password || "");
      } catch {}
    } else if (line.includes("@")) {
      const [left, right] = line.split("@");
      const leftParts = left.split(":");
      const rightParts = right.split(":");
      // Handle user:pass@host:port OR host:port@user:pass
      if (/^\d+$/.test(rightParts[1] || "")) {
        username = leftParts[0] || "";
        password = leftParts.slice(1).join(":");
        host = rightParts[0] || "";
        port = parseInt(rightParts[1] || "0", 10);
      } else {
        host = leftParts[0] || "";
        port = parseInt(leftParts[1] || "0", 10);
        username = rightParts[0] || "";
        password = rightParts.slice(1).join(":");
      }
    } else {
      const parts = line.split(":");
      if (parts.length >= 2) {
        host = parts[0].trim();
        port = parseInt(parts[1].trim(), 10);
        username = (parts[2] || "").trim();
        password = parts.slice(3).join(":").trim();
      }
    }

    if (host && Number.isFinite(port) && port > 0 && port <= 65535) {
      out.push({
        id: `${host}:${port}:${username}:${Math.random().toString(36).slice(2, 7)}`,
        label: "",
        scheme,
        host,
        port,
        username,
        password,
        enabled: true,
        status: "unknown",
      });
    }
  }
  return out;
}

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
  const [testingAllProxies, setTestingAllProxies] = useState(false);
  const [testingPoolId, setTestingPoolId] = useState<string | null>(null);
  const [bulkProxyInput, setBulkProxyInput] = useState("");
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
    chatgptProxyPool: [] as ProxyPoolItem[],
    chatgptProxyCooldownHours: 6,
    proxySheetApiKey: "",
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
            chatgptProxyPool: Array.isArray(data.chatgptProxyPool) ? data.chatgptProxyPool : [],
            chatgptProxyCooldownHours: data.chatgptProxyCooldownHours ?? 6,
            proxySheetApiKey: data.proxySheetApiKey || "",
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

  const handleAddCurrentPrimaryToPool = () => {
    if (!settings.chatgptProxyHost || !settings.chatgptProxyPort) return;
    const exists = settings.chatgptProxyPool.some(
      (p) =>
        p.host.toLowerCase() === settings.chatgptProxyHost.trim().toLowerCase() &&
        p.port === settings.chatgptProxyPort &&
        p.username === settings.chatgptProxyUsername
    );
    if (exists) {
      toast({ title: "Already in pool", description: "This proxy is already listed below." });
      return;
    }
    const newEntry: ProxyPoolItem = {
      id: `p_${Date.now()}`,
      label: `Account ${settings.chatgptProxyPool.length + 1}`,
      scheme: settings.chatgptProxyScheme === "https" ? "https" : "http",
      host: settings.chatgptProxyHost.trim(),
      port: settings.chatgptProxyPort,
      username: settings.chatgptProxyUsername,
      password: settings.chatgptProxyPassword,
      enabled: true,
      status: "unknown",
    };
    setSettings((prev) => ({ ...prev, chatgptProxyPool: [...prev.chatgptProxyPool, newEntry] }));
  };

  const handleBulkImportProxies = () => {
    const parsed = parseProxyLines(bulkProxyInput);
    if (!parsed.length) {
      toast({
        title: "No valid proxies found",
        description: "Use one per line: host:port:username:password or http://username:password@host:port",
        variant: "destructive",
      });
      return;
    }
    setSettings((prev) => {
      const existingKeys = new Set(
        prev.chatgptProxyPool.map((p) => `${p.scheme}://${p.host.toLowerCase()}:${p.port}|${p.username}`)
      );
      const added = parsed.filter(
        (p) => !existingKeys.has(`${p.scheme}://${p.host.toLowerCase()}:${p.port}|${p.username}`)
      );
      if (!added.length) {
        toast({ title: "No new proxies", description: "All pasted proxies are already in the pool." });
        return prev;
      }
      toast({ title: `Added ${added.length} proxy account(s)`, description: "Click Save Settings or Test All & Auto-Select." });
      return { ...prev, chatgptProxyPool: [...prev.chatgptProxyPool, ...added] };
    });
    setBulkProxyInput("");
  };

  const handleTestPoolItem = async (item: ProxyPoolItem) => {
    setTestingPoolId(item.id);
    try {
      const res = await fetch('/api/admin/proxy/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheme: item.scheme,
          host: item.host,
          port: item.port,
          username: item.username,
          password: item.password,
          persistStatus: true,
        }),
      });
      const data = await res.json();
      setSettings((prev) => ({
        ...prev,
        chatgptProxyPool: prev.chatgptProxyPool.map((p) =>
          p.id === item.id
            ? {
                ...p,
                status: data.ok ? "healthy" : data.isQuotaError ? "exhausted" : "error",
                lastError: data.ok ? "" : data.error || "Failed",
                lastIp: data.ok ? data.ip || "" : p.lastIp,
                lastLoc: data.ok ? data.loc || "" : p.lastLoc,
                cooldownUntil: data.ok ? null : p.cooldownUntil,
              }
            : p
        ),
      }));
      if (data.ok) {
        toast({ title: "Proxy Working", description: `${item.host}:${item.port} → IP ${data.ip || "OK"}` });
      } else {
        toast({ title: "Proxy Failed", description: data.error || "Connection failed", variant: "destructive" });
      }
    } catch {
      toast({ title: "Proxy Test Failed", variant: "destructive" });
    } finally {
      setTestingPoolId(null);
    }
  };

  const handleTestAllAndPromote = async () => {
    if (!settings.chatgptProxyPool.length) return;
    setTestingAllProxies(true);
    try {
      const res = await fetch('/api/admin/proxy/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testAll: true,
          pool: settings.chatgptProxyPool,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.pool)) {
        setSettings((prev) => ({
          ...prev,
          chatgptProxyPool: data.pool,
          ...(data.activeProxy
            ? {
                chatgptProxyScheme: data.activeProxy.scheme,
                chatgptProxyHost: data.activeProxy.host,
                chatgptProxyPort: data.activeProxy.port,
                chatgptProxyUsername: data.activeProxy.username,
                chatgptProxyPassword: data.activeProxy.password,
              }
            : {}),
        }));
      }
      if (data.ok && data.activeProxy) {
        setProxyTestResult({
          ok: true,
          message: `Active proxy switched to ${data.activeProxy.host}:${data.activeProxy.port} (IP: ${data.activeProxy.lastIp || "OK"})`,
        });
        toast({
          title: "Working Proxy Activated",
          description: `Switched primary proxy to ${data.activeProxy.host}:${data.activeProxy.port}`,
        });
      } else {
        toast({ title: "No Working Proxies Found", description: data.error || "All proxies failed", variant: "destructive" });
      }
    } catch {
      toast({ title: "Batch Proxy Test Failed", variant: "destructive" });
    } finally {
      setTestingAllProxies(false);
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!settings.chatgptProxyHost || !settings.chatgptProxyPort}
                    onClick={handleAddCurrentPrimaryToPool}
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Add to Backup Pool
                  </Button>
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
              </div>

              <div className="space-y-3 pt-4 border-t">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Label className="text-sm font-semibold">Auto-Failover Proxy Pool (Multiple Free Accounts)</Label>
                    <p className="text-xs text-muted-foreground">
                      When the active proxy hits HTTP 402 (1GB quota finished) or fails, the extension and server automatically switch to the next healthy proxy in this pool.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="chatgptProxyCooldownHours" className="text-xs text-muted-foreground whitespace-nowrap">
                      Quota Cooldown (hrs)
                    </Label>
                    <Input
                      id="chatgptProxyCooldownHours"
                      type="number"
                      min="1"
                      max="72"
                      className="w-20 h-8 text-xs"
                      value={settings.chatgptProxyCooldownHours}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          chatgptProxyCooldownHours: parseInt(e.target.value || "6", 10) || 6,
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Textarea
                    rows={3}
                    placeholder={"Bulk paste proxies (1 per line):\n45.38.107.97:6014:username:password\nhttp://username:password@45.38.107.98:6015"}
                    value={bulkProxyInput}
                    onChange={(e) => setBulkProxyInput(e.target.value)}
                    className="font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={handleBulkImportProxies} disabled={!bulkProxyInput.trim()}>
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      Add Lines to Pool
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={testingAllProxies || !settings.chatgptProxyPool.length}
                      onClick={handleTestAllAndPromote}
                    >
                      {testingAllProxies ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Test All &amp; Auto-Select Working
                    </Button>
                    <span className="text-xs text-muted-foreground ml-auto">
                      {settings.chatgptProxyPool.length} proxy account(s) in pool
                    </span>
                  </div>
                </div>

                {settings.chatgptProxyPool.length > 0 && (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {settings.chatgptProxyPool.map((item) => {
                      const isPrimary =
                        item.host.toLowerCase() === settings.chatgptProxyHost.trim().toLowerCase() &&
                        item.port === settings.chatgptProxyPort &&
                        item.username === settings.chatgptProxyUsername;
                      return (
                        <div
                          key={item.id}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs ${
                            isPrimary ? "border-primary/60 bg-primary/5" : "bg-background"
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 font-mono">
                              <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-muted font-sans font-medium">
                                {item.scheme}
                              </span>
                              <span className="font-semibold">
                                {item.host}:{item.port}
                              </span>
                              {item.username && (
                                <span className="text-muted-foreground truncate max-w-[140px]">
                                  ({item.username})
                                </span>
                              )}
                              {isPrimary && (
                                <span className="px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-sans font-medium">
                                  Active
                                </span>
                              )}
                              {item.status === "healthy" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-green-500/15 text-green-600 font-sans">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {item.lastIp || "Healthy"}
                                  {item.lastLoc ? ` (${item.lastLoc})` : ""}
                                </span>
                              )}
                              {item.status === "exhausted" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-sans">
                                  <AlertTriangle className="h-3 w-3" />
                                  Quota / 402
                                </span>
                              )}
                              {item.status === "error" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-destructive/15 text-destructive font-sans">
                                  <AlertTriangle className="h-3 w-3" />
                                  Error
                                </span>
                              )}
                            </div>
                            {item.lastError && (
                              <div className="text-[11px] text-destructive truncate">{item.lastError}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Switch
                              checked={item.enabled}
                              onCheckedChange={(checked) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  chatgptProxyPool: prev.chatgptProxyPool.map((p) =>
                                    p.id === item.id ? { ...p, enabled: checked } : p
                                  ),
                                }))
                              }
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              disabled={testingPoolId === item.id}
                              onClick={() => handleTestPoolItem(item)}
                            >
                              {testingPoolId === item.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                "Test"
                              )}
                            </Button>
                            {!isPrimary && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() =>
                                  setSettings((prev) => ({
                                    ...prev,
                                    chatgptProxyScheme: item.scheme,
                                    chatgptProxyHost: item.host,
                                    chatgptProxyPort: item.port,
                                    chatgptProxyUsername: item.username,
                                    chatgptProxyPassword: item.password,
                                  }))
                                }
                              >
                                Use Active
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0 text-destructive"
                              onClick={() =>
                                setSettings((prev) => ({
                                  ...prev,
                                  chatgptProxyPool: prev.chatgptProxyPool.filter((p) => p.id !== item.id),
                                }))
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-4 border-t">
                <div>
                  <Label className="text-sm font-semibold">Google Sheet Live Proxy Test (Apps Script)</Label>
                  <p className="text-xs text-muted-foreground">
                    Paste this script into Google Sheets → Extensions → Apps Script to live-test your proxy rows directly in Column H.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    readOnly
                    value={settings.proxySheetApiKey || "Loading key..."}
                    className="font-mono text-xs flex-1 min-w-[220px]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!settings.proxySheetApiKey}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(settings.proxySheetApiKey);
                        toast({ title: "Copied Sheet API Key" });
                      } catch {}
                    }}
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Copy Key
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!settings.proxySheetApiKey}
                    onClick={async () => {
                      const origin = typeof window !== "undefined" ? window.location.origin : "https://tools.uddoktabd.com";
                      const scriptText = `const PROXY_TEST_ENDPOINT = "${origin}/api/proxy/sheet-test";
const PROXY_SHEET_KEY = "${settings.proxySheetApiKey}";
const PROXY_COL = 7;  // Column G (http://user:pass@host:port)
const STATUS_COL = 8; // Column H (Live Status)

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Proxy Tools")
    .addItem("Test All Proxies (Col G -> H)", "testAllProxies")
    .addToUi();
}

function TEST_PROXY(proxyUrl) {
  if (!proxyUrl) return "";
  const res = UrlFetchApp.fetch(PROXY_TEST_ENDPOINT, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ key: PROXY_SHEET_KEY, proxy: String(proxyUrl).trim() }),
    muteHttpExceptions: true,
  });
  const data = JSON.parse(res.getContentText() || "{}");
  return data.ok ? "OK: " + (data.ip || "Connected") + (data.loc ? " (" + data.loc + ")" : "") : (data.statusText || data.error || "Failed");
}

function testAllProxies() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const values = sheet.getRange(2, PROXY_COL, lastRow - 1, 1).getValues();
  const batchSize = 15;
  for (let i = 0; i < values.length; i += batchSize) {
    const chunk = values.slice(i, i + batchSize).map((r) => String(r[0] || "").trim());
    const nonEmptyIndices = [];
    const proxiesToSend = [];
    chunk.forEach((p, idx) => {
      if (p) {
        nonEmptyIndices.push(idx);
        proxiesToSend.push(p);
      }
    });
    if (!proxiesToSend.length) continue;

    sheet.getRange(2 + i, STATUS_COL, chunk.length, 1).setValues(
      chunk.map((p) => [p ? "Testing..." : ""])
    );
    SpreadsheetApp.flush();

    const res = UrlFetchApp.fetch(PROXY_TEST_ENDPOINT, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ key: PROXY_SHEET_KEY, proxies: proxiesToSend }),
      muteHttpExceptions: true,
    });
    const json = JSON.parse(res.getContentText() || "{}");
    const results = Array.isArray(json.results) ? json.results : [];

    nonEmptyIndices.forEach((localIdx, resIdx) => {
      const r = results[resIdx] || {};
      const cell = sheet.getRange(2 + i + localIdx, STATUS_COL);
      cell.setValue(r.statusText || r.error || "Failed");
      if (r.ok) {
        cell.setBackground("#dcfce7").setFontColor("#166534");
      } else if (r.statusCode === 402 || r.isQuotaError) {
        cell.setBackground("#fef3c7").setFontColor("#92400e");
      } else {
        cell.setBackground("#fee2e2").setFontColor("#991b1b");
      }
    });
  }
}`;
                      try {
                        await navigator.clipboard.writeText(scriptText);
                        toast({
                          title: "Copied Google Apps Script",
                          description: "Paste into Google Sheets → Extensions → Apps Script and save.",
                        });
                      } catch {}
                    }}
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Copy Apps Script
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      try {
                        const res = await fetch('/api/admin/settings', {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ regenerateProxySheetApiKey: true }),
                        });
                        if (res.ok) {
                          const updated = await res.json();
                          setSettings((prev) => ({ ...prev, proxySheetApiKey: updated.proxySheetApiKey || "" }));
                          toast({ title: "Regenerated Sheet API Key" });
                        }
                      } catch {}
                    }}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Regenerate
                  </Button>
                </div>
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
