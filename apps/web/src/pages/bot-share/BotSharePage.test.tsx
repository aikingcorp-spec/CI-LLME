// @vitest-environment jsdom
import type { Bot, BotShareErrorCode, BotSharePreview } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const botShares = vi.hoisted(() => ({
  preview: vi.fn(),
  import: vi.fn(),
}));
const selectSpaceMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("../../lib/query/rpc", () => {
  const rpc = { botShares, bots: { list: vi.fn(async () => []) } };
  return {
    rpc,
    rpcForSpace: () => rpc,
    createSpaceRpc: () => rpc,
    selectedSpaceId: () => null,
    selectSpace: selectSpaceMock,
  };
});
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});
vi.mock("../../components/PageAccountMenu", () => ({
  PageAccountMenu: () => <div data-testid="account-menu" />,
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values),
    i18n: {
      locale: "en",
      date: (value: Date) => value.toISOString().slice(0, 10),
    },
  }),
}));
vi.mock("@rakazo/ui-web", () => ({
  BotAvatar: () => <span data-testid="bot-avatar" />,
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type={props.type ?? "button"} {...props} />
  ),
  SectionHeading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  Spinner: () => <span role="status" />,
}));

import { BotSharePage } from "./BotSharePage";

const previewData: BotSharePreview = {
  shareId: "share-1",
  title: "VN Tax Helper",
  sharedByName: "Minh Expert",
  maxRecipients: 5,
  claimedCount: 1,
  expiresAt: null,
  alreadyImportedBotId: null,
  alreadyImportedSpaceId: null,
  items: [
    {
      name: "VN Tax Helper",
      description: "Answers tax compliance questions",
      instructions: "Always cite current circulars.",
      color: "#0055aa",
      avatarSet: "vnbot",
      skills: [
        { name: "vat-check", description: "Checks VAT invoices", content: "Read each invoice." },
      ],
      routines: [
        {
          name: "Monthly reminder",
          crons: ["0 9 1 * *"],
          prompt: "Remind filing",
          timezone: "Asia/Ho_Chi_Minh",
        },
      ],
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

function button(name: string) {
  return [...container.querySelectorAll("button")].find(
    (node) => node.textContent?.trim() === name,
  );
}

async function render(path = "/share/bot/valid-token") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/share/bot/:token" element={<BotSharePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  botShares.preview.mockReset();
  botShares.import.mockReset();
  selectSpaceMock.mockReset();
  navigateMock.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("renders the bot preview and imports into the recipient's Space", async () => {
  botShares.preview.mockResolvedValue(previewData);
  const importedBot = {
    id: "bot-imported",
    spaceId: "space-recipient",
    name: "VN Tax Helper",
  } as Bot;
  botShares.import.mockResolvedValue({ bot: importedBot, created: true });

  await render();
  await vi.waitFor(() => expect(container.textContent).toContain("VN Tax Helper"));

  expect(container.textContent).toContain("Minh Expert");
  expect(container.textContent).toContain("Always cite current circulars.");
  expect(container.textContent).toContain("vat-check");
  expect(button("vat-check")?.getAttribute("aria-expanded")).toBe("false");
  await act(async () => button("vat-check")?.click());
  expect(button("vat-check")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("Read each invoice.");
  expect(container.textContent).toContain("Remind filing");
  expect(container.textContent).toContain("Asia/Ho_Chi_Minh");
  expect(container.textContent).toContain("Monthly reminder");
  expect(container.textContent).toContain("paused until you turn it on");

  await act(async () => button("Import bot")?.click());
  expect(botShares.import).toHaveBeenCalledWith({ token: "valid-token" });
  await vi.waitFor(() => {
    expect(selectSpaceMock).toHaveBeenCalledWith("space-recipient");
    expect(navigateMock).toHaveBeenCalledWith("/app/bot-imported", { replace: true });
  });
});

it("redirects immediately when the recipient already imported this link", async () => {
  botShares.preview.mockResolvedValue({
    ...previewData,
    alreadyImportedBotId: "bot-existing",
    alreadyImportedSpaceId: "space-existing",
  });

  await render();
  await vi.waitFor(() => {
    expect(selectSpaceMock).toHaveBeenCalledWith("space-existing");
    expect(navigateMock).toHaveBeenCalledWith("/app/bot-existing", { replace: true });
  });
  expect(button("Import bot")).toBeUndefined();
});

it.each<[BotShareErrorCode, string]>([
  ["BOT_SHARE_NOT_FOUND", "does not exist"],
  ["BOT_SHARE_REVOKED", "đã bị thu hồi"],
  ["BOT_SHARE_EXPIRED", "expired"],
  ["BOT_SHARE_FULL", "Link này đã hết lượt nhận."],
  ["BOT_SHARE_EMAIL_NOT_ALLOWED", "email is not allowed"],
])("displays a clear message when preview fails with %s", async (code, expectedText) => {
  botShares.preview.mockRejectedValue({ code });

  await render();
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).toBeTruthy());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(expectedText);
  expect(button("Retry")).toBeUndefined();
});

it("shows the domain error when import loses the last-slot race", async () => {
  botShares.preview.mockResolvedValue(previewData);
  botShares.import.mockRejectedValue({ code: "BOT_SHARE_FULL" });

  await render();
  await vi.waitFor(() => expect(button("Import bot")).toBeTruthy());

  await act(async () => button("Import bot")?.click());
  await vi.waitFor(() =>
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Link này đã hết lượt nhận.",
    ),
  );
  expect(navigateMock).not.toHaveBeenCalled();
});

it("takes the preview to plans with its exact return link", async () => {
  botShares.preview.mockResolvedValue({ ...previewData, requiresPlan: true });
  await render();
  await vi.waitFor(() => expect(button("Chọn gói Starter hoặc gói Team")).toBeTruthy());
  await act(async () => button("Chọn gói Starter hoặc gói Team")?.click());
  expect(navigateMock).toHaveBeenCalledWith("/app?plans&next=%2Fshare%2Fbot%2Fvalid-token");
  expect(botShares.import).not.toHaveBeenCalled();
});
