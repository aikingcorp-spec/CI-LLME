// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { BillingStatus } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.flatMap((part, index) => [part, values[index] ?? ""]).join("");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children?: ReactNode }) => children,
  };
});

const organizationsState = vi.hoisted(() => ({
  value: {
    organizations: [] as Array<{ id: string; name: string }>,
    activeOrganizationId: null as string | null,
  },
}));
vi.mock("../../lib/spaces/organizations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/spaces/organizations")>()),
  useOrganizations: () => organizationsState.value,
}));

import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import type { BillingInvoice } from "./BillingOverview";
import { BillingOverview } from "./BillingOverview";

/** A Pro own-key plan on a deployment that sells no model credits. */
const status = {
  funding: "byok",
  creditPurchasesEnabled: false,
  balanceUsd: 0,
  monthlyAmountCents: null,
  byokPriceCents: 4900,
  byokInterval: "month",
  byokAnnualPriceCents: null,
  byokTier: "pro",
  byokTiers: [
    {
      tier: "standard",
      name: "Standard",
      monthlyPriceCents: 1500,
      annualPriceCents: null,
      computerSize: "standard",
      computerHours: 100,
    },
    {
      tier: "pro",
      name: "Pro",
      monthlyPriceCents: 4900,
      annualPriceCents: null,
      computerSize: "large",
      computerHours: 400,
    },
  ],
  byokFreeUntil: null,
  access: true,
  canManage: true,
  trialAvailable: false,
  trialDays: 7,
  state: "active",
  price: { amount: 4900, currency: "usd", interval: "month", intervalCount: 1 },
  seats: 1,
  trialEndsAt: null,
  currentPeriodEndsAt: "2030-01-15T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  hasCustomer: true,
  computerHoursLeft: 60,
  computerHoursResetAt: "2030-01-15T00:00:00.000Z",
} satisfies BillingStatus;

let storageGb = 0;
const requests: Array<{ url: string; body: string }> = [];

beforeEach(() => {
  i18n.activate("en");
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      requests.push({ url: request.url, body: await request.clone().text() });
      if (request.url.endsWith("/billing/storageUsage"))
        return Response.json({
          json: {
            usedBytes: storageGb * 1e9,
            computerBytes: 1e9,
            fileBytes: (storageGb - 1) * 1e9,
            limitBytes: 10e9,
          },
        });
      if (request.url.endsWith("/billing/computerUsage")) {
        // 40 of 100 hours used: 30 on the Team Computer and 10 on a bot's own computer.
        return Response.json({
          json: {
            computers: [
              { id: "team", scope: "team", botName: null, hours: 30 },
              { id: "own", scope: "dedicated", botName: "Researcher", hours: 10 },
            ],
            otherHours: 0,
          },
        });
      }
      return Response.json({ json: { ...status, byokTier: "standard" } });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  requests.length = 0;
  document.body.innerHTML = "";
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

async function render(invoices: readonly BillingInvoice[] | null, shown: BillingStatus = status) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <SpaceRpcProvider spaceId="space-a">
        <BillingOverview status={shown} invoices={invoices} refresh={async () => {}} />
      </SpaceRpcProvider>,
    );
  });
  if (shown === status)
    await vi.waitFor(() => expect(container.textContent).toContain("Computer allowance left60%"));
  return { container, unmount: () => act(() => root.unmount()) };
}

it("B01 shows the trial compute percentage", async () => {
  const { container, unmount } = await render(null, {
    ...status,
    state: "trialing",
    prepaid: true,
    computerUsagePercent: 37,
  });
  expect(container.textContent).toContain("Hạn mức bot làm việc tháng này37%");
  await unmount();
});

it("leads with the plan and its renewal, then the allowance as a share left", async () => {
  const { container, unmount } = await render(null);
  const sections = [...container.querySelectorAll("section")];
  expect(sections.map((section) => section.getAttribute("aria-labelledby"))).toEqual([
    "billing-plan-heading",
    "billing-usage-heading",
    "billing-invoices-heading",
  ]);
  const plan = sections[0]!.textContent ?? "";
  expect(plan).toContain("Your subscription or API key");
  // A plan running normally carries only its tier chip; its renewal date says it is live.
  expect(
    [...sections[0]!.querySelectorAll('[data-slot="badge"]')].map((badge) => badge.textContent),
  ).toEqual(["Pro"]);
  expect(plan).toContain("Renews");
  expect(plan).toContain("8 vCPU and 16 GB RAM");
  expect(plan).toContain("$49");
  const usage = sections[1]!.textContent ?? "";
  expect(usage).toContain("Team Computer30%");
  expect(usage).toContain("Researcher’s computer10%");
  expect(usage).not.toMatch(/hours?/i);
  expect(sections[2]!.textContent).toContain("Invoices appear here after each payment.");
  await unmount();
});

it("lists each receipt with its status and amount", async () => {
  const { container, unmount } = await render([
    {
      id: "in_1",
      number: "VNB-0001",
      issuedAt: "2029-12-15T00:00:00.000Z",
      amountMinor: 4900,
      currency: "usd",
      status: "paid",
    },
    {
      id: "in_2",
      number: null,
      issuedAt: "2029-11-15T00:00:00.000Z",
      amountMinor: 1500,
      currency: "usd",
      status: "failed",
    },
  ]);
  const rows = [...container.querySelectorAll("#billing-invoices-heading ~ ul > li")];
  expect(rows).toHaveLength(2);
  // Paid is the normal case and is not marked; only the failed one is.
  expect(rows[0]!.querySelector('[data-slot="badge"]')).toBeNull();
  expect(rows[0]!.textContent).toContain("$49");
  expect(rows[1]!.querySelector('[data-slot="badge"]')?.textContent).toBe("Failed");
  await unmount();
});

