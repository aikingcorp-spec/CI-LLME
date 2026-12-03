import * as z from "zod";
import {
  BotTemplateSchema,
  CatalogSetupKnowledgeSchema,
  CatalogTemplateSchema,
  LegacyTemplateCatalogSchema,
} from "./bot-template.js";

const fields = BotTemplateSchema.shape;
const slug = fields.id;
const text = z.string().trim().min(1).max(2000);
export const CatalogRequirementsSchema = z.strictObject({
  apps: z.array(slug).optional(),
  plugins: z.array(slug).optional(),
  modelCapabilities: z.array(slug).optional(),
  computerKind: slug.optional(),
});
const requires = CatalogRequirementsSchema;
const skill = fields.skills.element.extend({ requires });
const routine = fields.routines.element.extend({ requires });
const previewSkill = skill.omit({ body: true });
const previewRoutine = routine.pick({ name: true, requires: true }).extend({ description: text });
const changelog = z.record(z.string().regex(/^[1-9]\d*$/), text);
const base = BotTemplateSchema.pick({
  id: true,
  version: true,
  name: true,
  description: true,
  summary: true,
  apps: true,
}).extend({
  category: CatalogTemplateSchema.shape.category,
  demo: z.boolean(),
  sampleResult: fields.sample,
  accessLabel: text.optional(), // Derived when publishing or reading a catalog.
  firstTasks: z.array(text).min(2).max(3),
  setupKnowledge: CatalogSetupKnowledgeSchema.optional(),
  setup: z.array(text).max(5).optional(),
  learn: z.url({ protocol: /^https$/ }).optional(),
  changelog,
});
const free = base.extend({
  access: z.literal("free"),
  instructions: fields.instructions,
  skills: z.array(skill).max(5),
  routines: z.array(routine).max(5),
});
const premium = base.extend({
  access: z.strictObject({ plans: z.array(z.enum(["standard", "pro"])).min(1) }),
  basicEdition: slug.optional(),
  skills: z.array(previewSkill).max(5),
  routines: z.array(previewRoutine).max(5),
});
const collection = z.strictObject({
  version: fields.version,
  changelog,
  id: slug,
  name: text,
  demo: z.boolean(),
  templates: z.array(slug).min(1),
  skillPacks: z.array(slug),
});
const pack = z.strictObject({
  changelog,
  id: slug,
  version: fields.version,
  demo: z.boolean(),
  skills: z.array(skill).min(1).max(5),
});
const v2 = z.strictObject({
  version: z.literal(2),
  collections: z.array(collection),
  skillPacks: z.array(pack),
  templates: z.array(z.union([free, premium])).max(128),
});
export type TemplateCatalog = z.infer<typeof v2>;
export type CatalogEntry = TemplateCatalog["templates"][number];

function upgrade(old: z.infer<typeof LegacyTemplateCatalogSchema>): TemplateCatalog {
  return {
    version: 2,
    collections: [],
    skillPacks: [],
    templates: old.templates.map(
      ({ requiredPlan, sample, instructions, skills, routines, ...rest }) => {
        const meta = {
          ...rest,
          demo: false,
          sampleResult: sample,
          firstTasks: [rest.summary, "Cho tôi xem một ví dụ."],
          changelog: { [rest.version]: "Bản từ Kho bot trước đây." },
        };
        const requires = { apps: rest.apps };
        if (requiredPlan === "free")
          return {
            ...meta,
            access: "free",
            instructions,
            skills: skills.map((s) => ({ ...s, requires })),
            routines: routines.map((r) => ({ ...r, requires })),
          };
        return {
          ...meta,
          access: { plans: requiredPlan === "standard" ? ["standard", "pro"] : ["pro"] },
          skills: skills.map(({ name, description }) => ({ name, description, requires })),
          routines: routines.map(({ name }) => ({ name, description: name, requires })),
        };
      },
    ),
  };
}

