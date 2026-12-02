// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { act, cloneElement, isValidElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reactQueryPath = vi.hoisted(() => {
  const { createRequire } = require("node:module") as typeof import("node:module");
  return createRequire(import.meta.url).resolve("@tanstack/react-query");
});
vi.mock("@tanstack/react-query", () => import(reactQueryPath));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
      "message" in strings
        ? strings.message
        : strings.reduce((text, part, index) => `${text}${values[index - 1] ?? ""}${part}`),
    i18n: { locale: "vi" },
  }),
  Trans: ({ children }: { children?: ReactNode }) => children,
}));

vi.mock("@rakazo/ui-web", () => ({
  SectionHeading: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  Button: ({
    children,
    render: renderEl,
    variant: _variant,
    ...props
  }: React.ComponentProps<"button"> & { render?: ReactNode; variant?: string }) =>
    isValidElement(renderEl) ? (
      cloneElement(renderEl as ReactElement<Record<string, unknown>>, {
        "data-button-render": "true",
        ...props,
        children,
      })
    ) : (
      <button type="button" {...props}>
        {children}
      </button>
    ),
  Dialog: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogClose: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogContent: ({
    children,
    showCloseButton: _showCloseButton,
    initialFocus: _initialFocus,
    ...props
  }: { children?: ReactNode; showCloseButton?: boolean; initialFocus?: unknown } & Omit<
    React.ComponentProps<"div">,
    "children"
  >) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
}));

vi.mock("./components/RemoteSettings", () => ({
  RemoteSettings: () => <div data-testid="remote-settings-panel">Kết nối từ xa</div>,
  RemoteHostControls: () => null,
  RemoteStateLabel: ({ state }: { state: string }) => <span>{state}</span>,
}));
vi.mock("./pages/settings/AccountSettingsOverlay", () => ({
  ComputerSettingsPanel: () => <div data-testid="computer-panel">Máy tính</div>,
  GeneralSettingsPanels: () => <div data-testid="general-panel">Cài đặt chung</div>,
  UpdatesSettingsPanel: () => <div data-testid="updates-panel">Cập nhật</div>,
}));
vi.mock("./pages/settings/UsageSettingsPanel", () => ({ UsageSettingsPanel: () => null }));
vi.mock("./pages/settings/BillingSettingsPanel", () => ({ BillingSettingsPanel: () => null }));
vi.mock("./pages/settings/PaymentWalletSettingsPanel", () => ({
  PaymentWalletSettingsPanel: () => null,
}));
vi.mock("./pages/settings/MemorySettingsOverlay", () => ({ MemorySettingsOverlay: () => null }));
vi.mock("./pages/settings/MessagingSettingsPanel", () => ({ MessagingSettingsPanel: () => null }));
vi.mock("./pages/model-settings/ModelSettingsOverlay", () => ({
  ModelSettingsOverlay: () => null,
}));
vi.mock("./pages/settings/VoiceSettingsOverlay", () => ({ VoiceSettingsOverlay: () => null }));
vi.mock("./pages/settings/SpaceSettingsPanel", () => ({ SpaceSettingsPanel: () => null }));
vi.mock("./pages/settings/LabsSettingsPanel", () => ({ LabsSettingsPanel: () => null }));
vi.mock("./components/settings/ApprovalRulesSettings", () => ({
  ApprovalRulesSettings: () => null,
}));
vi.mock("./components/billing/PlanUsage", () => ({ PlanUsage: () => null }));
vi.mock("./components/vault/VaultSettings", () => ({ VaultSettings: () => null }));
vi.mock("./lib/auth/sign-out", () => ({
  useSignOut: () => ({ signingOut: false, logOut: vi.fn() }),
}));

const { remoteList, updaterStatus } = vi.hoisted(() => ({
  remoteList: vi.fn(
    async (): Promise<{ kind: "unavailable"; edition?: "free" | "team"; devices: never[] }> => ({
      kind: "unavailable",
      edition: "free",
      devices: [],
    }),
  ),
  updaterStatus: vi.fn(async () => ({ installKind: "native" })),
}));

vi.mock("./lib/query/rpc", () => ({
  rpc: {
    updater: { status: updaterStatus },
    remoteHosts: {
      list: remoteList,
      set: vi.fn(),
    },
  },
  createSpaceRpc: () => ({
    cloudComputers: { list: async () => ({ computers: [] }) },
    memory: { providerConfig: async () => null },
  }),
  selectedSpaceId: () => null,
  rpcForSpace: () => ({ memory: { providerConfig: async () => null } }),
}));

