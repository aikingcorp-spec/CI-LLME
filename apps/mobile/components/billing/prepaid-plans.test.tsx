// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { BillingStatus } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BenefitsScreen from "../../app/(settings)/benefits";
import { PrepaidPlans } from "./prepaid-plans";

const state = vi.hoisted(() => ({
  billingEnabled: false,
  quoteError: null as Error | null,
  checkoutError: null as Error | null,
  openPlans: vi.fn(),
  openExternal: vi.fn(),
  checkout: vi.fn(),
  alert: vi.fn(),
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useLocalSearchParams: () => ({}),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => <div role="status" />,
  Alert: { alert: state.alert },
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  TextInput: () => null,
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-svg", () => ({ default: () => null, Path: () => null, Rect: () => null }));
vi.mock("../../lib/billing/billing", () => ({ openBillingPage: vi.fn() }));
vi.mock("../../lib/native/native", () => ({ useMobileTokens: () => ({ foreground: "black" }) }));
vi.mock("../../lib/platform/open-url", () => ({ openExternalUrl: state.openExternal }));
vi.mock("../../lib/settings/settings-sheet", () => ({ openFromSettingsSheet: state.openPlans }));
vi.mock("../../lib/query/query", () => ({
  accountRpcQuery: (proc: string) => ({ queryKey: [proc] }),
  rpcQuery: (proc: string) => ({ queryKey: [proc] }),
  useSave: () => ({ error: state.checkoutError, run: state.checkout, pending: false }),
}));
vi.mock("../../lib/query/screen-query", () => ({
  useScreenQuery: ({ queryKey: [proc] }: { queryKey: string[] }) => {
    if (proc === "me") return { data: { billingEnabled: state.billingEnabled } };
    if (proc === "billing/benefits") return { data: { plan: "free", items: [], teamPreview: [] } };
    return { error: state.quoteError, isError: Boolean(state.quoteError) };
  },
}));
vi.mock("../native/native-segmented-control", () => ({ NativeSegmentedControl: () => null }));
vi.mock("../native/native-action-button", () => ({ NativeActionButton: () => null }));
vi.mock("../settings/settings-group", () => ({
  SettingsGroup: ({ label, children }: { label?: string; children: ReactNode }) => (
    <section>
      {label ? <h2>{label}</h2> : null}
      {children}
    </section>
  ),
  SettingsRow: ({ title, onPress }: { title: string; onPress?: () => void }) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {title}
      </button>
    ) : (
      <p>{title}</p>
    ),
}));
vi.mock("./continue-prepaid", () => ({ ContinuePrepaid: () => null }));

const status: BillingStatus = {
  state: "active",
  prepaid: true,
  access: true,
  canManage: true,
  canPay: true,
  trialDays: 7,
  trialAvailable: false,
  price: null,
  seats: 1,
  trialEndsAt: null,
  currentPeriodEndsAt: null,
  cancelAtPeriodEnd: false,
  hasCustomer: false,
};

const host = () => document.body.appendChild(document.createElement("div"));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.activate("en");
  state.billingEnabled = false;
  state.checkoutError = null;
  state.quoteError = null;
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.replaceChildren();
});

it("omits empty benefits groups and presents unavailable billing without a dead link", async () => {
  const container = host();
  const root = createRoot(container);
  await act(async () => root.render(<BenefitsScreen />));
  expect(container.querySelector("h2")).toBeNull();
  expect(container.textContent).toBe("Coming soon");
  expect(container.querySelector("button")).toBeNull();
  expect(state.openExternal).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

it("opens the in-app plan picker when billing is enabled", async () => {
  state.billingEnabled = true;
  const container = host();
  const root = createRoot(container);
  await act(async () => root.render(<BenefitsScreen />));
  const button = container.querySelector("button")!;
  expect(button.textContent).toBe("Explore Starter and Team plans");
  await act(async () => button.click());
  expect(state.openPlans).toHaveBeenCalledWith(expect.anything(), {
    pathname: "/paywall",
    params: { dismissible: "1", plan: "team" },
  });
  await act(async () => root.unmount());
});

it.each(["capability", "checkout", "quote"])(
  "shows Coming soon for disabled prepaid billing from %s",
  async (source) => {
    const unavailable = new Error("Prepaid billing is not enabled");
    state.billingEnabled = source !== "capability";
    if (source === "checkout") state.checkoutError = unavailable;
    if (source === "quote") state.quoteError = unavailable;
    const container = host();
    const root = createRoot(container);
    await act(async () => root.render(<PrepaidPlans status={status} />));
    expect(container.textContent).toBe("Coming soon");
    expect(state.checkout).not.toHaveBeenCalled();
    expect(state.alert).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  },
);
