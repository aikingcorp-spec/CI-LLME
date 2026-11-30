import { describe, expect, it } from "vitest";
import {
  buildSepayQrUrl,
  matchSepayOrderCode,
  parseSepayTransactionDate,
  SepayBillingProvider,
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
        modelCredits: true,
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
