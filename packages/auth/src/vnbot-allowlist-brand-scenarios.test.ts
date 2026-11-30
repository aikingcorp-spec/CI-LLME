import { EMAIL_NOT_INVITED } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accountDeletionEmail,
  CATALOGS,
  passwordResetEmail,
  signInCodeEmail,
  verificationEmail,
} from "./email.js";
import {
  addAllowlistEmail,
  emailEdition,
  FREE_FOR_EVERYONE,
  lookupInvite,
  normalizeEmail,
  notInvited,
  removeAllowlistEmail,
  sessionNotInvited,
} from "./email-allowlist.js";
import { writeEmailCopyDir } from "./email-copy/email-copy.test-support.js";
import { homeDeletionEmail } from "./home-deletion-email.js";
import {
  organizationInvitationEmail,
  spaceInvitationEmail,
} from "./organization-invitation-email.js";
import {
  integrationClaimConfirmEmail,
  pluginSubmissionAdminEmail,
  pluginSubmissionReceivedEmail,
  pluginSubmissionReviewedEmail,
} from "./plugin-submission-email.js";
import { referralEmail } from "./referral-email.js";
import { welcomeEmail } from "./welcome-email.js";

afterEach(() => vi.unstubAllEnvs());

interface StoredRow {
  email: string;
  edition: string;
  note: string | null;
  addedBy: string | null;
  createdAt: Date;
}

function allowlistStore() {
  const rows = new Map<string, StoredRow>();
  const sessions = new Map<string, string[]>();
  const tx = {
    $queryRaw: async () => [],
    authEmailAllowlist: {
      findUnique: async ({ where }: { where: { email: string } }) => rows.get(where.email) ?? null,
      findMany: async () => [...rows.values()].sort((a, b) => a.email.localeCompare(b.email)),
      create: async ({ data }: { data: Omit<StoredRow, "createdAt"> }) => {
        if (rows.has(data.email)) throw Object.assign(new Error("unique"), { code: "P2002" });
        const row: StoredRow = { ...data, createdAt: new Date("2026-11-25T00:00:00Z") };
        rows.set(data.email, row);
        return row;
      },
      deleteMany: async ({ where }: { where: { email: string } }) => ({
        count: rows.delete(where.email) ? 1 : 0,
      }),
    },
    session: {
      deleteMany: async ({ where }: { where: { user: { email: { equals: string } } } }) => {
        const key = normalizeEmail(where.user.email.equals);
        const list = sessions.get(key) ?? [];
        sessions.delete(key);
        return { count: list.length };
      },
    },
  };
  const prisma = {
    ...tx,
    $transaction: async <T>(work: (client: typeof tx) => Promise<T>) => work(tx),
  } as unknown as PrismaClient;
  return { prisma, sessions };
}

