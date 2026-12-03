import { expect, test } from "@playwright/test";
import type { BotTemplateListing, Routine } from "@rakazo/contracts";
import { OfficialPackageSchema } from "@rakazo/contracts";
import { createDb } from "@rakazo/db";
import { captureScreenshot, rpc, signup, usePasswordSignIn } from "../helpers/helpers";

test("a bot template previews what it adds, then creates a bot with a paused routine", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const email = `templates-${Date.now()}@rakazo.test`;
  await signup(page, email, "password12", "Template Test");
  await page.getByRole("button", { name: "Thêm nhân viên từ Kho bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Kho bot", exact: true });
  const cards = dialog.getByTestId("bot-template-card");
  await expect(cards).toHaveCount(22);
  const briefing = dialog.getByRole("button", { name: "Bản tin buổi sáng", exact: true });
  await expect(briefing).toHaveAccessibleDescription(
    "Tóm tắt lịch, thư cần trả lời và tin đáng chú ý mỗi sáng.",
  );
  await expect(briefing.getByText("Hôm nay", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Đóng Kho bot", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Khám phá", exact: true })).toBeFocused();
  await captureScreenshot(page, testInfo, "bot-templates");

  await page.setViewportSize({ width: 390, height: 844 });
  await captureScreenshot(page, testInfo, "bot-templates-narrow");
  await page.context().clearCookies();
  await usePasswordSignIn(page);
  await page.goto("/app?templates=morning-briefing");
  await expect(page).toHaveURL(/sign-in\?next=%2Fapp%3Ftemplates%3Dmorning-briefing/);
  const emailChoice = page.getByRole("button", { name: /Continue with email|Tiếp tục với email/i });
  await expect(page.locator('input[type="email"]').or(emailChoice)).toBeVisible();
  if (await emailChoice.isVisible()) await emailChoice.click();
  await page.locator('input[type="email"]').fill(email);
  await page.getByLabel(/^(Password|Mật khẩu)$/i).fill("password12");
  await page.getByRole("button", { name: /^(Sign in|Đăng nhập)$/i }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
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

test("a selected catalog skill shows its missing app and plugin before the model starts", async ({
  page,
}, testInfo) => {
  await signup(page, "catalog-needs-" + Date.now() + "@example.test", "password12", "Catalog Test");
  const templates = await rpc<BotTemplateListing[]>(page, "bots/templates", {});
  const template = templates.find((t) => t.id === "inbox-triage")!;
  const { bot } = await rpc<{ bot: { id: string } }>(page, "bots/createFromTemplate", {
    templateId: template.id,
    version: template.version,
  });
  // The published demo catalog has no required plugin. Give this isolated installed
  // package a plugin dependency without introducing a product fixture or external install.
  const { prisma, pool } = createDb(process.env.DATABASE_URL!);
  let skill: string;
  try {
    const installed = await prisma.capabilityInstall.findUniqueOrThrow({
      where: { botId: bot.id },
    });
    const pack = OfficialPackageSchema.parse(installed.config);
    skill = pack.template.skills[0]!.name;
    await prisma.capabilityInstall.update({
      where: { id: installed.id },
      data: {
        config: {
          ...pack,
          skillRequirements: {
            ...pack.skillRequirements,
            [skill]: { apps: ["gmail"], plugins: ["demo-plugin"] },
          },
        },
      },
    });
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
  await page.goto("/app/" + bot.id);
  await rpc(page, "threads/send", { botId: bot.id, text: "Use skill: " + skill });
  const setup = page.getByRole("link", { name: "Cài plugin demo-plugin" });
  await expect(setup).toBeVisible();
  await expect(page.getByRole("group", { name: /Gmail/ }).last()).toBeVisible();
  await captureScreenshot(page, testInfo, "catalog-missing-app-plugin");
  await setup.click();
  await expect(page).toHaveURL(/integrations/);
});
