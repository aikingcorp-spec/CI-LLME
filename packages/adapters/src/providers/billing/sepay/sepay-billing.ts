import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type {
  BillingByokCatalog,
  BillingCheckoutRequest,
  BillingPrepaidPaymentInstruction,
  BillingPrepaidPaymentRequest,
  BillingPrepaidTransfer,
  BillingPrice,
  BillingProvider,
  BillingSubscriptionSnapshot,
  BillingSyntheticPrepaidWebhookInput,
} from "@rakazo/adapter-kit";
import * as z from "zod";

export const DEFAULT_SEPAY_ORDER_CODE_PREFIX = "VNB";

/**
 * Provisional VND catalog for prepaid Standard/Pro plans; deployments override via env.
 */
export const DEFAULT_SEPAY_BYOK_CATALOG: BillingByokCatalog = {
  currency: "vnd",
  tiers: {
    standard: { monthlyAmount: 199_000, annualAmount: 1_990_000 },
    pro: { monthlyAmount: 599_000, annualAmount: 5_990_000 },
  },
};

export interface SepayBillingConfig {
  /** Shared webhook API key configured in SePay (`Authorization: Apikey <key>`). Never logged. */
  apiKey: string;
  /** Short bank identifier accepted by VietQR / SePay QR (e.g. `"MB"`, `"VCB"`). */
  bankCode: string;
  /** Display name of the receiving bank shown to the buyer. */
  bankName: string;
  /** Receiving bank account number. */
  accountNumber: string;
  /** Receiving bank account holder name. */
  accountHolder: string;
  /** Prefix of generated order codes (default `"VNB"`). */
  orderCodePrefix?: string;
  /** Own-key tier catalog in VND; defaults to `DEFAULT_SEPAY_BYOK_CATALOG`. */
  catalog?: BillingByokCatalog;
}

export interface SepayBillingEnv {
  sepayApiKey: string | undefined;
  sepayBankCode: string | undefined;
  sepayBankName: string | undefined;
  sepayAccountNumber: string | undefined;
  sepayAccountHolder: string | undefined;
  sepayOrderCodePrefix?: string | undefined;
  billingStandardMonthlyVnd?: number | undefined;
  billingStandardAnnualVnd?: number | undefined;
  billingProMonthlyVnd?: number | undefined;
  billingProAnnualVnd?: number | undefined;
}

/** Builds `SepayBillingConfig` when all required SePay settings are present; undefined otherwise. */
export function sepayBillingConfigFromEnv(env: SepayBillingEnv): SepayBillingConfig | undefined {
  if (
    !env.sepayApiKey ||
    !env.sepayBankCode ||
    !env.sepayAccountNumber ||
    !env.sepayAccountHolder
  ) {
    return undefined;
  }
  const standard = DEFAULT_SEPAY_BYOK_CATALOG.tiers.standard!;
  const pro = DEFAULT_SEPAY_BYOK_CATALOG.tiers.pro!;
  return {
    apiKey: env.sepayApiKey,
    bankCode: env.sepayBankCode,
    bankName: env.sepayBankName || env.sepayBankCode,
    accountNumber: env.sepayAccountNumber,
    accountHolder: env.sepayAccountHolder,
    ...(env.sepayOrderCodePrefix ? { orderCodePrefix: env.sepayOrderCodePrefix } : {}),
    catalog: {
      currency: "vnd",
      tiers: {
        standard: {
          monthlyAmount: env.billingStandardMonthlyVnd ?? standard.monthlyAmount,
          annualAmount: env.billingStandardAnnualVnd ?? standard.annualAmount,
        },
        pro: {
          monthlyAmount: env.billingProMonthlyVnd ?? pro.monthlyAmount,
          annualAmount: env.billingProAnnualVnd ?? pro.annualAmount,
        },
      },
    },
  };
}

