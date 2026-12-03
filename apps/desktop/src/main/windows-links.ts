import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink } from "node:fs/promises";
import path from "node:path";
import {
  inspectWindowsRuntime,
  parseWindowsRuntimeManifest,
  WINDOWS_LINKS_FILE,
} from "../../scripts/native-bundle-contract.mjs";

async function entry(file: string) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

type RuntimeManifest = ReturnType<typeof parseWindowsRuntimeManifest>;

async function verifyRuntime(
  root: string,
  { digest, links }: RuntimeManifest,
  signal: AbortSignal,
) {
  if (
    !(await lstat(root)).isDirectory() ||
    (await inspectWindowsRuntime(root, links, { materialized: true, signal })) !== digest
  ) {
    throw new Error("Invalid Windows native runtime asset.");
  }
  for (const { link, target } of links) {
    const junction = path.join(root, link);
    if (
      !(await lstat(junction)).isSymbolicLink() ||
      path.relative(path.join(root, target), await realpath(junction)) !== ""
    ) {
      throw new Error("Invalid native bundle links.");
    }
  }
}

/** Prepare the link-bearing JavaScript tree in the writable profile. */
export async function prepareWindowsNativeBundle(input: {
  bundle: string;
  profile: string;
  signal: AbortSignal;
}) {
  const { signal } = input;
  signal.throwIfAborted();
  const bundle = await realpath(input.bundle);
  const metadata = path.join(bundle, WINDOWS_LINKS_FILE);
  if (!(await entry(metadata))?.isFile())
    throw new Error("Missing Windows native runtime manifest.");
  const manifest = parseWindowsRuntimeManifest(
    await readFile(metadata, { encoding: "utf8", signal }),
  );
  const profile = await realpath(input.profile);
  const cache = path.join(profile, "native-js");
  const relative = path.relative(bundle, cache);
  if (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  ) {
    throw new Error("Invalid Windows native runtime directory.");
  }
  await mkdir(cache, { recursive: true });
  if (!(await lstat(cache)).isDirectory())
    throw new Error("Invalid Windows native runtime directory.");
  const root = path.join(cache, manifest.digest.slice(0, 24));
  if (await entry(root)) {
    await verifyRuntime(root, manifest, signal);
    return root;
  }

  const scratch = await mkdtemp(path.join(cache, "staging-"));
  try {
    const { digest, links } = manifest;
    if ((await inspectWindowsRuntime(bundle, links, { copyTo: scratch, signal })) !== digest) {
      throw new Error("Invalid Windows native runtime asset.");
    }
    for (const { link, target } of links) {
      signal.throwIfAborted();
      const destination = path.join(scratch, link);
      await mkdir(path.dirname(destination), { recursive: true });
      // A Windows junction stores an absolute target, so use the final cache path.
      await symlink(
        path.join(root, target),
        destination,
        process.platform === "win32" ? "junction" : "dir",
      );
    }
    signal.throwIfAborted();
    try {
      await rename(scratch, root);
    } catch (error) {
      // A concurrent preparation may have published this same build while we copied it.
      if (!(await entry(root))) throw error;
      await verifyRuntime(root, manifest, signal);
    }
    return root;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
