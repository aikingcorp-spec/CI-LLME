import { describe, expect, it } from "vitest";
import { resolveUiLocale } from "./ui-locale";

describe("resolveUiLocale", () => {
  it("prefers the saved choice over the environment", () => {
    expect(resolveUiLocale({ stored: "zh-TW", envDefault: "en" })).toBe("zh-TW");
  });

  it("prefers the environment over the Vietnamese default", () => {
    expect(resolveUiLocale({ envDefault: "pl-PL" })).toBe("pl");
  });

  it("defaults to Vietnamese", () => {
    expect(resolveUiLocale()).toBe("vi");
  });
});
