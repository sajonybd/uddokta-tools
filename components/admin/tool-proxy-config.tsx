"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
} from "lucide-react";

export interface ToolProxyPoolItem {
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

export interface ToolProxyConfigState {
  extensionUserAgent: string;
  useCustomProxy: boolean;
  proxyEnabled: boolean;
  proxyScheme: "http" | "https";
  proxyHost: string;
  proxyPort: number;
  proxyUsername: string;
  proxyPassword: string;
  proxyPool: ToolProxyPoolItem[];
  proxyCooldownHours: number;
}

const UA_PRESETS = [
  {
    label: "Windows (Chrome 158)",
    value:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  {
    label: "macOS (Chrome 158)",
    value:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  {
    label: "Linux (Chrome 158)",
    value:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
  },
  {
    label: "Windows (Chrome 157)",
    value:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
  },
];

function parseProxyLines(rawText: string): ToolProxyPoolItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const out: ToolProxyPoolItem[] = [];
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

export function ToolProxyConfigCard({
  toolId,
  value,
  onChange,
}: {
  toolId: string;
  value: ToolProxyConfigState;
  onChange: (next: ToolProxyConfigState) => void;
}) {
  const [bulkInput, setBulkInput] = useState("");
  const [testingPrimary, setTestingPrimary] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testingItemId, setTestingItemId] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const handleTestPrimary = async () => {
    setTestingPrimary(true);
    setTestMessage(null);
    try {
      const res = await fetch("/api/admin/proxy/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheme: value.proxyScheme,
          host: value.proxyHost,
          port: value.proxyPort,
          username: value.proxyUsername,
          password: value.proxyPassword,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setTestMessage({
          ok: true,
          text: `Connected to chatgpt.com (IP: ${data.ip || "OK"}${data.loc ? `, ${data.loc}` : ""})`,
        });
      } else {
        setTestMessage({ ok: false, text: data.error || "Proxy connection failed" });
      }
    } catch {
      setTestMessage({ ok: false, text: "Request failed while testing proxy" });
    } finally {
      setTestingPrimary(false);
    }
  };

  const handleAddPrimaryToPool = () => {
    if (!value.proxyHost.trim() || !value.proxyPort) return;
    const exists = value.proxyPool.some(
      (p) =>
        p.host.toLowerCase() === value.proxyHost.trim().toLowerCase() &&
        p.port === value.proxyPort &&
        p.username === value.proxyUsername
    );
    if (exists) {
      setTestMessage({ ok: false, text: "This proxy is already in the pool." });
      return;
    }
    const entry: ToolProxyPoolItem = {
      id: `p_${Date.now()}`,
      label: `Account ${value.proxyPool.length + 1}`,
      scheme: value.proxyScheme === "https" ? "https" : "http",
      host: value.proxyHost.trim(),
      port: value.proxyPort,
      username: value.proxyUsername,
      password: value.proxyPassword,
      enabled: true,
      status: "unknown",
    };
    onChange({ ...value, proxyPool: [...value.proxyPool, entry] });
  };

  const handleBulkAdd = () => {
    const parsed = parseProxyLines(bulkInput);
    if (!parsed.length) {
      setTestMessage({
        ok: false,
        text: "No valid proxies found. Use host:port:username:password or http://user:pass@host:port",
      });
      return;
    }
    const existingKeys = new Set(
      value.proxyPool.map((p) => `${p.scheme}://${p.host.toLowerCase()}:${p.port}|${p.username}`)
    );
    const added = parsed.filter(
      (p) => !existingKeys.has(`${p.scheme}://${p.host.toLowerCase()}:${p.port}|${p.username}`)
    );
    if (!added.length) {
      setTestMessage({ ok: false, text: "All pasted proxies are already in the pool." });
      return;
    }
    onChange({ ...value, proxyPool: [...value.proxyPool, ...added] });
    setBulkInput("");
    setTestMessage({ ok: true, text: `Added ${added.length} proxy account(s). Click Save Changes to persist.` });
  };

  const handleTestPoolItem = async (item: ToolProxyPoolItem) => {
    setTestingItemId(item.id);
    try {
      const res = await fetch("/api/admin/proxy/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toolId,
          scheme: item.scheme,
          host: item.host,
          port: item.port,
          username: item.username,
          password: item.password,
          persistStatus: true,
        }),
      });
      const data = await res.json();
      onChange({
        ...value,
        proxyPool: value.proxyPool.map((p) =>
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
      });
    } finally {
      setTestingItemId(null);
    }
  };

