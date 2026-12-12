import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import type { SandboxFallbackReason } from "@rakazo/contracts";
import { pollUntil } from "@rakazo/core";
import {
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
} from "@rakazo/core/node/secrets-guard";
import { SUPERVISOR_ENTRY } from "../../../scripts/native-bundle-contract.mjs";
import { createNativeProcess } from "../native-process.js";
import type { NativeRuntimeService } from "../native-runtime.js";
import { smokeLog } from "../native-smoke.js";
import type { RunDocker } from "./docker-cli.js";
import {
  classifyDockerFailure,
  dockerSpawnEnv,
  launchDockerApp,
  resolveDockerBinary,
  runDocker,
} from "./docker-cli.js";
import { allocateLoopbackPort, usesLocalDaemon } from "./local-stack.js";
import { nativeEnvironment } from "./native-environment.js";
import type { NativeSandboxEnv } from "./native-sandbox-provider.js";
import { detectNativeSandboxProvider } from "./native-sandbox-provider.js";
import type { NativeSecrets } from "./native-stack.js";

const DOCKER_INFO_TIMEOUT_MS = 5_000;
const SUPERVISOR_STARTUP_TIMEOUT_MS = 15_000;
const SUPERVISOR_HEALTH_POLL_MS = 100;
const SUPERVISOR_HEALTH_REQUEST_TIMEOUT_MS = 1_500;
const PLACEHOLDER_SUPERVISOR_TOKENS = new Set([
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
]);
const DOCKER_PERMISSION_PATTERN = /permission denied|access is denied|eacces/i;
const SUPERVISOR_FORWARDED_ENV = [
  "DOCKER_HOST",
  "DOCKER_SOCKET",
  "DOCKER_CONTEXT",
  "DOCKER_CONFIG",
  "XDG_RUNTIME_DIR",
  "RAKAZO_COMPUTER_CPUS",
  "RAKAZO_COMPUTER_PIDS_LIMIT",
  "SANDBOX_MAX_COMPUTERS_PER_SPACE",
  "SANDBOX_COMPUTER_EGRESS",
  "SANDBOX_CONTROL_VIA_LOOPBACK",
  "SANDBOX_SCREEN_NETWORK",
] as const;

export type ManagedNativeSandboxEnv =
  | NativeSandboxEnv
  | {
      SANDBOX_PROVIDER: "none";
      SANDBOX_FALLBACK_REASON: SandboxFallbackReason;
    };

export type DockerProbeResult =
  | { ok: true; binary: string }
  | {
      ok: false;
      reason: SandboxFallbackReason;
    };

/**
 * Checks whether the current account can reach a running Docker daemon.
 * Distinguishes an absent/stopped Docker daemon from a socket permission denial.
 */
