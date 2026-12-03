import type { TransactionalEmailProvider } from "@rakazo/adapter-kit";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { isOwnerRole, runAsSystem, withLease } from "@rakazo/db";

const title = "Dung lượng lưu trữ đã đạt 80%";
const body = "Hãy xóa các tệp không còn dùng hoặc nâng gói để có thêm dung lượng.";

export function deliverStorageWarning(
  deps: {
    prisma: PrismaClient;
    events: Pick<ThreadEvents, "publishChatAlert">;
    email?: TransactionalEmailProvider;
  },
  id: string,
) {
  const { prisma } = deps;
  return runAsSystem("notify an organization owner about storage", () =>
    withLease(prisma, `storage.warning:${id}`, { ttlMs: 60_000 }, async (lease) => {
      const warning = await prisma.storageWarning.findUnique({ where: { id } });
      if (!warning) return;
      const members = await prisma.member.findMany({
        where: { organizationId: warning.organizationId, role: { contains: "owner" } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { role: true, user: { select: { id: true, email: true } } },
      });
      const owner = members.find((m) => isOwnerRole(m.role));
      if (!owner) throw new Error("Storage warning has no organization owner");
      if (!warning.alertSent) {
        // Chat alerts link to a real thread the owner can open.
        const bot = await prisma.bot.findFirst({
          where: {
            space: {
              organizationId: warning.organizationId,
              memberships: { some: { userId: owner.user.id } },
            },
            thread: { isNot: null },
            archivedAt: null,
          },
          orderBy: { createdAt: "asc" },
          select: { id: true, spaceId: true, thread: { select: { id: true } } },
        });
        if (bot?.thread && deps.events.publishChatAlert) {
          lease.signal.throwIfAborted();
          await deps.events.publishChatAlert(owner.user.id, {
            kind: "help",
            title,
            body,
            spaceId: bot.spaceId,
            botId: bot.id,
            threadId: bot.thread.id,
          });
        }
        if (!bot?.thread || deps.events.publishChatAlert)
          await prisma.storageWarning.update({ where: { id }, data: { alertSent: true } });
      }
      if (!warning.emailSent && deps.email) {
        lease.signal.throwIfAborted();
        await deps.email.send({
          to: owner.user.email,
          subject: title,
          text: body,
          headers: { "Message-ID": `<storage-${id}@vnbot.invalid>` },
        });
        await prisma.storageWarning.update({ where: { id }, data: { emailSent: true } });
      }
      const { count } = await prisma.storageWarning.deleteMany({
        where: { id, emailSent: true, alertSent: true },
      });
      if (!count) throw new Error("Storage warning delivery is incomplete");
    }),
  );
}
