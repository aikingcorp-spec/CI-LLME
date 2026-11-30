// @vitest-environment jsdom
import type { Me, RakazoDesktop } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { rpc } from "../../lib/query/rpc";
import {
  ComputerModeNotice,
  ComputerModeSetting,
  HostComputerPrompt,
} from "./host-computer-prompt";

const dialog = vi.hoisted(() => ({
  onOpenChange: undefined as ((open: boolean) => void) | undefined,
}));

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
    Dialog: ({
      open,
      onOpenChange,
      children,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      children: ReactNode;
    }) => {
      dialog.onOpenChange = onOpenChange;
      return open ? <div role="dialog">{children}</div> : null;
    },
    DialogContent: Block,
    DialogDescription: Block,
    DialogHeader: Block,
    DialogTitle: Block,
  };
});
vi.mock("../../lib/query/rpc", () => {
  const rpc = { me: vi.fn(), dismissComputerModeNotice: vi.fn() };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});

let configure: (() => void) | undefined;
let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  configure = undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createQueryRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  dialog.onOpenChange = undefined;
  vi.unstubAllGlobals();
});

/** A Mac with local access the person can change from the App menu. */
function macWith(computer: Record<string, unknown>) {
  window.rakazoDesktop = {
    platform: "darwin",
    computer: {
      managesHostChoice: true,
      onConfigure: (listener: () => void) => {
        configure = listener;
        return () => undefined;
      },
      ...computer,
    },
  } as unknown as RakazoDesktop;
}

const docker = { canChooseHostComputer: true, computerHost: "docker" } as Me;

async function renderPrompt() {
  await act(async () => root.render(<HostComputerPrompt initialMe={docker} />));
}

/** App menu → Computer Access…, which asks the server for the current choice first. */
async function openFromMenu() {
  await act(async () => {
    configure?.();
    await flush();
  });
}

function dialogIsOpen() {
  return host.querySelector('[role="dialog"]') !== null;
}

function alertText() {
  return host.querySelector('[role="alert"]')?.textContent ?? null;
}

function button(label: string) {
  return [...host.querySelectorAll("button")].find(
    (node) => (node.getAttribute("aria-label") ?? node.textContent) === label,
  );
}

async function click(label: string) {
  await act(async () => {
    button(label)?.click();
    await flush();
  });
}

it("opens each time without the failure from the last attempt", async () => {
  macWith({
    revokeAccess: vi.fn(async () => {
      throw new Error("Computer access was refused");
    }),
  });
  vi.mocked(rpc.me).mockResolvedValue(docker);
  await renderPrompt();
  await openFromMenu();
  expect(dialogIsOpen()).toBe(true);
  expect(host.textContent).toContain("Bot làm việc trong máy bot riêng");

  await click("Bảo mật dữ liệu");
  await click("Xác nhận");
  expect(alertText()).toBe("Computer access was refused");
  expect(button("Thử lại")).toBeDefined();

  await act(async () => dialog.onOpenChange?.(false));
  expect(dialogIsOpen()).toBe(false);

  await openFromMenu();
  expect(dialogIsOpen()).toBe(true);
  expect(alertText()).toBeNull();
  expect(button("Thử lại")).toBeUndefined();
});

it("stays open while a choice or a check is still running", async () => {
  const save = deferred<void>();
  const check = deferred<Me>();
  macWith({ revokeAccess: vi.fn(() => save.promise) });
  vi.mocked(rpc.me).mockResolvedValueOnce(docker).mockReturnValueOnce(check.promise);
  await renderPrompt();
  await openFromMenu();
  await click("Bảo mật dữ liệu");
  await click("Xác nhận");
  await act(async () => dialog.onOpenChange?.(false));
  expect(dialogIsOpen()).toBe(true);

  await act(async () => {
    save.reject(new Error("Computer access was refused"));
    await flush();
  });
  await click("Thử lại");
  await act(async () => dialog.onOpenChange?.(false));
  expect(dialogIsOpen()).toBe(true);

  await act(async () => {
    check.reject(new Error("Still refused"));
    await flush();
  });
  await act(async () => dialog.onOpenChange?.(false));
  expect(dialogIsOpen()).toBe(false);
});

it("opens without a failed check from the last attempt", async () => {
  macWith({
    revokeAccess: vi.fn(async () => {
      throw new Error("Computer access was refused");
    }),
  });
  vi.mocked(rpc.me).mockResolvedValueOnce(docker).mockRejectedValueOnce(new Error("Still refused"));
  await renderPrompt();
  await openFromMenu();
  await click("Bảo mật dữ liệu");
  await click("Xác nhận");
  await click("Thử lại");
  expect(alertText()).toBe("Still refused");

  await act(async () => dialog.onOpenChange?.(false));
  await openFromMenu();
  expect(dialogIsOpen()).toBe(true);
  expect(alertText()).toBeNull();
  expect(button("Thử lại")).toBeUndefined();
});

it("E06 cancels a mode switch without writing; A17 keeps local options available offline", async () => {
  const revokeAccess = vi.fn();
  macWith({ revokeAccess });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  vi.mocked(rpc.me).mockResolvedValue(docker);
  await renderPrompt();
  await openFromMenu();
  expect(button("Tiện lợi")?.textContent).toContain("Khuyên dùng");
  expect(button("VNBot Cloud")?.disabled).toBe(true);
  expect(host.textContent).toContain("Cần kết nối mạng");
  await click("Bảo mật dữ liệu");
  await click("Hủy");
  expect(revokeAccess).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("A08/A09/E06 shows settings only to the owner and confirms before saving", async () => {
  const requestAccess = vi.fn(async () => true);
  macWith({ requestAccess });
  await act(async () =>
    root.render(
      <ComputerModeSetting me={{ ...docker, canChooseHostComputer: false }} onUpdated={vi.fn()} />,
    ),
  );
  expect(button("Đổi")).toBeUndefined();
  await act(async () => root.render(<ComputerModeSetting me={docker} onUpdated={vi.fn()} />));
  expect(host.textContent).toContain("Bảo mật dữ liệu");
  await click("Đổi");
  await click("Tiện lợi");
  expect(requestAccess).not.toHaveBeenCalled();
  await click("Xác nhận");
  expect(requestAccess).toHaveBeenCalledOnce();
});
it("A05 dismisses a legacy host notice through the machine API", async () => {
  macWith({});
  const upgraded = {
    ...docker,
    computerHost: "this-mac" as const,
    computerModeNoticePending: true,
  };
  await act(async () => root.render(<ComputerModeNotice me={upgraded} />));
  await click("Ẩn");
  expect(rpc.dismissComputerModeNotice).toHaveBeenCalledOnce();
  expect(host.textContent).toBe("");
});
it("A06/A07 keeps the upgrade notice off Docker, fresh host and member screens", async () => {
  macWith({});
  for (const me of [
    docker,
    { ...docker, computerHost: "this-mac" as const },
    { ...docker, canChooseHostComputer: false, memberComputerDisabled: true },
  ]) {
    await act(async () => root.render(<ComputerModeNotice me={me} />));
    expect(button("Ẩn")).toBeUndefined();
  }
});
it("A16 confirms before opening cloud setup", async () => {
  const change = vi.fn();
  macWith({});
  window.rakazoDesktop!.server = { change };
  vi.mocked(rpc.me).mockResolvedValue(docker);
  await renderPrompt();
  await openFromMenu();
  await click("VNBot Cloud");
  expect(change).not.toHaveBeenCalled();
  expect(host.textContent).toContain("không tự chuyển");
  await click("Xác nhận");
  expect(change).toHaveBeenCalledWith("cloud");
});
