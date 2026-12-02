import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const db = new URL("../../packages/db/", import.meta.url);
const migrations = new URL("prisma/migrations/", db);
const read = (path, base = db) => readFileSync(new URL(path, base), "utf8");

test("each RLS-enabled Prisma model is guarded by ROW_SECURITY_MODELS", () => {
  const source = read("src/database/row-security.ts");
  const inventory = /\bROW_SECURITY_MODELS\b[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(source);
  assert.ok(inventory, "Could not locate ROW_SECURITY_MODELS");
  const guarded = new Set([...inventory[1].matchAll(/"([^"]+)"/g)].map(([, model]) => model));
  const enabled = new Map();

  for (const entry of readdirSync(migrations, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sql = read(`${entry.name}/migration.sql`, migrations).replace(
      /\/\*[\s\S]*?\*\/|--[^\n]*/g,
      " ",
    );
    for (const [, quoted, bare] of sql.matchAll(
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"[^"]+"|\w+)\s*\.\s*)?(?:"([^"]+)"|(\w+))\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\b/gi,
    )) {
      enabled.set(quoted ?? bare.toLowerCase(), entry.name);
    }
    // The original tenant migrations also enable RLS in a loop over a literal table list.
    for (const [, , tables] of sql.matchAll(
      /\bFOREACH\s+(\w+)\s+IN\s+ARRAY\s+ARRAY\[([^\]]*)\]\s+LOOP\s+EXECUTE\s+format\('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',\s*\1\)/gi,
    )) {
      for (const [, table] of tables.matchAll(/'([^']+)'/g)) enabled.set(table, entry.name);
    }
  }

  const missing = [];
  for (const [, model, fields] of read("prisma/schema.prisma").matchAll(
    /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm,
  )) {
    const table = /^\s*@@map\("([^"]+)"\)/m.exec(fields)?.[1] ?? model;
    if (enabled.has(table) && !guarded.has(model)) {
      missing.push(`${model} (${table}, ${enabled.get(table)})`);
    }
  }
  assert.ok(enabled.size > 0, "Could not locate any RLS migrations");
  assert.deepEqual(missing.sort(), [], "Register each model in ROW_SECURITY_MODELS.");
});
