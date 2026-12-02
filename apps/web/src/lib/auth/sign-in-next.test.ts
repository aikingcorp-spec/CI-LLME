import { expect, it } from "vitest";
import {
  newAccountDestination,
  planDestination,
  remoteEnterDestination,
  signInNext,
} from "./sign-in-next.js";

it("returns to integration setup, plugin admin, MCP sign-in and invite links only", () => {
  expect(signInNext("/integrations/setup")).toBe("/integrations/setup");
  expect(signInNext("/admin/plugins")).toBe("/admin/plugins");
  expect(signInNext("/onboarding/model")).toBe("/onboarding/model");
  expect(signInNext("/onboarding/model/../../app")).toBeNull();
  expect(signInNext("/mcp/oauth/callback?code=c&state=s")).toBe(
    "/mcp/oauth/callback?code=c&state=s",
  );
  expect(signInNext("/invite/abc_DEF-123")).toBe("/invite/abc_DEF-123");
  expect(signInNext("/remote-join")).toBe("/remote-join");
  expect(signInNext("/remote-join?invite=abc")).toBeNull();
  expect(signInNext("/remote-join/extra")).toBeNull();
  expect(signInNext("/join/0b8f3c1e-7a2d-4e6b-9c1f-2d3e4f5a6b7c")).toBe(
    "/join/0b8f3c1e-7a2d-4e6b-9c1f-2d3e4f5a6b7c",
  );
  expect(signInNext("/join/abc/../../app")).toBeNull();
  expect(signInNext(null)).toBeNull();
  expect(signInNext("/app")).toBeNull();
  expect(signInNext("/app?settings=billing")).toBe("/app?settings=billing");
  expect(signInNext("/app?settings=billing&next=//example.test")).toBeNull();
  expect(signInNext("https://example.com/invite/abc")).toBeNull();
  expect(signInNext("//example.com/invite/abc")).toBeNull();
  expect(signInNext("/invite/abc/../../app")).toBeNull();
  expect(signInNext("/invite/")).toBeNull();
});

it("starts a new account in onboarding unless it came for an invite, invitation, or host handoff", () => {
  expect(newAccountDestination("/invite/abc_DEF-123")).toBe("/invite/abc_DEF-123");
  expect(newAccountDestination("/join/abc_DEF-123")).toBe("/join/abc_DEF-123");
  expect(newAccountDestination("/remote-join")).toBe("/remote-join");
  expect(newAccountDestination("/integrations/setup")).toBe("/onboarding");
  expect(newAccountDestination(null)).toBe("/onboarding");
});

it("opens a remote invite in the app and drops a token that is not a local invite", () => {
  expect(remoteEnterDestination("abc_DEF-123")).toBe("/invite/abc_DEF-123");
  expect(remoteEnterDestination(undefined)).toBe("/app");
  expect(remoteEnterDestination("")).toBe("/app");
  expect(remoteEnterDestination("../app")).toBe("/app");
  expect(remoteEnterDestination("abc/../../app")).toBe("/app");
});

it("returns to a Page review or the shared Pages list, including a trailing slash", () => {
  for (const next of ["/review", "/review/", "/review/page-1", "/review/page-1/"])
    expect(signInNext(next)).toBe(next);
  for (const next of ["//review/page-1", "/review//", "/review/../app", "/review/%2fapp"])
    expect(signInNext(next)).toBeNull();
});

it("returns to a bot's chat", () => {
  expect(signInNext("/app/bot_1-A")).toBe("/app/bot_1-A");
  expect(signInNext("/app/bot/../../admin")).toBeNull();
});

it("returns to a bot share link after sign-in and new-account sign-up", () => {
  expect(signInNext("/share/bot/abc_DEF-1234567890")).toBe("/share/bot/abc_DEF-1234567890");
  expect(newAccountDestination("/share/bot/abc_DEF-1234567890")).toBe(
    "/share/bot/abc_DEF-1234567890",
  );
  expect(signInNext("/share/bot/")).toBeNull();
  expect(signInNext("/share/bot/abc/../../app")).toBeNull();
});

it.each(["team", "starter"])("keeps the selected %s plan through signup and sign-in", (plan) => {
  for (const interval of ["year", "month"]) {
    const target = planDestination(new URLSearchParams({ plan, interval }));
    expect(signInNext(target)).toBe("/app?plans&plan=" + plan + "&interval=" + interval);
    expect(newAccountDestination(target)).toBe(target);
  }
  expect(signInNext("/app?plans&plan=" + plan + "&interval=year&next=//example.com")).toBeNull();
});

it("preserves a catalog confirmation through login and signup", () => {
  const path = "/app?templates=demo-anh-bia";
  expect(signInNext(path)).toBe(path);
  expect(newAccountDestination(path)).toBe(path);
  for (const value of [path + "&next=evil", "/app?templates=%2Fother", "/app?templates="])
    expect(signInNext(value)).toBeNull();
});
