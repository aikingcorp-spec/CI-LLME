import { t } from "@lingui/core/macro";
import { sameTimeZone, timeZonePlace } from "@rakazo/core";

/** Timezones to offer in pickers: the runtime's IANA list, always including `current`. */
export function timezoneOptions(current?: string | null): string[] {
  const zones = new Set<string>(
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [],
  );
  zones.add("UTC");
  if (current) zones.add(current);
  return [...zones].sort((a, b) => a.localeCompare(b));
}

/** A zone as people say it: "Ho Chi Minh time" for an IANA id, and Vietnam's under either name. */
export function timeZoneLabel(zone: string): string {
  if (sameTimeZone(zone, "Asia/Ho_Chi_Minh")) return t`Vietnam time`;
  const place = timeZonePlace(zone);
  return t`${place} time`;
}
