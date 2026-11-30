import { describe, expect, it, vi } from "vitest";
import { desktopMcpEnv, desktopMcpStdioAllowedCommands } from "./mcp-stdio-defaults.js";
import type { NativeRuntimeService } from "./native-runtime.js";
import { NativeRuntime } from "./native-runtime.js";
import {
  PRODUCTION_DISTRIBUTION_HOSTS,
  PRODUCTION_PORTAL_ORIGIN,
  portalOrigin,
} from "./public-distribution.js";
import { detectNativeSandboxProvider, selectDesktopStack } from "./this-computer/native-stack.js";

function trackedService(name: string, log: string[], failStart?: Error): NativeRuntimeService {
  return {
    start: vi.fn(async () => {
      log.push(`start:${name}`);
      if (failStart) throw failStart;
    }),
    stop: vi.fn(async () => {
      log.push(`stop:${name}`);
    }),
  };
}

describe("VNBot 0.5.1 Windows / Linux native desktop scenarios (without Docker)", () => {
  it("selects native runtime for a Free Windows user without Docker and falls back to SANDBOX_PROVIDER=none", async () => {
    expect(selectDesktopStack({ packaged: true, nativeBundlePresent: false })).toBe("native");
    expect(selectDesktopStack({ packaged: true, nativeBundlePresent: true })).toBe("native");

    const runDocker = vi.fn();
    const sandbox = await detectNativeSandboxProvider({
      sourceEnv: {},
      platform: "win32",
      exists: () => false,
      runDocker,
    });
    expect(sandbox).toEqual({ SANDBOX_PROVIDER: "none" });
    expect(runDocker).not.toHaveBeenCalled();
  });

  it("boots local Postgres -> migrate -> api -> worker strictly on loopback and stops in reverse order without leaking secrets", async () => {
    // Reject non-loopback origins immediately.
    expect(
      () =>
        new NativeRuntime({
          postgres: trackedService("postgres", []),
          migrate: async () => undefined,
          api: trackedService("api", []),
          worker: trackedService("worker", []),
          origin: "http://0.0.0.0:4173",
        }),
    ).toThrow("Native runtime requires a loopback HTTP origin.");

    const order: string[] = [];
    const runtime = new NativeRuntime({
      postgres: trackedService("postgres", order),
      migrate: async () => {
        order.push("migrate");
      },
      api: trackedService("api", order),
      worker: trackedService("worker", order),
      origin: "http://127.0.0.1:4173",
    });

    const boot = await runtime.start();
    expect(boot).toEqual({ origin: "http://127.0.0.1:4173", readiness: "ready" });
    expect(runtime.status()).toBe("ready");
    expect(order).toEqual(["start:postgres", "migrate", "start:api", "start:worker"]);

    await runtime.stop();
    expect(runtime.status()).toBe("stopped");
    expect(order.slice(4)).toEqual(["stop:worker", "stop:api", "stop:postgres"]);

    // Failure during startup cleans up owned services in reverse order and hides internal connection strings.
    const failOrder: string[] = [];
    const secretDsn = "postgres://vnbot:super-secret-dsn@127.0.0.1:5432/vnbot";
    const failing = new NativeRuntime({
      postgres: trackedService("postgres", failOrder),
      migrate: async () => {
        failOrder.push("migrate");
      },
      api: trackedService("api", failOrder, new Error(`boom: ${secretDsn}`)),
      worker: trackedService("worker", failOrder),
      origin: "http://127.0.0.1:4174",
    });

    await expect(failing.start()).rejects.toThrow("Native runtime could not start.");
    await expect(failing.start()).rejects.not.toThrow(secretDsn);
    expect(failOrder).toContain("stop:api");
    expect(failOrder).toContain("stop:postgres");
  });

  it("enables guarded stdio MCP on Windows and POSIX with a curated allowlist excluding shells and unapproved runners", () => {
    const winEnv = desktopMcpEnv({}, "win32");
    expect(winEnv.MCP_STDIO_ENABLED).toBe("true");
    expect(winEnv.MCP_ALLOW_PRIVATE_ENDPOINT).toBe("true");

    const winAllowed = winEnv.MCP_STDIO_ALLOWED_COMMANDS.split(",");
    expect(winAllowed).toEqual([
      "npx",
      "npx.cmd",
      "node",
      "node.exe",
      "python",
      "python.exe",
      "python3",
      "python3.exe",
    ]);
    for (const forbidden of [
      "cmd",
      "cmd.exe",
      "powershell",
      "powershell.exe",
      "bash",
      "sh",
      "uvx",
      "bunx",
      "pnpx",
    ]) {
      expect(winAllowed).not.toContain(forbidden);
    }

    const linuxAllowed = desktopMcpStdioAllowedCommands("linux").split(",");
    expect(linuxAllowed).toEqual(["npx", "node", "python", "python3"]);
    expect(linuxAllowed).not.toContain("bash");

    // Explicit operator opt-out is respected.
    const disabled = desktopMcpEnv(
      { MCP_STDIO_ENABLED: "false", MCP_STDIO_ALLOWED_COMMANDS: "" },
      "win32",
    );
    expect(disabled.MCP_STDIO_ENABLED).toBe("false");
    expect(disabled.MCP_STDIO_ALLOWED_COMMANDS).toBe("");
  });

  it("pins production portal and distribution origins to vnbot.run and rejects non-https overrides", () => {
    expect(PRODUCTION_PORTAL_ORIGIN).toBe("https://app.vnbot.run");
    expect(PRODUCTION_DISTRIBUTION_HOSTS).toEqual(["app.vnbot.run", "dl.vnbot.run"]);
    expect(portalOrigin(undefined)).toBe("https://app.vnbot.run");
    expect(portalOrigin("")).toBe("https://app.vnbot.run");
    expect(() => portalOrigin("http://app.vnbot.run")).toThrow("Invalid public portal origin.");
    expect(() => portalOrigin("https://app.vnbot.run/extra")).toThrow(
      "Invalid public portal origin.",
    );
  });
});
