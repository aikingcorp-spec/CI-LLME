import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, BotShareStatus, BotShareSummary } from "@rakazo/contracts";
import { BOT_SHARE_MAX_RECIPIENTS_LIMIT } from "@rakazo/contracts";
import {
  Badge,
  BotAvatar,
  Button,
  CopyTextFallback,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  SectionHeading,
  Spinner,
  Textarea,
} from "@rakazo/ui-web";
import { Disclosure } from "@rakazo/ui-web/components/ui/disclosure";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Link2, X } from "lucide-react";
import type { FormEvent } from "react";
import { useId, useState } from "react";
import { useCopyText } from "../../lib/copy-text";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails, errorText } from "../../lib/query/user-error";
import { ErrorNotice } from "../ErrorNotice";

const SIMPLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseAllowedEmails(raw: string): { emails: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\n,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    if (SIMPLE_EMAIL.test(part)) {
      if (!emails.includes(part)) emails.push(part);
    } else {
      invalid.push(part);
    }
  }
  return { emails, invalid };
}

function StatusBadge({ status }: { status: BotShareStatus }) {
  if (status === "active") {
    return (
      <Badge variant="secondary" className="bg-foreground/10 text-foreground">
        <Trans>Active</Trans>
      </Badge>
    );
  }
  if (status === "full") {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        <Trans>Full</Trans>
      </Badge>
    );
  }
  if (status === "expired") {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        <Trans>Expired</Trans>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <Trans>Revoked</Trans>
    </Badge>
  );
}

function ShareRow({
  share,
  revoking,
  onRevoke,
  expiry,
}: {
  share: BotShareSummary;
  revoking: boolean;
  onRevoke: (shareId: string) => void;
  expiry: string | null;
}) {
  return (
    <li
      data-testid="bot-share-row"
      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-body-sm text-foreground">
          <Trans>
            {share.claimedCount} / {share.maxRecipients} imported
          </Trans>
          {share.status === "active" ? null : <StatusBadge status={share.status} />}
        </div>
        <div className="flex flex-wrap gap-x-3 text-label text-muted-foreground">
          <span className="min-w-0 truncate">
            {share.allowedEmails.length === 1 ? (
              share.allowedEmails[0]
            ) : share.allowedEmails.length > 1 ? (
              <Trans>{share.allowedEmails.length} emails</Trans>
            ) : (
              <Trans>Anyone with the link</Trans>
            )}
          </span>
          {expiry ? (
            <span>
              <Trans>Expires {expiry}</Trans>
            </span>
          ) : null}
        </div>
      </div>
      {share.status === "active" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={revoking}
          onClick={() => onRevoke(share.id)}
        >
          <Trans>Revoke</Trans>
        </Button>
      ) : null}
    </li>
  );
}

/** Links still open first; revoked, expired and full ones fold away. */
function ShareLinks({
  shares,
  revoking,
  onRevoke,
  expiryText,
}: {
  shares: BotShareSummary[];
  revoking: boolean;
  onRevoke: (shareId: string) => void;
  expiryText: (share: BotShareSummary) => string | null;
}) {
  const open = shares.filter((share) => share.status === "active");
  const closed = shares.filter((share) => share.status !== "active");
  const list = (items: BotShareSummary[]) => (
    <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
      {items.map((share) => (
        <ShareRow
          key={share.id}
          share={share}
          revoking={revoking}
          onRevoke={onRevoke}
          expiry={expiryText(share)}
        />
      ))}
    </ul>
  );
  if (!shares.length) return null;
  return (
    <section className="space-y-2.5 border-t border-border/60 pt-4">
      {open.length ? (
        <>
          <SectionHeading>
            <Trans>Share links</Trans>
          </SectionHeading>
          {list(open)}
        </>
      ) : null}
      {closed.length ? (
        <Disclosure
          summary={<Trans>Closed links ({closed.length})</Trans>}
          summaryClassName="text-body-sm text-muted-foreground"
          contentClassName="pt-2.5"
        >
          {list(closed)}
        </Disclosure>
      ) : null}
    </section>
  );
}

