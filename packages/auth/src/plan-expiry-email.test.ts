import { expect, it } from "vitest";
import { planExpiryEmail } from "./plan-expiry-email.js";

it("renders the trial ending with recorded work and the organization's deadline", async () => {
  const options = { day: 0, trial: true, replies: 4, completed: 2 };
  const render = (retentionEndsAt?: Date) =>
    planExpiryEmail(
      { name: "Owner", email: "owner@example.test" },
      { webOrigin: "https://example.test" },
      "vi",
      { activity: { ...options, retentionEndsAt } },
    );
  const deadline = new Date("2027-01-29T12:00:00Z");
  const mail = await render(deadline);
  expect(mail.subject).toBe("Đội bot của bạn vẫn còn nguyên");
  expect(mail.text).toContain("2 lượt chạy");
  expect(mail.text).toContain("4 tin nhắn");
  expect(mail.text).toContain(
    deadline.toLocaleDateString("vi-VN", { year: "numeric", month: "short", day: "numeric" }),
  );
  expect(mail.text).toContain("settings%3Dbilling");
  expect((await render()).text).not.toContain("giữ dữ liệu đến ngày");
});
