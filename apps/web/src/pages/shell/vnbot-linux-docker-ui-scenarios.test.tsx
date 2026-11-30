// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Me, RakazoDesktop } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { rpc } from "../../lib/query/rpc";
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
  it("distinguishes docker-missing, docker-permission-denied, and supervisor-failed with honest Vietnamese translations", async () => {
    linuxDesktop();
    const cases = [
      {
        reason: "docker-missing" as const,
        expectedText:
          "Docker is not installed or not running on this machine. Allow this computer to let bots work directly with your local files and tools.",
        msgid:
          "Docker is not installed or not running on this machine. Allow {hostLabel} to let bots work directly with your local files and tools.",
        expectedViFragment: "Docker chưa được cài hoặc chưa chạy",
      },
      {
        reason: "docker-permission-denied" as const,
        expectedText:
          "Docker is installed, but this account does not have permission to use it. Allow this computer to let bots work directly with files on this machine, or grant Docker access and restart the app.",
        msgid:
          "Docker is installed, but this account does not have permission to use it. Allow {hostLabel} to let bots work directly with files on this machine, or grant Docker access and restart the app.",
        expectedViFragment: "chưa có quyền dùng",
      },
      {
        reason: "supervisor-failed" as const,
        expectedText:
          "Could not start the isolated computer service for bots. Allow this computer to let bots work directly with files on this machine, or restart the app to try again.",
        msgid:
          "Could not start the isolated computer service for bots. Allow {hostLabel} to let bots work directly with files on this machine, or restart the app to try again.",
        expectedViFragment: "Không bật được máy riêng cho bot",
      },
    ];

    for (const scenario of cases) {
      await act(async () => {
        root.render(
          <HostComputerPrompt
            initialMe={makeMe({
              sandboxProvider: "none",
              sandboxFallbackReason: scenario.reason,
            })}
          />,
        );
        await flush();
      });

      const dialogText = host.querySelector('[role="dialog"]')?.textContent ?? "";
      expect(dialogText).toContain(scenario.expectedText);
      expect(dialogText).not.toContain("Docker limits access");

      const vi = viTranslationFor(scenario.msgid);
      expect(vi).toBeDefined();
      expect(vi).toContain(scenario.expectedViFragment);
      expect(vi).toContain("{hostLabel}");
      expect(vi?.toLowerCase()).not.toContain("rakazo");
      expect(vi).not.toContain("—");
    }
  });

  it("defaults fresh Linux installs with Docker straight to Docker without prompting for host access", async () => {
    const { revokeAccess, requestAccess } = linuxDesktop();
    const updatedMe = makeMe({ sandboxProvider: "docker", computerHost: "docker" });
    vi.mocked(rpc.me).mockResolvedValue(updatedMe);
    const onMeUpdated = vi.fn();

    await act(async () => {
      root.render(
        <HostComputerPrompt
          initialMe={makeMe({ sandboxProvider: "docker", computerHost: null })}
          onMeUpdated={onMeUpdated}
        />,
      );
      await flush();
    });

    expect(revokeAccess).toHaveBeenCalledTimes(1);
    expect(requestAccess).not.toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(onMeUpdated).toHaveBeenCalledWith(updatedMe);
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
