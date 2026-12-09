import { describe, expect, it } from "vitest";
import { ADMIN_USAGE, formatAdminResult, parseAdminArgs } from "./commands.js";

describe("parseAdminArgs", () => {
  it("reads the webhook key command with its flags in any position", () => {
    expect(parseAdminArgs(["bot", "webhook-key", "bot_1"])).toMatchObject({ json: false });
    expect(parseAdminArgs(["--json", "bot", "webhook-key", "bot_1", "--rotate"])).toMatchObject({
      json: true,
    });
  });

  it.each([
    ["account", "delete", "person@example.test"],
    ["billing", "cancel", "person@example.test", "org_1"],
    ["billing", "refund", "person@example.test", "EXAMPLE-0001"],
    ["billing", "simulate-prepaid", "VNBABC12345"],
    ["billing", "simulate-prepaid", "VNBABC12345", "299000"],
  ])("accepts %s %s previews and confirmations", (...args) => {
    expect(parseAdminArgs(args)).toMatchObject({ json: false });
    expect(parseAdminArgs([...args, "--confirm", "--json"])).toMatchObject({ json: true });
  });

  it("reads account password-reset with email or userId and optional mode flags", () => {
    expect(parseAdminArgs(["account", "password-reset", "person@example.test"])).toMatchObject({
      json: false,
    });
    expect(parseAdminArgs(["account", "password-reset", "user_1", "--stdin"])).toMatchObject({
      json: false,
    });
    expect(
      parseAdminArgs(["account", "password-reset", "user_1", "--generate", "--json"]),
    ).toMatchObject({ json: true });
  });

  it("previews a refund without naming the invoice", () => {
    expect(parseAdminArgs(["billing", "refund", "person@example.test"])).toMatchObject({
      json: false,
    });
  });

  it.each([
    [[]],
    [["bot"]],
    [["bot", "webhook-key"]],
    [["bot", "webhook-key", "bot_1", "extra"]],
    [["bot", "webhook-key", "bot 1"]],
    [["bot", "webhook-key", "bot_1", "--force"]],
    [["bot", "webhook-key", "bot_1", "--rotate=yes"]],
    [["bots", "webhook-key", "bot_1"]],
    [["account", "delete", "bad-email", "--confirm"]],
    [["account", "password-reset"]],
    [["account", "password-reset", "bad@email"]],
    [["account", "password-reset", "user 1"]],
    [["account", "password-reset", "user_1", "extra"]],
    [["account", "password-reset", "user_1", "--stdin", "--generate"]],
    [["billing", "cancel", "person@example.test", "a", "b", "--confirm"]],
    [["billing", "refund", "person@example.test", "--confirm"]],
    [["billing", "simulate-prepaid"]],
    [["billing", "simulate-prepaid", "VNBABC12345", "0"]],
    [["billing", "simulate-prepaid", "VNBABC12345", "not-a-number"]],
    [["access", "grant", "person@example.test", "13"]],
  ])("refuses %j", (argv) => {
    expect(parseAdminArgs(argv)).toBeNull();
  });

  it("lists every command in the usage text", () => {
    expect(ADMIN_USAGE).toContain("bot webhook-key <bot-id> [--rotate]");
    expect(ADMIN_USAGE).toContain("billing simulate-prepaid <order-code> [<amount-minor>]");
    expect(ADMIN_USAGE).toContain("account password-reset <email|userId> [--stdin | --generate]");
  });
});

describe("formatAdminResult", () => {
  const result = {
    text: "https://app.example.test/api/v1/bots/bot_1/webhook\nkey",
    json: { botId: "bot_1", url: "https://app.example.test/api/v1/bots/bot_1/webhook", key: "key" },
  };

  it("prints text for a person and one JSON line for a program", () => {
    expect(formatAdminResult(result, false)).toBe(`${result.text}\n`);
    expect(JSON.parse(formatAdminResult(result, true))).toEqual(result.json);
    expect(formatAdminResult(result, true).trim().split("\n")).toHaveLength(1);
  });
});

it("accepts independent gift policies and rejects malformed expiry dates", () => {
  const args = ["catalog", "gift", "org-example", "demo-doi-chieu"];
  for (const ownership of ["owns", "no-ownership"])
    for (const policy of ["none", "while-plan", "forever", "2028-02-29"])
      expect(parseAdminArgs([...args, ownership, policy])).not.toBeNull();
  expect(parseAdminArgs([...args, "owns", "2027-02-29"])).toBeNull();
});
