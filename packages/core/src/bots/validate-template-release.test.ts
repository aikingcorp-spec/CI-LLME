import { parseTemplateCatalog } from "@rakazo/contracts";
import { expect, it } from "vitest";
import bundled from "./catalog.vi.json" with { type: "json" };
import dependencies from "./catalog-dependencies.json" with { type: "json" };
import { catalogDependencyErrors } from "./validate-template-release.js";

it("checks registered dependencies of skills, routines and shared skill packs", () => {
  const catalog = parseTemplateCatalog(bundled, true);
  expect(catalogDependencyErrors(catalog)).toEqual([]);
  catalog.templates[0]!.routines[0]!.requires.apps = ["lich-la"];
  const shared = catalog.templates[0]!.skills[0]!;
  catalog.skillPacks.push({
    id: "test-pack",
    version: 1,
    demo: true,
    changelog: { 1: "Test fixture" },
    skills: [{ ...shared, body: "Test fixture", requires: { plugins: ["plugin-la"] } }],
  });
  catalog.templates[0]!.skills[0]!.requires = {
    computerKind: "may-la",
    modelCapabilities: ["model-la"],
  };
  const errors = catalogDependencyErrors(catalog).join("\n");
  for (const id of ["lich-la", "plugin-la", "may-la", "model-la"])
    expect(errors).toContain(`không có mã ${id}`);
});

it("keeps the 18 audited roles usable without required apps or plugins", () => {
  const catalog = parseTemplateCatalog(bundled, true);
  const roles = catalog.templates.filter((row) => row.demo);
  const audit = dependencies.demoAudit.roles;
  expect(audit.map((row) => row.sourceRole)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
  expect(new Set(audit.map((row) => row.id))).toEqual(new Set(roles.map((row) => row.id)));
  for (const role of roles) {
    const review = audit.find((row) => row.id === role.id);
    const tier =
      role.access === "free" ? "free" : role.access.plans.includes("standard") ? "standard" : "pro";
    expect(review).toMatchObject({ tier, optionalApps: role.apps });
    for (const step of [...role.skills, ...role.routines]) expect(step.requires).toEqual({});
  }
  for (const tier of ["free", "standard", "pro"]) {
    expect(audit.filter((row) => row.tier === tier)).toHaveLength(6);
  }
});
