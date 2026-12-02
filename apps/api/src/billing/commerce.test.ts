import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor, BillingStatus, CommerceBenefits } from "@rakazo/contracts";
import { afterEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { commerceBenefits } from "./commerce.js";

afterEach(() => vi.unstubAllEnvs());

it("keeps demo gifts and offers off every production surface", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  const free = await commerceBenefits(null);
  expect(free.items.map((item) => item.title)).toEqual([
    "Cộng đồng AIKING",
    "AIKING Store",
    "Tài liệu tiếng Việt",
    "Hostinger VPS · Giảm 20% cho giao dịch đầu đủ điều kiện",
  ]);
  expect(free.offers.map((item) => item.title)).toEqual([
    "Hostinger VPS · Giảm 20% cho giao dịch đầu đủ điều kiện",
  ]);
  expect(free.teamPreview).toEqual([]);
});

it("reads enabled items again after an operator edits the config", async () => {
  const dir = await mkdtemp(join(tmpdir(), "commerce-config-"));
  try {
    const path = join(dir, "config.json");
    vi.stubEnv("COMMERCE_CONFIG_PATH", path);
    const item = {
      id: "one",
      title: "Tài liệu",
      description: "",
      group: "ecosystem",
      plans: ["free"],
      conditions: "",
      action: "Đọc",
      link: "https://example.com",
      demo: false,
    };
    for (const enabled of [true, false]) {
      await writeFile(path, JSON.stringify({ benefits: [{ ...item, enabled }] }));
      expect((await commerceBenefits(null)).items).toHaveLength(enabled ? 1 : 0);
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

it("resolves benefits for the authenticated actor even with a different plan and space in the body", async () => {
  vi.stubEnv("COMMERCE_DEMO", "1");
  const actor = {
    spaceId: "space-a",
    userId: "member-a",
    email: "test@example.com",
    isDeploymentOwner: false,
  };
  const status = vi.fn(async () => ({ state: "active", prepaid: true, byokTier: "standard" }));
  const handler = new RPCHandler(
    createRouter({
      billing: { status },
      prisma: {},
      dataDir: "/tmp/commerce-test",
      env: { webOrigin: "http://example.test", screenProxySecret: "test-only" },
      jobs: {},
    } as unknown as RouterDeps),
  );
  async function request(contextActor: Actor | null) {
    const { response } = await handler.handle(
      new Request("http://example.com/rpc/billing/benefits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: { spaceId: "space-b", plan: "team" } }),
      }),
      { prefix: "/rpc", context: { actor: contextActor } },
    );
    return response!;
  }
  expect((await request(null)).status).toBe(401);
  expect(status).not.toHaveBeenCalled();
  const result = await request(actor);
  expect(result.status).toBe(200);
  const { json } = (await result.json()) as { json: CommerceBenefits };
  expect(status).toHaveBeenCalledWith(actor);
  expect(json.plan).toBe("starter");
  expect(json.items.map((item) => item.id)).toContain("starter-gift");
  expect(json.items.map((item) => item.id)).not.toContain("team-gift");
  expect(json.teamPreview.map((item) => item.id)).toContain("departments");
  expect(json.items.find((item) => item.id === "hosting")).toMatchObject({
    demo: false,
    link: "https://www.hostinger.com/vn?REFERRALCODE=SLJAIKINGASO",
    group: "partner",
  });
});

it.each(["trialing", "canceled", "none"] as const)(
  "keeps paid benefits locked while %s",
  async (state) => {
    vi.stubEnv("COMMERCE_DEMO", "1");
    const benefits = await commerceBenefits({
      state,
      prepaid: true,
      byokTier: "pro",
    } as BillingStatus);
    expect(benefits.plan).toBe("free");
    expect(benefits.items.some((i) => i.group === "gift" || i.group === "privilege")).toBe(false);
  },
);
