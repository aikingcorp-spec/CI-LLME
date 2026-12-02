import { readFileSync } from "node:fs";
import type { PublicCatalogPackages } from "@rakazo/contracts";
import { PrivateTemplateContentSchema, parseTemplateCatalog } from "@rakazo/contracts";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import { expect, it, vi } from "vitest";
import { GET as avatarAsset } from "./pages/kho-bot/avatars/[id].svg.js";
import { GET } from "./pages/kho-bot/catalog.json.js";
import { GET as releaseFeed } from "./pages/kho-bot/catalog-v2.json.js";
import { GET as packagesFeed } from "./pages/kho-bot/packages.json.js";

const examples = new URL("../../../docs/examples/kho-bot/", import.meta.url);
const demoV1: unknown = JSON.parse(readFileSync(new URL("demo-v1.json", examples), "utf8"));
const privateContent = PrivateTemplateContentSchema.array().parse(
  JSON.parse(readFileSync(new URL("demo-content.json", examples), "utf8")),
);

it("publishes descriptions only, including when the staging catalog is enabled", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  const production = await GET().text();
  expect(production).not.toContain("demo-");
  vi.stubEnv("COMMERCE_DEMO", "1");
  const output = await GET().text();
  const catalog = parseTemplateCatalog(JSON.parse(output), true);
  expect(catalog.collections).toHaveLength(7);
  expect(catalog.templates.filter((t) => t.demo)).toHaveLength(32);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  expect(entry).toHaveProperty("basicEdition", "demo-doc-nguon");
  for (const row of privateContent) {
    expect(output).not.toContain(row.instructions);
    for (const skill of row.skills) {
      for (const instruction of skill.body.split(". ")) expect(output).not.toContain(instruction);
    }
  }
});

it("keeps stable collection and template ids across the two demo releases", () => {
  const first = parseTemplateCatalog(demoV1, true);
  const latest = parseTemplateCatalog(bundled, true);
  expect(first.collections.map((c) => c.name)).toEqual([
    "Nghiên cứu",
    "Sáng tạo nội dung",
    "Văn phòng",
  ]);
  for (const collection of first.collections) {
    expect(collection.version).toBe(1);
    expect(latest.collections.find((c) => c.id === collection.id)).toMatchObject({
      version: 4,
      templates: expect.arrayContaining(collection.templates),
    });
  }
  for (const t of first.templates) {
    expect(t.version).toBe(1);
    const next = latest.templates.find((item) => item.id === t.id)!;
    expect(next).toMatchObject({ version: 3, demo: true });
    expect(next.changelog[2]).toBeTruthy();
    if (t.access === "free" && next.access === "free")
      expect(next.skills[0]!.body).not.toBe(t.skills[0]!.body);
  }
});

it("uses the website discovery feed for the app's install listing", async () => {
  vi.stubEnv("COMMERCE_DEMO", "1");
  const wire = await releaseFeed().json();
  const catalog = parseTemplateCatalog(wire, true);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  expect(wire.templates).toContainEqual(
    expect.objectContaining({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      accessLabel: "Đặc quyền gói Starter, Team",
      sampleResult: entry.sampleResult,
      firstTasks: entry.firstTasks,
      skills: entry.skills,
    }),
  );
  expect(catalog.collections.find((c) => c.name === "Nghiên cứu")?.templates).toContain(entry.id);
  expect(
    catalog.templates.find((t) => t.id === "demo-anh-bia")?.skills[0]?.requires.modelCapabilities,
  ).toContain("image-generation");
});

it("publishes reviewed setup for 32 roles and no executable or account data in modal metadata", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  expect((await packagesFeed().json()).templates).toHaveLength(4);
  vi.stubEnv("COMMERCE_DEMO", "1");
  const feed = (await packagesFeed().json()) as PublicCatalogPackages;
  const librarian = feed.templates.find((entry) => entry.id === "demo-doc-nguon");
  expect(librarian?.skills).toContainEqual(
    expect.objectContaining({ name: "Lap chi muc tai lieu", displayName: "Lập chỉ mục tài liệu" }),
  );
  const demos = feed.templates.filter((t) => t.demo);
  expect(demos).toHaveLength(32);
  expect(new Set(demos.map((t) => t.category)).size).toBe(7);
  expect(new Set(demos.map((t) => t.avatar.shape)).size).toBe(5);
  for (const t of demos) {
    expect(t.addPath).toBe("/app?templates=" + t.id);
    expect(t.detailPath).toBe("/kho-bot/" + t.id + "/");
    expect(t.setup.length).toBeGreaterThan(0);
    expect(t.setupKnowledge.length).toBeGreaterThan(0);
    expect(t.skills.length).toBeGreaterThanOrEqual(3);
    expect(t.routines.every((r) => r.paused)).toBe(true);
    expect(t.avatar.imagePath).toBe(`/kho-bot/avatars/${t.id}.svg`);
    expect(await avatarAsset({ params: { id: t.id } }).text()).toContain(t.avatar.body);
    for (const s of t.skills)
      expect(Object.keys(s).sort()).toEqual(["description", "displayName", "name", "requires"]);
    expect(t).not.toHaveProperty("instructions");
    for (const r of t.routines) expect(r).not.toHaveProperty("prompt");
  }
  const serialized = JSON.stringify(feed);
  for (const row of privateContent) {
    expect(serialized).not.toContain(row.instructions);
    for (const skill of row.skills) expect(serialized).not.toContain(skill.body);
    for (const routine of row.routines) expect(serialized).not.toContain(routine.prompt);
  }
});
