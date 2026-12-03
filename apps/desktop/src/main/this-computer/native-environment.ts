import path from "node:path";

/** Native children receive no ambient database, provider, credential or Node injection settings. */
export function nativeEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production", RAKAZO_LOAD_ROOT_ENV: "false" };
  for (const name of [
    "PATH",
    "Path",
    "SystemRoot",
    "SYSTEMROOT",
    "HOME",
    "USERPROFILE",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    // Windows programs (Node, Prisma, PostgreSQL) expect these system locations.
    "windir",
    "ComSpec",
    "PATHEXT",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramData",
    "HOMEDRIVE",
    "HOMEPATH",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
  ]) {
    if (source[name] !== undefined) env[name] = source[name];
  }
  // Windows names are case-insensitive; keep one PATH so a child cannot read the other copy.
  if (process.platform === "win32" && env.Path !== undefined) delete env.PATH;
  if (process.platform === "win32") delete env.SYSTEMROOT;
  return env;
}

export function childEnvironment(source: NodeJS.ProcessEnv, bundle: string, home: string) {
  const env = nativeEnvironment(source);
  const bin = path.join(bundle, "pg", "bin");
  const lib = path.join(bundle, "pg", "lib");
  env.HOME = home;
  env.USERPROFILE = home;
  env.LD_LIBRARY_PATH = lib;
  const pathName = process.platform === "win32" ? "Path" : "PATH";
  const current = env[pathName] ?? env.PATH ?? env.Path;
  if (process.platform === "win32") delete env.PATH;
  const prefix = process.platform === "win32" ? `${bin}${path.delimiter}${lib}` : lib;
  env[pathName] = current ? `${prefix}${path.delimiter}${current}` : prefix;
  return env;
}
