import * as z from "zod";
import { Id } from "../ids.js";
import {
  BOT_DESCRIPTION_MAX_LENGTH,
  BOT_INSTRUCTIONS_MAX_LENGTH,
  BOT_NAME_MAX_LENGTH,
  BotSchema,
} from "./bot.js";
import { BotAvatarSetSchema, BotAvatarValueSchema } from "./bot-avatar.js";
import { OfficialPackageRefSchema } from "./template-catalog.js";

/** Import keys a shared bot is recorded under; agent imports cannot use them. */
export const BOT_SHARE_IMPORT_KEY_PREFIX = "bot-share:";

export const BOT_SHARE_MAX_RECIPIENTS_LIMIT = 1000;
export const BOT_SHARE_MAX_ALLOWED_EMAILS = 200;
export const BOT_SHARE_MAX_SKILLS = 50;
export const BOT_SHARE_MAX_ROUTINES = 50;
export const BOT_SHARE_TOKEN_MAX_LENGTH = 128;

export const BotShareTokenSchema = z
  .string()
  .trim()
  .min(16)
  .max(BOT_SHARE_TOKEN_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid share token.");

export const BotShareStatusSchema = z.enum(["active", "full", "expired", "revoked"]);
export type BotShareStatus = z.infer<typeof BotShareStatusSchema>;

export const BotShareErrorCodeSchema = z.enum([
  "BOT_SHARE_NOT_FOUND",
  "BOT_SHARE_REVOKED",
  "BOT_SHARE_EXPIRED",
  "BOT_SHARE_FULL",
  "BOT_SHARE_EMAIL_UNVERIFIED",
  "BOT_SHARE_EMAIL_NOT_ALLOWED",
  "BOT_SHARE_ALREADY_CLAIMED",
]);
export type BotShareErrorCode = z.infer<typeof BotShareErrorCodeSchema>;

export const BotShareSkillSnapshotSchema = z.strictObject({
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(2000),
  content: z.string().min(1).max(100_000),
});
export type BotShareSkillSnapshot = z.infer<typeof BotShareSkillSnapshotSchema>;

export const BotShareRoutineSnapshotSchema = z.strictObject({
  name: z.string().min(1).max(120),
  prompt: z.string().min(1).max(10_000),
  crons: z.array(z.string().min(1).max(120)).min(1).max(10),
  timezone: z.string().min(1).max(80).default("UTC"),
});
export type BotShareRoutineSnapshot = z.infer<typeof BotShareRoutineSnapshotSchema>;

/**
 * Frozen, allowlisted bot snapshot captured when a share link is created.
 * Strict object with no fields for secrets, Vault credentials, connections, API keys,
 * chat history, memory, files, models, MCP servers, or computer state.
 */
const LegacyShareSnapshot = z.strictObject({
  version: z.literal(1),
  name: z.string().min(1).max(BOT_NAME_MAX_LENGTH),
  description: z.string().max(BOT_DESCRIPTION_MAX_LENGTH),
  instructions: z.string().max(BOT_INSTRUCTIONS_MAX_LENGTH),
  color: BotAvatarValueSchema,
  avatarSet: BotAvatarSetSchema.optional(),
  skills: z.array(BotShareSkillSnapshotSchema).max(BOT_SHARE_MAX_SKILLS),
  routines: z.array(BotShareRoutineSnapshotSchema).max(BOT_SHARE_MAX_ROUTINES),
});
export const BotShareSnapshotV2Schema = LegacyShareSnapshot.extend({
  version: z.literal(2),
  skills: z
    .array(BotShareSkillSnapshotSchema.extend({ basedOn: OfficialPackageRefSchema.optional() }))
    .max(BOT_SHARE_MAX_SKILLS),
  official: OfficialPackageRefSchema.optional(),
  officialInstructions: z.boolean().optional(),
  officialRoutines: z
    .array(
      BotShareRoutineSnapshotSchema.omit({ prompt: true }).extend({
        originalName: z.string().min(1).max(80),
      }),
    )
    .max(BOT_SHARE_MAX_ROUTINES)
    .optional(),
  plugins: z
    .array(
      z.strictObject({
        kind: z.literal("plugin"),
        ref: z.string().regex(/^[a-f0-9]{64}$/),
        name: z.string().min(1).max(200),
        version: z.string().max(100).nullable(),
        access: z.literal("free"),
        skills: z.array(z.string().min(1).max(80)).max(BOT_SHARE_MAX_SKILLS),
      }),
    )
    .max(BOT_SHARE_MAX_SKILLS)
    .optional(),
}).superRefine((snapshot, ctx) => {
  if (!snapshot.official && (snapshot.officialInstructions || snapshot.officialRoutines?.length))
    ctx.addIssue({
      code: "custom",
      path: ["official"],
      message: "Official content needs its package reference.",
    });
  if (snapshot.routines.length + (snapshot.officialRoutines?.length ?? 0) > BOT_SHARE_MAX_ROUTINES)
    ctx.addIssue({ code: "custom", path: ["routines"], message: "Too many shared routines." });
  const pluginSkills =
    snapshot.plugins?.reduce((count, plugin) => count + plugin.skills.length, 0) ?? 0;
  if (snapshot.skills.length + pluginSkills > BOT_SHARE_MAX_SKILLS)
    ctx.addIssue({ code: "custom", path: ["skills"], message: "Too many shared skills." });
});
export const BotShareSnapshotSchema = z.discriminatedUnion("version", [
  LegacyShareSnapshot,
  BotShareSnapshotV2Schema,
]);
export type BotShareSnapshotV2 = z.infer<typeof BotShareSnapshotV2Schema>;
export type BotShareSnapshot = z.infer<typeof BotShareSnapshotSchema>;

export const BotFileSchema = z.strictObject({
  format: z.literal("vnbot.bot"),
  snapshot: BotShareSnapshotSchema,
});
export type BotFile = z.infer<typeof BotFileSchema>;
// Bounds the read before parsing, including UTF-8 and JSON escapes for a full snapshot.
export const BOT_FILE_MAX_BYTES = 36 * 1024 * 1024;

const allowedEmailSchema = z.string().trim().toLowerCase().max(254).email();

export const CreateBotShareInput = z.strictObject({
  botId: Id,
  maxRecipients: z.number().int().min(1).max(BOT_SHARE_MAX_RECIPIENTS_LIMIT),
  allowedEmails: z.array(allowedEmailSchema).max(BOT_SHARE_MAX_ALLOWED_EMAILS).optional(),
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  skillIds: z.array(Id).max(BOT_SHARE_MAX_SKILLS).optional(),
});
export type CreateBotShareInput = z.infer<typeof CreateBotShareInput>;

export const BotShareSummarySchema = z.object({
  id: Id,
  title: z.string(),
  botIds: z.array(Id),
  maxRecipients: z.number().int().positive(),
  claimedCount: z.number().int().nonnegative(),
  allowedEmails: z.array(z.string()),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  status: BotShareStatusSchema,
  createdAt: z.string(),
});
export type BotShareSummary = z.infer<typeof BotShareSummarySchema>;

export const CreateBotShareOutput = z.object({
  share: BotShareSummarySchema,
  url: z.string().url(),
});
export type CreateBotShareOutput = z.infer<typeof CreateBotShareOutput>;

export const BotSharePreviewItemSchema = z.object({
  needs: z.array(z.string()).optional(),
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  color: z.string(),
  avatarSet: BotAvatarSetSchema.optional(),
  skills: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      content: z.string(),
    }),
  ),
  routines: z.array(
    z.object({
      name: z.string(),
      prompt: z.string(),
      crons: z.array(z.string()),
      timezone: z.string(),
    }),
  ),
});
export type BotSharePreviewItem = z.infer<typeof BotSharePreviewItemSchema>;

export const BotSharePreviewSchema = z.object({
  requiresPlan: z.boolean().optional(),
  shareId: Id,
  title: z.string(),
  sharedByName: z.string(),
  maxRecipients: z.number().int().positive(),
  claimedCount: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  /** Ordered bot snapshots in this share; single-bot today, multi-bot team later. */
  items: z.array(BotSharePreviewItemSchema).min(1),
  alreadyImportedBotId: Id.nullable(),
  alreadyImportedSpaceId: Id.nullable(),
});
export type BotSharePreview = z.infer<typeof BotSharePreviewSchema>;

export const ImportBotShareOutput = z.object({
  bot: BotSchema,
  bots: z.array(BotSchema).min(1),
  /** False when this recipient already imported this link and the existing bot is returned. */
  created: z.boolean(),
});
export type ImportBotShareOutput = z.infer<typeof ImportBotShareOutput>;

export function botShareErrorCode(error: unknown): BotShareErrorCode | null {
  if (!error || typeof error !== "object") return null;
  const code = "code" in error && typeof error.code === "string" ? error.code : null;
  if (!code) return null;
  const parsed = BotShareErrorCodeSchema.safeParse(code);
  return parsed.success ? parsed.data : null;
}
