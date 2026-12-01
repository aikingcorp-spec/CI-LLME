import { Trans, useLingui } from "@lingui/react/macro";
import type { NavLink } from "@rakazo/contracts";
import {
  AppMarkStack,
  Badge,
  Button,
  buttonVariants,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@rakazo/ui-web";
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  Download,
  FolderOpen,
  Gauge,
  Link2,
  LogOut,
  Plug,
  ScrollText,
  Settings,
  Smartphone,
  SquareKanban,
  UserRound,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useSidebarUpdate } from "../../../components/DesktopUpdates";
import { IconTooltip } from "../../../components/IconTooltip";
import { VNBOT_DOCS_URL, VNBOT_DOWNLOAD_URL } from "../../../lib/vnbot-links";

type Props = {
  mini?: boolean;
  name: string;
  initials: string | null;
  image?: string | null;
  logos?: Array<{ name: string; logo?: string | null }>;
  email?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIntegrations: () => void;
  onSkills: () => void;
  onBoard: () => void;
  links?: NavLink[];
  onLink?: (link: NavLink) => void;
  onArtifacts: () => void;
  onSharedPages?: () => void;
  onSettings: () => void;
  /** How much of the member's allowance is used; displayed on the Usage row when available. */
  usage?: string | null;
  onUsage?: () => void;
  onSwitchHost?: () => void;
  /** Organizations the account belongs to; listed for switching only when there are several. */
  organizations?: Array<{ id: string; name: string }>;
  activeOrganizationId?: string | null;
  onSwitchOrganization?: (organizationId: string) => void;
  onLogOut: () => void;
  signingOut: boolean;
  logOutError: string | null;
};

// Marks are 24px wide, overlap by 2px, and need 2px for the outer ring.
export function sidebarMarkCount(availableWidth: number) {
  return Math.max(0, Math.min(3, Math.floor((availableWidth - 26) / 22) + 1));
}

