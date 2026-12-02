import { useLingui } from "@lingui/react/macro";
import {
  Brain,
  Building2,
  CloudDownload,
  Cpu,
  CreditCard,
  FlaskConical,
  Gauge,
  Gift,
  History,
  KeyRound,
  MessageCircle,
  Monitor,
  Settings,
  ShieldCheck,
  Volume2,
  Wallet,
} from "lucide-react";
import type { ComponentType } from "react";
import type { SettingsSection } from "../shell/shell-overlay-url";

export type SettingsNavItem = {
  id: SettingsSection;
  label: string;
  group: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** One line under the page title, only where the name alone does not say what the page is for. */
  description?: string;
};

/** The settings sections this deployment offers, in nav order; a Space's own page opens from Spaces. */
export function useSettingsNavItems(available: {
  isMachineOwner?: boolean;
  organization?: boolean;
  connection?: boolean;
  activity?: boolean;
  messaging: boolean;
  wallet: boolean;
  computer: boolean;
  billing: boolean;
  updates: boolean;
  labs: boolean;
}): SettingsNavItem[] {
  const { t } = useLingui();
  const computerGroup = t({ message: "Computer", context: "settings navigation group" });
  const isOwner = available.isMachineOwner !== false;
  const showConnection = available.connection ?? isOwner;
  return [
    { id: "general", group: t`Account`, label: t`General`, icon: Settings },
    ...(available.activity
      ? [{ id: "activity" as const, group: t`Account`, label: t`Activity log`, icon: History }]
      : []),
    ...(available.organization
      ? [
          {
            id: "organization" as const,
            group: t`Account`,
            label: t`Organization`,
            icon: Building2,
          },
        ]
      : []),
    {
      id: "models",
      group: t`Bot`,
      label: t`Models`,
      icon: Cpu,
      description: t`Which LLMs your bots use.`,
    },
    {
      id: "voice",
      group: t`Bot`,
      label: t`Voice`,
      icon: Volume2,
      description: t`Calls, dictation, and replies read aloud.`,
    },
    {
      id: "memory",
      group: t`Bot`,
      label: t`Memory`,
      icon: Brain,
      description: t`What your bots remember between chats.`,
    },
    {
      id: "confirmations",
      group: t`Bot`,
      label: t`Approvals`,
      icon: ShieldCheck,
      description: t`When bots check with you before acting.`,
    },
    {
      id: "messaging",
      group: t`Bot`,
      label: t`Messaging`,
      icon: MessageCircle,
      description: t`Chat with your bots from other apps.`,
    },
    {
      id: "vault",
      group: t`Bot`,
      label: t`Vault`,
      icon: KeyRound,
      description: t`Logins and keys your bots can use.`,
    },
    ...(available.computer
      ? [
          {
            id: "computer" as const,
            group: computerGroup,
            label: t`Bot computer`,
            icon: Monitor,
            description: t`The computer your bots work on.`,
          },
        ]
      : []),
    ...(showConnection
      ? [
          {
            id: "connection" as const,
            group: computerGroup,
            label: t`Remote access`,
            icon: Monitor,
          },
        ]
      : []),
    ...(available.billing
      ? [{ id: "billing" as const, group: t`Plan`, label: t`Billing`, icon: CreditCard }]
      : []),
    { id: "benefits", group: t`Plan`, label: t`Benefits`, icon: Gift },
    { id: "usage", group: t`Plan`, label: t`Usage`, icon: Gauge },
    ...(available.wallet
      ? [
          {
            id: "wallet" as const,
            group: t`Plan`,
            label: t`Wallet`,
            icon: Wallet,
            description: t`Where your bots pay from.`,
          },
        ]
      : []),
    ...(isOwner
      ? [{ id: "updates" as const, group: t`Advanced`, label: t`Updates`, icon: CloudDownload }]
      : []),
    ...(available.labs
      ? [{ id: "labs" as const, group: t`Advanced`, label: t`Labs`, icon: FlaskConical }]
      : []),
  ];
}
