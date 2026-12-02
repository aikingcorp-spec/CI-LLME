import { readFile } from "node:fs/promises";
import { CommerceConfigSchema } from "@rakazo/contracts/commerce";
import defaults from "./commerce-config.json" with { type: "json" };

export function commerceDemoEnabled() {
  return (
    process.env.COMMERCE_DEMO === "1" &&
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test")
  );
}

export async function readCommerceConfig(includeEnded = false) {
  const path = process.env.COMMERCE_CONFIG_PATH;
  const config = CommerceConfigSchema.parse(
    path ? JSON.parse(await readFile(path, "utf8")) : defaults,
  );
  const demo = commerceDemoEnabled();
  const visible = (item: { enabled: boolean; demo: boolean }) =>
    item.enabled && (!item.demo || demo);
  return {
    benefits: config.benefits.filter(visible),
    launchOffers: config.launchOffers.filter(
      (offer) =>
        demo &&
        offer.enabled &&
        offer.demo &&
        Date.parse(offer.startsAt) <= Date.now() &&
        (includeEnded || Date.now() < Date.parse(offer.endsAt)),
    ),
    referralMilestones: config.referralMilestones.filter(visible),
  };
}
