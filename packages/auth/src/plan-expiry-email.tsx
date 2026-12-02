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
  activity?: {
    day: number;
    replies: number;
    completed: number;
    trial?: boolean;
    retentionEndsAt?: Date;
  };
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
  links: { webOrigin: string; unsubscribeUrl?: string },
  locale = "vi",
  options?: PlanExpiryEmailOptions,
): Promise<TransactionalEmail> {
  const isVi = locale.toLowerCase().startsWith("vi");
  const say = emailText(locale);
  const planName = options?.tierName ? `VNBot ${options.tierName}` : "VNBot";
  const expiryDay = options?.expiresAt
    ? formatExpiryDay(options.expiresAt, isVi ? "vi-VN" : locale)
    : null;

  if (options?.activity) {
    const { day, replies, completed, retentionEndsAt } = options.activity;
    const subject = options.activity.trial
      ? "Đội bot của bạn vẫn còn nguyên"
      : day < 0
        ? `Gói VNBot của bạn còn ${-day} ngày`
        : day === 0
          ? "Gói VNBot của bạn vừa hết hạn"
          : `Gói VNBot của bạn đã hết hạn ${day} ngày`;
    return message(
      user.email,
      "vi",
      subject,
      <>
        <Text>Chào {user.name},</Text>
        <Text>{subject}.</Text>
        <Text>
          Trong kỳ này, bot đã hoàn thành {completed} lượt chạy và gửi {replies} tin nhắn trả lời.
        </Text>
        <Text>
          {day < 0
            ? "Bạn có thể gia hạn bằng mã QR trong mục Thanh toán để máy bot đám mây tiếp tục chạy."
            : "Máy bot đám mây đã dừng. Gia hạn trong thời gian này để dùng tiếp bot, cuộc trò chuyện và tệp của bạn."}
        </Text>
        {day >= 0 && retentionEndsAt && (
          <Text>VNBot giữ dữ liệu đến ngày {formatExpiryDay(retentionEndsAt, "vi-VN")}.</Text>
        )}
        {day === 0 && (
          <Text>
            Bạn có thể dùng tiếp VNBot Cloud hoặc đưa bot về máy của bạn. Lời dặn, kỹ năng và lịch
            chạy đi theo bot. File làm việc và trí nhớ ở lại trên máy cũ.
          </Text>
        )}
        <Button href={planExpiryRenewUrl(links.webOrigin)}>
          {day === 0 ? "Chọn cách tiếp tục" : "Gia hạn gói"}
        </Button>
      </>,
      links.unsubscribeUrl,
    );
  }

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
