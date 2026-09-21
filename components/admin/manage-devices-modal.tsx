"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldAlert, MonitorSmartphone, Trash2, Loader2, AlertTriangle, CheckCircle, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

interface ManageDevicesModalProps {
  userId: string;
  initialMaxDevices: number;
  onUpdate: () => void;
}

export function ManageDevicesModal({ userId, initialMaxDevices, onUpdate }: ManageDevicesModalProps) {
  const [open, setOpen] = useState(false);
  const [maxDevices, setMaxDevices] = useState(initialMaxDevices || 1);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setMaxDevices(initialMaxDevices || 1);
      fetchSecurityData();
    }
  }, [open, initialMaxDevices]);

  const fetchSecurityData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/users/${userId}/security`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveMaxDevices = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxDevices }),
      });
      if (res.ok) {
        toast.success("Device limit updated");
        onUpdate();
      }
    } catch (err) {
      toast.error("Failed to update limit");
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (action: "RESET_UNLOCK" | "FORCE_PURGE") => {
    if (!confirm(`Are you sure you want to perform action: ${action}?`)) return;
    try {
      const res = await fetch(`/api/admin/users/${userId}/security`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        toast.success("Action executed successfully");
        fetchSecurityData();
        onUpdate();
      } else {
        toast.error("Failed to execute action");
      }
    } catch (e) {
      toast.error("Error executing action");
    }
  };

  const renderBadge = (badgeStr: string) => {
    if (badgeStr === "GREEN") return <Badge className="bg-green-500 hover:bg-green-600"><CheckCircle className="h-3 w-3 mr-1"/> Normal Activity</Badge>;
    if (badgeStr === "YELLOW") return <Badge className="bg-yellow-500 hover:bg-yellow-600"><AlertTriangle className="h-3 w-3 mr-1"/> Suspicious</Badge>;
    if (badgeStr === "RED") return <Badge className="bg-red-500 hover:bg-red-600"><ShieldX className="h-3 w-3 mr-1"/> High Risk / Locked</Badge>;
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <ShieldAlert className="h-4 w-4" />
          Security
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            Security & Device Control
            {data && renderBadge(data.aiBadge)}
          </DialogTitle>
        </DialogHeader>

        {loading || !data ? (
          <div className="py-8 text-center text-muted-foreground flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Fetching security intel...
          </div>
        ) : (
          <div className="space-y-6 mt-4">
            
            {/* Status & Alerts Panel */}
            {data.user.isLocked && data.user.lockedUntil && (
              <div className={`p-3 rounded-md border text-sm ${new Date(data.user.lockedUntil) > new Date() ? 'bg-red-50 text-red-700 border-red-200' : 'bg-gray-50 text-gray-700 border-gray-200'}`}>
                <strong>
                  {new Date(data.user.lockedUntil) > new Date() ? 'Account is CURRENTLY LOCKED!' : 'Account lock has EXPIRED'}
                </strong><br/>
                Reason: {data.user.lockReason}<br/>
                {new Date(data.user.lockedUntil) > new Date() 
                  ? `Locked Until: ${new Date(data.user.lockedUntil).toLocaleString()}`
                  : `Expired At: ${new Date(data.user.lockedUntil).toLocaleString()}`}
              </div>
            )}
            {data.user.forcePurgePending && (
              <div className="p-3 bg-yellow-50 text-yellow-700 rounded-md border border-yellow-200 text-sm">
                <strong>Force Purge Pending:</strong> The extension will wipe all cookies on its next 2-minute heartbeat.
              </div>
            )}

            {/* Super Controls */}
            <div className="grid grid-cols-2 gap-4">
               <div className="border p-4 rounded-md space-y-3">
                 <h4 className="font-semibold text-sm">Custom Device Limit</h4>
                 <div className="flex items-center gap-2">
                    <Input type="number" min="1" value={maxDevices} onChange={(e) => setMaxDevices(parseInt(e.target.value) || 1)} className="w-24" />
                    <Button onClick={handleSaveMaxDevices} disabled={saving} size="sm">Save</Button>
                 </div>
               </div>
               <div className="border p-4 rounded-md space-y-3">
                 <h4 className="font-semibold text-sm">Admin Super Controls</h4>
                 <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleAction("RESET_UNLOCK")}>Unlock & Reset</Button>
                    <Button variant="destructive" size="sm" onClick={() => handleAction("FORCE_PURGE")}>Force Purge</Button>
                 </div>
               </div>
            </div>

            {/* Extension Ledger */}
            <div>
              <h4 className="font-semibold text-sm mb-3">Extension Ledger (Devices)</h4>
              <div className="border rounded-md divide-y max-h-[200px] overflow-y-auto">
                {data.devices.length === 0 ? (
                  <div className="p-3 text-sm text-muted-foreground text-center">No extensions installed yet.</div>
                ) : (
                  data.devices.map((d: any) => (
                    <div key={d._id} className="p-3 flex justify-between items-center text-sm">
                       <div>
                         <p className="font-medium">Device: {d.deviceId.substring(0,8)}... (v{d.extensionVersion})</p>
                         <p className="text-muted-foreground text-xs">Last Seen: {new Date(d.lastSeenAt).toLocaleString()}</p>
                       </div>
                       <Badge variant={d.status === "ACTIVE" ? "default" : "secondary"}>{d.status}</Badge>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Security Logs */}
            <div>
              <h4 className="font-semibold text-sm mb-3">Recent Security Logs</h4>
              <div className="border rounded-md divide-y max-h-[200px] overflow-y-auto">
                {data.logs.length === 0 ? (
                  <div className="p-3 text-sm text-muted-foreground text-center">No recent security events.</div>
                ) : (
                  data.logs.map((log: any) => (
                    <div key={log._id} className="p-3 flex flex-col text-sm">
                       <div className="flex justify-between">
                         <span className="font-medium text-destructive">{log.eventType}</span>
                         <span className="text-xs text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</span>
                       </div>
                       <p className="text-xs text-muted-foreground mt-1">IP: {log.ip} • Device: {log.deviceId?.substring(0,8) || 'N/A'}</p>
                       {log.details?.message && <p className="text-xs mt-1 bg-muted p-1 rounded">{log.details.message}</p>}
                       {log.details?.extensionName && <p className="text-xs mt-1 bg-muted p-1 rounded">Ext: {log.details.extensionName}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
