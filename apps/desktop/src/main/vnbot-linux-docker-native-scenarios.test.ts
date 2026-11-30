import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LINUX_COMPUTER_IMAGE_CONTEXT_FILES,
  LINUX_SUPERVISOR_ENTRY,
  nativeBundleFiles,
} from "../../scripts/native-bundle-contract.mjs";
import type { NativeRuntimeService } from "./native-runtime.js";
import { NativeRuntime } from "./native-runtime.js";
import { prepareCurrentNativeLayout } from "./this-computer/native-stack.js";
import {
  probeDockerAvailability,
  startLinuxManagedSupervisor,
  supervisorEnvironment,
} from "./this-computer/native-supervisor.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const VALID_SECRETS = {
  auth: "a".repeat(64),
  screen: "b".repeat(64),
  supervisor: "c".repeat(64),
};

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

describe("VNBot 0.6.0 Linux Docker native desktop scenarios", () => {
  it("starts the bundled supervisor with bundled node on Linux when Docker is usable and exposes docker env", async () => {
    const startedOptions: Array<{
      executable: string;
      args: string[];
      cwd: string;
      env: NodeJS.ProcessEnv;
      ready: (signal: AbortSignal) => Promise<void>;
    }> = [];
    const stop = vi.fn(async () => undefined);
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe("http://127.0.0.1:47123/health");
      return Response.json({ ok: true, image: "rakazo/computer:local" });
    });

    const result = await startLinuxManagedSupervisor({
      platform: "linux",
      bundle: "/opt/vnbot/native",
      node: "/opt/vnbot/vnbot",
      cwd: "/home/user/.config/vnbot/native/current",
      dataDir: "/home/user/.config/vnbot/native/current/data",
      secrets: VALID_SECRETS,
      sourceEnv: {
        PATH: "/usr/bin:/bin",
        HOME: "/home/user",
        // Even if set in user's shell, packaged Linux must never switch to a public registry image.
        RAKAZO_COMPUTER_IMAGE: "ghcr.io/elie222/rakazo/computer:edge",
      },
      exists: (file) =>
        file === "/usr/bin/docker" ||
        file === path.join("/opt/vnbot/native", LINUX_SUPERVISOR_ENTRY) ||
        file === path.join("/opt/vnbot/native", "infra", "sandboxes", "computer", "Dockerfile"),
      runDocker: vi.fn(async () => ({ code: 0, stdout: "27.5.1\n", stderr: "" })),
      allocatePort: vi.fn(async () => 47123),
      fetch: fetchMock as unknown as typeof fetch,
      createProcess: (options) => {
        startedOptions.push({
          executable: options.executable,
          args: options.args,
          cwd: options.cwd,
          env: options.env,
          ready: options.ready,
        });
        return {
          start: vi.fn(async (signal: AbortSignal) => {
            await options.ready(signal);
          }),
          stop,
        };
      },
    });

    expect(result.sandboxEnv).toEqual({
      SANDBOX_PROVIDER: "docker",
      SANDBOX_SUPERVISOR_URL: "http://127.0.0.1:47123",
      SANDBOX_SUPERVISOR_TOKEN: VALID_SECRETS.supervisor,
    });
    expect(result.service).toBeDefined();
    expect(startedOptions).toHaveLength(1);
    const proc = startedOptions[0]!;
    expect(proc.executable).toBe("/opt/vnbot/vnbot");
    expect(proc.args).toEqual([path.join("/opt/vnbot/native", LINUX_SUPERVISOR_ENTRY)]);
    expect(proc.args.join(" ")).not.toContain("tsx");
    expect(proc.env.SUPERVISOR_HOST).toBe("127.0.0.1");
    expect(proc.env.SUPERVISOR_PORT).toBe("47123");
    expect(proc.env.SANDBOX_SUPERVISOR_TOKEN).toBe(VALID_SECRETS.supervisor);
    expect(proc.env.DATA_DIR).toBe("/home/user/.config/vnbot/native/current/data");
    expect(proc.env.RAKAZO_COMPUTER_CONTEXT).toBe(
      path.join("/opt/vnbot/native", "infra", "sandboxes", "computer"),
    );
    expect(proc.env.RAKAZO_COMPUTER_IMAGE).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await result.service!.stop();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("falls back to SANDBOX_PROVIDER=none with docker-missing when Docker is absent or stopped on Linux", async () => {
    const createProcess = vi.fn();
    const absent = await startLinuxManagedSupervisor({
      platform: "linux",
      bundle: "/opt/vnbot/native",
      node: "/opt/vnbot/vnbot",
      cwd: "/tmp/native",
      dataDir: "/tmp/native/data",
      secrets: VALID_SECRETS,
      sourceEnv: { PATH: "/usr/bin:/bin" },
      exists: () => false,
      createProcess,
    });
    expect(absent.sandboxEnv).toEqual({
      SANDBOX_PROVIDER: "none",
      SANDBOX_FALLBACK_REASON: "docker-missing",
    });
    expect(absent.service).toBeUndefined();
    expect(createProcess).not.toHaveBeenCalled();

    const daemonStopped = await probeDockerAvailability({
      platform: "linux",
      sourceEnv: { PATH: "/usr/bin:/bin" },
      exists: (file) => file === "/usr/bin/docker",
      runDocker: vi.fn(async () => ({
        code: 1,
        stdout: "",
        stderr:
          "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?",
      })),
    });
    expect(daemonStopped).toEqual({ ok: false, reason: "docker-missing" });
  });

  it("falls back to SANDBOX_PROVIDER=none with docker-permission-denied when the Linux account lacks socket access", async () => {
    const createProcess = vi.fn();
    const result = await startLinuxManagedSupervisor({
      platform: "linux",
      bundle: "/opt/vnbot/native",
      node: "/opt/vnbot/vnbot",
      cwd: "/tmp/native",
      dataDir: "/tmp/native/data",
      secrets: VALID_SECRETS,
      sourceEnv: { PATH: "/usr/bin:/bin" },
      exists: (file) => file === "/usr/bin/docker",
      runDocker: vi.fn(async () => ({
        code: 1,
        stdout: "",
        stderr:
          'permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock: Get "http://%2Fvar%2Frun%2Fdocker.sock/v1.47/info": dial unix /var/run/docker.sock: connect: permission denied',
      })),
      createProcess,
    });

    expect(result.sandboxEnv).toEqual({
      SANDBOX_PROVIDER: "none",
      SANDBOX_FALLBACK_REASON: "docker-permission-denied",
    });
    expect(result.service).toBeUndefined();
    expect(createProcess).not.toHaveBeenCalled();
  });

  it("falls back cleanly with supervisor-failed, stops the child, and never crash-loops when supervisor health fails", async () => {
    const start = vi.fn(async () => {
      throw new Error("supervisor exited with code 1");
    });
    const stop = vi.fn(async () => undefined);
    const createProcess = vi.fn(() => ({ start, stop }));

    const result = await startLinuxManagedSupervisor({
      platform: "linux",
      bundle: "/opt/vnbot/native",
      node: "/opt/vnbot/vnbot",
      cwd: "/tmp/native",
      dataDir: "/tmp/native/data",
      secrets: VALID_SECRETS,
      sourceEnv: { PATH: "/usr/bin:/bin" },
      exists: (file) =>
        file === "/usr/bin/docker" ||
        file === path.join("/opt/vnbot/native", LINUX_SUPERVISOR_ENTRY) ||
        file === path.join("/opt/vnbot/native", "infra", "sandboxes", "computer", "Dockerfile"),
      runDocker: vi.fn(async () => ({ code: 0, stdout: "27.5.1\n", stderr: "" })),
      allocatePort: vi.fn(async () => 47124),
      createProcess,
    });

    expect(result.sandboxEnv).toEqual({
      SANDBOX_PROVIDER: "none",
      SANDBOX_FALLBACK_REASON: "supervisor-failed",
    });
    expect(result.service).toBeUndefined();
    expect(createProcess).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it.each(["win32", "darwin"] as const)(
    "keeps packaged %s exactly on 0.5.1 behavior without spawning a managed supervisor",
    async (platform) => {
      const createProcess = vi.fn();
      const runDocker = vi.fn();

      const result = await startLinuxManagedSupervisor({
        platform,
        bundle: "/app/native",
        node: "/app/vnbot",
        cwd: "/tmp/native",
        dataDir: "/tmp/native/data",
        secrets: VALID_SECRETS,
        sourceEnv: { PATH: "/usr/bin:/bin" },
        exists: () => true,
        runDocker,
        createProcess,
      });

      expect(result.sandboxEnv).toEqual({ SANDBOX_PROVIDER: "none" });
      expect(result.service).toBeUndefined();
      expect(createProcess).not.toHaveBeenCalled();
      expect(runDocker).not.toHaveBeenCalled();
    },
  );

  it("persists a >=32-char supervisor token across restarts and backfills 0.5.1 credentials.json without touching existing secrets", async () => {
    const freshRoot = makeTempDir("vnbot-linux-fresh-");
    const first = await prepareCurrentNativeLayout(freshRoot);
    const second = await prepareCurrentNativeLayout(freshRoot);
    expect(first.secrets.supervisor.length).toBeGreaterThanOrEqual(32);
    expect(first.secrets.supervisor).toBe(second.secrets.supervisor);
    expect(first.secrets.supervisor).not.toBe(first.secrets.auth);
    expect(first.secrets.supervisor).not.toBe(first.secrets.screen);

    // 0.5.1 credentials.json only contained the original 6 keys.
    const upgradedRoot = makeTempDir("vnbot-linux-051-");
    const initial = await prepareCurrentNativeLayout(upgradedRoot);
    const credentialsFile = path.join(initial.root, "credentials.json");
    const legacySixKeys = {
      owner: initial.secrets.owner,
      runtime: initial.secrets.runtime,
      auth: initial.secrets.auth,
      encryption: initial.secrets.encryption,
      token: initial.secrets.token,
      screen: initial.secrets.screen,
    };
    writeFileSync(credentialsFile, `${JSON.stringify(legacySixKeys, null, 2)}\n`, "utf8");

    const afterUpgrade = await prepareCurrentNativeLayout(upgradedRoot);
    expect(afterUpgrade.secrets.owner).toBe(legacySixKeys.owner);
    expect(afterUpgrade.secrets.runtime).toBe(legacySixKeys.runtime);
    expect(afterUpgrade.secrets.auth).toBe(legacySixKeys.auth);
    expect(afterUpgrade.secrets.encryption).toBe(legacySixKeys.encryption);
    expect(afterUpgrade.secrets.token).toBe(legacySixKeys.token);
    expect(afterUpgrade.secrets.screen).toBe(legacySixKeys.screen);
    expect(afterUpgrade.secrets.supervisor.length).toBeGreaterThanOrEqual(32);

    const persisted = JSON.parse(readFileSync(credentialsFile, "utf8")) as Record<string, string>;
    expect(persisted.supervisor).toBe(afterUpgrade.secrets.supervisor);

    const afterRestart = await prepareCurrentNativeLayout(upgradedRoot);
    expect(afterRestart.secrets.supervisor).toBe(afterUpgrade.secrets.supervisor);
  });

  it("stops the managed supervisor on quit and on startup failure in NativeRuntime", async () => {
    const order: string[] = [];
    const runtime = new NativeRuntime({
      supervisor: trackedService("supervisor", order),
      postgres: trackedService("postgres", order),
      migrate: async () => {
        order.push("migrate");
      },
      api: trackedService("api", order),
      worker: trackedService("worker", order),
      origin: "http://127.0.0.1:4173",
    });

    await runtime.start();
    expect(order).toEqual([
      "start:supervisor",
      "start:postgres",
      "migrate",
      "start:api",
      "start:worker",
    ]);

    await runtime.stop();
    expect(order.slice(5)).toEqual(["stop:worker", "stop:api", "stop:postgres", "stop:supervisor"]);

    const failOrder: string[] = [];
    const failing = new NativeRuntime({
      supervisor: trackedService("supervisor", failOrder),
      postgres: trackedService("postgres", failOrder, new Error("pg failed")),
      migrate: async () => undefined,
      api: trackedService("api", failOrder),
      worker: trackedService("worker", failOrder),
      origin: "http://127.0.0.1:4174",
    });
    await expect(failing.start()).rejects.toThrow("Native runtime could not start.");
    expect(failOrder).toEqual([
      "start:supervisor",
      "start:postgres",
      "stop:postgres",
      "stop:supervisor",
    ]);
  });

  it("ships the bundled supervisor and computer build context in the native bundle contract on Linux only", () => {
    const linuxFiles = nativeBundleFiles("linux");
    expect(linuxFiles).toContain(LINUX_SUPERVISOR_ENTRY);
    for (const file of LINUX_COMPUTER_IMAGE_CONTEXT_FILES) {
      expect(linuxFiles).toContain(`infra/sandboxes/computer/${file}`);
    }
    for (const platform of ["win32", "darwin"] as const) {
      const files = nativeBundleFiles(platform);
      expect(files).not.toContain(LINUX_SUPERVISOR_ENTRY);
      expect(files.some((entry) => entry.startsWith("infra/sandboxes/computer/"))).toBe(false);
    }
  });

  it("never forwards RAKAZO_COMPUTER_IMAGE into the managed supervisor environment", () => {
    const env = supervisorEnvironment({
      sourceEnv: {
        PATH: "/usr/bin:/bin",
        RAKAZO_COMPUTER_IMAGE: "ghcr.io/elie222/rakazo/computer:edge",
        DOCKER_HOST: "unix:///run/user/1000/docker.sock",
      },
      port: 7099,
      token: VALID_SECRETS.supervisor,
      dataDir: "/tmp/data",
      computerContext: "/opt/vnbot/native/infra/sandboxes/computer",
    });
    expect(env.RAKAZO_COMPUTER_IMAGE).toBeUndefined();
    expect(env.DOCKER_HOST).toBe("unix:///run/user/1000/docker.sock");
    expect(env.SUPERVISOR_HOST).toBe("127.0.0.1");
    expect(env.SUPERVISOR_PORT).toBe("7099");
  });
});
