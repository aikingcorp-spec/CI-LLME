import { AppLocaleSchema } from "@rakazo/contracts";
import { translate } from "./translate.js";

/** Languages with a reviewed reply line. Anything else is not turned into prompt text. */
export type ReplyLanguage = "vi" | "en";

/**
 * Map a stored account locale onto a reply language.
 * Missing or invalid storage is Vietnamese. A saved locale other than vi or en is left unset.
 */
export function replyLanguageForSavedLocale(raw: unknown): ReplyLanguage | undefined {
  const parsed = AppLocaleSchema.safeParse(raw);
  if (!parsed.success) return "vi";
  if (parsed.data === "vi" || parsed.data === "en") return parsed.data;
  return undefined;
}

/**
 * Locale for server-generated copy (cards, notices, follow-ups).
 * Missing or invalid storage defaults to Vietnamese ("vi"); any valid saved locale is kept as-is
 * so "vi" resolves Vietnamese catalogs and "en" (or a locale without a server catalog) reads the
 * English source text.
 */
export function serverCopyLocale(raw: unknown): string {
  const parsed = AppLocaleSchema.safeParse(raw);
  return parsed.success ? parsed.data : "vi";
}

/**
 * Translate a server-generated string for a saved account locale using the shared `translate`
 * catalog mechanism (same as transactional emails and desktop main-process copy).
 */
export function translateServerCopy(
  savedLocale: unknown,
  catalogs: Readonly<Record<string, Readonly<Record<string, string>>>>,
  message: string,
  values?: Record<string, string | number>,
): string {
  const locale = serverCopyLocale(savedLocale);
  return translate(catalogs[locale], message, values);
}