const SepayWebhookPayloadSchema = z.object({
  id: z.union([z.number().int().nonnegative(), z.string().min(1)]),
  gateway: z.string().nullish(),
  transactionDate: z.string().nullish(),
  accountNumber: z.string().nullish(),
  code: z.string().nullish(),
  content: z.string().nullish(),
  transferType: z.enum(["in", "out"]),
  transferAmount: z.number().finite().nonnegative(),
  accumulated: z.number().finite().nullish(),
  subAccount: z.string().nullish(),
  referenceCode: z.string().nullish(),
  description: z.string().nullish(),
});

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time check for SePay's `Authorization: Apikey <API_KEY>` header. */
export function verifySepayApiKey(headers: Headers, expectedApiKey: string): boolean {
  if (!expectedApiKey) return false;
  const authHeader = headers.get("authorization");
  if (!authHeader) return false;
  const match = /^Apikey\s+(.+)$/i.exec(authHeader.trim());
  if (!match?.[1]) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  return timingSafeEqual(sha256(provided), sha256(expectedApiKey));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

function extractOrderCodeFromText(text: string, prefix: string): string | null {
  const clean = normalizeText(text);
  const p = escapeRegExp(prefix.toUpperCase());

  // 1. Contiguous prefix + 8 chars (canonical format: VNB7K2Q9XM4), even surrounded by bank dots/slashes.
  const exact = new RegExp(`(?:^|[^A-Z0-9])(${p})([A-Z0-9]{8})(?=$|[^A-Z0-9])`).exec(clean);
  if (exact?.[1] && exact[2]) return `${exact[1]}${exact[2]}`;

  // 2. Prefix separated by whitespace/punctuation from 8 chars (e.g. "VNB 7K2Q9XM4" or "VNB-7K2Q9XM4").
  const separated = new RegExp(`(?:^|[^A-Z0-9])(${p})[\\s._-]+([A-Z0-9]{8})(?=$|[^A-Z0-9])`).exec(
    clean,
  );
  if (separated?.[1] && separated[2]) return `${separated[1]}${separated[2]}`;

  // 3. Prefix followed by separator-split chunks summing to 8 chars (e.g. "VNB 7K2Q 9XM4" or "VNB-7K-2Q-9X-M4").
  const prefixFinder = new RegExp(`(?:^|[^A-Z0-9])(${p})(?=$|[^A-Z0-9])`, "g");
  for (const hit of clean.matchAll(prefixFinder)) {
    const start = (hit.index ?? 0) + hit[0].length;
    const tail = clean.slice(start);
    let cursor = 0;
    let collected = "";
    while (collected.length < 8) {
      const next = /^[\s._-]+([A-Z0-9]+)/.exec(tail.slice(cursor));
      if (!next?.[1]) break;
      const chunk = next[1];
      if (collected.length + chunk.length > 8) break;
      collected += chunk;
      cursor += next[0].length;
    }
    if (collected.length === 8) return `${prefix.toUpperCase()}${collected}`;
  }

  // 4. Fallback for shorter/longer custom codes (6-10 alphanumeric suffix chars).
  const fallback = new RegExp(`(?:^|[^A-Z0-9])(${p})[\\s._-]?([A-Z0-9]{6,10})(?=$|[^A-Z0-9])`).exec(
    clean,
  );
  if (fallback?.[1] && fallback[2]) return `${fallback[1]}${fallback[2]}`;

  return null;
}

/**
 * Extracts our short order reference code from a SePay webhook's `code`, `content`, or `description`.
 * Tolerates bank apps altering case, inserting spaces/hyphens/dots, or wrapping with bank memos.
 */
export function matchSepayOrderCode(
  fields: { code?: string | null; content?: string | null; description?: string | null },
  prefix = DEFAULT_SEPAY_ORDER_CODE_PREFIX,
): string | null {
  for (const candidate of [fields.code, fields.content, fields.description]) {
    if (!candidate) continue;
    const found = extractOrderCodeFromText(candidate, prefix);
    if (found) return found;
  }
  return null;
}

/** Builds a SePay VietQR image URL for bank-app scanning. */
export function buildSepayQrUrl(input: {
  accountNumber: string;
  bankCode: string;
  amountVnd: number;
  content: string;
}): string {
  const params = new URLSearchParams({
    acc: input.accountNumber,
    bank: input.bankCode,
    amount: String(Math.round(input.amountVnd)),
    des: input.content,
  });
  return `https://qr.sepay.vn/img?${params.toString()}`;
}

/** Parses SePay's `"YYYY-MM-DD HH:mm:ss"` Vietnam timestamp (UTC+7) or an ISO string. */
export function parseSepayTransactionDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  const vnMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
  if (vnMatch) {
    const [, y, m, d, hh, mm, ss] = vnMatch;
    const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeAccountDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function formatSepayTimestamp(date: Date): string {
  // Format in Asia/Ho_Chi_Minh (UTC+7) as "YYYY-MM-DD HH:mm:ss".
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())} ${pad(
    vn.getUTCHours(),
  )}:${pad(vn.getUTCMinutes())}:${pad(vn.getUTCSeconds())}`;
}

/**
 * Prepaid Vietnamese bank-transfer billing adapter backed by SePay QR + webhooks.
 * Product code owns orders, payments, and subscription period extensions; this adapter only
 * generates payment instructions and verifies/parses SePay webhook payloads.
 */
export class SepayBillingProvider implements BillingProvider {
  private readonly config: SepayBillingConfig;
  private readonly prefix: string;
  private readonly catalog: BillingByokCatalog;

  get prepaidOrderCodePrefix(): string {
    return this.prefix;
  }

  constructor(config: SepayBillingConfig) {
    this.config = config;
    this.prefix = (config.orderCodePrefix ?? DEFAULT_SEPAY_ORDER_CODE_PREFIX).toUpperCase();
    this.catalog = config.catalog ?? DEFAULT_SEPAY_BYOK_CATALOG;
  }

  describe() {
    return {
      id: "sepay",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        trials: true,
        portal: false,
        modelCredits: true,
        prepaid: true,
        currency: this.catalog.currency,
      },
    };
  }

  async getPrice(): Promise<BillingPrice> {
    const standard = this.catalog.tiers.standard ?? { monthlyAmount: 199_000, annualAmount: null };
    return {
      amount: standard.monthlyAmount,
      currency: this.catalog.currency,
      interval: "month",
      intervalCount: 1,
    };
  }

  async getByokCatalog(): Promise<BillingByokCatalog> {
    return this.catalog;
  }

  async createPrepaidPayment(
    input: BillingPrepaidPaymentRequest,
  ): Promise<BillingPrepaidPaymentInstruction> {
    const transferContent = input.orderCode.toUpperCase();
    return {
      qrImageUrl: buildSepayQrUrl({
        accountNumber: this.config.accountNumber,
        bankCode: this.config.bankCode,
        amountVnd: input.amountMinor,
        content: transferContent,
      }),
      bankCode: this.config.bankCode,
      bankName: this.config.bankName,
      accountNumber: this.config.accountNumber,
      accountHolder: this.config.accountHolder,
      transferContent,
    };
  }

  buildSyntheticPrepaidWebhook(input: BillingSyntheticPrepaidWebhookInput): {
    rawBody: string;
    headers: Headers;
  } {
    const eventId = input.eventId ?? randomInt(100_000_000, 999_999_999);
    const content = input.content ?? input.orderCode.toUpperCase();
    const payload = {
      id: eventId,
      gateway: this.config.bankName,
      transactionDate: formatSepayTimestamp(new Date()),
      accountNumber: this.config.accountNumber,
      code: input.orderCode.toUpperCase(),
      content,
      transferType: "in" as const,
      transferAmount: Math.round(input.amountMinor),
      accumulated: Math.round(input.amountMinor),
      subAccount: null,
      referenceCode: `STAGING-${eventId}`,
      description: content,
    };
    return {
      rawBody: JSON.stringify(payload),
      headers: new Headers({
        authorization: `Apikey ${this.config.apiKey}`,
        "content-type": "application/json",
      }),
    };
  }

  async createCustomer(input: { email: string; organizationId: string }) {
    return { customerId: `prepaid_${input.organizationId}` };
  }

  async createCheckout(_input: BillingCheckoutRequest): Promise<{ id: string; url: string }> {
    throw new Error("Prepaid bank-transfer billing does not support hosted seat checkout");
  }

  async expireOpenCheckouts(_customerId: string): Promise<void> {}

  async expireCheckout(_id: string): Promise<void> {}

  async createPortal(_input: { customerId: string; returnUrl: string }): Promise<{ url: string }> {
    throw new Error("Prepaid bank-transfer billing has no external customer portal");
  }

  async getCustomerSubscription(_customerId: string): Promise<BillingSubscriptionSnapshot | null> {
    return null;
  }

  async updateSeats(_customerId: string, _seats: number): Promise<void> {}

  async cancelCustomerSubscriptions(_customerId: string): Promise<void> {}

  parseWebhook(
    rawBody: string,
    headers: Headers,
  ): { prepaidTransfer: BillingPrepaidTransfer } | "ignored" | null {
    if (!verifySepayApiKey(headers, this.config.apiKey)) {
      return null;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return null;
    }

    const parsed = SepayWebhookPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return null;
    }

    const payload = parsed.data;
    if (payload.transferType !== "in") {
      return "ignored";
    }

    const expectedAccount = normalizeAccountDigits(this.config.accountNumber);
    const receivedAccount = normalizeAccountDigits(payload.accountNumber);
    if (expectedAccount && receivedAccount && expectedAccount !== receivedAccount) {
      return "ignored";
    }

    const orderCode = matchSepayOrderCode(
      {
        code: payload.code,
        content: payload.content,
        description: payload.description,
      },
      this.prefix,
    );

    const content = (payload.content ?? payload.description ?? "").trim();

    return {
      prepaidTransfer: {
        providerEventId: String(payload.id),
        orderCode,
        amountMinor: Math.round(payload.transferAmount),
        currency: this.catalog.currency,
        direction: payload.transferType,
        content,
        referenceCode: payload.referenceCode ?? null,
        gateway: payload.gateway ?? null,
        accountNumber: payload.accountNumber ?? null,
        occurredAt: parseSepayTransactionDate(payload.transactionDate),
      },
    };
  }

  async customerForPayment(_paymentId: string): Promise<string | null> {
    return null;
  }
}