export const TemplateCatalogSchema = z
  .union([v2, LegacyTemplateCatalogSchema.transform(upgrade)])
  .superRefine((catalog, ctx) => {
    const error = (message: string) => ctx.addIssue({ code: "custom", message });
    if (/rakazo/i.test(JSON.stringify(catalog))) error("Nội dung Kho bot chứa tên thương hiệu cũ.");
    for (const rows of [catalog.collections, catalog.templates, catalog.skillPacks]) {
      for (const row of rows)
        if (!row.changelog[row.version])
          error(`${row.id}: thiếu changelog cho bản ${row.version}.`);
      if (new Set(rows.map((row) => row.id)).size !== rows.length)
        error("Mã trong Kho bot bị trùng.");
    }
    for (const t of catalog.templates) {
      if (
        "basicEdition" in t &&
        !catalog.templates.some(
          (b) => b.id === t.basicEdition && b.access === "free" && (t.demo || !b.demo),
        )
      )
        error(`${t.id}: bản cơ bản phải là Mẫu bot miễn phí.`);
    }
    for (const c of catalog.collections) {
      for (const id of c.templates) {
        const t = catalog.templates.find((entry) => entry.id === id);
        if (t && t.access !== "free" && (!t.basicEdition || !c.templates.includes(t.basicEdition)))
          error(`${c.id}: thiếu bản cơ bản miễn phí trong cùng Bộ bot.`);
      }
      if (
        c.templates.some(
          (id) => !catalog.templates.some((t) => t.id === id && (c.demo || !t.demo)),
        ) ||
        c.skillPacks.some(
          (id) => !catalog.skillPacks.some((p) => p.id === id && (c.demo || !p.demo)),
        )
      )
        error(`${c.id}: không tìm thấy Mẫu bot hoặc gói skill tương ứng.`);
    }
    for (const t of catalog.templates) {
      const skills = [...t.skills, ...sharedCatalogSkills(catalog, t.id)];
      if (
        new Set([...t.apps, ...[...skills, ...t.routines].flatMap((s) => s.requires.apps ?? [])])
          .size > 6
      )
        error(`${t.id}: quá 6 ứng dụng kết nối.`);
      const names = skills.map((s) => s.name.toLowerCase());
      if (new Set(names).size !== names.length || skills.length > 5)
        error(`${t.id}: tên skill trùng hoặc quá 5 skill.`);
      for (const line of [t, ...skills]
        .flatMap((row) => Object.values(row).filter((s): s is string => typeof s === "string"))
        .concat(
          t.firstTasks,
          t.routines.map((r) => ("prompt" in r ? r.prompt : r.description)),
        )) {
        for (const match of line.matchAll(/(?<![\w@])@(?=[A-Za-z])/g)) {
          const tail = line.slice(match.index + 1).toLowerCase();
          if (!names.some((n) => tail.startsWith(n) && !/[\w-]/.test(tail[n.length] ?? "")))
            error(`${t.id}: không tìm thấy skill @${tail.split(/[^\w-]/)[0]}.`);
        }
      }
    }
  });

export function sharedCatalogSkills(catalog: TemplateCatalog, id: string) {
  const refs = new Set(
    catalog.collections.filter((c) => c.templates.includes(id)).flatMap((c) => c.skillPacks),
  );
  return catalog.skillPacks.filter((p) => refs.has(p.id)).flatMap((p) => p.skills);
}

function catalogAccessLabel(access: CatalogEntry["access"]): string {
  if (access === "free") return "Miễn phí";
  const labels = [];
  if (access.plans.includes("standard")) labels.push("Starter");
  if (access.plans.includes("pro")) labels.push("Team");
  return `Đặc quyền gói ${labels.join(", ")}`;
}

/** Public wire format, also used for the bundled offline catalog. */
export function parseTemplateCatalog(data: unknown, includeDemo = false) {
  const catalog = TemplateCatalogSchema.parse(data);
  const visible = (item: { demo: boolean }) => includeDemo || !item.demo;
  return {
    ...catalog,
    templates: catalog.templates
      .filter(visible)
      .map((t) => ({ ...t, accessLabel: catalogAccessLabel(t.access) })),
    collections: catalog.collections.filter(visible),
    skillPacks: catalog.skillPacks.filter(visible),
  };
}

