// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Me, RakazoDesktop } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { HostComputerPrompt } from "./host-computer-prompt";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@rakazo/ui-web", () => {
  const Block = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({
      variant: _variant,
      size: _size,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
      open ? <div role="dialog">{children}</div> : null,
    DialogContent: Block,
    DialogDescription: Block,
    DialogHeader: Block,
    DialogTitle: Block,
  };
});

vi.mock("../../lib/query/rpc", () => {
  const rpc = { me: vi.fn() };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});

function viTranslationFor(msgid: string): string | undefined {
  const catalog = readFileSync(
    path.resolve(import.meta.dirname, "../../../../../packages/i18n/locales/vi/messages.po"),
    "utf8",
  );
  const block = catalog
    .split("\n\n")
    .find((entry) => entry.includes(`msgid ${JSON.stringify(msgid)}\n`));
  const raw = block?.match(/^msgstr (".*")$/m)?.[1];
  return raw === undefined ? undefined : (JSON.parse(raw) as string);
}

let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createQueryRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  vi.unstubAllGlobals();
});

function linuxDesktop(overrides: Record<string, unknown> = {}) {
  const revokeAccess = vi.fn(async () => undefined);
  const requestAccess = vi.fn(async () => true);
  window.rakazoDesktop = {
    platform: "linux",
    computer: {
      managesHostChoice: true,
      onConfigure: () => () => undefined,
      revokeAccess,
      requestAccess,
      ...overrides,
    },
  } as unknown as RakazoDesktop;
  return { revokeAccess, requestAccess };
}

function makeMe(overrides: Partial<Me>): Me {
  return {
    user: { id: "user-1", email: "owner@vnbot.vn", name: "Owner" },
    canChooseHostComputer: true,
    computerHost: null,
    sandboxProvider: "none",
    ...overrides,
  } as Me;
}

describe("VNBot 0.6.0 Linux Docker HostComputerPrompt scenarios", () => {
  it.each([
    ["runtime-missing", "sudo apt install docker.io"],
    ["runtime-permission-denied", "sudo usermod"],
    ["runtime-stopped", "đã thử khởi động Docker"],
    ["low-disk", "3 GB"],
    ["supervisor-failed", "dịch vụ"],
  ] as const)("explains %s at first demand", async (reason, text) => {
    linuxDesktop();
    await act(async () =>
      root.render(
        <HostComputerPrompt
          initialMe={makeMe({ computerHostRequested: true, sandboxFallbackReason: reason })}
        />,
      ),
    );
    expect(host.textContent).toContain(text);
    expect(host.querySelector('button[aria-label="Bảo mật dữ liệu"]')?.textContent).toContain(
      "Khuyên dùng",
    );
  });
  it("leaves the machine undecided until its first computer request", async () => {
    const { revokeAccess, requestAccess } = linuxDesktop();
    await act(async () =>
      root.render(<HostComputerPrompt initialMe={makeMe({ sandboxProvider: "docker" })} />),
    );
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(revokeAccess).not.toHaveBeenCalled();
    expect(requestAccess).not.toHaveBeenCalled();
  });
  it("preserves an upgraded 0.5.1 Linux customer's computerHost=this-mac choice when Docker becomes available", async () => {
    const { revokeAccess } = linuxDesktop();

    await act(async () => {
      root.render(
        <HostComputerPrompt
          initialMe={makeMe({ sandboxProvider: "docker", computerHost: "this-mac" })}
        />,
      );
      await flush();
    });

    expect(revokeAccess).not.toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("has Vietnamese translations for first-start image build progress strings", () => {
    const building = viTranslationFor("Setting up the bot computer (first start only)…");
    const pulling = viTranslationFor("Downloading the bot computer…");
    const slow = viTranslationFor("This can take a few minutes.");
    expect(building).toBe("Đang tạo máy riêng cho bot (chỉ làm một lần)…");
    expect(pulling).toBe("Đang tải máy riêng cho bot…");
    expect(slow).toBe("Việc này có thể mất vài phút.");
  });
});

it.each(["win32", "darwin"] as const)(
  "A01 recommends Tiện lợi on %s only when a bot needs a computer",
  async (platform) => {
    linuxDesktop();
    window.rakazoDesktop = { ...window.rakazoDesktop!, platform };
    const me = makeMe({ sandboxFallbackReason: "runtime-missing" });
    await act(async () => root.render(<HostComputerPrompt initialMe={me} />));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () =>
      root.render(<HostComputerPrompt initialMe={{ ...me, computerHostRequested: true }} />),
    );
    expect(host.querySelector('button[aria-label="Tiện lợi"]')?.textContent).toContain(
      "Khuyên dùng",
    );
    expect(host.querySelector("a")?.textContent).toContain("cài Docker");
  },
);

it("A18 hides the first-use dialog from invited accounts", async () => {
  linuxDesktop();
  await act(async () =>
    root.render(
      <HostComputerPrompt
        initialMe={makeMe({ canChooseHostComputer: false, computerHostRequested: true })}
      />,
    ),
  );
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it.each(["win32", "darwin"] as const)(
  "A02 saves isolation before retrying stopped Docker on %s",
  async (platform) => {
    const retryIsolation = vi.fn(async () => undefined);
    const { revokeAccess, requestAccess } = linuxDesktop({ retryIsolation });
    window.rakazoDesktop = { ...window.rakazoDesktop!, platform };
    await act(async () =>
      root.render(
        <HostComputerPrompt
          initialMe={makeMe({
            computerHostRequested: true,
            sandboxFallbackReason: "runtime-stopped",
          })}
        />,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Bảo mật dữ liệu"]');
    expect(button?.disabled).toBe(false);
    await act(async () => button?.click());
    expect(revokeAccess).toHaveBeenCalledWith("switch-mode");
    expect(retryIsolation).toHaveBeenCalledOnce();
    expect(requestAccess).not.toHaveBeenCalled();
  },
);
