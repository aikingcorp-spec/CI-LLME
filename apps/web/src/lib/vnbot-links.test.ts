import { expect, it } from "vitest";
import { VNBOT_CATALOG_URL, VNBOT_PRICING_URL } from "./vnbot-links";

it("preserves the public catalog and pricing destinations", () => {
  expect(VNBOT_CATALOG_URL).toBe("https://vnbot.run/kho-bot");
  expect(VNBOT_PRICING_URL).toBe("https://vnbot.run/pricing/");
});
