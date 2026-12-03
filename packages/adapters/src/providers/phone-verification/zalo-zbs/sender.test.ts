import { expect, it, vi } from "vitest";
import { ZbsSender } from "./sender.js";

const challenge = {
  phoneNumber: "+84987654321",
  code: "001234",
  expiresInMinutes: 10,
  trackingId: "challenge11",
};
it("sends the approved development OTP with the same tracking id on retry", async () => {
  const transport = vi.fn<typeof fetch>(async () => Response.json({ error: 0 }));
  const sender = new ZbsSender({
    templateId: "approved",
    development: true,
    token: async () => "fake",
    transport,
  });
  await sender.send(challenge);
  await sender.send(challenge);
  for (const [url, init] of transport.mock.calls) {
    expect(url).toBe("https://business.openapi.zalo.me/message/template");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("access_token")).toBe("fake");
    expect(JSON.parse(String(init?.body))).toEqual({
      phone: "84987654321",
      template_id: "approved",
      template_data: { otp: "001234" },
      tracking_id: "challenge11",
      mode: "development",
    });
  }
  expect(transport).toHaveBeenCalledTimes(2);
});
it.each([
  [-118, "PHONE_ACCOUNT_MISSING"],
  [-108, "PHONE_NUMBER_INVALID"],
] as const)("maps %i to an actionable error", async (error, code) => {
  const sender = new ZbsSender({
    templateId: "approved",
    token: async () => "fake",
    transport: async () => Response.json({ error }),
  });
  await expect(sender.send(challenge)).rejects.toMatchObject({ kind: "BAD_REQUEST", code });
});
it.each([-115, -144, -135, -120, -124])(
  "reports provider failure %i without exposing its body",
  async (error) => {
    const sender = new ZbsSender({
      templateId: "approved",
      token: async () => "fake",
      transport: async () => Response.json({ error, message: "private" }),
    });
    await expect(sender.send(challenge)).rejects.toThrow(`ZBS delivery failed (${error})`);
  },
);

it("refuses a code that cannot fit the approved template before requesting credentials", async () => {
  const token = vi.fn(async () => "fake");
  await expect(
    new ZbsSender({ templateId: "approved", token }).send({ ...challenge, code: "12345678901" }),
  ).rejects.toThrow("length");
  expect(token).not.toHaveBeenCalled();
});
