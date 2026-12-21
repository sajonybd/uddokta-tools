"use client";

import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  Trash2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ShoppingBag,
  Search,
  Edit,
  RotateCcw,
  Users,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { compressImageFileToDataUrl } from "@/lib/image-upload";

const PROVIDERS = [
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "rocket", label: "Rocket" },
  { value: "bank", label: "Bank" },
  { value: "card", label: "USD / Dual-Currency Card" },
  { value: "crypto", label: "Crypto / Binance" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
];

const CREDIT_CATEGORIES = [
  { value: "subscription_sale", label: "Subscription / Past Sale" },
  { value: "manual_access", label: "Manual Access Payment" },
  { value: "renewal", label: "Renewal" },
  { value: "investment", label: "Partner Investment (Capital In)" },
  { value: "other_income", label: "Other Income" },
];

const DEBIT_CATEGORIES = [
  { value: "account_purchase", label: "Account Purchase (ChatGPT / Tool)" },
  { value: "refund", label: "Customer Refund" },
  { value: "proxy_cost", label: "Proxy Cost" },
  { value: "server_domain", label: "Server / Domain / Cloudflare" },
  { value: "marketing", label: "Marketing / Ads" },
  { value: "affiliate_payout", label: "Affiliate Payout" },
  { value: "profit_payout", label: "Partner Profit Payout" },
  { value: "partner_withdrawal", label: "Partner Capital Withdrawal" },
  { value: "other_expense", label: "Other Expense" },
];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  [...CREDIT_CATEGORIES, ...DEBIT_CATEGORIES].map((c) => [c.value, c.label])
);

const DURATION_PRESETS = [
  { days: 7, label: "7 Days" },
  { days: 30, label: "1 Month" },
  { days: 90, label: "3 Months" },
  { days: 180, label: "6 Months" },
  { days: 365, label: "1 Year" },
  { days: 36500, label: "Lifetime" },
];

const SALES_OR_REFUND_CATS = new Set(["subscription_sale", "manual_access", "renewal", "refund", "other_income"]);
const PARTNER_CATS = new Set(["investment", "profit_payout", "partner_withdrawal"]);

function fmtBDT(n: number) {
  const num = Number(n || 0);
  const abs = Math.abs(num).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${num < 0 ? "-" : ""}৳${abs}`;
}

function fmtUSD(n: number) {
  const num = Number(n || 0);
  const abs = Math.abs(num).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${num < 0 ? "-" : ""}$${abs}`;
}

