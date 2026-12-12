import { randomUUID, timingSafeEqual } from "node:crypto";
import { isAbandonedLifecycleClaim, sandboxKindCapabilities } from "@rakazo/adapters";
import { LOCAL_COMPUTER_HOST_PATH, LOCAL_SETTINGS_TOKEN_HEADER } from "@rakazo/contracts";
import { LOCAL_SIGNUP_COOKIE, localSignupKey } from "@rakazo/core/node/local-signup";
import type { PrismaClient } from "@rakazo/db";
import { machineOwnerUserId, runAsSystem, withTransactionRetry } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { Hono } from "hono";
import { parse } from "hono/utils/cookie";
import { readBoundedBody } from "../http/http-body.js";

/** A boot or suspend left behind by a crashed app must not block switching modes forever. */
function isLiveLifecycleClaim(row: { state: string; updatedAt?: Date | null }, now: number) {
  if (row.state !== "booting" && row.state !== "suspending") return false;
  return !isAbandonedLifecycleClaim(row.updatedAt, now);
}

export function validLocalSettingsToken(
  expected: string | undefined,
  supplied: string | undefined,
): boolean {
  return Boolean(
    expected &&
      supplied &&
      /^[a-f0-9]{64}$/.test(expected) &&
      /^[a-f0-9]{64}$/.test(supplied) &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(supplied)),
  );
}

/** Accepts a signup only from the desktop app's own window, the one place its cookie is set. */
export function localSignupAdmitter(stackToken: string) {
  const expected = localSignupKey(stackToken);
  return (headers: Headers | undefined) =>
    validLocalSettingsToken(
      expected,
      parse(headers?.get("cookie") ?? "", LOCAL_SIGNUP_COOKIE)[LOCAL_SIGNUP_COOKIE],
    );
}

/** Native host choice uses a local OS capability, never an app account. */
export function mountLocalComputerHost(
  app: Hono,
  deps: {
    token?: string;
    sandboxProvider?: string;
    /** Derived from a valid managed loopback bridge. Not an environment flag. */
    nativeHostBridge?: boolean;
    prisma: PrismaClient;
    onChanged?: () => Promise<void>;
  },
) {
  const nativeBridge = deps.sandboxProvider === "none" && deps.nativeHostBridge === true;
  const offersHostComputer =
    sandboxKindCapabilities(deps.sandboxProvider).offersHostComputer || nativeBridge;
  // A choice saved under an earlier provider would hand new bots a computer nothing can run.
  if (!offersHostComputer) {
    void bestEffort(
      "clear a host computer choice this provider cannot offer",
      runAsSystem("clear an unavailable computer host choice", () =>
        deps.prisma.deploymentSettings.updateMany({
          where: { computerHost: "this-mac" },
          data: { computerHost: null },
        }),
      ),
    );
  }
  // Only the native main process holds this token. Public sessions never authorize this route.
  app.post(LOCAL_COMPUTER_HOST_PATH, async (c) => {
    c.header("cache-control", "no-store");
    if (!validLocalSettingsToken(deps.token, c.req.header(LOCAL_SETTINGS_TOKEN_HEADER))) {
      return c.json({ error: "Local settings are unavailable" }, 401);
    }
    if (!offersHostComputer) return c.json({ error: "Unavailable" }, 403);
    const body = await readBoundedBody(c.req.raw, 1024);
    if (body === null) return c.json({ error: "Request too large" }, 413);
    let computerHost: unknown;
    try {
      computerHost = JSON.parse(body).computerHost;
    } catch {
      /* invalid JSON */
    }
    if (computerHost !== "docker" && computerHost !== "this-mac") {
      return c.json({ error: "Invalid computer host" }, 400);
    }
    const selected = computerHost;
    const write = {
      where: { id: "default" },
      create: { id: "default", computerHost: selected },
      update: {
        computerHost: selected,
        ...(selected === "docker" && { computerModeNoticeOwnerId: null }),
      },
    };
    const savedChoice = await runAsSystem("locally authorized computer host choice", async () => {
      const ownerId = await machineOwnerUserId(deps.prisma);
      return withTransactionRetry(() =>
        deps.prisma.$transaction(
          async (tx) => {
            const previous = await tx.deploymentSettings.findUnique({
              where: write.where,
              select: { computerHost: true },
            });
            if (
              !ownerId ||
              previous?.computerHost === selected ||
              (previous?.computerHost !== "this-mac" && previous?.computerHost !== "docker")
            ) {
              await tx.deploymentSettings.upsert(write);
              return true;
            }
            // Each mode retains its computer record, runtime reference and saved home.
            const active = await tx.computer.findMany({
              where: {
                userId: ownerId,
                OR: [{ scopeKey: { startsWith: "team:" } }, { scopeKey: { startsWith: "bot:" } }],
              },
              select: {
                id: true,
                scopeKey: true,
                scope: true,
                spaceId: true,
                kind: true,
                state: true,
                updatedAt: true,
                maintenanceId: true,
                controlLeaseExpiresAt: true,
                executionLeases: {
                  where: { expiresAt: { gt: new Date() } },
                  take: 1,
                  select: { id: true },
                },
              },
            });
            const now = Date.now();
            const kind =
              selected === "this-mac"
                ? "desktop"
                : deps.sandboxProvider === "none"
                  ? "docker"
                  : deps.sandboxProvider!;
            if (
              active.some(
                (row) =>
                  row.kind !== kind &&
                  (row.executionLeases.length > 0 ||
                    row.maintenanceId ||
                    (row.controlLeaseExpiresAt && row.controlLeaseExpiresAt.getTime() > now) ||
                    isLiveLifecycleClaim(row, now)),
              )
            )
              return false;
            await tx.deploymentSettings.upsert(write);
            for (const current of active) {
              if (current.kind === kind) continue;
              const scopeKey = current.scopeKey;
              await tx.computer.update({
                where: { id: current.id },
                data: {
                  scopeKey: `inactive:${previous.computerHost}:${scopeKey}`,
                  ...(current.state === "booting" || current.state === "suspending"
                    ? { state: "stopped" }
                    : {}),
                  screenUrl: null,
                  screenGeneration: { increment: 1 },
                },
              });
              const saved = await tx.computer.findUnique({
                where: { scopeKey: `inactive:${selected}:${scopeKey}` },
                select: { id: true },
              });
              const target = saved
                ? await tx.computer.update({ where: { id: saved.id }, data: { scopeKey } })
                : await tx.computer.create({
                    data: {
                      scopeKey,
                      homeKey: randomUUID(),
                      spaceId: current.spaceId,
                      userId: ownerId,
                      scope: current.scope,
                      kind,
                    },
                  });
              await tx.bot.updateMany({
                where: { computerId: current.id },
                data: { computerId: target.id },
              });
            }
            return true;
          },
          { isolationLevel: "Serializable" },
        ),
      );
    });
    if (!savedChoice)
      return c.json({ error: "Máy bot đang bận. Hãy thử lại khi tác vụ kết thúc." }, 409);
    if (deps.onChanged) await bestEffort("signal a machine mode change", deps.onChanged());
    return c.json({ ok: true });
  });
  // Old native clients must fail closed rather than select a profile implicitly.
  app.all("/api/desktop-settings/rpc/*", (c) => c.json({ error: "Unavailable" }, 403));
}
