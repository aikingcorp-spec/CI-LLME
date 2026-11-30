import type { ConnectorRegistry } from "@rakazo/adapters";
import type { Actor, ConnectionCatalogItem, MessageBlock } from "@rakazo/contracts";
import {
  appConnectCard,
  connectedAppBlock,
  matchAppCatalog,
  serverCopyLocale,
  translateServerCopy,
} from "@rakazo/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  changeMessageBlocks,
  createThreadMessageInTransaction,
  IsolationError,
  storedMessageBlocks,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { requireBotThread } from "../bots/bot-thread.js";
import { resolveThreadTarget } from "../threads/thread-target.js";

/**
 * First-run conversational onboarding, seeded deterministically into the bot's
 * thread: greeting, a focus choice, and available app cards the user authorizes
 * inline. Focus must not rename the bot. No model tokens are spent.
 */

type OnboardingDeps = {
  prisma: PrismaClient;
  events: ThreadEvents;
  connectors: ConnectorRegistry;
};

type FocusOption = {
  id: string;
  letter: string;
  label: string;
  summary: string;
  apps: string[];
};

const FOCUS_OPTIONS: FocusOption[] = [
  {
    id: "day",
    letter: "A",
    label: "Day-to-day work",
    summary: "Slack, calendar, and email",
    apps: ["slack", "gmail", "googlecalendar"],
  },
  {
    id: "inbox",
    letter: "B",
    label: "Inbox & email",
    summary: "email and calendar",
    apps: ["gmail", "googlecalendar", "slack"],
  },
  {
    id: "research",
    letter: "C",
    label: "Research & writing",
    summary: "the web, notes, and docs",
    apps: ["hackernews", "notion", "googledocs"],
  },
  {
    id: "everything",
    letter: "D",
    label: "A bit of everything",
    summary: "Slack, calendar, and email",
    apps: ["slack", "gmail", "googlecalendar"],
  },
];

const ONBOARDING_CATALOGS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  vi: {
    "What do you want me on first?": "Bạn muốn mình làm gì trước?",
    "Day-to-day work": "Công việc hằng ngày",
    "Inbox & email": "Hộp thư & email",
    "Research & writing": "Nghiên cứu & viết",
    "A bit of everything": "Mỗi thứ một chút",
    "Slack, calendar, and email": "Slack, lịch và email",
    "email and calendar": "email và lịch",
    "the web, notes, and docs": "web, ghi chú và tài liệu",
    "Got it. {summary}. I’ll see what’s already connected so I don’t make you set something up twice.":
      "Đã hiểu. {summary}. Mình sẽ xem những gì đã kết nối sẵn để bạn không phải thiết lập lại hai lần.",
    "What would you like to work on first?": "Bạn muốn bắt đầu làm việc gì trước?",
    "{named} are a good place to start. Connect them here and I’ll use what you already have.":
      "{named} là điểm khởi đầu phù hợp. Kết nối tại đây để mình dùng những gì bạn đã có.",
    "Hit those {count} and I’ll start pulling the picture.":
      "Kết nối {count} ứng dụng đó rồi mình sẽ bắt đầu tổng hợp thông tin.",
    one: "1",
    two: "2",
    three: "3",
  },
};

async function loadSavedUserLocale(
  prisma: PrismaClient,
  userId: string,
): Promise<string | null | undefined> {
  try {
    const user = await prisma.user?.findUnique?.({
      where: { id: userId },
      select: { locale: true },
    });
    return user?.locale;
  } catch {
    return undefined;
  }
}

function formatNameList(names: string[], savedLocale: unknown): string {
  if (names.length <= 1) return names[0] ?? "";
  const conjunction = serverCopyLocale(savedLocale) === "vi" ? " và " : ", and ";
  return `${names.slice(0, -1).join(", ")}${conjunction}${names.at(-1)}`;
}

async function post(
  deps: OnboardingDeps,
  target: { spaceId: string; botId: string; threadId: string },
  blocks: MessageBlock[],
  markUnread = true,
): Promise<string> {
  const committed = await deps.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const message = await createThreadMessageInTransaction(tx, {
      threadId: target.threadId,
      role: "bot",
      markUnread,
      blocks,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return { message, event };
  });
  await deps.events.notify(target.threadId, committed.event.seq);
  return committed.message.id;
}

/** Every managed provider's apps; a provider that fails or takes over 15s is left out. */
export async function managedAppCatalog(
  connectors: ConnectorRegistry,
  actor: Actor,
  operationId: string,
  botId?: string,
  timeoutMs = 15_000,
): Promise<ConnectionCatalogItem[]> {
  const signal = AbortSignal.timeout(timeoutMs);
  // A provider may ignore the signal, so the wait itself gives up when it fires.
  const givenUp = new Promise<ConnectionCatalogItem[]>((resolve) => {
    signal.addEventListener("abort", () => resolve([]), { once: true });
  });
  const catalogs = await Promise.all(
    connectors.managedProviders().map((provider) =>
      Promise.race([
        provider
          .catalog({
            operationId,
            traceId: operationId,
            spaceId: actor.spaceId,
            userId: actor.userId,
            botId,
            signal,
          })
          .catch(() => []),
        givenUp,
      ]),
    ),
  );
  return catalogs.flat();
}