/** Owner dialog to create, copy, monitor, and revoke snapshot share links for a bot. */
export function BotShareDialog({
  bot,
  onClose,
}: {
  bot: Pick<Bot, "id" | "name" | "color" | "avatarSet">;
  onClose: () => void;
}) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const ids = useId();
  const listRead = queries.botShares.list.queryOptions({ input: { botId: bot.id } });
  const shares = useQuery({ ...listRead, staleTime: 0 });

  const [maxRecipients, setMaxRecipients] = useState("1");
  const [allowedEmailsText, setAllowedEmailsText] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, copy, copyFailed, resetCopy] = useCopyText();

  const create = useSave({
    save: (
      input: {
        maxRecipients: number;
        allowedEmails?: string[];
        expiresAt?: string | null;
      },
      rpc,
    ) => rpc.botShares.create({ botId: bot.id, ...input }),
    stale: [listRead.queryKey],
    onSaved: (result) => {
      setCreatedUrl(result.url);
      setAllowedEmailsText("");
      setExpiresOn("");
      setValidationError(null);
    },
  });

  const revoke = useSave({
    save: (shareId: string, rpc) => rpc.botShares.revoke({ shareId }),
    stale: [listRead.queryKey],
  });

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    setValidationError(null);

    const parsedMax = Number.parseInt(maxRecipients, 10);
    if (
      !Number.isInteger(parsedMax) ||
      parsedMax < 1 ||
      parsedMax > BOT_SHARE_MAX_RECIPIENTS_LIMIT
    ) {
      setValidationError(
        t`Enter a valid recipient limit between 1 and ${BOT_SHARE_MAX_RECIPIENTS_LIMIT}.`,
      );
      return;
    }

    const { emails, invalid } = parseAllowedEmails(allowedEmailsText);
    if (invalid.length > 0) {
      setValidationError(t`Invalid email address: ${invalid[0]}`);
      return;
    }

    let expiresAt: string | null = null;
    if (expiresOn.trim()) {
      // The link works through the whole chosen day, in the owner's time zone.
      const date = new Date(`${expiresOn}T23:59:59`);
      if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
        setValidationError(t`Expiry date must be in the future.`);
        return;
      }
      expiresAt = date.toISOString();
    }

    create.run({
      maxRecipients: parsedMax,
      ...(emails.length > 0 ? { allowedEmails: emails } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    });
  }

  function formatShareExpiry(share: BotShareSummary) {
    if (!share.expiresAt) return null;
    return i18n.date(new Date(share.expiresAt), { dateStyle: "medium" });
  }

  const mutationError = create.error ?? revoke.error;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="flex max-h-[85vh] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BotAvatar avatarSet={bot.avatarSet} color={bot.color} identity={bot.id} size={28} />
            <DialogTitle className="truncate text-heading3 font-semibold">
              <Trans>Share {bot.name}</Trans>
            </DialogTitle>
          </div>
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={t`Close`}
              />
            }
          >
            <X className="size-4" />
          </DialogClose>
        </DialogHeader>

        <div className="rk-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <p className="text-body-sm text-muted-foreground">
            <Trans>
              Recipients get a copy of its instructions, skills and paused routines. Secrets,
              connections and memory stay private.
            </Trans>
          </p>

          {createdUrl ? (
            <div data-testid="bot-share-created-url" className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={createdUrl}
                  aria-label={t`Share link`}
                  className="font-mono text-body-sm"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" onClick={() => copy(createdUrl)}>
                  {copied ? (
                    <>
                      <Check className="size-3.5" />
                      <Trans>Copied</Trans>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      <Trans>Copy link</Trans>
                    </>
                  )}
                </Button>
              </div>
              <p className="text-label text-muted-foreground">
                <Trans>Shown only once.</Trans>
              </p>
              <CopyTextFallback
                open={copyFailed}
                onOpenChange={resetCopy}
                text={createdUrl}
                label={t`Copy share link`}
              />
            </div>
          ) : null}

          <form onSubmit={handleCreate} noValidate className="space-y-3">
            <Disclosure
              summary={<Trans>Options</Trans>}
              summaryClassName="text-body-sm text-muted-foreground"
              contentClassName="space-y-3 pt-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`${ids}-max`}>
                    <Trans>Recipients</Trans>
                  </Label>
                  <Input
                    id={`${ids}-max`}
                    type="number"
                    min={1}
                    max={BOT_SHARE_MAX_RECIPIENTS_LIMIT}
                    required
                    value={maxRecipients}
                    disabled={create.pending}
                    onChange={(event) => setMaxRecipients(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${ids}-expires`}>
                    <Trans>Expires on</Trans>
                  </Label>
                  <Input
                    id={`${ids}-expires`}
                    type="date"
                    value={expiresOn}
                    disabled={create.pending}
                    onChange={(event) => setExpiresOn(event.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${ids}-emails`}>
                  <Trans>Only these emails</Trans>
                </Label>
                <Textarea
                  id={`${ids}-emails`}
                  rows={2}
                  value={allowedEmailsText}
                  disabled={create.pending}
                  placeholder={t`Anyone with the link`}
                  onChange={(event) => setAllowedEmailsText(event.target.value)}
                />
              </div>
            </Disclosure>

            {validationError ? (
              <p role="alert" className="text-body-sm text-destructive">
                {validationError}
              </p>
            ) : null}
            {mutationError ? (
              <p role="alert" className="text-body-sm text-destructive">
                {errorText(mutationError)}
              </p>
            ) : null}

            <Button type="submit" className="w-full" disabled={create.pending}>
              <Link2 className="size-4" />
              {create.pending ? <Trans>Creating…</Trans> : <Trans>Create share link</Trans>}
            </Button>
          </form>

          {shares.error ? (
            <ErrorNotice error={errorDetails(shares.error, t`Could not load share links`)}>
              <Button variant="outline" size="sm" onClick={() => void shares.refetch()}>
                <Trans>Retry</Trans>
              </Button>
            </ErrorNotice>
          ) : !shares.data ? (
            <div className="grid place-items-center py-4">
              <Spinner className="size-4 text-muted-foreground" aria-label={t`Loading…`} />
            </div>
          ) : (
            <ShareLinks
              shares={shares.data}
              revoking={revoke.pending}
              onRevoke={(shareId) => revoke.run(shareId)}
              expiryText={formatShareExpiry}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
