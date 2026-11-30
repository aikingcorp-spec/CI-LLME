// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { ComponentProps, ReactNode } from "react";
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

vi.mock("@rakazo/ui-web", () => {
  const Button = ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />;
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button,
    Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
      open ? <div role="dialog">{children}</div> : null,
    DialogContent: Container,
    DialogDescription: Container,
    DialogHeader: Container,
    DialogTitle: Container,
    Input: (props: ComponentProps<"input">) => <input {...props} />,
  };
});

import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";
import { PhoneTrialDialog } from "./PhoneTrialDialog";

beforeEach(() => {
  i18n.activate("en");
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = "";
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

function setNativeValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("requests a verification code and verifies it to activate the cardless trial", async () => {
  const requestTrialCode = vi.fn(async () => ({
    ok: true as const,
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  }));
  const verifyTrialCode = vi.fn(async () => ({
    ok: true as const,
    trialEndsAt: "2030-01-08T00:00:00.000Z",
  }));
  const onOpenChange = vi.fn();
  const onGranted = vi.fn();

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <PhoneTrialDialog
        open
        onOpenChange={onOpenChange}
        trialDays={7}
        client={{ billing: { requestTrialCode, verifyTrialCode } } as never}
        onGranted={onGranted}
      />,
    );
  });

  const phoneInput = container.querySelector("#trial-phone-input") as HTMLInputElement;
  await act(async () => {
    setNativeValue(phoneInput, "0912345678");
  });
  const form = container.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  await vi.waitFor(() => expect(requestTrialCode).toHaveBeenCalledWith({ phone: "0912345678" }));

  const codeInput = await vi.waitFor(() => {
    const el = container.querySelector("#trial-code-input") as HTMLInputElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
  await act(async () => {
    setNativeValue(codeInput, "654321");
  });
  const codeForm = container.querySelector("form")!;
  await act(async () => {
    codeForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  await vi.waitFor(() =>
    expect(verifyTrialCode).toHaveBeenCalledWith({ phone: "0912345678", code: "654321" }),
  );
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onGranted).toHaveBeenCalledTimes(1);

  await act(() => root.unmount());
});
