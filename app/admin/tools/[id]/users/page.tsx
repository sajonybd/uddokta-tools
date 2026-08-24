"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, Users, Calendar, DollarSign, ExternalLink } from "lucide-react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function ToolUsersPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  // Downtime Compensation states
  const [showCompensateModal, setShowCompensateModal] = useState(false);
  const [downtimeStart, setDowntimeStart] = useState("");
  const [downtimeEnd, setDowntimeEnd] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);

  const getLocalISOString = (date: Date) => {
    const tzOffset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - tzOffset).toISOString().slice(0, 16);
  };

  const openCompensateModal = () => {
    const end = new Date();
    const start = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000); // 3 days ago default
    setDowntimeEnd(getLocalISOString(end));
    setDowntimeStart(getLocalISOString(start));
    setPreviewData(null);
    setShowCompensateModal(true);
  };

  const fetchUsersData = async () => {
    try {
      const res = await fetch(`/api/admin/tools/${id}/users`);
      if (!res.ok) throw new Error("Failed to load users");
      const data = await res.json();
      setData(data);
    } catch (err) {
      console.error(err);
      toast.error("Failed to load users list");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    fetchUsersData();
  }, [id]);

  const handlePreview = async () => {
    if (!downtimeStart || !downtimeEnd) return;
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const res = await fetch(`/api/admin/tools/${id}/compensate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          downtimeStart,
          downtimeEnd,
          preview: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to calculate preview");
      setPreviewData(data);
      toast.success(data.message || "Preview loaded successfully.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Error generating preview");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!downtimeStart || !downtimeEnd) return;
    if (!confirm(`Are you sure you want to apply compensation to ${previewData?.updatedCount} subscriptions? This will update database records and cannot be undone.`)) return;

    setSubmitLoading(true);
    try {
      const res = await fetch(`/api/admin/tools/${id}/compensate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          downtimeStart,
          downtimeEnd,
          preview: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to apply compensation");
      toast.success(data.message || "Compensation applied successfully!");
      setShowCompensateModal(false);
      setPreviewData(null);
      // Reload users list
      setLoading(true);
      fetchUsersData();
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Error applying compensation");
    } finally {
      setSubmitLoading(false);
    }
  };

  if (loading) return <div className="flex h-screen items-center justify-center"><Loader2 className="animate-spin h-8 w-8" /></div>;
  if (!data || !data.tool) return <div className="p-8 text-center text-red-500">Tool not found</div>;

  const { tool, subscriptions } = data;

  // Helper to format remaining time
  const getDaysRemaining = (endDateStr: string) => {
    const end = new Date(endDateStr);
    const now = new Date();
    const diffTime = end.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays <= 0) return "Expired";
    if (diffDays === 1) return "1 day remaining";
    if (diffDays > 365) return "Lifetime / Multi-year";
    return `${diffDays} days remaining`;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push("/admin/tools")}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Active Users: {tool.name}</h2>
            <p className="text-muted-foreground text-sm">List of users who currently have active access to this tool.</p>
          </div>
        </div>
        <Button onClick={openCompensateModal} className="bg-amber-600 hover:bg-amber-700 text-white font-medium shadow-sm transition-colors">
          Compensate Downtime
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Active Users</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{subscriptions.length}</div>
            <p className="text-xs text-muted-foreground">Unique active subscriptions</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Slot limit</CardTitle>
            <Badge className="h-4 w-4 p-0 rounded-full flex items-center justify-center text-[8px] bg-primary/20 text-primary border-0">L</Badge>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {tool.max_slots > 0 ? `${tool.max_slots} slots` : "Unlimited"}
            </div>
            <p className="text-xs text-muted-foreground">
              {tool.max_slots > 0 
                ? `${tool.max_slots - subscriptions.length} slots available`
                : "No limit set on this tool"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Tool category</CardTitle>
            <Badge className="h-4 w-4 p-0 rounded-full flex items-center justify-center text-[8px] bg-primary/20 text-primary border-0">C</Badge>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{tool.category}</div>
            <p className="text-xs text-muted-foreground">Category label</p>
          </CardContent>
        </Card>
      </div>

      <div className="border rounded-lg bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User Details</TableHead>
              <TableHead>Access Granted Via</TableHead>
              <TableHead>Billing/Interval</TableHead>
              <TableHead>Amount/Method</TableHead>
              <TableHead>Purchased On</TableHead>
              <TableHead>Expires On</TableHead>
              <TableHead>Time Left</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subscriptions.map((sub: any) => (
              <TableRow key={sub._id}>
                <TableCell>
                  <div>
                    <p className="font-semibold text-sm">{sub.user?.name || "Deleted User"}</p>
                    <p className="text-xs text-muted-foreground">{sub.user?.email || "N/A"}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={sub.itemType === "Tool" ? "outline" : "default"}>
                      {sub.itemType}
                    </Badge>
                    <span className="text-sm font-medium">
                      {sub.packageId?.name || "Direct Access"}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="text-sm capitalize">{sub.packageId?.interval || "N/A"}</span>
                </TableCell>
                <TableCell>
                  {sub.orderId ? (
                    <div>
                      <p className="text-sm font-semibold">${sub.orderId.finalAmount || 0}</p>
                      <p className="text-xs text-muted-foreground capitalize">{sub.orderId.paymentMethod || "online"}</p>
                    </div>
                  ) : (
                    <span className="text-muted-foreground text-xs">Manual Assign</span>
                  )}
                </TableCell>
                <TableCell>
                  <span className="text-sm">{new Date(sub.startDate).toLocaleDateString()}</span>
                </TableCell>
                <TableCell>
                  <span className="text-sm font-medium">{new Date(sub.endDate).toLocaleDateString()}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={getDaysRemaining(sub.endDate).includes("remaining") ? "outline" : "destructive"}>
                    {getDaysRemaining(sub.endDate)}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Link href={`/admin/users/${sub.user?._id}/subscriptions`}>
                    <Button size="sm" variant="outline" className="gap-1 text-xs text-primary hover:bg-primary hover:text-primary-foreground transition-colors">
                      Manage Sub <ExternalLink className="h-3 w-3" />
                    </Button>
                  </Link>
                </TableCell>
              </TableRow>
            ))}

            {subscriptions.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-12 text-muted-foreground">
                  No active users found for this tool.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={showCompensateModal} onOpenChange={(open) => {
        setShowCompensateModal(open);
        if (!open) {
          setPreviewData(null);
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Compensate Downtime: {tool.name}</DialogTitle>
            <DialogDescription>
              Select the period during which the tool was down. The system will calculate lost time for all overlapping subscriptions and add those days back.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="downtime-start">Downtime Start Date & Time</Label>
                <Input
                  id="downtime-start"
                  type="datetime-local"
                  value={downtimeStart}
                  onChange={(e) => {
                    setDowntimeStart(e.target.value);
                    setPreviewData(null);
                  }}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="downtime-end">Downtime End Date & Time (Today)</Label>
                <Input
                  id="downtime-end"
                  type="datetime-local"
                  value={downtimeEnd}
                  onChange={(e) => {
                    setDowntimeEnd(e.target.value);
                    setPreviewData(null);
                  }}
                  required
                />
              </div>
            </div>

            {previewLoading && (
              <div className="flex justify-center items-center py-6 text-sm text-muted-foreground gap-2">
                <Loader2 className="animate-spin h-4 w-4" /> Calculating compensation preview...
              </div>
            )}

            {previewData && (
              <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
                <div className="flex justify-between items-center">
                  <h4 className="text-sm font-semibold">Compensation Summary</h4>
                  <Badge variant="secondary">
                    {previewData.updatedCount} Subscriptions Affected
                  </Badge>
                </div>

                {previewData.updatedCount > 0 ? (
                  <div className="max-h-[200px] overflow-y-auto border rounded bg-background">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="py-2 text-xs">User</TableHead>
                          <TableHead className="py-2 text-xs">Overlap Days</TableHead>
                          <TableHead className="py-2 text-xs">Original End</TableHead>
                          <TableHead className="py-2 text-xs">New End</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {previewData.details.map((item: any, idx: number) => (
                          <TableRow key={idx} className="text-xs">
                            <TableCell className="py-2">
                              <div>
                                <p className="font-medium">{item.user?.name || "N/A"}</p>
                                <p className="text-[10px] text-muted-foreground">{item.user?.email}</p>
                              </div>
                            </TableCell>
                            <TableCell className="py-2 font-semibold text-amber-600 dark:text-amber-400">
                              +{item.overlapDays} days
                            </TableCell>
                            <TableCell className="py-2 text-muted-foreground">
                              {new Date(item.originalEnd).toLocaleDateString()}
                              {item.wasExpired && <Badge variant="destructive" className="ml-1 text-[8px] px-1 py-0 scale-90">Expired</Badge>}
                            </TableCell>
                            <TableCell className="py-2 font-medium">
                              {new Date(item.newEnd).toLocaleDateString()}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <p className="text-sm text-center py-4 text-muted-foreground">
                    No active subscriptions found during this downtime period.
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={handlePreview}
              disabled={previewLoading || submitLoading || !downtimeStart || !downtimeEnd}
            >
              {previewLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Preview Compensation
            </Button>
            <Button
              type="button"
              onClick={handleConfirm}
              disabled={submitLoading || previewLoading || !previewData || previewData.updatedCount === 0}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {submitLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Apply Compensation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
