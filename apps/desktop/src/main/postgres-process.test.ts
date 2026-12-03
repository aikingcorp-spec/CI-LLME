import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { createPostgresProcess, serverLog, windowsCommandLine } from "./native-process.js";

it("quotes server options with spaces, cmd metacharacters, or empty values for pg_ctl", () => {
  expect(
    windowsCommandLine([
      "-h",
      "127.0.0.1",
      "-p",
      "54321",
      "-c",
      "unix_socket_directories=",
      "-c",
      "dynamic_library_path=C:\\Users\\Thu Anh\\AppData\\Roaming\\VNBot\\native\\pg\\lib",
    ]),
  ).toBe(
    '-h 127.0.0.1 -p 54321 -c "unix_socket_directories=" -c "dynamic_library_path=C:\\Users\\Thu Anh\\AppData\\Roaming\\VNBot\\native\\pg\\lib"',
  );

  expect(
    windowsCommandLine([
      "-c",
      "dynamic_library_path=C:\\Users\\A&B\\AppData\\Local\\Programs\\vnbot\\resources\\native\\pg\\lib",
    ]),
  ).toBe(
    '-c "dynamic_library_path=C:\\Users\\A&B\\AppData\\Local\\Programs\\vnbot\\resources\\native\\pg\\lib"',
  );

  expect(windowsCommandLine(["A&B", "C(x86)", "dir\\"])).toBe('"A&B" "C(x86)" dir\\');
  expect(windowsCommandLine(["A&B\\"])).toBe('"A&B\\\\"');
});

it("logs beside a server log this account cannot replace instead of refusing to start", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "vnbot-server-log-"));
  try {
    const usable = path.join(root, "postgres-server.log");
    expect(serverLog(usable)).toBe(usable);
    const blocked = path.join(root, "blocked", "postgres-server.log");
    await mkdir(blocked, { recursive: true });
    expect(serverLog(blocked)).toBe(
      path.join(root, "blocked", `postgres-server-${process.pid}.log`),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("waits for Windows PostgreSQL with server output inherited from the app", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "vnbot-pg-start-"));
  try {
    const control = path.join(root, "pg_ctl.exe");
    if (process.platform === "win32") await copyFile(process.execPath, control);
    else await symlink(process.execPath, control);
    await writeFile(
      path.join(root, "start"),
      'process.stderr.write(JSON.stringify(process.argv.slice(2)) + "\\n");',
    );
    const dataDir = path.join(root, "data");
    const service = createPostgresProcess({
      platform: "win32",
      bin: root,
      dataDir,
      options: [],
      cwd: root,
      env: {},
      startupTimeoutMs: 20_000,
      ready: async () => {
        expect(JSON.parse(await readFile(path.join(root, "postgres-server.log"), "utf8"))).toEqual([
          "-D",
          dataDir,
          "-w",
          "-t",
          "20",
          "-s",
          "-o",
          "",
        ]);
      },
    });
    await service.start(new AbortController().signal);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("retries stopping an owned Windows cluster after both stop commands fail", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "vnbot-pg-control-"));
  try {
    const control = path.join(root, "pg_ctl.exe");
    if (process.platform === "win32") await copyFile(process.execPath, control);
    else await symlink(process.execPath, control);
    for (const command of ["start", "status", "stop"]) {
      await writeFile(
        path.join(root, command),
        `const fs = require("node:fs");
          fs.appendFileSync("calls", "${command}\\n");
          process.exit("${command}" === "stop" && !fs.existsSync("allow-stop") ? 1 : 0);
        `,
      );
    }
    const service = createPostgresProcess({
      platform: "win32",
      bin: root,
      dataDir: path.join(root, "data"),
      options: [],
      cwd: root,
      env: {},
      ready: async () => {},
    });
    await service.start(new AbortController().signal);
    await expect(service.stop()).rejects.toThrow();
    await writeFile(path.join(root, "allow-stop"), "");
    await service.stop();
    await service.stop();
    expect((await readFile(path.join(root, "calls"), "utf8")).trim().split("\n")).toEqual([
      "start",
      "stop",
      "status",
      "stop",
      "stop",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
