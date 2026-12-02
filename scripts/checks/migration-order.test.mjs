import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";

const migrations = new URL("../../packages/db/prisma/migrations/", import.meta.url);
const BASELINE = "20261231233019";
const BASELINE_COUNT = 360;

test("Prisma migrations have unique UTC timestamps and follow the established baseline", () => {
  const directories = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  // Older history includes short sequence numbers and shared timestamps.
  const firstNew = directories.findIndex((name) => name.slice(0, 14) > BASELINE);
  const baselineEnd = firstNew === -1 ? directories.length : firstNew;
  assert.equal(
    baselineEnd,
    BASELINE_COUNT,
    `The migration history through ${BASELINE} is fixed. New timestamps must be later.`,
  );
  assert.equal(directories[baselineEnd - 1]?.slice(0, 14), BASELINE);

  const problems = [];
  let previous = BASELINE;
  for (const directory of directories.slice(baselineEnd)) {
    const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_[a-z0-9][a-z0-9_-]*$/.exec(
      directory,
    );
    if (!match) {
      problems.push(`Invalid migration directory: ${directory}`);
      continue;
    }
    const [, year, month, day, hour, minute, second] = match;
    const timestamp = year + month + day + hour + minute + second;
    const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
    const time = new Date(iso);
    if (Number.isNaN(time.getTime()) || time.toISOString() !== iso) {
      problems.push(`Invalid UTC timestamp: ${directory}`);
    }
    if (timestamp <= previous) problems.push(`Out-of-order or duplicate timestamp: ${directory}`);
    previous = timestamp;
  }
  assert.deepEqual(problems, []);
});
