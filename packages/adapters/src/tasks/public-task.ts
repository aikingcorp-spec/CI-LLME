import type { PublicTask, TaskStatus } from "@rakazo/contracts";
import { MessageBlock } from "@rakazo/contracts";
import { storedMessageBlocks } from "@rakazo/db";

const RUN_TASK_STATUS: Record<string, TaskStatus> = {
  queued: "working",
  leased: "working",
  running: "working",
  waiting_input: "needs_input",
  waiting_takeover: "needs_input",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

/** A task follows its newest run; a task whose run is not written yet is still starting. */
export function publicTaskStatus(runStatus: string | undefined): TaskStatus {
  return (runStatus && RUN_TASK_STATUS[runStatus]) || "working";
}

function questionOf(stored: MessageBlock, runStatus: string): string | null {
  if (stored.kind !== "ask" && stored.kind !== "choice" && stored.kind !== "tool_question")
    return null;
  const parsed = MessageBlock.safeParse(stored);
  if (!parsed.success) return null;
  const block = parsed.data;
  if (runStatus === "running" && block.kind === "tool_question")
    return block.status === "pending" && Date.parse(block.expiresAt) > Date.now()
      ? block.question.message
      : null;
  if (runStatus !== "waiting_input") return null;
  if (block.kind === "ask" && block.status !== "answered" && !block.dismissed && !block.expired)
    return block.text;
  if (block.kind === "choice" && !block.answerId) {
    const options = block.options.map((option) => `${option.letter}. ${option.label}`);
    return [block.question, ...options].join("\n");
  }
  return null;
}

type TaskRow = { id: string; botId: string; createdAt: Date; updatedAt: Date };
type RunRow = { id?: string; status: string; updatedAt: Date };
type ReplyRow = { id: string; runId?: string | null; blocks: unknown; createdAt?: Date };

/** What the public API says about a task: its newest run's state and the bot's replies. */
export function publicTaskView(task: TaskRow, runs: RunRow[], replies: ReplyRow[]): PublicTask {
  const latest = runs.at(-1);
  const runStatus = publicTaskStatus(latest?.status);
  let updatedAt = task.updatedAt;
  for (const run of runs) if (run.updatedAt > updatedAt) updatedAt = run.updatedAt;
  const texts: string[] = [];
  let question: string | null = null;
  for (const reply of replies) {
    if (reply.createdAt && reply.createdAt > updatedAt) updatedAt = reply.createdAt;
    for (const block of storedMessageBlocks(reply)) {
      // Older rows may hold a text block without its text.
      if (block.kind === "text" && typeof block.text === "string" && block.text.trim())
        texts.push(block.text.trim());
      if (latest && reply.runId === latest.id)
        question = questionOf(block, latest.status) ?? question;
    }
  }
  const status = latest?.status === "running" && question !== null ? "needs_input" : runStatus;
  return {
    id: task.id,
    object: "task",
    bot_id: task.botId,
    status,
    output: texts.join("\n\n"),
    question: status === "needs_input" ? question : null,
    error: status === "failed" ? "The bot could not finish this task" : null,
    created_at: task.createdAt.toISOString(),
    updated_at: updatedAt.toISOString(),
  };
}
