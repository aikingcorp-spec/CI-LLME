import { existsSync } from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import type { SandboxFallbackReason } from "@rakazo/contracts";
import {
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
} from "@rakazo/core/node/secrets-guard";
import { LINUX_SUPERVISOR_ENTRY } from "../../../scripts/native-bundle-contract.mjs";
import { createNativeProcess } from "../native-process.js";
import type { NativeRuntimeService } from "../native-runtime.js";
import { smokeLog } from "../native-smoke.js";
import type { RunDocker } from "./docker-cli.js";
import { dockerSpawnEnv, resolveDockerBinary, runDocker } from "./docker-cli.js";
import { allocateLoopbackPort } from "./local-stack.js";
import type { NativeSandboxEnv, NativeSecrets } from "./native-stack.js";
import { detectNativeSandboxProvider, nativeEnvironment } from "./native-stack.js";

const DOCKER_INFO_TIMEOUT_MS = 5_000;
const SUPERVISOR_STARTUP_TIMEOUT_MS = 15_000;
const SUPERVISOR_HEALTH_POLL_MS = 100;
const SUPERVISOR_HEALTH_REQUEST_TIMEOUT_MS = 1_500;
const PLACEHOLDER_SUPERVISOR_TOKENS = new Set([
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
]);
const DOCKER_PERMISSION_PATTERN = /permission denied|eacces/i;
const SUPERVISOR_FORWARDED_ENV = [
  "DOCKER_HOST",
  "DOCKER_SOCKET",
  "DOCKER_CONTEXT",
  "DOCKER_CONFIG",
  "XDG_RUNTIME_DIR",
  "RAKAZO_COMPUTER_MEMORY",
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
      reason: Extract<SandboxFallbackReason, "docker-missing" | "docker-permission-denied">;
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
  signal?: AbortSignal;
}): Promise<DockerProbeResult> {
  const platform = input.platform ?? process.platform;
  const checkExists = input.exists ?? existsSync;
  const binary = resolveDockerBinary(platform, input.sourceEnv, checkExists);
  if (!binary) return { ok: false, reason: "docker-missing" };

  const dockerRunner = input.runDocker ?? runDocker;
  try {
    const info = await dockerRunner(binary, ["info", "--format", "{{.ServerVersion}}"], {
      cwd: process.cwd(),
      env: dockerSpawnEnv(platform, input.sourceEnv, binary),
      timeoutMs: DOCKER_INFO_TIMEOUT_MS,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (info.code === 0 && info.stdout.trim()) return { ok: true, binary };
    const detail = `${info.stderr}\n${info.stdout}`;
    if (DOCKER_PERMISSION_PATTERN.test(detail)) {
      return { ok: false, reason: "docker-permission-denied" };
    }
    return { ok: false, reason: "docker-missing" };
  } catch (error) {
    if (input.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : "";
    if (DOCKER_PERMISSION_PATTERN.test(message)) {
      return { ok: false, reason: "docker-permission-denied" };
    }
    return { ok: false, reason: "docker-missing" };
  }
}

/**
 * Clean environment for the Linux bundled supervisor. Never forwards RAKAZO_COMPUTER_IMAGE so the
 * local aiking build context (`rakazo/computer:local`) is always used instead of a public image.
 */
export function supervisorEnvironment(input: {
  sourceEnv: NodeJS.ProcessEnv;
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
  env.SUPERVISOR_HOST = "127.0.0.1";
  env.SUPERVISOR_PORT = String(input.port);
  env.SANDBOX_SUPERVISOR_TOKEN = input.token;
  env.DATA_DIR = input.dataDir;
  env.RAKAZO_COMPUTER_CONTEXT = input.computerContext;
  env.SANDBOX_SCREEN_HOST = "127.0.0.1";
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

/**
 * On packaged Linux, starts the bundled sandbox supervisor on 127.0.0.1 when Docker is usable,
 * falling back to `SANDBOX_PROVIDER=none` with an honest reason on any failure.
 * Windows and macOS keep the existing 0.5.1 `detectNativeSandboxProvider` behavior unchanged.
 */
export async function startLinuxManagedSupervisor(input: {
  platform?: NodeJS.Platform;
  bundle: string;
  node: string;
  cwd: string;
  dataDir: string;
  secrets: Pick<NativeSecrets, "auth" | "screen" | "supervisor">;
  sourceEnv: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  runDocker?: RunDocker;
  allocatePort?: () => Promise<number>;
  createProcess?: typeof createNativeProcess;
  fetch?: typeof fetch;
  startupTimeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ManagedSupervisorResult> {
  const platform = input.platform ?? process.platform;
  if (platform !== "linux") {
    const sandboxEnv = await detectNativeSandboxProvider({
      sourceEnv: input.sourceEnv,
      secrets: input.secrets,
      platform,
      exists: input.exists,
      runDocker: input.runDocker,
      fetch: input.fetch,
      signal: input.signal,
    });
    return { sandboxEnv };
  }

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
  const supervisorEntry = path.join(input.bundle, LINUX_SUPERVISOR_ENTRY);
  const computerContext = path.join(input.bundle, "infra", "sandboxes", "computer");
  if (
    !isDedicatedSupervisorToken(token, input.secrets) ||
    !checkExists(supervisorEntry) ||
    !checkExists(path.join(computerContext, "Dockerfile"))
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
    env: supervisorEnvironment({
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
