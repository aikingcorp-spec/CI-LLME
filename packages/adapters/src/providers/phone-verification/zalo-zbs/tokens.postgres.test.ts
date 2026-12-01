import { randomUUID } from "node:crypto";
import { asSystem, createDb } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { zbsTokenSource } from "./tokens.js";

it.skipIf(!process.env.VERIFY_DATABASE)(
  "rotates a sealed pair once across callers and permanently stops after an unsuccessful refresh",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const prisma = asSystem(db.prisma);
    const appId = randomUUID();
    const forms: string[] = [];
    const transport = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(url).toBe("https://oauth.zaloapp.com/v4/oa/access_token");
      expect(new Headers(init?.headers).get("secret_key")).toBe("fake");
      const form = new URLSearchParams(String(init?.body));
      expect(form.get("grant_type")).toBe("refresh_token");
      expect(form.get("app_id")).toBe(appId);
      forms.push(form.get("refresh_token")!);
      return forms.length <= 2
        ? Response.json({
            access_token: forms.length === 1 ? "access-one" : "access-two",
            refresh_token: forms.length === 1 ? "next-one" : "next-two",
            expires_in: "90000",
          })
        : Response.json({}, { status: 400 });
    });
    const opts = {
      prisma,
      appId,
      secretKey: "fake",
      initialRefreshToken: "seed",
      encryptionKey: "test-local-encryption",
      transport,
    };
    try {
      const a = zbsTokenSource(opts),
        b = zbsTokenSource(opts);
      expect(await Promise.all([a(), b()])).toEqual(["access-one", "access-one"]);
      const row = await prisma.phoneDeliveryCredential.findUniqueOrThrow({ where: { id: appId } });
      expect(row.pairCipher).not.toContain("access-one");
      expect(row.pairCipher).not.toContain("next-one");
      await prisma.phoneDeliveryCredential.update({
        where: { id: appId },
        data: { expiresAt: new Date(Date.now() + 3000) },
      });
      expect(await zbsTokenSource({ ...opts, initialRefreshToken: undefined })()).toBe(
        "access-two",
      );
      expect(await a()).toBe("access-two");
      await prisma.phoneDeliveryCredential.update({
        where: { id: appId },
        data: { expiresAt: new Date(0) },
      });
      await expect(zbsTokenSource({ ...opts, initialRefreshToken: undefined })()).rejects.toThrow(
        "reauthorize",
      );
      await expect(a()).rejects.toThrow("reauthorize");
      expect(forms).toEqual(["seed", "next-one", "next-two"]);
    } finally {
      await prisma.phoneDeliveryCredential.deleteMany({ where: { id: appId } });
      await prisma.$disconnect();
      await db.pool.end();
    }
  },
);
