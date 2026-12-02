import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "../database/row-security.js";
import {
  boundLockWaits,
  byokFreeUntil,
  markOwnersTrialUsed,
  organizationOwnerHadTrial,
} from "./billing.js";

export const PHONE_CODE_LENGTH = 6;
export const PHONE_CODE_TTL_MS = 10 * 60 * 1000;
export const PHONE_CODE_MAX_WRONG_CHECKS = 3;
export const PHONE_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const PHONE_CODE_MAX_PER_PHONE_HOUR = 5;
export const PHONE_CODE_MAX_PER_ACCOUNT_24H = 8;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60_000;
const LOCKOUT_MS = 10 * 60_000;

// The insert handles first use. Each issuer and verifier then holds the same lock until commit.
async function lockPhone(tx: Prisma.TransactionClient, phoneNumber: string) {
  await tx.$executeRaw`INSERT INTO phone_code_limits ("phoneNumber") VALUES (${phoneNumber}) ON CONFLICT DO NOTHING`;
  await tx.$queryRaw`SELECT "phoneNumber" FROM phone_code_limits WHERE "phoneNumber" = ${phoneNumber} FOR UPDATE`;
  return tx.phoneCodeLimit.findUniqueOrThrow({ where: { phoneNumber } });
}

function retryIn(until: number, now: Date) {
  return Math.max(1, Math.ceil((until - now.getTime()) / 1000));
}
const VN_MOBILE_BODY = /^[35789]\d{8}$/;

/**
 * Normalizes a Vietnamese mobile number (`0xxxxxxxxx`, `84xxxxxxxxx`, `+84xxxxxxxxx`, `0084xxxxxxxxx`)
 * to canonical E.164 (`+84xxxxxxxxx`). Returns `null` when invalid.
 */
export function normalizeVietnamesePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s().-]+/g, "");
  let body: string | null = null;
  if (cleaned.startsWith("+84")) {
    body = cleaned.slice(3);
  } else if (cleaned.startsWith("0084")) {
    body = cleaned.slice(4);
  } else if (cleaned.startsWith("84") && cleaned.length === 11) {
    body = cleaned.slice(2);
  } else if (cleaned.startsWith("0") && cleaned.length === 10) {
    body = cleaned.slice(1);
  }
  if (!body || !VN_MOBILE_BODY.test(body)) return null;
  return `+84${body}`;
}

/** Salted keyed hash for storing one-time verification codes at rest. */
export function hashPhoneVerificationCode(code: string, salt: string): string {
  return createHmac("sha256", salt).update(code, "utf8").digest("hex");
}

