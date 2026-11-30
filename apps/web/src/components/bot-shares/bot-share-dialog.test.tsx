// @vitest-environment jsdom
import type { Bot, BotShareSummary } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const botShares = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}));
const copyMock = vi.hoisted(() => vi.fn());

vi.mock("../../lib/query/rpc", () => {
  const rpc = { botShares };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});
vi.mock("../../lib/copy-text", () => ({
  useCopyText: () => [false, copyMock, false, vi.fn()] as const,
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
vi.mock("@rakazo/ui-web", () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Badge: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    BotAvatar: () => <span data-testid="bot-avatar" />,
    Button: ({
      variant: _variant,
      size: _size,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
      <button type={props.type ?? "button"} {...props} />
    ),
    CopyTextFallback: ({ open, text }: { open: boolean; text: string }) =>
      open ? <input readOnly value={text} /> : null,
    Dialog: Box,
    DialogClose: () => null,
    DialogContent: Box,
    DialogHeader: Box,
    DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    Label: ({ htmlFor, children }: { htmlFor?: string; children?: ReactNode }) => (
      <label htmlFor={htmlFor}>{children}</label>
    ),
    SectionHeading: ({ children }: { children?: ReactNode }) => <h3>{children}</h3>,
    Spinner: () => <span role="status" />,
    Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
  };
});

import { BotShareDialog } from "./bot-share-dialog";

const bot: Pick<Bot, "id" | "name" | "color" | "avatarSet"> = {
  id: "bot-1",
  name: "Sales Coach",
  color: "#112233",
  avatarSet: "vnbot",
};

const existingShare: BotShareSummary = {
  id: "share-1",
  title: "Sales Coach",
  botIds: ["bot-1"],
  status: "active",
  maxRecipients: 5,
  claimedCount: 2,
  allowedEmails: ["alice@example.com"],
  expiresAt: null,
  revokedAt: null,
  createdAt: "2026-06-01T00:00:00.000Z",
};

let container: HTMLDivElement;
let root: Root;

function setInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function button(name: string) {
  return [...container.querySelectorAll("button")].find(
    (node) => node.textContent?.trim() === name,
  );
}

async function render(shares: BotShareSummary[] = [existingShare]) {
  botShares.list.mockResolvedValue(shares);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <BotShareDialog bot={bot} onClose={() => undefined} />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() =>
    expect(botShares.list).toHaveBeenCalledWith({ botId: "bot-1" }, expect.anything()),
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const call of Object.values(botShares)) call.mockReset();
  copyMock.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("lists existing share links with claim count and allowlist", async () => {
  await render();
  await vi.waitFor(() =>
    expect(container.querySelector('[data-testid="bot-share-row"]')).toBeTruthy(),
  );
  const rowText = container.querySelector('[data-testid="bot-share-row"]')?.textContent ?? "";
  expect(rowText).toContain("2");
  expect(rowText).toContain("5");
  expect(rowText).toContain("alice@example.com");
});

it("creates a share link, displays the one-time URL, copies it, and refreshes the list", async () => {
  const created: BotShareSummary = {
    id: "share-new",
    title: "Sales Coach",
    botIds: ["bot-1"],
    status: "active",
    maxRecipients: 3,
    claimedCount: 0,
    allowedEmails: ["bob@example.com", "carol@example.com"],
    expiresAt: null,
    revokedAt: null,
    createdAt: "2026-06-02T00:00:00.000Z",
  };
  botShares.create.mockResolvedValue({
    share: created,
    url: "https://vnbot.example/share/bot/tok_secret_123",
  });

  await render([]);
  const maxInput = container.querySelector<HTMLInputElement>('input[type="number"]')!;
  const emailsInput = container.querySelector<HTMLTextAreaElement>("textarea")!;

  await act(async () => {
    setInputValue(maxInput, "3");
    setInputValue(emailsInput, "Bob@Example.com, carol@example.com");
  });
  await act(async () => {
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  expect(botShares.create).toHaveBeenCalledWith({
    botId: "bot-1",
    maxRecipients: 3,
    allowedEmails: ["bob@example.com", "carol@example.com"],
  });

  await vi.waitFor(() =>
    expect(container.querySelector('[data-testid="bot-share-created-url"]')).toBeTruthy(),
  );
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Share link"]')?.value).toBe(
    "https://vnbot.example/share/bot/tok_secret_123",
  );

  await act(async () => button("Copy link")?.click());
  expect(copyMock).toHaveBeenCalledWith("https://vnbot.example/share/bot/tok_secret_123");
  expect(botShares.list).toHaveBeenCalledTimes(2);
});

it("blocks creation and displays a validation error on invalid email input", async () => {
  await render([]);
  const emailsInput = container.querySelector<HTMLTextAreaElement>("textarea")!;
  await act(async () => setInputValue(emailsInput, "not-an-email"));
  await act(async () => {
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  expect(botShares.create).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("not-an-email");
});

it("revokes an active share link and refreshes the list", async () => {
  botShares.revoke.mockResolvedValue({
    ...existingShare,
    status: "revoked",
    revokedAt: "2026-06-03T00:00:00.000Z",
  });
  await render([existingShare]);
  await vi.waitFor(() => expect(button("Revoke")).toBeTruthy());

  await act(async () => button("Revoke")?.click());
  expect(botShares.revoke).toHaveBeenCalledWith({ shareId: "share-1" });
  await vi.waitFor(() => expect(botShares.list).toHaveBeenCalledTimes(2));
});

it("folds revoked links away and offers no revoke for them", async () => {
  await render([
    { ...existingShare, id: "share-old", status: "revoked", revokedAt: "2026-06-03T00:00:00.000Z" },
  ]);
  await vi.waitFor(() => expect(container.textContent).toContain("Closed links (1)"));
  expect(container.textContent).not.toContain("Share links");
  expect(button("Revoke")).toBeUndefined();
});
