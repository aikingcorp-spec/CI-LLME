import type {
  AdapterContext,
  ArtifactStore,
  JobPublisher,
  JobTransaction,
} from "@rakazo/adapter-kit";
import { deadlineSignal, withAbort } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging";

const REMOVE_TIMEOUT_MS = 90_000;

function removalJob(context: AdapterContext, key: string, availableAt: Date) {
  const { spaceId, userId, botId } = context;
  return {
    name: "artifact.remove" as const,
    payload: { spaceId, userId, botId, key },
    replaceKey: `artifact.remove:${spaceId}:${key}`,
    availableAt,
  };
}

export function backUpArtifactRemoval(
  tx: JobTransaction,
  jobs: JobPublisher,
  context: AdapterContext,
  keys: string[],
) {
  return jobs.enqueueManyIn(
    tx,
    [...new Set(keys)].map((key) =>
      removalJob(context, key, new Date(Date.now() + REMOVE_TIMEOUT_MS + 30_000)),
    ),
  );
}

export async function removeStoredArtifacts(
  artifacts: ArtifactStore,
  jobs: JobPublisher,
  keys: string[],
  context: AdapterContext,
) {
  await Promise.all(
    [...new Set(keys)].map((key) =>
      bestEffort(
        "remove deleted artifact",
        (async () => {
          const job = removalJob(context, key, new Date());
          try {
            const signal = deadlineSignal(REMOVE_TIMEOUT_MS, context.signal);
            await withAbort(artifacts.remove(key, { ...context, signal }), signal);
          } catch (error) {
            await jobs.enqueue(job);
            throw error;
          }
          await jobs.cancel(job.replaceKey);
        })(),
      ),
    ),
  );
}
