// @vitest-environment jsdom

import { cronFromPreset, defaultCronPreset } from "@rakazo/core";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RoutineSchedule } from "./RoutineSchedule";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: ReactNode }) => children,
  useLingui: () => ({
    i18n: { locale: "en" },
    t: (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
      "message" in parts ? parts.message : String.raw(parts, ...values),
  }),
}));

it.each([
  ["08:30", "30 8 * * *"],
  ["14:15", "15 14 * * *"],
])("sets %s in a daily schedule using the time control", async (time, cron) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    const preset = { ...defaultCronPreset(), freq: "Every day" as const, time: "9:00 AM" };
    await act(async () =>
      root.render(<RoutineSchedule value={preset} onChange={onChange} onRemove={vi.fn()} />),
    );
    const input = host.querySelector<HTMLInputElement>('input[type="time"]')!;
    expect(input.value).toBe("09:00");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, time);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledOnce();
    expect(cronFromPreset(onChange.mock.calls[0]?.[0])).toBe(cron);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
