import { describe, expect, it, vi } from "vitest";
import { LogPhoneVerificationSender } from "./log-phone-verification.js";

describe("LogPhoneVerificationSender", () => {
  it("describes itself as a log-only channel", () => {
    const sender = new LogPhoneVerificationSender({ warn: vi.fn() });
    expect(sender.describe()).toEqual({
      id: "log",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        channel: "log",
        logOnly: true,
      },
    });
  });

  it("omits the code in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.fn();
    await new LogPhoneVerificationSender({ warn }).send({
      phoneNumber: "+84901234567",
      code: "482910",
      expiresInMinutes: 10,
    });
    expect(warn.mock.calls[0]?.[1]).toEqual({
      phoneNumber: "***567",
      expiresInMinutes: 10,
      locale: "vi",
    });
  });
  it("writes the verification code and masked phone number to the configured log sink", async () => {
    const warn = vi.fn();
    const sender = new LogPhoneVerificationSender({ warn });

    await sender.send({
      phoneNumber: "+84901234567",
      code: "482910",
      expiresInMinutes: 10,
      locale: "vi",
    });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("phone verification code (log provider)", {
      phoneNumber: "***567",
      code: "482910",
      expiresInMinutes: 10,
      locale: "vi",
    });
  });
});