import { WEB_APP_NOT_INCLUDED } from "@rakazo/contracts";
import { allowsRefusedWebUserRoute } from "./App";
import { DesktopOnlyPage } from "./components/DesktopOnly";
import { RemotePortalView } from "./components/RemotePortal";
import {
  holdUnreachableGate,
  sessionGate,
  sessionRetryDelayMs,
  showSessionUnavailable,
} from "./lib/auth/session-gate";
import { resolveUiLocale } from "./lib/locale/ui-locale";
import { setRemoteEdition } from "./lib/remote-edition";
import { noteWebAppAccess, webAppRefused } from "./lib/web-app-access";
import { SettingsOverlay } from "./pages/settings/SettingsOverlay";

async function renderNode(node: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(node);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function renderSettings(props: {
  section?: "general" | "connection" | "updates";
  isMachineOwner?: boolean;
  canCreateSpace?: boolean;
}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderNode(
    <QueryClientProvider client={queryClient}>
      <SettingsOverlay
        name="Nguyễn Minh Anh"
        email="minh.anh@example.test"
        section={props.section ?? "general"}
        onSectionChange={vi.fn()}
        timezone="Asia/Ho_Chi_Minh"
        onTimezoneChange={vi.fn(async () => undefined)}
        labs={[]}
        labsAvailable={[]}
        onLabsChange={vi.fn(async () => undefined)}
        isMachineOwner={props.isMachineOwner ?? true}
        canCreateSpace={props.canCreateSpace ?? true}
        memoryConfig={null}
        onMemoryConfigChange={vi.fn()}
        onClose={vi.fn()}
        shellRpc={{} as never}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setRemoteEdition(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setRemoteEdition(undefined);
});

describe("VNBot 0.5.1 web user scenarios", () => {
  it("hides Kết nối (remote access) for Free desktop users and redirects connection -> general; shows it for Team owners", async () => {
    remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "free", devices: [] });
    setRemoteEdition("free");
    const freeView = await renderSettings({
      section: "connection",
      isMachineOwner: true,
      canCreateSpace: true,
    });
    expect(freeView.container.textContent).not.toContain("Remote access");
    expect(freeView.container.querySelector('[data-testid="general-panel"]')).not.toBeNull();
    expect(freeView.container.querySelector('[data-testid="remote-settings-panel"]')).toBeNull();
    // Brand invariant on rendered Settings DOM
    expect(freeView.container.textContent?.toLowerCase()).not.toContain("rakazo");
    await freeView.unmount();

    remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "team", devices: [] });
    setRemoteEdition("team");
    const teamView = await renderSettings({
      section: "connection",
      isMachineOwner: true,
      canCreateSpace: true,
    });
    expect(teamView.container.textContent).toContain("Remote access");
    expect(
      teamView.container.querySelector('[data-testid="remote-settings-panel"]'),
    ).not.toBeNull();
    await teamView.unmount();

    // A guest on a Team host never sees Remote access or Updates even when edition is team.
    setRemoteEdition("team");
    const guestView = await renderSettings({
      section: "connection",
      isMachineOwner: false,
      canCreateSpace: false,
    });
    expect(guestView.container.textContent).not.toContain("Remote access");
    expect(guestView.container.textContent).not.toContain("Updates");
    await guestView.unmount();
  });

  it("refuses hosted web app access for Free users on 403 WEB_APP_NOT_INCLUDED and renders DesktopOnlyPage without rakazo or Cloud Free branding", async () => {
    // Non-matching 403 does not trigger desktop-only lockout.
    await noteWebAppAccess(
      new Response(JSON.stringify({ json: { code: "FORBIDDEN" } }), { status: 403 }),
    );
    expect(webAppRefused()).toBe(false);

    await noteWebAppAccess(
      new Response(JSON.stringify({ json: { code: WEB_APP_NOT_INCLUDED } }), { status: 403 }),
    );
    expect(webAppRefused()).toBe(true);

    const view = await renderNode(<DesktopOnlyPage />);
    const text = view.container.textContent ?? "";
    expect(text).toContain("Use VNBot on your computer");
    expect(text.toLowerCase()).toContain("tài khoản chưa có gói cloud");
    expect(text.toLowerCase()).toContain("sắp ra mắt");
    expect(text.toLowerCase()).not.toContain("cloud free");
    expect(text.toLowerCase()).not.toContain("rakazo");

    const anchors = Array.from(view.container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(anchors).toContain("https://vnbot.run/#tai-ve");
    expect(anchors).toContain("https://vnbot.run/support/");
    expect(anchors).toContain("https://zalo.me/g/qd14ki3pghxb5u3enjxh");

    const buttons = Array.from(view.container.querySelectorAll("button")).map((b) => b.textContent);
    expect(buttons).toContain("Thử lại");
    expect(buttons).toContain("Log out");
    await view.unmount();
  });

  it("allows refused web users to access share, invite, billing, download, public page, and password-reset bypass routes", () => {
    for (const allowed of [
      "/share/bot/tok-123",
      "/invite/inv-abc",
      "/join/inv-1",
      "/billing/pay/ord-1",
      "/tai-app",
      "/p/slug-tok",
      "/reset-password",
    ]) {
      expect(allowsRefusedWebUserRoute(allowed)).toBe(true);
    }

    for (const locked of ["/app", "/app/space-1", "/settings", "/"]) {
      expect(allowsRefusedWebUserRoute(locked)).toBe(false);
    }
  });

  it("shows invited Team host with Được mời badge on the portal and empty state when uninvited", async () => {
    const invitedView = await renderNode(
      <RemotePortalView
        autoOpen={false}
        portal={{
          kind: "choose",
          devices: [
            {
              deviceId: "dev-team-hn",
              logicalHost: "h1234567890abcdef",
              shortCode: "hanoi001",
              invited: true,
              remoteEnabled: true,
              state: "ready",
            },
          ],
        }}
      />,
    );
    expect(
      invitedView.container.querySelector('[data-testid="remote-portal-invited-dev-team-hn"]')
        ?.textContent,
    ).toContain("Được mời");
    expect(invitedView.container.textContent?.toLowerCase()).not.toContain("rakazo");
    await invitedView.unmount();

    const emptyView = await renderNode(
      <RemotePortalView autoOpen={false} portal={{ kind: "unavailable", devices: [] }} />,
    );
    expect(
      emptyView.container.querySelector('[data-testid="remote-portal-empty"]')?.textContent,
    ).toContain("Chưa có máy nào để kết nối.");
    expect(emptyView.container.textContent?.toLowerCase()).not.toContain("rakazo");
    await emptyView.unmount();
  });

  it("defaults UI locale to Vietnamese regardless of en-US browser language and has zero rakazo leaks in vi/en translation catalogs", () => {
    expect(
      resolveUiLocale({
        stored: null,
        envDefault: null,
        navigatorLanguage: "en-US",
      }),
    ).toBe("vi");
    expect(resolveUiLocale({ stored: "en", envDefault: null, navigatorLanguage: "vi-VN" })).toBe(
      "en",
    );

    const poLeaks = (locale: "vi" | "en") => {
      const po = readFileSync(
        path.resolve(__dirname, `../../../packages/i18n/locales/${locale}/messages.po`),
        "utf8",
      );
      return po
        .split("\n\n")
        .filter((block) => /^msgid ".+"/m.test(block))
        .flatMap((block) => {
          const idx = block.indexOf("\nmsgstr ");
          return idx === -1 ? [] : [block.slice(idx + 1)];
        })
        .filter((translated) => /rakazo/i.test(translated));
    };

    // Vietnamese UI catalog must contain zero rakazo strings in any rendered msgstr.
    expect(poLeaks("vi")).toEqual([]);
    // English catalog contains zero brand leaks outside the reserved technical id `rakazo-shared`.
    expect(poLeaks("en").filter((line) => !line.includes("rakazo-shared"))).toEqual([]);
  });

  it("preserves a user's session across a dropped network connection while treating 401 as genuinely signed out", () => {
    // Dropped network while already authenticated keeps the user authenticated.
    expect(
      sessionGate({
        data: { user: { id: "user-1", name: "Nguyễn Minh Anh" } },
        isPending: false,
        error: { status: 0 },
      }),
    ).toBe("authenticated");

    // Cold load during a network outage enters unreachable (not anonymous/sign-out) and holds across retry.
    const coldErrorGate = sessionGate({
      data: null,
      isPending: false,
      error: { status: 503 },
    });
    expect(coldErrorGate).toBe("unreachable");
    const holding = holdUnreachableGate(coldErrorGate, false);
    expect(holding).toBe(true);

    const retryingGate = sessionGate({ data: null, isPending: true, error: null });
    expect(retryingGate).toBe("loading");
    expect(holdUnreachableGate(retryingGate, holding)).toBe(true);
    expect(showSessionUnavailable(retryingGate, holding)).toBe(true);
    expect(sessionRetryDelayMs(0, () => 0.5)).toBeGreaterThan(0);

    // Explicit 401 from the server means genuinely signed out.
    const signedOutGate = sessionGate({
      data: null,
      isPending: false,
      error: { status: 401 },
    });
    expect(signedOutGate).toBe("anonymous");
    expect(holdUnreachableGate(signedOutGate, holding)).toBe(false);
    expect(showSessionUnavailable(signedOutGate, false)).toBe(false);
  });
});
