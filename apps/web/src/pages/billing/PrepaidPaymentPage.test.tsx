// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { BillingOrder } from "@rakazo/contracts";
import { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOrder: vi.fn(),
  createOrder: vi.fn(),
  requestCompanyInvoice: vi.fn(),
  emitFrame: null as ((frame: { type: string }) => void) | null,
}));

vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.flatMap((part, index) => [part, values[index] ?? ""]).join("");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children?: ReactNode }) => children,
  };
});

vi.mock("../../lib/query/rpc", () => {
  const rpc = {
    billing: {
      getOrder: mocks.getOrder,
      createOrder: mocks.createOrder,
      requestCompanyInvoice: mocks.requestCompanyInvoice,
    },
    notifications: {
      subscribe: vi.fn(),
    },
  };
  return {
    rpc,
    selectedSpaceId: () => "space-1",
    createSpaceRpc: () => rpc,
    rpcForSpace: () => rpc,
  };
});

vi.mock("../../lib/query/follow-stream", () => ({
  followStream: (_open: unknown, onFrame: (frame: { type: string }) => void) => {
    mocks.emitFrame = onFrame;
    return () => {
      mocks.emitFrame = null;
    };
  },
}));

import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";
import { PrepaidPaymentPage } from "./PrepaidPaymentPage";

const pendingOrder: BillingOrder = {
  id: "ord_1",
  code: "VNBABC12345",
  tier: "standard",
  tierName: "Standard",
  interval: "month",
  amount: 299_000,
  receivedAmount: 0,
  currency: "vnd",
  status: "pending",
  expiresAt: "2030-01-01T12:30:00.000Z",
  paidAt: null,
  periodStartsAt: null,
  periodEndsAt: null,
  createdAt: "2030-01-01T12:00:00.000Z",
  payment: {
    bankCode: "MB",
    bankName: "MB Bank",
    accountNumber: "0123456789",
    accountHolder: "CONG TY VNBOT",
    transferContent: "VNBABC12345",
    qrUrl: "https://qr.sepay.vn/img?acc=0123456789&bank=MB&amount=299000&des=VNBABC12345",
  },
};

beforeEach(() => {
  i18n.activate("en");
  vi.resetAllMocks();
  mocks.emitFrame = null;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = "";
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

async function renderPage(initialEntry = "/billing/pay/ord_1") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(
    container,
    new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/billing/pay/:orderId" element={<PrepaidPaymentPage />} />
          <Route path="/share/bot/:token" element={<div>Returned to share</div>} />
          <Route path="/app" element={<div data-testid="app-home">Home</div>} />
        </Routes>
      </MemoryRouter>,
    );
  });
  return { container, unmount: () => act(() => root.unmount()) };
}

it("renders the QR, bank transfer details, and switches to paid on realtime organization notification", async () => {
  const paidOrder: BillingOrder = {
    ...pendingOrder,
    status: "paid",
    receivedAmount: 299_000,
    paidAt: "2030-01-01T12:02:00.000Z",
    periodStartsAt: "2030-01-01T12:02:00.000Z",
    periodEndsAt: "2030-01-31T12:02:00.000Z",
  };
  mocks.getOrder.mockResolvedValueOnce(pendingOrder).mockResolvedValueOnce(paidOrder);

  const { container, unmount } = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain("VNBABC12345"));
  expect(container.textContent).toContain("MB Bank");
  expect(container.textContent).toContain("0123456789");
  expect(container.textContent).toContain("CONG TY VNBOT");
  expect(container.querySelector("img[alt='Bank transfer QR code']")?.getAttribute("src")).toBe(
    pendingOrder.payment.qrUrl,
  );
  expect(container.textContent).not.toMatch(/simulate/i);

  // Realtime organization event flips the page straight to paid without polling
  await act(async () => {
    mocks.emitFrame?.({ type: "organizations" });
  });
  await vi.waitFor(() =>
    expect(container.querySelector('[data-testid="prepaid-payment-paid"]')).not.toBeNull(),
  );
  expect(container.textContent).toContain("Payment confirmed");
  await unmount();
});

