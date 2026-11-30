import { useLingui } from "@lingui/react/macro";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@rakazo/ui-web/components/ui/dropdown-menu";
import { ChevronDown, Globe } from "lucide-react";
import { useRef, useState } from "react";
import { getActiveUiLocale, setUiLocale } from "../lib/locale/i18n";
import type { UiLocale } from "../lib/locale/ui-locale";
import { PICKER_LOCALES, UI_LOCALE_LABELS } from "../lib/locale/ui-locale";

type SwitchLocale = (typeof PICKER_LOCALES)[number];

function isSwitchLocale(value: unknown): value is SwitchLocale {
  return (PICKER_LOCALES as readonly unknown[]).includes(value);
}

/** Same save path as Settings. The last click wins. */
export default function LanguageSwitchMenu({ className }: { className: string }) {
  const { t } = useLingui();
  const [locale, setLocale] = useState<UiLocale>(() => getActiveUiLocale());
  const [open, setOpen] = useState(true);
  const requestRef = useRef(0);
  const label = UI_LOCALE_LABELS[locale];

  function choose(next: UiLocale) {
    setOpen(false);
    if (next === locale) return;
    const requestId = ++requestRef.current;
    setLocale(next);
    void setUiLocale(next).then((activated) => {
      if (requestId !== requestRef.current) return;
      setLocale(activated);
    });
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        type="button"
        aria-label={t`Language: ${label}`}
        data-testid="language-switch"
        className={className}
      >
        <Globe aria-hidden="true" className="size-4 text-muted-foreground" />
        <span lang={locale}>{label}</span>
        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-auto min-w-[184px] rounded-xl border border-border bg-popover p-1 shadow-lg"
      >
        <DropdownMenuRadioGroup
          value={isSwitchLocale(locale) ? locale : undefined}
          onValueChange={(value: unknown) => {
            if (isSwitchLocale(value)) choose(value);
          }}
        >
          {PICKER_LOCALES.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              lang={option}
              // off-scale: 14px matches the 0.3.9 language menu.
              className="h-9 max-md:h-11 rounded-lg px-2.5 text-[14px] data-highlighted:bg-accent data-checked:font-medium [&_[data-slot=dropdown-menu-radio-item-indicator]_svg]:text-primary"
            >
              {UI_LOCALE_LABELS[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
