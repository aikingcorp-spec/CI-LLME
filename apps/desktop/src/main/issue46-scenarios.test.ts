import { describe, expect, it, vi } from "vitest";
import {
  classifyNetworkFailure,
  extractMigrationFailure,
  redactSupportDiagnostics,
} from "./diagnostic-report.js";
import { firstRunResponse, lastFirstRunRequestId, sendFirstRunCode } from "./first-run-email.js";

describe("Issue #46 desktop diagnostic scenarios", () => {
  it("distinguishes device conflict, device revoked, OTP failure, offline, and native migrate failure", async () => {
    await expect(
      firstRunResponse(Response.json({ code: "REMOTE_DEVICE_CONFLICT" }, { status: 409 })),
    ).resolves.toBe("REMOTE_DEVICE_CONFLICT");

    await expect(
      firstRunResponse(Response.json({ code: "REMOTE_DEVICE_REVOKED" }, { status: 403 })),
    ).resolves.toBe("REMOTE_DEVICE_REVOKED");

    await expect(
      firstRunResponse(Response.json({ code: "OTP_EXPIRED" }, { status: 400 })),
    ).resolves.toBe("rejected");

    expect(classifyNetworkFailure(new Error("net::ERR_INTERNET_DISCONNECTED"))).toBe("offline");

    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 401,
      headers: { get: (name: string) => (name === "x-request-id" ? "req-issue46-01" : null) },
      arrayBuffer: async () =>
        new TextEncoder().encode(JSON.stringify({ code: "INVALID_OTP" })).buffer,
    }));
    await sendFirstRunCode(
      fetchImpl,
      { authUrl: "https://issuer.example.test/api/auth", origin: "https://app.example.test" },
      "bob@example.test",
    );
    expect(lastFirstRunRequestId()).toBe("req-issue46-01");

    const migrateFailure = extractMigrationFailure(
      Object.assign(new Error("Native command failed."), { code: 1 }),
      "Migration 20261203120000_init failed SQLSTATE: 42P01 for bob@example.test",
    );
    const supportText = redactSupportDiagnostics({
      supportId: lastFirstRunRequestId(),
      stage: "migrate",
      ...migrateFailure,
      occurredAt: "2026-12-03T12:30:00.000Z",
      version: "0.6.1",
      os: "win32",
      arch: "x64",
      osRelease: "10.0.26100",
      api: "down",
      database: "unknown",
      worker: "unknown",
      remote: "up",
      lastError: "local-startup",
    });
    expect(supportText).toContain("Support ID: req-issue46-01");
    expect(supportText).toContain("Startup stage: migrate");
    expect(supportText).toContain("Exit code: 1");
    expect(supportText).toContain("SQLSTATE: 42P01");
    expect(supportText).toContain("Migration: 20261203120000_init");
    expect(supportText).not.toContain("bob@example.test");
  });
});
