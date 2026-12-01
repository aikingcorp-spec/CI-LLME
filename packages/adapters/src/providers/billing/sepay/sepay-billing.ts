import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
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
import { abortableDelay, deadlineSignal, parseRetryAfter, retry } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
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
  transactionsToken?: string;
  transactionsBaseUrl?: string;
  /** Shared webhook API key configured in SePay (`Authorization: Apikey <key>`). Never logged. */
  apiKey?: string;
  webhookSigningSecret?: string;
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

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

/** SePay settings the API and the worker share. The transactions token is not one: it reads every
 * transfer on the account, so only the worker's reconciliation reads it. */
export function sepayEnvFromSource(source: NodeJS.ProcessEnv) {
  const sepayApiKey = optional(source.SEPAY_API_KEY);
  const webhookSigningSecret = optional(source.BILLING_WEBHOOK_SIGNING_SECRET);
  const sepayBankCode = optional(source.SEPAY_BANK_CODE);
  const sepayBankName = optional(source.SEPAY_BANK_NAME);
  const sepayAccountNumber = optional(source.SEPAY_ACCOUNT_NUMBER);
  const sepayAccountHolder = optional(source.SEPAY_ACCOUNT_HOLDER);
  const sepayOrderCodePrefix = optional(source.SEPAY_ORDER_CODE_PREFIX);
  return {
    billingStandardMonthlyVnd: optionalPositiveInt(
      source.BILLING_STANDARD_MONTHLY_VND,
      "BILLING_STANDARD_MONTHLY_VND",
    ),
    billingStandardAnnualVnd: optionalPositiveInt(
      source.BILLING_STANDARD_ANNUAL_VND,
      "BILLING_STANDARD_ANNUAL_VND",
    ),
    billingProMonthlyVnd: optionalPositiveInt(
      source.BILLING_PRO_MONTHLY_VND,
      "BILLING_PRO_MONTHLY_VND",
    ),
    billingProAnnualVnd: optionalPositiveInt(
      source.BILLING_PRO_ANNUAL_VND,
      "BILLING_PRO_ANNUAL_VND",
    ),
    sepayApiKey,
    webhookSigningSecret,
    sepayBankCode,
    sepayBankName,
    sepayAccountNumber,
    sepayAccountHolder,
    sepayOrderCodePrefix,
  };
}

function optionalPositiveInt(value: string | undefined, key: string): number | undefined {
  const raw = optional(value);
  if (!raw) return undefined;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) <= 0) {
    throw new Error(`${key} must be a positive whole number`);
  }
  return Number(raw);
}