/** Constant-time check of a submitted one-time code against a stored salt + hash. */
export function verifyPhoneVerificationCodeHash(
  code: string,
  salt: string,
  expectedHash: string,
): boolean {
  const actualHex = hashPhoneVerificationCode(code, salt);
  const actual = Buffer.from(actualHex, "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length === 0 || actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export type IssuePhoneChallengeResult =
  | {
      ok: true;
      challengeId: string;
      phoneNumber: string;
      code: string;
      expiresAt: Date;
      expiresInMinutes: number;
    }
  | { ok: false; reason: "invalid_phone" }
  | {
      ok: false;
      reason: "too_many_checks" | "cooldown" | "phone_rate_limited" | "account_rate_limited";
      retryAfterSeconds: number;
    };

/**
 * Enforces rate limits without checking eligibility, then persists a new salted/hashed one-time verification
 * code challenge. The caller delivers `code` via `PhoneVerificationSender` after commit.
 */
export async function issuePhoneVerificationChallenge(
  prisma: PrismaClient,
  input: {
    userId: string;
    organizationId: string;
    rawPhone: string;
    now?: Date;
  },
): Promise<IssuePhoneChallengeResult> {
  const phoneNumber = normalizeVietnamesePhone(input.rawPhone);
  if (!phoneNumber) return { ok: false, reason: "invalid_phone" };

  const now = input.now ?? new Date();
  const windowStart = new Date(now.getTime() - ONE_DAY_MS);

  return prisma.$transaction((tx) =>
    runAsSystemInTransaction(tx, "issue phone verification challenge", async () => {
      await boundLockWaits(tx);

      const limit = await lockPhone(tx, phoneNumber);
      if (limit.lockedUntil && limit.lockedUntil > now)
        return {
          ok: false as const,
          reason: "too_many_checks" as const,
          retryAfterSeconds: retryIn(limit.lockedUntil.getTime(), now),
        };
      const issuedAt = limit.issuedAt.filter(
        (date) => date.getTime() > now.getTime() - ONE_HOUR_MS,
      );
      if (issuedAt.length >= PHONE_CODE_MAX_PER_PHONE_HOUR)
        return {
          ok: false as const,
          reason: "phone_rate_limited" as const,
          retryAfterSeconds: retryIn(
            issuedAt[issuedAt.length - PHONE_CODE_MAX_PER_PHONE_HOUR]!.getTime() + ONE_HOUR_MS,
            now,
          ),
        };
      await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${input.userId} FOR UPDATE`;
      const [latestForPair, accountCodes] = await Promise.all([
        tx.phoneVerificationChallenge.findFirst({
          where: { userId: input.userId, phoneNumber },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        }),
        tx.phoneVerificationChallenge.findMany({
          where: { userId: input.userId, createdAt: { gt: windowStart } },
          orderBy: { createdAt: "desc" },
          take: PHONE_CODE_MAX_PER_ACCOUNT_24H,
          select: { createdAt: true },
        }),
      ]);

      if (latestForPair) {
        const elapsedMs = now.getTime() - latestForPair.createdAt.getTime();
        if (elapsedMs < PHONE_CODE_RESEND_COOLDOWN_MS) {
          return {
            ok: false as const,
            reason: "cooldown" as const,
            retryAfterSeconds: Math.max(
              1,
              Math.ceil((PHONE_CODE_RESEND_COOLDOWN_MS - elapsedMs) / 1000),
            ),
          };
        }
      }

      if (accountCodes.length === PHONE_CODE_MAX_PER_ACCOUNT_24H)
        return {
          ok: false as const,
          reason: "account_rate_limited" as const,
          retryAfterSeconds: retryIn(accountCodes.at(-1)!.createdAt.getTime() + ONE_DAY_MS, now),
        };
      await tx.phoneCodeLimit.update({
        where: { phoneNumber },
        data: { issuedAt: [...issuedAt, now].sort((a, b) => a.getTime() - b.getTime()) },
      });
      const code = String(randomInt(0, 10 ** PHONE_CODE_LENGTH)).padStart(PHONE_CODE_LENGTH, "0");
      const codeSalt = randomBytes(16).toString("hex");
      const codeHash = hashPhoneVerificationCode(code, codeSalt);
      const expiresAt = new Date(now.getTime() + PHONE_CODE_TTL_MS);

      const challenge = await tx.phoneVerificationChallenge.create({
        data: {
          userId: input.userId,
          phoneNumber,
          codeSalt,
          codeHash,
          expiresAt,
          createdAt: now,
        },
        select: { id: true },
      });

      return {
        ok: true as const,
        challengeId: challenge.id,
        phoneNumber,
        code,
        expiresAt,
        expiresInMinutes: Math.round(PHONE_CODE_TTL_MS / 60_000),
      };
    }),
  );
}

/** Deletes a newly created challenge if the outbound SMS/channel provider failed to send it. */
export async function discardPhoneVerificationChallenge(
  prisma: PrismaClient,
  challengeId: string,
): Promise<void> {
  await runAsSystem("discard failed phone verification challenge", () =>
    prisma.phoneVerificationChallenge.deleteMany({
      where: { id: challengeId, verifiedAt: null },
    }),
  );
}

export type VerifyPhoneTrialResult =
  | {
      ok: true;
      phoneNumber: string;
      trialEndsAt: Date;
    }
  | {
      ok: false;
      reason:
        | "invalid_phone"
        | "invalid_code"
        | "challenge_missing"
        | "challenge_expired"
        | "trial_unavailable";
      remainingChecks?: number;
    }
  | { ok: false; reason: "too_many_checks"; retryAfterSeconds: number; remainingChecks?: number };

/**
 * Verifies a one-time phone code in constant time and atomically unlocks a cardless prepaid trial.
 * Enforces both one-trial-per-phone-number (via `phone_trial_grants`) and one-trial-per-owner.
 */
export async function verifyPhoneAndGrantTrial(
  prisma: PrismaClient,
  input: {
    userId: string;
    organizationId: string;
    rawPhone: string;
    code: string;
    trialDays: number;
    standardMonthlyAmount: number;
    scheduleEnd?: (tx: Prisma.TransactionClient, endsAt: Date) => Promise<void>;
    now?: Date;
  },
): Promise<VerifyPhoneTrialResult> {
  const phoneNumber = normalizeVietnamesePhone(input.rawPhone);
  if (!phoneNumber) return { ok: false, reason: "invalid_phone" };

  const submittedCode = input.code.trim().replace(/\s+/g, "");

  const now = input.now ?? new Date();
  return prisma.$transaction((tx) =>
    runAsSystemInTransaction(tx, "verify phone code and grant trial", async () => {
      await boundLockWaits(tx);

      const limit = await lockPhone(tx, phoneNumber);
      if (limit.lockedUntil && limit.lockedUntil > now)
        return {
          ok: false as const,
          reason: "too_many_checks" as const,
          retryAfterSeconds: retryIn(limit.lockedUntil.getTime(), now),
        };
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id
        FROM phone_verification_challenges
        WHERE "userId" = ${input.userId}
          AND "phoneNumber" = ${phoneNumber}
          AND "verifiedAt" IS NULL
        ORDER BY "createdAt" DESC
        LIMIT 1
        FOR UPDATE
      `);

      const challengeId = locked[0]?.id;
      if (!challengeId) return { ok: false as const, reason: "challenge_missing" as const };

      const challenge = await tx.phoneVerificationChallenge.findUnique({
        where: { id: challengeId },
      });
      if (!challenge || challenge.verifiedAt) {
        return { ok: false as const, reason: "challenge_missing" as const };
      }
      if (challenge.expiresAt <= now) {
        return { ok: false as const, reason: "challenge_expired" as const };
      }

      const valid = verifyPhoneVerificationCodeHash(
        submittedCode,
        challenge.codeSalt,
        challenge.codeHash,
      );
      if (!valid) {
        const nextFailed = limit.lockedUntil ? 1 : limit.failedChecks + 1;
        const lockedUntil =
          nextFailed >= PHONE_CODE_MAX_WRONG_CHECKS ? new Date(now.getTime() + LOCKOUT_MS) : null;
        await tx.phoneCodeLimit.update({
          where: { phoneNumber },
          data: { failedChecks: nextFailed, lockedUntil },
        });
        const remainingChecks = Math.max(0, PHONE_CODE_MAX_WRONG_CHECKS - nextFailed);
        return lockedUntil
          ? {
              ok: false as const,
              reason: "too_many_checks" as const,
              remainingChecks,
              retryAfterSeconds: LOCKOUT_MS / 1000,
            }
          : { ok: false as const, reason: "invalid_code" as const, remainingChecks };
      }

      if (limit.failedChecks)
        await tx.phoneCodeLimit.update({
          where: { phoneNumber },
          data: { failedChecks: 0, lockedUntil: null },
        });
      const [account, credits, ownerHadTrial] = await Promise.all([
        tx.billingAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { subscribedAt: true },
        }),
        tx.modelCreditAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { byokFreeUntil: true },
        }),
        organizationOwnerHadTrial(tx, input.organizationId, "byok"),
      ]);
      if (
        ownerHadTrial ||
        account?.subscribedAt ||
        (credits && byokFreeUntil(credits, now) !== null)
      ) {
        return { ok: false as const, reason: "trial_unavailable" as const };
      }

      const [identity] = await tx.$queryRaw<{ email: string }[]>`
        SELECT trial_email_key(email) AS email FROM "user" WHERE id=${input.userId} FOR UPDATE
      `;
      if (!identity) return { ok: false as const, reason: "trial_unavailable" as const };
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"trial-email:" + identity.email}, 0))`;
      if (
        await tx.phoneTrialGrant.findFirst({
          where: { normalizedEmail: identity.email },
          select: { phoneNumber: true },
        })
      )
        return { ok: false as const, reason: "trial_unavailable" as const };

      const inserted = await tx.$queryRaw<Array<{ phoneNumber: string }>>(Prisma.sql`
        INSERT INTO phone_trial_grants ("phoneNumber", "userId", "organizationId", "grantedAt")
        VALUES (${phoneNumber}, ${input.userId}, ${input.organizationId}, ${now})
        ON CONFLICT DO NOTHING
        RETURNING "phoneNumber"
      `);
      if (inserted.length === 0) {
        return { ok: false as const, reason: "trial_unavailable" as const };
      }

      const trialEndsAt = new Date(now.getTime() + input.trialDays * ONE_DAY_MS);

      await tx.phoneVerificationChallenge.update({
        where: { id: challenge.id },
        data: { verifiedAt: now },
      });

      await tx.user.update({
        where: { id: input.userId },
        data: {
          phoneNumber,
          phoneVerifiedAt: now,
        },
      });

      await tx.billingAccount.upsert({
        where: { organizationId: input.organizationId },
        create: {
          organizationId: input.organizationId,
          customerId: `prepaid_${input.organizationId}`,
          prepaid: true,
          status: "trialing",
          byokTier: "standard",
          byokInterval: "month",
          byokPriceCents: input.standardMonthlyAmount,
          subscriptionId: `prepaid_trial_${input.organizationId}`,
          seats: 1,
          trialEndsAt,
          currentPeriodStartsAt: now,
          currentPeriodEndsAt: trialEndsAt,
          cancelAtPeriodEnd: false,
          endedAt: null,
          subscribedAt: now,
          syncedAt: now,
        },
        update: {
          prepaid: true,
          status: "trialing",
          byokTier: "standard",
          byokInterval: "month",
          byokPriceCents: input.standardMonthlyAmount,
          subscriptionId: `prepaid_trial_${input.organizationId}`,
          trialEndsAt,
          currentPeriodStartsAt: now,
          currentPeriodEndsAt: trialEndsAt,
          cancelAtPeriodEnd: false,
          endedAt: null,
          subscribedAt: now,
          syncedAt: now,
        },
      });

      await tx.modelCreditAccount.upsert({
        where: { organizationId: input.organizationId },
        create: { organizationId: input.organizationId, mode: "byok" },
        update: { mode: "byok" },
      });

      await input.scheduleEnd?.(tx, trialEndsAt);
      await markOwnersTrialUsed(tx, { id: input.organizationId });

      return {
        ok: true as const,
        phoneNumber,
        trialEndsAt,
      };
    }),
  );
}
