import { useLingui } from "@lingui/react/macro";
import { cn } from "@rakazo/ui-web/lib/utils";
import { ChevronDown, Globe } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { getActiveUiLocale } from "../lib/locale/i18n";
import { UI_LOCALE_LABELS } from "../lib/locale/ui-locale";
import { importChunk } from "../lib/platform/preload-recovery";

const loadMenu = () => importChunk(() => import("./LanguageSwitchMenu"));
const LanguageSwitchMenu = lazy(loadMenu);
const preloadMenu = () => void loadMenu().catch(() => undefined);

const triggerClass =
  // off-scale: 14px matches the 0.3.9 language switch.
  "app-no-drag inline-flex h-9 max-md:h-11 items-center gap-1.5 rounded-full border border-border bg-background ps-3 pe-2.5 text-[14px] font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Compact vi/en picker. A plain button, so it never submits a surrounding form. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { t } = useLingui();
  const [armed, setArmed] = useState(false);
  const locale = getActiveUiLocale();
  const label = UI_LOCALE_LABELS[locale];
  const classes = cn(triggerClass, className);

  const button = (
    <button
      type="button"
      aria-label={t`Language: ${label}`}
      data-testid="language-switch"
      className={classes}
      onPointerEnter={preloadMenu}
      onFocus={preloadMenu}
      onClick={() => setArmed(true)}
    >
      <Globe aria-hidden="true" className="size-4 text-muted-foreground" />
      <span lang={locale}>{label}</span>
      <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
    </button>
  );

  if (!armed) return button;
  return (
    <Suspense fallback={button}>
      <LanguageSwitchMenu className={classes} />
    </Suspense>
  );
}
