import { expect, it } from "vitest";
import {
  bootSystemCode,
  extractMigrationFailure,
  redactSupportDiagnostics,
} from "./diagnostic-report.js";

it("copies version, platform, check statuses and the classified failure", () => {
  expect(
    redactSupportDiagnostics({
      version: "0.6.0",
      os: "linux",
      arch: "x64",
      api: "up",
      database: "up",
      worker: "restarting",
      remote: "down",
      lastError: "rate-limited",
    }),
  ).toBe(
    [
      "VNBot Desktop",
      "Version: 0.6.0",
      "OS: linux/x64",
      "Local API: up",
      "Database: up",
      "Background worker: restarting",
      "Network / remote: down",
      "Last error: rate-limited",
    ].join("\n"),
  );
});

it.each([
  "Authorization: Bearer test-token",
  "Cookie: session=opaque-cookie",
  "Set-Cookie: sid=secret; HttpOnly",
  "sk-fake-openai-key",
  "AIzaFakeGoogleToken",
  "ghp_fakeGithubToken",
  "xoxb-fake-slack-key",
  "password=secret-password",
  "-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----",
  "Name: Example Person, email: example.person@example.test",
  "https://test:pass@example.test/private",
  "up\nAuthorization: Bearer injected",
])("excludes unrecognized input from every diagnostic field (%s)", (value) => {
  const payload = {
    version: value,
    os: value,
    arch: value,
    api: value,
    database: value,
    worker: value,
    remote: value,
    lastError: value,
    arbitraryRawLogs: value,
  };
  expect(redactSupportDiagnostics(payload)).toBe(
    redactSupportDiagnostics({
      lastError: "unknown",
    }),
  );
});

it("copies only recognized startup stages and operating-system codes", () => {
  const cause = Object.assign(new Error("/private/profile"), { code: "EACCES" });
  expect(bootSystemCode(new Error("startup", { cause }))).toBe("EACCES");
  const report = redactSupportDiagnostics({ stage: "initdb", systemCode: bootSystemCode(cause) });
  expect(report).toContain("Startup stage: initdb");
  expect(report).toContain("System code: EACCES");
  expect(report).not.toContain(cause.message);
  expect(
    redactSupportDiagnostics({ stage: cause.message, systemCode: cause.message }),
  ).not.toContain(cause.message);
});

it("extracts and formats allowlisted migration failure metadata while rejecting secrets", () => {
  const err = Object.assign(new Error("migrate failed"), { code: 1 });
  const stderr =
    'Migration 20261201120000_add_feedback failed with SQLSTATE: 42P01 for user secret@example.test token=sk-secret';
  const failure = extractMigrationFailure(err, stderr);
  expect(failure).toEqual({
    exitCode: 1,
    sqlState: "42P01",
    migrationName: "20261201120000_add_feedback",
  });
  const report = redactSupportDiagnostics({
    stage: "migrate",
    supportId: "req-12345678",
    occurredAt: "2026-12-03T15:00:00.000Z",
    os: "win32",
    arch: "x64",
    osRelease: "10.0.26100",
    ...failure,
    lastError: "local-startup",
  });
  expect(report).toContain("Support ID: req-12345678");
  expect(report).toContain("Exit code: 1");
  expect(report).toContain("SQLSTATE: 42P01");
  expect(report).toContain("Migration: 20261201120000_add_feedback");
  expect(report).toContain("Timestamp: 2026-12-03T15:00:00.000Z");
  expect(report).toContain("OS: win32/x64 (10.0.26100)");
  expect(report).not.toContain("secret@example.test");
  expect(report).not.toContain("sk-secret");
});
