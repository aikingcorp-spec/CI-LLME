// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
      "message" in strings
        ? strings.message
        : strings.reduce((text, part, index) => `${text}${values[index - 1] ?? ""}${part}`),
  }),
}));

import { useSettingsNavItems } from "./settings/settings-nav";

function NavProbe({ all = false }: { all?: boolean }) {
  const items = useSettingsNavItems({
    activity: all,
    organization: all,
    messaging: all,
    wallet: all,
    computer: all,
    billing: all,
    updates: false,
    labs: all,
  });
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id}>{all ? `${item.group} · ${item.label}` : item.id}</li>
      ))}
    </ul>
  );
}

it("lists Messaging and Benefits when chat and billing providers are unavailable", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<NavProbe />);
    });
    const ids = [...container.querySelectorAll("li")].map((item) => item.textContent);
    expect(ids).toContain("messaging");
    expect(ids).not.toContain("billing");
    expect(ids).toContain("benefits");
    expect(ids).not.toContain("organization");
    expect(ids.indexOf("memory")).toBeLessThan(ids.indexOf("messaging"));
    expect(ids.indexOf("messaging")).toBeLessThan(ids.indexOf("vault"));
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("uses English source labels for every group and section", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NavProbe all />));
    expect(container.textContent).toContain("Account · General");
    expect(container.textContent).toContain("Computer · Bot computer");
    expect(container.textContent).toContain("Computer · Remote access");
    expect(container.textContent).toContain("Plan · Benefits");
    expect(container.textContent).toContain("Advanced · Labs");
    expect(container.textContent).not.toMatch(/[^A-Za-z ·]/);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
