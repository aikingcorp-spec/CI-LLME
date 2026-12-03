import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/** MSVC C/C++ runtime DLLs required by @embedded-postgres/windows-x64 on clean Windows installs. */
export const WINDOWS_MSVC_RUNTIME_DLLS = ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"];

/** Bundled sandbox supervisor entry included in native distributions. */
export const SUPERVISOR_ENTRY = "infra/sandboxes/supervisor/dist/index.js";

/** Files from infra/sandboxes/computer needed to build rakazo/computer:local. */
export const COMPUTER_IMAGE_CONTEXT_FILES = [
  "Dockerfile",
  "apt-security.sh",
  "start.sh",
  "user-env.sh",
  "control.py",
  "xcapture.c",
  "rakazo-browser",
  "rakazo-focus-or-launch",
  "rakazo-page-browser",
  "page_secrets.py",
  "install-agent-browser.sh",
  "rakazo-browser.desktop",
  "mimeapps.list",
  "browser-policy.json",
  "embed.html",
  "clipboard-bridge.js",
  "mobile-keyboard.js",
  "fluxbox.init",
  "fluxbox.apps",
  "fluxbox.menu",
  "rakazo-local-bin.sh",
];

/** Files `validateNativeBundle` requires. Postgres 18 is the only current target. */
export function nativeBundleFiles(platform = process.platform) {
  const executable = (name) => `pg/bin/${name}${platform === "win32" ? ".exe" : ""}`;
  const node = platform === "win32" ? "node.exe" : "node";
  return [
    node,
    executable("postgres"),
    executable("initdb"),
    ...(platform === "win32"
      ? [
          executable("pg_ctl"),
          WINDOWS_LINKS_FILE,
          ...WINDOWS_MSVC_RUNTIME_DLLS.map((name) => `pg/bin/${name}`),
        ]
      : []),
    "pg/share/postgres.bki",
    "apps/api/dist/index.js",
    "apps/worker/dist/index.js",
    "apps/api/dist/cli/migrate-database.js",
    "apps/web/dist/index.html",
    "packages/db/prisma/schema.prisma",
    "packages/db/prisma.config.ts",
    SUPERVISOR_ENTRY,
    ...COMPUTER_IMAGE_CONTEXT_FILES.map((file) => `infra/sandboxes/computer/${file}`),
  ];
}

export function nativeBundleManifest(input) {
  return {
    version: 1,
    platform: input.platform,
    arch: input.arch,
    postgresMajor: 18,
    files: Object.fromEntries(nativeBundleFiles(input.platform).map((file) => [file, true])),
  };
}

/** Same probe the native boot accepts from `postgres --version`. */
export function isNativePostgresVersion(text) {
  return /^postgres \(PostgreSQL\) 18\./.test(text);
}

/** Windows installers carry an unlinked tree and the metadata to prepare it in the profile. */
export const WINDOWS_LINKS_FILE = "windows-links.json";

const WINDOWS_RUNTIME_DIRECTORIES = [
  "apps/api",
  "apps/worker",
  "infra/sandboxes",
  "node_modules",
  "packages/db",
];

const STORE_PACKAGE = /^node_modules\/\.pnpm\/[a-f0-9]{12}\/node_modules\/(?:@[\w.-]+\/)?[\w.-]+$/;
const DB_PACKAGE = /^packages\/db\/node_modules\/(?:@[\w.-]+\/)?[\w.-]+$/;
const INVALID_WINDOWS_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)|\.$/i;

function packagePath(value, patterns) {
  return (
    typeof value === "string" &&
    !/[^\w@./-]/.test(value) &&
    patterns.some((pattern) => pattern.test(value)) &&
    value.split("/").every((part) => part === ".pnpm" || !INVALID_WINDOWS_NAME.test(part))
  );
}

export function validateWindowsRuntimeLinks(links) {
  if (!Array.isArray(links)) throw new Error("Invalid native bundle links.");
  const names = new Set();
  const entries = links.map((entry) => {
    if (
      !packagePath(entry?.link, [STORE_PACKAGE, DB_PACKAGE]) ||
      !packagePath(entry?.target, [STORE_PACKAGE])
    ) {
      throw new Error("Invalid native bundle links.");
    }
    const name = entry.link.toLowerCase();
    if (names.has(name)) throw new Error("Invalid native bundle links.");
    names.add(name);
    return { link: entry.link, target: entry.target };
  });
  for (const { link, target } of entries) {
    if (
      names.has(target.toLowerCase()) ||
      names.has(path.posix.dirname(link).toLowerCase()) ||
      names.has(path.posix.dirname(target).toLowerCase())
    ) {
      throw new Error("Invalid native bundle links.");
    }
  }
  return entries;
}

export function parseWindowsRuntimeManifest(raw) {
  const manifest = JSON.parse(raw);
  if (typeof manifest?.digest !== "string" || !/^[a-f0-9]{64}$/.test(manifest.digest)) {
    throw new Error("Invalid Windows native runtime manifest.");
  }
  return { digest: manifest.digest, links: validateWindowsRuntimeLinks(manifest.links) };
}

/** Digest the files and link plan. Copy the same bytes into scratch when preparing a runtime. */
export async function inspectWindowsRuntime(root, links, options = {}) {
  const { copyTo, materialized = false, signal } = options;
  const hash = createHash("sha256").update(JSON.stringify(links));
  const junctions = new Set(links.map(({ link }) => link));
  const directories = new Set();

  async function visit(relative) {
    signal?.throwIfAborted();
    const file = path.join(root, relative);
    const info = await lstat(file);
    if (junctions.has(relative)) {
      if (materialized && info.isSymbolicLink()) return;
      throw new Error("Invalid native bundle links.");
    }
    if (info.isDirectory()) {
      directories.add(relative);
      if (copyTo) await mkdir(path.join(copyTo, relative), { recursive: true });
      for (const name of (await readdir(file)).sort()) await visit(`${relative}/${name}`);
      return;
    }
    if (!info.isFile()) throw new Error("Invalid Windows native runtime asset.");
    const content = await readFile(file, { signal });
    hash.update(JSON.stringify(relative));
    hash.update(createHash("sha256").update(content).digest());
    if (copyTo) await writeFile(path.join(copyTo, relative), content, { signal });
  }

  for (const relative of WINDOWS_RUNTIME_DIRECTORIES) {
    // These directories have multi-segment paths. Check their parents before traversing.
    const parent = path.posix.dirname(relative);
    if (parent !== "." && !(await lstat(path.join(root, parent))).isDirectory()) {
      throw new Error("Invalid Windows native runtime asset.");
    }
    await visit(relative);
    if (!directories.has(relative)) throw new Error("Invalid Windows native runtime asset.");
  }
  for (const { target } of links) {
    if (!directories.has(target)) throw new Error("Invalid native bundle links.");
  }
  return hash.digest("hex");
}
