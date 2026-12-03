import {
  LOCAL_COMPUTER_HOST_PATH,
  LOCAL_SETTINGS_TOKEN_HEADER,
} from "@rakazo/contracts/local-settings";
import { isLoopbackHost } from "@rakazo/contracts/network-host";

/** Called by native main only after the local host permission flow. Never exposes the token. */
export async function saveLocalComputerHost(
  target: { origin: string; token: string },
  computerHost: "docker" | "this-mac",
  request: typeof fetch,
): Promise<void> {
  const url = new URL(target.origin);
  if (
    url.origin !== target.origin ||
    !["http:", "https:"].includes(url.protocol) ||
    !isLoopbackHost(url.hostname)
  ) {
    throw new Error("Invalid local settings target");
  }
  const response = await request(`${target.origin}${LOCAL_COMPUTER_HOST_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", [LOCAL_SETTINGS_TOKEN_HEADER]: target.token },
    body: JSON.stringify({ computerHost }),
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 409)
    throw new Error("Máy bot đang bận. Hãy thử lại khi tác vụ kết thúc.");
  if (!response.ok) throw new Error("Could not save local computer choice");
}

type ComputerHost = "docker" | "this-mac";

/**
 * Saves the local computer choice in the order chosen, so a grant still saving never overwrites a
 * later revoke. `revoke` ends native access at once; the save follows it, so a slow server never
 * prolongs access, and `settled` runs whether or not either part fails.
 */
export function createLocalComputerChoice(deps: {
  save: (computerHost: ComputerHost) => Promise<void>;
  revoke: () => Promise<void> | undefined;
  settled: () => void;
}) {
  let saves: Promise<unknown> = Promise.resolve();
  const enqueue = (work: () => Promise<void>) => {
    // Each caller receives its own result. A refused choice must not cancel later choices.
    const next = saves.then(work, work);
    saves = next;
    return next;
  };
  const persist = (computerHost: ComputerHost) => enqueue(() => deps.save(computerHost));
  return {
    persist,
    switchToIsolation() {
      // A busy computer can refuse a mode switch. Keep the current grant until the
      // new mode commits. Explicit permission revocation below still takes effect immediately.
      return enqueue(async () => {
        await deps.save("docker");
        await deps.revoke();
      }).finally(deps.settled);
    },
    async revoke() {
      const results = await Promise.allSettled([deps.revoke(), persist("docker")]);
      deps.settled();
      for (const result of results) if (result.status === "rejected") throw result.reason;
    },
  };
}
