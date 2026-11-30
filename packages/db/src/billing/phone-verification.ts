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
export const PHONE_CODE_MAX_WRONG_CHECKS = 5;
export const PHONE_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const PHONE_CODE_MAX_PER_PHONE_24H = 5;
export const PHONE_CODE_MAX_PER_ACCOUNT_24H = 8;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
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
  | {
      ok: false;
      reason:
        | "invalid_phone"
        | "phone_already_used"
        | "owner_trial_used"
        | "cooldown"
        | "phone_rate_limited"
        | "account_rate_limited";
      retryAfterSeconds?: number;
    };

/**
 * Validates eligibility and rate limits, then persists a new salted/hashed one-time verification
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

  const ownerHadTrial = await organizationOwnerHadTrial(prisma, input.organizationId, "byok");
  if (ownerHadTrial) return { ok: false, reason: "owner_trial_used" };

  return prisma.$transaction((tx) =>
    runAsSystemInTransaction(tx, "issue phone verification challenge", async () => {
      await boundLockWaits(tx);

      const [account, credits, existingGrant] = await Promise.all([
        tx.billingAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { subscribedAt: true },
        }),
        tx.modelCreditAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { byokFreeUntil: true },
        }),
        tx.phoneTrialGrant.findUnique({
          where: { phoneNumber },
          select: { phoneNumber: true },
        }),
      ]);

      if (account?.subscribedAt || (credits && byokFreeUntil(credits, now) !== null)) {
        return { ok: false as const, reason: "owner_trial_used" as const };
      }
      if (existingGrant) {
        return { ok: false as const, reason: "phone_already_used" as const };
      }

      const [latestForPair, phoneCount24h, accountCount24h] = await Promise.all([
        tx.phoneVerificationChallenge.findFirst({
          where: { userId: input.userId, phoneNumber },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        }),
        tx.phoneVerificationChallenge.count({
          where: { phoneNumber, createdAt: { gte: windowStart } },
        }),
        tx.phoneVerificationChallenge.count({
          where: { userId: input.userId, createdAt: { gte: windowStart } },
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

      if (phoneCount24h >= PHONE_CODE_MAX_PER_PHONE_24H) {
        return { ok: false as const, reason: "phone_rate_limited" as const };
      }
      if (accountCount24h >= PHONE_CODE_MAX_PER_ACCOUNT_24H) {
        return { ok: false as const, reason: "account_rate_limited" as const };
      }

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
        | "too_many_checks"
        | "phone_already_used"
        | "owner_trial_used";
      remainingChecks?: number;
    };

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
    now?: Date;
  },
): Promise<VerifyPhoneTrialResult> {
  const phoneNumber = normalizeVietnamesePhone(input.rawPhone);
  if (!phoneNumber) return { ok: false, reason: "invalid_phone" };

  const submittedCode = input.code.trim().replace(/\s+/g, "");
  if (!/^\d{6}$/.test(submittedCode)) return { ok: false, reason: "invalid_code" };

  const now = input.now ?? new Date();
  const ownerHadTrial = await organizationOwnerHadTrial(prisma, input.organizationId, "byok");
  if (ownerHadTrial) return { ok: false, reason: "owner_trial_used" };

  return prisma.$transaction((tx) =>
    runAsSystemInTransaction(tx, "verify phone code and grant trial", async () => {
      await boundLockWaits(tx);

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
      if (challenge.failedChecks >= PHONE_CODE_MAX_WRONG_CHECKS) {
        return { ok: false as const, reason: "too_many_checks" as const, remainingChecks: 0 };
      }

      const valid = verifyPhoneVerificationCodeHash(
        submittedCode,
        challenge.codeSalt,
        challenge.codeHash,
      );
      if (!valid) {
        const nextFailed = challenge.failedChecks + 1;
        await tx.phoneVerificationChallenge.update({
          where: { id: challenge.id },
          data: { failedChecks: nextFailed },
        });
        const remainingChecks = Math.max(0, PHONE_CODE_MAX_WRONG_CHECKS - nextFailed);
        return {
          ok: false as const,
          reason: remainingChecks === 0 ? ("too_many_checks" as const) : ("invalid_code" as const),
          remainingChecks,
        };
      }

      const [account, credits] = await Promise.all([
        tx.billingAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { subscribedAt: true },
        }),
        tx.modelCreditAccount.findUnique({
          where: { organizationId: input.organizationId },
          select: { byokFreeUntil: true },
        }),
      ]);
      if (account?.subscribedAt || (credits && byokFreeUntil(credits, now) !== null)) {
        return { ok: false as const, reason: "owner_trial_used" as const };
      }

      // Atomic one-trial-per-phone-number guard: only the winning concurrent insert returns a row.
      const inserted = await tx.$queryRaw<Array<{ phoneNumber: string }>>(Prisma.sql`
        INSERT INTO phone_trial_grants ("phoneNumber", "userId", "organizationId", "grantedAt")
        VALUES (${phoneNumber}, ${input.userId}, ${input.organizationId}, ${now})
        ON CONFLICT ("phoneNumber") DO NOTHING
        RETURNING "phoneNumber"
      `);
      if (inserted.length === 0) {
        return { ok: false as const, reason: "phone_already_used" as const };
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

      await markOwnersTrialUsed(tx, { id: input.organizationId });

      return {
        ok: true as const,
        phoneNumber,
        trialEndsAt,
      };
    }),
  );
}
