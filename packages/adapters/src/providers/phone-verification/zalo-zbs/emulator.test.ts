import { expect, it, vi } from "vitest";
import { emulatedZbsSender } from "./emulator.js";

it("delivers an inspectable code and lets staging choose both recipient failures", async () => {
  const delivered = vi.fn();
  const sender = emulatedZbsSender({ missing: "+84912345670", invalid: "+84912345671" }, delivered);
  const message = {
    phoneNumber: "+84912345672",
    code: "000034",
    expiresInMinutes: 10,
    locale: "vi",
  };
  await sender.send(message);
  expect(delivered).toHaveBeenCalledExactlyOnceWith("+84912345672", "000034");
  await expect(sender.send({ ...message, phoneNumber: "+84912345670" })).rejects.toMatchObject({
    code: "PHONE_ACCOUNT_MISSING",
    message: "Số này chưa dùng Zalo. Vui lòng nhập số khác.",
  });
  await expect(sender.send({ ...message, phoneNumber: "+84912345671" })).rejects.toMatchObject({
    code: "PHONE_NUMBER_INVALID",
  });
  expect(delivered).toHaveBeenCalledTimes(1);
});
