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
])("C01 uses Vietnamese free templates on %s", async (_, response) => {
  const items = await createTemplateCatalog(async () => response())();
  expect(items.map((item) => item.requiredPlan)).toEqual(["free", "free", "free", "free"]);
  expect(items[0]?.name).toBe("Bản tin buổi sáng");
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
  for (const includeDemo of [false, true]) {
    for (const response of [
      () => Response.json(bundled),
      () => new Response(null, { status: 503 }),
    ]) {
      const rows = await createTemplateCatalog(async () => response(), includeDemo)();
      expect(rows.some((t) => t.id === "demo-anh-bia")).toBe(includeDemo);
      expect(rows.find((t) => t.id === "morning-briefing")?.routines[0]?.prompt).toContain(
        "@Ban tin",
      );
    }
  }
});

it("reads private content only after a grant", async () => {
  vi.stubEnv("COMMERCE_DEMO", "1");
  const catalog = parseTemplateCatalog(bundled, true);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  const listing = {
    ...templateCatalogListing(catalog, entry),
    premiumPlans: entry.access === "free" ? undefined : entry.access.plans,
  };
  await expect(readPremiumCatalogContent(listing, () => false)).rejects.toMatchObject({
    kind: "FORBIDDEN",
  });
  vi.stubEnv(
    "VNBOT_PRIVATE_CATALOG_FILE",
    fileURLToPath(new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url)),
  );
  const installed = await readPremiumCatalogContent(listing, () => true);
  expect(installed.skills.map((s) => s.name)).toEqual([
    "Doi chieu",
    "Uoc tinh tiet kiem",
    "Soan thu thuong luong",
  ]);
});

it("reads the remote catalog ahead of the fallback", async () => {
  const catalog = parseTemplateCatalog(bundled, true);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  // A remote revision distinct from the fallback proves which catalog supplied the listing.
  entry.name = "Đối chiếu tài liệu mới";
  const app = await createTemplateCatalog(async () => Response.json(catalog), true)();
  expect(app.find((t) => t.id === entry.id)).toMatchObject({
    name: entry.name,
    sample: entry.sampleResult,
    skills: [],
    collectionIds: ["demo-van-hanh"],
  });
});

it("keeps the bundled plan restriction when a v2 listing advertises broader access", async () => {
  vi.stubEnv("COMMERCE_DEMO", "1");
  const catalog = parseTemplateCatalog(bundled, true);
  const entry = catalog.templates.find((item) => item.id === "demo-hien-dien-tim-kiem")!;
  await expect(
    readPremiumCatalogContent(
      { ...templateCatalogListing(catalog, entry), premiumPlans: ["standard", "pro"] },
      (candidate) => candidate.premiumPlans?.includes("standard") ?? false,
    ),
  ).rejects.toMatchObject({ kind: "FORBIDDEN" });
});

it("resolves an exact private version of a premium entry published only on v2", async () => {
  const catalog = parseTemplateCatalog(bundled, true);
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
    await expect(readPremiumCatalogContent(listing, () => false)).rejects.toMatchObject({
      kind: "FORBIDDEN",
    });
    await expect(readPremiumCatalogContent(listing, () => true)).resolves.toMatchObject({
      id: remote.id,
      version: remote.version,
      instructions: exact.instructions,
    });
    await expect(
      readPremiumCatalogContent({ ...listing, version: 4 }, () => true),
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
