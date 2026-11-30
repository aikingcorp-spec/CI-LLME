import { expect, test } from "@playwright/test";
import type { Routine } from "@rakazo/contracts";
import { captureScreenshot, completeOnboarding, rpc, signup } from "../helpers/helpers";

test("a bot template previews what it adds, then creates a bot with a paused routine", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signup(page, `templates-${Date.now()}@rakazo.test`, "password12", "Template Test");
  await completeOnboarding(page);

  await page.getByRole("button", { name: "Connect apps", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Integrations", exact: true })
    .getByTestId("open-bot-templates")
    .click();
  const dialog = page.getByRole("dialog", { name: "Kho bot", exact: true });
  const cards = dialog.getByTestId("bot-template-card");
  await expect(cards).toHaveCount(4);
  const briefing = dialog.getByRole("button", { name: "Bản tin buổi sáng", exact: true });
  await expect(briefing).toHaveAccessibleDescription(
    "Tóm tắt lịch, thư cần trả lời và tin đáng chú ý mỗi sáng.",
  );
  await expect(briefing.getByText("Hôm nay", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Đóng Kho bot", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Tất cả", exact: true })).toBeFocused();
  await captureScreenshot(page, testInfo, "bot-templates");

  await briefing.click();
  const detail = dialog.getByTestId("bot-template-detail");
  await expect(detail.getByRole("heading", { name: "Bản tin buổi sáng" })).toBeVisible();
  await expect(detail.getByText("Hôm nay", { exact: true })).toBeVisible();
  await expect(detail.getByText("Kỹ năng", { exact: true })).toBeVisible();
  await expect(detail.getByText(/tạm dừng cho đến khi bạn bật$/)).toBeVisible();
  await captureScreenshot(page, testInfo, "bot-template-detail");

  await detail.getByRole("button", { name: "Tạo bot", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/[^/?]+/);
  const botId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.getByTestId("import-setup-card")).toBeVisible();
  await expect(page.getByTestId("import-setup-card")).toContainText("Bản tin buổi sáng");
  const routines = await rpc<Routine[]>(page, "routines/list", { botId });
  expect(routines.map((routine) => [routine.name, routine.active])).toEqual([
    ["Bản tin buổi sáng", false],
  ]);
  await captureScreenshot(page, testInfo, "bot-template-created");

  // Opening the template again offers the bot it made instead of a second one.
  await page.goto(`/app/${botId}?templates`);
  await dialog.getByRole("button", { name: "Bản tin buổi sáng", exact: true }).click();
  await expect(detail.getByRole("button", { name: "Mở", exact: true })).toBeVisible();
});