export async function probeDockerAvailability(input: {
  sourceEnv: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
  runDocker?: RunDocker;
  diskDirectory?: string;
  launchDockerApp?: typeof launchDockerApp;
  onOpeningDocker?: () => void;
  dockerStartupTimeoutMs?: number;
  freeBytes?: (directory: string) => Promise<number>;
  signal?: AbortSignal;
}): Promise<DockerProbeResult> {
  const platform = input.platform ?? process.platform;
  const checkExists = input.exists ?? existsSync;
  const binary = resolveDockerBinary(platform, input.sourceEnv, checkExists);
  if (!binary) return { ok: false, reason: "runtime-missing" };

  const dockerRunner = input.runDocker ?? runDocker;
  try {
    const options = {
      cwd: process.cwd(),
      env: dockerSpawnEnv(platform, input.sourceEnv, binary),
      timeoutMs: DOCKER_INFO_TIMEOUT_MS,
      ...(input.signal ? { signal: input.signal } : {}),
    };
    const inspect = () => dockerRunner(binary, ["info", "--format", "{{.DockerRootDir}}"], options);
    let info = await inspect();
    const stopped = (detail: string) =>
      classifyDockerFailure(detail) === "daemon-down" ||
      /cannot connect|connection refused/i.test(detail);
    if (
      platform === "linux" &&
      info.code !== 0 &&
      stopped(info.stderr) &&
      !DOCKER_PERMISSION_PATTERN.test(info.stderr)
    ) {
      const started = await dockerRunner(
        "/usr/bin/systemctl",
        ["--no-ask-password", "start", "docker.service"],
        options,
      );
      if (started.code !== 0) return { ok: false, reason: "runtime-stopped" };
      info = await inspect();
    }
    if (
      (platform === "darwin" || platform === "win32") &&
      info.code !== 0 &&
      stopped(info.stderr) &&
      !DOCKER_PERMISSION_PATTERN.test(info.stderr) &&
      usesLocalDaemon(input.sourceEnv) &&
      input.launchDockerApp
    ) {
      input.signal?.throwIfAborted();
      if (!(await input.launchDockerApp(platform, binary)))
        return { ok: false, reason: "runtime-stopped" };
      input.onOpeningDocker?.();
      info = await pollUntil(
        async () => {
          const next = await inspect();
          input.signal?.throwIfAborted();
          return next.code === 0 || DOCKER_PERMISSION_PATTERN.test(next.stderr) ? next : false;
        },
        {
          intervalMs: 1000,
          timeoutMs: input.dockerStartupTimeoutMs ?? 90_000,
          signal: input.signal,
          onTimeout: () => info,
        },
      );
    }
    if (info.code === 0 && info.stdout.trim()) {
      const freeBytes =
        input.freeBytes ??
        (async (directory: string) => {
          const stats = await statfs(directory);
          return stats.bavail * stats.bsize;
        });
      if (
        (await freeBytes(
          platform === "linux" ? info.stdout.trim() : (input.diskDirectory ?? process.cwd()),
        )) < 3_000_000_000
      )
        return { ok: false, reason: "low-disk" };
      return { ok: true, binary };
    }
    const detail = `${info.stderr}\n${info.stdout}`;
    if (DOCKER_PERMISSION_PATTERN.test(detail)) {
      return { ok: false, reason: "runtime-permission-denied" };
    }
    return { ok: false, reason: stopped(detail) ? "runtime-stopped" : "supervisor-failed" };
  } catch (error) {
    if (input.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : "";
    if (DOCKER_PERMISSION_PATTERN.test(message)) {
      return { ok: false, reason: "runtime-permission-denied" };
    }
    return { ok: false, reason: "supervisor-failed" };
  }
}

/**
 * Clean environment for the bundled supervisor. Never forwards RAKAZO_COMPUTER_IMAGE so the
 * local aiking build context (`rakazo/computer:local`) is always used instead of a public image.
 */
export function supervisorEnvironment(input: {
  sourceEnv: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  port: number;
  token: string;
  dataDir: string;
  computerContext: string;
}): NodeJS.ProcessEnv {
  const env = nativeEnvironment(input.sourceEnv);
  for (const name of SUPERVISOR_FORWARDED_ENV) {
    const value = input.sourceEnv[name];
    if (value !== undefined) env[name] = value;
  }
  if (["darwin", "win32"].includes(input.platform ?? process.platform))
    env.SANDBOX_CONTROL_VIA_LOOPBACK = "true";
  env.RAKAZO_COMPUTER_MEMORY = "2g";
  env.SUPERVISOR_HOST = "127.0.0.1";
  env.SUPERVISOR_PORT = String(input.port);
  env.SANDBOX_SUPERVISOR_TOKEN = input.token;
  env.DATA_DIR = input.dataDir;
  env.RAKAZO_COMPUTER_CONTEXT = input.computerContext;
  env.SANDBOX_SCREEN_HOST = "127.0.0.1";
  if (!env.NODE_COMPILE_CACHE) {
    env.NODE_COMPILE_CACHE = (input.platform === "win32" ? path.win32 : path.posix).join(
      input.dataDir,
      "compile-cache",
    );
  }
  return env;
}

function isDedicatedSupervisorToken(
  token: string,
  secrets: Pick<NativeSecrets, "auth" | "screen">,
): boolean {
  return (
    token.length >= 32 &&
    !PLACEHOLDER_SUPERVISOR_TOKENS.has(token) &&
    token !== secrets.auth &&
    token !== secrets.screen
  );
}

async function waitForSupervisorHealth(
  url: string,
  request: typeof fetch,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    try {
      const attempt = AbortSignal.any([
        signal,
        AbortSignal.timeout(SUPERVISOR_HEALTH_REQUEST_TIMEOUT_MS),
      ]);
      const response = await request(`${url}/health`, {
        signal: attempt,
        redirect: "error",
      });
      if (response.ok) return;
    } catch {
      // Retry until ready or startup deadline expires.
    }
    await setTimeout(SUPERVISOR_HEALTH_POLL_MS, undefined, { signal });
  }
  signal.throwIfAborted();
}

export interface ManagedSupervisorResult {
  sandboxEnv: ManagedNativeSandboxEnv;
  /** Running supervisor owned by NativeRuntime when started locally; undefined on fallback or external supervisor. */
  service?: NativeRuntimeService;
}

