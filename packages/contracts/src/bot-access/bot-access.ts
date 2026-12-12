import * as z from "zod";
import { Id } from "../ids.js";

/** The longest key name; the auth library's plugin is configured with it too. */
export const API_KEY_NAME_LIMIT = 64;

export const ApiKeySchema = z.object({
  id: Id,
  name: z.string(),
  spaceId: Id,
  botId: Id.nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type ApiKey = z.infer<typeof ApiKeySchema>;

/** The only time the key itself is sent; the server keeps a hash. */
export const CreatedApiKeySchema = ApiKeySchema.extend({ key: z.string() });
export type CreatedApiKey = z.infer<typeof CreatedApiKeySchema>;

export const ApiKeyNameSchema = z.string().trim().min(1).max(API_KEY_NAME_LIMIT);

/**
 * A task's state as the public API reports it. `needs_input` waits on an answer or approval:
 * send a follow-up message to answer, or open the chat for anything else.
 */
export const TaskStatusSchema = z.enum([
  "working",
  "needs_input",
  "completed",
  "failed",
  "cancelled",
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const PublicTaskSchema = z.object({
  id: Id,
  object: z.literal("task"),
  bot_id: Id,
  status: TaskStatusSchema,
  /** The bot's replies for this task, joined in order. */
  output: z.string(),
  /** What the bot asked, while the task needs input. */
  question: z.string().nullable(),
  error: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type PublicTask = z.infer<typeof PublicTaskSchema>;
