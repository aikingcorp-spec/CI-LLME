// @vitest-environment jsdom

import type * as UiWeb from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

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
    i18n: { locale: "en" },
  }),
}));

vi.mock("@rakazo/ui-web", async (importOriginal) => ({
  SectionHeading: (await importOriginal<typeof UiWeb>()).SectionHeading,
  Button: ({ children, ...props }: React.ComponentProps<"button">) => (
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

vi.mock("../../components/audit/AuditLog", () => ({
  AuditLog: ({
    organizationId,
    spaceId,
    embedded,
  }: {
    organizationId: string;
    spaceId: string;
    embedded?: boolean;
  }) => (
    <div data-testid="audit-log" data-embedded={embedded ? "true" : "false"}>
      {organizationId}:{spaceId}
    </div>
  ),
}));
const org = vi.hoisted(() => ({ role: "owner" }));
vi.mock("./OrganizationSettingsPanel", () => ({
  OrganizationSettingsPanel: () => <div data-testid="organization-panel" />,
  OrganizationOptionsMenu: () => null,
}));
vi.mock("../../lib/spaces/organizations", () => ({
  useOrganizations: () => ({
    organizations: [{ id: "org-1", defaultSpaceId: "space-a", role: org.role }],
    activeOrganizationId: "org-1",
  }),
}));
vi.mock("../../components/RemoteSettings", () => ({
  RemoteSettings: () => null,
  RemoteHostControls: () => null,
}));
vi.mock("./AccountSettingsOverlay", () => ({
  ComputerSettingsPanel: () => null,
  GeneralSettingsPanels: () => null,
  UpdatesSettingsPanel: () => null,
}));

vi.mock("./UsageSettingsPanel", () => ({ UsageSettingsPanel: () => null }));
const { memoryConfigs, memoryConfigChange, providerConfig, updaterStatus, remoteList } = vi.hoisted(
  () => ({
    memoryConfigs: [] as unknown[],
    memoryConfigChange: { current: (_config: unknown) => {} },
    providerConfig: vi.fn(async (_spaceId: string): Promise<unknown> => null),
    updaterStatus: vi.fn(async (): Promise<unknown> => ({ installKind: "compose" })),
    remoteList: vi.fn(
      async (): Promise<{ kind: "unavailable"; edition?: "free" | "team"; devices: never[] }> => ({
        kind: "unavailable" as const,
        devices: [],
      }),
    ),
  }),
);
vi.mock("../../lib/query/rpc", () => ({
  rpc: {
    updater: { status: updaterStatus },
    remoteHosts: {
      list: remoteList,
      set: async () => ({
        kind: "disabled" as const,
        changed: false,
        portal: { kind: "unavailable" as const, devices: [] },
      }),
    },
  },
  createSpaceRpc: () => ({
    cloudComputers: { list: async () => ({ computers: [] }) },
    memory: { providerConfig: () => providerConfig("") },
  }),
  selectedSpaceId: () => null,
  rpcForSpace: (spaceId: string) => ({
    memory: { providerConfig: () => providerConfig(spaceId) },
  }),
}));
vi.mock("./BillingSettingsPanel", () => ({ BillingSettingsPanel: () => null }));
vi.mock("./PaymentWalletSettingsPanel", () => ({ PaymentWalletSettingsPanel: () => null }));
vi.mock("./MemorySettingsOverlay", () => ({
  MemorySettingsOverlay: ({
    config,
    onConfigChange,
  }: {
    config: unknown;
    onConfigChange: (config: unknown) => void;
  }) => {
    memoryConfigs.push(config);
    memoryConfigChange.current = onConfigChange;
    return null;
  },
}));
vi.mock("../../components/spaces/SpaceMembersSettings", () => ({
  SpaceMembersSettings: ({ space }: { space: { id: string } }) => (
    <div data-testid="space-members">{space.id}</div>
  ),
}));
vi.mock("./SpaceSettingOverrides", () => ({ SpaceSettingOverrides: () => null }));
vi.mock("./SpaceSettingsPanel", () => ({
  SpaceSettingsPanel: ({
    space,
    onDelete,
  }: {
    space: { name: string };
    onDelete: () => Promise<void>;
  }) => (
    <button type="button" data-testid="space-settings" onClick={() => void onDelete()}>
      {space.name}
    </button>
  ),
}));
const { scopes, recordScope } = vi.hoisted(() => {
  const scopes: string[] = [];
  return {
    scopes,
    recordScope:
      (name: string) =>
      ({ scope }: { scope: string }) => {
        scopes.push(`${name}:${scope}`);
        return null;
      },
  };
});
vi.mock("../model-settings/ModelSettingsOverlay", () => ({
  ModelSettingsOverlay: recordScope("models"),
}));
vi.mock("./VoiceSettingsOverlay", () => ({ VoiceSettingsOverlay: recordScope("voice") }));
vi.mock("../../components/settings/ApprovalRulesSettings", () => ({
  ApprovalRulesSettings: recordScope("confirmations"),
}));
vi.mock("../../components/vault/VaultSettings", () => ({ VaultSettings: recordScope("vault") }));
vi.mock("./LabsSettingsPanel", () => ({ LabsSettingsPanel: () => null }));
const { cloudComputerCount } = vi.hoisted(() => ({ cloudComputerCount: { current: 0 } }));
vi.mock("../../components/computers/CloudComputerSizes", () => ({
  CloudComputerSizes: () => <div data-testid="cloud-computers" />,
  useCloudComputers: () => ({
    data: { computers: Array.from({ length: cloudComputerCount.current }) },
    isError: false,
  }),
}));
vi.mock("../../components/computers/ComputerDeviceSettings", () => ({
  ComputerDeviceSettings: () => <div data-testid="computer-devices" />,
  useThisComputer: () => ({ thisComputer: null, plainHttp: false }),
  userDevicesQuery: () => ({ queryKey: ["user:", "userDevices"], queryFn: async () => [] }),
}));
vi.mock("../../components/computers/ComputersUnavailableHint", () => ({
  computersAreUnavailable: () => false,
}));

vi.mock("./MessagingSettingsPanel", () => ({
  MessagingSettingsPanel: () => <div data-testid="messaging-panel" />,
}));

import { setRemoteEdition } from "../../lib/remote-edition";
import { SettingsOverlay } from "./SettingsOverlay";
import { useSettingsNavItems } from "./settings-nav";

const acme = { id: "space-a", name: "Acme" };
const spaces = [acme, { id: "space-b", name: "Beta" }];

async function render(props: Partial<React.ComponentProps<typeof SettingsOverlay>>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rerender = async (next: Partial<React.ComponentProps<typeof SettingsOverlay>>) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SettingsOverlay
            name="Jamie"
            timezone={null}
            onTimezoneChange={async () => undefined}
            labs={[]}
            labsAvailable={["board"]}
            onLabsChange={async () => undefined}
            memoryConfig={null}
            onMemoryConfigChange={() => undefined}
            onClose={() => undefined}
            section="general"
            onSectionChange={() => undefined}
            shellRpc={{} as never}
            {...next}
          />
        </QueryClientProvider>,
      );
    });
  };
  await rerender(props);
  return {
    container,
    rerender,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

function button(container: HTMLElement, label: string) {
  const match = [...container.querySelectorAll("button")].find(
    (item) => item.getAttribute("aria-label") === label,
  );
  if (!match) throw new Error(`Missing ${label}`);
  return match;
}

it("lists the spaces under General and opens the one picked", async () => {
  const onOpenSpace = vi.fn();
  const { container, cleanup } = await render({ spaces, onOpenSpace });
  try {
    const list = container.querySelector('[data-testid="settings-spaces"]');
    expect(list?.textContent).toContain("Acme");
    expect(list?.textContent).toContain("Beta");
    await act(async () => button(container, "Manage Beta").click());
    expect(onOpenSpace).toHaveBeenCalledWith("space-b");
    // Spaces live under General, not in the nav.
    expect(container.querySelector('[data-testid="settings-nav-space"]')).toBeNull();
  } finally {
    await cleanup();
  }
});

it("lists no spaces when there is only one", async () => {
  const { container, cleanup } = await render({ spaces: [acme], onOpenSpace: vi.fn() });
  try {
    expect(container.querySelector('[data-testid="settings-spaces"]')).toBeNull();
  } finally {
    await cleanup();
  }
});

it("titles a space's page with its name and leads back to General", async () => {
  const onDeleteSpace = vi.fn(async () => undefined);
  const onSectionChange = vi.fn();
  const { container, cleanup } = await render({
    space: { ...acme, canDelete: true },
    spaces,
    onDeleteSpace,
    onSectionChange,
    section: "space",
  });
  try {
    expect(container.querySelector("h2")?.textContent).toBe("Acme");
    expect(
      container.querySelector('[data-testid="settings-nav-general"]')?.getAttribute("aria-current"),
    ).toBe("page");
    const panel = container.querySelector<HTMLButtonElement>('[data-testid="space-settings"]');
    await act(async () => panel?.click());
    expect(onDeleteSpace).toHaveBeenCalledWith("space-a");
    await act(async () => button(container, "Back").click());
    expect(onSectionChange).toHaveBeenCalledWith("general");
  } finally {
    await cleanup();
  }
});

it("reports a section picked in the nav so the shell can keep it in the URL", async () => {
  const onSectionChange = vi.fn();
  const { container, cleanup } = await render({ onSectionChange });
  try {
    const usage = container.querySelector<HTMLButtonElement>('[data-testid="settings-nav-usage"]');
    if (!usage) throw new Error("Missing Usage nav item");
    await act(async () => usage.click());
    expect(onSectionChange).toHaveBeenCalledWith("usage");
  } finally {
    await cleanup();
  }
});

it("opens a linked billing section once billing turns out to be on", async () => {
  const { container, rerender, cleanup } = await render({
    section: "billing",
    billingEnabled: false,
  });
  const shown = () =>
    container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section");
  try {
    expect(shown()).toBe("general");
    await rerender({ section: "billing", billingEnabled: true });
    expect(shown()).toBe("billing");
  } finally {
    await cleanup();
  }
});

it("edits the account's models, voice, confirmations, and vault", async () => {
  scopes.length = 0;
  const props = { space: acme, spaces };
  const { container, rerender, cleanup } = await render({ ...props, section: "models" });
  try {
    for (const section of ["models", "voice", "confirmations", "vault"] as const) {
      await rerender({ ...props, section });
    }
    const vaultNav = container.querySelector('[data-testid="settings-nav-vault"]');
    expect(vaultNav?.textContent).toBe("Vault");
    expect(vaultNav?.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector("h2")?.textContent).toBe("Vault");
    expect(new Set(scopes)).toEqual(
      new Set(["models:account", "voice:account", "confirmations:account", "vault:account"]),
    );
  } finally {
    await cleanup();
  }
});

it("edits the memory of the space the app is showing, even after another space's page", async () => {
  memoryConfigs.length = 0;
  providerConfig.mockReset();
  const shown = {
    provider: "mem0",
    settings: {},
    defaultMemoryScope: "shared" as const,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const onMemoryConfigChange = vi.fn();
  const { cleanup } = await render({
    space: spaces[1],
    spaces,
    section: "memory",
    memoryConfig: shown,
    onMemoryConfigChange,
  });
  try {
    expect(memoryConfigs.at(-1)).toBe(shown);
    await act(async () => memoryConfigChange.current(null));
    expect(onMemoryConfigChange).toHaveBeenCalledWith(null);
    expect(providerConfig).not.toHaveBeenCalled();
  } finally {
    await cleanup();
  }
});

const updatesNav = (container: HTMLElement) =>
  container.querySelector('[data-testid="settings-nav-updates"]');

function NavProbe({ updates }: { updates: boolean }) {
  const items = useSettingsNavItems({
    messaging: false,
    wallet: false,
    computer: false,
    billing: false,
    updates,
    labs: false,
  });
  return <div>{items.map((item) => item.id).join(" ")}</div>;
}

it("keeps Updates in the menu when the caller has no desktop bridge", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<NavProbe updates={false} />);
    });
    expect(container.textContent).toContain("updates");
    expect(container.textContent).toContain("messaging");
    expect(container.textContent).not.toContain("billing");
    expect(container.textContent).not.toContain("organization");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("shows Updates without a desktop bridge and keeps the requested section", async () => {
  const onSectionChange = vi.fn();
  const { container, cleanup } = await render({ section: "updates", onSectionChange });
  try {
    expect(updatesNav(container)).not.toBeNull();
    expect(
      container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section"),
    ).toBe("updates");
    expect(container.querySelector('[data-testid="settings-nav-billing"]')).toBeNull();
    expect(container.querySelector('[data-testid="settings-nav-organization"]')).toBeNull();
    expect(updaterStatus).not.toHaveBeenCalled();
    await act(async () => {
      (updatesNav(container) as HTMLButtonElement).click();
    });
    expect(onSectionChange).toHaveBeenCalledWith("updates");
  } finally {
    await cleanup();
  }
});

it("shows Updates in the desktop app", async () => {
  vi.stubGlobal("rakazoDesktop", { update: {} });
  const { container, cleanup } = await render({ section: "updates" });
  try {
    expect(updatesNav(container)).not.toBeNull();
    expect(
      container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section"),
    ).toBe("updates");
  } finally {
    await cleanup();
  }
});

it("offers Wallet only when the deployment has a wallet provider", async () => {
  const { container, rerender, cleanup } = await render({ section: "wallet" });
  const shown = () =>
    container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section");
  try {
    expect(container.querySelector('[data-testid="settings-nav-wallet"]')).toBeNull();
    expect(shown()).toBe("general");
    await rerender({ section: "wallet", paymentWalletProvider: { id: "link", name: "Link" } });
    expect(container.querySelector('[data-testid="settings-nav-wallet"]')).not.toBeNull();
    expect(shown()).toBe("wallet");
  } finally {
    await cleanup();
  }
});

it("opens Messaging when no chat provider is mounted", async () => {
  const { container, cleanup } = await render({ section: "messaging", messagingEnabled: false });
  try {
    expect(container.querySelector('[data-testid="settings-nav-messaging"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="messaging-panel"]')).not.toBeNull();
    expect(
      container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section"),
    ).toBe("messaging");
  } finally {
    await cleanup();
  }
});

it("hides Labs when the deployment turns every feature on", async () => {
  const { container, rerender, cleanup } = await render({ section: "labs", labsAvailable: [] });
  const shown = () =>
    container.querySelector("[data-settings-section]")?.getAttribute("data-settings-section");
  try {
    expect(container.querySelector('[data-testid="settings-nav-labs"]')).toBeNull();
    expect(shown()).toBe("general");
    await rerender({ section: "labs", labsAvailable: ["board"] });
    expect(container.querySelector('[data-testid="settings-nav-labs"]')).not.toBeNull();
    expect(shown()).toBe("labs");
  } finally {
    await cleanup();
  }
});

it("says what a page is for only where its name does not", async () => {
  const general = await render({ section: "general" });
  try {
    expect(general.container.querySelector("h2 + p")).toBeNull();
  } finally {
    await general.cleanup();
  }
  const voice = await render({ section: "voice" });
  try {
    expect(voice.container.querySelector("h2 + p")?.textContent).toBe(
      "Calls, dictation, and replies read aloud.",
    );
  } finally {
    await voice.cleanup();
  }
});

it("hides connection settings for free edition and shows them for team edition", async () => {
  setRemoteEdition(undefined);
  remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "free", devices: [] });
  const freeView = await render({ section: "connection" });
  try {
    expect(freeView.container.querySelector('[data-testid="settings-nav-connection"]')).toBeNull();
    expect(
      freeView.container
        .querySelector("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("general");
  } finally {
    await freeView.cleanup();
    setRemoteEdition(undefined);
  }

  remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "team", devices: [] });
  const teamView = await render({ section: "connection" });
  try {
    expect(
      teamView.container.querySelector('[data-testid="settings-nav-connection"]'),
    ).not.toBeNull();
    expect(
      teamView.container
        .querySelector("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("connection");
  } finally {
    await teamView.cleanup();
    setRemoteEdition(undefined);
  }
});

it("offers Computers once the Space has a cloud computer, with its sizes and paired computers", async () => {
  const none = await render({ section: "computer" });
  try {
    expect(none.container.querySelector('[data-testid="settings-nav-computer"]')).toBeNull();
    expect(none.container.querySelector('[data-testid="cloud-computers"]')).toBeNull();
  } finally {
    await none.cleanup();
  }
  cloudComputerCount.current = 1;
  const some = await render({ section: "computer" });
  try {
    expect(some.container.querySelector('[data-testid="settings-nav-computer"]')?.textContent).toBe(
      "Bot computer",
    );
    expect(some.container.querySelector('[data-testid="settings-header"]')?.textContent).toContain(
      "The computer your bots work on.",
    );
    expect(some.container.querySelector('[data-testid="cloud-computers"]')).not.toBeNull();
    expect(some.container.querySelector('[data-testid="computer-devices"]')).not.toBeNull();
  } finally {
    cloudComputerCount.current = 0;
    await some.cleanup();
  }
});

it("shows Activity log only to the Team machine owner and hides it for Free and members", async () => {
  setRemoteEdition(undefined);
  remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "team", devices: [] });
  const teamOwner = await render({ section: "activity", isMachineOwner: true });
  try {
    expect(
      teamOwner.container.querySelector('[data-testid="settings-nav-activity"]')?.textContent,
    ).toBe("Activity log");
    expect(
      teamOwner.container.querySelector('[data-testid="settings-nav-organization"]'),
    ).not.toBeNull();
    expect(
      teamOwner.container
        .querySelector("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("activity");
    const log = teamOwner.container.querySelector('[data-testid="audit-log"]');
    expect(log?.getAttribute("data-embedded")).toBe("true");
    expect(log?.textContent).toBe("org-1:space-a");
  } finally {
    await teamOwner.cleanup();
    setRemoteEdition(undefined);
  }

  remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "free", devices: [] });
  const freeOwner = await render({ section: "activity", isMachineOwner: true });
  try {
    expect(freeOwner.container.querySelector('[data-testid="settings-nav-activity"]')).toBeNull();
    expect(
      freeOwner.container
        .querySelector("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("general");
    expect(freeOwner.container.querySelector('[data-testid="audit-log"]')).toBeNull();
  } finally {
    await freeOwner.cleanup();
    setRemoteEdition(undefined);
  }

  setRemoteEdition("team");
  const member = await render({
    section: "activity",
    isMachineOwner: false,
    canCreateSpace: false,
  });
  try {
    expect(member.container.querySelector('[data-testid="settings-nav-activity"]')).toBeNull();
    expect(
      member.container
        .querySelector("[data-settings-section]")
        ?.getAttribute("data-settings-section"),
    ).toBe("general");
    expect(member.container.querySelector('[data-testid="audit-log"]')).toBeNull();
  } finally {
    await member.cleanup();
    setRemoteEdition(undefined);
  }
});
it("groups visible sections and omits empty groups", async () => {
  remoteList.mockResolvedValueOnce({ kind: "unavailable", edition: "team", devices: [] });
  const view = await render({
    billingEnabled: true,
    computerSettingsEnabled: true,
    canConfigureComputers: true,
    paymentWalletProvider: { id: "wallet", name: "Wallet" },
  });
  const headings = () =>
    [...view.container.querySelectorAll("nav h3[data-slot='section-heading']")].map(
      (node) => node.textContent,
    );
  try {
    expect(headings()).toEqual(["Account", "Bot", "Computer", "Plan", "Advanced"]);
    expect(
      [...view.container.querySelectorAll("nav button")].map((row) => row.textContent),
    ).toEqual([
      "General",
      "Activity log",
      "Organization",
      "Models",
      "Voice",
      "Memory",
      "Approvals",
      "Messaging",
      "Vault",
      "Bot computer",
      "Remote access",
      "Billing",
      "Benefits",
      "Usage",
      "Wallet",
      "Updates",
      "Labs",
    ]);
    expect(
      view.container.querySelector('[data-testid="settings-nav-connection"]')?.textContent,
    ).toBe("Remote access");
    expect(
      view.container.querySelector('[data-testid="settings-nav-organization"]'),
    ).not.toBeNull();
    await view.rerender({ isMachineOwner: false, labsAvailable: [] });
    expect(headings()).toEqual(["Account", "Bot", "Plan"]);
  } finally {
    await view.cleanup();
    setRemoteEdition(undefined);
  }
});

it.each([
  ["free", false, false, "owner", false],
  ["team", false, false, "owner", true],
  ["team", false, false, "member", false],
  [undefined, true, true, "admin", true],
  [undefined, true, false, "admin", false],
  [undefined, true, false, "owner", false],
  [undefined, true, true, "member", false],
] as const)(
  "gates the Organization deep link for %s, billing %s, paid plan %s, role %s",
  async (edition, billingEnabled, hasPaidPlan, role, visible) => {
    setRemoteEdition(edition);
    org.role = role;
    const view = await render({
      section: "organization",
      billingEnabled,
      hasPaidPlan,
      canCreateSpace: false,
    });
    try {
      for (const id of ["settings-nav-organization", "organization-panel"])
        expect(Boolean(view.container.querySelector(`[data-testid="${id}"]`))).toBe(visible);
    } finally {
      await view.cleanup();
      setRemoteEdition(undefined);
      org.role = "owner";
    }
  },
);
