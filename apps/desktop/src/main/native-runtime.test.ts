import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pollUntil } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_NATIVE_DIRECTORY,
  CURRENT_NATIVE_LAYOUT_ID,
  CURRENT_NATIVE_POSTGRES_MAJOR,
  checkNativeClusterVersion,
  inspectNativeProfile,
  NATIVE_POSTGRES_MAJOR,
  nativePostgresLayout,
} from "./native-postgres-layout.js";
import { createNativeProcess, redactProcessLogChunk } from "./native-process.js";
import { NativeRuntime } from "./native-runtime.js";

function fixture(overrides: { workerFails?: boolean; stopFails?: boolean } = {}) {
  const events: string[] = [];
  let stopFails = overrides.stopFails;
  const service = (name: string) => ({
    async start() {
      events.push(`start:${name}`);
      if (name === "worker" && overrides.workerFails) throw new Error("private output");
    },
    async stop() {
      events.push(`stop:${name}`);
      if (name === "worker" && stopFails) {
        stopFails = false;
        throw new Error("private output");
      }
    },
  });
  const runtime = new NativeRuntime({
    postgres: service("postgres"),
    migrate: async () => {
      events.push("migrate");
    },
    api: service("api"),
    worker: service("worker"),
    origin: "http://127.0.0.1:45678",
  });
  return { runtime, events };
}

describe("native lifecycle contract", () => {
  it("marks a killed worker degraded and starts a new child without restarting the API or DB", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "vnbot-worker-recovery-"));
    const pidFile = path.join(dir, "worker.pid");
    const service = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}) };
    const onWorkerState = vi.fn();
    let startingPid = 0;
    const worker = createNativeProcess({
      executable: process.execPath,
      args: [
        "-e",
        'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)',
        pidFile,
      ],
      cwd: dir,
      env: process.env,
      async ready(signal) {
        startingPid = await pollUntil(
          async () => {
            const pid = Number(await readFile(pidFile, "utf8").catch(() => ""));
            return pid > 0 && pid !== startingPid ? pid : undefined;
          },
          { intervalMs: 20, timeoutMs: 3000, waitingFor: "test child PID", signal },
        );
      },
      onUnexpectedExit: () => runtime.workerExited(),
    });
    const runtime = new NativeRuntime({
      api: service,
      postgres: service,
      migrate: async () => {},
      origin: "http://127.0.0.1:45678",
      onWorkerState,
      worker,
    });
    try {
      await runtime.start();
      const first = startingPid;
      process.kill(first, "SIGKILL");
      await vi.waitFor(() => expect(runtime.status()).toBe("degraded"));
      expect(runtime.workerStatus()).toBe("restarting");
      await vi.waitFor(() => expect(runtime.status()).toBe("ready"), { timeout: 5000 });
      expect(startingPid).not.toBe(first);
      expect(onWorkerState.mock.calls).toEqual([["restarting"], ["ready"]]);
      expect(service.start).toHaveBeenCalledTimes(2);
      expect(service.stop).not.toHaveBeenCalled();
    } finally {
      await runtime.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("bounds crash retries, leaves the runtime degraded, and cancels a manual retry on stop", async () => {
    vi.useFakeTimers();
    const worker = {
      start: vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined),
      stop: vi.fn(async () => {}),
    };
    const service = { start: async () => {}, stop: async () => {} };
    const runtime = new NativeRuntime({
      api: service,
      postgres: service,
      migrate: async () => {},
      origin: "http://127.0.0.1:45678",
      worker,
    });
    try {
      await runtime.start();
      worker.start.mockRejectedValue(new Error("test startup failed"));
      runtime.workerExited();
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
      expect(worker.start).toHaveBeenCalledTimes(4);
      expect(runtime.status()).toBe("degraded");
      expect(runtime.workerStatus()).toBe("unhealthy");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(worker.start).toHaveBeenCalledTimes(4);
      const retry = runtime.retryWorker();
      await runtime.stop();
      await retry;
      expect(runtime.status()).toBe("stopped");
      expect(worker.start).toHaveBeenCalledTimes(4);
    } finally {
      await runtime.stop();
      vi.useRealTimers();
    }
  });
  it("waits for all readiness boundaries and restarts in dependency order", async () => {
    const { runtime, events } = fixture();
    const first = runtime.start();
    expect(runtime.start()).toBe(first);
    await expect(first).resolves.toEqual({ origin: "http://127.0.0.1:45678", readiness: "ready" });
    await runtime.stop();
    expect(events).toEqual([
      "start:postgres",
      "migrate",
      "start:api",
      "start:worker",
      "stop:worker",
      "stop:api",
      "stop:postgres",
    ]);
    await runtime.start();
    expect(runtime.status()).toBe("ready");
    await runtime.stop();
  });

  it("cleans a partially started service and hides its output", async () => {
    const { runtime, events } = fixture({ workerFails: true });
    await expect(runtime.start()).rejects.toThrow(/^Native runtime could not start\.$/);
    expect(events.slice(-3)).toEqual(["stop:worker", "stop:api", "stop:postgres"]);
    expect(runtime.status()).toBe("failed");
  });

  it("retains Postgres when a dependent process cannot stop, then retries cleanup", async () => {
    const { runtime, events } = fixture({ stopFails: true });
    await runtime.start();
    await expect(runtime.stop()).rejects.toThrow("cleanup failed");
    expect(events).not.toContain("stop:postgres");
    await runtime.stop();
    expect(events.slice(-3)).toEqual(["stop:worker", "stop:api", "stop:postgres"]);
  });

  it("cancels startup before migrations and joins concurrent shutdown", async () => {
    let entered: (() => void) | undefined;
    const starting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const events: string[] = [];
    const runtime = new NativeRuntime({
      postgres: {
        async start(signal) {
          entered?.();
          await new Promise<void>((resolve) =>
            signal.addEventListener("abort", () => resolve(), { once: true }),
          );
        },
        async stop() {
          events.push("stopped");
        },
      },
      async migrate() {
        events.push("migrated");
      },
      api: { async start() {}, async stop() {} },
      worker: { async start() {}, async stop() {} },
      origin: "http://127.0.0.1:45678",
    });
    const boot = runtime.start();
    const rejected = expect(boot).rejects.toThrow("could not start");
    await starting;
    const stopped = runtime.stop();
    expect(runtime.stop()).toBe(stopped);
    await expect(runtime.start()).rejects.toThrow("stopping");
    await stopped;
    await rejected;
    expect(events).toEqual(["stopped"]);
    expect(runtime.status()).toBe("stopped");
  });
});