it("changes a live plan's tier from the plan picker after a confirmation", async () => {
  const { container, unmount } = await render(null);
  const trigger = container.querySelector('[aria-label="Plan"]') as HTMLElement | null;
  expect(trigger?.textContent).toContain("Pro");
  await act(async () => trigger?.click());
  const standard = await vi.waitFor(() => {
    const option = [...document.body.querySelectorAll('[role="option"]')].find((node) =>
      node.textContent?.startsWith("Standard"),
    );
    expect(option).toBeDefined();
    return option as HTMLElement;
  });
  await act(async () => standard.click());
  const confirm = await vi.waitFor(() => {
    const button = [...document.body.querySelectorAll('[role="alertdialog"] button')].find(
      (node) => node.textContent === "Switch",
    );
    expect(button).toBeDefined();
    return button as HTMLElement;
  });
  await act(async () => confirm.click());
  await vi.waitFor(() =>
    expect(requests.some((request) => request.url.endsWith("/billing/changeTier"))).toBe(true),
  );
  const change = requests.find((request) => request.url.endsWith("/billing/changeTier"));
  expect(change?.body).toContain('"tier":"standard"');
  await unmount();
});

it("shows Expires and a Renew button that creates a prepaid order when prepaid is enabled", async () => {
  const assign = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, assign },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      requests.push({ url: request.url, body: await request.clone().text() });
      if (request.url.endsWith("/billing/storageUsage"))
        return Response.json({ json: { usedBytes: storageGb * 1e9, limitBytes: 10e9 } });
      if (request.url.endsWith("/billing/computerUsage")) {
        return Response.json({ json: { computers: [], otherHours: 0 } });
      }
      if (request.url.endsWith("/billing/createOrder")) {
        return Response.json({ json: { id: "ord_renew_1" } });
      }
      return Response.json({ json: {} });
    }),
  );

  const prepaidStatus: BillingStatus = {
    ...status,
    prepaid: true,
    canPay: true,
    canManage: false,
    byokAnnualPriceCents: 7_990_000,
    byokPriceCents: 799_000,
    price: { amount: 799_000, currency: "vnd", interval: "month", intervalCount: 1 },
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <SpaceRpcProvider spaceId="space-a">
          <BillingOverview status={prepaidStatus} invoices={[]} refresh={async () => {}} />
        </SpaceRpcProvider>,
      );
    });
    await vi.waitFor(() => expect(container.textContent).toContain("Expires"));
    expect(container.textContent).not.toContain("Renews");
    const renew = [...container.querySelectorAll("button")].find(
      (node) => node.textContent === "Gia hạn",
    )!;
    expect(renew).toBeDefined();
    expect(container.textContent).toContain("Switch to yearly");
    await act(async () => renew.click());
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/billing/pay/ord_renew_1"));
    const createCall = requests.find((request) => request.url.endsWith("/billing/createOrder"));
    expect(createCall?.body).toContain('"tier":"pro"');
  } finally {
    await act(() => root.unmount());
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
  }
});
it.each([2, 8, 10])("B16 shows storage at %i GB out of 10", async (gb) => {
  storageGb = gb;
  const { container, unmount } = await render(null, {
    ...status,
    prepaid: true,
    computerUsagePercent: 40,
  });
  await vi.waitFor(() =>
    expect(container.querySelector('[aria-label="Lưu trữ"]')?.getAttribute("aria-valuenow")).toBe(
      String(gb * 10),
    ),
  );
  expect(container.textContent).toContain("Máy bot 1 GB");
  expect(container.textContent).toContain(`File ${gb - 1} GB`);
  expect(container.textContent).toContain(`${gb} / 10 GB`);
  expect(container.textContent?.includes("Sắp đầy")).toBe(gb >= 8);
  expect(
    container
      .querySelector('[aria-label="Hạn mức bot làm việc tháng này"]')
      ?.getAttribute("aria-valuenow"),
  ).toBe("40");
  await unmount();
});
it("B09 opens the shortfall QR from an underpaid invoice", async () => {
  const { container, unmount } = await render(
    [
      {
        id: "order-short",
        issuedAt: "2030-01-01",
        number: null,
        currency: "vnd",
        amountMinor: 199000,
        receivedAmount: 100000,
        status: "underpaid",
      },
    ],
    { ...status, prepaid: true },
  );
  expect(container.querySelector('a[href="/billing/pay/order-short"]')?.textContent).toContain(
    "Còn thiếu 99.000 đ",
  );
  await unmount();
});

it("names the organization a plan belongs to when the account is in several", async () => {
  organizationsState.value = {
    organizations: [
      { id: "personal", name: "Personal" },
      { id: "company", name: "Khoa Company" },
    ],
    activeOrganizationId: "company",
  };
  try {
    const { container, unmount } = await render(null);
    expect(container.querySelector("[data-testid=billing-organization]")?.textContent).toBe(
      "Gói của Khoa Company",
    );
    await unmount();
  } finally {
    organizationsState.value = { organizations: [], activeOrganizationId: null };
  }
});

it("does not name the organization when the account has only one", async () => {
  const { container, unmount } = await render(null);
  expect(container.querySelector("[data-testid=billing-organization]")).toBeNull();
  await unmount();
});
