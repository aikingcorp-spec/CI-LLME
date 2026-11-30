import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { formatCron, humanizeToolName } from "@rakazo/core";
import { cronLabels, cronUnitLabel } from "@rakazo/i18n/cron";
import { builtinToolLabel, builtinToolNames } from "./builtin-tool-labels";
import { timeZoneLabel } from "./locale/local-timezone";

// The server writes these status lines in English (describeToolActivity in the adapters); the
// client shows them in the reader's language. Order matters: a specific prefix comes first.
type Line = readonly [pattern: RegExp, render: (...groups: string[]) => string];
const LINES: readonly Line[] = [
  [/^Running on your computer: (.*)$/su, (detail) => t`Running on your computer: ${detail}`],
  [/^Running: (.*)$/su, (detail) => t`Running: ${detail}`],
  [/^Rendering a chart$/u, () => t`Rendering a chart`],
  [/^Connecting MCP server: (.*)$/su, (detail) => t`Connecting MCP server: ${detail}`],
  [/^Removing MCP server: (.*)$/su, (detail) => t`Removing MCP server: ${detail}`],
  [/^Finding a tool$/u, () => t`Finding a tool`],
  [/^Finding a service: (.*)$/su, (detail) => t`Finding a service: ${detail}`],
  [/^Looking at the screen$/u, () => t`Looking at the screen`],
  [/^Looking at (.*)$/su, (detail) => t`Looking at ${detail}`],
  [/^Opening page: (.*)$/su, (detail) => t`Opening page: ${detail}`],
  [/^Reading the page kit reference$/u, () => t`Reading the page kit reference`],
  [/^Reading the page$/u, () => t`Reading the page`],
  [/^Reading page: (.*)$/su, (detail) => t`Reading page: ${detail}`],
  [/^Reading skill: (.*)$/su, (detail) => t`Reading skill: ${detail}`],
  [/^Reading (.+) from (.+)$/su, (file, name) => t`Reading ${file} from ${name}`],
  [/^Reading (.*)$/su, (detail) => t`Reading ${detail}`],
  [/^Writing the page code$/u, () => t`Writing the page code`],
  [/^Writing (.*)$/su, (detail) => t`Writing ${detail}`],
  [/^Listing (.*)$/su, (detail) => t`Listing ${detail}`],
  [/^Attaching (.*)$/su, (detail) => t`Attaching ${detail}`],
  [/^Opening (.*)$/su, (detail) => t`Opening ${detail}`],
  [/^Using the page$/u, () => t`Using the page`],
  [/^Operating the computer$/u, () => t`Operating the computer`],
  [/^Delegating to helper: (.*)$/su, (detail) => t`Delegating to helper: ${detail}`],
  [/^Creating space: (.*)$/su, (detail) => t`Creating space: ${detail}`],
  [/^Checking your bots$/u, () => t`Checking your bots`],
  [/^Creating group: (.*)$/su, (detail) => t`Creating group: ${detail}`],
  [/^Updating group: (.*)$/su, (detail) => t`Updating group: ${detail}`],
  [/^Organizing the sidebar$/u, () => t`Organizing the sidebar`],
  [/^Rewriting a bot's instructions$/u, () => t`Rewriting a bot's instructions`],
  [/^Setting a bot's model$/u, () => t`Setting a bot's model`],
  [/^Scheduling routine: (.*)$/su, (detail) => t`Scheduling routine: ${detail}`],
  [/^Saving a note to memory$/u, () => t`Saving a note to memory`],
  [/^Saving shared memory: (.*)$/su, (detail) => t`Saving shared memory: ${detail}`],
  [/^Deleting shared memory: (.*)$/su, (detail) => t`Deleting shared memory: ${detail}`],
  [/^Searching the web: (.*)$/su, (detail) => t`Searching the web: ${detail}`],
  [/^Creating skill: (.*)$/su, (detail) => t`Creating skill: ${detail}`],
  [/^Updating skill: (.*)$/su, (detail) => t`Updating skill: ${detail}`],
  [/^Deleting skill: (.*)$/su, (detail) => t`Deleting skill: ${detail}`],
  [/^Running tools$/u, () => t`Running tools`],
  [/^Using service: (.*)$/su, (detail) => t`Using service: ${detail}`],
  [/^Using ([^:\s]+): (.*)$/su, (server, tool) => t`Using ${server}: ${tool}`],
  [
    /^Using (\S+)$/u,
    (name) => {
      const tool = builtinToolLabel(name);
      return t`Using ${tool}`;
    },
  ],
  [/^Using (.+)$/su, (name) => t`Using ${name}`],
  [/^Using $/u, () => t`Using a tool`],
];

// The server trims each line, so a call whose detail is still empty arrives as "Reading" or
// "Searching the web:"; the trailing space it lost is restored before matching.
function render(line: string): string | undefined {
  for (const candidate of [line, `${line} `]) {
    for (const [pattern, render] of LINES) {
      const match = pattern.exec(candidate);
      if (match) return render(...match.slice(1)).trim();
    }
  }
  return undefined;
}

/** Whether the line is one the server writes, so it has a translated form. */
export function isToolActivityLine(line: string): boolean {
  return render(line) !== undefined;
}

/** The live tool status line in the reader's language; unknown text is shown as written. */
export function toolActivityLine(line: string): string {
  return render(line) ?? line;
}

// The approval card text the server writes (approval-ask.ts and fleet/vault/purchase summaries).
const REVIEW = /^Review before (.+)$/su;
const REVIEW_TOOL = /^([a-z][a-z0-9_]*) → (.+)$/su;
const ALLOW_ACTION = /^Allow (.+)\?$/su;
const ARCHIVE_BOT_NAMED = /^Archive bot \((.+)\)$/su;
const ACTION_WITH_TARGET = /^(.+?) → (.+)$/su;

function translateApprovalAction(raw: string): string {
  if (raw === "Archive bot") return builtinToolLabel("archive_bot");
  const archived = ARCHIVE_BOT_NAMED.exec(raw);
  if (archived?.[1]) return `${builtinToolLabel("archive_bot")} (${archived[1]})`;
  const rawTool = REVIEW_TOOL.exec(raw);
  if (rawTool?.[1] && rawTool[2]) return `${builtinToolLabel(rawTool[1])} → ${rawTool[2]}`;
  const targeted = ACTION_WITH_TARGET.exec(raw);
  if (targeted?.[1] && targeted[2]) {
    const id = builtinToolOfStepLabel(targeted[1]);
    return id ? `${builtinToolLabel(id)} → ${targeted[2]}` : raw;
  }
  const id = builtinToolOfStepLabel(raw);
  return id ? builtinToolLabel(id) : raw;
}

const APPROVAL_CARD_TITLES: readonly Line[] = [
  [/^Run on your computer\?$/u, () => t`Run on your computer?`],
  [/^Use an app on your computer\?$/u, () => t`Use an app on your computer?`],
  [/^Use (.+) on your computer\?$/su, (app) => t`Use ${app} on your computer?`],
  [/^Update instructions\?$/u, () => t`Update instructions?`],
  [/^Create space “(.+)”\?$/su, (name) => t`Create space “${name}”?`],
  [/^Approve connection with “(.+)”\?$/su, (name) => t`Approve connection with “${name}”?`],
  [/^Decline connection with “(.+)”\?$/su, (name) => t`Decline connection with “${name}”?`],
  [/^Change (.+)’s settings\?$/su, (name) => t`Change ${name}’s settings?`],
  [/^Pay on (.+)\?$/su, (site) => t`Pay on ${site}?`],
  [/^Complete a payment on this page\?$/u, () => t`Complete a payment on this page?`],
  [/^Update “(.+)”\?$/su, (name) => t`Update “${name}”?`],
  [/^Sign in to (.+) with (.+)\?$/su, (host, title) => t`Sign in to ${host} with ${title}?`],
  [/^Pay with (.+) on (.+)\?$/su, (title, host) => t`Pay with ${title} on ${host}?`],
  [/^Create group “(.+)”\?$/su, (name) => t`Create group “${name}”?`],
  [/^Update group “(.+)”\?$/su, (name) => t`Update group “${name}”?`],
  [/^Change the model of (.+)\?$/su, (name) => t`Change the model of ${name}?`],
  [/^Schedule “(.+)” for (.+)\?$/su, (name, bot) => t`Schedule “${name}” for ${bot}?`],
  [/^Replace the instructions of (.+)\?$/su, (name) => t`Replace the instructions of ${name}?`],
];

/** The approval card's question in the reader's language; other ask text is shown as written. */
export function askCardText(text: string): string {
  const trimmed = text.trim();
  const review = REVIEW.exec(trimmed);
  if (review?.[1]) {
    const action = translateApprovalAction(review[1]);
    return t`Review before ${action}`;
  }
  const allow = ALLOW_ACTION.exec(trimmed);
  if (allow?.[1]) {
    const action = translateApprovalAction(allow[1]);
    return t`Allow ${action}?`;
  }
  for (const [pattern, renderTitle] of APPROVAL_CARD_TITLES) {
    const match = pattern.exec(trimmed);
    if (match) return renderTitle(...match.slice(1));
  }
  return text;
}

const SPACE_ISOLATION_DETAIL =
  "Bots, groups, chats, files, memory, and integrations in this space stay separate from other spaces.";
const LOGIN_CODE_DETAIL = "This types the login's authenticator code.";

/**
 * The argument names the server writes on approval cards ("In chat: No"), in the reader's
 * language. A name not listed here, such as an app's own field, stays as written.
 */
function argumentName(name: string): string | undefined {
  switch (name) {
    case "Name":
      return t`Name`;
    case "Prompt":
      return t({ message: "Prompt", context: "approval card field" });
    case "Cron":
    case "Every":
    case "Every minutes":
      return t({ message: "Repeats", context: "approval card field" });
    case "Unit":
      return t({ message: "Unit", context: "approval card field" });
    case "Start at":
      return t({ message: "Starts", context: "approval card field" });
    case "Run at":
      return t({ message: "Runs at", context: "approval card field" });
    case "Delay minutes":
      return t({ message: "After (minutes)", context: "approval card field" });
    case "Delay seconds":
      return t({ message: "After (seconds)", context: "approval card field" });
    case "Timezone":
      return t`Time zone`;
    case "In chat":
      return t({ message: "Runs in this chat", context: "approval card field" });
    case "Active":
      return t({ message: "Turned on", context: "approval card field" });
    case "Title":
      return t`Title`;
    case "Description":
      return t`Description`;
    case "Message":
    case "Text":
    case "Body":
      return t({ message: "Content", context: "approval card field" });
    case "To":
    case "Recipient email":
      return t({ message: "To", context: "approval card field" });
    case "Subject":
      return t({ message: "Subject", context: "approval card field" });
    case "Query":
      return t({ message: "Search for", context: "approval card field" });
    case "Method":
      return t({ message: "Method", context: "approval card field" });
    default:
      return undefined;
  }
}

/** A field's value in the reader's language: yes or no, a schedule in words, a zone's place. */
function argumentValue(name: string, value: string): string {
  if (value === "Yes") return t`Yes`;
  if (value === "No") return t`No`;
  if (name === "Cron" && /^\S+( \S+){4}$/.test(value.trim()))
    return formatCron(value.trim(), cronLabels(i18n.locale || "en"));
  if (name === "Unit" && (value === "minutes" || value === "hours" || value === "days"))
    return cronUnitLabel(value);
  if (name === "Timezone" && value.includes("/")) return timeZoneLabel(value);
  return value;
}

const ARGUMENT_LINE = /^([A-Z][A-Za-z ]*): (.*)$/su;

/**
 * Translates known server-written approval detail lines; other detail stays verbatim. `fields`
 * also reads "Name: value" lines, which a command or instruction text must keep as written.
 */
export function askCardDetail(detail: string, { fields = false } = {}): string {
  return detail
    .split("\n")
    .map((line) => {
      if (line === SPACE_ISOLATION_DETAIL) {
        return t`Bots, groups, chats, files, memory, and integrations in this space stay separate from other spaces.`;
      }
      if (line === LOGIN_CODE_DETAIL) {
        return t`This types the login's authenticator code.`;
      }
      const field = fields ? ARGUMENT_LINE.exec(line) : null;
      const name = field?.[1] ? argumentName(field[1]) : undefined;
      if (field?.[1] && field[2] !== undefined && name)
        return `${name}: ${argumentValue(field[1], field[2])}`;
      return line;
    })
    .join("\n");
}

/** The built-in tool a recorded step label names; the label is the humanized tool name. */
export function builtinToolOfStepLabel(label: string): string | undefined {
  return builtinToolNames().find((candidate) => humanizeToolName(candidate) === label);
}

/** A built-in tool's step label is shown translated; a connector tool's stays as recorded. */
export function toolStepLabel(label: string): string {
  const name = builtinToolOfStepLabel(label);
  return name ? builtinToolLabel(name) : label;
}

/** Normal progress uses local labels; custom tool names stay in explicit details. */
export function usingKnownTool(toolId: string): string {
  if (!builtinToolNames().includes(toolId)) return t`Working…`;
  if (toolId === "shell" || toolId === "user_computer_shell") return t`Running a task`;
  if (toolId === "read_file") return t`Reading a file`;
  if (toolId === "write_file") return t`Writing a file`;
  if (toolId === "computer_observe") return t`Looking at the screen`;
  if (toolId === "computer_act") return t`Operating the computer`;
  const tool = builtinToolLabel(toolId);
  return t`Performing ${tool}`;
}

function compactStepTool(label: string): string | undefined {
  const id = builtinToolOfStepLabel(label);
  if (!id) return undefined;
  return id === "shell" || id === "user_computer_shell" ? t`Task` : builtinToolLabel(id);
}

export function usingRecordedStep(label: string): string {
  const id = builtinToolOfStepLabel(label);
  return id ? usingKnownTool(id) : t`Working…`;
}

export function finishedRecordedStep(label: string): string {
  const tool = compactStepTool(label);
  return tool ? t`Finished ${tool}` : t`Done`;
}

export function failedRecordedStep(label: string): string {
  const tool = compactStepTool(label);
  return tool ? t`Couldn't finish ${tool}` : t`Couldn't finish`;
}

export function stoppedRecordedStep(label: string): string {
  const tool = compactStepTool(label);
  return tool ? t`Stopped ${tool}` : t`Stopped`;
}