/** Sentinel answerId for a focus card the user dismissed without choosing. */
export const FOCUS_DISMISSED_ANSWER_ID = "_dismissed";

export async function startOnboarding(
  deps: OnboardingDeps,
  actor: Actor,
  botId: string,
): Promise<void> {
  const { thread } = await requireBotThread(deps, actor, botId);
  const existing = await deps.prisma.message.count({ where: { threadId: thread.id } });
  if (existing > 0) return;
  // The focus card is posted later via promptFocus so non-first bots can wait ~10s for
  // free typing, or skip if the user already engaged.
}

/** A focus card, or a question the bot asked itself; either way the thread already asks. */
function messageHasChoiceOrAsk(blocks: MessageBlock[]): boolean {
  return blocks.some((block) => block.kind === "choice" || block.kind === "ask");
}

function messageHasPendingChoice(blocks: MessageBlock[]): boolean {
  return blocks.some((block) => block.kind === "choice" && !block.answerId);
}

export async function promptFocus(
  deps: OnboardingDeps,
  actor: Actor,
  botId: string,
): Promise<void> {
  const [{ bot, thread }, savedLocale] = await Promise.all([
    requireBotThread(deps, actor, botId),
    loadSavedUserLocale(deps.prisma, actor.userId),
  ]);
  const target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  const t = (message: string, values?: Record<string, string | number>) =>
    translateServerCopy(savedLocale, ONBOARDING_CATALOGS, message, values);
  const blocks: MessageBlock[] = [
    {
      kind: "choice",
      question: t("What do you want me on first?"),
      options: FOCUS_OPTIONS.map(({ id, letter, label }) => ({ id, letter, label: t(label) })),
    },
  ];
  // Check + insert + event in one transaction so concurrent promptFocus calls
  // cannot duplicate cards, and a concurrent user send cannot publish first.
  const committed = await deps.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT id FROM threads WHERE id = ${thread.id} FOR UPDATE`;
    const recent = await tx.message.findMany({
      where: { threadId: thread.id },
      select: { id: true, role: true, blocks: true },
      orderBy: { createdAt: "asc" },
    });
    if (recent.some((message) => message.role === "user")) return null;
    if (recent.some((message) => messageHasChoiceOrAsk(storedMessageBlocks(message)))) return null;
    // A bot whose creation intro is running asks what it is for itself (see enqueueBotIntroRun).
    const intro = await tx.run.findFirst({
      where: {
        threadId: thread.id,
        trigger: "created",
        status: { notIn: ["failed", "cancelled"] },
      },
      select: { id: true },
    });
    if (intro) return null;
    const message = await createThreadMessageInTransaction(tx, {
      threadId: target.threadId,
      role: "bot",
      markUnread: false,
      blocks,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks },
    });
    return { message, event };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (!committed) return;
  await deps.events.notify(target.threadId, committed.event.seq);
}

/** Answer the first pending choice and notify after the transaction commits. */
async function answerPendingChoice(
  deps: OnboardingDeps,
  target: { spaceId: string; botId: string; threadId: string },
  mapBlock: (block: MessageBlock) => MessageBlock,
): Promise<boolean> {
  const claimed = await deps.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
    const recent = await tx.message.findMany({
      where: { threadId: target.threadId },
      orderBy: { createdAt: "asc" },
    });
    const pending = recent.find((message) => messageHasPendingChoice(storedMessageBlocks(message)));
    if (!pending) return null;
    const next = changeMessageBlocks(pending, mapBlock);
    if (!next) return null;
    const { blocks } = next;
    await tx.message.update({ where: { id: pending.id }, data: { blocks: next.stored } });
    const event = await appendEventInTransaction(tx, {
      spaceId: target.spaceId,
      threadId: target.threadId,
      botId: target.botId,
      type: "thread.message.updated",
      payload: { messageId: pending.id, role: "bot", blocks },
    });
    return event;
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (!claimed) return false;
  await deps.events.notify(target.threadId, claimed.seq);
  return true;
}

export async function dismissFocus(
  deps: OnboardingDeps,
  actor: Actor,
  botId: string,
): Promise<void> {
  const { bot, thread } = await requireBotThread(deps, actor, botId);
  const target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  await answerPendingChoice(deps, target, (block) =>
    block.kind === "choice" && !block.answerId
      ? { ...block, answerId: FOCUS_DISMISSED_ANSWER_ID }
      : block,
  );
}

export async function chooseFocus(
  deps: OnboardingDeps,
  actor: Actor,
  botId: string,
  optionId: string,
): Promise<void> {
  const option = FOCUS_OPTIONS.find((entry) => entry.id === optionId);
  if (!option) throw new IsolationError();
  const [{ bot, thread }, savedLocale] = await Promise.all([
    requireBotThread(deps, actor, botId),
    loadSavedUserLocale(deps.prisma, actor.userId),
  ]);
  const target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  const t = (message: string, values?: Record<string, string | number>) =>
    translateServerCopy(savedLocale, ONBOARDING_CATALOGS, message, values);

  const claimed = await answerPendingChoice(deps, target, (block) =>
    block.kind === "choice" ? { ...block, answerId: option.id } : block,
  );
  if (!claimed) return;

  // Keep the name and title the user chose when creating the bot; the focus
  // step only suggests apps, it must not rename the bot.
  await post(
    deps,
    target,
    [
      {
        kind: "text",
        text: t(
          "Got it. {summary}. I’ll see what’s already connected so I don’t make you set something up twice.",
          { summary: capitalize(t(option.summary)) },
        ),
      },
    ],
    false,
  );

  const catalog = await managedAppCatalog(deps.connectors, actor, "onboarding.choose", bot.id);
  const cards: MessageBlock[] = option.apps.flatMap((slug) => {
    const entry = matchAppCatalog(catalog, slug);
    return entry ? [appConnectCard(entry)] : [];
  });
  if (!cards.length) {
    await post(deps, target, [{ kind: "text", text: t("What would you like to work on first?") }]);
    return;
  }
  const cardNames = cards
    .map((card) => (card.kind === "app_connect" ? card.name : ""))
    .filter(Boolean);
  const named = formatNameList(cardNames, savedLocale);
  await post(deps, target, [
    {
      kind: "text",
      text: t(
        "{named} are a good place to start. Connect them here and I’ll use what you already have.",
        { named },
      ),
    },
  ]);
  await post(deps, target, cards);
  const countKey = cards.length === 1 ? "one" : cards.length === 2 ? "two" : "three";
  await post(deps, target, [
    {
      kind: "text",
      text: t("Hit those {count} and I’ll start pulling the picture.", { count: t(countKey) }),
    },
  ]);
}

export async function markAppConnected(
  deps: OnboardingDeps,
  actor: Actor,
  botId: string,
  provider: string,
  connectorId = deps.connectors.defaultConnectorId,
  threadId?: string,
  messageId?: string,
): Promise<void> {
  const { bot, thread: ownThread } = await requireBotThread(deps, actor, botId);
  let thread = ownThread;
  if (threadId && threadId !== ownThread.id) {
    const candidate = await deps.prisma.thread.findFirst({
      where: { id: threadId, spaceId: actor.spaceId },
    });
    if (!candidate?.groupId) throw new IsolationError();
    const target = await resolveThreadTarget(deps.prisma, actor, { groupId: candidate.groupId });
    if (target.kind !== "group" || !target.memberBotIds.includes(botId)) throw new IsolationError();
    thread = { ...ownThread, id: target.threadId };
  }
  const providerAdapter = deps.connectors.managed(connectorId);
  if (!providerAdapter) return;
  const catalog = await providerAdapter.catalog(
    {
      operationId: "onboarding.appConnected",
      traceId: "onboarding.appConnected",
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId,
      signal: AbortSignal.timeout(15_000),
    },
    provider,
  );
  const entry = matchAppCatalog(
    catalog.filter((item) => item.connectorId === connectorId),
    provider,
  );
  if (!entry?.connected) return;
  const target = { spaceId: actor.spaceId, botId: bot.id, threadId: thread.id };
  const updates = await deps.prisma.$transaction(async (tx) => {
    // Two authorizations may finish together on an onboarding message with multiple cards.
    await tx.$executeRaw`SELECT id FROM threads WHERE id = ${thread.id} FOR UPDATE`;
    // Onboarding cards sit at the start of the chat and inline cards near the end;
    // bound both reads so a long chat is never scanned in full.
    const select = { id: true, blocks: true } as const;
    const first = await tx.message.findMany({
      where: { threadId: thread.id },
      select,
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    const latest = await tx.message.findMany({
      where: { threadId: thread.id },
      select,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const own = messageId
      ? await tx.message.findMany({ where: { id: messageId, threadId: thread.id }, select })
      : [];
    const messages = [...new Map([...first, ...latest, ...own].map((m) => [m.id, m])).values()];
    const events = [];
    for (const message of messages) {
      const next = changeMessageBlocks(message, (block) =>
        connectedAppBlock(block, connectorId, entry.slug, deps.connectors.defaultConnectorId),
      );
      if (!next) continue;
      await tx.message.update({ where: { id: message.id }, data: { blocks: next.stored } });
      events.push(
        await appendEventInTransaction(tx, {
          ...target,
          type: "thread.message.updated",
          payload: { messageId: message.id, role: "bot", blocks: next.blocks },
        }),
      );
    }
    return events;
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  for (const event of updates) await deps.events.notify(thread.id, event.seq);
}

function capitalize(value: string): string {
  return value.length > 0 ? (value[0] ?? "").toUpperCase() + value.slice(1) : value;
}
