import { randomUUID } from "node:crypto";
import type { Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { computerProviderDescriptors } from "../../../../packages/adapters/src/providers/computer/fake/fake-computer-settings.test-support";
import {
  captureScreenshot,
  chooseOption,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

async function adminComputers(route: Route) {
  const response = await route.fetch();
  const body = (await response.json()) as { json?: Record<string, unknown> };
  const me = (body.json?.me ?? body.json) as Record<string, unknown> | undefined;
  if (me) {
    me.sandboxProvider = "docker";
    me.isAdmin = true;
    me.computerSettingsEnabled = true;
  }
  await route.fulfill({ response, json: body });
}

test("an admin selects a computer provider and sees its fields", async ({ page }, testInfo) => {
  await signup(
    page,
    `computer-settings-${randomUUID()}@rakazo.test`,
    "password12",
    "Computer settings",
  );
  await completeOnboarding(page);
  await page.route("**/rpc/me", adminComputers);
  await page.route("**/rpc/bootstrap", adminComputers);
  await page.route(/\/rpc\/computerProvider\/get(\?|$)/, (route) =>
    route.fulfill({
      json: {
        json: {
          provider: "default",
          defaultProvider: "docker",
          providers: computerProviderDescriptors(),
          values: {},
          savedSecrets: {},
        },
      },
    }),
  );
  await page.reload();
  const settings = await openUserSettings(page, "computer");
  const form = settings.getByTestId("computer-provider-settings");
  await chooseOption(form.getByLabel("New computers run on"), "Test desktop");
  await form.getByLabel("Desktop ID").fill("ecd-example");
  await form.getByLabel("End user ID").fill("example-user");
  await form.getByLabel("Region").fill("cn-hangzhou");
  await form.getByLabel("Gateway URL").fill("https://gateway.example.com/mcp");
  await expect(form.getByLabel("Access key secret")).toHaveAttribute("type", "password");
  await captureScreenshot(page, testInfo, "computer-provider-settings");
  await chooseOption(form.getByLabel("New computers run on"), "Test cloud");
  await expect(form.getByLabel("API key")).toBeVisible();
  await expect(form.getByLabel("Desktop ID")).toHaveCount(0);
});

for (const enabled of [undefined, false]) {
  test(`Computer settings stay hidden when the flag is ${enabled}`, async ({ page }, testInfo) => {
    await signup(page, `computer-hidden-${randomUUID()}@rakazo.test`, "password12", "Settings");
    await completeOnboarding(page);
    const disabledComputers = async (route: Route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { json?: Record<string, unknown> };
      const me = (body.json?.me ?? body.json) as Record<string, unknown> | undefined;
      if (me) {
        me.sandboxProvider = "none";
        me.isAdmin = true;
        if (enabled === undefined) delete me.computerSettingsEnabled;
        else me.computerSettingsEnabled = enabled;
      }
      await route.fulfill({ response, json: body });
    };
    await page.route("**/rpc/me", disabledComputers);
    await page.route("**/rpc/bootstrap", disabledComputers);
    await page.reload();
    const settings = await openUserSettings(page);
    await expect(settings.getByTestId("settings-nav-computer")).toHaveCount(0);
    await captureScreenshot(page, testInfo, "computer-settings-hidden");
  });
}

test("a team owner can cancel a personal connection on a server with no default", async ({
  page,
}) => {
  await signup(page, `team-computer-${randomUUID()}@rakazo.test`, "password12", "Team owner");
  await completeOnboarding(page);
  const noDefault = async (route: Route) => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.json.me ?? body.json, {
      sandboxProvider: "none",
      computerSettingsEnabled: true,
      isAdmin: false,
    });
    await route.fulfill({ response, json: body });
  };
  await page.route("**/rpc/me", noDefault);
  await page.route("**/rpc/bootstrap", noDefault);
  await page.route(/\/rpc\/computerProvider\/account\/get(\?|$)/, (route) =>
    route.fulfill({
      json: {
        json: {
          provider: "default",
          defaultProvider: "none",
          providers: computerProviderDescriptors(true),
          values: {},
          savedSecrets: {},
        },
      },
    }),
  );
  let writes = 0;
  await page.route("**/rpc/computerProvider/account/update", (route) => {
    writes++;
    return route.abort();
  });
  await page.reload();
  const settings = await openUserSettings(page, "computer");
  const form = settings.getByTestId("computer-provider-settings");
  await expect(form).toContainText("Your provider may charge you");
  await chooseOption(form.getByLabel("Team Computer", { exact: true }), "Test desktop");
  await form.getByLabel("Access key secret").fill("synthetic-token");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form.getByLabel("Access key secret")).toHaveCount(0);
  await expect(form).toContainText("Team Computers are unavailable");
  expect(writes).toBe(0);
});
