// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const billing = vi.hoisted(() => ({
  benefits: vi.fn(async () => ({ offers: [] })),
  demoQuote: vi.fn(),
  createDemoOrder: vi.fn(),
  checkout: vi.fn(),
  createOrder: vi.fn(),
  selectFunding: vi.fn(),
  purchaseCredits: vi.fn(),
}));
const accountMenuDisabled: Array<boolean> = vi.hoisted(() => []);

vi.mock("../../lib/query/rpc", () => ({
  rpc: { billing },
  rpcForSpace: () => ({ billing }),
  createSpaceRpc: () => ({ billing }),
  selectedSpaceId: () => null,
  clearSpaceSelection: () => undefined,
}));
vi.mock("../account/AccountMenu", () => ({
  AccountMenu: ({ disabled }: { disabled?: boolean }) => {
    accountMenuDisabled.push(Boolean(disabled));
    return <div data-testid="account-menu" />;
  },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.flatMap((part, index) => [part, values[index] ?? ""]).join("");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children?: ReactNode }) => children,
  };
});
vi.mock("@rakazo/ui-web", async () => {
  const Button = ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & {
    variant?: string;
    size?: string;
    render?: { props: { href: string } };
  }) =>
    props.render ? (
      <a href={props.render.props.href}>{props.children}</a>
    ) : (
      <button type="button" {...props} />
    );
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button,
    Badge: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    Skeleton: (props: ComponentProps<"div">) => <div {...props} />,
    Card: Container,
    CardContent: Container,
    CardFooter: Container,
    CardHeader: Container,
    SectionHeading: Container,
    AlertDialog: Container,
    AlertDialogAction: Button,
    AlertDialogCancel: Button,
    AlertDialogContent: Container,
    AlertDialogDescription: Container,
    AlertDialogFooter: Container,
    AlertDialogHeader: Container,
    AlertDialogTitle: Container,
    Dialog: Container,
    DialogContent: Container,
    DialogDescription: Container,
    DialogHeader: Container,
    DialogTitle: Container,
    Select: Container,
    SelectContent: Container,
    SelectGroup: Container,
    SelectItem: Container,
    SelectTrigger: Container,
    SelectValue: Container,
    ...(await import("@rakazo/ui-web/components/ui/toggle-group")),
  };
});

import { CreditChoice } from "./CreditChoice";

i18n.activate("en");

i18n.activate("en");

const status = {
  canManage: true,
  creditPurchasesEnabled: true,
  byokPriceCents: 1000,
  byokFreeUntil: "2030-01-15T12:00:00.000Z",
  trialAvailable: false,
  trialDays: 7,
};

const assign = vi.fn();

function buttonByLabel(container: HTMLElement, label: string) {
  const found = container.querySelector(`button[aria-label="${label}"]`);
  expect(found, `button ${label}`).toBeDefined();
  return found as HTMLButtonElement;
}

async function renderChoice(choice: object = status, billingEnabled?: boolean) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <CreditChoice
          status={choice as never}
          client={{ billing } as never}
          billingEnabled={billingEnabled}
        />
      </QueryClientProvider>,
    );
    await flush();
  });
  return { container, root };
}

async function settle(action: () => void) {
  await act(async () => {
    action();
    await flush();
  });
}

