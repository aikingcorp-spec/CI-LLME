import { writeFileSync } from "node:fs";
import { customerCompose } from "./customer-compose.mjs";
import { publicImage } from "./server-release.mjs";

const [repository, version, output] = process.argv.slice(2);
if (repository !== "aikingcorp-spec/vnbot" || !/^v\d+\.\d+\.\d+$/.test(version) || !output) {
  throw new Error("Usage: package-customer-release.mjs aikingcorp-spec/vnbot <vX.Y.Z> <output>");
}
const images = await Promise.all(
  ["app", "computer"].map((role) => publicImage(`${repository}/${role}`, version)),
);
writeFileSync(output, customerCompose(...images));
