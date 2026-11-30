import { describe, expect, it } from "vitest";
import {
  hashPhoneVerificationCode,
  normalizeVietnamesePhone,
  verifyPhoneVerificationCodeHash,
} from "./phone-verification.js";

describe("normalizeVietnamesePhone", () => {
  it("canonicalizes 0..., 84..., +84..., and 0084... formats to the same E.164 number", () => {
    expect(normalizeVietnamesePhone("0901234567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("090 123 4567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("090-123-4567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("84901234567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("+84901234567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("+84 (90) 123-4567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("0084901234567")).toBe("+84901234567");
    expect(normalizeVietnamesePhone("0381234567")).toBe("+84381234567");
    expect(normalizeVietnamesePhone("0561234567")).toBe("+84561234567");
    expect(normalizeVietnamesePhone("0701234567")).toBe("+84701234567");
    expect(normalizeVietnamesePhone("0811234567")).toBe("+84811234567");
  });

  it("rejects non-Vietnamese, too-short, too-long, or malformed numbers", () => {
    expect(normalizeVietnamesePhone("")).toBeNull();
    expect(normalizeVietnamesePhone("0123456789")).toBeNull();
    expect(normalizeVietnamesePhone("090123456")).toBeNull();
    expect(normalizeVietnamesePhone("09012345678")).toBeNull();
    expect(normalizeVietnamesePhone("+14155552671")).toBeNull();
    expect(normalizeVietnamesePhone("090abc4567")).toBeNull();
  });
});

describe("phone verification code hashing", () => {
  it("hashes with salt and verifies in constant time", () => {
    const hashA = hashPhoneVerificationCode("482910", "salt-a");
    const hashB = hashPhoneVerificationCode("482910", "salt-b");
    expect(hashA).not.toBe("482910");
    expect(hashA).not.toBe(hashB);
    expect(verifyPhoneVerificationCodeHash("482910", "salt-a", hashA)).toBe(true);
    expect(verifyPhoneVerificationCodeHash("482911", "salt-a", hashA)).toBe(false);
    expect(verifyPhoneVerificationCodeHash("482910", "salt-b", hashA)).toBe(false);
  });
});