/** Starts the bundled supervisor when the local daemon is ready. */
export async function startManagedSupervisor(input: {
  platform?: NodeJS.Platform;
  bundle: string;
  node: string;
  cwd: string;
  dataDir: string;
  secrets: Pick<NativeSecrets, "auth" | "screen" | "supervisor">;
  sourceEnv: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  runDocker?: RunDocker;
  freeBytes?: (directory: string) => Promise<number>;
  openDockerDesktop?: boolean;
  onOpeningDocker?: () => void;
  onMemoryWarning?: () => void;
  onUnexpectedExit?: () => void;
  logFile?: string;
  allocatePort?: () => Promise<number>;
  createProcess?: typeof createNativeProcess;
  fetch?: typeof fetch;
  startupTimeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ManagedSupervisorResult> {
  const platform = input.platform ?? process.platform;
  // Respect an explicitly configured external supervisor (e.g. staging/operator override) if healthy.
  if (input.sourceEnv.SANDBOX_SUPERVISOR_TOKEN?.trim()) {
    const external = await detectNativeSandboxProvider({
      sourceEnv: input.sourceEnv,
      secrets: input.secrets,
      platform,
      exists: input.exists,
      runDocker: input.runDocker,
      fetch: input.fetch,
      signal: input.signal,
    });
    if (external.SANDBOX_PROVIDER === "docker") {
      return { sandboxEnv: external };
    }
  }

  const probe = await probeDockerAvailability({
    freeBytes: input.freeBytes,
    diskDirectory: input.cwd,
    launchDockerApp: input.openDockerDesktop ? launchDockerApp : undefined,
    onOpeningDocker: input.onOpeningDocker,
    sourceEnv: input.sourceEnv,
    platform,
    exists: input.exists,
    runDocker: input.runDocker,
    signal: input.signal,
  });
  if (!probe.ok) {
    return {
      sandboxEnv: {
        SANDBOX_PROVIDER: "none",
        SANDBOX_FALLBACK_REASON: probe.reason,
      },
    };
  }

  const token = input.secrets.supervisor.trim();
  const checkExists = input.exists ?? existsSync;
  const paths = platform === "win32" ? path.win32 : path.posix;
  const supervisorEntry = paths.join(input.bundle, SUPERVISOR_ENTRY);
  const computerContext = paths.join(input.bundle, "infra", "sandboxes", "computer");
  if (
    !isDedicatedSupervisorToken(token, input.secrets) ||
    !checkExists(supervisorEntry) ||
    !checkExists(paths.join(computerContext, "Dockerfile"))
  ) {
    return {
      sandboxEnv: {
        SANDBOX_PROVIDER: "none",
        SANDBOX_FALLBACK_REASON: "supervisor-failed",
      },
    };
  }

  const allocatePort = input.allocatePort ?? allocateLoopbackPort;
  const createProcess = input.createProcess ?? createNativeProcess;
  const request = input.fetch ?? fetch;
  let port: number;
  try {
    port = await allocatePort();
  } catch {
    return {
      sandboxEnv: {
        SANDBOX_PROVIDER: "none",
        SANDBOX_FALLBACK_REASON: "supervisor-failed",
      },
    };
  }
  const supervisorUrl = `http://127.0.0.1:${port}`;
  const service = createProcess({
    executable: input.node,
    args: [supervisorEntry],
    cwd: input.cwd,
    onMessage: (value) => {
      if (value === "computer.memory_near_limit") input.onMemoryWarning?.();
    },
    ...(input.onUnexpectedExit ? { onUnexpectedExit: input.onUnexpectedExit } : {}),
    ...(input.logFile ? { logFile: input.logFile } : {}),
    env: supervisorEnvironment({
      platform,
      sourceEnv: input.sourceEnv,
      port,
      token,
      dataDir: input.dataDir,
      computerContext,
    }),
    ready: (readySignal) => waitForSupervisorHealth(supervisorUrl, request, readySignal),
    startupTimeoutMs: input.startupTimeoutMs ?? SUPERVISOR_STARTUP_TIMEOUT_MS,
  });

  const startSignal = input.signal ?? new AbortController().signal;
  try {
    await service.start(startSignal);
  } catch (error) {
    await service.stop().catch(() => undefined);
    if (input.signal?.aborted) throw error;
    smokeLog("RAKAZO_DESKTOP_SMOKE supervisor=fallback");
    return {
      sandboxEnv: {
        SANDBOX_PROVIDER: "none",
        SANDBOX_FALLBACK_REASON: "supervisor-failed",
      },
    };
  }

  return {
    sandboxEnv: {
      SANDBOX_PROVIDER: "docker",
      SANDBOX_SUPERVISOR_URL: supervisorUrl,
      SANDBOX_SUPERVISOR_TOKEN: token,
    },
    service,
  };
}
