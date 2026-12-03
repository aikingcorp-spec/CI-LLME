import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addAllowlistEmail } from "@rakazo/auth";
import { DESKTOP_DOWNLOAD_URL } from "@rakazo/contracts";
import { runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../../../packages/testkit/src/index.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };

process.env.WAKEUP_DRIVER = "memory";
process.env.SANDBOX_PROVIDER = "fake";
process.env.AGENT_RUNTIME = "scripted";

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:5173";

describe.skipIf(!hasDb)("a free account on the hosted server", () => {
  let app: App;
  let stop: () => Promise<void>;
  const suffix = Date.now();
  const free = `free-${suffix}@rakazo.test`;
  const team = `team-${suffix}@rakazo.test`;
  const dataDir = mkdtempSync(path.join(tmpdir(), "rakazo-editions-"));

  beforeAll(async () => {
    const { createApp } = await import("./app.js");
    const fetchFeeds = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
      if (String(url).startsWith(`${DESKTOP_DOWNLOAD_URL}/`))
        return Promise.resolve(new Response("version: 1.0.0\nfiles:\n  - url: VNBot.exe"));
      return fetchFeeds(url, init);
    });
    const handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      emailAllowlist: true,
    });
    app = handles.app;
    stop = handles.stop;
    await runAsSystem("list the test addresses", async () => {
      await addAllowlistEmail(handles.prisma, free, { edition: "free" });
      await addAllowlistEmail(handles.prisma, team);
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await stop?.();
  });

  it("serves installers before sign-in and preserves private hosted-space and tunnel restrictions", async () => {
    const freeCookie = await signup(app, free);
    const teamCookie = await signup(app, team);

    expect((await rpc(app, freeCookie, "spaces/list")).status).toBe(403);
    expect((await rpc(app, teamCookie, "spaces/list")).status).toBe(200);

    const freePortal = await rpc(app, freeCookie, "remoteHosts/list");
    expect(freePortal.status).toBe(200);
    expect(await freePortal.json()).toMatchObject({
      json: { kind: "unavailable", devices: [], edition: "free" },
    });

    const attempted = await rpc(app, freeCookie, "remoteHosts/set", {
      deviceId: "free-computer",
      enabled: true,
      confirmed: true,
    });
    expect(await attempted.json()).toMatchObject({ json: { kind: "conflict", changed: false } });
    const publicDownload = await app.request("/api/desktop-downloads");
    expect(publicDownload.status).toBe(200);
    expect(await publicDownload.json()).toMatchObject({
      windows: { url: `${DESKTOP_DOWNLOAD_URL}/VNBot.exe` },
    });
    const downloads = await app.request("/api/desktop-downloads", {
      headers: { cookie: freeCookie },
    });
    expect(downloads.status).toBe(200);
  });
});

async function signup(app: App, email: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password: "test-password-123", name: "Edition User" }),
  });
  expect(response.status).toBeLessThan(400);
  return sessionCookieHeader(response);
}

function rpc(app: App, cookie: string, proc: string, body: unknown = {}) {
  return app.request(`/rpc/${proc}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin },
    body: JSON.stringify({ json: body }),
  });
}
