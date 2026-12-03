import { describe, expect, it, vi } from "vitest";
import type { FirstRunFetch, FirstRunResponse } from "./first-run-email.js";
import {
  firstRunResponse,
  localSignInRequest,
  localSignInUrl,
  proveCentralMailbox,
  sendFirstRunCode,
} from "./first-run-email.js";

const mailbox = {
  authUrl: "https://issuer.example.test/api/auth",
  origin: "https://app.example.test",
};

function response(status: number, token?: string): FirstRunResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name === "set-auth-token" ? (token ?? null) : null) },
    arrayBuffer: async () => new ArrayBuffer(0),
  };
}

describe("first-run email", () => {
  it.each([
    [403, "access-denied"],
    [429, "rate-limited"],
    [503, "unavailable"],
  ])(
    "classifies HTTP %s for email setup without returning the server body",
    async (status, code) => {
      const request = async () => response(status);
      await expect(sendFirstRunCode(request, mailbox, "ada@example.test")).resolves.toBe(code);
      await expect(
        proveCentralMailbox(request, mailbox, {
          email: "ada@example.test",
          code: "123456",
        }),
      ).resolves.toBe(code);
    },
  );

  it.each([
    [401, "EMAIL_NOT_INVITED", "access-denied"],
    [503, "EMAIL_INVITE_UNAVAILABLE", "unavailable"],
    [403, "EMAIL_VERIFICATION_REQUIRED", "EMAIL_VERIFICATION_REQUIRED"],
    [401, "IDENTITY_EXCHANGE_REJECTED", "IDENTITY_EXCHANGE_REJECTED"],
    [409, "REMOTE_DEVICE_CONFLICT", "REMOTE_DEVICE_CONFLICT"],
    [403, "REMOTE_DEVICE_REVOKED", "REMOTE_DEVICE_REVOKED"],
    [401, "REMOTE_DEVICE_REVOKED", "rejected"],
  ])("classifies %s/%s without exposing the message", async (status, code, expected) => {
    const reply = Response.json({ code, message: "private upstream diagnostics" }, { status });
    await expect(firstRunResponse(reply)).resolves.toBe(expected);
  });

  it.each([
    [new DOMException("test timeout", "TimeoutError"), "timeout"],
    [new Error("net::ERR_INTERNET_DISCONNECTED"), "offline"],
  ])("classifies %s without returning network details", async (error, code) => {
    const request = async () => {
      throw error;
    };
    await expect(sendFirstRunCode(request, mailbox, "ada@example.test")).resolves.toBe(code);
  });

  it("sends a sign-in code to the pinned issuer and does not return a body", async () => {
    const fetchImpl = vi.fn<FirstRunFetch>(async () => response(200));
    await expect(sendFirstRunCode(fetchImpl, mailbox, "ada@example.test")).resolves.toBe("ok");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://issuer.example.test/api/auth/email-otp/send-verification-otp",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "ada@example.test", type: "sign-in" }),
      }),
    );
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({ origin: "https://app.example.test" });
    expect(JSON.stringify(init)).not.toContain("otp");
  });

  it("refuses an issuer that is not https", async () => {
    const fetchImpl = vi.fn<FirstRunFetch>();
    await expect(
      sendFirstRunCode(
        fetchImpl,
        { authUrl: "http://issuer.example.test/api/auth", origin: "https://app.example.test" },
        "ada@example.test",
      ),
    ).resolves.toBe("unreachable");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("proves a code and signs that central session out without returning the token", async () => {
    const fetchImpl = vi.fn<FirstRunFetch>(async (url) =>
      String(url).endsWith("/sign-out") ? response(200) : response(200, "session-secret"),
    );
    const result = await proveCentralMailbox(fetchImpl, mailbox, {
      email: "ada@example.test",
      code: "123456",
    });
    expect(result).toBe("ok");
    expect(JSON.stringify(result)).not.toContain("session-secret");
    expect(fetchImpl).toHaveBeenLastCalledWith(
      "https://issuer.example.test/api/auth/sign-out",
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: "Bearer session-secret" }),
      }),
    );
  });

  it("treats a missing token or a failed sign-out as rejected", async () => {
    const missing = vi.fn<FirstRunFetch>(async () => response(200));
    await expect(
      proveCentralMailbox(missing, mailbox, { email: "ada@example.test", code: "123456" }),
    ).resolves.toBe("rejected");
    const stuck = vi.fn<FirstRunFetch>(async (url) =>
      String(url).endsWith("/sign-out") ? response(500) : response(200, "session-secret"),
    );
    await expect(
      proveCentralMailbox(stuck, mailbox, { email: "ada@example.test", code: "123456" }),
    ).resolves.toBe("rejected");
  });

  it("builds a loopback sign-in and refuses a public origin", () => {
    expect(localSignInUrl("http://127.0.0.1:45173")).toBe(
      "http://127.0.0.1:45173/api/auth/sign-in/email-otp",
    );
    expect(() => localSignInUrl("https://app.example.test")).toThrow("Invalid native origin");
    expect(() => localSignInUrl("http://192.168.1.9:45173")).toThrow("Invalid native origin");
    const request = localSignInRequest("http://127.0.0.1:45173", {
      email: "ada@example.test",
      code: "123456",
    });
    expect(request.url).toBe("http://127.0.0.1:45173/api/auth/sign-in/email-otp");
    expect(request.init.credentials).toBe("include");
    expect(request.init.body).toBe(JSON.stringify({ email: "ada@example.test", otp: "123456" }));
    expect(request.url).not.toContain("123456");
  });
});
