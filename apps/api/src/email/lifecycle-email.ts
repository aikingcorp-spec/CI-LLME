import type { JobPublisher, TransactionalEmail } from "@rakazo/adapter-kit";
import { lifecycleEmailJob } from "@rakazo/adapter-kit";
import { agentImportEmail, emailLocale, modelConnectionEmail, planExpiryEmail } from "@rakazo/auth";
import type { LifecycleEmailKind } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { unsubscribeUrl } from "./marketing-email.js";

/** How long after a plan starts the model-connection mail is due. */
export const MODEL_CONNECTION_EMAIL_DELAY_MS = 24 * 60 * 60 * 1000;

/** How long after a plan starts the agent-import mail is due: a day after the one above. */
export const AGENT_IMPORT_EMAIL_DELAY_MS = 2 * MODEL_CONNECTION_EMAIL_DELAY_MS;

/** How long before a prepaid period or trial ends to send the expiry reminder mail. */
export const PLAN_EXPIRY_REMINDER_LEAD_MS = 3 * 24 * 60 * 60 * 1000;

export interface ScheduleLifecycleEmailOptions {
  /** Optional per-period deduplication key (e.g. `plan-expiry:2026-12-31`). */
  claimKey?: string;
  /** Optional expiry date shown in `plan-expiry` reminders. */
  expiresAt?: Date;
  /** Optional tier name shown in `plan-expiry` reminders. */
  tierName?: string;
}

/** Queues a lifecycle mail for an organization's owner; present only where some mail is on. */
export type ScheduleLifecycleEmail = (
  kind: LifecycleEmailKind,
  target: { organizationId: string; userId: string },
  dueAt: Date,
  options?: ScheduleLifecycleEmailOptions,
) => Promise<void>;

/** A new lifecycle mail adds its kind to `LIFECYCLE_EMAIL_KINDS` and its template here. */
const TEMPLATES: Record<
  LifecycleEmailKind,
  (
    user: { email: string; name: string },
    links: { webOrigin: string; unsubscribeUrl: string },
    locale: string,
    options?: ScheduleLifecycleEmailOptions,
  ) => Promise<TransactionalEmail>
> = {
  "model-connection": (user, links, locale) => modelConnectionEmail(user, links, locale),
  "agent-import": (user, links, locale) => agentImportEmail(user, links, locale),
  "plan-expiry": (user, links, locale, options) =>
    planExpiryEmail(user, links, locale, {
      expiresAt: options?.expiresAt,
      tierName: options?.tierName,
    }),
};

/**
 * Every lifecycle mail is scheduled through here: a caller names who and when. The message is
 * written now, by the process that holds the templates and the unsubscribe key, and the job
 * re-checks the facts before it sends. Scheduling the same kind for the same person again
 * moves their one job.
 */
export function lifecycleEmailScheduler(deps: {
  /** The kinds whose copy the deployment supplies; any other kind is never queued. */
  kinds: readonly LifecycleEmailKind[];
  prisma: PrismaClient;
  jobs: Pick<JobPublisher, "enqueue">;
  webOrigin: string;
  /** The API's own origin and the key that signs unsubscribe links. */
  origin: string;
  secret: string;
}): ScheduleLifecycleEmail {
  return async (kind, target, dueAt, options) => {
    if (!deps.kinds.includes(kind)) return;
    const user = await deps.prisma.user.findUnique({
      where: { id: target.userId },
      select: { email: true, name: true, locale: true },
    });
    if (!user) return;
    const { subject, text, html, headers } = await TEMPLATES[kind](
      user,
      {
        webOrigin: deps.webOrigin,
        unsubscribeUrl: unsubscribeUrl(deps.origin, deps.secret, target.userId),
      },
      emailLocale(user.locale),
      options,
    );
    await deps.jobs.enqueue(
      lifecycleEmailJob(
        {
          kind,
          ...target,
          ...(options?.claimKey ? { claimKey: options.claimKey } : {}),
          message: { subject, text, html, headers },
        },
        dueAt,
      ),
    );
  };
}