export default function AdminAccountsPage() {
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [toolBreakdown, setToolBreakdown] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [partnerTotals, setPartnerTotals] = useState({
    totalInvestedBDT: 0,
    totalInvestedUSD: 0,
    netProfitBDT: 0,
    netProfitUSD: 0,
    fixedShareSum: 0,
    totalShareAssigned: 0,
  });
  const [usersList, setUsersList] = useState<any[]>([]);
  const [toolsList, setToolsList] = useState<any[]>([]);
  const [exchangeRate, setExchangeRate] = useState<number>(120);
  const [summary, setSummary] = useState({
    totalCreditBDT: 0,
    totalCreditUSD: 0,
    totalDebitBDT: 0,
    totalDebitUSD: 0,
    netBDT: 0,
    netUSD: 0,
    grossSalesBDT: 0,
    grossSalesUSD: 0,
    totalRefundBDT: 0,
    totalRefundUSD: 0,
    netRevenueBDT: 0,
    netRevenueUSD: 0,
    operatingExpenseBDT: 0,
    operatingExpenseUSD: 0,
    netProfitBDT: 0,
    netProfitUSD: 0,
    accountPurchaseBDT: 0,
    accountPurchaseUSD: 0,
    totalInvestmentBDT: 0,
    totalInvestmentUSD: 0,
    totalPartnerPayoutBDT: 0,
    totalPartnerPayoutUSD: 0,
    count: 0,
  });

  // Filters
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [searchQ, setSearchQ] = useState<string>("");

  // Transaction Dialog
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [txSaving, setTxSaving] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txForm, setTxForm] = useState({
    type: "credit" as "credit" | "debit",
    category: "subscription_sale",
    accountId: "",
    currency: "BDT" as "BDT" | "USD",
    amount: "",
    exchangeRate: "120",
    date: new Date().toISOString().slice(0, 10),
    description: "",
    userId: "",
    customerName: "",
    toolId: "",
    toolName: "",
    durationDays: "30",
    durationLabel: "1 Month",
    partnerId: "",
    investorName: "",
    senderNumber: "",
    trxId: "",
    smsText: "",
    proofImage: "",
    notes: "",
    serviceName: "ChatGPT",
    accountEmail: "",
    accountPassword: "",
    accountDetails: "",
    vendorSource: "",
    vendorContact: "",
    expiresAt: "",
  });

  // Payment Account Dialog
  const [accDialogOpen, setAccDialogOpen] = useState(false);
  const [accSaving, setAccSaving] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accForm, setAccForm] = useState({
    name: "",
    provider: "bkash",
    accountNumber: "",
    accountType: "personal",
    currency: "BDT",
    openingBalance: "0",
    instructions: "",
    notes: "",
    isActive: true,
    showOnCheckout: true,
  });

  // Partner Dialog
  const [partnerDialogOpen, setPartnerDialogOpen] = useState(false);
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [partnerForm, setPartnerForm] = useState({
    name: "",
    phone: "",
    email: "",
    shareMode: "auto_by_invest" as "auto_by_invest" | "fixed",
    sharePercent: "0",
    notes: "",
    isActive: true,
  });

  const [detailTx, setDetailTx] = useState<any>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    Promise.all([
      fetch("/api/admin/users").then((r) => (r.ok ? r.json() : [])),
      fetch("/api/admin/tools").then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([u, t]) => {
        if (Array.isArray(u)) setUsersList(u);
        else if (Array.isArray(u?.users)) setUsersList(u.users);
        if (Array.isArray(t)) setToolsList(t);
      })
      .catch(() => {});
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (typeFilter !== "all") params.set("type", typeFilter);
      if (accountFilter !== "all") params.set("accountId", accountFilter);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (searchQ.trim()) params.set("q", searchQ.trim());

      const [accRes, ledRes, partRes] = await Promise.all([
        fetch("/api/admin/accounts", { cache: "no-store" }),
        fetch(`/api/admin/ledger?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/admin/partners", { cache: "no-store" }),
      ]);
      if (accRes.ok) {
        const accData = await accRes.json();
        setAccounts(Array.isArray(accData) ? accData : []);
      }
      if (ledRes.ok) {
        const ledData = await ledRes.json();
        setTransactions(Array.isArray(ledData.transactions) ? ledData.transactions : []);
        setToolBreakdown(Array.isArray(ledData.toolBreakdown) ? ledData.toolBreakdown : []);
        if (ledData.summary) setSummary(ledData.summary);
        if (ledData.exchangeRate) setExchangeRate(ledData.exchangeRate);
      }
      if (partRes.ok) {
        const partData = await partRes.json();
        setPartners(Array.isArray(partData.partners) ? partData.partners : []);
        if (partData.totals) setPartnerTotals(partData.totals);
      }
    } catch {
      toast.error("Failed to load accounts & ledger");
    } finally {
      setLoading(false);
    }
  }, [typeFilter, accountFilter, categoryFilter, fromDate, toDate, searchQ]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const openTxDialog = (
    mode: "credit" | "debit" | "account_purchase" | "refund" | "investment" | "profit_payout",
    presetPartnerId?: string
  ) => {
    const defaultAcc = accounts.find((a) => a.isActive)?._id || "";
    const isCredit = mode === "credit" || mode === "investment";
    setEditingTxId(null);
    setTxForm({
      type: isCredit ? "credit" : "debit",
      category:
        mode === "credit"
          ? "subscription_sale"
          : mode === "investment"
          ? "investment"
          : mode === "refund"
          ? "refund"
          : mode === "profit_payout"
          ? "profit_payout"
          : mode === "account_purchase"
          ? "account_purchase"
          : "proxy_cost",
      accountId: defaultAcc,
      currency: mode === "account_purchase" ? "USD" : "BDT",
      amount: "",
      exchangeRate: String(exchangeRate || 120),
      date: new Date().toISOString().slice(0, 10),
      description: "",
      userId: "",
      customerName: "",
      toolId: "",
      toolName: "",
      durationDays: mode === "credit" ? "30" : "",
      durationLabel: mode === "credit" ? "1 Month" : "",
      partnerId: presetPartnerId || partners[0]?._id || "",
      investorName: "",
      senderNumber: "",
      trxId: "",
      smsText: "",
      proofImage: "",
      notes: "",
      serviceName: "ChatGPT Plus",
      accountEmail: "",
      accountPassword: "",
      accountDetails: "",
      vendorSource: "",
      vendorContact: "",
      expiresAt: "",
    });
    setTxDialogOpen(true);
  };

  const openEditTx = (tx: any) => {
    setEditingTxId(tx._id);
    const ap = tx.accountPurchase || {};
    setTxForm({
      type: tx.type === "debit" ? "debit" : "credit",
      category: tx.category || (tx.type === "debit" ? "other_expense" : "subscription_sale"),
      accountId: tx.accountId?._id || tx.accountId || "",
      currency: tx.originalCurrency === "USD" ? "USD" : "BDT",
      amount: String(tx.originalCurrency === "USD" ? tx.amountUSD || "" : tx.amountBDT || ""),
      exchangeRate: String(tx.exchangeRate || exchangeRate || 120),
      date: tx.date ? new Date(tx.date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      description: tx.description || "",
      userId: tx.userId?._id || tx.userId || "",
      customerName: tx.customerName || tx.userId?.name || "",
      toolId: tx.toolId?._id || tx.toolId || "",
      toolName: tx.toolName || tx.toolId?.name || "",
      durationDays: tx.durationDays ? String(tx.durationDays) : "",
      durationLabel: tx.durationLabel || "",
      partnerId: tx.partnerId?._id || tx.partnerId || "",
      investorName: tx.investorName || tx.partnerId?.name || "",
      senderNumber: tx.senderNumber || "",
      trxId: tx.trxId || "",
      smsText: tx.smsText || "",
      proofImage: tx.proofImage || "",
      notes: tx.notes || "",
      serviceName: ap.serviceName || "",
      accountEmail: ap.accountEmail || "",
      accountPassword: ap.accountPassword || "",
      accountDetails: ap.accountDetails || "",
      vendorSource: ap.vendorSource || "",
      vendorContact: ap.vendorContact || "",
      expiresAt: ap.expiresAt ? new Date(ap.expiresAt).toISOString().slice(0, 10) : "",
    });
    setTxDialogOpen(true);
  };

  const handleSaveTx = async () => {
    if (!txForm.amount || Number(txForm.amount) <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    setTxSaving(true);
    try {
      const payload: any = {
        type: txForm.type,
        category: txForm.category,
        accountId: txForm.accountId || null,
        currency: txForm.currency,
        amount: Number(txForm.amount),
        exchangeRate: Number(txForm.exchangeRate) || exchangeRate,
        date: txForm.date,
        description:
          txForm.description.trim() ||
          (txForm.category === "account_purchase"
            ? `${txForm.serviceName} (${txForm.accountEmail || txForm.vendorSource || "Account"})`
            : txForm.category === "refund"
            ? `Refund: ${txForm.customerName || "Customer"} ${txForm.toolName ? `(${txForm.toolName})` : ""}`.trim()
            : txForm.category === "investment"
            ? `Investment: ${txForm.investorName || partners.find((p) => p._id === txForm.partnerId)?.name || "Partner"}`
            : SALES_OR_REFUND_CATS.has(txForm.category)
            ? `${txForm.toolName || "Sale"} — ${txForm.customerName || "Customer"}${txForm.durationLabel ? ` (${txForm.durationLabel})` : ""}`
            : CATEGORY_LABEL[txForm.category] || txForm.category),
        userId: txForm.userId || null,
        customerName: txForm.customerName,
        toolId: txForm.toolId || null,
        toolName: txForm.toolName,
        durationDays: Number(txForm.durationDays || 0) || 0,
        durationLabel: txForm.durationLabel,
        partnerId: txForm.partnerId || null,
        investorName: txForm.investorName,
        senderNumber: txForm.senderNumber,
        trxId: txForm.trxId,
        smsText: txForm.smsText,
        proofImage: txForm.proofImage,
        notes: txForm.notes,
      };
      if (txForm.category === "account_purchase") {
        payload.accountPurchase = {
          serviceName: txForm.serviceName || txForm.toolName,
          accountEmail: txForm.accountEmail,
          accountPassword: txForm.accountPassword,
          accountDetails: txForm.accountDetails,
          vendorSource: txForm.vendorSource,
          vendorContact: txForm.vendorContact,
          purchasedAt: txForm.date,
          expiresAt: txForm.expiresAt || null,
        };
      }

      const url = editingTxId ? `/api/admin/ledger/${editingTxId}` : "/api/admin/ledger";
      const res = await fetch(url, {
        method: editingTxId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save entry");
      toast.success(editingTxId ? "Entry updated" : txForm.type === "credit" ? "Income recorded" : "Expense recorded");
      setTxDialogOpen(false);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || "Save failed");
    } finally {
      setTxSaving(false);
    }
  };

  const handleDeleteTx = async (id: string) => {
    if (!confirm("Delete this ledger entry?")) return;
    try {
      const res = await fetch(`/api/admin/ledger/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Entry deleted");
      if (detailTx?._id === id) setDetailTx(null);
      fetchAll();
    } catch {
      toast.error("Failed to delete entry");
    }
  };

  // Account Handlers
  const openNewAccount = () => {
    setEditingAccountId(null);
    setAccForm({
      name: "",
      provider: "bkash",
      accountNumber: "",
      accountType: "personal",
      currency: "BDT",
      openingBalance: "0",
      instructions: "",
      notes: "",
      isActive: true,
      showOnCheckout: true,
    });
    setAccDialogOpen(true);
  };

  const openEditAccount = (acc: any) => {
    setEditingAccountId(acc._id);
    setAccForm({
      name: acc.name || "",
      provider: acc.provider || "bkash",
      accountNumber: acc.accountNumber || "",
      accountType: acc.accountType || "personal",
      currency: acc.currency || "BDT",
      openingBalance: String(acc.openingBalance ?? 0),
      instructions: acc.instructions || "",
      notes: acc.notes || "",
      isActive: acc.isActive !== false,
      showOnCheckout: acc.showOnCheckout !== false,
    });
    setAccDialogOpen(true);
  };

  const handleSaveAccount = async () => {
    if (!accForm.name.trim()) {
      toast.error("Account name is required");
      return;
    }
    setAccSaving(true);
    try {
      const url = editingAccountId
        ? `/api/admin/accounts/${editingAccountId}`
        : "/api/admin/accounts";
      const res = await fetch(url, {
        method: editingAccountId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...accForm,
          openingBalance: Number(accForm.openingBalance || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save account");
      toast.success(editingAccountId ? "Account updated" : "Account added");
      setAccDialogOpen(false);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save account");
    } finally {
      setAccSaving(false);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!confirm("Delete this payment account?")) return;
    try {
      const res = await fetch(`/api/admin/accounts/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Delete failed");
      toast.success("Account deleted");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || "Cannot delete account");
    }
  };

  // Partner Handlers
  const openNewPartner = () => {
    setEditingPartnerId(null);
    setPartnerForm({
      name: "",
      phone: "",
      email: "",
      shareMode: "auto_by_invest",
      sharePercent: "0",
      notes: "",
      isActive: true,
    });
    setPartnerDialogOpen(true);
  };

  const openEditPartner = (p: any) => {
    setEditingPartnerId(p._id);
    setPartnerForm({
      name: p.name || "",
      phone: p.phone || "",
      email: p.email || "",
      shareMode: p.shareMode === "fixed" ? "fixed" : "auto_by_invest",
      sharePercent: String(p.sharePercent ?? 0),
      notes: p.notes || "",
      isActive: p.isActive !== false,
    });
    setPartnerDialogOpen(true);
  };

  const handleSavePartner = async () => {
    if (!partnerForm.name.trim()) {
      toast.error("Partner name is required");
      return;
    }
    setPartnerSaving(true);
    try {
      const url = editingPartnerId
        ? `/api/admin/partners/${editingPartnerId}`
        : "/api/admin/partners";
      const res = await fetch(url, {
        method: editingPartnerId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...partnerForm,
          sharePercent: Number(partnerForm.sharePercent || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save partner");
      toast.success(editingPartnerId ? "Partner updated" : "Partner added");
      setPartnerDialogOpen(false);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save partner");
    } finally {
      setPartnerSaving(false);
    }
  };

  const handleDeletePartner = async (id: string) => {
    if (!confirm("Delete this partner?")) return;
    try {
      const res = await fetch(`/api/admin/partners/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Delete failed");
      toast.success("Partner deleted");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.message || "Cannot delete partner");
    }
  };

  const purchasedAccounts = transactions.filter((t) => t.category === "account_purchase");

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Accounts &amp; Ledger</h1>
          <p className="text-sm text-muted-foreground">
            bKash / Nagad / Rocket / Bank debit-credit, P&amp;L, refunds, past sales &amp; invest/share tracker. Rate: $1 = ৳{exchangeRate}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => openTxDialog("credit")}>
            <ArrowDownLeft className="mr-1.5 h-4 w-4 text-green-600" />
            Add Sale / Past Entry
          </Button>
          <Button variant="outline" size="sm" onClick={() => openTxDialog("refund")}>
            <RotateCcw className="mr-1.5 h-4 w-4 text-orange-600" />
            Refund
          </Button>
          <Button variant="outline" size="sm" onClick={() => openTxDialog("account_purchase")}>
            <ShoppingBag className="mr-1.5 h-4 w-4 text-amber-600" />
            Account Purchase
          </Button>
          <Button size="sm" onClick={() => openTxDialog("debit")}>
            <ArrowUpRight className="mr-1.5 h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      {/* True Business Profit/Loss KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Net Revenue (Sales − Refund)</CardDescription>
            <CardTitle className="text-2xl text-green-600">{fmtBDT(summary.netRevenueBDT)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-0.5">
            <div>Sales: {fmtBDT(summary.grossSalesBDT)} ({fmtUSD(summary.grossSalesUSD)})</div>
            <div className="text-orange-600">Refunds: -{fmtBDT(summary.totalRefundBDT)} ({fmtUSD(summary.totalRefundUSD)})</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Operating Expenses (ব্যয়)</CardDescription>
            <CardTitle className="text-2xl text-red-600">{fmtBDT(summary.operatingExpenseBDT)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-0.5">
            <div>{fmtUSD(summary.operatingExpenseUSD)} total operating cost</div>
            <div>Accounts: {fmtUSD(summary.accountPurchaseUSD)} ({fmtBDT(summary.accountPurchaseBDT)})</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Net Profit / Loss (লাভ / ক্ষতি)</CardDescription>
            <CardTitle className={`text-2xl ${summary.netProfitBDT >= 0 ? "text-emerald-600" : "text-red-600"}`}>
              {fmtBDT(summary.netProfitBDT)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-0.5">
            <div>{fmtUSD(summary.netProfitUSD)}</div>
            <div>Excludes investment capital &amp; payouts</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cash Balance (All Accounts)</CardDescription>
            <CardTitle className="text-2xl">{fmtBDT(summary.netBDT)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-0.5">
            <div>Invest In: +{fmtBDT(summary.totalInvestmentBDT)}</div>
            <div>Partner Payout: -{fmtBDT(summary.totalPartnerPayoutBDT)}</div>
          </CardContent>
        </Card>
      </div>

      {/* Quick Account Balances Strip */}
      {accounts.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {accounts.map((acc) => {
            const selected = accountFilter === acc._id;
            const bal = acc.stats?.currentBalance ?? 0;
            const isUsd = acc.currency === "USD";
            return (
              <button
                key={acc._id}
                type="button"
                onClick={() => setAccountFilter(selected ? "all" : acc._id)}
                className={`text-left rounded-lg border p-3 transition ${
                  selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card hover:bg-accent/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{acc.name}</span>
                  <Badge variant="outline" className="uppercase text-[10px]">
                    {acc.provider}
                  </Badge>
                </div>
                {acc.accountNumber && (
                  <div className="text-[11px] font-mono text-muted-foreground mt-0.5">{acc.accountNumber}</div>
                )}
                <div className="mt-2 text-lg font-bold">
                  {isUsd ? fmtUSD(bal) : fmtBDT(bal)}
                </div>
                <div className="text-[11px] text-muted-foreground flex gap-2 mt-0.5">
                  <span className="text-green-600">
                    +{isUsd ? fmtUSD(acc.stats?.creditUSD || 0) : fmtBDT(acc.stats?.creditBDT || 0)}
                  </span>
                  <span className="text-red-600">
                    -{isUsd ? fmtUSD(acc.stats?.debitUSD || 0) : fmtBDT(acc.stats?.debitBDT || 0)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Tabs defaultValue="ledger" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="ledger">Debit / Credit Ledger ({transactions.length})</TabsTrigger>
          <TabsTrigger value="tools">Tool Profit / Loss ({toolBreakdown.length})</TabsTrigger>
          <TabsTrigger value="invest">Invest &amp; Share ({partners.length})</TabsTrigger>
          <TabsTrigger value="purchases">Account Purchases ({purchasedAccounts.length})</TabsTrigger>
          <TabsTrigger value="accounts">Payment Accounts ({accounts.length})</TabsTrigger>
        </TabsList>

        {/* Tab 1: Ledger */}
        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                placeholder="Search user, tool, TRX ID, sender, vendor, duration..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="pl-8 h-9"
              />
            </div>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-[145px] h-9 text-xs"
              title="From date"
            />
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-[145px] h-9 text-xs"
              title="To date"
            />
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-[130px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="credit">Credit (In)</SelectItem>
                <SelectItem value="debit">Debit (Out)</SelectItem>
              </SelectContent>
            </Select>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[185px] h-9"><SelectValue placeholder="All Categories" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {[...CREDIT_CATEGORIES, ...DEBIT_CATEGORIES].map((c) => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-3 text-left">Date</th>
                    <th className="p-3 text-left">Type / Category</th>
                    <th className="p-3 text-left">User / Tool / Duration</th>
                    <th className="p-3 text-left">Account</th>
                    <th className="p-3 text-right">BDT</th>
                    <th className="p-3 text-right">USD</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        No transactions found.
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => {
                      const displayUser = tx.userId?.name || tx.customerName || "";
                      const displayTool = tx.toolId?.name || tx.toolName || tx.accountPurchase?.serviceName || "";
                      const displayPartner = tx.partnerId?.name || tx.investorName || "";
                      return (
                        <tr key={tx._id} className="border-b last:border-0 hover:bg-muted/20">
                          <td className="p-3 whitespace-nowrap text-xs">
                            {new Date(tx.date || tx.createdAt).toLocaleDateString()}
                          </td>
                          <td className="p-3">
                            <Badge
                              variant={
                                tx.category === "refund"
                                  ? "secondary"
                                  : tx.type === "credit"
                                  ? "default"
                                  : "destructive"
                              }
                              className="text-[10px] uppercase"
                            >
                              {tx.category === "refund" ? "refund" : tx.type}
                            </Badge>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {CATEGORY_LABEL[tx.category] || tx.category}
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="font-medium">{tx.description || "—"}</div>
                            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground mt-0.5">
                              {displayUser && <span>User: <strong>{displayUser}</strong></span>}
                              {displayTool && <span>Tool: <strong>{displayTool}</strong></span>}
                              {(tx.durationLabel || tx.durationDays > 0) && (
                                <Badge variant="outline" className="text-[10px] py-0 h-4">
                                  {tx.durationLabel || `${tx.durationDays} Days`}
                                </Badge>
                              )}
                              {displayPartner && <span>Partner: <strong>{displayPartner}</strong></span>}
                              {tx.senderNumber && <span className="font-mono">From: {tx.senderNumber}</span>}
                              {tx.trxId && <span className="font-mono">TRX: {tx.trxId}</span>}
                              {tx.proofImage && (
                                <span className="inline-flex items-center gap-0.5 text-primary">
                                  <ImageIcon className="h-3 w-3" /> Screenshot
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-xs">
                            {tx.accountId ? (
                              <div>
                                <span className="font-medium">{tx.accountId.name}</span>
                                <div className="text-[10px] uppercase text-muted-foreground">
                                  {tx.accountId.provider}
                                </div>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Unassigned</span>
                            )}
                          </td>
                          <td className={`p-3 text-right font-mono font-semibold whitespace-nowrap ${tx.type === "credit" ? "text-green-600" : "text-red-600"}`}>
                            {tx.type === "credit" ? "+" : "-"}{fmtBDT(tx.amountBDT)}
                          </td>
                          <td className={`p-3 text-right font-mono text-xs whitespace-nowrap ${tx.type === "credit" ? "text-green-600" : "text-red-600"}`}>
                            {tx.type === "credit" ? "+" : "-"}{fmtUSD(tx.amountUSD)}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setShowPassword(false); setDetailTx(tx); }}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditTx(tx)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDeleteTx(tx._id)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Tool-wise Profit / Loss */}
        <TabsContent value="tools" className="space-y-4">
          <p className="text-sm text-muted-foreground">
            কোন tool থেকে কত টাকা income, কত refund, কত খরচ এবং নিট লাভ/ক্ষতি হয়েছে (উপরের date filter অনুযায়ী)।
          </p>
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-3 text-left">Tool / Service</th>
                    <th className="p-3 text-right">Sales Count</th>
                    <th className="p-3 text-right">Gross Sales</th>
                    <th className="p-3 text-right">Refunds</th>
                    <th className="p-3 text-right">Net Revenue</th>
                    <th className="p-3 text-right">Expenses</th>
                    <th className="p-3 text-right">Profit / Loss</th>
                  </tr>
                </thead>
                <tbody>
                  {toolBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        No tool-linked transactions yet. Add a Tool Name when recording past sales/expenses.
                      </td>
                    </tr>
                  ) : (
                    toolBreakdown.map((row) => (
                      <tr key={row.toolName} className="border-b last:border-0">
                        <td className="p-3 font-semibold">{row.toolName}</td>
                        <td className="p-3 text-right">
                          {row.salesCount}
                          {row.refundCount > 0 && (
                            <span className="text-[11px] text-orange-600 ml-1">({row.refundCount} ref)</span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono text-green-600">
                          {fmtBDT(row.grossSalesBDT)}
                          <div className="text-[10px] text-muted-foreground">{fmtUSD(row.grossSalesUSD)}</div>
                        </td>
                        <td className="p-3 text-right font-mono text-orange-600">
                          {fmtBDT(row.refundBDT)}
                          <div className="text-[10px] text-muted-foreground">{fmtUSD(row.refundUSD)}</div>
                        </td>
                        <td className="p-3 text-right font-mono font-medium">
                          {fmtBDT(row.netRevenueBDT)}
                          <div className="text-[10px] text-muted-foreground">{fmtUSD(row.netRevenueUSD)}</div>
                        </td>
                        <td className="p-3 text-right font-mono text-red-600">
                          {fmtBDT(row.expenseBDT)}
                          <div className="text-[10px] text-muted-foreground">{fmtUSD(row.expenseUSD)}</div>
                        </td>
                        <td className={`p-3 text-right font-mono font-bold ${row.profitBDT >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                          {fmtBDT(row.profitBDT)}
                          <div className="text-[10px] font-normal text-muted-foreground">{fmtUSD(row.profitUSD)}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Invest & Share */}
        <TabsContent value="invest" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm text-muted-foreground">
                Total Invested: <strong>{fmtBDT(partnerTotals.totalInvestedBDT)}</strong> ({fmtUSD(partnerTotals.totalInvestedUSD)}) •
                All-time Net Profit: <strong className={partnerTotals.netProfitBDT >= 0 ? "text-emerald-600" : "text-red-600"}>{fmtBDT(partnerTotals.netProfitBDT)}</strong> ({fmtUSD(partnerTotals.netProfitUSD)})
              </p>
              {partnerTotals.totalShareAssigned > 0 && Math.abs(partnerTotals.totalShareAssigned - 100) > 0.5 && (
                <p className="text-xs text-amber-600 flex items-center gap-1 mt-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Total active share % is {partnerTotals.totalShareAssigned}% (recommended: 100%).
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => openTxDialog("investment")}>
                <ArrowDownLeft className="mr-1.5 h-4 w-4 text-green-600" />
                Add Investment
              </Button>
              <Button variant="outline" size="sm" onClick={() => openTxDialog("profit_payout")}>
                <ArrowUpRight className="mr-1.5 h-4 w-4 text-red-600" />
                Profit Payout
              </Button>
              <Button size="sm" onClick={openNewPartner}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Partner / Investor
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {partners.length === 0 ? (
              <Card className="md:col-span-2">
                <CardContent className="p-8 text-center text-muted-foreground">
                  No partners/investors added yet. Add partners to calculate investment &amp; profit shares automatically.
                </CardContent>
              </Card>
            ) : (
              partners.map((p) => {
                const s = p.stats || {};
                return (
                  <Card key={p._id} className={!p.isActive ? "opacity-60" : ""}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base flex items-center gap-2">
                            <Users className="h-4 w-4 text-primary" />
                            {p.name}
                          </CardTitle>
                          <CardDescription>
                            {p.phone || p.email || "Partner"} •{" "}
                            <Badge variant="outline" className="text-[10px]">
                              {p.shareMode === "fixed"
                                ? `Fixed ${s.effectiveSharePercent}%`
                                : `Auto ${s.effectiveSharePercent}% by Invest`}
                            </Badge>
                          </CardDescription>
                        </div>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditPartner(p)}>
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDeletePartner(p._id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Total Invested</span>
                        <span className="font-mono font-semibold">{fmtBDT(s.investedBDT)} ({fmtUSD(s.investedUSD)})</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Capital Withdrawn</span>
                        <span className="font-mono text-red-600">{fmtBDT(s.withdrawnBDT)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Net Capital Remaining</span>
                        <span className="font-mono font-medium">{fmtBDT(s.netCapitalBDT)}</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t">
                        <span className="text-muted-foreground">Calculated Profit Share ({s.effectiveSharePercent}%)</span>
                        <span className={`font-mono font-bold ${s.profitShareBDT >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                          {fmtBDT(s.profitShareBDT)} ({fmtUSD(s.profitShareUSD)})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Profit Already Paid</span>
                        <span className="font-mono">{fmtBDT(s.profitPaidBDT)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-sm pt-1">
                        <span>Payable Profit Due</span>
                        <span className={s.payableProfitBDT >= 0 ? "text-primary" : "text-red-600"}>
                          {fmtBDT(s.payableProfitBDT)}
                        </span>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button size="sm" variant="outline" className="h-7 text-xs flex-1" onClick={() => openTxDialog("investment", p._id)}>
                          + Invest
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs flex-1" onClick={() => openTxDialog("profit_payout", p._id)}>
                          Pay Profit
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        {/* Tab 4: Account Purchases */}
        <TabsContent value="purchases" className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-sm text-muted-foreground">
              ChatGPT, Canva, Grok, বা অন্য tool account কোথা থেকে কেনা হয়েছে এবং কত USD/BDT খরচ হয়েছে।
            </p>
            <Button size="sm" onClick={() => openTxDialog("account_purchase")}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Purchased Account
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {purchasedAccounts.length === 0 ? (
              <Card className="md:col-span-2">
                <CardContent className="p-8 text-center text-muted-foreground">
                  No purchased accounts recorded yet.
                </CardContent>
              </Card>
            ) : (
              purchasedAccounts.map((tx) => {
                const ap = tx.accountPurchase || {};
                const revealed = Boolean(revealedIds[tx._id]);
                return (
                  <Card key={tx._id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">{ap.serviceName || tx.description}</CardTitle>
                          <CardDescription>
                            Source: <strong>{ap.vendorSource || "N/A"}</strong>
                            {ap.vendorContact ? ` (${ap.vendorContact})` : ""}
                          </CardDescription>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-red-600">{fmtUSD(tx.amountUSD)}</div>
                          <div className="text-xs text-muted-foreground">{fmtBDT(tx.amountBDT)}</div>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-1.5 text-xs">
                      {ap.accountEmail && (
                        <div><strong>Email / ID:</strong> <span className="font-mono">{ap.accountEmail}</span></div>
                      )}
                      {ap.accountPassword && (
                        <div className="flex items-center gap-2">
                          <strong>Password:</strong>
                          <span className="font-mono">{revealed ? ap.accountPassword : "••••••••"}</span>
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            onClick={() => setRevealedIds((p) => ({ ...p, [tx._id]: !p[tx._id] }))}
                          >
                            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      )}
                      {ap.accountDetails && (
                        <div className="text-muted-foreground whitespace-pre-wrap">{ap.accountDetails}</div>
                      )}
                      <div className="flex flex-wrap gap-3 pt-2 border-t text-muted-foreground">
                        <span>Purchased: {new Date(ap.purchasedAt || tx.date).toLocaleDateString()}</span>
                        {ap.expiresAt && <span>Expires: {new Date(ap.expiresAt).toLocaleDateString()}</span>}
                        {tx.accountId && <span>Paid via: {tx.accountId.name}</span>}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        {/* Tab 5: Payment Accounts */}
        <TabsContent value="accounts" className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-sm text-muted-foreground">
              Add your bKash, Nagad, Rocket, Bank, or USD Card accounts. Active checkout accounts automatically appear on Checkout.
            </p>
            <Button size="sm" onClick={openNewAccount}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Payment Account
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.map((acc) => {
              const isUsd = acc.currency === "USD";
              return (
                <Card key={acc._id} className={!acc.isActive ? "opacity-60" : ""}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-primary" />
                          {acc.name}
                        </CardTitle>
                        <CardDescription className="uppercase text-[11px] mt-0.5">
                          {acc.provider} • {acc.accountType} • {acc.currency}
                        </CardDescription>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditAccount(acc)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDeleteAccount(acc._id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {acc.accountNumber && (
                      <div className="font-mono text-sm font-medium">{acc.accountNumber}</div>
                    )}
                    <div className="flex justify-between pt-2 border-t">
                      <span className="text-muted-foreground">Current Balance</span>
                      <span className="font-bold text-sm">
                        {isUsd ? fmtUSD(acc.stats?.currentBalance || 0) : fmtBDT(acc.stats?.currentBalance || 0)}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Opening: {isUsd ? fmtUSD(acc.openingBalance) : fmtBDT(acc.openingBalance)}</span>
                      <span>{acc.stats?.txCount || 0} txn(s)</span>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <Badge variant={acc.isActive ? "default" : "secondary"} className="text-[10px]">
                        {acc.isActive ? "Active" : "Inactive"}
                      </Badge>
                      {acc.showOnCheckout && (
                        <Badge variant="outline" className="text-[10px]">Shown on Checkout</Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>

      {/* Add / Edit Transaction Dialog */}
      <Dialog open={txDialogOpen} onOpenChange={setTxDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingTxId
                ? "Edit Ledger Entry"
                : txForm.type === "credit"
                ? txForm.category === "investment"
                  ? "Record Partner Investment"
                  : "Record Sale / Past Income (Credit)"
                : txForm.category === "refund"
                ? "Record Customer Refund"
                : txForm.category === "account_purchase"
                ? "Record Purchased Account (Debit)"
                : "Record Expense (Debit)"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Type</Label>
                <Select
                  value={txForm.type}
                  onValueChange={(v: any) =>
                    setTxForm((p) => ({
                      ...p,
                      type: v,
                      category: v === "credit" ? "subscription_sale" : "account_purchase",
                    }))
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="credit">Credit (In)</SelectItem>
                    <SelectItem value="debit">Debit (Out)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select value={txForm.category} onValueChange={(v) => setTxForm((p) => ({ ...p, category: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(txForm.type === "credit" ? CREDIT_CATEGORIES : DEBIT_CATEGORIES).map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{txForm.type === "credit" ? "Received In Account" : "Paid From Account"}</Label>
                <Select value={txForm.accountId || "none"} onValueChange={(v) => setTxForm((p) => ({ ...p, accountId: v === "none" ? "" : v }))}>
                  <SelectTrigger><SelectValue placeholder="Select account" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Unassigned</SelectItem>
                    {accounts.map((acc) => (
                      <SelectItem key={acc._id} value={acc._id}>
                        [{acc.provider.toUpperCase()}] {acc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Date (can backdate past records)</Label>
                <Input type="date" value={txForm.date} onChange={(e) => setTxForm((p) => ({ ...p, date: e.target.value }))} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Amount</Label>
                <Input type="number" min="0" step="0.01" placeholder="500" value={txForm.amount} onChange={(e) => setTxForm((p) => ({ ...p, amount: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <Select value={txForm.currency} onValueChange={(v: any) => setTxForm((p) => ({ ...p, currency: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BDT">BDT (৳)</SelectItem>
                    <SelectItem value="USD">USD ($)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Rate (৳ / $1)</Label>
                <Input type="number" min="1" step="0.1" value={txForm.exchangeRate} onChange={(e) => setTxForm((p) => ({ ...p, exchangeRate: e.target.value }))} />
              </div>
            </div>

            {/* Customer / Tool / Duration (for past sales, renewals, refunds) */}
            {SALES_OR_REFUND_CATS.has(txForm.category) && (
              <div className="space-y-2.5 rounded-lg border p-3 bg-muted/20">
                <div className="text-xs font-semibold">User, Tool &amp; Duration Details</div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Existing User (optional)</Label>
                    <Select
                      value={txForm.userId || "custom"}
                      onValueChange={(v) => {
                        if (v === "custom") {
                          setTxForm((p) => ({ ...p, userId: "" }));
                        } else {
                          const u = usersList.find((x) => x._id === v);
                          setTxForm((p) => ({
                            ...p,
                            userId: v,
                            customerName: u?.name || u?.email || p.customerName,
                          }));
                        }
                      }}
                    >
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Pick user" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="custom">Type Name Manually</SelectItem>
                        {usersList.slice(0, 150).map((u) => (
                          <SelectItem key={u._id} value={u._id}>
                            {u.name || u.email} {u.customId ? `(#${u.customId})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Customer Name</Label>
                    <Input
                      placeholder="e.g. Rahim"
                      className="h-9 text-xs"
                      value={txForm.customerName}
                      onChange={(e) => setTxForm((p) => ({ ...p, customerName: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Existing Tool (optional)</Label>
                    <Select
                      value={txForm.toolId || "custom"}
                      onValueChange={(v) => {
                        if (v === "custom") {
                          setTxForm((p) => ({ ...p, toolId: "" }));
                        } else {
                          const t = toolsList.find((x) => x._id === v);
                          setTxForm((p) => ({ ...p, toolId: v, toolName: t?.name || p.toolName }));
                        }
                      }}
                    >
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Pick tool" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="custom">Type Tool Manually</SelectItem>
                        {toolsList.map((t) => (
                          <SelectItem key={t._id} value={t._id}>{t.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Tool / Package Name</Label>
                    <Input
                      placeholder="e.g. ChatGPT 1"
                      className="h-9 text-xs"
                      value={txForm.toolName}
                      onChange={(e) => setTxForm((p) => ({ ...p, toolName: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    {DURATION_PRESETS.map((pr) => (
                      <Button
                        key={pr.days}
                        type="button"
                        variant={txForm.durationDays === String(pr.days) ? "default" : "outline"}
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={() =>
                          setTxForm((p) => ({
                            ...p,
                            durationDays: String(pr.days),
                            durationLabel: pr.label,
                          }))
                        }
                      >
                        {pr.label}
                      </Button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="number"
                      min="0"
                      placeholder="Days (e.g. 30)"
                      className="h-8 text-xs"
                      value={txForm.durationDays}
                      onChange={(e) => setTxForm((p) => ({ ...p, durationDays: e.target.value }))}
                    />
                    <Input
                      placeholder="Label (e.g. 1 Month)"
                      className="h-8 text-xs"
                      value={txForm.durationLabel}
                      onChange={(e) => setTxForm((p) => ({ ...p, durationLabel: e.target.value }))}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Partner Selector (for Investment / Profit Payout / Withdrawal) */}
            {PARTNER_CATS.has(txForm.category) && (
              <div className="space-y-2 rounded-lg border p-3 bg-muted/20">
                <Label className="text-xs font-semibold">Partner / Investor</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    value={txForm.partnerId || "custom"}
                    onValueChange={(v) => {
                      if (v === "custom") {
                        setTxForm((p) => ({ ...p, partnerId: "" }));
                      } else {
                        const prt = partners.find((x) => x._id === v);
                        setTxForm((p) => ({ ...p, partnerId: v, investorName: prt?.name || "" }));
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select partner" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="custom">Custom Name</SelectItem>
                      {partners.map((prt) => (
                        <SelectItem key={prt._id} value={prt._id}>{prt.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Investor Name"
                    className="h-9 text-xs"
                    value={txForm.investorName}
                    onChange={(e) => setTxForm((p) => ({ ...p, investorName: e.target.value }))}
                  />
                </div>
              </div>
            )}

            {/* Purchased Account Details */}
            {txForm.category === "account_purchase" && (
              <div className="space-y-2.5 rounded-lg border p-3 bg-muted/20">
                <div className="text-xs font-semibold">Purchased Account Details</div>
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Service (e.g. ChatGPT Plus)" value={txForm.serviceName} onChange={(e) => setTxForm((p) => ({ ...p, serviceName: e.target.value, toolName: p.toolName || e.target.value }))} />
                  <Input placeholder="Source / Vendor (কোথা থেকে কেনা)" value={txForm.vendorSource} onChange={(e) => setTxForm((p) => ({ ...p, vendorSource: e.target.value }))} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Account Email / ID" value={txForm.accountEmail} onChange={(e) => setTxForm((p) => ({ ...p, accountEmail: e.target.value }))} />
                  <Input placeholder="Account Password (optional)" value={txForm.accountPassword} onChange={(e) => setTxForm((p) => ({ ...p, accountPassword: e.target.value }))} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Vendor Contact / Link" value={txForm.vendorContact} onChange={(e) => setTxForm((p) => ({ ...p, vendorContact: e.target.value }))} />
                  <Input type="date" title="Expiry Date" value={txForm.expiresAt} onChange={(e) => setTxForm((p) => ({ ...p, expiresAt: e.target.value }))} />
                </div>
                <Textarea rows={2} placeholder="Extra details (recovery email, 2FA note, proxy info...)" value={txForm.accountDetails} onChange={(e) => setTxForm((p) => ({ ...p, accountDetails: e.target.value }))} />
              </div>
            )}

            <Input placeholder="Description / Summary (optional)" value={txForm.description} onChange={(e) => setTxForm((p) => ({ ...p, description: e.target.value }))} />

            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Sender Number (optional)" value={txForm.senderNumber} onChange={(e) => setTxForm((p) => ({ ...p, senderNumber: e.target.value }))} />
              <Input placeholder="TRX ID (optional)" value={txForm.trxId} onChange={(e) => setTxForm((p) => ({ ...p, trxId: e.target.value }))} />
            </div>

            <Textarea rows={2} placeholder="SMS text / note (optional)" value={txForm.smsText} onChange={(e) => setTxForm((p) => ({ ...p, smsText: e.target.value }))} />

            <div className="space-y-1">
              <Label className="text-xs">Screenshot / Receipt (Optional)</Label>
              <Input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const dataUrl = await compressImageFileToDataUrl(file);
                    setTxForm((p) => ({ ...p, proofImage: dataUrl }));
                  } catch (err: any) {
                    toast.error(err?.message || "Invalid image");
                  }
                }}
              />
              {txForm.proofImage && (
                <div className="flex items-start gap-2 pt-1">
                  <img src={txForm.proofImage} alt="Preview" className="h-20 rounded border object-contain bg-background" />
                  <Button type="button" variant="ghost" size="sm" className="text-destructive text-xs" onClick={() => setTxForm((p) => ({ ...p, proofImage: "" }))}>
                    Remove
                  </Button>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTxDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveTx} disabled={txSaving}>
              {txSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {editingTxId ? "Update Entry" : "Save Entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Partner Dialog */}
      <Dialog open={partnerDialogOpen} onOpenChange={setPartnerDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingPartnerId ? "Edit Partner / Investor" : "Add Partner / Investor"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input placeholder="e.g. Safiul" value={partnerForm.name} onChange={(e) => setPartnerForm((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Phone</Label>
                <Input placeholder="017XXXXXXXX" value={partnerForm.phone} onChange={(e) => setPartnerForm((p) => ({ ...p, phone: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Email</Label>
                <Input placeholder="email@example.com" value={partnerForm.email} onChange={(e) => setPartnerForm((p) => ({ ...p, email: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Profit Share Mode</Label>
                <Select value={partnerForm.shareMode} onValueChange={(v: any) => setPartnerForm((p) => ({ ...p, shareMode: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto_by_invest">Auto % by Investment</SelectItem>
                    <SelectItem value="fixed">Fixed Share %</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {partnerForm.shareMode === "fixed" && (
                <div className="space-y-1">
                  <Label className="text-xs">Share %</Label>
                  <Input type="number" min="0" max="100" step="0.1" value={partnerForm.sharePercent} onChange={(e) => setPartnerForm((p) => ({ ...p, sharePercent: e.target.value }))} />
                </div>
              )}
            </div>
            <Textarea rows={2} placeholder="Notes (optional)" value={partnerForm.notes} onChange={(e) => setPartnerForm((p) => ({ ...p, notes: e.target.value }))} />
            <div className="flex items-center justify-between pt-1">
              <Label className="text-xs">Active</Label>
              <Switch checked={partnerForm.isActive} onCheckedChange={(c) => setPartnerForm((p) => ({ ...p, isActive: c }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPartnerDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSavePartner} disabled={partnerSaving}>
              {partnerSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Save Partner
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Payment Account Dialog */}
      <Dialog open={accDialogOpen} onOpenChange={setAccDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingAccountId ? "Edit Payment Account" : "Add Payment Account"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Account Label</Label>
              <Input placeholder="e.g. bKash Personal #1" value={accForm.name} onChange={(e) => setAccForm((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Provider</Label>
                <Select value={accForm.provider} onValueChange={(v) => setAccForm((p) => ({ ...p, provider: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PROVIDERS.map((pr) => (
                      <SelectItem key={pr.value} value={pr.value}>{pr.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Type</Label>
                <Select value={accForm.accountType} onValueChange={(v) => setAccForm((p) => ({ ...p, accountType: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="personal">Personal</SelectItem>
                    <SelectItem value="agent">Agent</SelectItem>
                    <SelectItem value="merchant">Merchant</SelectItem>
                    <SelectItem value="bank">Bank</SelectItem>
                    <SelectItem value="wallet">Wallet</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Account Number / Details</Label>
              <Input placeholder="01316-414532" value={accForm.accountNumber} onChange={(e) => setAccForm((p) => ({ ...p, accountNumber: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Currency</Label>
                <Select value={accForm.currency} onValueChange={(v) => setAccForm((p) => ({ ...p, currency: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BDT">BDT (৳)</SelectItem>
                    <SelectItem value="USD">USD ($)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Opening Balance</Label>
                <Input type="number" step="0.01" value={accForm.openingBalance} onChange={(e) => setAccForm((p) => ({ ...p, openingBalance: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Checkout Instructions (Optional)</Label>
              <Textarea rows={2} placeholder="e.g. Send Money only (Personal)" value={accForm.instructions} onChange={(e) => setAccForm((p) => ({ ...p, instructions: e.target.value }))} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Label className="text-xs">Active</Label>
              <Switch checked={accForm.isActive} onCheckedChange={(c) => setAccForm((p) => ({ ...p, isActive: c }))} />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-xs">Show on Checkout Page</Label>
              <Switch checked={accForm.showOnCheckout} onCheckedChange={(c) => setAccForm((p) => ({ ...p, showOnCheckout: c }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveAccount} disabled={accSaving}>
              {accSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Save Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Modal */}
      <Dialog open={Boolean(detailTx)} onOpenChange={(o) => !o && setDetailTx(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Transaction Details</DialogTitle>
          </DialogHeader>
          {detailTx && (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <Badge variant={detailTx.type === "credit" ? "default" : "destructive"} className="uppercase">
                  {detailTx.type} • {CATEGORY_LABEL[detailTx.category] || detailTx.category}
                </Badge>
                <div className="font-bold">
                  {fmtBDT(detailTx.amountBDT)} / {fmtUSD(detailTx.amountUSD)}
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                Date: {new Date(detailTx.date || detailTx.createdAt).toLocaleString()} • Rate: $1 = ৳{detailTx.exchangeRate}
              </div>
              {detailTx.accountId && (
                <div><strong>Account:</strong> {detailTx.accountId.name} ({detailTx.accountId.provider.toUpperCase()} {detailTx.accountId.accountNumber})</div>
              )}
              {(detailTx.userId?.name || detailTx.customerName) && (
                <div><strong>Customer:</strong> {detailTx.userId?.name || detailTx.customerName} {detailTx.userId?.email ? `(${detailTx.userId.email})` : ""}</div>
              )}
              {(detailTx.toolId?.name || detailTx.toolName) && (
                <div><strong>Tool:</strong> {detailTx.toolId?.name || detailTx.toolName}</div>
              )}
              {(detailTx.durationLabel || detailTx.durationDays > 0) && (
                <div><strong>Duration:</strong> {detailTx.durationLabel || `${detailTx.durationDays} Days`} ({detailTx.durationDays} days)</div>
              )}
              {(detailTx.partnerId?.name || detailTx.investorName) && (
                <div><strong>Partner / Investor:</strong> {detailTx.partnerId?.name || detailTx.investorName}</div>
              )}
              {detailTx.description && <div><strong>Description:</strong> {detailTx.description}</div>}
              {detailTx.senderNumber && (
                <div><strong>Sender Number:</strong> <span className="font-mono">{detailTx.senderNumber}</span></div>
              )}
              {detailTx.trxId && (
                <div><strong>TRX ID:</strong> <span className="font-mono">{detailTx.trxId}</span></div>
              )}
              {detailTx.smsText && (
                <div>
                  <strong>SMS Text:</strong>
                  <div className="mt-1 p-2 rounded border bg-muted text-xs whitespace-pre-wrap">{detailTx.smsText}</div>
                </div>
              )}
              {detailTx.accountPurchase?.serviceName && (
                <div className="rounded-lg border p-3 bg-muted/20 space-y-1 text-xs">
                  <div className="font-semibold text-sm">{detailTx.accountPurchase.serviceName}</div>
                  {detailTx.accountPurchase.vendorSource && (
                    <div><strong>Source:</strong> {detailTx.accountPurchase.vendorSource} {detailTx.accountPurchase.vendorContact ? `(${detailTx.accountPurchase.vendorContact})` : ""}</div>
                  )}
                  {detailTx.accountPurchase.accountEmail && (
                    <div><strong>Email / ID:</strong> <span className="font-mono">{detailTx.accountPurchase.accountEmail}</span></div>
                  )}
                  {detailTx.accountPurchase.accountPassword && (
                    <div className="flex items-center gap-2">
                      <strong>Password:</strong>
                      <span className="font-mono">{showPassword ? detailTx.accountPurchase.accountPassword : "••••••••"}</span>
                      <button type="button" onClick={() => setShowPassword((p) => !p)}>
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  )}
                  {detailTx.accountPurchase.accountDetails && (
                    <div className="whitespace-pre-wrap text-muted-foreground">{detailTx.accountPurchase.accountDetails}</div>
                  )}
                  {detailTx.accountPurchase.expiresAt && (
                    <div><strong>Expires:</strong> {new Date(detailTx.accountPurchase.expiresAt).toLocaleDateString()}</div>
                  )}
                </div>
              )}
              {detailTx.proofImage && (
                <div>
                  <strong>Screenshot / Receipt:</strong>
                  <a href={detailTx.proofImage} target="_blank" rel="noreferrer" className="block mt-1">
                    <img src={detailTx.proofImage} alt="Proof screenshot" className="max-h-72 rounded border object-contain bg-background" />
                  </a>
                </div>
              )}
              {detailTx.notes && (
                <div><strong>Notes:</strong> {detailTx.notes}</div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
