/**
 * External VNBot links shown in the UI. One place, so marketing can move a
 * form without a code search. `VITE_VNBOT_CONTACT_URL` overrides the default
 * at build time (for staging or a localized form).
 */
const DEFAULT_CONTACT_URL = "https://aikingx.com/lien-he/";

function httpsUrl(raw: string | undefined, fallback: string): string {
  const value = raw?.trim();
  if (!value) return fallback;
  try {
    return new URL(value).protocol === "https:" ? value : fallback;
  } catch {
    return fallback;
  }
}

/** The "Talk to Us" form behind "Get in touch" on the not-invited panel. */
export const VNBOT_CONTACT_URL = httpsUrl(
  import.meta.env.VITE_VNBOT_CONTACT_URL,
  DEFAULT_CONTACT_URL,
);

/** Where people ask to be approved. Shown only behind a "VNBot community" button. */
export const VNBOT_COMMUNITY_URL = httpsUrl(
  import.meta.env.VITE_VNBOT_COMMUNITY_URL,
  "https://zalo.me/g/qd14ki3pghxb5u3enjxh",
);

export const VNBOT_DOCS_URL = "https://vnbot.run/help/";
export const VNBOT_SUPPORT_URL = "https://vnbot.run/support/";
export const VNBOT_DOWNLOAD_URL = httpsUrl(
  import.meta.env.VITE_DOWNLOAD_URL,
  "https://vnbot.run/#tai-ve",
);
export const VNBOT_DOWNLOAD_EN_URL = httpsUrl(
  import.meta.env.VITE_DOWNLOAD_URL ?? import.meta.env.VITE_DOWNLOAD_EN_URL,
  "https://vnbot.run/en/#tai-ve",
);

export function vnbotDownloadUrl(locale?: string): string {
  return !locale || locale.toLowerCase().startsWith("vi")
    ? VNBOT_DOWNLOAD_URL
    : VNBOT_DOWNLOAD_EN_URL;
}

export const VNBOT_TERMS_URL = "https://vnbot.run/dieu-khoan";
export const VNBOT_PRIVACY_URL = "https://vnbot.run/quyen-rieng-tu";

export const VNBOT_CATALOG_URL = "https://vnbot.run/kho-bot";

export const VNBOT_PRICING_URL = "https://vnbot.run/pricing/";