beforeEach(() => {
  vi.stubGlobal("location", { assign });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  accountMenuDisabled.length = 0;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

it.each([
  {
    name: "own key",
    label: "Subscribe with your own AI",
    open: () => billing.checkout.mockResolvedValue({ url: "https://checkout.example/plan" }),
    url: "https://checkout.example/plan",
  },
  {
    name: "credits",
    label: "Subscribe to credits",
    open: () =>
      billing.purchaseCredits.mockResolvedValue({ url: "https://checkout.example/credits" }),
    url: "https://checkout.example/credits",
  },
])(
  "re-enables the $name choice after the payment page opens outside",
  async ({ label, open, url }) => {
    open();
    const { container, root } = await renderChoice();
    const choice = buttonByLabel(container, label);
    expect(choice.disabled).toBe(false);

    // The desktop shell cancels the navigation and opens the system browser, so the
    // page stays exactly as it was.
    await settle(() => choice.click());

    expect(assign).toHaveBeenCalledWith(url);
    expect(buttonByLabel(container, label).disabled).toBe(false);
    expect(buttonByLabel(container, "Subscribe to credits").disabled).toBe(false);
    expect(buttonByLabel(container, "Subscribe with your own AI").disabled).toBe(false);
    expect(accountMenuDisabled.at(-1)).toBe(false);
    act(() => root.unmount());
    container.remove();
  },
);

it("offers one card per tier, priced in the plan's currency, when no credits are sold", async () => {
  billing.selectFunding.mockResolvedValue({ ok: true, url: "https://checkout.example/pro" });
  const { container, root } = await renderChoice({
    canManage: true,
    creditPurchasesEnabled: false,
    byokPriceCents: 199000,
    byokFreeUntil: null,
    trialAvailable: false,
    trialDays: 7,
    price: { amount: 199000, currency: "vnd", interval: "month", intervalCount: 1 },
    byokTiers: [
      {
        tier: "standard",
        name: "Standard",
        monthlyPriceCents: 199000,
        annualPriceCents: null,
        computerSize: "standard",
        computerHours: 100,
      },
      {
        tier: "pro",
        name: "Pro",
        monthlyPriceCents: 599000,
        annualPriceCents: null,
        computerSize: "large",
        computerHours: 400,
      },
    ],
  });
  const text = container.textContent ?? "";
  expect(text).not.toContain("Credits");
  expect(text).toContain("Cloud computer with 4 vCPU and 8 GB RAM");
  expect(text).toContain("4× the Standard computer allowance");
  expect(text).toContain("Recommended");
  expect(text).toMatch(/₫\s?599,000|599,000\s?₫/);

  await settle(() => buttonByLabel(container, "Subscribe to Pro").click());
  expect(billing.selectFunding).toHaveBeenCalledWith(
    expect.objectContaining({ funding: "byok", interval: "month", tier: "pro" }),
  );
  expect(assign).toHaveBeenCalledWith("https://checkout.example/pro");
  act(() => root.unmount());
  container.remove();
});

it.each([true, false])(
  "D06 renders the prepaid catalog with trial eligibility %s",
  async (trialAvailable) => {
    const { container, root } = await renderChoice({
      prepaid: true,
      phoneTrialRequired: true,
      hostedMedia: { status: "coming_soon", speech: 0, image: 0, video: 0 },
      trialAvailable,
      canManage: false,
      canPay: !trialAvailable,
      creditPurchasesEnabled: false,
      byokTiers: [
        {
          tier: "standard",
          name: "Starter",
          monthlyPriceCents: 199000,
          annualPriceCents: 1990000,
          computerSize: "standard",
          memberLimit: 5,
        },
        {
          tier: "pro",
          name: "Team",
          monthlyPriceCents: 599000,
          annualPriceCents: 5990000,
          computerSize: "large",
          memberLimit: 20,
        },
      ],
    });
    expect(container.textContent).toContain(
      "Voice, images and video with VNBot’s key are coming soon",
    );
    expect(container.querySelectorAll("h2")).toHaveLength(4);
    expect(container.textContent).not.toContain("Quà khi tham gia");
    expect(container.textContent).toContain("599,000đ");
    expect(container.textContent).toContain("6,600 VND");
    const click = (label: string) =>
      settle(() =>
        [...container.querySelectorAll("button")]
          .find((button) => button.textContent === label)!
          .click(),
      );
    await click("Nămtặng 2 tháng");
    expect(container.textContent).toContain("1,990,000đ");
    expect(container.textContent).toContain("5,500 VND");
    if (!trialAvailable) {
      billing.createOrder.mockResolvedValue({ id: "order-team" });
      await click("Choose Team");
      expect(billing.createOrder).toHaveBeenCalledWith({ tier: "pro", interval: "year" });
      expect(assign).toHaveBeenCalledWith("/billing/pay/order-team");
    }
    expect(container.querySelector('a[href*="lien-he"]')?.textContent).toBe("Contact AIKING");
    expect(Boolean(container.querySelector('[data-testid="phone-trial-banner"]'))).toBe(
      trialAvailable,
    );
    if (trialAvailable)
      expect(
        container.querySelector<HTMLButtonElement>('[data-testid="phone-trial-banner"] button')
          ?.disabled,
      ).toBe(true);
    act(() => root.unmount());
    container.remove();
  },
);

it("opens the selected Team yearly demo quote without creating a payable order", async () => {
  vi.stubGlobal("location", { assign, search: "?plans&plan=team&interval=year" });
  billing.benefits.mockResolvedValueOnce({
    offers: [],
    demoCoupon: "VNBOT20",
    demoPercent: 20,
  } as Awaited<ReturnType<typeof billing.benefits>>);
  billing.demoQuote.mockResolvedValue({
    demo: true,
    plan: "team",
    interval: "year",
    coupon: "VNBOT20",
    originalVnd: 5990000,
    discountVnd: 1198000,
    totalVnd: 4792000,
    renewalVnd: 5990000,
    gifts: ["Bộ bot cho phòng ban"],
    qr: { size: 21, path: "M0 0h1v1h-1z" },
  });
  const { container, root } = await renderChoice({
    prepaid: true,
    canPay: true,
    creditPurchasesEnabled: false,
    byokTiers: [
      {
        tier: "standard",
        computerSize: "standard",
        name: "Starter",
        monthlyPriceCents: 199000,
        annualPriceCents: 1990000,
      },
      {
        tier: "pro",
        computerSize: "large",
        name: "Team",
        monthlyPriceCents: 599000,
        annualPriceCents: 5990000,
      },
    ],
  });
  await vi.waitFor(async () => {
    await act(async () => {
      await flush();
    });
    expect(container.querySelectorAll("input")).toHaveLength(2);
  });
  expect(container.textContent).toContain("TeamSelected");
  await settle(() =>
    Array.from(container.querySelectorAll("button"))
      .filter((b) => b.textContent === "Xem đơn mẫu")[1]!
      .click(),
  );
  await act(async () => {
    await flush();
  });
  expect(billing.demoQuote).toHaveBeenCalledWith({
    plan: "team",
    interval: "year",
    coupon: "VNBOT20",
  });
  expect(container.textContent).toContain("4.792.000 đ");
  billing.createDemoOrder.mockResolvedValue({ code: "DEMO-test", totalVnd: 4792000 });
  await settle(() =>
    Array.from(container.querySelectorAll("button"))
      .find((b) => b.textContent === "Tạo đơn mô phỏng")!
      .click(),
  );
  expect(billing.createDemoOrder).toHaveBeenCalledWith({
    plan: "team",
    interval: "year",
    coupon: "VNBOT20",
    expectedTotalVnd: 4792000,
  });
  expect(container.textContent).toContain("DEMO-test");
  expect(billing.createOrder).not.toHaveBeenCalled();
  expect(billing.checkout).not.toHaveBeenCalled();
  act(() => root.unmount());
  container.remove();
});

it("shows an unavailable state when billing is disabled", async () => {
  const { container, root } = await renderChoice(status, false);
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    "Billing is not available yet",
  );
  expect(container.querySelector('button[aria-label="Subscribe with your own AI"]')).toBeNull();
  expect(billing.checkout).not.toHaveBeenCalled();
  act(() => root.unmount());
  container.remove();
});

it("replaces checkout with the unavailable state when an older server refuses billing", async () => {
  billing.checkout.mockRejectedValueOnce(new Error("Prepaid billing is not enabled"));
  const { container, root } = await renderChoice();
  await settle(() => buttonByLabel(container, "Subscribe with your own AI").click());
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    "Billing is not available yet",
  );
  expect(assign).not.toHaveBeenCalled();
  act(() => root.unmount());
  container.remove();
});
