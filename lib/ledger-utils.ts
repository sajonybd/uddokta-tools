import ExchangeRate from "@/models/ExchangeRate";

export async function getBdtExchangeRate(): Promise<number> {
  try {
    const doc = (await ExchangeRate.findOne({ currency: "BDT" }).lean()) as any;
    const rate = Number(doc?.rate);
    if (Number.isFinite(rate) && rate > 0) return rate;
  } catch {}
  return 120;
}

export function normalizeAmounts({
  amount,
  currency,
  amountBDT,
  amountUSD,
  exchangeRate,
}: {
  amount?: number | string;
  currency?: string;
  amountBDT?: number | string;
  amountUSD?: number | string;
  exchangeRate: number;
}): {
  amountBDT: number;
  amountUSD: number;
  originalCurrency: "BDT" | "USD";
  exchangeRate: number;
} {
  const safeRate = Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 120;
  const origCurr: "BDT" | "USD" = String(currency || "").toUpperCase() === "USD" ? "USD" : "BDT";

  let bdt = Number(amountBDT);
  let usd = Number(amountUSD);
  const single = Number(amount);

  if (Number.isFinite(bdt) && bdt > 0 && Number.isFinite(usd) && usd > 0) {
    return {
      amountBDT: Math.round(bdt * 100) / 100,
      amountUSD: Math.round(usd * 100) / 100,
      originalCurrency: origCurr,
      exchangeRate: safeRate,
    };
  }

  if (Number.isFinite(single) && single > 0) {
    if (origCurr === "USD") {
      usd = single;
      bdt = single * safeRate;
    } else {
      bdt = single;
      usd = single / safeRate;
    }
  } else if (Number.isFinite(bdt) && bdt > 0) {
    usd = bdt / safeRate;
  } else if (Number.isFinite(usd) && usd > 0) {
    bdt = usd * safeRate;
  } else {
    bdt = 0;
    usd = 0;
  }

  return {
    amountBDT: Math.round(bdt * 100) / 100,
    amountUSD: Math.round(usd * 100) / 100,
    originalCurrency: origCurr,
    exchangeRate: safeRate,
  };
}

export function sanitizeProofImage(input: unknown): string {
  if (typeof input !== "string") return "";
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed.slice(0, 1000);
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    // Cap base64 payload ~1.5MB to keep MongoDB documents healthy
    if (trimmed.length > 2_000_000) {
      throw new Error("Screenshot image is too large (max ~1.5MB). Please upload a smaller image.");
    }
    return trimmed;
  }
  return "";
}
