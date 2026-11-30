import { Trans, useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { Bot, BotTemplateListing, ConnectionCatalogItem } from "@rakazo/contracts";
import { isBotTemplateChanged } from "@rakazo/contracts";
import { botTemplateApps, formatCron } from "@rakazo/core";
import { cronLabels } from "@rakazo/i18n/cron";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  SectionHeading,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
  Bot as BotIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  GitPullRequest,
  Inbox,
  LayoutTemplate,
  Lock,
  ScrollText,
  Sun,
  Telescope,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";
import { ErrorNotice } from "../ErrorNotice";
import { PluginLogo, ROW_HOVER } from "../integrations/plugin-marketplace";

const ICONS: Record<string, LucideIcon> = {
  "morning-briefing": Sun,
  "inbox-triage": Inbox,
  "pr-reviewer": GitPullRequest,
  "topic-watch": Telescope,
};

function TemplateIcon({ id, large = false }: { id: string; large?: boolean }) {
  const Icon = ICONS[id] ?? LayoutTemplate;
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center border border-border/60 bg-muted text-foreground ${
        large ? "h-14 w-14 rounded-2xl" : "h-10 w-10 rounded-xl"
      }`}
    >
      <Icon size={large ? 24 : 18} />
    </span>
  );
}

function Sample({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-border/60 bg-background px-4 py-3 text-body">
      <ChatMarkdown>{text}</ChatMarkdown>
    </div>
  );
}

/** Ready-made bots. Creating one opens it; its routines stay paused until the user turns them on. */
export function BotTemplatesDialog({
  onClose,
  onOpenBot,
  onPricing,
  initialTemplateId,
}: {
  initialTemplateId?: string;
  onPricing: () => void;
  onClose: () => void;
  onOpenBot: (bot: Bot) => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [category, setCategory] = useState<string | null>(null);
  const cardId = useId();
  // Read afresh each time it opens: a template's bot may have been made or deleted since.
  const templates = useQuery({ ...queries.bots.templates.queryOptions(), staleTime: 0 });
  const [openId, setOpenId] = useState<string | null>(initialTemplateId ?? null);
  const open = templates.data?.find((template) => template.id === openId);

  function content() {
    if (templates.error)
      return (
        <ErrorNotice error={errorDetails(templates.error, t`Không tải được Kho bot`)}>
          <Button variant="outline" size="sm" onClick={() => void templates.refetch()}>
            <Trans>Thử lại</Trans>
          </Button>
        </ErrorNotice>
      );
    if (!templates.data)
      return (
        <div className="grid place-items-center py-10">
          <Spinner className="size-5 text-muted-foreground" aria-label={t`Đang tải…`} />
        </div>
      );
    if (open && !open.locked)
      return (
        <TemplateDetail
          template={open}
          onBack={() => setOpenId(null)}
          onOpenBot={onOpenBot}
          onChanged={() => void templates.refetch()}
        />
      );
    return (
      <>
        <div className="mb-3 flex flex-wrap gap-2">
          {[
            null,
            ...new Set(templates.data.flatMap((item) => (item.category ? [item.category] : []))),
          ].map((value) => (
            <Button
              key={value ?? ""}
              variant={value === category ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {value ?? t`Tất cả`}
            </Button>
          ))}
        </div>
        {templates.data.length <= 4 && (
          <p className="text-body-sm text-muted-foreground">
            <Trans>Bộ mẫu mới đang được soạn.</Trans>
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {templates.data
            .filter((item) => !category || item.category === category)
            .map((template, index) => {
              const { name, summary, sample } = template;
              const titleId = `${cardId}-${index}-title`;
              const summaryId = `${cardId}-${index}-summary`;
              return (
                <button
                  key={template.id}
                  type="button"
                  data-testid="bot-template-card"
                  aria-labelledby={titleId}
                  aria-describedby={
                    template.locked || template.previous
                      ? `${summaryId} ${titleId}-status`
                      : summaryId
                  }
                  onClick={() => (template.locked ? onPricing() : setOpenId(template.id))}
                  className={`flex min-w-0 flex-col gap-3 rounded-2xl border border-border/70 p-4 text-start focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${ROW_HOVER}`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <TemplateIcon id={template.id} />
                    <span className="min-w-0 flex-1">
                      <span
                        id={titleId}
                        className="block truncate text-body-lg font-medium text-foreground"
                      >
                        {name}
                      </span>
                      <span
                        id={summaryId}
                        className="line-clamp-2 text-body-sm text-muted-foreground"
                      >
                        {template.description || summary}
                      </span>
                      {template.locked ? (
                        <span
                          id={`${titleId}-status`}
                          className="flex items-center gap-1 text-body-sm"
                        >
                          <Lock size={14} />
                          {template.requiredPlan === "pro"
                            ? t`Có trong gói Team`
                            : t`Có trong gói Starter`}
                        </span>
                      ) : template.previous ? (
                        <span id={`${titleId}-status`}>{t`Có bản mới`}</span>
                      ) : null}
                    </span>
                  </span>
                  {/* A glimpse of the example; the template's page shows all of it. */}
                  <span className="block h-40 overflow-hidden rounded-xl border border-border/60 bg-background px-3.5 py-2.5 text-body-sm mask-b-from-60%">
                    <ChatMarkdown>{sample}</ChatMarkdown>
                  </span>
                </button>
              );
            })}
        </div>
      </>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-testid="bot-templates-dialog"
        size="lg"
        className="bg-card"
      >
        <DialogHeader className="flex-row items-start justify-between px-8 pt-7">
          <DialogTitle className="text-heading2 text-foreground">
            <Trans>Kho bot</Trans>
          </DialogTitle>
          <DialogClose
            render={<Button variant="ghost" size="icon-sm" aria-label={t`Đóng Kho bot`} />}
          >
            <X />
          </DialogClose>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-5 pb-8">{content()}</div>
      </DialogContent>
    </Dialog>
  );
}

function TemplateDetail({
  template,
  onBack,
  onOpenBot,
  onChanged,
}: {
  template: BotTemplateListing;
  onBack: () => void;
  onOpenBot: (bot: Bot) => void;
  onChanged: () => void;
}) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const { name, summary, sample } = template;
  const [expanded, setExpanded] = useState<string | null>(null);
  const open = useSave({
    save: async (input: { create: true } | { update: true } | { botId: string }, rpc) =>
      "botId" in input
        ? rpc.bots.get({ botId: input.botId })
        : "update" in input
          ? rpc.bots.updateFromTemplate({
              botId: template.botId!,
              templateId: template.id,
              version: template.version,
            })
          : (
              await rpc.bots.createFromTemplate({
                templateId: template.id,
                version: template.version,
                name,
              })
            ).bot,
    stale: (input) =>
      "botId" in input ? [] : [queries.bots.list.key(), queries.bots.templates.key()],
    closesScreen: true,
    onSaved: (bot) => onOpenBot(bot),
    onFailed: (error, input) => {
      if (!("botId" in input) && isBotTemplateChanged(error)) onChanged();
    },
  });
  const pending = open.pending;
  const creating = !(open.input && "botId" in open.input);
  const error = open.error
    ? errorDetails(
        creating && isBotTemplateChanged(open.error)
          ? t`Mẫu bot vừa thay đổi. Vui lòng xem lại.`
          : open.error,
        open.input && "update" in open.input
          ? t`Không cập nhật được bot`
          : creating
            ? t`Không tạo được bot`
            : t`Không mở được bot`,
      )
    : null;
  const catalog = useQuery({
    ...queries.connections.catalog.queryOptions({ input: {} }),
    enabled: template.apps.length > 0,
  });
  const apps = botTemplateApps(template, catalog.data ?? []);
  const schedule = (crons: string[]) =>
    crons.map((cron) => formatCron(cron, cronLabels(i18n.locale))).join(", ");

  const rows: { key: string; icon: LucideIcon; title: string; detail: string; body?: string }[] = [
    {
      key: "bot",
      icon: BotIcon,
      title: name,
      detail: t`Hướng dẫn`,
      body: template.instructions,
    },
    ...template.skills.map((skill) => ({
      key: `skill:${skill.name}`,
      icon: ScrollText,
      title: skill.name,
      detail: t`Kỹ năng`,
      body: skill.body,
    })),
    ...template.routines.map((routine, index) => ({
      key: `routine:${index}`,
      icon: Clock,
      title: routine.name,
      detail: t`${schedule(routine.crons)}, tạm dừng cho đến khi bạn bật`,
      body: routine.prompt,
    })),
  ];

  return (
    <div data-testid="bot-template-detail" className="space-y-7">
      <div className="flex items-start gap-4">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="mt-3.5 -ms-2 text-muted-foreground"
          aria-label={t`Quay lại`}
          disabled={pending}
          onClick={onBack}
        >
          <ChevronLeft />
        </Button>
        <TemplateIcon id={template.id} large />
        <div className="min-w-0 flex-1 pt-1">
          <h2 className="truncate text-heading2 font-semibold text-foreground">{name}</h2>
          <p className="text-body text-muted-foreground">{summary}</p>
          {template.requiredPlan && (
            <span className="text-body-sm text-muted-foreground">
              {template.requiredPlan === "free"
                ? t`Free`
                : template.requiredPlan === "standard"
                  ? t`Starter`
                  : t`Team`}
            </span>
          )}
        </div>
        <div className="shrink-0 pt-2">
          {template.previous && template.botId ? (
            <div className="flex gap-2">
              <Button variant="ghost" disabled={pending} onClick={onBack}>
                <Trans>Để sau</Trans>
              </Button>
              <Button disabled={pending} onClick={() => open.run({ update: true })}>
                <Trans>Cập nhật</Trans>
              </Button>
            </div>
          ) : template.botId ? (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => open.run({ botId: template.botId! })}
            >
              <Trans>Mở</Trans>
            </Button>
          ) : (
            <Button
              size="lg"
              className="px-5"
              disabled={pending}
              onClick={() => open.run({ create: true })}
            >
              {pending ? <Trans>Đang tạo…</Trans> : <Trans>Tạo bot</Trans>}
            </Button>
          )}
        </div>
      </div>

      {error ? <ErrorNotice error={error} /> : null}

      {template.previous ? (
        <section className="space-y-2">
          <SectionHeading>
            <Trans>Có bản mới</Trans>
          </SectionHeading>
          {template.previous.instructions !== template.instructions && (
            <div>
              <strong>{t`Hướng dẫn`}</strong>
              <p className="whitespace-pre-wrap text-muted-foreground">
                {t`Trước`}: {template.previous.instructions}
              </p>
              <p className="whitespace-pre-wrap">
                {t`Sau`}: {template.instructions}
              </p>
            </div>
          )}
          {template.skills.map((skill) => {
            const before = template.previous?.skills.find((item) => item.name === skill.name);
            if (before?.description === skill.description && before.body === skill.body)
              return null;
            return (
              <details key={skill.name}>
                <summary>
                  {before ? t`Sửa kỹ năng` : t`Thêm kỹ năng`}: {skill.name}
                </summary>
                {before && (
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {t`Trước`}: {before.description}
                    {"\n"}
                    {before.body}
                  </p>
                )}
                <p className="whitespace-pre-wrap">
                  {t`Sau`}: {skill.description}
                  {"\n"}
                  {skill.body}
                </p>
              </details>
            );
          })}
          {template.previous.skills
            .filter((skill) => !template.skills.some((item) => skill.name === item.name))
            .map((skill) => (
              <p key={skill.name}>
                {t`Bỏ khỏi mẫu`}: {skill.name}
              </p>
            ))}
          {template.routines
            .filter(
              (routine) =>
                !template.previous?.routines.some(
                  (item) =>
                    item.name === routine.name &&
                    item.prompt === routine.prompt &&
                    JSON.stringify(item.crons) === JSON.stringify(routine.crons),
                ),
            )
            .map((routine, index) => (
              <details key={index}>
                <summary>
                  {t`Thêm lịch tạm dừng`}: {routine.name}
                </summary>
                <p>{schedule(routine.crons)}</p>
                <p>{routine.prompt}</p>
              </details>
            ))}
        </section>
      ) : null}
      <Sample text={sample} />

      <section className="space-y-2">
        <SectionHeading className="px-1">
          <Trans>Nội dung mẫu</Trans>
        </SectionHeading>
        <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
          {rows.map((row) => {
            const Icon = row.icon;
            const isOpen = expanded === row.key;
            return (
              <li key={row.key}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded(isOpen ? null : row.key)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50"
                >
                  <Icon size={16} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-lg font-medium">{row.title}</span>
                    <span className="block truncate text-body-sm text-muted-foreground">
                      {row.detail}
                    </span>
                  </span>
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-muted-foreground transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && row.body ? (
                  <div className="mx-4 mb-3 rounded-lg bg-background px-3.5 py-2.5 text-body-sm">
                    <ChatMarkdown>{row.body}</ChatMarkdown>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {apps.length ? <AppsSection apps={apps} /> : null}
    </div>
  );
}

function AppsSection({ apps }: { apps: ConnectionCatalogItem[] }) {
  const { t } = useLingui();
  return (
    <section className="space-y-2">
      <SectionHeading className="px-1">
        <Trans>Ứng dụng kết nối</Trans>
      </SectionHeading>
      <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
        {apps.map((app) => (
          <li key={app.slug} className="flex items-center gap-3 px-4 py-3">
            <PluginLogo name={app.name} logo={app.logo} />
            <span className="min-w-0 flex-1 truncate text-body-lg font-medium">{app.name}</span>
            {app.connected ? (
              <Check role="img" aria-label={t`Đã kết nối`} className="size-4 text-success" />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
