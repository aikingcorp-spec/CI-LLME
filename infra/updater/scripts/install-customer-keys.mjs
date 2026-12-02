// Runs inside the release image once per deployment. Only this service can see
// the seed. Each runtime mounts just the read-only volumes for its own keys.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[1] || "/keys";
const names = ["database", "owner", "auth", "encryption", "supervisor", "screen"];
const seedPath = join(root, "seed", "value");

// Publish a whole file in one step. Concurrent initializers share the winner.
function publish(path, data, mode) {
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, data, { mode, flag: "wx", flush: true });
  try {
    linkSync(tmp, path);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally {
    unlinkSync(tmp);
  }
}

if (!existsSync(seedPath)) {
  if (names.some((name) => existsSync(join(root, name, "value")))) {
    throw new Error("Restore the VNBot key-seed volume from the same backup as the database.");
  }
  publish(seedPath, randomBytes(32), 0o400);
}
const seed = readFileSync(seedPath);
if (seed.length !== 32) throw new Error("Invalid VNBot key seed. Restore the matching backup.");
for (const name of names) {
  const file = join(root, name, "value");
  const value = createHmac("sha256", seed)
    .update("vnbot-server-v1/" + name)
    .digest("hex");
  if (!existsSync(file)) publish(file, value, 0o444);
  if (readFileSync(file, "utf8") !== value)
    throw new Error("VNBot key volumes belong to different backups.");
}
