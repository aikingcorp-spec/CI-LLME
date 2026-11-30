import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  buildSepayQrUrl,
  matchSepayOrderCode,
  parseSepayTransactionDate,
  SepayBillingProvider,
  sepayBillingConfigFromEnv,
  sepayEnvFromSource,
  verifySepayApiKey,
} from "./sepay-billing.js";

const TEST_CONFIG = {
  apiKey: "test-sepay-webhook-key-999",
  bankCode: "MB",
  bankName: "MB Bank",
  accountNumber: "000012345678",
  accountHolder: "VNBOT TEST ACCOUNT",
};

function makeWebhookPayload(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: 92704,
    gateway: "Vietcombank",
    transactionDate: "2026-11-26 14:30:00",
    accountNumber: TEST_CONFIG.accountNumber,
    code: null,
    content: "MBVCB.123456.VNB7K2Q9XM4.CT tu 0123456789",
    transferType: "in",
    transferAmount: 199000,
    accumulated: 5000000,
    subAccount: null,
    referenceCode: "MBVCB.3278907687",
    description: "Bank transfer",
    ...overrides,
  });
}

describe("verifySepayApiKey", () => {
  it("accepts matching Authorization: Apikey header regardless of scheme casing", () => {
    expect(
      verifySepayApiKey(
        new Headers({ Authorization: `Apikey ${TEST_CONFIG.apiKey}` }),
        TEST_CONFIG.apiKey,
      ),
    ).toBe(true);
    expect(
      verifySepayApiKey(
        new Headers({ authorization: `apikey   ${TEST_CONFIG.apiKey}  ` }),
        TEST_CONFIG.apiKey,
      ),
    ).toBe(true);
  });

  it("rejects missing, malformed, or wrong keys", () => {
    expect(verifySepayApiKey(new Headers(), TEST_CONFIG.apiKey)).toBe(false);
    expect(
      verifySepayApiKey(
        new Headers({ Authorization: `Bearer ${TEST_CONFIG.apiKey}` }),
        TEST_CONFIG.apiKey,
      ),
    ).toBe(false);
    expect(
      verifySepayApiKey(new Headers({ Authorization: "Apikey wrong-key" }), TEST_CONFIG.apiKey),
    ).toBe(false);
    expect(verifySepayApiKey(new Headers({ Authorization: "Apikey " }), TEST_CONFIG.apiKey)).toBe(
      false,
    );
  });
});

describe("matchSepayOrderCode", () => {
  it("matches exact, lowercased, bank-wrapped, and space/hyphen-mangled codes", () => {
    expect(matchSepayOrderCode({ content: "VNB7K2Q9XM4" })).toBe("VNB7K2Q9XM4");
    expect(matchSepayOrderCode({ content: "chuyen tien vnb7k2q9xm4 cam on" })).toBe("VNB7K2Q9XM4");
    expect(matchSepayOrderCode({ content: "MBVCB.987654.VNB7K2Q9XM4.CT tu 0123456789" })).toBe(
      "VNB7K2Q9XM4",
    );
    expect(matchSepayOrderCode({ content: "IBFT VNB 7K2Q9XM4 GD 12345" })).toBe("VNB7K2Q9XM4");
    expect(matchSepayOrderCode({ content: "Chuyen khoan vnb-7k2q-9xm4 GD 99" })).toBe(
      "VNB7K2Q9XM4",
    );
    expect(matchSepayOrderCode({ content: "VNB 7K2Q 9XM4 GD 123" })).toBe("VNB7K2Q9XM4");
    expect(matchSepayOrderCode({ code: "VNB3HD81PQ2", content: "unrelated memo" })).toBe(
      "VNB3HD81PQ2",
    );
    expect(matchSepayOrderCode({ description: "Thanh toan vnb.7k2q.9xm4" })).toBe("VNB7K2Q9XM4");
  });

  it("returns null when no order code is present or prefix is inside another word", () => {
    expect(matchSepayOrderCode({ content: "Chuyen tien an trua" })).toBeNull();
    expect(matchSepayOrderCode({ content: "XVNB7K2Q9XM4" })).toBeNull();
    expect(matchSepayOrderCode({ content: "" })).toBeNull();
  });
});

describe("buildSepayQrUrl", () => {
  it("builds the SePay VietQR image URL with encoded query parameters", () => {
    const url = buildSepayQrUrl({
      accountNumber: "000012345678",
      bankCode: "MB",
      amountVnd: 199000,
      content: "VNB7K2Q9XM4",
    });
    expect(url).toBe(
      "https://qr.sepay.vn/img?acc=000012345678&bank=MB&amount=199000&des=VNB7K2Q9XM4",
    );
  });
});

