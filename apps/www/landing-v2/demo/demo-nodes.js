import { el } from "./demo-dom.js";

const GHOST_BTN_SM =
  "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none hover:bg-accent hover:text-foreground h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-body-sm text-muted-foreground cursor-pointer";
const PRIMARY_BTN_SM =
  "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none bg-primary text-primary-foreground hover:bg-primary-hover h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-3 text-body-sm min-w-16 cursor-pointer";

export function wireCollapsible(node) {
  const root = node.querySelector("[data-testid='tool-activity']");
  const btn = node.querySelector("[data-slot='collapsible-trigger']");
  const content = node.querySelector("[data-slot='collapsible-content']");
  if (!root || !btn || !content) return;
  btn.addEventListener("click", () => {
    const open = root.hasAttribute("data-panel-open");
    if (open) {
      root.removeAttribute("data-panel-open");
      btn.setAttribute("aria-expanded", "false");
      content.style.display = "none";
    } else {
      root.setAttribute("data-panel-open", "");
      btn.setAttribute("aria-expanded", "true");
      content.style.display = "";
    }
  });
}

export function createDemoMessageNodes({ data, icon, renderAvatar }) {
  function buildBotMessageNode(step) {
    const bullets = step.bullets
      ? el(
          "ul",
          null,
          step.bullets.map((b) => el("li", { text: b })),
        )
      : null;
    return el(
      "div",
      { class: "group/message relative dm-pop" },
      el(
        "div",
        { class: "relative flex justify-start" },
        el(
          "div",
          {
            "data-testid": "message-bubble-frame",
            style: "max-width:min(90%,36rem)",
            class: "relative w-fit min-w-0",
          },
          el(
            "div",
            { class: "relative flex flex-col gap-2" },
            el(
              "div",
              { class: "relative flex w-fit max-w-full justify-start" },
              el(
                "div",
                {
                  "data-testid": "message-bot-bubble",
                  dir: "auto",
                  class: "max-w-full rounded-2xl bg-muted px-4 py-2.5 text-body text-foreground",
                },
                el("div", { class: "rk-chat-markdown" }, el("p", { text: step.text }), bullets),
              ),
            ),
          ),
        ),
      ),
    );
  }

  function buildUserMessageNode(step) {
    return el(
      "div",
      { class: "group/message relative dm-pop" },
      el(
        "div",
        { class: "relative flex justify-end" },
        el(
          "div",
          {
            "data-testid": "message-bubble-frame",
            style: "max-width:min(84%,36rem)",
            class: "relative w-fit min-w-0",
          },
          el(
            "div",
            { class: "relative flex flex-col gap-2 items-end" },
            el(
              "div",
              { class: "relative flex w-fit max-w-full justify-end" },
              el("div", {
                "data-testid": "message-user-bubble",
                dir: "auto",
                class:
                  "max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl px-4 py-2.5 text-body bg-chat-user text-chat-user-foreground",
                text: step.text,
              }),
            ),
          ),
        ),
      ),
    );
  }

  function buildExtMessageNode(step) {
    return el(
      "div",
      { class: "group/message relative dm-pop" },
      el(
        "div",
        { class: "relative flex justify-start" },
        el(
          "div",
          {
            "data-testid": "message-bubble-frame",
            style: "max-width:min(88%,36rem)",
            class: "relative w-fit min-w-0",
          },
          el("div", {
            class: "mb-1 text-body-sm font-semibold tracking-tight text-muted-foreground",
            text: step.who,
          }),
          el(
            "div",
            { class: "relative flex flex-col gap-2" },
            el(
              "div",
              { class: "relative flex w-fit max-w-full justify-start" },
              el("div", {
                dir: "auto",
                class:
                  "max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl bg-muted px-4 py-2.5 text-body text-foreground/90",
                text: step.text,
              }),
            ),
          ),
        ),
      ),
    );
  }

  function buildApprovedNode(label) {
    return el(
      "div",
      { class: "flex items-center gap-1.5 text-body-sm font-medium text-muted-foreground" },
      icon("check", { size: 14, sw: 2.2, cls: "text-success" }),
      el("span", { text: label }),
    );
  }

  function buildDraftCardNode(step, approved) {
    const footerChildren = approved
      ? [buildApprovedNode(step.approved)]
      : [
          el("button", { type: "button", class: GHOST_BTN_SM, tabIndex: -1, text: step.discard }),
          el("button", {
            type: "button",
            "data-draft-send": "",
            class: PRIMARY_BTN_SM,
            tabIndex: -1,
            text: step.send,
          }),
        ];

    return el(
      "div",
      { class: "group/message relative dm-pop" },
      el(
        "div",
        { class: "relative flex justify-start" },
        el(
          "div",
          {
            "data-testid": "message-bubble-frame",
            style: "max-width:min(96%,34rem)",
            class: "relative w-full min-w-0",
          },
          el(
            "div",
            {
              "data-testid": "outgoing-draft-card",
              class: "rounded-2xl bg-card w-full min-w-0 overflow-hidden border border-border",
            },
            el(
              "div",
              { class: "px-4 pt-3.5" },
              el(
                "div",
                { class: "flex items-center gap-2 text-body-sm text-muted-foreground" },
                icon("message-square", { size: 14, sw: 1.8, cls: "shrink-0" }),
                el("span", { text: step.source }),
              ),
              el(
                "div",
                { class: "mt-2.5 flex min-w-0 items-baseline gap-2.5 border-b border-border pb-2" },
                el("span", {
                  class: "shrink-0 text-body-sm text-muted-foreground",
                  text: step.toLabel,
                }),
                el("p", { class: "min-w-0 truncate text-body text-foreground", text: step.to }),
              ),
              el(
                "div",
                { class: "py-3" },
                el("p", {
                  class:
                    "whitespace-pre-wrap break-words text-body leading-relaxed text-foreground",
                  text: step.body,
                }),
              ),
            ),
            el(
              "div",
              {
                "data-draft-footer": "",
                class:
                  "flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/30 px-4 py-2.5",
              },
              footerChildren,
            ),
          ),
        ),
      ),
    );
  }

  function buildWorkingIndicatorNode(bot) {
    return el(
      "div",
      { role: "status", class: "flex min-h-9 min-w-0 items-center gap-2.5 px-1 dm-pop" },
      renderAvatar(bot, 26, { working: true, extraRootClass: "rakazo-group-avatar" }),
      el(
        "span",
        { dir: "auto", class: "block min-w-0 truncate text-body text-muted-foreground" },
        el("span", { class: "text-shimmer", text: data.working }),
      ),
    );
  }

  return {
    buildBotMessageNode,
    buildUserMessageNode,
    buildExtMessageNode,
    buildApprovedNode,
    buildDraftCardNode,
    buildWorkingIndicatorNode,
  };
}
