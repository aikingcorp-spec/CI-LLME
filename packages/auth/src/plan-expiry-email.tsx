/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@rakazo/adapter-kit";
import { Text } from "react-email";
import { Button, emailText, greeting, message } from "./email.js";

/** Opens Billing settings, through sign-in when the browser has no session. */
export function planExpiryRenewUrl(webOrigin: string): string {
  const url = new URL("/sign-in", webOrigin);
  url.searchParams.set("next", "/app?settings=billing");
  return url.href;
}

export interface PlanExpiryEmailOptions {
  /** When the prepaid period or trial ends. */
  expiresAt?: Date;
  /** Plan tier display name (e.g. "Standard" or "Pro"). */
  tierName?: string;
}

function formatExpiryDay(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function planExpiryEmail(
  user: { email: string; name: string },
  links: { webOrigin: string; unsubscribeUrl: string },
  locale = "vi",
  options?: PlanExpiryEmailOptions,
): Promise<TransactionalEmail> {
  const isVi = locale.toLowerCase().startsWith("vi");
  const say = emailText(locale);
  const planName = options?.tierName ? `VNBot ${options.tierName}` : "VNBot";
  const expiryDay = options?.expiresAt
    ? formatExpiryDay(options.expiresAt, isVi ? "vi-VN" : locale)
    : null;

  const subject = isVi
    ? expiryDay
      ? `Gói ${planName} sắp hết hạn vào ${expiryDay}`
      : `Gói ${planName} của bạn sắp hết hạn`
    : expiryDay
      ? `Your ${planName} plan expires on ${expiryDay}`
      : `Your ${planName} plan is expiring soon`;

  const intro = isVi
    ? expiryDay
      ? `Gói ${planName} trả trước của bạn sẽ hết hạn vào ngày ${expiryDay}. Gói không tự động gia hạn.`
      : `Gói ${planName} trả trước của bạn sắp hết hạn. Gói không tự động gia hạn.`
    : expiryDay
      ? `Your prepaid ${planName} plan expires on ${expiryDay}. It does not auto-renew.`
      : `Your prepaid ${planName} plan is expiring soon. It does not auto-renew.`;

  const body = isVi
    ? "Gia hạn trước ngày hết hạn để giữ nguyên trợ lý, dữ liệu và công việc đang chạy mà không bị gián đoạn. Thời hạn mới sẽ được cộng nối tiếp từ ngày hết hạn hiện tại."
    : "Renew before expiry to keep your assistants, data, and running work uninterrupted. Any renewal adds onto your current period end date.";

  const buttonLabel = isVi ? "Gia hạn gói" : "Renew plan";

  return message(
    user.email,
    locale,
    subject,
    <>
      <Text>{greeting(say, user.name)}</Text>
      <Text>{intro}</Text>
      <Text>{body}</Text>
      <Button href={planExpiryRenewUrl(links.webOrigin)}>{buttonLabel}</Button>
    </>,
    links.unsubscribeUrl,
  );
}
