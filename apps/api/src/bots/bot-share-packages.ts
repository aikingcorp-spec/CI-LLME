import { createHash } from "node:crypto";
import type { Actor, BotShareSnapshot, OfficialPackageRef } from "@rakazo/contracts";
import { BotTemplateSchema, parseTemplateCatalog } from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import { ClientError, renameRoutineSkillMentions } from "@rakazo/core";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import type { Prisma, PrismaClient } from "@rakazo/db";
import { availableInSpace, runAsSystemInTransaction } from "@rakazo/db";
import {
  installOfficialPackage,
  officialPackageReference,
  templatePermissions,
} from "./bot-templates.js";
import { readPremiumCatalogContent } from "./premium-catalog-content.js";
import type { ServerCatalogTemplate } from "./template-catalog.js";
import { readTemplateCatalog } from "./template-catalog.js";

// A recipient can match an installed source without exposing a private repository URL.
export function pluginSourceRef(source: string) {
  return createHash("sha256").update(source).digest("hex");
}

export function portableSkillNames(
  defaults: readonly { name: string }[],
  copies: readonly { name: string }[],
) {
  return new Map<string, string>(
    defaults.map(({ name }) => {
      const lower = name.toLowerCase();
      const exact = copies.find((copy) => copy.name.toLowerCase() === lower);
      const renamed =
        exact ??
        copies.find(
          (copy) =>
            copy.name.toLowerCase().startsWith(`${lower}-`) &&
            /^\d+$/.test(copy.name.slice(name.length + 1)),
        );
      return [name, renamed?.name ?? name];
    }),
  );
}

