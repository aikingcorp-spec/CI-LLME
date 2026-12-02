import { readFileSync } from "node:fs";
import type { PublicCatalogPackages } from "@rakazo/contracts";
import {
  LegacyTemplateCatalogSchema,
  PrivateTemplateContentSchema,
  parseTemplateCatalog,
} from "@rakazo/contracts";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import { afterEach, expect, it, vi } from "vitest";
import { GET as avatarAsset } from "./pages/kho-bot/avatars/[id].svg.js";
import { GET } from "./pages/kho-bot/catalog.json.js";
import { GET as releaseFeed } from "./pages/kho-bot/catalog-v2.json.js";
import { GET as packagesFeed } from "./pages/kho-bot/packages.json.js";

afterEach(() => vi.unstubAllEnvs());

const examples = new URL("../../../docs/examples/kho-bot/", import.meta.url);
const demoV1: unknown = JSON.parse(readFileSync(new URL("demo-v1.json", examples), "utf8"));
const privateContent = PrivateTemplateContentSchema.array().parse(
  JSON.parse(readFileSync(new URL("demo-content.json", examples), "utf8")),
);

it("keeps /kho-bot/catalog.json v1-compatible and publishes all 22 free Vietnamese bots on v1 and v2", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  const productionV1 = await GET().text();
  const parsedV1 = LegacyTemplateCatalogSchema.parse(JSON.parse(productionV1));
  expect(parsedV1.version).toBe(1);
  expect(parsedV1.templates).toHaveLength(22);
  expect(parsedV1.templates.slice(0, 4).map((t) => t.id)).toEqual([
    "morning-briefing",
    "inbox-triage",
    "pr-reviewer",
    "topic-watch",
  ]);
  expect(parsedV1.templates.every((t) => t.requiredPlan === "free")).toBe(true);
  expect(parsedV1.templates.some((t) => t.id === "demo-doi-chieu")).toBe(true);

  const output = await releaseFeed().text();
  const catalog = parseTemplateCatalog(JSON.parse(output), false);
  expect(catalog.collections).toHaveLength(6);
  expect(catalog.templates).toHaveLength(22);
  expect(catalog.templates.every((t) => t.access === "free" && !t.demo)).toBe(true);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  expect(entry.access).toBe("free");
  if (entry.access === "free") expect(entry.instructions.length).toBeGreaterThan(0);
  expect(entry.skills.length).toBeGreaterThanOrEqual(3);
});

it("keeps stable collection and template ids across releases", () => {
  const first = parseTemplateCatalog(demoV1, true);
  const latest = parseTemplateCatalog(bundled, false);
  expect(first.collections.map((c) => c.name)).toEqual(latest.collections.map((c) => c.name));
  for (const collection of first.collections) {
    expect(collection.version).toBe(1);
    expect(latest.collections.find((c) => c.id === collection.id)).toMatchObject({
      version: 2,
      templates: expect.arrayContaining(collection.templates),
    });
  }
  for (const t of first.templates.filter((item) => item.demo)) {
    expect(t.version).toBe(1);
    const next = latest.templates.find((item) => item.id === t.id)!;
    expect(next).toMatchObject({
      version: t.id === "demo-doi-chieu" ? 3 : 2,
      access: "free",
      demo: false,
    });
    expect(next.changelog[next.version]).toBeTruthy();
    if (t.access === "free" && next.access === "free")
      expect(next.routines[0]?.prompt).not.toBe(t.routines[0]?.prompt);
  }
});

it("uses the website discovery feed for the app's install listing", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  const wire = await releaseFeed().json();
  const catalog = parseTemplateCatalog(wire, false);
  const entry = catalog.templates.find((t) => t.id === "demo-doi-chieu")!;
  expect(wire.templates).toContainEqual(
    expect.objectContaining({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      access: "free",
      sampleResult: entry.sampleResult,
      firstTasks: entry.firstTasks,
      skills: entry.skills,
    }),
  );
  expect(catalog.collections.find((c) => c.name === "Vận hành")?.templates).toContain(entry.id);
  expect(catalog.templates.find((t) => t.id === "demo-anh-bia")?.apps).toContain("figma");
});

it("publishes reviewed setup for 18 roles and no executable or account data in modal metadata", async () => {
  vi.stubEnv("COMMERCE_DEMO", "0");
  const feed = (await packagesFeed().json()) as PublicCatalogPackages;
  expect(feed.templates).toHaveLength(22);
  const librarian = feed.templates.find((entry) => entry.id === "demo-doc-nguon");
  expect(librarian?.skills).toContainEqual(
    expect.objectContaining({ name: "Doc nguon", displayName: "Đọc nguồn tin" }),
  );
  const roles = feed.templates.filter((t) => t.id.startsWith("demo-"));
  expect(roles).toHaveLength(18);
  expect(new Set(roles.map((t) => t.category)).size).toBe(6);
  expect(new Set(roles.map((t) => t.avatar.shape)).size).toBe(5);
  for (const t of roles) {
    expect(t.addPath).toBe(`/app?templates=${t.id}`);
    expect(t.detailPath).toBe(`/kho-bot/${t.id}/`);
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
