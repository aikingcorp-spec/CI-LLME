import { randomUUID } from "node:crypto";
import { getLogger } from "@rakazo/logging";
import { ZbsSender } from "./sender.js";

/** In-process substitute for the by-phone API. Captures OTPs only when explicitly selected. */
export function emulatedZbsSender(
  options: { missing?: string; invalid?: string },
  delivered = (phone: string, code: string) => {
    getLogger().warn("phone verification code (emulator)", {
      phoneNumber: `***${phone.slice(-3)}`,
      code,
    });
  },
) {
  const templateId = "offline-template";
  const accessToken = "offline-access";
  // ZBS/gui-tin-template-qua-sdt/api-gui-tin-qua-sdt/api-gui-tin.md and ZBS/bang-ma-loi/bang-ma-loi.md
  const transport: typeof fetch = async (url, init) => {
    if (url !== "https://business.openapi.zalo.me/message/template")
      throw new Error("Unexpected emulator endpoint");
    function fail(error: number, message: string) {
      return Response.json({ error, message });
    }
    if (init?.method !== "POST") return fail(-106, "Method unsupported");
    if (new Headers(init.headers).get("access_token") !== accessToken)
      return fail(-124, "Access token invalid");
    const body = JSON.parse(String(init.body));
    if (body.template_id !== templateId) return fail(-109, "Template ID invalid");
    const phone = `+${body.phone}`;
    if (phone === options.invalid || !/^84\d{9}$/.test(body.phone))
      return fail(-108, "Phone number invalid");
    if (phone === options.missing) return fail(-118, "Zalo account not existed");
    if (!body.template_data?.otp) return fail(-1122, "template data is missing a parameter otp");
    if (body.template_data.otp.length > 10) return fail(-1121, "otp data breaks max length");
    delivered(phone, body.template_data.otp);
    return Response.json({
      error: 0,
      message: "Success",
      data: {
        msg_id: randomUUID(),
        sent_time: String(Date.now()),
        sending_mode: "1",
        quota: { dailyQuota: "500", remainingQuota: "499" },
      },
    });
  };
  return new ZbsSender({ templateId, token: async () => accessToken, transport });
}
