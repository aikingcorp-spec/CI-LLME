// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { RakazoDesktop } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listUserDevices, removeUserDevice } from "../../lib/auth/user-devices";
import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";
import { rpc } from "../../lib/query/rpc";
import { ComputerDeviceSettings } from "./ComputerDeviceSettings";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@rakazo/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
  Label: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: Omit<ComponentProps<"input">, "onChange"> & {
    onCheckedChange: (checked: boolean) => void;
  }) => (
    <input
      type="checkbox"
      {...props}
      checked={checked}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
}));
vi.mock("../../lib/auth/user-devices", () => ({
  listUserDevices: vi.fn(),
  removeUserDevice: vi.fn(),
}));
vi.mock("../../lib/query/rpc", () => {
  const rpc = { me: vi.fn() };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const initialDocument = window.location.href;

function pointDocumentAt(url: string) {
  const dom = (globalThis as { jsdom?: { reconfigure: (settings: { url: string }) => void } })
    .jsdom;
  if (!dom) throw new Error("Expected the jsdom environment");
  dom.reconfigure({ url });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  // A failed read settles at once instead of retrying on the library's backoff.
  root = createRoot(host, new QueryClient({ defaultOptions: { queries: { retry: false } } }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  if (window.location.href !== initialDocument) pointDocumentAt(initialDocument);
  vi.unstubAllGlobals();
});

const laptop = { deviceId: "d1", name: "Laptop", connected: true };
const desk = { deviceId: "d2", name: "Desk PC", connected: false };

function desktopWith(device: NonNullable<RakazoDesktop["device"]>) {
  window.rakazoDesktop = { platform: "darwin", device } as RakazoDesktop;
}

/** The web build compiles macros onto the real hook, which throws without this provider. */
async function renderSettings() {
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <ComputerDeviceSettings />
      </I18nProvider>,
    ),
  );
  // The device list arrives through the query cache, which notifies on a timer.
  await act(flush);
}

it("stays hidden without any computer", async () => {
  vi.mocked(listUserDevices).mockResolvedValue([]);
  await renderSettings();
  expect(host.innerHTML).toBe("");
});

it("says the devices could not be read and reads them again on Retry", async () => {
  vi.mocked(listUserDevices)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([laptop]);
  await renderSettings();
  await vi.waitFor(() => expect(host.textContent).toContain("Could not load"));

  await act(async () =>
    [...host.querySelectorAll("button")].find((button) => button.textContent === "Retry")?.click(),
  );
  await act(flush);
  await vi.waitFor(() => expect(host.textContent).toContain("LaptopConnected"));
  expect(host.textContent).not.toContain("Could not load");
});

it("lists computers with their status and removes one", async () => {
  vi.mocked(listUserDevices).mockResolvedValueOnce([laptop, desk]).mockResolvedValueOnce([laptop]);
  vi.mocked(removeUserDevice).mockResolvedValue();
  await renderSettings();
  expect(host.textContent).toContain("LaptopConnected");
  expect(host.textContent).toContain("Desk PCOffline");
  expect(host.querySelector("input")).toBeNull();

  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Remove Desk PC"]')?.click(),
  );
  expect(removeUserDevice).toHaveBeenCalledWith("d2");
  expect(host.textContent).not.toContain("Desk PC");
});

it("keeps local mode changes in General settings", async () => {
  vi.mocked(listUserDevices).mockResolvedValue([]);
  window.rakazoDesktop = {
    platform: "linux",
    computer: { managesHostChoice: true },
    device: { state: async () => null },
  } as unknown as RakazoDesktop;
  await renderSettings();
  expect(host.querySelector('[data-testid="this-computer-toggle"]')).toBeNull();
});

it("stays hidden on a server that does not run bots on this computer", async () => {
  vi.mocked(listUserDevices).mockResolvedValue([]);
  vi.mocked(rpc.me).mockResolvedValue({
    canChooseHostComputer: false,
    computerHost: null,
  } as Awaited<ReturnType<typeof rpc.me>>);
  window.rakazoDesktop = {
    platform: "darwin",
    computer: { managesHostChoice: true },
    device: { state: async () => null },
  } as unknown as RakazoDesktop;
  await renderSettings();
  expect(host.innerHTML).toBe("");
});

it("explains that plain HTTP does not pair this computer", async () => {
  pointDocumentAt("http://192.168.1.20:5173/");
  vi.mocked(listUserDevices).mockResolvedValue([]);
  const setAllowed = vi.fn();
  desktopWith({ state: async () => null, setAllowed });
  await renderSettings();
  expect(host.querySelector('[data-testid="computer-devices"]')).not.toBeNull();
  expect(host.textContent).toContain("Plain HTTP does not pair");
  expect(host.querySelector('[data-testid="this-computer-toggle"]')).toBeNull();
  expect(setAllowed).not.toHaveBeenCalled();
});

it("explains plain HTTP next to another computer without a switch", async () => {
  pointDocumentAt("http://192.168.1.20:5173/");
  vi.mocked(listUserDevices).mockResolvedValue([laptop]);
  const setAllowed = vi.fn();
  desktopWith({ state: async () => null, setAllowed });
  await renderSettings();
  expect(host.textContent).toContain("Plain HTTP does not pair");
  expect(host.textContent).toContain("LaptopConnected");
  expect(host.querySelector('[data-testid="this-computer-toggle"]')).toBeNull();
  expect(setAllowed).not.toHaveBeenCalled();
});

it("stays hidden in a browser on plain HTTP", async () => {
  pointDocumentAt("http://192.168.1.20:5173/");
  vi.mocked(listUserDevices).mockResolvedValue([]);
  await renderSettings();
  expect(host.innerHTML).toBe("");
});

it("marks only the server-selected connected computer as bound", async () => {
  vi.mocked(listUserDevices).mockResolvedValue([
    { ...laptop, bound: false },
    { ...desk, connected: true, bound: true },
  ]);
  await renderSettings();
  expect(host.textContent).toContain("LaptopConnected");
  expect(host.textContent).toContain("Desk PCBound to bots");
  expect(host.textContent?.match(/Bound to bots/g)).toHaveLength(1);
});

it("never marks an offline computer as bound", async () => {
  vi.mocked(listUserDevices).mockResolvedValue([{ ...desk, bound: true }]);
  await renderSettings();
  expect(host.textContent).toContain("Desk PCOffline");
  expect(host.textContent).not.toContain("Bound to bots");
});
