import { readFileSync } from "node:fs";
import { PrivateTemplateContentSchema } from "../packages/contracts/src/bots/bot-template.js";
import {
  parseTemplateCatalog,
  TemplateCatalogSchema,
} from "../packages/contracts/src/bots/template-catalog.js";
import { catalogDependencyErrors } from "../packages/core/src/bots/validate-template-release.js";
import {
  hasMixedOneShotSchedule,
  nextCronDateAcrossStrict,
} from "../packages/core/src/routines/schedule.js";

function validate(path: string) {
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  const pathToContent =
    process.env.VNBOT_PRIVATE_CATALOG_FILE ?? "docs/examples/kho-bot/demo-content.json";
  const privateContent = PrivateTemplateContentSchema.array().parse(
    JSON.parse(readFileSync(pathToContent, "utf8")),
  );
  for (const includeDemo of [false, true]) {
    const catalog = TemplateCatalogSchema.parse(parseTemplateCatalog(raw, includeDemo));
    const errors = catalogDependencyErrors(catalog);
    for (const t of catalog.templates) {
      function checkRoutines(routines: { name: string; crons: string[] }[]) {
        for (const routine of routines) {
          try {
            if (hasMixedOneShotSchedule(routine.crons)) throw new Error("lịch hỗn hợp");
            nextCronDateAcrossStrict(routine.crons, new Date());
          } catch (cause) {
            throw new Error(`${t.id}: lịch không hợp lệ (${routine.name}).`, { cause });
          }
        }
      }
      if (t.access === "free") {
        checkRoutines(t.routines);
        continue;
      }
      const rows = privateContent.filter((row) => row.id === t.id && row.version === t.version);
      if (rows.length !== 1)
        throw new Error(`${t.id}: cần đúng một bản nội dung riêng cho phiên bản ${t.version}.`);
      const row = rows[0]!;
      checkRoutines(row.routines);
      const { access, basicEdition, ...preview } = t;
      const resolved = {
        ...preview,
        access: "free",
        instructions: row.instructions,
        skills: row.skills.map((s) => ({
          ...s,
          requires: t.skills.find((p) => p.name === s.name)?.requires,
        })),
        routines: row.routines.map((r) => ({
          ...r,
          requires: t.routines.find((p) => p.name === r.name)?.requires,
        })),
      };
      if (row.skills.length !== t.skills.length || row.routines.length !== t.routines.length)
        throw new Error(`${t.id}: nội dung riêng không khớp phần giới thiệu.`);
      TemplateCatalogSchema.parse({
        ...catalog,
        templates: catalog.templates.map((item) => (item === t ? resolved : item)),
      });
    }
    if (errors.length) throw new Error(errors.join("\n"));
  }
  const catalog = parseTemplateCatalog(raw, true);
  console.log(
    `Hợp lệ: ${catalog.collections.length} Bộ bot, ${catalog.templates.length} Mẫu bot (${path}).`,
  );
}

try {
  validate(process.argv[2] ?? "packages/core/src/bots/catalog.vi.json");
} catch (error) {
  const issues =
    error && typeof error === "object" && "issues" in error && Array.isArray(error.issues)
      ? error.issues
      : undefined;
  const detail = issues
    ?.map((i) =>
      i.code === "custom" ? i.message : `Sai cấu trúc tại ${i.path.join(".") || "gốc catalog"}.`,
    )
    .join("\n");
  console.error(
    "Không thể phát hành Kho bot.",
    detail ??
      (error instanceof SyntaxError
        ? "JSON sai cú pháp."
        : error instanceof Error
          ? error.message
          : "Không đọc được dữ liệu."),
  );
  process.exitCode = 1;
}