export interface SepayBillingEnv {
  transactionsToken?: string | undefined;
  transactionsBaseUrl?: string | undefined;
  sepayApiKey: string | undefined;
  webhookSigningSecret?: string | undefined;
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
    !(env.sepayApiKey || env.webhookSigningSecret || env.transactionsToken) ||
    !env.sepayBankCode ||
    !env.sepayAccountNumber ||
    !env.sepayAccountHolder
  ) {
    return undefined;
  }
  const standard = DEFAULT_SEPAY_BYOK_CATALOG.tiers.standard!;
  const pro = DEFAULT_SEPAY_BYOK_CATALOG.tiers.pro!;
  return {
    ...(env.transactionsToken && { transactionsToken: env.transactionsToken }),
    ...(env.transactionsBaseUrl && { transactionsBaseUrl: env.transactionsBaseUrl }),
    ...(env.sepayApiKey && { apiKey: env.sepayApiKey }),
    ...(env.webhookSigningSecret && { webhookSigningSecret: env.webhookSigningSecret }),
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

const TransactionPage = z.object({
  status: z.literal("success"),
  data: z.array(
    z.object({
      id: z.string().min(1),
      transaction_date: z.string(),
      account_number: z.string(),
      va: z.string().nullish(),
      code: z.string().nullish(),
      transaction_content: z.string().nullable(),
      // Only present when the bank sends one.
      reference_number: z.string().nullish(),
      bank_brand_name: z.string().nullish(),
      amount_in: z.number().int().nonnegative(),
      transfer_type: z.enum(["in", "out"]),
    }),
  ),
  meta: z.object({ pagination: z.object({ has_more: z.boolean() }) }),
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
  const given = Buffer.from(provided, "utf8");
  const expected = Buffer.from(expectedApiKey, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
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

/** Account numbers as configured by hand may carry spaces or a different letter case. */
function sameAccount(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, "").toUpperCase();
}

function webhookMac(secret: string, timestamp: string, body: string | Uint8Array): Buffer {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();
}

function verifyWebhookHmac(headers: Headers, secret: string, body: string | Uint8Array): boolean {
  const timestamp = headers.get("x-sepay-timestamp");
  const signature = headers.get("x-sepay-signature");
  if (
    !timestamp ||
    !/^\d+$/.test(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300
  )
    return false;
  const hex = signature && /^sha256=([0-9a-f]{64})$/.exec(signature)?.[1];
  return !!hex && timingSafeEqual(webhookMac(secret, timestamp, body), Buffer.from(hex, "hex"));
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
 * generates payment instructions and reads incoming transfers from webhooks or the transaction feed.
 */
export class SepayBillingProvider implements BillingProvider {
  readonly incomingTransfers?: NonNullable<BillingProvider["incomingTransfers"]>;
  private readonly config: SepayBillingConfig;
  private readonly prefix: string;
  private readonly catalog: BillingByokCatalog;

  get prepaidOrderCodePrefix(): string {
    return this.prefix;
  }

  constructor(config: SepayBillingConfig) {
    this.config = config;
    if (config.transactionsToken)
      this.incomingTransfers = this.transactionFeed(config.transactionsToken);
    this.prefix = (config.orderCodePrefix ?? DEFAULT_SEPAY_ORDER_CODE_PREFIX).toUpperCase();
    if (this.prefix.length > 5) throw new Error("Tiền tố mã đơn chỉ được dài tối đa 5 ký tự.");
    this.catalog = config.catalog ?? DEFAULT_SEPAY_BYOK_CATALOG;
  }

  private transactionFeed(token: string): NonNullable<BillingProvider["incomingTransfers"]> {
    const config = this.config;
    const base = (config.transactionsBaseUrl ?? "https://userapi.sepay.vn/v2").replace(/\/$/, "");
    return {
      key:
        "sepay:" +
        sha256(JSON.stringify([base, sameAccount(config.accountNumber)])).toString("hex"),
      read: async ({ cursor, since, signal }, consume) => {
        let last = cursor;
        for (let page = 1; ; page++) {
          const url = new URL(base + "/transactions");
          url.searchParams.set("page", String(page));
          url.searchParams.set("per_page", "100");
          url.searchParams.set("transaction_date_sort", "asc");
          if (cursor) url.searchParams.set("since_id", cursor);
          else url.searchParams.set("transaction_date_from", formatSepayTimestamp(since));
          const body = await retry(
            async () => {
              // Also pace the first call so handing the lease to another process is safe.
              await abortableDelay(334, signal);
              signal.throwIfAborted();
              const response = await fetch(url, {
                headers: { authorization: "Bearer " + token },
                redirect: "error",
                signal: deadlineSignal(15000, signal),
              });
              if (!response.ok)
                throw Object.assign(
                  new Error("Transfer listing failed (HTTP " + response.status + ")"),
                  {
                    status: response.status,
                    retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
                  },
                );
              return response.json();
            },
            { attempts: 3, signal },
          );
          const result = TransactionPage.parse(body);
          for (const row of result.data) {
            last = row.id;
            const transfer = this.mapTransfer({
              id: row.id,
              transactionDate: row.transaction_date,
              accountNumber: row.account_number,
              subAccount: row.va,
              code: row.code,
              content: row.transaction_content,
              referenceCode: row.reference_number,
              gateway: row.bank_brand_name,
              transferAmount: row.amount_in,
              transferType: row.transfer_type,
            });
            if (transfer !== "ignored") await consume(transfer.prepaidTransfer);
          }
          if (!result.meta.pagination.has_more) return last;
          if (!result.data.length)
            throw new Error("Transfer listing returned an empty intermediate page");
        }
      },
    };
  }

  describe() {
    return {
      id: "sepay",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        trials: true,
        portal: false,
        modelCredits: false,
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
    const rawBody = JSON.stringify(payload);
    const headers = new Headers({ "content-type": "application/json" });
    if (this.config.webhookSigningSecret) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      headers.set("x-sepay-timestamp", timestamp);
      headers.set(
        "x-sepay-signature",
        "sha256=" +
          webhookMac(this.config.webhookSigningSecret, timestamp, rawBody).toString("hex"),
      );
    } else if (this.config.apiKey) {
      headers.set("authorization", `Apikey ${this.config.apiKey}`);
    }
    return { rawBody, headers };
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

  parseWebhookBytes(bytes: Uint8Array, headers: Headers) {
    return this.parseWebhook(bytes, headers);
  }

  parseWebhook(
    rawBody: string | Uint8Array,
    headers: Headers,
  ): { prepaidTransfer: BillingPrepaidTransfer } | "ignored" | null {
    const { webhookSigningSecret, apiKey } = this.config;
    const verified =
      (webhookSigningSecret && verifyWebhookHmac(headers, webhookSigningSecret, rawBody)) ||
      (apiKey && verifySepayApiKey(headers, apiKey));
    if (!verified) return null;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(
        typeof rawBody === "string"
          ? rawBody
          : new TextDecoder("utf-8", { fatal: true }).decode(rawBody),
      );
    } catch {
      return null;
    }

    const parsed = SepayWebhookPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return null;
    }

    return this.mapTransfer(parsed.data);
  }

  private mapTransfer(
    payload: z.infer<typeof SepayWebhookPayloadSchema>,
  ): { prepaidTransfer: BillingPrepaidTransfer } | "ignored" {
    if (payload.transferType !== "in") {
      return "ignored";
    }

    const expectedAccount = this.config.accountNumber.trim();
    const received = [payload.accountNumber, payload.subAccount].map(sameAccount);
    if (expectedAccount && !received.includes(sameAccount(expectedAccount))) {
      // SePay treats "ignored" as delivered and never retries, so leave a trace for reconciliation.
      getLogger().warn("prepaid transfer for another receiving account ignored", {
        "billing.webhook.id": payload.id,
      });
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
        referenceCode: payload.referenceCode || null,
        gateway: payload.gateway ?? null,
        accountNumber: expectedAccount || payload.accountNumber || null,
        occurredAt: parseSepayTransactionDate(payload.transactionDate),
      },
    };
  }

  async customerForPayment(_paymentId: string): Promise<string | null> {
    return null;
  }
}
