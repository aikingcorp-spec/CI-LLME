import { randomUUID } from "node:crypto";
import type { PhoneVerificationMessage, PhoneVerificationSender } from "@rakazo/adapter-kit";
import { ClientError, deadlineSignal } from "@rakazo/core";

class PhoneDeliveryRejected extends ClientError {
  constructor(error: number, locale?: string) {
    const vi = locale?.startsWith("vi");
    super(
      "BAD_REQUEST",
      error === -118
        ? vi
          ? "Số này chưa dùng Zalo. Vui lòng nhập số khác."
          : "This number has no Zalo account. Enter another number."
        : vi
          ? "Số điện thoại không hợp lệ."
          : "Enter a valid phone number.",
      error === -118 ? "PHONE_ACCOUNT_MISSING" : "PHONE_NUMBER_INVALID",
    );
  }
}

export class ZbsSender implements PhoneVerificationSender {
  constructor(
    private readonly options: {
      templateId: string;
      development?: boolean;
      token: () => Promise<string>;
      transport?: typeof fetch;
    },
  ) {}
  describe() {
    return {
      id: "zalo-zbs",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { channel: "Zalo" },
    };
  }
  async send(message: PhoneVerificationMessage) {
    // guidelines/cach-su-dung-va-ung-dung-cua-mau-xac-thuc.md fixes the approved parameter at otp(10).
    if (!message.code.length || message.code.length > 10)
      throw new Error("Invalid OTP template parameter length");
    // ZBS/gui-tin-template-qua-sdt/api-gui-tin-qua-sdt/{api-gui-tin,api-gui-tin-su-dung-development-mode}.md
    const token = await this.options.token();
    const response = await (this.options.transport ?? fetch)(
      "https://business.openapi.zalo.me/message/template",
      {
        method: "POST",
        redirect: "error",
        signal: deadlineSignal(10_000),
        headers: { "Content-Type": "application/json", access_token: token },
        body: JSON.stringify({
          phone: message.phoneNumber.replace(/^\+/, ""),
          template_id: this.options.templateId,
          template_data: { otp: message.code },
          tracking_id: (message.trackingId ?? randomUUID()).replaceAll("-", ""),
          ...(this.options.development && { mode: "development" }),
        }),
      },
    );
    const body = await response.json().catch(() => {
      throw new Error("ZBS delivery returned an unreadable response");
    });
    const error = typeof body?.error === "number" ? body.error : undefined;
    // ZBS/bang-ma-loi/bang-ma-loi.md identifies the only two recipient-correctable errors.
    if (error === -118 || error === -108) throw new PhoneDeliveryRejected(error, message.locale);
    if (!response.ok || error !== 0)
      throw new Error(`ZBS delivery failed (${error ?? response.status})`);
  }
}
