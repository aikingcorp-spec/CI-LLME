// @vitest-environment jsdom
import type { Bot, BotTemplateListing } from "@rakazo/contracts";
import {
  BOT_TEMPLATE_CHANGED,
  parseTemplateCatalog,
  templateCatalogListing,
} from "@rakazo/contracts";
import bundled from "@rakazo/core/bot-template-catalog.json" with { type: "json" };
import { deferred } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const bots = vi.hoisted(() => ({
  templates: vi.fn(),
  createFromTemplate: vi.fn(),
  updateFromTemplate: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
}));
vi.mock("../../lib/query/rpc", () => {
  const rpc = { bots, connections: { catalog: vi.fn(async () => []) } };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values),
    i18n: { locale: "en" },
  }),
}));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@rakazo/ui-web", () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({
      variant: _variant,
      size: _size,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
      <button type="button" {...props} />
    ),
    BotAvatar: () => <span />,
    Dialog: Box,
    DialogClose: () => null,
    DialogContent: Box,
    DialogHeader: Box,
    DialogTitle: Box,
    SectionHeading: Box,
    Spinner: () => <span role="status" />,
  };
});
vi.mock("../integrations/plugin-marketplace", () => ({ PluginLogo: () => null, ROW_HOVER: "" }));

import { useSpaceQueries } from "../../lib/query/query";
import { BotTemplatesDialog } from "./bot-templates-dialog";

const template: BotTemplateListing = {
  id: "weekly-digest",
  version: 3,
  name: "Weekly digest",
  summary: "A summary every Friday",
  sample: "**Friday**",
  description: "",
  instructions: "Summarize the week.",
  skills: [],
  routines: [],
  apps: [],
  botId: null,
};
const made = { id: "bot-new", name: "Weekly digest" } as Bot;

/** Another screen that lists the space's bots. */
function Roster() {
  useQuery(useSpaceQueries().bots.list.queryOptions());
  return null;
}

const onOpenBot = vi.fn();
let container: HTMLDivElement;
let root: Root;
const onPricing = vi.fn();
async function render(
  listed: BotTemplateListing = template,
  click = true,
  extra: BotTemplateListing[] = [],
) {
  bots.templates.mockResolvedValue([listed, ...extra]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (open: boolean) => (
    <QueryClientProvider client={client}>
      <Roster />
      {open ? (
        <BotTemplatesDialog onPricing={onPricing} onClose={() => undefined} onOpenBot={onOpenBot} />
      ) : null}
    </QueryClientProvider>
  );
  await act(async () => root.render(tree(true)));
  await vi.waitFor(() =>
    expect(container.querySelector('[data-testid="bot-template-card"]')).toBeTruthy(),
  );
  if (click)
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid="bot-template-card"]')!.click(),
    );
  return { close: () => act(async () => root.render(tree(false))) };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const call of Object.values(bots)) call.mockReset();
  bots.list.mockResolvedValue([]);
  onOpenBot.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function button(name: string) {
  return [...container.querySelectorAll("button")].find(
    (node) => node.textContent?.trim() === name,
  );
}
const back = () => container.querySelector<HTMLButtonElement>('button[aria-label="Quay lại"]');
const alert = () => container.querySelector('[role="alert"]')?.textContent;

it("creates one bot, holds the page meanwhile, reads the bots again, then opens it and stays held", async () => {
  const creating = deferred<{ bot: Bot; created: boolean }>();
  bots.createFromTemplate.mockReturnValue(creating.promise);
  await render();
  await act(async () => {
    button("Tạo bot")?.click();
    button("Tạo bot")?.click();
  });
  expect(bots.createFromTemplate.mock.calls).toEqual([
    [{ templateId: "weekly-digest", version: 3, name: "Weekly digest" }],
  ]);
  expect(button("Đang tạo…")?.disabled).toBe(true);
  expect(back()?.disabled).toBe(true);
  expect(onOpenBot).not.toHaveBeenCalled();

  await act(async () => creating.resolve({ bot: made, created: true }));
  await vi.waitFor(() => expect(onOpenBot).toHaveBeenCalledWith(made));
  expect(bots.list).toHaveBeenCalledTimes(2);
  expect(button("Đang tạo…")?.disabled).toBe(true);
});

it("says why the bot was not created and offers the page again", async () => {
  bots.createFromTemplate.mockRejectedValue({ code: "INTERNAL_SERVER_ERROR" });
  await render();
  await act(async () => button("Tạo bot")?.click());
  expect(alert()).toBe("Không tạo được bot");
  expect(button("Tạo bot")?.disabled).toBe(false);
  expect(back()?.disabled).toBe(false);
  expect(onOpenBot).not.toHaveBeenCalled();
  expect(bots.list).toHaveBeenCalledTimes(1);
});

