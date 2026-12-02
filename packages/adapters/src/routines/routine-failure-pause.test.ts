import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  pauseRoutineAfterRepeatedFailures,
  ROUTINE_FAILURE_PAUSE_AFTER,
} from "./routine-failure-pause.js";

function fakeDeps(userLocale?: string | null) {
  const messageCreate = vi.fn(async ({ data }: { data: { text?: string; blocks?: unknown } }) => ({
    id: "msg-1",
    seq: 1,
    createdAt: new Date("2026-04-01T00:00:00.000Z"),
    ...data,
  }));
  const failingRuns = Array.from({ length: ROUTINE_FAILURE_PAUSE_AFTER }, () => ({
    status: "failed",
    error: "Request timed out.",
  }));
  const prisma = {
    $executeRaw: vi.fn(async () => 0),
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    routine: {
      findUnique: vi.fn(async () => ({
        active: true,
        userId: "user-1",
        name: "Báo cáo sáng",
        failurePausedAt: null,
        threadId: null,
        spaceId: "space-1",
      })),
      update: vi.fn(async () => ({})),
    },
    run: {
      findMany: vi.fn(async () => failingRuns),
    },
    bot: {
      findUnique: vi.fn(async () => ({
        id: "bot-1",
        thread: { id: "thread-1" },
      })),
    },
    user: {
      findUnique: vi.fn(async () => (userLocale === undefined ? null : { locale: userLocale })),
    },
    thread: {
      update: vi.fn(async () => ({ nextMessageSeq: 1, nextEventSeq: 1, spaceId: "space-1" })),
    },
    message: {
      create: messageCreate,
    },
    event: {
      create: vi.fn(async () => ({
        seq: 1,
        createdAt: new Date("2026-04-01T00:00:00.000Z"),
      })),
    },
  } as unknown as PrismaClient;

  const events: Pick<ThreadEvents, "notify" | "publishSpaceChange"> = {
    notify: vi.fn(),
    publishSpaceChange: vi.fn(),
  };

  return { prisma, events, messageCreate };
}

describe("pauseRoutineAfterRepeatedFailures localization", () => {
  it.each([
    ["vi", "Tôi đã tạm dừng tác vụ **Báo cáo sáng** vì 5 lần chạy gần nhất đều thất bại:"],
    [null, "Tôi đã tạm dừng tác vụ **Báo cáo sáng** vì 5 lần chạy gần nhất đều thất bại:"],
    ["en", "I paused the **Báo cáo sáng** routine because its last 5 runs failed:"],
  ] as const)("posts pause notice in %s when userLocale is passed", async (locale, expected) => {
    const { prisma, events, messageCreate } = fakeDeps("en");

    await pauseRoutineAfterRepeatedFailures(
      { prisma, events },
      {
        routineId: "routine-1",
        userId: "user-1",
        spaceId: "space-1",
        botId: "bot-1",
        userLocale: locale,
      },
      new Date("2026-04-01T00:00:00.000Z"),
    );

    expect(messageCreate).toHaveBeenCalledOnce();
    const created = messageCreate.mock.calls[0]?.[0]?.data as { blocks?: Array<{ text?: string }> };
    expect(created.blocks?.[0]?.text).toContain(expected);
  });

  it("looks up user.locale when userLocale is omitted", async () => {
    const { prisma, events, messageCreate } = fakeDeps("en");

    await pauseRoutineAfterRepeatedFailures(
      { prisma, events },
      {
        routineId: "routine-1",
        userId: "user-1",
        spaceId: "space-1",
        botId: "bot-1",
      },
      new Date("2026-04-01T00:00:00.000Z"),
    );

    const created = messageCreate.mock.calls[0]?.[0]?.data as { blocks?: Array<{ text?: string }> };
    expect(created.blocks?.[0]?.text).toContain(
      "I paused the **Báo cáo sáng** routine because its last 5 runs failed:",
    );
  });
});
