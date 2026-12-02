import { describe, expect, it } from "vitest";
import { BotShareSnapshotSchema } from "../bots/bot-share.js";
import type { BillingStatus } from "./billing.js";
import {
  CompanyInvoiceRequestSchema,
  PREPAID_EXPORT_FIELDS,
  prepaidContinuationAvailable,
} from "./billing.js";

describe("prepaid checkout and continuation", () => {
  it("describes every portable content field and excludes private work", () => {
    const [baseSnapshot, ...otherSnapshots] = BotShareSnapshotSchema.options;
    expect(Object.keys(PREPAID_EXPORT_FIELDS).sort()).toEqual(
      Object.keys(baseSnapshot.shape)
        .filter((k) => k !== "version")
        .sort(),
    );
    for (const option of [baseSnapshot, ...otherSnapshots]) {
      for (const k of ["files", "memory", "messages", "connections", "credentials"])
        expect(k in option.shape).toBe(false);
    }
  });
  it("opens continuation only for an expired prepaid plan or spent allowance", () => {
    const status = { prepaid: true, state: "active", computerUsagePercent: 99 } as BillingStatus;
    expect(prepaidContinuationAvailable(status)).toBe(false);
    expect(prepaidContinuationAvailable({ ...status, state: "canceled" })).toBe(true);
    expect(prepaidContinuationAvailable({ ...status, computerUsagePercent: 100 })).toBe(true);
    expect(prepaidContinuationAvailable({ ...status, prepaid: false, state: "canceled" })).toBe(
      false,
    );
  });
  it.each([
    ["0000000000", true],
    ["0000000000-001", true],
    ["123", false],
    ["0000000000-12", false],
  ])("validates tax number %s", (taxId, valid) => {
    expect(
      CompanyInvoiceRequestSchema.safeParse({
        taxId,
        companyName: "Example",
        email: "vat@example.test",
        address: "Example",
      }).success,
    ).toBe(valid);
  });
});