export function SidebarFooter({
  mini = false,
  name,
  initials,
  image,
  logos = [],
  email,
  open,
  onOpenChange,
  onIntegrations,
  onSkills,
  onBoard,
  links = [],
  onLink,
  onArtifacts,
  onSharedPages,
  onSettings,
  usage,
  onUsage,
  onSwitchHost,
  organizations = [],
  activeOrganizationId,
  onSwitchOrganization,
  onLogOut,
  signingOut,
  logOutError,
}: Props) {
  const { t } = useLingui();
  const update = useSidebarUpdate();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [markCount, setMarkCount] = useState(3);
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const label = labelRef.current;
    if (!pill || !label || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const style = getComputedStyle(pill);
      const available =
        pill.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        label.scrollWidth -
        Number.parseFloat(style.columnGap);
      setMarkCount(sidebarMarkCount(available));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(pill);
    observer.observe(label);
    measure();
    return () => observer.disconnect();
  }, [mini]);
  return (
    <>
      <Button
        variant="ghost"
        aria-label={t`Bảng việc`}
        onClick={onBoard}
        className="mx-2 justify-start"
      >
        <SquareKanban />
        {!mini && (
          <>
            <Trans>Bảng việc</Trans>
            <Badge variant="secondary">
              <Trans>Thử nghiệm</Trans>
            </Badge>
          </>
        )}
      </Button>
      <div
        data-testid="sidebar-footer"
        className={`flex shrink-0 items-center bg-transparent ${mini ? "flex-col gap-2 px-1 py-2" : "gap-3 ps-5 pe-2.5 py-3"}`}
      >
        <Popover open={open} onOpenChange={onOpenChange}>
          <PopoverTrigger
            data-testid="user-menu-trigger"
            aria-label={t`Account menu for ${name}`}
            className="grid size-9.5 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-body font-semibold text-secondary-foreground outline-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {image && failedImage !== image ? (
              <img
                src={image}
                alt=""
                className="size-full object-cover"
                onError={() => setFailedImage(image)}
              />
            ) : initials ? (
              initials
            ) : (
              <UserRound size={18} aria-hidden="true" />
            )}
          </PopoverTrigger>
          {open ? (
            <PopoverContent
              side="top"
              sideOffset={8}
              align="start"
              className="max-h-(--available-height) w-[295px] max-w-[calc(100vw-69px)] gap-0 overflow-y-auto p-1 *:shrink-0 data-closed:animate-none"
            >
              <div
                data-testid="account-menu-header"
                className="mb-1 min-w-0 border-b border-border px-2.5 py-2.5"
              >
                <p className="truncate text-body font-medium">{name}</p>
                {email && email !== name ? (
                  <p className="truncate text-label text-muted-foreground">{email}</p>
                ) : null}
              </div>
              {organizations.length > 1 && onSwitchOrganization ? (
                <div className="mb-1 border-b border-border pb-1">
                  {organizations.map((organization) => {
                    const active = organization.id === activeOrganizationId;
                    return (
                      <Button
                        key={organization.id}
                        variant="ghost"
                        size="lg"
                        data-organization-id={organization.id}
                        aria-current={active ? "true" : undefined}
                        className="w-full justify-start gap-2.5 font-normal"
                        onClick={() => {
                          if (!active) onSwitchOrganization(organization.id);
                        }}
                      >
                        <Check
                          className={active ? "text-foreground" : "invisible"}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 truncate">{organization.name}</span>
                      </Button>
                    );
                  })}
                </div>
              ) : null}
              {mini ? (
                <Button
                  variant="ghost"
                  size="touch"
                  className="w-full justify-start gap-2.5 font-normal"
                  onClick={onIntegrations}
                >
                  <Plug className="text-muted-foreground" strokeWidth={1.75} />
                  <Trans>Connect apps</Trans>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={onSkills}
              >
                <ScrollText className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Skills</Trans>
              </Button>
              {usage ? (
                <Button
                  variant="ghost"
                  size="lg"
                  className="w-full justify-start gap-2.5 font-normal"
                  onClick={onUsage}
                >
                  <Gauge className="text-muted-foreground" strokeWidth={1.75} />
                  <Trans>Usage</Trans>
                  <span className="ms-auto text-body-sm tabular-nums text-muted-foreground">
                    {usage}
                  </span>
                </Button>
              ) : null}
              <a
                className={`${buttonVariants({ variant: "ghost" })} h-9 w-full justify-start gap-2.5 font-normal`}
                href={VNBOT_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
              >
                <Smartphone className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Get the mobile app</Trans>
              </a>
              <a
                className={`${buttonVariants({ variant: "ghost" })} h-9 w-full justify-start gap-2.5 font-normal`}
                href={VNBOT_DOCS_URL}
                target="_blank"
                rel="noreferrer"
              >
                <BookOpen className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Docs</Trans>
              </a>
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={onArtifacts}
              >
                <FolderOpen className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Artifacts</Trans>
              </Button>
              {onSharedPages ? (
                <Button
                  variant="ghost"
                  size="lg"
                  className="w-full justify-start gap-2.5 font-normal"
                  onClick={onSharedPages}
                >
                  <BookOpen className="text-muted-foreground" strokeWidth={1.75} />
                  <Trans>Pages shared with you</Trans>
                </Button>
              ) : null}
              {links.map((link) => (
                <Button
                  key={link.id}
                  variant="ghost"
                  size="lg"
                  className="w-full justify-start gap-2.5 font-normal"
                  onClick={() => onLink?.(link)}
                >
                  <Link2 className="text-muted-foreground" strokeWidth={1.75} />
                  {link.label}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                aria-label={t`Settings`}
                onClick={onSettings}
              >
                <Settings className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Settings</Trans>
              </Button>
              <div className="my-1 border-t border-border" />
              {onSwitchHost ? (
                <Button
                  variant="ghost"
                  data-testid="switch-host"
                  size="lg"
                  className="w-full justify-start gap-2.5 font-normal"
                  onClick={onSwitchHost}
                >
                  <ArrowLeftRight className="text-muted-foreground" strokeWidth={1.75} />
                  <Trans>Đổi máy chủ</Trans>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                disabled={signingOut}
                onClick={onLogOut}
              >
                <LogOut className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Log out</Trans>
              </Button>
              {logOutError ? (
                <p role="alert" className="px-2.5 pt-1 pb-2 text-body-sm text-destructive">
                  {logOutError}
                </p>
              ) : null}
            </PopoverContent>
          ) : null}
        </Popover>
        {!mini ? (
          <Button
            variant="outline"
            ref={pillRef}
            onClick={onIntegrations}
            size="lg"
            className="min-w-0 flex-1 justify-between"
          >
            <span ref={labelRef} className="flex min-w-0 items-center gap-2">
              <Plug className="text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">
                <Trans>Connect apps</Trans>
              </span>
            </span>
            <AppMarkStack
              marks={logos.slice(0, markCount)}
              ringClassName="ring-background group-hover/button:ring-accent"
            />
          </Button>
        ) : null}
        {update.available ? (
          <IconTooltip label={t`Install update`}>
            <Button
              size="icon-lg"
              className="rounded-full"
              aria-label={t`Install update`}
              disabled={update.busy}
              onClick={update.install}
            >
              <Download aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
      </div>
    </>
  );
}
