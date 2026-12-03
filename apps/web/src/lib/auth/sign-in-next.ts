import { machineDestination } from "../remote-frame";
export const MCP_OAUTH_CALLBACK_PATH = "/mcp/oauth/callback";
export const SLACK_INSTALL_CALLBACK_PATH = "/messaging/slack/callback";

// The shared Pages list or a single Page review.
const PAGE_REVIEW_PATH = /^\/review(?:\/[A-Za-z0-9_-]{1,200})?\/?$/;

// A Space invite link, or an organization invitation's Join page.
const INVITE_PATH = /^\/(invite|join)\/[A-Za-z0-9_-]{1,200}$/;
const REMOTE_JOIN_PATH = "/remote-join";

// A bot's chat, which a question sent to a chat app links to.
const BOT_CHAT_PATH = /^\/app\/[A-Za-z0-9_-]{1,200}$/;

// A shared bot snapshot link.
const BOT_SHARE_PATH = /^\/share\/bot\/[A-Za-z0-9_-]{1,200}$/;

const PLAN_DESTINATION = /^\/app\?plans&plan=(starter|team)&interval=(month|year)$/;

export function planDestination(params: URLSearchParams) {
  const plan = params.get("plan");
  const interval = params.get("interval") ?? "month";
  if ((plan !== "team" && plan !== "starter") || (interval !== "month" && interval !== "year"))
    return null;
  return "/app?plans&plan=" + plan + "&interval=" + interval;
}

export function catalogDestination(path: string) {
  return /^\/app\?templates=(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) ? path : null;
}

export function botShareDestination(value: string | null) {
  return value && BOT_SHARE_PATH.test(value) ? value : null;
}

/** The page sign-in or sign-up may return to; anything else is ignored, so `next` can't redirect off the app. */
export function signInNext(next: string | null): string | null {
  if (!next) return null;
  if (PLAN_DESTINATION.test(next) || catalogDestination(next) || machineDestination(next))
    return next;
  // A connector sign-in started on another device lands here signed out; finish it after sign-in.
  if (
    /^\/billing\/pay\/[A-Za-z0-9_-]{1,200}$/.test(next) ||
    next === "/app?settings=billing" ||
    next === "/integrations/setup" ||
    next === "/admin/plugins" ||
    next === "/admin/access" ||
    next === REMOTE_JOIN_PATH ||
    // The model-connection email opens the connect step.
    next === "/onboarding/model" ||
    // The agent-import email opens the import.
    next === "/app?import" ||
    next.startsWith(`${MCP_OAUTH_CALLBACK_PATH}?`) ||
    next.startsWith(`${SLACK_INSTALL_CALLBACK_PATH}?`) ||
    INVITE_PATH.test(next) ||
    BOT_CHAT_PATH.test(next) ||
    BOT_SHARE_PATH.test(next) ||
    PAGE_REVIEW_PATH.test(next)
  ) {
    return next;
  }
  return null;
}

/** Where a new account starts: an invite, bot share, or host handoff it came for, otherwise onboarding. */
export function newAccountDestination(next: string | null): string {
  if (
    next &&
    (PLAN_DESTINATION.test(next) ||
      catalogDestination(next) ||
      INVITE_PATH.test(next) ||
      BOT_SHARE_PATH.test(next) ||
      next === REMOTE_JOIN_PATH ||
      machineDestination(next))
  )
    return next;
  return "/onboarding";
}

/** Page opened after the host accepts a remote ticket. Anything else stays in the app. */
export function remoteEnterDestination(invite: string | undefined): string {
  if (!invite || !INVITE_PATH.test(`/invite/${invite}`)) return "/app";
  return `/invite/${invite}`;
}
