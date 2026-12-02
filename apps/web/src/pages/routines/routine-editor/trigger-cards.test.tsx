// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EmailTriggerCard } from "./trigger-cards";

const session = vi.hoisted(() => ({ email: "" }));
vi.mock("../../../lib/auth/auth", () => ({
  authClient: { useSession: () => ({ data: { user: session } }) },
}));
vi.mock("../../../components/BotEmailAddressField", () => ({
  BotEmailAddressField: () => null,
}));

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: ReactNode }) => children,
  useLingui: () => ({
    i18n: { locale: "en" },
    t: (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
      "message" in parts ? parts.message : String.raw(parts, ...values),
  }),
}));

it.each([
  ["GMAIL.COM", true],
  ["googlemail.com", true],
  ["yahoo.com", true],
  ["yahoo.com.vn", true],
  ["outlook.com", true],
  ["hotmail.com", true],
  ["live.com", true],
  ["icloud.com", true],
  ["me.com", true],
  ["proton.me", true],
  ["protonmail.com", true],
  ["company.example", false],
])("controls whether all senders at %s can start a routine", async (domain, blocked) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  session.email = `owner@${domain}`;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    const onChange = vi.fn();
    await act(async () =>
      root.render(
        <EmailTriggerCard
          bot={{ id: "bot", name: "Bot" }}
          domain="mail.example"
          address="bot@mail.example"
          senders="owner"
          onChange={onChange}
          onRemove={vi.fn()}
        />,
      ),
    );
    expect(host.textContent?.includes("Use only your exact sender address.")).toBe(blocked);
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Who can start it"]')!.click(),
    );
    const choice = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (item) => item.textContent === `Anyone at @${domain.toLowerCase()}`,
    )!;
    expect(choice.getAttribute("aria-disabled")).toBe(blocked ? "true" : null);
    await act(async () => choice.click());
    if (blocked) expect(onChange).not.toHaveBeenCalled();
    else expect(onChange).toHaveBeenCalledWith("domain");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
