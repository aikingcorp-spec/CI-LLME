import { deadlineSignal, retry } from "@rakazo/core";
import type { HeldLease, PrismaClient } from "@rakazo/db";
import {
  assertLeaseHeld,
  LeaseHeldError,
  runAsSystem,
  runAsSystemInTransaction,
  withLease,
} from "@rakazo/db";
import { z } from "zod";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";

// OA/bat-dau/xac-thuc-va-uy-quyen-cho-ung-dung-new.md, “Dùng Refresh Token để lấy Access Token”.
// Refresh tokens are single-use. Never retry a refresh whose outcome is unknown.
const pairSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) });
const exchangeSchema = pairSchema.extend({
  expires_in: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().positive().max(90000)),
});
const reason = "rotate phone delivery credentials";
const recover =
  "Phone delivery authorization unavailable: reauthorize the OA and reseed its credential.";
export function zbsTokenSource(options: {
  prisma: PrismaClient;
  encryptionKey: string;
  appId: string;
  secretKey: string;
  initialRefreshToken?: string;
  transport?: typeof fetch;
}) {
  const { prisma, appId } = options;
  const store = new EncryptedSecretStore(options.encryptionKey);
  const key = `phone-delivery:${appId}`;
  const where = { id: appId };
  const read = () => prisma.phoneDeliveryCredential.findUnique({ where });
  async function current(row: Awaited<ReturnType<typeof read>>) {
    if (row?.pairCipher && row.expiresAt && row.expiresAt.getTime() > Date.now() + 5 * 60_000) {
      return pairSchema.parse(JSON.parse(await store.load(row.pairCipher, key))).access_token;
    }
  }
  async function exchange(seed: string, signal: AbortSignal) {
    // OA/bat-dau/xac-thuc-va-uy-quyen-cho-ung-dung-new.md specifies this form exchange.
    const response = await (options.transport ?? fetch)(
      "https://oauth.zaloapp.com/v4/oa/access_token",
      {
        method: "POST",
        redirect: "error",
        signal: deadlineSignal(10_000, signal),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          secret_key: options.secretKey,
        },
        body: new URLSearchParams({
          app_id: appId,
          grant_type: "refresh_token",
          refresh_token: seed,
        }),
      },
    ).catch(() => {
      throw new Error(recover);
    });
    if (!response.ok) throw new Error(recover);
    const result = exchangeSchema.safeParse(
      await response.json().catch(() => {
        throw new Error(recover);
      }),
    );
    if (!result.success) throw new Error(recover);
    return result.data;
  }

  async function rotate(lease: HeldLease) {
    const row = await read();
    const fresh = await current(row);
    if (fresh) return fresh;
    const seed = row
      ? row.expiresAt &&
        row.pairCipher &&
        pairSchema.parse(JSON.parse(await store.load(row.pairCipher, key))).refresh_token
      : options.initialRefreshToken;
    if (!seed) throw new Error(recover);
    // Commit the reservation before the remote side effect. A crash cannot replay a consumed seed.
    await prisma.$transaction((tx) =>
      runAsSystemInTransaction(tx, reason, async () => {
        await assertLeaseHeld(tx, lease);
        await tx.phoneDeliveryCredential.upsert({
          where,
          create: where,
          update: { expiresAt: null },
        });
      }),
    );
    return prisma.$transaction(
      (tx) =>
        runAsSystemInTransaction(tx, reason, async () => {
          await assertLeaseHeld(tx, lease);
          const started = Date.now();
          const pair = await exchange(seed, lease.signal);
          const sealed = await store.put(
            JSON.stringify(pairSchema.parse(pair)),
            { operationId: key, traceId: key, spaceId: "", userId: "", signal: lease.signal },
            { recordId: key },
          );
          await tx.phoneDeliveryCredential.update({
            where,
            data: {
              pairCipher: sealed.ciphertext,
              expiresAt: new Date(started + pair.expires_in * 1000),
            },
          });
          return pair.access_token;
        }),
      { timeout: 15_000 },
    );
  }

  return () =>
    runAsSystem(reason, () =>
      retry(
        async () => {
          const cached = await current(await read());
          return (
            cached ??
            withLease(prisma, key, { ttlMs: 30_000, signal: deadlineSignal(20_000) }, rotate)
          );
        },
        {
          attempts: 8,
          delayMs: [100, 250, 500, 1000, 2000, 4000, 5000],
          retryable: (error) => error instanceof LeaseHeldError,
        },
      ),
    );
}
