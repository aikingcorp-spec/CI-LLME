import { readFile } from "node:fs/promises";
import { LOCAL_SETTINGS_TOKEN_HEADER } from "@rakazo/contracts";

export async function workerHeartbeatIsFresh(file: string | undefined) {
  if (!file) return false;
  try {
    const health: unknown = JSON.parse(await readFile(file, "utf8"));
    return Boolean(
      health &&
        typeof health === "object" &&
        "heartbeat" in health &&
        typeof health.heartbeat === "number" &&
        Date.now() - health.heartbeat <= 90_000,
    );
  } catch {
    return false;
  }
}

export async function readNativeActiveRuns(
  apiPort: number,
  token: string,
): Promise<boolean | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${apiPort}/internal/desktop-active-runs`, {
      headers: { [LOCAL_SETTINGS_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(2000),
      redirect: "error",
    });
    if (!response.ok) return null;
    const result: unknown = await response.json();
    return result &&
      typeof result === "object" &&
      "active" in result &&
      typeof result.active === "boolean"
      ? result.active
      : null;
  } catch {
    return null;
  }
}
