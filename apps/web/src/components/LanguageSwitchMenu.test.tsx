// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as i18nModule from "../lib/locale/i18n";
import LanguageSwitchMenu from "./LanguageSwitchMenu";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("closes the menu and unblocks the sign-in button after choosing a language", async () => {
  vi.spyOn(i18nModule, "getActiveUiLocale").mockReturnValue("vi");
  vi.spyOn(i18nModule, "setUiLocale").mockResolvedValue("en");
  const onSubmit = vi.fn();

  await act(async () => {
    root.render(
      <div>
        <LanguageSwitchMenu className="trigger" />
        <button type="submit" onClick={onSubmit}>
          Continue
        </button>
      </div>,
    );
  });

  // Menu opens immediately on mount (lazy trigger click already happened).
  const options = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  const english = options.find((el) => el.textContent === "English");
  expect(english).toBeDefined();

  // Choose English.
  await act(async () => {
    english!.click();
  });

  // After choosing a language, the menu must close so its modal backdrop/popup cannot block sign-in.
  expect(document.querySelector('[data-slot="dropdown-menu-content"]')).toBeNull();
  const signInButton = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(signInButton.closest("[aria-hidden='true']")).toBeNull();
  expect(signInButton.closest("[inert]")).toBeNull();

  // Choosing the already-selected language after reopening must also close the menu.
  const trigger = host.querySelector<HTMLButtonElement>('[data-testid="language-switch"]')!;
  await act(async () => {
    trigger.click();
  });
  const reopenedEnglish = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
  ].find((el) => el.textContent === "English");
  expect(reopenedEnglish).toBeDefined();
  await act(async () => {
    reopenedEnglish!.click();
  });
  expect(document.querySelector('[data-slot="dropdown-menu-content"]')).toBeNull();
});