describe("parseSepayTransactionDate", () => {
  it("interprets Vietnam local timestamps as UTC+7", () => {
    const parsed = parseSepayTransactionDate("2026-11-26 14:30:00");
    expect(parsed?.toISOString()).toBe("2026-11-26T07:30:00.000Z");
  });
});

describe("SepayBillingProvider", () => {
  const provider = new SepayBillingProvider(TEST_CONFIG);

  it("describes prepaid capabilities without portal", () => {
    expect(provider.describe()).toEqual({
      id: "sepay",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        trials: true,
        portal: false,
        modelCredits: false,
        prepaid: true,
        currency: "vnd",
      },
    });
  });

  it("builds prepaid bank-transfer instructions with QR URL", async () => {
    const instruction = await provider.createPrepaidPayment({
      orderId: "ord_1",
      orderCode: "vnb7k2q9xm4",
      amountMinor: 599000,
      currency: "vnd",
      tier: "pro",
      interval: "month",
    });

    expect(instruction).toEqual({
      qrImageUrl: "https://qr.sepay.vn/img?acc=000012345678&bank=MB&amount=599000&des=VNB7K2Q9XM4",
      bankCode: "MB",
      bankName: "MB Bank",
      accountNumber: "000012345678",
      accountHolder: "VNBOT TEST ACCOUNT",
      transferContent: "VNB7K2Q9XM4",
    });
  });

  it("parses valid inbound transfers and preserves amounts for underpayment checks", () => {
    const headers = new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` });
    const parsed = provider.parseWebhook(makeWebhookPayload({ transferAmount: 150000 }), headers);

    expect(parsed).toEqual({
      prepaidTransfer: {
        providerEventId: "92704",
        orderCode: "VNB7K2Q9XM4",
        amountMinor: 150000,
        currency: "vnd",
        direction: "in",
        content: "MBVCB.123456.VNB7K2Q9XM4.CT tu 0123456789",
        referenceCode: "MBVCB.3278907687",
        gateway: "Vietcombank",
        accountNumber: "000012345678",
        occurredAt: new Date("2026-11-26T07:30:00.000Z"),
      },
    });
  });

  it("rejects unauthorized or invalid webhook payloads with null", () => {
    expect(
      provider.parseWebhook(makeWebhookPayload(), new Headers({ authorization: "Apikey bad" })),
    ).toBeNull();
    expect(
      provider.parseWebhook(
        "not json",
        new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` }),
      ),
    ).toBeNull();
    expect(
      provider.parseWebhook(
        JSON.stringify({ id: 1, transferType: "in" }),
        new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` }),
      ),
    ).toBeNull();
  });

  it("ignores outbound transfers and transfers to another bank account", () => {
    const headers = new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` });
    expect(provider.parseWebhook(makeWebhookPayload({ transferType: "out" }), headers)).toBe(
      "ignored",
    );
    expect(
      provider.parseWebhook(makeWebhookPayload({ accountNumber: "999988887777" }), headers),
    ).toBe("ignored");
  });

  it("matches a receiving account typed with spaces or another letter case", () => {
    const spaced = new SepayBillingProvider({
      ...TEST_CONFIG,
      accountNumber: ` ${TEST_CONFIG.accountNumber.slice(0, 4)} ${TEST_CONFIG.accountNumber.slice(4)} `,
    });
    const headers = new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` });
    expect(spaced.parseWebhook(makeWebhookPayload(), headers)).toMatchObject({
      prepaidTransfer: { orderCode: expect.any(String) },
    });
    const va = new SepayBillingProvider({ ...TEST_CONFIG, accountNumber: "va00123" });
    expect(va.parseWebhook(makeWebhookPayload({ subAccount: "VA00123" }), headers)).toMatchObject({
      prepaidTransfer: { orderCode: expect.any(String) },
    });
  });

  it("round-trips synthetic staging webhooks through parseWebhook", () => {
    const synthetic = provider.buildSyntheticPrepaidWebhook({
      orderCode: "VNB2A4B6C8D",
      amountMinor: 199000,
      eventId: 777123,
    });
    const parsed = provider.parseWebhook(synthetic.rawBody, synthetic.headers);
    expect(parsed).toMatchObject({
      prepaidTransfer: {
        providerEventId: "777123",
        orderCode: "VNB2A4B6C8D",
        amountMinor: 199000,
        currency: "vnd",
        direction: "in",
      },
    });
  });
});

describe("signed webhook delivery", () => {
  const secret = "fixture-signing-secret";
  const now = 1700000000;
  const body = makeWebhookPayload();
  const bytes = new TextEncoder().encode(`\ufeff${body}`);
  const provider = new SepayBillingProvider({ ...TEST_CONFIG, webhookSigningSecret: secret });
  function sign(timestamp = now, key = secret, raw = bytes) {
    const digest = createHmac("sha256", key).update(`${timestamp}.`).update(raw).digest("hex");
    return new Headers({
      "X-SePay-Signature": `sha256=${digest}`,
      "X-SePay-Timestamp": String(timestamp),
    });
  }
  it.each([-300, 0, 300])("accepts signed original bytes at offset %i", (offset) => {
    vi.spyOn(Date, "now").mockReturnValue(now * 1000);
    expect(provider.parseWebhookBytes(bytes, sign(now + offset))).toMatchObject({
      prepaidTransfer: { providerEventId: "92704" },
    });
  });
  it.each([-301, 301])("rejects a signed timestamp at offset %i", (offset) => {
    vi.spyOn(Date, "now").mockReturnValue(now * 1000);
    expect(provider.parseWebhookBytes(bytes, sign(now + offset))).toBeNull();
  });
  it("rejects wrong keys, changed bytes, malformed signatures and missing timestamps", () => {
    vi.spyOn(Date, "now").mockReturnValue(now * 1000);
    const malformed = sign();
    malformed.set("X-SePay-Signature", "sha256=abc");
    const incomplete = sign();
    incomplete.delete("X-SePay-Timestamp");
    for (const headers of [
      sign(now, "wrong"),
      sign(now, secret, new TextEncoder().encode(body)),
      malformed,
      incomplete,
    ]) {
      expect(provider.parseWebhookBytes(bytes, headers)).toBeNull();
    }
  });
  it("accepts a configured API key without signature headers and fails closed without credentials", () => {
    const headers = new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` });
    expect(provider.parseWebhook(body, headers)).toMatchObject({
      prepaidTransfer: { providerEventId: "92704" },
    });
    expect(
      new SepayBillingProvider({ ...TEST_CONFIG, apiKey: "" }).parseWebhook(body, headers),
    ).toBeNull();
  });
  it("supports signing-secret-only configuration and synthetic deliveries", () => {
    const config = sepayBillingConfigFromEnv({
      sepayApiKey: undefined,
      webhookSigningSecret: secret,
      sepayBankCode: "MB",
      sepayBankName: "MB",
      sepayAccountNumber: TEST_CONFIG.accountNumber,
      sepayAccountHolder: "Test",
    });
    expect(config).toBeDefined();
    const adapter = new SepayBillingProvider(config!);
    const event = adapter.buildSyntheticPrepaidWebhook({
      orderCode: "VNB7K2Q9XM4",
      amountMinor: 1000,
    });
    expect(adapter.parseWebhook(event.rawBody, event.headers)).toMatchObject({
      prepaidTransfer: { amountMinor: 1000 },
    });
  });
  it.each(["", null, "9999", `VA${TEST_CONFIG.accountNumber}`])(
    "ignores unmatched receiver %s",
    (accountNumber) => {
      expect(
        provider.parseWebhook(
          makeWebhookPayload({ accountNumber }),
          new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` }),
        ),
      ).toBe("ignored");
    },
  );
  it("accepts a matching virtual account", () => {
    const adapter = new SepayBillingProvider({ ...TEST_CONFIG, accountNumber: "VA00123" });
    expect(
      adapter.parseWebhook(
        makeWebhookPayload({ subAccount: "VA00123" }),
        new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` }),
      ),
    ).toMatchObject({ prepaidTransfer: { accountNumber: "VA00123" } });
  });
  it("rejects an order prefix longer than five characters at startup", () => {
    expect(() => new SepayBillingProvider({ ...TEST_CONFIG, orderCodePrefix: "ABCDEF" })).toThrow(
      /5/,
    );
  });
  it.each(["VNBT7K2Q9XM4", "VNBT 7K2Q9XM4", "vnbt-7k2q-9xm4"])(
    "reads staging code from %s",
    (content) => {
      const staging = new SepayBillingProvider({ ...TEST_CONFIG, orderCodePrefix: "VNBT" });
      const headers = new Headers({ authorization: `Apikey ${TEST_CONFIG.apiKey}` });
      expect(staging.parseWebhook(makeWebhookPayload({ content }), headers)).toMatchObject({
        prepaidTransfer: { orderCode: "VNBT7K2Q9XM4" },
      });
    },
  );
});