/** Project onto the original install/list RPC contract, keeping v2 metadata out of saved snapshots. */
export function templateCatalogListing(catalog: TemplateCatalog, t: CatalogEntry) {
  const { id, version, name, summary, description, category, apps, sampleResult: sample } = t;
  const shared = sharedCatalogSkills(catalog, id);
  const requiredApps = [
    ...new Set([
      ...apps,
      ...[...shared, ...t.skills, ...t.routines].flatMap((item) => item.requires.apps ?? []),
    ]),
  ];
  const common = { id, version, name, summary, description, category, apps: requiredApps, sample };
  if (t.access === "free")
    return {
      ...common,
      requiredPlan: t.access,
      instructions: t.instructions,
      skills: [...shared, ...t.skills].map(({ requires, ...s }) => s),
      routines: t.routines.map(({ requires, ...r }) => r),
    };
  return {
    ...common,
    requiredPlan: t.access.plans.includes("standard") ? ("standard" as const) : ("pro" as const),
    instructions: description || summary,
    skills: [],
    routines: [],
  };
}

/** Display fields for the public detail modal. Pick every field, including nested items. */
export function publicCatalogPackages(
  catalog: TemplateCatalog,
  skillLabel: (name: string) => string,
  avatarFor: (id: string) => {
    avatarSet: "vnbot";
    shape: string;
    body: string;
    color: string;
    imagePath: string;
  },
) {
  return {
    version: 1 as const,
    collections: catalog.collections.map(({ id, name, version, templates }) => ({
      id,
      name,
      version,
      templates,
    })),
    templates: catalog.templates.map((t) => {
      const skills = [...sharedCatalogSkills(catalog, t.id), ...t.skills].map(
        ({ name, description, requires }) => ({
          name,
          displayName: skillLabel(name),
          description,
          requires,
        }),
      );
      const routines = t.routines.map((r) => ({
        name: r.name,
        description: "description" in r ? r.description : r.name,
        requires: r.requires,
        paused: true as const,
        ...("crons" in r ? { crons: r.crons } : {}),
      }));
      return {
        id: t.id,
        version: t.version,
        demo: t.demo,
        name: t.name,
        summary: t.summary,
        description: t.description,
        publisher: "AIKING",
        category: t.category,
        avatar: avatarFor(t.id),
        collectionIds: catalog.collections
          .filter((c) => c.templates.includes(t.id))
          .map((c) => c.id),
        setup: t.setup ?? [],
        setupKnowledge: t.setupKnowledge ?? [],
        firstTasks: t.firstTasks,
        sampleResult: t.sampleResult,
        access: t.access,
        accessLabel: catalogAccessLabel(t.access),
        ...("basicEdition" in t ? { basicEdition: t.basicEdition } : {}),
        skills,
        routines,
        integrations: [
          ...new Set([
            ...t.apps,
            ...[...skills, ...routines].flatMap((item) => item.requires.apps ?? []),
          ]),
        ],
        detailPath: "/kho-bot/" + t.id + "/",
        addPath: "/app?templates=" + t.id,
      };
    }),
  };
}
export type PublicCatalogPackages = ReturnType<typeof publicCatalogPackages>;

export const OfficialPackageRefSchema = z.strictObject({
  kind: z.literal("official"),
  ref: slug,
  version: fields.version,
  access: z.union([
    z.literal("free"),
    z.strictObject({ plans: z.array(z.enum(["standard", "pro"])).min(1) }),
  ]),
});
export const OfficialPackageSchema = z.strictObject({
  reference: OfficialPackageRefSchema,
  template: BotTemplateSchema,
  skillRequirements: z.record(z.string(), CatalogRequirementsSchema),
  routineRequirements: z.record(z.string(), CatalogRequirementsSchema),
});
export type OfficialPackage = z.infer<typeof OfficialPackageSchema>;
export type OfficialPackageRef = z.infer<typeof OfficialPackageRefSchema>;