it("shows the B07 refund notice for a second transfer", async () => {
  mocks.getOrder.mockResolvedValueOnce({ ...pendingOrder, status: "paid", overpaidAmount: 299000 });
  const { container, unmount } = await renderPage();
  await vi.waitFor(() =>
    expect(container.textContent).toContain(
      "Đã nhận thừa 299.000 đ. AIKING sẽ liên hệ để hoàn lại.",
    ),
  );
  await unmount();
});

it("shows the underpaid banner and remaining shortfall amount", async () => {
  mocks.getOrder.mockResolvedValueOnce({
    ...pendingOrder,
    status: "underpaid",
    receivedAmount: 100_000,
    payment: { ...pendingOrder.payment, qrUrl: "https://example.test/shortfall-qr" },
  });

  const { container, unmount } = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain("Underpaid"));
  expect(container.textContent).toContain("Còn thiếu 199.000 đ");
  expect(container.querySelector("img[alt='Bank transfer QR code']")?.getAttribute("src")).toBe(
    "https://example.test/shortfall-qr",
  );
  expect(container.textContent).toContain("199,000");
  await unmount();
});

it("offers creating a replacement order when expired", async () => {
  const replacement: BillingOrder = { ...pendingOrder, id: "ord_2", code: "VNBNEW99999" };
  mocks.getOrder
    .mockResolvedValueOnce({ ...pendingOrder, status: "expired" })
    .mockResolvedValueOnce(replacement);
  mocks.createOrder.mockResolvedValueOnce(replacement);

  const { container, unmount } = await renderPage();
  await vi.waitFor(() => expect(container.textContent).toContain("Create new payment order"));
  const button = [...container.querySelectorAll("button")].find((node) =>
    node.textContent?.includes("Create new payment order"),
  )!;
  await act(async () => button.click());
  await vi.waitFor(() =>
    expect(mocks.createOrder).toHaveBeenCalledWith({ tier: "standard", interval: "month" }),
  );
  await unmount();
});

it("returns a confirmed order to its share", async () => {
  mocks.getOrder.mockResolvedValue({ ...pendingOrder, status: "paid" });
  const { container, unmount } = await renderPage(
    "/billing/pay/ord_1?next=%2Fshare%2Fbot%2Ftest-token",
  );
  await vi.waitFor(() => expect(container.textContent).toContain("Returned to share"));
  await unmount();
});

it("E02 reloads the same QR after a network interruption", async () => {
  mocks.getOrder
    .mockResolvedValueOnce(pendingOrder)
    .mockRejectedValueOnce(new Error("Failed to fetch"))
    .mockResolvedValue(pendingOrder);
  for (const online of [true, false, true]) {
    const page = await renderPage();
    if (online)
      await vi.waitFor(() =>
        expect(
          page.container.querySelector("img[alt='Bank transfer QR code']")?.getAttribute("src"),
        ).toBe(pendingOrder.payment.qrUrl),
      );
    else
      await vi.waitFor(() =>
        expect(page.container.textContent).toContain("Could not reach the server"),
      );
    await page.unmount();
  }
  expect(mocks.createOrder).not.toHaveBeenCalled();
});

it("submits VAT from the current order and shows the server acknowledgment", async () => {
  mocks.getOrder
    .mockResolvedValueOnce(pendingOrder)
    .mockResolvedValue({ ...pendingOrder, companyInvoice: "requested" });
  mocks.requestCompanyInvoice.mockResolvedValue({ ok: true });
  const { container, unmount } = await renderPage();
  await vi.waitFor(() => expect(container.querySelector("form")).not.toBeNull());
  const form = container.querySelector("form")!;
  const details = {
    companyName: "Example",
    address: "Test address",
    taxId: "0000000000-001",
    email: "vat@example.test",
  };
  for (const [name, v] of Object.entries(details))
    (form.elements.namedItem(name) as HTMLInputElement).value = v;
  await act(async () => form.requestSubmit());
  await vi.waitFor(() =>
    expect(mocks.requestCompanyInvoice).toHaveBeenCalledWith({ orderId: pendingOrder.id, details }),
  );
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Đã nhận yêu cầu hóa đơn công ty."),
  );
  await unmount();
});
