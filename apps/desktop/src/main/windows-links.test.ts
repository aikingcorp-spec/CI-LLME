import { execFile as execFileCallback } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import {
  inspectWindowsRuntime,
  WINDOWS_LINKS_FILE,
} from "../../scripts/native-bundle-contract.mjs";
import { prepareWindowsNativeBundle } from "./windows-links.js";

const execFile = promisify(execFileCallback);
const roots: string[] = [];
const a = "node_modules/.pnpm/aaaaaaaaaaaa/node_modules/a";
const b = "node_modules/.pnpm/bbbbbbbbbbbb/node_modules/@sample/b";
const link = {
  link: "node_modules/.pnpm/aaaaaaaaaaaa/node_modules/@sample/b",
  target: b,
};

afterEach(async () => {
  for (const root of roots.splice(0)) {
    const bundle = path.join(root, "installed");
    await chmod(bundle, 0o755);
    await chmod(path.join(bundle, path.dirname(a)), 0o755);
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture() {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "vnbot-links-")));
  roots.push(root);
  const bundle = path.join(root, "installed");
  const profile = path.join(root, "profile");
  for (const directory of ["apps/api", "apps/worker", "infra/sandboxes", "packages/db", a, b]) {
    await mkdir(path.join(bundle, directory), { recursive: true });
  }
  await mkdir(profile);
  await writeFile(
    path.join(bundle, "apps/api/entry.cjs"),
    `console.log(require("../../${a}/index.cjs"))`,
  );
  await writeFile(path.join(bundle, a, "index.cjs"), 'module.exports = require("@sample/b");');
  await writeFile(path.join(bundle, b, "package.json"), '{"main":"index.cjs"}');
  await writeFile(path.join(bundle, b, "index.cjs"), 'module.exports = "first build";');
  const metadata = path.join(bundle, WINDOWS_LINKS_FILE);
  const seal = async () => {
    const links = [link];
    const digest = await inspectWindowsRuntime(bundle, links);
    await writeFile(metadata, JSON.stringify({ links, digest }));
    return digest;
  };
  const digest = await seal();
  return { root, bundle, profile, metadata, digest, seal, signal: new AbortController().signal };
}

it("loads a transitive Node dependency on first launch from a read-only install and reuses it", async () => {
  const input = await fixture();
  await chmod(path.join(input.bundle, path.dirname(a)), 0o555);
  await chmod(input.bundle, 0o555);
  const runtime = await prepareWindowsNativeBundle(input);
  expect(path.isAbsolute(path.relative(input.profile, runtime))).toBe(false);
  expect(await realpath(path.join(runtime, link.link))).toBe(path.join(runtime, b));
  await expect(lstat(path.join(input.bundle, link.link))).rejects.toMatchObject({ code: "ENOENT" });
  const launched = await execFile(process.execPath, [path.join(runtime, "apps/api/entry.cjs")]);
  expect(launched.stdout.trim()).toBe("first build");
  expect(await prepareWindowsNativeBundle(input)).toBe(runtime);
});

it("selects a new runtime when a packaged file changes with the same link plan", async () => {
  const input = await fixture();
  const original = await prepareWindowsNativeBundle(input);
  await writeFile(path.join(input.bundle, b, "index.cjs"), 'module.exports = "second build";');
  await input.seal();
  const updated = await prepareWindowsNativeBundle(input);
  expect(updated).not.toBe(original);
  const launched = await execFile(process.execPath, [path.join(updated, "apps/api/entry.cjs")]);
  expect(launched.stdout.trim()).toBe("second build");
});

it("publishes one complete runtime when two first launches prepare the same build", async () => {
  const input = await fixture();
  const [first, second] = await Promise.all([
    prepareWindowsNativeBundle(input),
    prepareWindowsNativeBundle(input),
  ]);
  expect(second).toBe(first);
  expect(await readFile(path.join(first, link.link, "index.cjs"), "utf8")).toContain("first build");
  expect(await readdir(path.dirname(first))).toEqual([path.basename(first)]);
});

it("keeps the same runtime when the installed bundle moves", async () => {
  const input = await fixture();
  const runtime = await prepareWindowsNativeBundle(input);
  const moved = path.join(input.root, "moved");
  await rename(input.bundle, moved);
  try {
    expect(await prepareWindowsNativeBundle({ ...input, bundle: moved })).toBe(runtime);
    expect(await realpath(path.join(runtime, link.link))).toBe(path.join(runtime, b));
  } finally {
    await rename(moved, input.bundle);
  }
});

it("requires a readable, valid manifest", async () => {
  const input = await fixture();
  await rm(input.metadata);
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Missing Windows native runtime manifest.",
  );
  await mkdir(input.metadata);
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Missing Windows native runtime manifest.",
  );
  await rm(input.metadata, { recursive: true });
  await writeFile(input.metadata, "[]");
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Invalid Windows native runtime manifest.",
  );
});

it.each([
  [{ ...link, link: "../outside" }],
  [{ ...link, target: "C:/outside" }],
  [{ ...link, target: link.link }],
  [{ ...link, link: link.link.replace("@sample/b", "@sample/..") }],
  [link, { ...link, link: link.link.replace("@sample", "@Sample") }],
])("rejects invalid, chained, or duplicate links before publishing %j", async (...entries) => {
  const input = await fixture();
  await writeFile(input.metadata, JSON.stringify({ links: entries, digest: input.digest }));
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow("Invalid native bundle links.");
  expect(await readdir(input.profile)).toEqual([]);
});

it("rejects an unexpected junction ancestor in the packaged tree", async () => {
  const input = await fixture();
  const elsewhere = path.join(input.root, "outside");
  await mkdir(elsewhere);
  await symlink(
    elsewhere,
    path.join(input.bundle, path.dirname(link.link)),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Invalid Windows native runtime asset.",
  );
  expect(await readdir(elsewhere)).toEqual([]);
});

it("removes partial scratch after a digest failure and can retry", async () => {
  const input = await fixture();
  await writeFile(path.join(input.bundle, b, "index.cjs"), 'module.exports = "changed";');
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Invalid Windows native runtime asset.",
  );
  expect(await readdir(path.join(input.profile, "native-js"))).toEqual([]);
  await input.seal();
  await expect(prepareWindowsNativeBundle(input)).resolves.toContain("native-js");
});

it("refuses a modified cached file before executing it", async () => {
  const input = await fixture();
  const runtime = await prepareWindowsNativeBundle(input);
  await writeFile(path.join(runtime, b, "index.cjs"), 'module.exports = "changed";');
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow(
    "Invalid Windows native runtime asset.",
  );
});

it("refuses a cached junction that points outside the prepared runtime", async () => {
  const input = await fixture();
  const runtime = await prepareWindowsNativeBundle(input);
  const destination = path.join(runtime, link.link);
  await rm(destination, { recursive: true });
  await symlink(
    path.join(input.bundle, b),
    destination,
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(prepareWindowsNativeBundle(input)).rejects.toThrow("Invalid native bundle links.");
});
