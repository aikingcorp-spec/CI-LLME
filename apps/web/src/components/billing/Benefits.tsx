import { Trans } from "@lingui/react/macro";
import type { BenefitItem, CommerceBenefits } from "@rakazo/contracts";
import { Badge, SectionHeading, Skeleton } from "@rakazo/ui-web";
import { Disclosure } from "@rakazo/ui-web/components/ui/disclosure";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { VNBOT_PRICING_URL } from "../../lib/vnbot-links";
import { useBilling } from "./SubscriptionGate";

export function useCommerceBenefits(client: RpcClient, enabled = true) {
  const queries = useSpaceQueries();
  return useQuery({
    ...queries.billing.benefits.queryOptions(),
    queryFn: () => client.billing.benefits(),
    enabled,
  });
}

export function BenefitsPanel({ client }: { client: RpcClient }) {
  const { status } = useBilling();
  const read = useCommerceBenefits(client);
  if (!read.data)
    return read.isError ? (
      <p role="alert">Không tải được quyền lợi.</p>
    ) : (
      <Skeleton className="h-16" />
    );
  return <BenefitsList benefits={read.data} billingEnabled={status !== null} />;
}

const labels = { free: "Free", starter: "gói Starter", team: "gói Team", business: "Business" };
export function BenefitsList({
  benefits,
  billingEnabled = true,
}: {
  benefits: CommerceBenefits;
  billingEnabled?: boolean;
}) {
  const { plan, items, teamPreview, renewal, usagePercent, resetAt } = benefits;
  function group(title: string, rows: BenefitItem[]) {
    if (!rows.length) return null;
    return (
      <section>
        <SectionHeading>{title}</SectionHeading>
        <ul className="divide-y divide-border">
          {rows.map((item) => {
            const status =
              item.id === "computer"
                ? [
                    usagePercent != null && `Đã dùng ${usagePercent}%`,
                    resetAt &&
                      `Làm mới ngày ${new Date(resetAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}`,
                  ].filter((value): value is string => Boolean(value))
                : [];
            const demoOffer = item.demo && item.group === "partner" && item.pending;
            const link = new URL(item.link, window.location.href);
            const space = new URLSearchParams(window.location.search).get("space");
            if (item.link.startsWith("?settings=") && space) link.searchParams.set("space", space);
            return (
              <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={item.id}>
                <div>
                  <p>
                    {item.title} {item.demo && <Badge variant="outline">Mẫu</Badge>}
                  </p>
                  <div className="text-body-sm text-muted-foreground">
                    {status.length ? (
                      status.map((line) => <p key={line}>{line}</p>)
                    ) : (
                      <p>{item.description || "Có sẵn"}</p>
                    )}
                  </div>
                  {item.conditions && <p className="text-body-sm">Điều kiện: {item.conditions}</p>}
                  {item.pending && !demoOffer && <p>{item.pending}</p>}
                </div>
                {demoOffer ? (
                  <Disclosure summary={item.action}>{item.pending}</Disclosure>
                ) : (
                  <div>
                    <a
                      className="underline"
                      href={link.href}
                      rel={item.disclosure ? "sponsored noopener" : undefined}
                    >
                      {item.action}
                    </a>
                    {item.disclosure && (
                      <p className="text-body-sm text-muted-foreground">{item.disclosure}</p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  return (
    <div className="space-y-5">
      <div>
        <SectionHeading as="h2">{labels[plan]}</SectionHeading>
        {benefits.pioneer && (
          <div>
            <p>
              Thành viên tiên phong <Badge variant="outline">Mẫu</Badge>
            </p>
            {benefits.pioneer.gifts.map((g) => (
              <p key={g}>Quà mẫu: {g}</p>
            ))}
            {benefits.pioneer.protectedUntil && (
              <p>
                Giữ giá đến {new Date(benefits.pioneer.protectedUntil).toLocaleDateString("vi-VN")}.
              </p>
            )}
          </div>
        )}
        {renewal && (
          <p>
            Gia hạn ngày{" "}
            {new Date(renewal).toLocaleDateString("vi-VN", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </p>
        )}
      </div>
      {group(
        "Đang dùng được",
        items.filter((item) => item.group === "privilege" || item.group === "gift"),
      )}
      {group(
        "Hệ sinh thái AIKING",
        items.filter((item) => item.group === "ecosystem"),
      )}
      {group(
        "Ưu đãi đối tác",
        items.filter((item) => item.group === "partner"),
      )}
      {teamPreview.length > 0 && (
        <section className="text-muted-foreground">
          <SectionHeading>Mở khi lên gói Team</SectionHeading>
          <ul>
            {teamPreview.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {item.title} {item.demo && <Badge variant="outline">Mẫu</Badge>}
                </span>
                <a className="underline" href={VNBOT_PRICING_URL}>
                  Xem gói Team
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plan === "free" &&
        (billingEnabled ? (
          <a className="underline" href={VNBOT_PRICING_URL}>
            Khám phá gói Starter và gói Team →
          </a>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>VNBot Cloud is coming soon.</Trans>
          </p>
        ))}
    </div>
  );
}

export function PlanGifts({
  offers,
  plan,
}: {
  offers: CommerceBenefits["offers"];
  plan: CommerceBenefits["plan"];
}) {
  const gifts = offers.filter((item) => item.group === "gift" && item.plans.includes(plan));
  if (!gifts.length) return null;
  return (
    <div>
      <SectionHeading variant="label">Quà khi tham gia</SectionHeading>
      {gifts.map((item) => (
        <p key={item.title}>
          {item.title} {item.demo && <Badge variant="outline">Mẫu</Badge>}
        </p>
      ))}
    </div>
  );
}
