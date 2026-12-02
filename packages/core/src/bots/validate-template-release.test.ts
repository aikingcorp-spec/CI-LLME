import { parseTemplateCatalog } from "@rakazo/contracts";
import { expect, it } from "vitest";
import bundled from "./catalog.vi.json" with { type: "json" };
import { catalogDependencyErrors } from "./validate-template-release.js";

it("checks registered dependencies of skills, routines and shared skill packs", () => {
  const catalog = parseTemplateCatalog(bundled, true);
  expect(catalogDependencyErrors(catalog)).toEqual([]);
  catalog.templates[0]!.routines[0]!.requires.apps = ["lich-la"];
  catalog.skillPacks[0]!.skills[0]!.requires.plugins = ["plugin-la"];
  catalog.templates[0]!.skills[0]!.requires = {
    computerKind: "may-la",
    modelCapabilities: ["model-la"],
  };
  const errors = catalogDependencyErrors(catalog).join("\n");
  for (const id of ["lich-la", "plugin-la", "may-la", "model-la"])
    expect(errors).toContain(`không có mã ${id}`);
});