describe("VNBot 0.5.1 allowlist and email brand scenarios", () => {
  it("blocks an unapproved Gmail sign-up, admits after approval, and revokes sessions on removal", async () => {
    const { prisma, sessions } = allowlistStore();
    const rawPaste = " \u200BLinh.Demo.VN@Gmail.com\uFEFF ";
    const canonical = "linh.demo.vn@gmail.com";

    expect(normalizeEmail(rawPaste)).toBe(canonical);
    expect(await lookupInvite(prisma, rawPaste)).toBe("absent");
    expect(await emailEdition(prisma, rawPaste)).toBeNull();
    expect(notInvited()).toMatchObject({
      statusCode: 403,
      body: { code: EMAIL_NOT_INVITED },
    });

    // Sign-in code email is localized in Vietnamese and carries no legacy brand.
    const otpMail = await signInCodeEmail(canonical, "482910", { locale: "vi" });
    expect(otpMail.subject).toBe("Mã đăng nhập VNBot của bạn");
    expect(otpMail.text).toContain("482910");
    expect(otpMail.html).toContain("482910");
    expect(`${otpMail.subject}\n${otpMail.text}\n${otpMail.html}`).not.toMatch(/rakazo/i);

    // Approve as Free edition first, then upgrade to Team edition.
    const added = await addAllowlistEmail(prisma, rawPaste, {
      edition: "free",
      note: "Đăng ký Gmail thử nghiệm",
    });
    expect(added).toEqual({ email: canonical, created: true, changed: false });
    expect(await lookupInvite(prisma, rawPaste)).toBe("listed");
    expect(await emailEdition(prisma, rawPaste)).toBe("free");

    const upgraded = await addAllowlistEmail(prisma, canonical, { edition: "team" });
    expect(upgraded).toEqual({ email: canonical, created: false, changed: true });
    expect(await emailEdition(prisma, canonical)).toBe("team");

    // Removing the invite signs out every active session and returns 401 EMAIL_NOT_INVITED.
    sessions.set(canonical, ["sess-desktop", "sess-web"]);
    const removed = await removeAllowlistEmail(prisma, rawPaste);
    expect(removed).toEqual({ email: canonical, removed: true, sessionsRevoked: 2 });
    expect(await lookupInvite(prisma, canonical)).toBe("absent");
    expect(await emailEdition(prisma, canonical)).toBeNull();
    expect(sessionNotInvited()).toMatchObject({
      statusCode: 401,
      body: { code: EMAIL_NOT_INVITED },
    });
  });

  it("fails closed when the allowlist cannot be read and never admits the wildcard literal", async () => {
    const { prisma } = allowlistStore();
    await addAllowlistEmail(prisma, FREE_FOR_EVERYONE, { edition: "free" });
    expect(await emailEdition(prisma, FREE_FOR_EVERYONE)).toBeNull();
    expect(await emailEdition(prisma, "ban.moi@gmail.com")).toBe("free");

    const broken = {
      $transaction: async () => {
        throw new Error("database unreachable");
      },
    } as unknown as PrismaClient;
    expect(await lookupInvite(broken, "ban.moi@gmail.com")).toBe("unavailable");
  });

  it("renders zero legacy brand strings across all transactional emails and locale catalogs", async () => {
    vi.stubEnv("EMAIL_COPY_DIR", writeEmailCopyDir({ welcome: true, referral: true }));
    const recipient = "minh.demo@example.test";
    const link = "https://app.vnbot.run/verify?token=placeholder";
    const builders = [
      (locale: string) => verificationEmail(recipient, link, locale),
      (locale: string) => signInCodeEmail(recipient, "123456", { locale }),
      (locale: string) =>
        passwordResetEmail(
          { id: "user-1", email: recipient, name: "Nguyễn Minh Anh" },
          link,
          locale,
        ),
      (locale: string) => accountDeletionEmail(recipient, "654321", locale),
      (locale: string) =>
        homeDeletionEmail(
          { email: recipient, name: "Nguyễn Minh Anh" },
          new Date("2026-12-01T00:00:00Z"),
          "plan-ended",
          link,
          locale,
        ),
      (locale: string) =>
        organizationInvitationEmail(
          recipient,
          { organizationName: "Nhóm Sản phẩm", inviterName: "Nguyễn Minh Anh", url: link },
          locale,
        ),
      (locale: string) =>
        spaceInvitationEmail(
          recipient,
          { spaceName: "Phòng Marketing", inviterName: "Nguyễn Minh Anh", url: link },
          locale,
        ),
      (locale: string) => welcomeEmail({ email: recipient, name: "Nguyễn Minh Anh" }, link, locale),
      (locale: string) =>
        referralEmail({ email: recipient, name: "Nguyễn Minh Anh" }, link, link, locale),
      (locale: string) => pluginSubmissionReceivedEmail(recipient, locale),
      (locale: string) =>
        pluginSubmissionReviewedEmail(
          {
            email: recipient,
            name: "Trợ lý Hoá đơn",
            status: "approved",
            reason: "Đã duyệt cho VNBot",
          },
          locale,
        ),
      () =>
        pluginSubmissionAdminEmail(
          recipient,
          {
            name: "Trợ lý Hoá đơn",
            source: "https://example.test/repo",
            email: "minh.demo@example.test",
          },
          link,
        ),
      (locale: string) => integrationClaimConfirmEmail(recipient, link, locale),
    ];

    for (const locale of ["vi", "en"]) {
      for (const build of builders) {
        const rendered = await build(locale);
        const combined = `${rendered.subject}\n${rendered.text}\n${rendered.html}`;
        expect(combined, `legacy brand leaked in ${locale}: ${rendered.subject}`).not.toMatch(
          /rakazo/i,
        );
      }
    }

    for (const [locale, messages] of Object.entries(CATALOGS)) {
      for (const [key, value] of Object.entries(messages)) {
        expect(value, `legacy brand in email catalog ${locale} key=${key}`).not.toMatch(/rakazo/i);
      }
    }
  });
});
