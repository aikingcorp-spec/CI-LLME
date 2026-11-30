import { describe, expect, it } from "vitest";
import { AgentImportCreateInput } from "../integrations/agent-import.js";
import {
  BOT_SHARE_IMPORT_KEY_PREFIX,
  BotShareSnapshotSchema,
  BotShareTokenSchema,
  botShareErrorCode,
  CreateBotShareInput,
} from "./bot-share.js";

describe("bot-share contracts", () => {
  it("accepts a valid allowlisted snapshot and rejects unknown sensitive fields", () => {
    const valid = BotShareSnapshotSchema.parse({
      version: 1,
      name: "Sales Coach",
      description: "Helps qualify leads",
      instructions: "Always ask clarifying questions.",
      color: "#2A92FE",
      avatarSet: "vnbot",
      skills: [
        {
          name: "Lead Intake",
          description: "Collects discovery notes",
          content: "---\nname: Lead Intake\ndescription: Collects discovery notes\n---\nSteps",
        },
      ],
      routines: [
        {
          name: "Morning brief",
          prompt: "Summarize pipeline changes",
          crons: ["0 8 * * 1-5"],
          timezone: "Asia/Ho_Chi_Minh",
        },
      ],
    });
    expect(valid.name).toBe("Sales Coach");

    for (const forbidden of [
      { secrets: [{ name: "API_KEY", value: "sk-123" }] },
      { vaultCredentials: ["cred-1"] },
      { connections: ["gmail"] },
      { memory: ["private note"] },
      { messages: ["hi"] },
      { apiKey: "secret" },
      { modelProvider: "openai" },
    ]) {
      expect(BotShareSnapshotSchema.safeParse({ ...valid, ...forbidden }).success).toBe(false);
    }

    expect(
      BotShareSnapshotSchema.safeParse({
        ...valid,
        routines: [{ ...valid.routines[0], webhookEnabled: true }],
      }).success,
    ).toBe(false);
  });

  it("normalizes allowed emails and enforces positive maxRecipients", () => {
    const parsed = CreateBotShareInput.parse({
      botId: "bot-1",
      maxRecipients: 5,
      allowedEmails: [" Alice@Example.TEST ", "bob@example.test"],
      expiresAt: "2027-01-01T00:00:00.000Z",
    });
    expect(parsed.allowedEmails).toEqual(["alice@example.test", "bob@example.test"]);

    expect(CreateBotShareInput.safeParse({ botId: "bot-1", maxRecipients: 0 }).success).toBe(false);
    expect(CreateBotShareInput.safeParse({ botId: "bot-1", maxRecipients: -1 }).success).toBe(
      false,
    );
    expect(CreateBotShareInput.safeParse({ botId: "bot-1", maxRecipients: 1.5 }).success).toBe(
      false,
    );
    expect(
      CreateBotShareInput.safeParse({
        botId: "bot-1",
        maxRecipients: 2,
        allowedEmails: ["not-an-email"],
      }).success,
    ).toBe(false);
  });

  it("validates opaque share tokens and reserves the bot-share import key prefix", () => {
    expect(BotShareTokenSchema.safeParse("abc_123-XYZ9876543210").success).toBe(true);
    expect(BotShareTokenSchema.safeParse("short").success).toBe(false);
    expect(BotShareTokenSchema.safeParse("contains space 1234567890").success).toBe(false);

    const reserved = AgentImportCreateInput.safeParse({
      importKey: `${BOT_SHARE_IMPORT_KEY_PREFIX}share-1`,
      files: [{ path: "SOUL.md", content: "Hello" }],
      name: "Bot",
      selection: { instructions: [], memory: [], skills: [] },
    });
    expect(reserved.success).toBe(false);
  });

  it("extracts recognized bot share error codes", () => {
    expect(botShareErrorCode({ code: "BOT_SHARE_FULL" })).toBe("BOT_SHARE_FULL");
    expect(botShareErrorCode({ code: "BOT_SHARE_EMAIL_NOT_ALLOWED" })).toBe(
      "BOT_SHARE_EMAIL_NOT_ALLOWED",
    );
    expect(botShareErrorCode({ code: "OTHER_ERROR" })).toBeNull();
    expect(botShareErrorCode(null)).toBeNull();
  });
});
