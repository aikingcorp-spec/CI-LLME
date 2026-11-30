import { existsSync } from "node:fs";
import {
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
} from "@rakazo/core/node/secrets-guard";
import type { RunDocker } from "./docker-cli.js";
import { dockerSpawnEnv, resolveDockerBinary, runDocker } from "./docker-cli.js";
import type { NativeSecrets } from "./native-stack.js";

const DEFAULT_SANDBOX_SUPERVISOR_URL = "http://127.0.0.1:7091";
const DOCKER_INFO_TIMEOUT_MS = 5_000;
const SUPERVISOR_HEALTH_TIMEOUT_MS = 2_000;
const PLACEHOLDER_SUPERVISOR_TOKENS = new Set([
  DEV_SUPERVISOR_TOKEN_PLACEHOLDER,
  EXAMPLE_SUPERVISOR_TOKEN_PLACEHOLDER,
]);

export type NativeSandboxEnv =
  | { SANDBOX_PROVIDER: "none" }
  | {
      SANDBOX_PROVIDER: "docker";
      SANDBOX_SUPERVISOR_URL: string;
      SANDBOX_SUPERVISOR_TOKEN: string;
    };

/**
 * Enables Docker sandboxes only when Docker daemon, a dedicated supervisor token (>= 32 chars),
 * and a healthy supervisor endpoint are all available; otherwise keeps `none` so host computer access works.
 */
export async function detectNativeSandboxProvider(input: {
  sourceEnv: NodeJS.ProcessEnv;
  secrets?: Pick<NativeSecrets, "auth" | "screen">;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
  runDocker?: RunDocker;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}): Promise<NativeSandboxEnv> {
  const token = input.sourceEnv.SANDBOX_SUPERVISOR_TOKEN?.trim() ?? "";
  if (
    !token ||
    token.length < 32 ||
    PLACEHOLDER_SUPERVISOR_TOKENS.has(token) ||
    (input.secrets && (token === input.secrets.auth || token === input.secrets.screen))
  ) {
    return { SANDBOX_PROVIDER: "none" };
  }
  const platform = input.platform ?? process.platform;
  const checkExists = input.exists ?? existsSync;
  const binary = resolveDockerBinary(platform, input.sourceEnv, checkExists);
  if (!binary) return { SANDBOX_PROVIDER: "none" };

  const dockerRunner = input.runDocker ?? runDocker;
  try {
    const info = await dockerRunner(binary, ["info", "--format", "{{.ServerVersion}}"], {
      cwd: process.cwd(),
      env: dockerSpawnEnv(platform, input.sourceEnv, binary),
      timeoutMs: DOCKER_INFO_TIMEOUT_MS,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (info.code !== 0 || !info.stdout.trim()) return { SANDBOX_PROVIDER: "none" };
  } catch {
    return { SANDBOX_PROVIDER: "none" };
  }

  let supervisorUrl: URL;
  try {
    supervisorUrl = new URL(
      input.sourceEnv.SANDBOX_SUPERVISOR_URL?.trim() || DEFAULT_SANDBOX_SUPERVISOR_URL,
    );
  } catch {
    return { SANDBOX_PROVIDER: "none" };
  }
  if (supervisorUrl.protocol !== "http:" && supervisorUrl.protocol !== "https:") {
    return { SANDBOX_PROVIDER: "none" };
  }

  const request = input.fetch ?? fetch;
  const timeout = AbortSignal.timeout(SUPERVISOR_HEALTH_TIMEOUT_MS);
  const signal = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
  try {
    const response = await request(`${supervisorUrl.origin}/health`, {
      signal,
      redirect: "error",
    });
    if (!response.ok) return { SANDBOX_PROVIDER: "none" };
  } catch {
    return { SANDBOX_PROVIDER: "none" };
  }

  return {
    SANDBOX_PROVIDER: "docker",
    SANDBOX_SUPERVISOR_URL: supervisorUrl.origin,
    SANDBOX_SUPERVISOR_TOKEN: token,
  };
}
