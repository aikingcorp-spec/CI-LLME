import { Trans, useLingui } from "@lingui/react/macro";
import type { BotShareErrorCode } from "@rakazo/contracts";
import { botShareErrorCode } from "@rakazo/contracts";
import { formatCron } from "@rakazo/core";
import { cronLabels } from "@rakazo/i18n/cron";
import { BotAvatar, Button, SectionHeading, Spinner } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Clock, ScrollText, ShieldCheck } from "lucide-react";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PageAccountMenu } from "../../components/PageAccountMenu";
import { signInNext } from "../../lib/auth/sign-in-next";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { selectSpace } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";

export function BotSharePage() {
  const { token = "" } = useParams();
  const next = signInNext(`/share/bot/${token}`);
  return (
    <div className="relative min-h-full bg-background">
      <PageAccountMenu
        className="right-6 top-4 z-10"
        destination={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}
      />
      <BotShareContent token={token} />
    </div>
  );
}

function BotShareContent({ token }: { token: string }) {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queries = useSpaceQueries();

  const shareErrors: Record<BotShareErrorCode, string> = {
    BOT_SHARE_NOT_FOUND: t`This share link does not exist.`,
    BOT_SHARE_REVOKED: t`This share link has been revoked by its owner.`,
    BOT_SHARE_EXPIRED: t`This share link has expired.`,
    BOT_SHARE_FULL: t`This share link has reached its recipient limit.`,
    BOT_SHARE_EMAIL_NOT_ALLOWED: t`Your account email is not allowed to use this share link.`,
    BOT_SHARE_ALREADY_CLAIMED: t`You have already imported a bot from this share link.`,
  };

  const preview = useQuery({
    ...queries.botShares.preview.queryOptions({ input: { token } }),
    enabled: token.length > 0,
    retry: false,
    staleTime: 0,
  });

  const accept = useSave({
    save: (_: undefined, rpc) => rpc.botShares.import({ token }),
    stale: [queries.bots.list.queryOptions().queryKey],
    onSaved: (result) => {
      selectSpace(result.bot.spaceId);
      navigate(`/app/${result.bot.id}`, { replace: true });
    },
  });

  const existingBotId = preview.data?.alreadyImportedBotId ?? null;
  const existingSpaceId = preview.data?.alreadyImportedSpaceId ?? null;

  useEffect(() => {
    if (!existingBotId) return;
    if (existingSpaceId) selectSpace(existingSpaceId);
    navigate(`/app/${existingBotId}`, { replace: true });
  }, [existingBotId, existingSpaceId, navigate]);

  if (!token) {
    return (
      <ShareStatusCard
        message={shareErrors.BOT_SHARE_NOT_FOUND}
        onOpenApp={() => navigate("/app", { replace: true })}
      />
    );
  }

  if (preview.isLoading || existingBotId) {
    return (
      <div className="grid min-h-[60vh] place-items-center text-muted-foreground">
        <Spinner className="size-5" aria-label={t`Loading…`} />
      </div>
    );
  }

  if (preview.error || !preview.data) {
    const code = botShareErrorCode(preview.error);
    const message = code ? shareErrors[code] : errorText(preview.error);
    return (
      <ShareStatusCard
        message={message}
        canRetry={code === null}
        onRetry={() => void preview.refetch()}
        onOpenApp={() => navigate("/app", { replace: true })}
      />
    );
  }

  const data = preview.data;
  const primary = data.items[0];
  if (!primary) {
    return (
      <ShareStatusCard
        message={shareErrors.BOT_SHARE_NOT_FOUND}
        onOpenApp={() => navigate("/app", { replace: true })}
      />
    );
  }

  const schedule = (crons: string[]) =>
    crons.map((cron) => formatCron(cron, cronLabels(i18n.locale))).join(", ");
  const remaining = Math.max(0, data.maxRecipients - data.claimedCount);
  const expiry = data.expiresAt
    ? i18n.date(new Date(data.expiresAt), {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;
  const acceptErrorCode = accept.error ? botShareErrorCode(accept.error) : null;
  const acceptError = accept.error
    ? acceptErrorCode
      ? shareErrors[acceptErrorCode]
      : errorText(accept.error)
    : null;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-5 py-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <BotAvatar
          avatarSet={primary.avatarSet}
          color={primary.color}
          identity={data.shareId}
          size={64}
        />
        <div className="space-y-1">
          <h1 className="text-heading2 font-semibold text-foreground">{primary.name}</h1>
          {primary.description ? (
            <p className="text-body text-muted-foreground">{primary.description}</p>
          ) : null}
          <p className="text-body-sm text-muted-foreground">
            <Trans>Shared by {data.sharedByName}</Trans>
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3 text-label text-muted-foreground">
          <span>
            <Trans>{remaining} slots left</Trans>
          </span>
          {expiry ? (
            <span>
              <Trans>Expires {expiry}</Trans>
            </span>
          ) : null}
        </div>
      </div>

      {primary.instructions.trim() ? (
        <section className="space-y-2">
          <SectionHeading>
            <Trans>Instructions</Trans>
          </SectionHeading>
          <div className="max-h-48 overflow-y-auto rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-body-sm whitespace-pre-wrap text-foreground">
            {primary.instructions}
          </div>
        </section>
      ) : null}

      {primary.skills.length > 0 ? (
        <section className="space-y-2">
          <SectionHeading>
            <Trans>Skills ({primary.skills.length})</Trans>
          </SectionHeading>
          <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
            {primary.skills.map((skill) => (
              <li key={skill.name} className="flex items-start gap-2.5 px-3.5 py-2.5">
                <ScrollText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-body-sm font-medium text-foreground">{skill.name}</div>
                  {skill.description ? (
                    <div className="text-label text-muted-foreground">{skill.description}</div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {primary.routines.length > 0 ? (
        <section className="space-y-2">
          <SectionHeading>
            <Trans>Routines ({primary.routines.length})</Trans>
          </SectionHeading>
          <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
            {primary.routines.map((routine, index) => (
              <li
                key={`${routine.name}-${index}`}
                className="flex items-start gap-2.5 px-3.5 py-2.5"
              >
                <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="text-body-sm font-medium text-foreground">{routine.name}</div>
                  <div className="text-label text-muted-foreground">
                    <Trans>{schedule(routine.crons)}, paused until you turn it on</Trans>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/40 px-3.5 py-2.5 text-body-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-foreground/70" />
        <span>
          <Trans>
            Imports into your current Space without secrets, connections, or chat history from the
            creator.
          </Trans>
        </span>
      </p>

      {acceptError ? (
        <p role="alert" className="text-center text-body-sm text-destructive">
          {acceptError}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          size="lg"
          disabled={accept.pending}
          onClick={() => accept.run(undefined)}
        >
          {accept.pending ? <Trans>Importing…</Trans> : <Trans>Import bot</Trans>}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={accept.pending}
          onClick={() => navigate("/app", { replace: true })}
        >
          <Trans>Cancel</Trans>
        </Button>
      </div>
    </main>
  );
}

function ShareStatusCard({
  message,
  canRetry = false,
  onRetry,
  onOpenApp,
}: {
  message: string;
  canRetry?: boolean;
  onRetry?: () => void;
  onOpenApp: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <p role="alert" className="text-heading3 font-medium text-foreground">
        {message}
      </p>
      <div className="flex gap-2">
        {canRetry && onRetry ? (
          <Button type="button" variant="secondary" onClick={onRetry}>
            <Trans>Retry</Trans>
          </Button>
        ) : null}
        <Button type="button" onClick={onOpenApp}>
          <Trans>Open VNBot</Trans>
        </Button>
      </div>
    </main>
  );
}