export async function resolveSharePackages(
  prisma: PrismaClient,
  actor: Actor,
  raw: BotShareSnapshot,
  billingEnabled: boolean,
) {
  const needs = new Set<string>();
  const linkedPluginSkills: string[] = [];
  const officialRoutines = new Map<string, string>();
  let pack: ServerCatalogTemplate | undefined;
  let snapshot = raw;
  if (
    raw.version === 2 &&
    (raw.official || raw.plugins?.length || raw.skills.some((s) => s.basedOn))
  ) {
    const permissions = await templatePermissions(prisma, actor, billingEnabled);
    const catalog = await readTemplateCatalog();
    const release = parseTemplateCatalog(bundled, commerceDemoEnabled());
    function access(ref: OfficialPackageRef) {
      const entry = catalog.find((t) => t.id === ref.ref);
      const shipped = release.templates.find((t) => t.id === ref.ref);
      const base = entry ?? {
        id: ref.ref,
        version: 0,
        requiredPlan: "free" as const,
      };
      const grant = permissions(base, ref.version);
      const owned = grant.ownedVersion === ref.version;
      const plans = shipped && shipped.access !== "free" ? shipped.access.plans : undefined;
      const allowed =
        entry &&
        entry.version === ref.version &&
        grant.install &&
        (grant.reason !== "gift" || !grant.hasOwnedVersion || grant.updates) &&
        (!plans || permissions({ ...entry, premiumPlans: plans }).install) &&
        (ref.access === "free" ||
          permissions({ ...entry, premiumPlans: ref.access.plans }).install);
      if (!owned && !allowed) {
        needs.add(
          entry?.version === ref.version
            ? `${entry.name} (${entry.requiredPlan === "pro" ? "Có trong gói Team" : "Có trong gói Starter"})`
            : `Chưa có bản ${ref.version} của ${entry?.name ?? ref.ref}.`,
        );
        return null;
      }
      return { entry, owned, plans };
    }
    if (raw.official) {
      const ref = raw.official;
      const grant = access(ref);
      if (grant) {
        const { entry, owned, plans } = grant;
        const installed = owned ? await permissions.installedVersion(ref.ref, ref.version) : null;
        if (installed) {
          pack = {
            ...installed.template,
            category: entry?.category ?? "Công việc",
            requiredPlan:
              installed.reference.access === "free"
                ? "free"
                : installed.reference.access.plans.includes("standard")
                  ? "standard"
                  : "pro",
            premiumPlans:
              installed.reference.access === "free" ? undefined : installed.reference.access.plans,
            packageRequirements: installed,
          };
        } else if (entry?.version === ref.version || owned) {
          const premiumPlans =
            entry?.premiumPlans ?? plans ?? (ref.access === "free" ? undefined : ref.access.plans);
          if (!premiumPlans && entry?.version === ref.version) {
            pack = entry;
          } else {
            const listing: ServerCatalogTemplate = entry ?? {
              id: ref.ref,
              version: ref.version,
              name: raw.name,
              description: raw.description,
              summary: (raw.description.trim() || raw.name).slice(0, 120),
              sample: raw.name,
              category: "Công việc",
              requiredPlan: "pro",
              apps: [],
              instructions: "",
              skills: [],
              routines: [],
            };
            try {
              pack = await readPremiumCatalogContent(
                {
                  ...listing,
                  version: ref.version,
                  premiumPlans: premiumPlans ?? ["pro"],
                  ...(listing.version !== ref.version && { packageRequirements: undefined }),
                },
                (candidate) => owned || permissions(candidate).install,
              );
            } catch (error) {
              if (
                !(error instanceof ClientError && ["NOT_FOUND", "FORBIDDEN"].includes(error.kind))
              )
                throw error;
            }
          }
        }
        if (!pack) needs.add(`Chưa có bản ${ref.version} của ${entry?.name ?? ref.ref}.`);
      }
    }
    const skills = raw.skills.flatMap((skill) => {
      if (!skill.basedOn) return [skill];
      const grant = access(skill.basedOn);
      if (!grant) return [];
      const { entry, plans } = grant;
      const reference = entry
        ? officialPackageReference({ ...entry, premiumPlans: plans ?? entry.premiumPlans })
        : skill.basedOn;
      const ref = { ...reference, version: skill.basedOn.version };
      return [{ ...skill, basedOn: ref }];
    });
    const aliases = portableSkillNames(pack?.skills ?? [], skills);
    if (pack && !aliases.has(pack.name)) aliases.set(pack.name, raw.name);
    const restoreMentions = (text: string) => renameRoutineSkillMentions(text, aliases);
    const routines = [...raw.routines];
    for (const r of raw.officialRoutines ?? []) {
      const official = pack?.routines.find((item) => item.name === r.originalName);
      if (official) {
        officialRoutines.set(r.name, official.name);
        routines.push({
          name: r.name,
          prompt: restoreMentions(official.prompt),
          crons: r.crons,
          timezone: r.timezone,
        });
      }
    }
    if (raw.plugins?.length) {
      const installs = await prisma.capabilityInstall.findMany({
        where: { ...availableInSpace(actor), kind: "plugin" },
        select: { source: true, version: true, agentSkills: { select: { id: true, name: true } } },
      });
      for (const ref of raw.plugins) {
        const install = installs.find(
          (row) => pluginSourceRef(row.source) === ref.ref && row.version === ref.version,
        );
        for (const name of ref.skills) {
          const skill = install?.agentSkills.find((s) => s.name === name);
          if (skill) linkedPluginSkills.push(skill.id);
          else needs.add(`Cài plugin ${ref.name}.`);
        }
      }
    }
    snapshot = {
      ...raw,
      instructions: raw.officialInstructions
        ? restoreMentions(pack?.instructions ?? "")
        : raw.instructions,
      skills,
      routines,
    };
  }
  async function install(tx: Prisma.TransactionClient, botId: string) {
    if (pack) {
      await installOfficialPackage(tx, actor, botId, pack);
      await tx.bot.update({
        where: { id: botId },
        data: { templateSnapshot: BotTemplateSchema.strip().parse(pack) },
      });
    }
    const links = linkedPluginSkills.map((skillId) => ({ botId, skillId, onlyForBot: false }));
    if (links.length)
      await runAsSystemInTransaction(tx, "link the recipient's checked share skills", () =>
        tx.botSkill.createMany({ data: links, skipDuplicates: true }),
      );
  }
  return { snapshot, needs: [...needs], install, officialRoutines };
}
