import { describe, expect, it } from "vitest";
import {
  BUILTIN_AGENT_TOOL_NAMES,
  selectBuiltinToolsForRun,
  unavailableBuiltinToolReasons,
} from "./run-tool-selection.js";

const none: { name: string }[] = [];

describe("unavailableBuiltinToolReasons", () => {
  it("explains a group thread's missing message_bot and points to handoff_to_bot", () => {
    const reasons = unavailableBuiltinToolReasons({ groupId: "g", trigger: "user" }, [
      { name: "handoff_to_bot" },
    ]);

    expect(reasons.message_bot).toBe(
      "message_bot is not available in group threads. Use handoff_to_bot with the group_id and the member's bot_id instead.",
    );
  });

  it("does not point to handoff_to_bot when the run was not offered it", () => {
    const reasons = unavailableBuiltinToolReasons({ groupId: "g", trigger: "user" }, none);

    expect(reasons.message_bot).toBe("message_bot is not available in group threads.");
  });

  it("explains a creation intro's missing tools and keeps ask_user and update_bot out of it", () => {
    const reasons = unavailableBuiltinToolReasons({ groupId: null, trigger: "created" }, none);

    expect(reasons.message_user).toBe(
      "message_user is not available until the user says what this bot is for. Use ask_user.",
    );
    expect(reasons).not.toHaveProperty("ask_user");
    expect(reasons).not.toHaveProperty("update_bot");
  });

  it("explains a background run's dropped messaging and media tools", () => {
    const reasons = unavailableBuiltinToolReasons({ groupId: null, trigger: "tickets" }, none);

    expect(reasons.message_bot).toBe(
      "message_bot is not available in a background run. Report through ticket_comment instead.",
    );
    expect(reasons.generate_image).toBe(
      "generate_image is not available in a background run. Report through ticket_comment instead.",
    );
  });

  it("explains a tool the bot turned off", () => {
    const reasons = unavailableBuiltinToolReasons(
      { groupId: null, trigger: "user", disabledBuiltinTools: ["message_user"] },
      none,
    );

    expect(reasons.message_user).toBe("message_user is turned off for this bot.");
  });

  it("gives a creation intro's disabled tool the creation reason first", () => {
    const reasons = unavailableBuiltinToolReasons(
      { groupId: null, trigger: "created", disabledBuiltinTools: ["message_user"] },
      none,
    );

    expect(reasons.message_user).toBe(
      "message_user is not available until the user says what this bot is for. Use ask_user.",
    );
  });

  it("explains computer tools when no computer is configured while respecting higher-priority reasons", () => {
    const reasons = unavailableBuiltinToolReasons(
      {
        groupId: null,
        trigger: "user",
        disabledBuiltinTools: ["read_file"],
        computerAvailable: false,
      },
      none,
    );

    expect(reasons.shell).toBe(
      "shell requires a computer, and this bot cannot use one in this run.",
    );
    expect(reasons.attach_file).toBe(
      "attach_file requires a computer, and this bot cannot use one in this run.",
    );
    expect(reasons.read_file).toBe("read_file is turned off for this bot.");
    expect(reasons).not.toHaveProperty("web_search");
  });

  it("gives no reason to a tool that was offered", () => {
    const reasons = unavailableBuiltinToolReasons(
      { groupId: "g", trigger: "tickets", disabledBuiltinTools: ["message_user"] },
      [{ name: "message_bot" }, { name: "message_user" }],
    );

    expect(reasons).not.toHaveProperty("message_bot");
    expect(reasons).not.toHaveProperty("message_user");
  });

  it("gives no reason to a name that is not a built-in", () => {
    const reasons = unavailableBuiltinToolReasons(
      { groupId: "g", trigger: "tickets", disabledBuiltinTools: ["not_a_tool"] },
      none,
    );

    expect(reasons).not.toHaveProperty("not_a_tool");
    for (const name of Object.keys(reasons)) expect(BUILTIN_AGENT_TOOL_NAMES.has(name)).toBe(true);
  });
});

it("keeps credential and wallet tools without directing a computerless run to the desktop", () => {
  const tools = (computerAvailable: boolean) =>
    selectBuiltinToolsForRun({
      computerAvailable,
      graphicalToolsAllowed: computerAvailable,
      paymentWalletEnabled: true,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
    });
  const desktop = tools(true);
  const withoutComputer = tools(false);
  for (const name of ["request_secret", "generate_secret", "purchase_status"]) {
    const tool = withoutComputer.find((item) => item.name === name);
    expect(tool?.description).toBeTruthy();
    expect(tool?.description).not.toMatch(/browser_act|request_takeover|shell commands/);
    expect(tool?.inputSchema).toEqual(desktop.find((item) => item.name === name)?.inputSchema);
  }
  expect(desktop.find((item) => item.name === "request_secret")?.description).toContain(
    "request_takeover",
  );
});

it("hides bot computer tools when no computer is configured while keeping user computer and non-computer tools", () => {
  const offered = selectBuiltinToolsForRun({
    computerAvailable: false,
    graphicalToolsAllowed: false,
    pageBrowserAllowed: false,
    groupId: null,
    trigger: "user",
    semanticMemoryEnabled: false,
    messagingChannelRun: false,
    userComputer: true,
  }).map((tool) => tool.name);

  for (const name of [
    "shell",
    "read_file",
    "write_file",
    "list_files",
    "attach_file",
    "render_plot",
    "request_takeover",
  ])
    expect(offered).not.toContain(name);
  expect(offered).toContain("web_search");
  expect(offered).toContain("save_page");
  expect(offered).toContain("user_computer_shell");
});
