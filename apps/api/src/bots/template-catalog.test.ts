import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PrivateTemplateContentSchema,
  parseTemplateCatalog,
  templateCatalogListing,
} from "@rakazo/contracts";
import { BOT_TEMPLATES } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import { getLogger } from "@rakazo/logging";
import { afterEach, expect, it, vi } from "vitest";
import { readPremiumCatalogContent } from "./premium-catalog-content.js";
import { createTemplateCatalog } from "./template-catalog.js";

afterEach(() => vi.unstubAllEnvs());

const entry = {
  ...BOT_TEMPLATES[0],
  id: "lich-hop",
  name: "Lịch họp",
  requiredPlan: "pro",
  category: "Công việc",
};
it("reads and caches one versioned catalog", async () => {
  const fetcher = vi.fn(async () => Response.json({ version: 1, templates: [entry] }));
  const read = createTemplateCatalog(fetcher);
  expect(await read()).toEqual([entry]);
  await read();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each([
  ["bad JSON", () => new Response("{")],
  [
    "oversized",
    () => new Response(JSON.stringify({ version: 1, templates: [entry] }) + " ".repeat(1_048_577)),
  ],
  [
    "invalid plan",
    () => Response.json({ version: 1, templates: [{ ...entry, requiredPlan: "trial" }] }),
  ],
  ["duplicate id", () => Response.json({ version: 1, templates: [entry, entry] })],
  [
    "timeout",
    () => {
      return new Response(new ReadableStream());
    },
  ],
])("C01 uses all 22 Vietnamese free templates on %s", async (_, response) => {
  const items = await createTemplateCatalog(async () => response())();
  expect(items).toHaveLength(22);
  expect(items.every((item) => item.requiredPlan === "free")).toBe(true);
  expect(items[0]?.name).toBe("Bản tin buổi sáng");
  expect(items.some((item) => item.id === "demo-doi-chieu" && item.skills.length === 3)).toBe(true);
});

it("reports a failed catalog fetch while serving bundled templates", async () => {
  const warn = vi.spyOn(getLogger(), "warn");
  const error = new Error("offline");
  const read = createTemplateCatalog(async () => {
    throw error;
  });
  expect((await read()).length).toBeGreaterThan(0);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("catalog"), { error });
});

it("uses the same demo visibility for a downloaded catalog and the offline fallback", async () => {
  const demoBase = bundled.templates.find((t) => t.id === "morning-briefing")!;
  const withDemo = {
    ...bundled,
    templates: [...bundled.templates, { ...demoBase, id: "demo-thu-nghiem", demo: true }],
  };
  for (const includeDemo of [false, true]) {
    const rows = await createTemplateCatalog(async () => Response.json(withDemo), includeDemo)();
    expect(rows.some((t) => t.id === "demo-thu-nghiem")).toBe(includeDemo);
    const offline = await createTemplateCatalog(
      async () => new Response(null, { status: 503 }),
      includeDemo,
    )();
    expect(offline).toHaveLength(22);
    expect(offline.find((t) => t.id === "morning-briefing")?.routines[0]?.prompt).toContain(
      "@Ban tin",
    );
  }
});

function paidFixtureCatalog(id: string, plans: ("standard" | "pro")[] = ["standard", "pro"]) {
  const base = bundled.templates.find((t) => t.id === id)!;
  return {
    ...bundled,
    collections: bundled.collections.map((c) =>
      c.templates.includes(id)
        ? { ...c, templates: c.templates.filter((member) => member !== id) }
        : c,
    ),
    templates: bundled.templates.map((t) =>
      t.id === id
        ? {
            id: base.id,
            version: base.version,
            demo: false,
            category: base.category,
            name: base.name,
            description: base.description,
            summary: base.summary,
            apps: base.apps,
            sampleResult: base.sampleResult,
            firstTasks: base.firstTasks,
            changelog: base.changelog,
            access: { plans },
            skills: base.skills.map(({ name, description, requires }) => ({
              name,
              description,
              requires,
            })),
            routines: base.routines.map(({ name, requires }) => ({
              name,
              description: name,
              requires,
            })),
          }
        : t,
    ),
  };
}

it("reads private content only after a grant and degrades cleanly when private catalog file is missing or malformed", async () => {
  const paidBundled = paidFixtureCatalog("demo-doi-chieu");
  const catalog = parseTemplateCatalog(paidBundled, false);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  const listing = {
    ...templateCatalogListing(catalog, entry),
    premiumPlans: entry.access === "free" ? undefined : entry.access.plans,
  };
  await expect(readPremiumCatalogContent(listing, () => false, paidBundled)).rejects.toMatchObject({
    kind: "FORBIDDEN",
  });
  // Missing VNBOT_PRIVATE_CATALOG_FILE produces a clean ClientError("NOT_FOUND")
  vi.stubEnv("VNBOT_PRIVATE_CATALOG_FILE", "");
  await expect(readPremiumCatalogContent(listing, () => true, paidBundled)).rejects.toMatchObject({
    kind: "NOT_FOUND",
  });
  // A configured private catalog file that is missing or invalid must surface as a server error, not a caller 404.
  const dir = await mkdtemp(join(tmpdir(), "vnbot-private-bad-"));
  try {
    vi.stubEnv("VNBOT_PRIVATE_CATALOG_FILE", join(dir, "missing.json"));
    await expect(readPremiumCatalogContent(listing, () => true, paidBundled)).rejects.toMatchObject(
      { code: "ENOENT" },
    );
    const badJson = join(dir, "bad.json");
    await writeFile(badJson, "{not-json");
    vi.stubEnv("VNBOT_PRIVATE_CATALOG_FILE", badJson);
    await expect(readPremiumCatalogContent(listing, () => true, paidBundled)).rejects.toThrow(
      SyntaxError,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  vi.stubEnv(
    "VNBOT_PRIVATE_CATALOG_FILE",
    fileURLToPath(new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url)),
  );
  const installed = await readPremiumCatalogContent(listing, () => true, paidBundled);
  expect(installed.skills.map((s) => s.name)).toEqual([
    "Doi chieu",
    "Uoc tinh tiet kiem",
    "Soan thu thuong luong",
  ]);
});

it("reads the remote catalog ahead of the fallback", async () => {
  const catalog = parseTemplateCatalog(bundled, false);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  // A remote revision distinct from the fallback proves which catalog supplied the listing.
  entry.name = "Đối chiếu tài liệu mới";
  const app = await createTemplateCatalog(async () => Response.json(catalog), false)();
  expect(app.find((t) => t.id === entry.id)).toMatchObject({
    name: entry.name,
    sample: entry.sampleResult,
    collectionIds: ["demo-van-hanh"],
  });
});

it("keeps the bundled plan restriction when a v2 listing advertises broader access", async () => {
  const paidBundled = paidFixtureCatalog("demo-hien-dien-tim-kiem", ["pro"]);
  const catalog = parseTemplateCatalog(paidBundled, false);
  const entry = catalog.templates.find((item) => item.id === "demo-hien-dien-tim-kiem")!;
  await expect(
    readPremiumCatalogContent(
      { ...templateCatalogListing(catalog, entry), premiumPlans: ["standard", "pro"] },
      (candidate) => candidate.premiumPlans?.includes("standard") ?? false,
      paidBundled,
    ),
  ).rejects.toMatchObject({ kind: "FORBIDDEN" });
});

it("resolves an exact private version of a premium entry published only on v2", async () => {
  const paidBundled = paidFixtureCatalog("demo-doi-chieu");
  const catalog = parseTemplateCatalog(paidBundled, false);
  const entry = catalog.templates.find((item) => item.id === "demo-doi-chieu")!;
  const remote = {
    ...entry,
    id: "mau-moi-tu-xa",
    demo: false,
    version: 3,
    basicEdition: undefined,
  };
  const read = createTemplateCatalog(async () =>
    Response.json({ ...catalog, templates: [remote], collections: [], skillPacks: [] }),
  );
  const listing = (await read()).find((item) => item.id === remote.id)!;
  const rows = PrivateTemplateContentSchema.array().parse(
    JSON.parse(
      await readFile(
        new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url),
        "utf8",
      ),
    ),
  );
  const exact = rows.find((row) => row.id === entry.id && row.version === entry.version)!;
  const dir = await mkdtemp(join(tmpdir(), "vnbot-private-catalog-test-"));
  try {
    const file = join(dir, "content.json");
    await writeFile(file, JSON.stringify([{ ...exact, id: remote.id }]));
    vi.stubEnv("VNBOT_PRIVATE_CATALOG_FILE", file);
    await expect(
      readPremiumCatalogContent(listing, () => false, paidBundled),
    ).rejects.toMatchObject({ kind: "FORBIDDEN" });
    await expect(
      readPremiumCatalogContent(listing, () => true, paidBundled),
    ).resolves.toMatchObject({
      id: remote.id,
      version: remote.version,
      instructions: exact.instructions,
    });
    await expect(
      readPremiumCatalogContent({ ...listing, version: 4 }, () => true, paidBundled),
    ).rejects.toMatchObject({ kind: "NOT_FOUND" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("evaluates installation and update grants independently", async () => {
  const { contentAccess } = await import("@rakazo/db");
  const gift = { packageRef: "demo-doi-chieu", owns: true, updates: "none", updatesUntil: null };
  expect(contentAccess("free", ["standard"])).toMatchObject({ install: false, updates: false });
  expect(contentAccess("standard", ["standard"])).toMatchObject({ install: true, updates: true });
  expect(contentAccess("free", ["standard"], gift)).toMatchObject({
    install: true,
    updates: false,
  });
  expect(
    contentAccess("free", ["standard"], { ...gift, owns: false, updates: "forever" }),
  ).toMatchObject({ install: false, updates: true });
});

it("rejects malformed K4 metadata and never emits kept paid instructions verbatim on export", async () => {
  const { portableBotSnapshot } = await import("./portable-bot-snapshot.js");
  const baseBot = {
    id: "bot-k4",
    userId: "u-1",
    name: "Paid Bot",
    description: "Paid desc",
    instructions: "Old v1 paid instructions",
    color: "#2A92FE",
    avatarSet: "vnbot",
  };
  const corruptSnapshotPrisma = {
    bot: {
      findFirst: vi.fn(async () => ({
        ...baseBot,
        templateSnapshot: { id: "retired-template", version: 1 },
      })),
    },
    routine: { findMany: vi.fn(async () => []) },
    agentSkill: { findMany: vi.fn(async () => []) },
    capabilityInstall: { findFirst: vi.fn(async () => null) },
  } as never;
  await expect(
    portableBotSnapshot(
      corruptSnapshotPrisma,
      { userId: "u-1", spaceId: "s-1", email: "u@example.test", isDeploymentOwner: false },
      { botId: "bot-k4" },
    ),
  ).rejects.toMatchObject({ row: { table: "bots", column: "templateSnapshot" } });

  const oldTemplate = {
    id: "paid-template",
    version: 1,
    name: "Paid Bot",
    summary: "Paid summary",
    sample: "Paid sample",
    description: "Paid desc",
    instructions: "Old v1 paid instructions",
    skills: [],
    routines: [],
    apps: [],
  };
  const newTemplate = { ...oldTemplate, version: 2, instructions: "New v2 paid instructions" };
  const keptPaidPrisma = {
    bot: {
      findFirst: vi.fn(async () => ({
        ...baseBot,
        // After update with instructions: "keep", bot.templateSnapshot holds old instructions while
        // the installed official package holds v2 instructions.
        templateSnapshot: { ...newTemplate, instructions: oldTemplate.instructions },
      })),
    },
    routine: { findMany: vi.fn(async () => []) },
    agentSkill: { findMany: vi.fn(async () => []) },
    capabilityInstall: {
      findFirst: vi.fn(async () => ({
        id: "cap-1",
        version: "2",
        config: {
          template: newTemplate,
          reference: {
            kind: "official",
            ref: "paid-template",
            version: 2,
            access: { plans: ["pro"] },
          },
          skillRequirements: {},
          routineRequirements: {},
        },
      })),
    },
  } as never;
  const exported = await portableBotSnapshot(
    keptPaidPrisma,
    { userId: "u-1", spaceId: "s-1", email: "u@example.test", isDeploymentOwner: false },
    { botId: "bot-k4" },
  );
  expect(exported).toMatchObject({
    version: 2,
    officialInstructions: true,
    instructions: "",
  });
});
