import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DesktopSandboxProvider } from "../../providers/computer/desktop/desktop-sandbox.js";
import { DockerSandboxProvider } from "../../providers/computer/docker/docker-sandbox.js";
import { FakeSandboxProvider } from "../../providers/computer/fake/fake-sandbox.js";
import { HostComputerSandbox } from "../host/host-computer-sandbox.js";
import { startHostComputerServer } from "../host/host-computer-server.js";
import { ComputerBrowserProvider } from "../screens/computer-browser.js";
import { ConfiguredSandbox } from "./configured-sandbox.js";
import { createRunSandbox, HostAwareSandbox } from "./host-aware-sandbox.js";

function ownerComputerPrisma(computerHost: string, role = "owner") {
  return {
    deploymentSettings: { findUnique: vi.fn(async () => ({ computerHost })) },
    space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
    member: { findUnique: vi.fn(async () => ({ role })) },
  } as unknown as PrismaClient;
}

const ctx = {
  operationId: "1",
  traceId: "1",
  spaceId: "w",
  userId: "u",
  signal: new AbortController().signal,
};

describe("host-aware sandbox", () => {
  const hostRoot = mkdtempSync(path.join(tmpdir(), "rakazo-host-root-"));

  afterAll(() => {
    rmSync(hostRoot, { recursive: true, force: true });
  });

  afterEach(() => vi.restoreAllMocks());

  it("streams workspace files and refuses export after host access is revoked", async () => {
    const host = new FakeSandboxProvider();
    const file = { path: "notes.bin", content: new Uint8Array([3, 1, 4]) };
    const exported = vi.spyOn(host, "exportWorkspace").mockImplementation(async function* () {
      yield file;
    });
    let enabled = true;
    const sandbox = new HostAwareSandbox(new FakeSandboxProvider(), host, async () => enabled);
    const computer: ComputerRef = {
      id: "host",
      botId: "home",
      kind: "desktop",
      providerRef: "host",
    };
    const collect = async () => {
      const files = [];
      for await (const entry of sandbox.exportWorkspace(computer, ctx)) files.push(entry);
      return files;
    };
    expect(await collect()).toEqual([file]);
    expect(exported).toHaveBeenCalledOnce();
    enabled = false;
    await expect(collect()).rejects.toThrow("disabled");
    expect(exported).toHaveBeenCalledOnce();
  });

  it("never falls back to backend execution when the native connection is missing", async () => {
    const provision = vi.spyOn(DesktopSandboxProvider.prototype, "provision");
    const sandbox = await createRunSandbox("docker", {
      prisma: ownerComputerPrisma("this-mac"),
    });
    await expect(sandbox.provision({ botId: "host", homePath: "/unused" }, ctx)).rejects.toThrow(
      "requires the desktop app",
    );
    expect(provision).not.toHaveBeenCalled();
  });

  it("refuses an old host reference once the deployment switches back to Docker", async () => {
    const host = new DesktopSandboxProvider();
    const execute = vi.spyOn(host, "execute");
    const sandbox = new HostAwareSandbox(new FakeSandboxProvider(), host, async () => false);
    const computer: ComputerRef = {
      id: "old-host",
      botId: "host",
      kind: "desktop",
      providerRef: "old-host",
    };
    const attempt = async () => {
      for await (const _event of sandbox.execute(computer, { argv: ["echo", "no"] }, ctx)) {
      }
    };
    await expect(attempt()).rejects.toThrow("disabled");
    expect(execute).not.toHaveBeenCalled();
  });

  it("keeps a guest on the isolated computer when this machine is offered", async () => {
    const hostProvision = vi.spyOn(HostComputerSandbox.prototype, "provision");
    const sandbox = await createRunSandbox("docker", {
      prisma: ownerComputerPrisma("this-mac", "guest"),
    });
    await sandbox.provision({ botId: "guest", homePath: "/unused" }, ctx).catch(() => undefined);
    expect(hostProvision).not.toHaveBeenCalled();
  });

  it("refuses a desktop command when the caller is not the organization owner", async () => {
    const host = new DesktopSandboxProvider();
    const execute = vi.spyOn(host, "execute");
    const sandbox = new HostAwareSandbox(
      new FakeSandboxProvider(),
      host,
      async (context) => context?.userId === "owner",
    );
    const computer: ComputerRef = {
      id: "host-computer",
      botId: "host",
      kind: "desktop",
      providerRef: "host-computer",
    };
    const attempt = async () => {
      for await (const _event of sandbox.execute(computer, { argv: ["echo", "no"] }, ctx)) {
      }
    };
    await expect(attempt()).rejects.toThrow("disabled");
    expect(execute).not.toHaveBeenCalled();
  });

  it("exposes and routes page commands through the production Docker wrapper", async () => {
    const result = {
      ok: true,
      url: "https://example.test",
      title: "Page",
      tree: "Page",
      elements: [],
    };
    const pageBrowser = vi
      .spyOn(DockerSandboxProvider.prototype, "pageBrowser")
      .mockResolvedValue(result);
    const sandbox = await createRunSandbox("docker", {
      prisma: { deploymentSettings: { findUnique: vi.fn() } } as unknown as PrismaClient,
    });
    const browser = new ComputerBrowserProvider({ sandbox });
    const computer: ComputerRef = {
      id: "computer",
      providerRef: "computer",
      botId: "home",
      kind: "docker",
    };
    expect(browser.describe().capabilities.page).toBe(true);
    expect(await browser.snapshot(computer, {}, ctx)).toMatchObject({
      title: "Page",
      tree: "Page",
    });
    expect(pageBrowser).toHaveBeenCalledWith(computer, { command: "snapshot" }, ctx);

    pageBrowser.mockClear();
    const hostResult = await browser.snapshot({ ...computer, kind: "desktop" }, {}, ctx);
    expect(hostResult.fallback).toBe("computer_act");
    expect(pageBrowser).not.toHaveBeenCalled();
  });

  it("routes billing capability by computer kind rather than the current host setting", () => {
    const isolated: SandboxProvider = new FakeSandboxProvider();
    isolated.billsWhileRunning = vi.fn(() => true);
    const sandbox = new HostAwareSandbox(isolated, new DesktopSandboxProvider(), async () => true);
    const computer: ComputerRef = {
      id: "computer",
      providerRef: "computer",
      botId: "home",
      kind: "fake",
    };
    expect(sandbox.billsWhileRunning(computer)).toBe(true);
    expect(isolated.billsWhileRunning).toHaveBeenCalledWith(computer);
    expect(sandbox.billsWhileRunning({ ...computer, kind: "desktop" })).toBe(false);
    expect(isolated.billsWhileRunning).toHaveBeenCalledOnce();
    expect(new DockerSandboxProvider("http://supervisor.test", "test-token")).not.toHaveProperty(
      "billsWhileRunning",
    );
  });

  it("does not expose page commands when neither provider supports them", () => {
    const sandbox = new HostAwareSandbox(
      new FakeSandboxProvider(),
      new DesktopSandboxProvider(),
      async () => false,
    );
    expect(sandbox.pageBrowser).toBeUndefined();
  });

  it("lets this-mac cwd run under a host root", async () => {
    const desktop = new DesktopSandboxProvider({ hostRoots: [hostRoot] });
    const computer = await desktop.provision({ botId: "host", homePath: "/tmp/host-home" }, ctx);
    let code = 1;
    for await (const event of desktop.execute(
      computer,
      { argv: ["echo", "ok"], cwd: hostRoot },
      ctx,
    )) {
      if (event.type === "exit") code = event.code;
    }
    expect(code).toBe(0);
    await desktop.destroy(computer, ctx);
  });

  it("still refuses paths outside home and host roots", async () => {
    const desktop = new DesktopSandboxProvider({ hostRoots: [hostRoot] });
    const computer = await desktop.provision({ botId: "deny", homePath: "/tmp/deny" }, ctx);
    let stderr = "";
    let code = 0;
    for await (const event of desktop.execute(
      computer,
      { argv: ["echo", "nope"], cwd: "/etc" },
      ctx,
    )) {
      if (event.type === "stderr") stderr += event.data;
      if (event.type === "exit") code = event.code;
    }
    expect(code).toBe(1);
    expect(stderr).toMatch(/outside this computer's home/i);
    await desktop.destroy(computer, ctx);
  });

  it("provisions on the host provider when enabled", async () => {
    const isolated = new FakeSandboxProvider();
    const host = new DesktopSandboxProvider();
    const sandbox = new HostAwareSandbox(isolated, host, async () => true);
    const computer = await sandbox.provision({ botId: "switch", homePath: "/tmp/switch" }, ctx);
    expect(computer.kind).toBe("desktop");
    await sandbox.destroy(computer, ctx);
  });

  it.each([
    [true, "desktop"],
    [false, "fake"],
  ])(
    "reports the kind it would provision without starting one (this-mac: %s)",
    async (hostEnabled, kind) => {
      const isolated = new FakeSandboxProvider();
      const provision = vi.spyOn(isolated, "provision");
      const sandbox = new HostAwareSandbox(
        isolated,
        new DesktopSandboxProvider(),
        async () => hostEnabled,
      );
      await expect(sandbox.provisionKind()).resolves.toBe(kind);
      expect(provision).not.toHaveBeenCalled();
    },
  );

  it("provisions on the isolated provider when this-mac is off", async () => {
    const isolated = new FakeSandboxProvider();
    const host = new DesktopSandboxProvider();
    const sandbox = new HostAwareSandbox(isolated, host, async () => false);
    const computer = await sandbox.provision({ botId: "iso", homePath: "/tmp/iso" }, ctx);
    expect(computer.kind).toBe("fake");
    await sandbox.destroy(computer, ctx);
  });

  it("maps the Linux bot home cwd onto the desktop home", async () => {
    const desktop = new DesktopSandboxProvider();
    const computer = await desktop.provision({ botId: "alias", homePath: "/tmp/alias" }, ctx);
    let code = 1;
    for await (const event of desktop.execute(
      computer,
      { argv: ["echo", "ok"], cwd: "/home/rakazo" },
      ctx,
    )) {
      if (event.type === "exit") code = event.code;
    }
    expect(code).toBe(0);
    await desktop.destroy(computer, ctx);
  });

  it("never runs bot commands on a production backend host", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(createRunSandbox("desktop", {})).rejects.toThrow(
        "SANDBOX_PROVIDER=desktop runs bot commands directly on this host",
      );
      // The desktop app's backend reaches this computer only through the authenticated bridge.
      const bridged = new HostAwareSandbox(
        new FakeSandboxProvider(),
        new HostComputerSandbox("", ""),
        async () => true,
      );
      expect(bridged.describe().id).toBe("fake");
      expect(new HostComputerSandbox("", "").describe().id).toBe("desktop");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses a stored host file, write, and terminal once local access is off", async () => {
    const host = new DesktopSandboxProvider();
    const readFile = vi.spyOn(host, "readFile");
    const writeFile = vi.spyOn(host, "writeFile");
    const listFiles = vi.spyOn(host, "listFiles");
    const execute = vi.spyOn(host, "execute");
    const sandbox = new HostAwareSandbox(new FakeSandboxProvider(), host, async () => false);
    const computer: ComputerRef = {
      id: "old-host",
      botId: "host",
      kind: "desktop",
      providerRef: "old-host",
    };
    const file = { path: "notes.txt", content: new Uint8Array([1]) };
    await expect(sandbox.readFile(computer, "notes.txt", ctx)).rejects.toThrow(/disabled/i);
    await expect(sandbox.writeFile(computer, file, ctx)).rejects.toThrow(/disabled/i);
    await expect(sandbox.listFiles(computer, ".", ctx)).rejects.toThrow(/disabled/i);
    await expect(sandbox.connectTerminal(computer, {} as never, ctx)).rejects.toThrow(/disabled/i);
    const command = async () => {
      for await (const _event of sandbox.execute(computer, { argv: ["echo", "no"] }, ctx)) {
      }
    };
    await expect(command()).rejects.toThrow(/disabled/i);
    expect(readFile).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(listFiles).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    [null, "u", true],
    ["requested", "u", true],
    [null, "guest", false],
    ["this-mac", "guest", false],
    ["this-mac", "u", true],
    ["docker", "u", false],
  ] as const)(
    "previews %s for %s without requesting or granting access",
    async (computerHost, userId, expected) => {
      const onChoiceRequested = vi.fn(async () => {});
      const sandbox = await createRunSandbox("none", {
        hostComputerUrl: "http://127.0.0.1:9",
        hostComputerToken: "ab".repeat(32),
        onChoiceRequested,
        prisma: {
          deploymentSettings: { findUnique: async () => ({ computerHost }) },
          space: { findUnique: async () => ({ organizationId: "org-1" }) },
          member: { findUnique: async () => ({ role: "owner" }) },
          user: { findFirst: async () => ({ id: "u" }) },
        } as unknown as PrismaClient,
      });
      const actor = { ...ctx, userId };
      let connected = true;
      const configured = new ConfiguredSandbox(
        sandbox,
        async () =>
          connected
            ? { provider: "fake", settings: { provider: "fake", values: {} } }
            : { provider: "default", settings: null },
        {
          loadOwn: async () => (connected ? { provider: "fake", values: {} } : null),
          createProvider: async () => new FakeSandboxProvider(),
        },
      );
      expect(await configured.previewComputer("bridge", actor)).toMatchObject({
        kind: "fake",
        graphical: true,
      });
      connected = false;
      expect(await configured.previewComputer("bridge", actor)).toMatchObject({
        canOffer: expected,
        graphical: false,
        pageBrowser: expected,
      });
      expect(onChoiceRequested).not.toHaveBeenCalled();
      if (!expected)
        await expect(sandbox.assertProvisionAllowed?.("bridge", actor)).rejects.toThrow();
    },
  );

  it.each([false, true])(
    "does not use a saved account through a native bridge with beta %s",
    async (enabled) => {
      const load = vi.fn(async () => JSON.stringify({ provider: "fake", values: {} }));
      const findFirst = vi.fn(async () => ({ id: "old", ciphertext: "old" }));
      const sandbox = await createRunSandbox("none", {
        allowAccountWithoutDefault: enabled,
        hostComputerUrl: "http://127.0.0.1:9",
        hostComputerToken: "ab".repeat(32),
        onChoiceRequested: vi.fn(async () => {}),
        prisma: {
          deploymentSettings: { findUnique: async () => ({ computerHost: "docker" }) },
          computer: { findUnique: async () => ({ userId: "other", spaceId: "w", scope: "team" }) },
          secret: { findFirst },
          space: { findUnique: async () => ({ organizationId: "org-1" }) },
          member: { findUnique: async () => ({ role: "owner" }) },
          user: { findFirst: async () => ({ id: "u" }) },
        } as unknown as PrismaClient,
        secrets: { load, onChange: () => () => {} },
      });
      expect(sandbox).toBeInstanceOf(ConfiguredSandbox);
      expect(await sandbox.previewComputer?.("team", ctx)).toMatchObject({
        kind: "none",
        canOffer: false,
      });
      await expect(
        sandbox.provision({ botId: "team", homePath: "/unused" }, ctx),
      ).rejects.toMatchObject({ code: "COMPUTER_HOST_UNAVAILABLE" });
      expect(findFirst).not.toHaveBeenCalled();
      expect(load).not.toHaveBeenCalled();
    },
  );

  it("sends a granted native none computer through the loopback bridge", async () => {
    const hostProvision = vi.spyOn(HostComputerSandbox.prototype, "provision");
    const direct = vi.spyOn(DesktopSandboxProvider.prototype, "provision");
    const sandbox = await createRunSandbox("none", {
      hostComputerUrl: "http://127.0.0.1:9",
      hostComputerToken: "ab".repeat(32),
      prisma: {
        deploymentSettings: { findUnique: vi.fn(async () => ({ computerHost: "this-mac" })) },
        space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
        member: { findUnique: vi.fn(async () => ({ role: "owner" })) },
        user: { findFirst: vi.fn(async () => ({ id: "u" })) },
      } as unknown as PrismaClient,
    });
    expect(sandbox.describe().capabilities.graphical).toBe(false);
    await sandbox.provision({ botId: "host", homePath: "/unused" }, ctx).catch(() => undefined);
    expect(hostProvision).toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();
    expect(
      String(
        await sandbox
          .provision({ botId: "host", homePath: "/unused" }, ctx)
          .catch((error: unknown) => error),
      ),
    ).not.toContain("ab".repeat(32));
  });

  it("keeps a personal-space owner, an admin, and a guest off the native host", async () => {
    const token = "ef".repeat(32);
    const bridge = {
      hostComputerUrl: "http://127.0.0.1:9",
      hostComputerToken: token,
    };
    const readers = (role: string, ownerId: string | null) =>
      ({
        deploymentSettings: { findUnique: vi.fn(async () => ({ computerHost: "this-mac" })) },
        space: { findUnique: vi.fn(async () => ({ organizationId: "personal" })) },
        member: { findUnique: vi.fn(async () => ({ role })) },
        user: { findFirst: vi.fn(async () => (ownerId ? { id: ownerId } : null)) },
      }) as unknown as PrismaClient;
    const stored: ComputerRef = {
      id: "stored-host",
      botId: "stored",
      kind: "desktop",
      providerRef: "stored-host",
    };
    const cases = [
      { role: "owner", actorId: "guest", ownerId: "machine-owner" },
      { role: "admin", actorId: "machine-owner", ownerId: "machine-owner" },
      { role: "guest", actorId: "machine-owner", ownerId: "machine-owner" },
      { role: "owner,guest", actorId: "machine-owner", ownerId: "machine-owner" },
      { role: "owner", actorId: "machine-owner", ownerId: null },
    ];
    for (const item of cases) {
      const read = vi.spyOn(HostComputerSandbox.prototype, "readFile");
      const provision = vi.spyOn(HostComputerSandbox.prototype, "provision");
      const sandbox = await createRunSandbox("none", {
        ...bridge,
        prisma: readers(item.role, item.ownerId),
      });
      const actor = { ...ctx, userId: item.actorId };
      await expect(
        sandbox.provision({ botId: item.actorId, homePath: "/unused" }, actor),
      ).rejects.toThrow();
      await expect(sandbox.readFile(stored, "secret.txt", actor)).rejects.toThrow(/disabled/i);
      await expect(
        sandbox.writeFile(stored, { path: "secret.txt", content: new Uint8Array([1]) }, actor),
      ).rejects.toThrow(/disabled/i);
      expect(read).not.toHaveBeenCalled();
      expect(provision).not.toHaveBeenCalled();
      read.mockRestore();
      provision.mockRestore();
    }
  });

  it("does not attach the native bridge to another provider or a non-loopback url", async () => {
    const provision = vi.spyOn(HostComputerSandbox.prototype, "provision");
    const token = "ab".repeat(32);
    const prisma = {
      deploymentSettings: { findUnique: vi.fn(async () => ({ computerHost: "this-mac" })) },
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      member: { findUnique: vi.fn(async () => ({ role: "owner" })) },
      user: { findFirst: vi.fn(async () => ({ id: "u" })) },
    } as unknown as PrismaClient;
    for (const options of [
      { hostComputerUrl: "http://host.docker.internal:45175", hostComputerToken: token, prisma },
      { hostComputerUrl: "http://localhost:9", hostComputerToken: token, prisma },
      { hostComputerUrl: "http://127.0.0.1:9", hostComputerToken: "", prisma },
      { hostComputerUrl: "http://127.0.0.1:9/computer", hostComputerToken: token, prisma },
    ]) {
      await createRunSandbox("none", options)
        .then((sandbox) => sandbox.provision({ botId: "host", homePath: "/unused" }, ctx))
        .catch(() => undefined);
    }
    await createRunSandbox("e2b", {
      hostComputerUrl: "http://127.0.0.1:9",
      hostComputerToken: token,
      prisma,
    })
      .then((sandbox) => sandbox.provision({ botId: "host", homePath: "/unused" }, ctx))
      .catch(() => undefined);
    expect(provision).not.toHaveBeenCalled();
  });

  it("uses the enabled loopback bridge for files and one command, then denies after revoke", async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "rakazo-native-bridge-")));
    const token = "cd".repeat(32);
    const server = await startHostComputerServer({ root, token, hostname: "127.0.0.1" });
    let computerHost: string | null = "this-mac";
    const prisma = {
      deploymentSettings: { findUnique: vi.fn(async () => ({ computerHost })) },
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      member: { findUnique: vi.fn(async () => ({ role: "owner" })) },
      user: { findFirst: vi.fn(async () => ({ id: "u" })) },
    } as unknown as PrismaClient;
    const nodeEnv = process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : undefined;
    try {
      const sandbox = await createRunSandbox("none", {
        hostComputerUrl: `http://127.0.0.1:${server.port}`,
        hostComputerToken: token,
        prisma,
      });
      expect(sandbox.describe().id).toBe("none");
      expect(sandbox.describe().capabilities.graphical).toBe(false);
      const direct = vi.spyOn(DesktopSandboxProvider.prototype, "provision");
      await expect(
        sandbox.provision({ botId: "bridge", homePath: "/unused" }, ctx),
      ).rejects.toThrow(/unavailable/i);
      expect(direct).not.toHaveBeenCalled();
      direct.mockRestore();
      server.setEnabled(true);
      expect(await sandbox.provisionKind?.("bridge", ctx)).toBe("desktop");
      expect(await sandbox.provisionKind?.("bridge", { ...ctx, userId: "guest" })).toBe("none");
      const computer = await sandbox.provision({ botId: "bridge", homePath: "/unused" }, ctx);
      expect(computer.kind).toBe("desktop");
      const content = new Uint8Array([4, 5, 6]);
      await sandbox.writeFile(computer, { path: "note.bin", content }, ctx);
      expect(await sandbox.readFile(computer, "note.bin", ctx)).toEqual(content);
      let stdout = "";
      for await (const event of sandbox.execute(
        computer,
        { argv: [process.execPath, "-e", "process.stdout.write('once')"], env: nodeEnv },
        ctx,
      )) {
        if (event.type === "stdout") stdout += event.data;
      }
      expect(stdout).toBe("once");
      const marker = path.join(root, "runs.txt");
      const abort = new AbortController();
      const script = `require('fs').appendFileSync(${JSON.stringify(marker)}, 'y'); setInterval(() => {}, 1000)`;
      const running = (async () => {
        for await (const _event of sandbox.execute(
          computer,
          { argv: [process.execPath, "-e", script], env: nodeEnv },
          { ...ctx, signal: abort.signal },
        )) {
        }
      })();
      try {
        await vi.waitFor(async () => expect(await readFile(marker, "utf8")).toBe("y"), {
          timeout: 4000,
          interval: 20,
        });
      } finally {
        abort.abort();
      }
      await expect(running).rejects.toThrow();
      expect(await readFile(marker, "utf8")).toBe("y");
      await expect(sandbox.observe(computer, ctx)).rejects.toThrow(/screen/i);
      computerHost = "docker";
      await expect(sandbox.readFile(computer, "note.bin", ctx)).rejects.toThrow(/disabled/i);
      const again = async () => {
        for await (const _event of sandbox.execute(
          computer,
          { argv: [process.execPath, "-e", "process.stdout.write('no')"], env: nodeEnv },
          ctx,
        )) {
        }
      };
      await expect(again()).rejects.toThrow(/disabled/i);
    } finally {
      server.setEnabled(false);
      await server.close();
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    }
  });

  it("forwards pageBrowser to the routed provider", async () => {
    const isolated: SandboxProvider = new FakeSandboxProvider();
    const calls: unknown[] = [];
    isolated.pageBrowser = async (computer, request, context) => {
      calls.push({ computerId: computer.id, request, aborted: context.signal.aborted });
      return { ok: true, url: "https://example.test", title: "Example", tree: "", elements: [] };
    };
    const host = new DesktopSandboxProvider();
    const sandbox = new HostAwareSandbox(isolated, host, async () => false);
    const computer = await sandbox.provision({ botId: "page", homePath: "/tmp/page" }, ctx);
    expect(typeof sandbox.pageBrowser).toBe("function");
    await expect(
      sandbox.pageBrowser!(computer, { command: "snapshot" }, ctx),
    ).resolves.toMatchObject({
      ok: true,
      url: "https://example.test",
    });
    expect(calls).toEqual([
      { computerId: computer.id, request: { command: "snapshot" }, aborted: false },
    ]);
    await sandbox.destroy(computer, ctx);
  });
});