  const handleTestAllAndPromote = async () => {
    if (!value.proxyPool.length) return;
    setTestingAll(true);
    setTestMessage(null);
    try {
      const res = await fetch("/api/admin/proxy/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toolId,
          testAll: true,
          pool: value.proxyPool,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.pool)) {
        onChange({
          ...value,
          proxyPool: data.pool,
          ...(data.activeProxy
            ? {
                proxyScheme: data.activeProxy.scheme,
                proxyHost: data.activeProxy.host,
                proxyPort: data.activeProxy.port,
                proxyUsername: data.activeProxy.username,
                proxyPassword: data.activeProxy.password,
              }
            : {}),
        });
      }
      if (data.ok && data.activeProxy) {
        setTestMessage({
          ok: true,
          text: `Active proxy switched to ${data.activeProxy.host}:${data.activeProxy.port} (${data.activeProxy.username || "no-auth"})`,
        });
      } else {
        setTestMessage({ ok: false, text: data.error || "No working proxies found in pool" });
      }
    } catch {
      setTestMessage({ ok: false, text: "Batch proxy test failed" });
    } finally {
      setTestingAll(false);
    }
  };

  return (
    <div className="space-y-4 p-4 border rounded-md bg-muted/20">
      <div>
        <h3 className="font-semibold text-lg">Dedicated Account Proxy &amp; User-Agent (Optional)</h3>
        <p className="text-xs text-muted-foreground">
          Give this account (e.g. ChatGPT 1 vs ChatGPT 2) its own unique IP &amp; User-Agent. Admin should launch this tool before exporting cookies so admin and users share the exact same IP &amp; User-Agent.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="toolExtensionUserAgent">Custom User-Agent (leave empty to use global)</Label>
          <div className="flex flex-wrap gap-1.5">
            {UA_PRESETS.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onChange({ ...value, extensionUserAgent: preset.value })}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>
        <Textarea
          id="toolExtensionUserAgent"
          rows={2}
          placeholder="Leave empty to inherit global User-Agent from Admin Settings"
          value={value.extensionUserAgent}
          onChange={(e) => onChange({ ...value, extensionUserAgent: e.target.value })}
        />
      </div>

      <div className="flex items-center justify-between rounded-lg border bg-background p-3">
        <div className="space-y-0.5">
          <Label htmlFor="useCustomProxy">Use Dedicated Proxy &amp; Pool for this Tool</Label>
          <p className="text-xs text-muted-foreground">
            When enabled, this tool uses the proxy and failover pool below instead of the global Admin Settings proxy.
          </p>
        </div>
        <Switch
          id="useCustomProxy"
          checked={value.useCustomProxy}
          onCheckedChange={(checked) => onChange({ ...value, useCustomProxy: checked })}
        />
      </div>

      {value.useCustomProxy && (
        <div className="space-y-4 pt-2 border-t">
          <div className="flex items-center justify-between">
            <Label htmlFor="proxyEnabled" className="text-sm">Proxy Enabled</Label>
            <Switch
              id="proxyEnabled"
              checked={value.proxyEnabled}
              onCheckedChange={(checked) => onChange({ ...value, proxyEnabled: checked })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Protocol</Label>
              <Select
                value={value.proxyScheme}
                onValueChange={(val) =>
                  onChange({ ...value, proxyScheme: val === "https" ? "https" : "http" })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="HTTP" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="http">HTTP</SelectItem>
                  <SelectItem value="https">HTTPS</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Proxy Host / IP</Label>
              <Input
                placeholder="45.38.107.97"
                value={value.proxyHost}
                onChange={(e) => onChange({ ...value, proxyHost: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Proxy Port</Label>
              <Input
                type="number"
                min="0"
                max="65535"
                placeholder="6014"
                value={value.proxyPort || ""}
                onChange={(e) =>
                  onChange({ ...value, proxyPort: parseInt(e.target.value || "0", 10) || 0 })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Proxy Username</Label>
              <Input
                placeholder="proxy_user"
                value={value.proxyUsername}
                onChange={(e) => onChange({ ...value, proxyUsername: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Proxy Password</Label>
              <Input
                type="password"
                placeholder="••••••••"
                value={value.proxyPassword}
                onChange={(e) => onChange({ ...value, proxyPassword: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              {testMessage && (
                <span className={testMessage.ok ? "text-green-600 font-medium" : "text-destructive font-medium"}>
                  {testMessage.text}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!value.proxyHost || !value.proxyPort}
                onClick={handleAddPrimaryToPool}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add to Pool
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testingPrimary || !value.proxyHost || !value.proxyPort}
                onClick={handleTestPrimary}
              >
                {testingPrimary && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Test Proxy
              </Button>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-sm font-semibold">Auto-Failover Pool (for 1GB / HTTP 402 quota)</Label>
              <div className="flex items-center gap-2">
                <Label className="text-xs text-muted-foreground">Cooldown (hrs)</Label>
                <Input
                  type="number"
                  min="1"
                  max="72"
                  className="w-20 h-8 text-xs"
                  value={value.proxyCooldownHours}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      proxyCooldownHours: parseInt(e.target.value || "6", 10) || 6,
                    })
                  }
                />
              </div>
            </div>

            <Textarea
              rows={3}
              placeholder={"Bulk paste Webshare proxies (1 per line):\n45.38.107.97:6014:user1:pass1\n45.38.107.97:6014:user2:pass2"}
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!bulkInput.trim()}
                onClick={handleBulkAdd}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add Lines to Pool
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testingAll || !value.proxyPool.length}
                onClick={handleTestAllAndPromote}
              >
                {testingAll ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                )}
                Test All &amp; Auto-Select Working
              </Button>
              <span className="text-xs text-muted-foreground ml-auto">
                {value.proxyPool.length} account(s)
              </span>
            </div>

            {value.proxyPool.length > 0 && (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {value.proxyPool.map((item) => {
                  const isActive =
                    item.host.toLowerCase() === value.proxyHost.trim().toLowerCase() &&
                    item.port === value.proxyPort &&
                    item.username === value.proxyUsername;
                  return (
                    <div
                      key={item.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-xs ${
                        isActive ? "border-primary/60 bg-primary/5" : "bg-background"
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
                          {isActive && (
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
                            onChange({
                              ...value,
                              proxyPool: value.proxyPool.map((p) =>
                                p.id === item.id ? { ...p, enabled: checked } : p
                              ),
                            })
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          disabled={testingItemId === item.id}
                          onClick={() => handleTestPoolItem(item)}
                        >
                          {testingItemId === item.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            "Test"
                          )}
                        </Button>
                        {!isActive && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() =>
                              onChange({
                                ...value,
                                proxyScheme: item.scheme,
                                proxyHost: item.host,
                                proxyPort: item.port,
                                proxyUsername: item.username,
                                proxyPassword: item.password,
                              })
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
                            onChange({
                              ...value,
                              proxyPool: value.proxyPool.filter((p) => p.id !== item.id),
                            })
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
        </div>
      )}
    </div>
  );
}
