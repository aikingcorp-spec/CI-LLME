import { describe, expect, it } from "vitest";
import { catalogEntryAccess } from "./content-access.js";

const entry = {
  id: "official",
  version: 3,
  requiredPlan: "pro" as const,
  collectionIds: ["collection-id"],
};
const now = new Date("2026-12-02T00:00:00Z");

describe("catalog ownership", () => {
  it("restores exact installed and recorded versions without opening new versions", () => {
    const versions = new Set([1, 2]);
    const gifts = new Map();
    for (const version of [1, 2, 3]) {
      expect(catalogEntryAccess(entry, "free", gifts, versions, version, now)).toMatchObject({
        ownedVersion: version < 3 ? version : null,
        install: false,
        updates: false,
      });
    }
    expect(catalogEntryAccess(entry, "free", new Map(), undefined, 2, now).ownedVersion).toBeNull();
  });

  it.each(["collection-id", "collection:collection-id", "official"])(
    "matches ownership from %s",
    (packageRef) => {
      const gifts = new Map([
        [packageRef, { packageRef, owns: true, updates: "none", updatesUntil: null }],
      ]);
      expect(catalogEntryAccess(entry, "free", gifts, undefined)).toMatchObject({
        ownedVersion: 3,
        install: true,
        updates: false,
      });
      expect(catalogEntryAccess(entry, "free", gifts, undefined, 2).ownedVersion).toBeNull();
      expect(catalogEntryAccess(entry, "free", gifts, new Set([2]), 3)).toMatchObject({
        ownedVersion: null,
        install: false,
        updates: false,
      });
    },
  );

  it("keeps update terms independent of ownership and installation", () => {
    const packageRef = "collection:collection-id";
    for (const [updates, updatesUntil, plan, expected] of [
      ["forever", null, "free", true],
      ["while-plan", null, "free", false],
      ["while-plan", null, "standard", true],
      ["until", new Date("2026-12-03"), "free", true],
      ["until", now, "free", false],
    ] as const) {
      const gift = { packageRef, owns: false, updates, updatesUntil };
      expect(
        catalogEntryAccess(entry, plan, new Map([[packageRef, gift]]), undefined, 3, now),
      ).toMatchObject({ ownedVersion: null, install: false, updates: expected });
    }
  });
});