it("reads the templates again when the one shown has changed", async () => {
  bots.createFromTemplate.mockRejectedValue({ data: { reason: BOT_TEMPLATE_CHANGED } });
  await render();
  await act(async () => button("Tạo bot")?.click());
  expect(alert()).toBe("Mẫu bot vừa thay đổi. Vui lòng xem lại.");
  expect(bots.templates).toHaveBeenCalledTimes(2);
});

it("opens the bot a template already made, and says when it cannot", async () => {
  bots.get.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" }).mockResolvedValue(made);
  await render({ ...template, botId: "bot-new" });
  await act(async () => button("Mở")?.click());
  expect(alert()).toBe("Không mở được bot");
  expect(button("Mở")?.disabled).toBe(false);

  await act(async () => button("Mở")?.click());
  expect(bots.get).toHaveBeenLastCalledWith({ botId: "bot-new" });
  expect(onOpenBot).toHaveBeenCalledWith(made);
});

it("does not open a bot that arrives after the templates were closed", async () => {
  const creating = deferred<{ bot: Bot; created: boolean }>();
  bots.createFromTemplate.mockReturnValue(creating.promise);
  const dialog = await render();
  await act(async () => button("Tạo bot")?.click());
  await dialog.close();
  await act(async () => creating.resolve({ bot: made, created: true }));
  expect(onOpenBot).not.toHaveBeenCalled();
  // The roster still on screen lists the new bot.
  await vi.waitFor(() => expect(bots.list).toHaveBeenCalledTimes(2));
});

it("C01 renders the Vietnamese offline catalog returned by the API", async () => {
  const catalog = parseTemplateCatalog(bundled);
  const rows = catalog.templates.map((entry) => ({
    ...templateCatalogListing(catalog, entry),
    botId: null,
  }));
  expect(rows).toHaveLength(22);
  await render(rows[0], false, rows.slice(1));
  for (const entry of rows) expect(container.textContent).toContain(entry.name);
  expect(container.textContent).not.toContain("Bộ mẫu mới đang được soạn.");
  await act(async () => button("Nghiên cứu")!.click());
  expect(container.querySelectorAll('[data-testid="bot-template-card"]')).toHaveLength(1);
  expect(container.textContent).toContain("Theo dõi chủ đề");
});
it("C02 filters categories and opens pricing for a locked card", async () => {
  await render({ ...template, name: "Bản tin buổi sáng", category: "Công việc" }, false, [
    { ...template, id: "restricted", category: "Lập trình", locked: true, requiredPlan: "pro" },
  ]);
  expect(container.textContent).toContain("Bản tin buổi sáng");
  await act(async () => button("Lập trình")!.click());
  expect(container.textContent).not.toContain("Bản tin buổi sáng");
  const card = container.querySelector<HTMLButtonElement>('[data-testid="bot-template-card"]')!;
  expect(card.textContent).toContain("Có trong gói Team");
  await act(async () => card.click());
  await act(async () => button("Xem gói")?.click());
  expect(onPricing).toHaveBeenCalled();
  expect(bots.createFromTemplate).not.toHaveBeenCalled();
});
it("C03 previews, defers and confirms the update", async () => {
  bots.updateFromTemplate.mockResolvedValue(made);
  await render({
    ...template,
    botId: made.id,
    previous: { ...template, version: 2, instructions: "Trước đây" },
  });
  expect(container.textContent).toContain("Trước đây");
  await act(async () => button("Để sau")!.click());
  expect(bots.updateFromTemplate).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Có bản mới");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-testid="bot-template-card"]')!.click(),
  );
  await act(async () => button("Dùng lời dặn mới")!.click());
  await act(async () => button("Cập nhật")!.click());
  expect(bots.updateFromTemplate).toHaveBeenCalledWith({
    botId: made.id,
    templateId: template.id,
    version: 3,
    instructions: "replace",
  });
});

it("shows the preparation note once beside a sparse catalog", async () => {
  await render(template, false);
  expect(container.textContent?.split("Bộ mẫu mới đang được soạn.")).toHaveLength(2);
});

it("filters installed versions and available updates separately", async () => {
  await render(template, false, [
    {
      ...template,
      id: "installed",
      name: "Đã cài",
      botId: "bot-1",
      installedVersion: 2,
      previous: { ...template, version: 2 },
    },
  ]);
  await act(async () => button("Của tôi")!.click());
  expect(container.querySelectorAll('[data-testid="bot-template-card"]')).toHaveLength(1);
  expect(container.textContent).toContain("Bản 2");
  await act(async () => button("Có bản mới (1)")!.click());
  expect(container.querySelectorAll('[data-testid="bot-template-card"]')).toHaveLength(1);
});
