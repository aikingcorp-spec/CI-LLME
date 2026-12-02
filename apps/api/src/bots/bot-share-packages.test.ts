import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Actor, BotShareSnapshot } from "@rakazo/contracts";
import { PrivateTemplateContentSchema, parseTemplateCatalog } from "@rakazo/contracts";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import { catalogEntryAccess, createDb } from "@rakazo/db";
import { afterAll, expect, it, vi } from "vitest";
import { previewSharedBotFile } from "./bot-shares.js";
import { templatePermissions } from "./bot-templates.js";

vi.mock(import("./bot-templates.js"), async (load) => ({
  ...(await load()),
  templatePermissions: vi.fn(),
}));

const db = createDb("postgresql://fixture@127.0.0.1:1/unused");
afterAll(async () => {
  await db.prisma.$disconnect();
  await db.pool.end();
});

const actor: Actor = {
  spaceId: "space-owner",
  userId: "user-owner",
  email: "owner@example.test",
  isDeploymentOwner: false,
};
const fixture = fileURLToPath(
  new URL("../../../../docs/examples/kho-bot/demo-content.json", import.meta.url),
);

it("restores a reference-only file at the exact version owned by its Organization", async () => {
  const release = parseTemplateCatalog(bundled, true);
  const template = release.templates.find((entry) => entry.id === "demo-doi-chieu")!;
  const historical = PrivateTemplateContentSchema.array()
    .parse(JSON.parse(readFileSync(fixture, "utf8")))
    .find((row) => row.id === template.id && row.version === 1)!;
  vi.stubEnv("COMMERCE_DEMO", "1");
  vi.stubEnv("VNBOT_PRIVATE_CATALOG_FILE", fixture);
  vi.stubEnv("VNBOT_BOT_CATALOG_URL", "https://catalog.invalid/k4-backup");
  vi.stubGlobal("fetch", async () => Response.json(bundled));
  vi.mocked(templatePermissions).mockImplementation(async (_prisma, destination) =>
    Object.assign(
      (entry: Parameters<Awaited<ReturnType<typeof templatePermissions>>>[0], version?: number) =>
        catalogEntryAccess(
          entry,
          "free",
          new Map(),
          destination.spaceId === actor.spaceId ? new Set([historical.version]) : undefined,
          version,
        ),
      { installedVersion: async () => null },
    ),
  );

  const snapshot: BotShareSnapshot = {
    version: 2,
    name: template.name,
    description: template.description,
    color: "#2A92FE",
    avatarSet: "vnbot",
    instructions: "",
    skills: [],
    routines: [],
    officialInstructions: true,
    official: {
      kind: "official",
      ref: template.id,
      version: historical.version,
      access: { plans: ["standard", "pro"] },
    },
  };
  const own = await previewSharedBotFile(db.prisma, actor, snapshot, true);
  expect(own.instructions).toBe(historical.instructions);
  expect(own.needs).toBeUndefined();
  const other = await previewSharedBotFile(
    db.prisma,
    { ...actor, spaceId: "different-organization" },
    snapshot,
    true,
  );
  expect(other.instructions).toBe("");
  expect(other.needs).toBeDefined();
  const newer = await previewSharedBotFile(
    db.prisma,
    actor,
    { ...snapshot, official: { ...snapshot.official!, version: template.version } },
    true,
  );
  expect(newer.instructions).toBe("");
  expect(newer.needs).toBeDefined();
});
