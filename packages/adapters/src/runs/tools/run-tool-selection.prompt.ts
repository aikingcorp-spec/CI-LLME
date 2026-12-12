/** Model-facing reasons for a built-in tool this run was not offered, by why it was dropped. */
export function groupMessageBotUnavailableReason(handoffOffered: boolean): string {
  return handoffOffered
    ? "message_bot is not available in group threads. Use handoff_to_bot with the group_id and the member's bot_id instead."
    : "message_bot is not available in group threads.";
}

export function createdRunToolUnavailableReason(name: string): string {
  return `${name} is not available until the user says what this bot is for. Use ask_user.`;
}

export function backgroundRunToolUnavailableReason(name: string): string {
  return `${name} is not available in a background run. Report through ticket_comment instead.`;
}

export function disabledBuiltinToolUnavailableReason(name: string): string {
  return `${name} is turned off for this bot.`;
}

export function computerUnavailableToolReason(name: string): string {
  return `${name} requires a computer, and this bot cannot use one in this run.`;
}

/** These tools still work without a computer, but their usual next steps need one. */
export function descriptionWithoutComputer(name: string): string | undefined {
  switch (name) {
    case "request_secret":
      return 'Collect a credential in a masked field. Use credential to save a named API credential for this bot and user at its allowed origin, or connectionId for a one-use connector code. Use auth type "login" with the sign-in site and field labels to save a login for later. Respect the returned saved flag. Existing credentials are reused unless replace is true. Never ask for passwords or codes in chat. For interactive sign-in, use an available connector flow. Do not claim access to a user’s separate browser session.';
    case "generate_secret":
      return "Create a random password or key for this bot and user without revealing the value. Set rules only when the destination restricts characters. Existing credentials are never replaced.";
    case "purchase_status":
      return "Check the status of a purchase by id. Approval does not mean checkout is complete.";
  }
}
