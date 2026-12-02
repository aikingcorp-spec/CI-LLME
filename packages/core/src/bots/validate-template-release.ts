import type { TemplateCatalog } from "@rakazo/contracts";
import dependencies from "./catalog-dependencies.json" with { type: "json" };

type Requirement = TemplateCatalog["skillPacks"][number]["skills"][number]["requires"];

/** Dependency ids reviewed for use in AIKING catalog releases. */
export function catalogDependencyErrors(catalog: TemplateCatalog): string[] {
  const errors = new Set<string>();
  function check(owner: string, kind: keyof Requirement, ids: readonly string[]) {
    const known: readonly string[] = dependencies[kind];
    for (const id of ids)
      if (!known.includes(id)) errors.add(`${owner}: không có mã ${id} trong danh mục ${kind}.`);
  }
  for (const row of [...catalog.templates, ...catalog.skillPacks]) {
    if ("apps" in row) check(row.id, "apps", row.apps);
    for (const item of [...row.skills, ...("routines" in row ? row.routines : [])]) {
      const r = item.requires;
      for (const kind of ["apps", "plugins", "modelCapabilities"] as const)
        check(row.id, kind, r[kind] ?? []);
      if (r.computerKind) check(row.id, "computerKind", [r.computerKind]);
    }
  }
  return [...errors];
}