it("starts even when the saved computer settings cannot be read", async () => {
  const sandbox = await createRunSandbox("docker", {
    prisma: {
      deploymentSettings: {
        findUnique: vi.fn(async () => ({
          computerProvider: "wuying",
          computerProviderCipher: "c",
        })),
      },
    } as unknown as PrismaClient,
    secrets: {
      load: async () => {
        throw new Error("secret store unavailable");
      },
      onChange: () => () => {},
    },
  });
  expect(sandbox.describe().id).toBe("docker");
});

it("keeps an upgraded 0.5.1 Linux owner's host bots and files working when SANDBOX_PROVIDER becomes docker, while isolating non-owners", async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "vnbot-linux-upgrade-")));
  const hostToken = "a".repeat(64);
  const server = await startHostComputerServer({ root, token: hostToken, hostname: "127.0.0.1" });
  server.setEnabled(true);
  let computerHost: "this-mac" | "docker" | null = "this-mac";
  const ownerId = "owner-1";
  const guestId = "guest-1";
  const prisma = {
    deploymentSettings: {
      findUnique: vi.fn(async () => ({ computerHost })),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    space: {
      findUnique: vi.fn(async () => ({ organizationId: "org-1" })),
    },
    member: {
      findUnique: vi.fn(
        async ({ where }: { where: { organizationId_userId: { userId: string } } }) =>
          where.organizationId_userId.userId === ownerId ? { role: "owner" } : null,
      ),
    },
    user: {
      findFirst: vi.fn(async () => ({ id: ownerId })),
    },
  } as unknown as PrismaClient;

  const originalFetch = globalThis.fetch;
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const href = String(url);
    if (href.startsWith("http://supervisor.test")) {
      return Response.json({ id: "docker-ctr-guest", resumed: false });
    }
    return originalFetch(url, init);
  });
  vi.stubGlobal("fetch", fetchMock);

  try {
    const sandbox = await createRunSandbox("docker", {
      onChoiceRequested: async () => {},
      prisma,
      dataDir: root,
      supervisorUrl: "http://supervisor.test",
      supervisorToken: "c".repeat(64),
      hostComputerUrl: `http://127.0.0.1:${server.port}`,
      hostComputerToken: hostToken,
    });

    // Upgraded owner keeps their existing host bot (kind: "desktop") and its files without switching to Docker.
    const ownerCtx = { ...ctx, userId: ownerId, spaceId: "space-owner" };
    const existingHostRef = await sandbox.provision(
      { botId: "bot-upgraded", homePath: path.join(root, "homes", "bot-upgraded") },
      ownerCtx,
    );
    expect(existingHostRef.kind).toBe("desktop");
    await sandbox.writeFile(
      existingHostRef,
      { path: "customer-note.txt", content: new TextEncoder().encode("kept from 0.5.1") },
      ownerCtx,
    );
    const bytes = await sandbox.readFile(existingHostRef, "customer-note.txt", ownerCtx);
    expect(new TextDecoder().decode(bytes)).toBe("kept from 0.5.1");
    expect(typeof sandbox.pageBrowser).toBe("function");

    // A07 denies all runtime access until the machine owner enables isolation.
    const guestCtx = { ...ctx, userId: guestId, spaceId: "space-guest" };
    expect(await sandbox.canOfferComputer?.("bot-guest", guestCtx)).toBe(false);
    await expect(
      sandbox.provision({ botId: "bot-guest", homePath: root }, guestCtx),
    ).rejects.toMatchObject({ kind: "FORBIDDEN", code: "COMPUTER_OWNER_CHOICE_REQUIRED" });
    computerHost = "docker";
    expect(await sandbox.canOfferComputer?.("bot-guest", guestCtx)).toBe(true);
    const guestRef = await sandbox.provision(
      { botId: "bot-guest", homePath: path.join(root, "homes", "bot-guest") },
      guestCtx,
    );
    expect(guestRef.kind).toBe("docker");
    expect(guestRef.id).toBe("docker-ctr-guest");

    // The persisted first-use marker still requires an explicit choice.
    computerHost = null;
    await expect(
      sandbox.provision({ botId: "bot-fresh", homePath: root }, ownerCtx),
    ).rejects.toMatchObject({ kind: "CONFLICT", code: "COMPUTER_HOST_CHOICE_REQUIRED" });
  } finally {
    vi.unstubAllGlobals();
    server.setEnabled(false);
    await server.close();
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
