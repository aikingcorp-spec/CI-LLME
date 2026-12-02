import { Trans, useLingui } from "@lingui/react/macro";
import type { BotSharePreviewItem } from "@rakazo/contracts";
import { formatCron } from "@rakazo/core";
import { cronLabels } from "@rakazo/i18n/cron";
import { SectionHeading } from "@rakazo/ui-web";
import { Disclosure } from "@rakazo/ui-web/components/ui/disclosure";
import { Clock, ScrollText } from "lucide-react";
export function SnapshotContent({ primary }: { primary: BotSharePreviewItem }) {
  const { i18n } = useLingui();
  const schedule = (crons: string[]) =>
    crons.map((cron) => formatCron(cron, cronLabels(i18n.locale))).join(", ");
  return (
    <>
      {primary.needs?.length ? (
        <section className="space-y-2">
          <SectionHeading>Bot này cần thêm</SectionHeading>
          <ul>
            {primary.needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p>Phần còn lại của bot vẫn dùng ngay được.</p>
        </section>
      ) : null}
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
                <Disclosure
                  className="min-w-0"
                  summary={skill.name}
                  summaryClassName="text-body-sm font-medium"
                >
                  {skill.description ? (
                    <div className="text-label text-muted-foreground">{skill.description}</div>
                  ) : null}
                  <pre className="whitespace-pre-wrap break-words">{skill.content}</pre>
                </Disclosure>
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
                    <p>{routine.prompt}</p>
                    <Trans>
                      {schedule(routine.crons)} ({routine.timezone}), paused until you turn it on
                    </Trans>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