it("reads every ascending page at the saved cursor, paces retries, and accepts incoming VA payments", async () => {
  vi.useFakeTimers();
  try {
    const calls: Array<{ url: URL; time: number }> = [];
    const row = {
      id: "uuid-in",
      transaction_date: "2026-11-26 14:30:00",
      account_number: "main",
      va: TEST_CONFIG.accountNumber,
      transfer_type: "in",
      amount_in: 199000,
      transaction_content: "VNB7K2Q9XM4",
      reference_number: "bank-ref",
      bank_brand_name: "MB",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL, init: RequestInit) => {
        expect(new Headers(init.headers).get("authorization")).toBe("Bearer fixture");
        calls.push({ url: new URL(url), time: Date.now() });
        if (calls.length === 1)
          return new Response(null, { status: 429, headers: { "retry-after": "1" } });
        const more = calls.length === 2;
        return Response.json({
          status: "success",
          data: more
            ? [row]
            : [
                { ...row, id: "other", va: null },
                { ...row, id: "uuid-out", transfer_type: "out" },
              ],
          meta: { pagination: { has_more: more } },
        });
      }),
    );
    const provider = new SepayBillingProvider({
      ...TEST_CONFIG,
      transactionsToken: "fixture",
      transactionsBaseUrl: "https://sandbox.example.test/v2",
    });
    const consume = vi.fn();
    const done = provider.incomingTransfers!.read(
      { cursor: "old", since: new Date(), signal: new AbortController().signal },
      consume,
    );
    await vi.runAllTimersAsync();
    expect(await done).toBe("uuid-out");
    expect(
      calls.map((c) => [
        c.url.pathname,
        c.url.searchParams.get("page"),
        c.url.searchParams.get("since_id"),
        c.url.searchParams.get("transaction_date_sort"),
      ]),
    ).toEqual(["1", "1", "2"].map((page) => ["/v2/transactions", page, "old", "asc"]));
    expect(calls[1]!.time - calls[0]!.time).toBeGreaterThanOrEqual(1000);
    expect(calls[2]!.time - calls[1]!.time).toBeGreaterThanOrEqual(334);
    expect(consume.mock.calls).toEqual([
      [
        expect.objectContaining({
          providerEventId: "uuid-in",
          orderCode: "VNB7K2Q9XM4",
          amountMinor: 199000,
          referenceCode: "bank-ref",
          accountNumber: TEST_CONFIG.accountNumber,
        }),
      ],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

// SePay only carries a bank reference when the bank sends one (docs.sepay.vn/xem-giao-dich.html).
it("keeps reading transfers the bank sent without a reference number", async () => {
  vi.useFakeTimers();
  try {
    const row = {
      id: "uuid-no-ref",
      transaction_date: "2026-11-26 14:30:00",
      account_number: TEST_CONFIG.accountNumber,
      transfer_type: "in",
      amount_in: 199000,
      transaction_content: "VNB7K2Q9XM4",
      bank_brand_name: "MB",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          status: "success",
          data: [
            { ...row, reference_number: null },
            { ...row, id: "uuid-empty-ref", reference_number: "" },
          ],
          meta: { pagination: { has_more: false } },
        }),
      ),
    );
    const provider = new SepayBillingProvider({
      ...TEST_CONFIG,
      transactionsToken: "fixture",
      transactionsBaseUrl: "https://sandbox.example.test/v2",
    });
    const consume = vi.fn();
    const done = provider.incomingTransfers!.read(
      { cursor: "old", since: new Date(), signal: new AbortController().signal },
      consume,
    );
    await vi.runAllTimersAsync();
    expect(await done).toBe("uuid-empty-ref");
    expect(consume.mock.calls.map(([t]) => [t.providerEventId, t.referenceCode])).toEqual([
      ["uuid-no-ref", null],
      ["uuid-empty-ref", null],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("configures reconciliation with its own token and receiving account", () => {
  const env = {
    transactionsToken: "fake-token",
    transactionsBaseUrl: "https://example.test",
    sepayApiKey: undefined,
    sepayBankCode: "MB",
    sepayBankName: undefined,
    sepayAccountNumber: TEST_CONFIG.accountNumber,
    sepayAccountHolder: "Test",
  };
  expect(sepayBillingConfigFromEnv(env)).toMatchObject({
    transactionsToken: "fake-token",
    transactionsBaseUrl: "https://example.test",
    bankName: "MB",
  });
  expect(sepayBillingConfigFromEnv({ ...env, sepayAccountHolder: undefined })).toBeUndefined();
});

it("reconciles token-only transactions at the same overridden prices as checkout", () => {
  const shared = sepayEnvFromSource({
    SEPAY_TRANSACTIONS_TOKEN: " token ",
    SEPAY_BANK_CODE: "MB",
    SEPAY_ACCOUNT_NUMBER: "123",
    SEPAY_ACCOUNT_HOLDER: "Example",
    BILLING_PRO_ANNUAL_VND: "123456",
  });
  // The full-access transactions token stays with the worker, which adds it itself.
  expect(shared).not.toHaveProperty("transactionsToken");
  const config = sepayBillingConfigFromEnv({ ...shared, transactionsToken: "token" });
  expect(config?.transactionsToken).toBe("token");
  expect(config?.catalog?.tiers.pro?.annualAmount).toBe(123456);
});