describe("native cluster compatibility", () => {
  it("keeps the fresh install directory distinct from the audited cluster", () => {
    expect(NATIVE_POSTGRES_MAJOR).toBe("16");
    expect(CURRENT_NATIVE_POSTGRES_MAJOR).toBe("18");
    expect(CURRENT_NATIVE_DIRECTORY).not.toBe("pg");
  });

  it("preserves the audited Windows profile layout", () => {
    expect(
      nativePostgresLayout({
        userDataDir: "C:\\profile\\VNBot",
        binDir: "C:\\bundle\\pg",
        platform: "win32",
      }),
    ).toMatchObject({
      dataDir: "C:\\profile\\VNBot\\pg\\data",
      ownerPasswordFile: "C:\\profile\\VNBot\\pg\\.owner-password",
      postgres: "C:\\bundle\\pg\\postgres.exe",
    });
  });

  it("checks real version files without changing existing clusters", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "native-layout-test-"));
    const data = path.join(root, "data");
    try {
      await expect(checkNativeClusterVersion(data)).resolves.toBe("new");
      await mkdir(data);
      await expect(checkNativeClusterVersion(data)).rejects.toThrow("Cannot read");
      await writeFile(path.join(data, "PG_VERSION"), "16\n");
      await expect(checkNativeClusterVersion(data)).resolves.toBe("existing");
      await writeFile(path.join(data, "PG_VERSION"), "18\n");
      await expect(checkNativeClusterVersion(data)).rejects.toThrow("approval");
      expect(await readFile(path.join(data, "PG_VERSION"), "utf8")).toBe("18\n");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not open a PostgreSQL 16 profile and does not upgrade it in place", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "native-profile-"));
    const version = path.join(root, "pg", "data", "PG_VERSION");
    try {
      await expect(inspectNativeProfile(root)).resolves.toEqual({ kind: "fresh" });
      await mkdir(path.dirname(version), { recursive: true });
      await writeFile(version, "16\n");
      await expect(inspectNativeProfile(root)).resolves.toEqual({
        kind: "legacy",
        migration: "copy-only",
        open: false,
      });
      expect(await readFile(version, "utf8")).toBe("16\n");
      await expect(readdir(root)).resolves.toEqual(["pg"]);
      await writeFile(version, "18\n");
      await expect(inspectNativeProfile(root)).resolves.toEqual({ kind: "blocked", open: false });
      expect(await readFile(version, "utf8")).toBe("18\n");
      await rm(path.join(root, "pg"), { recursive: true });
      const current = path.join(root, CURRENT_NATIVE_DIRECTORY);
      await mkdir(current);
      await writeFile(path.join(current, "layout"), `${CURRENT_NATIVE_LAYOUT_ID}\n`);
      await expect(inspectNativeProfile(root)).resolves.toEqual({ kind: "current" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("redacts each child stream across writes, drops oversized lines and flushes at EOF (MB-05)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "vnbot-log-"));
    const logFile = path.join(dir, "child.log");
    const child = createNativeProcess({
      executable: process.execPath,
      args: [
        "-e",
        String.raw`
        console.log(JSON.stringify({
          password: "test fixture value",
          token: 'test "quoted" fixture',
          secret: "test secret phrase",
          code: "EACCES"
        }));
        process.stdout.write("Authorization: Basic TEST_BASIC\nCookie: a=123; session=TEST_COOKIE\npass");
        const error = Buffer.from("Lỗi ECONNREFUSED");
        process.stderr.write(error.subarray(0, 2));
        setTimeout(() => {
          process.stderr.write(error.subarray(2));
          process.stdout.write("word=TEST_PASSWORD\nTEST_START" + "x".repeat(200000) + "TEST_END\nP3009");
        }, 50);
      `,
      ],
      cwd: dir,
      env: process.env,
      logFile,
      async ready() {},
    });
    try {
      await child.start(new AbortController().signal);
      await vi.waitFor(
        async () => {
          const log = await readFile(logFile, "utf8");
          expect(log).toContain('"code":"EACCES"');
          expect(log).not.toMatch(/fixture|quoted|phrase/);
          expect(log).toContain("Lỗi ECONNREFUSED");
          expect(log).toContain("P3009");
          expect(log).toContain("password=[REDACTED]");
          expect(log).not.toMatch(/TEST_|a=123|x{100}/);
        },
        { timeout: 3000 },
      );
    } finally {
      await child.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each(["fallback", "unavailable"])(
    "drains both pipes with log destination %s (MB-05)",
    async (mode) => {
      const dir = await mkdtemp(path.join(tmpdir(), "vnbot-drain-"));
      const blocked = path.join(dir, "child.log");
      if (mode === "fallback") await mkdir(blocked);
      else await writeFile(blocked, "");
      const child = createNativeProcess({
        executable: process.execPath,
        args: [
          "-e",
          String.raw`
        const bulk = "x".repeat(2 * 1024 * 1024) + "\n";
        process.stdout.write(bulk, () => process.stderr.write(bulk + "ready\n", () => {
          require("node:fs").writeFileSync("ready", "yes");
        }));
        setInterval(() => {}, 1000);
      `,
        ],
        cwd: dir,
        env: process.env,
        logFile: mode === "fallback" ? blocked : path.join(blocked, "nested.log"),
        async ready(signal) {
          await pollUntil(
            async () => {
              const ready = await readFile(path.join(dir, "ready"), "utf8").catch(() => "");
              if (ready !== "yes") return undefined;
              if (mode === "fallback") {
                const fallback = path.join(dir, `child-${process.pid}.log`);
                const log = await readFile(fallback, "utf8").catch(() => "");
                if (!log.includes("ready")) return undefined;
              }
              return true;
            },
            {
              intervalMs: 20,
              timeoutMs: 3000,
              waitingFor: "child output to drain",
              signal,
            },
          );
        },
      });
      try {
        await child.start(new AbortController().signal);
      } finally {
        await child.stop();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("redacts sensitive tokens and cookies before writing native process logs (MB-05)", () => {
    const raw =
      'Authorization: Bearer secret-jwt-token-12345 cookie="session=abc123" otp=987654 key=sk-abcdef1234567890 ok';
    const cleaned = redactProcessLogChunk(raw);
    expect(cleaned).not.toContain("secret-jwt-token-12345");
    expect(cleaned).not.toContain("session=abc123");
    expect(cleaned).not.toContain("987654");
    expect(cleaned).not.toContain("sk-abcdef1234567890");
    expect(cleaned).toContain("[REDACTED]");
    expect(cleaned).toContain("ok");
  });

  it("keeps error codes but hides passwords in connection URLs in native process logs (MB-05)", () => {
    const cleaned = redactProcessLogChunk(
      "connect ECONNREFUSED code: 'ECONNREFUSED' Error: P3009 postgres://rakazo:hunter2-secret@127.0.0.1:5432/rakazo",
    );
    expect(cleaned).toContain("code: 'ECONNREFUSED'");
    expect(cleaned).toContain("P3009");
    expect(cleaned).not.toContain("hunter2-secret");
    expect(cleaned).toContain("postgres://rakazo:[REDACTED]@127.0.0.1:5432/rakazo");
  });

  it("restarts an unexpectedly exited supervisor with bounded backoff without restarting API/DB (MB-08)", async () => {
    vi.useFakeTimers();
    const supervisor = {
      start: vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined),
      stop: vi.fn(async () => {}),
    };
    const service = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}) };
    const onSupervisorState = vi.fn();
    const runtime = new NativeRuntime({
      supervisor,
      postgres: service,
      migrate: async () => {},
      api: service,
      worker: service,
      origin: "http://127.0.0.1:45678",
      onSupervisorState,
    });
    try {
      await runtime.start();
      expect(runtime.supervisorStatus()).toBe("ready");
      runtime.supervisorExited();
      expect(runtime.supervisorStatus()).toBe("restarting");
      await vi.advanceTimersByTimeAsync(1000);
      expect(supervisor.stop).toHaveBeenCalledTimes(1);
      expect(supervisor.start).toHaveBeenCalledTimes(2);
      expect(runtime.supervisorStatus()).toBe("ready");
      expect(onSupervisorState.mock.calls).toEqual([["restarting"], ["ready"]]);
      expect(service.start).toHaveBeenCalledTimes(3);
      expect(service.stop).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      await runtime.stop();
    }
  });
});
