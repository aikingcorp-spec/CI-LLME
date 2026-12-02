import { Trans, useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { Bot, BotTemplateListing, ConnectionCatalogItem } from "@rakazo/contracts";
import { isBotTemplateChanged } from "@rakazo/contracts";
import {
  botTemplateApps,
  catalogBotAvatar,
  catalogSkillLabel,
  formatCron,
  templateSkillChanges,
} from "@rakazo/core";
import { cronLabels } from "@rakazo/i18n/cron";
import {
  BotAvatar,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  SectionHeading,
  Spinner,
} from "@rakazo/ui-web";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
  Bot as BotIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  Lock,
  ScrollText,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";
import { ErrorNotice } from "../ErrorNotice";
import { PluginLogo, ROW_HOVER } from "../integrations/plugin-marketplace";

function TemplateIcon({ id, large = false }: { id: string; large?: boolean }) {
  return <BotAvatar {...catalogBotAvatar(id)} identity={id} size={large ? 56 : 40} />;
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
  const [tab, setTab] = useState<"discover" | "mine" | "updates">("discover");
  const cardId = useId();
  // Read afresh each time it opens: a template's bot may have been made or deleted since.
  const templates = useQuery({ ...queries.bots.templates.queryOptions(), staleTime: 0 });
  const catalog = useQuery({
    ...queries.connections.catalog.queryOptions({ input: {} }),
    enabled: templates.data?.some((template) => template.apps.length > 0) ?? false,
  });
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
    if (open)
      return (
        <TemplateDetail
          template={open}
          catalog={catalog}
          onPricing={onPricing}
          onBack={() => setOpenId(null)}
          onOpenBot={onOpenBot}
          onChanged={() => void templates.refetch()}
        />
      );
    return (
      <>
        {openId && (
          <p role="status">
            <Trans>Không tìm thấy Mẫu bot này.</Trans>
          </p>
        )}
        <div className="mb-3 flex flex-wrap gap-2">
          {(
            [
              ["discover", t`Khám phá`],
              ["mine", t`Của tôi`],
              ["updates", `${t`Có bản mới`} (${templates.data.filter((t) => t.previous).length})`],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={tab === id ? "secondary" : "ghost"}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id);
                setCategory(null);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {tab === "discover" && (
          <div className="mb-3 flex flex-wrap gap-2">
            {[
              null,
              ...new Set(
                templates.data.flatMap((item) =>
                  item.collectionNames?.length
                    ? item.collectionNames
                    : item.category
                      ? [item.category]
                      : [],
                ),
              ),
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
        )}
        {tab === "mine" && !templates.data.some((t) => t.botId) && (
          <p>
            <Trans>Bạn chưa thêm Mẫu bot nào.</Trans>
          </p>
        )}
        {tab === "updates" && !templates.data.some((t) => t.previous) && (
          <p>
            <Trans>Chưa có bản mới.</Trans>
          </p>
        )}
        {tab === "discover" && templates.data.length <= 4 && (
          <p className="text-body-sm text-muted-foreground">
            <Trans>Bộ mẫu mới đang được soạn.</Trans>
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {templates.data
            .filter((item) =>
              tab === "mine" ? item.botId : tab === "updates" ? item.previous : true,
            )
            .filter(
              (item) =>
                !category || item.category === category || item.collectionNames?.includes(category),
            )
            .map((template, index) => {
              const { name, summary, sample } = template;
              const apps = botTemplateApps(template, catalog.data ?? []);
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
                  onClick={() => setOpenId(template.id)}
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
                      {tab === "mine" && template.installedVersion && (
                        <span>
                          {t`Bản`} {template.installedVersion}
                        </span>
                      )}
                      {template.locked ? (
                        <span
                          id={`${titleId}-status`}
                          className="flex items-center gap-1 text-body-sm"
                        >
                          <Lock size={14} />
                          {template.accessLabel ??
                            (template.requiredPlan === "pro"
                              ? t`Có trong gói Team`
                              : t`Có trong gói Starter`)}
                        </span>
                      ) : template.previous ? (
                        <span id={`${titleId}-status`}>{t`Có bản mới`}</span>
                      ) : template.accessLabel ? (
                        <span className="text-body-sm text-muted-foreground">
                          {template.accessLabel}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {tab === "discover" && template.firstTasks?.[0] && (
                    <span className="text-body-sm">
                      {t`Việc đầu tiên`}: {template.firstTasks[0]}
                    </span>
                  )}
                  {tab === "discover" && apps.length > 0 && (
                    <span className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-muted-foreground">
                      {apps.map((app) => (
                        <span
                          key={app.slug}
                          className="inline-flex items-center gap-1 [&_div]:size-5 [&_img]:size-5 [&_img]:p-0"
                        >
                          <PluginLogo name={app.name} logo={app.logo} />
                          {app.name}
                        </span>
                      ))}
                    </span>
                  )}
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
  catalog,
  onPricing,
  onBack,
  onOpenBot,
  onChanged,
}: {
  template: BotTemplateListing;
  catalog: Pick<UseQueryResult<ConnectionCatalogItem[]>, "data" | "isPending" | "error">;
  onPricing: () => void;
  onBack: () => void;
  onOpenBot: (bot: Bot) => void;
  onChanged: () => void;
}) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const { name, summary, sample } = template;
  const apps = botTemplateApps(template, catalog.data ?? []);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [instructionChoice, setInstructionChoice] = useState<"keep" | "replace">("keep");
  const askInstructions =
    template.instructionsChanged ?? template.previous?.instructions !== template.instructions;
  const changes = template.previous && templateSkillChanges(template.previous, template);
  const copySkill = useSave({
    save: (name: string, rpc) => rpc.bots.copyOfficialSkill({ botId: template.botId!, name }),
    stale: [queries.bots.templates.key()],
  });
  const open = useSave({
    save: async (input: { create: true } | { update: true } | { botId: string }, rpc) =>
      "botId" in input
        ? rpc.bots.get({ botId: input.botId })
        : "update" in input
          ? rpc.bots.updateFromTemplate({
              botId: template.botId!,
              ...(askInstructions && { instructions: instructionChoice }),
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
      title: catalogSkillLabel(skill.name),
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
              {template.accessLabel ??
                (template.requiredPlan === "free"
                  ? t`Free`
                  : template.requiredPlan === "standard"
                    ? t`Starter`
                    : t`Team`)}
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
          ) : template.locked ? (
            <Button onClick={onPricing}>
              <Trans>Xem gói</Trans>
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

      {template.officialSkills?.length ? (
        <details>
          <summary>{t`Năng lực chính thức`}</summary>
          {template.officialSkills.map((skill) => (
            <div key={skill.name}>
              {catalogSkillLabel(skill.name)}{" "}
              {skill.own ? (
                t`Đang dùng bản của tôi`
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={copySkill.pending}
                  onClick={() => copySkill.run(skill.name)}
                >{t`Tạo bản của tôi`}</Button>
              )}
            </div>
          ))}
          {copySkill.error && <ErrorNotice error={errorDetails(copySkill.error)} />}
        </details>
      ) : null}
      {template.previous && changes && (
        <section className="space-y-2">
          <SectionHeading>Bản {template.version} có gì</SectionHeading>
          {template.releaseNote && <p>{template.releaseNote}</p>}
          {changes.added.length > 0 && (
            <p className="flex flex-wrap gap-x-2">
              <span className="font-medium">Kỹ năng mới</span>
              <span className="text-muted-foreground">
                {changes.added.map(catalogSkillLabel).join(", ")}
              </span>
            </p>
          )}
          {changes.changed.length > 0 && (
            <p className="flex flex-wrap gap-x-2">
              <span className="font-medium">Kỹ năng đổi</span>
              <span className="text-muted-foreground">
                {changes.changed.map(catalogSkillLabel).join(", ")}
              </span>
            </p>
          )}
          {changes.removed.length > 0 && (
            <p className="flex flex-wrap gap-x-2">
              <span className="font-medium">Kỹ năng bỏ</span>
              <span className="text-muted-foreground">
                {changes.removed.map(catalogSkillLabel).join(", ")}
              </span>
            </p>
          )}
          {template.officialSkills?.some((s) => s.own) && <p>Bot đang dùng bản riêng của bạn.</p>}
          {askInstructions && (
            <div>
              <p>Lời dặn mẫu có thay đổi.</p>
              <details>
                <summary>Xem khác biệt</summary>
                <p>{template.previous.instructions}</p>
                <p>{template.instructions}</p>
              </details>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  aria-pressed={instructionChoice === "keep"}
                  onClick={() => setInstructionChoice("keep")}
                >
                  Giữ lời dặn của tôi
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={instructionChoice === "replace"}
                  onClick={() => setInstructionChoice("replace")}
                >
                  Dùng lời dặn mới
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
      {template.setupKnowledge?.map((note) => (
        <details key={note.title}>
          <summary>{note.title}</summary>
          <p>{note.content}</p>
        </details>
      ))}
      {template.setup?.map((step) => (
        <p key={step}>{step}</p>
      ))}
      {template.firstTasks?.[0] && (
        <section>
          <SectionHeading>
            <Trans>Việc đầu tiên</Trans>
          </SectionHeading>
          <p>{template.firstTasks[0]}</p>
        </section>
      )}
      {Boolean(template.requirements?.length) && (
        <p>
          {t`Cần có`}:{" "}
          {template.requirements
            ?.map((r) =>
              r === "image-generation" ? t`Model tạo ảnh` : r === "desktop" ? t`Máy của bạn` : r,
            )
            .join(", ")}
        </p>
      )}
      {template.apps
        .filter((slug) => !botTemplateApps({ apps: [slug] }, catalog.data ?? []).length)
        .map((slug) => (
          <p key={slug} className="flex flex-wrap gap-x-2">
            <span>{slug}</span>
            <span className="text-muted-foreground">
              {catalog.isPending
                ? t`Đang kiểm tra kết nối`
                : catalog.error
                  ? t`Chưa kiểm tra được kết nối`
                  : t`Chưa có trong danh mục kết nối`}
            </span>
          </p>
        ))}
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
            ) : (
              <span>{t`Chưa kết nối`}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
