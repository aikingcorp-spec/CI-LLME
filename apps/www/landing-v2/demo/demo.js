import { createDemoRenderers, el, renderMdLite } from "./demo-dom.js";
import { createDemoMessageNodes, wireCollapsible } from "./demo-nodes.js";

export function mountDemo(data) {
  const rootEl = document.getElementById("root");
  if (!rootEl) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { renderAvatar, icon, renderComputerScreen, renderRoutines } = createDemoRenderers(data);
  const {
    buildBotMessageNode,
    buildUserMessageNode,
    buildExtMessageNode,
    buildApprovedNode,
    buildDraftCardNode,
    buildWorkingIndicatorNode,
  } = createDemoMessageNodes({ data, icon, renderAvatar });

  // Theme sync with parent landing page + system preference.
  function applyTheme(explicit) {
    const dark =
      explicit === "dark" ||
      (explicit !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const next = dark ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
  }
  const mqDark = window.matchMedia("(prefers-color-scheme: dark)");
  try {
    applyTheme(localStorage.getItem("vnbot-theme"));
  } catch {
    applyTheme(null);
  }
  mqDark.addEventListener("change", () => {
    try {
      const saved = localStorage.getItem("vnbot-theme");
      if (saved !== "light" && saved !== "dark") applyTheme(null);
    } catch {
      applyTheme(null);
    }
  });

  // Real VNBot 0.6.0 shell markup using exact compiled classes from apps/web.
  const ICON_BTN_SM =
    "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding text-body font-medium whitespace-nowrap transition-all outline-none select-none hover:bg-accent hover:text-foreground size-7 rounded-[min(var(--radius-md),12px)] app-no-drag text-muted-foreground";
  const HEADER_PILL =
    "group/button inline-flex shrink-0 items-center justify-center border bg-clip-padding text-body font-medium whitespace-nowrap transition-all outline-none select-none border-border bg-muted/90 text-foreground/75 backdrop-blur hover:bg-accent rounded-full app-no-drag";
  const GHOST_BTN_SM =
    "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none hover:bg-accent hover:text-foreground h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-body-sm text-muted-foreground cursor-pointer";
  const PRIMARY_BTN_SM =
    "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none bg-primary text-primary-foreground hover:bg-primary-hover h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-3 text-body-sm min-w-16 cursor-pointer";

  const BOT_GROUPS = [
    { key: "pinned", label: data.sections.pinned, first: true, bots: ["cskh"] },
    { key: "content", label: data.sections.content, first: false, bots: ["post", "report"] },
    { key: "sales", label: data.sections.sales, first: false, bots: ["sales"] },
  ];

  function renderSidebarRow(botKey, activeKey, isWorking) {
    const bot = data.bots[botKey];
    const active = botKey === activeKey;
    const workingNow = active && isWorking;
    const btnCls = active
      ? "select-none flex items-center w-full gap-3 rounded-xl px-2.5 py-[10px] text-start bg-sidebar-accent cursor-pointer"
      : "select-none flex items-center w-full gap-3 rounded-xl px-2.5 py-[10px] text-start group-hover/row:bg-accent cursor-pointer";
    const previewNode = workingNow
      ? el("div", {
          dir: "auto",
          class: "mt-1 truncate text-label font-semibold text-status-working",
          text: data.working,
        })
      : el("div", {
          dir: "auto",
          "data-roster-preview": "true",
          class: "mt-1 truncate text-label text-muted-foreground",
          text: bot.preview,
        });

    const btn = el(
      "button",
      {
        type: "button",
        "data-roster-bot-id": botKey,
        "aria-current": active ? "page" : null,
        class: btnCls,
      },
      renderAvatar(bot, 38, { working: workingNow }),
      el(
        "div",
        { class: "min-w-0 flex-1" },
        el(
          "div",
          { class: "flex items-center justify-between gap-1.5" },
          el(
            "div",
            { class: "flex min-w-0 items-center gap-1.5 overflow-hidden" },
            el("span", {
              dir: "auto",
              "data-roster-bot-name": "",
              class: "max-w-full shrink-0 truncate text-body-sm text-foreground font-medium",
              text: bot.name,
            }),
          ),
          el(
            "div",
            { class: "flex shrink-0 items-center gap-1.5" },
            el("span", {
              "data-roster-time": "",
              class: "text-label text-faint-foreground tabular-nums",
              text: bot.time,
            }),
          ),
        ),
        previewNode,
      ),
    );
    btn.addEventListener("click", () => {
      const idx = data.scenes.findIndex((scene) => scene.bot === botKey);
      if (idx >= 0) {
        play(idx);
        notifyParent(idx);
      }
    });
    return el("div", { class: "group/row relative", style: "opacity:1" }, btn);
  }

  // Build static shell scaffold via safe DOM nodes
  const rosterEl = el("div", {
    "data-roster": "",
    class:
      "rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2.5",
  });
  const headerAvatarEl = el("span", { "data-header-avatar": "" });
  const headerNameEl = el("span", {
    "data-header-name": "",
    class: "block truncate text-body font-medium text-foreground",
    dir: "auto",
  });
  const transcriptEl = el("div", {
    "data-testid": "transcript",
    "data-transcript": "",
    style: "padding-top:62px",
    class:
      "rk-scroll isolate flex min-h-0 flex-1 flex-col gap-2.5 overflow-x-hidden overflow-y-auto pb-8 px-4",
  });
  const placeholderEl = el("span", {
    "data-composer-placeholder": "",
    class: "truncate px-0.5 text-body text-muted-foreground",
  });
  const sendBtnEl = el(
    "span",
    {
      "data-send-btn": "",
      class:
        "inline-flex items-center justify-center size-8 shrink-0 rounded-full bg-chat-user text-chat-user-foreground",
    },
    icon("arrow-up", { size: 15, sw: 2.2 }),
  );
  const panelAvatarEl = el("div", { "data-panel-avatar": "" });
  const panelNameEl = el("div", {
    "data-panel-name": "",
    class: "mt-2 text-heading2 font-semibold text-foreground",
  });
  const panelRoleEl = el("div", {
    "data-panel-role": "",
    class: "text-body-sm text-muted-foreground",
  });
  const panelComputerEl = el("div", { "data-panel-computer": "" });
  const panelRoutinesEl = el("div", { "data-panel-routines": "" });
  const dialogLayerEl = el("div", { "data-dialog-layer": "", class: "hidden" });

  const shellRoot = el(
    "div",
    {
      "data-slot": "sidebar-wrapper",
      "data-testid": "shell-root",
      style: "--sidebar-width:252px;--sidebar-width-icon:252px",
      class:
        "group/sidebar-wrapper w-full relative flex h-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground/90",
    },
    el(
      "div",
      {
        class: "group peer hidden shrink-0 text-sidebar-foreground md:block",
        "data-state": "expanded",
        "data-variant": "sidebar",
        "data-side": "left",
        "data-slot": "sidebar",
      },
      el("div", {
        "data-slot": "sidebar-gap",
        class: "relative w-(--sidebar-width) bg-transparent",
      }),
      el(
        "aside",
        {
          "data-slot": "sidebar-container",
          "data-side": "left",
          "data-testid": "bots-sidebar",
          "data-bots-sidebar-density": "comfortable",
          "data-collapsed": "false",
          class:
            "fixed inset-y-0 left-0 z-10 hidden w-(--sidebar-width) md:flex border-r h-full overflow-hidden border-sidebar-border",
        },
        el(
          "div",
          {
            "data-sidebar": "sidebar",
            "data-slot": "sidebar-inner",
            class: "flex size-full flex-col bg-sidebar",
          },
          el(
            "div",
            { class: "app-drag flex items-center justify-between px-4 pb-2.5 pt-3.5" },
            el(
              "span",
              { class: "flex items-center gap-2 text-body font-semibold text-sidebar-foreground" },
              el("img", {
                src: "/brand/wordmark-light.svg",
                alt: "VNBot",
                class: "dm-light h-4 w-auto",
              }),
              el("img", {
                src: "/brand/wordmark-dark.svg",
                alt: "VNBot",
                class: "dm-dark h-4 w-auto",
              }),
            ),
            el(
              "div",
              { class: "relative flex items-center gap-0.5" },
              el(
                "span",
                { class: ICON_BTN_SM, "aria-hidden": "true" },
                icon("search", { size: 15, sw: 1.8 }),
              ),
              el(
                "span",
                { class: ICON_BTN_SM, "aria-hidden": "true" },
                icon("bell", { size: 15, sw: 1.8 }),
              ),
              el(
                "span",
                { class: ICON_BTN_SM, "aria-hidden": "true" },
                icon("panel-left-close", { size: 15, sw: 1.8 }),
              ),
              el(
                "span",
                { class: ICON_BTN_SM, "aria-hidden": "true" },
                icon("plus", { size: 15, sw: 1.8 }),
              ),
            ),
          ),
          rosterEl,
        ),
      ),
    ),
    el(
      "main",
      {
        "data-space-switch": "main",
        class: "relative isolate flex min-w-0 flex-1 flex-col bg-background",
      },
      el(
        "div",
        { class: "relative flex min-h-0 flex-1 flex-col" },
        el("div", {
          "aria-hidden": "true",
          "data-testid": "chat-top-fade",
          class: "chat-top-fade pointer-events-none absolute inset-x-0 top-0 z-[5]",
        }),
        el(
          "div",
          {
            "data-testid": "chat-header",
            class:
              "pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-4 py-3 [&_button]:pointer-events-auto",
          },
          el(
            "div",
            { class: "flex items-center" },
            el(
              "span",
              { class: `${HEADER_PILL} size-8 md:hidden`, "aria-hidden": "true" },
              icon("panel-left-close", { size: 15, sw: 1.7 }),
            ),
          ),
          el(
            "button",
            {
              type: "button",
              "data-testid": "bot-settings-trigger",
              class: `${HEADER_PILL} h-auto min-w-0 gap-2 py-1 ps-1 pe-3.5`,
            },
            headerAvatarEl,
            el("span", { class: "min-w-0" }, headerNameEl),
          ),
          el(
            "div",
            { class: "flex items-center justify-self-end gap-2" },
            el(
              "span",
              { class: `${HEADER_PILL} size-8`, "aria-hidden": "true" },
              icon("phone", { size: 15, sw: 1.65 }),
            ),
          ),
        ),
        el("div", { class: "relative flex min-h-0 flex-1" }, transcriptEl),
      ),
      el(
        "div",
        { class: "pointer-events-none relative z-30 -mt-4" },
        el(
          "fieldset",
          {
            "aria-label": "Message composer",
            class:
              "@container/composer relative z-30 m-0 min-w-0 border-0 px-4 pb-3 pt-0 [&>*]:pointer-events-auto pointer-events-none",
          },
          el(
            "div",
            {
              "data-testid": "composer-bar",
              "data-expanded": "false",
              class:
                "grid grid-cols-[auto_minmax(6rem,1fr)_minmax(0,auto)] content-end items-center rounded-[26px] border border-border pe-2.5 ps-3 bg-background dark:bg-card gap-x-3 py-2",
            },
            el(
              "span",
              {
                "aria-hidden": "true",
                class:
                  "inline-flex items-center justify-center size-8 col-start-1 shrink-0 rounded-full border border-border bg-muted text-muted-foreground",
              },
              icon("plus", { size: 15, sw: 2 }),
            ),
            el(
              "div",
              { "data-testid": "composer-field", class: "flex min-w-0 items-center col-start-2" },
              placeholderEl,
            ),
            el(
              "div",
              { class: "col-start-3 flex min-w-0 items-center gap-1.5 justify-self-end" },
              el(
                "span",
                {
                  class:
                    "flex h-8 min-w-0 items-center gap-1 rounded-full px-2 text-body-sm text-muted-foreground",
                },
                el("span", {
                  class: "truncate text-foreground @max-xs/composer:hidden",
                  text: data.modelLabel,
                }),
                icon("chevron-down", {
                  size: 14,
                  sw: 1.8,
                  cls: "shrink-0 @max-xs/composer:hidden",
                }),
              ),
              sendBtnEl,
            ),
          ),
        ),
      ),
    ),
    el(
      "aside",
      {
        tabIndex: -1,
        "data-testid": "side-panel",
        "data-panel": "settings",
        class:
          "demo-side-panel relative z-20 min-h-0 shrink-0 flex-col overflow-hidden bg-background border-s border-sidebar-border",
      },
      el(
        "div",
        { class: "rk-scroll h-full w-full overflow-y-auto px-4 pt-3 pb-4" },
        el(
          "div",
          { class: "mb-2 flex items-center justify-end gap-1" },
          el(
            "span",
            { class: ICON_BTN_SM, "aria-hidden": "true" },
            icon("more-horizontal", { size: 16, sw: 1.75 }),
          ),
          el(
            "span",
            { class: ICON_BTN_SM, "aria-hidden": "true" },
            icon("x", { size: 16, sw: 1.75 }),
          ),
        ),
        el(
          "div",
          {
            "data-testid": "bot-profile-header",
            class: "flex flex-col items-center pb-4 text-center",
          },
          panelAvatarEl,
          panelNameEl,
          panelRoleEl,
        ),
        el(
          "div",
          { class: "space-y-5" },
          el(
            "section",
            null,
            el("h3", {
              "data-slot": "section-heading",
              class:
                "font-medium text-label text-muted-foreground mb-2 flex min-h-6 items-center justify-between",
              text: data.computerHeading,
            }),
            panelComputerEl,
          ),
          el(
            "section",
            null,
            el(
              "h3",
              {
                "data-slot": "section-heading",
                class:
                  "font-medium text-label text-muted-foreground mb-1.5 flex min-h-6 items-center justify-between",
              },
              el("span", { text: data.routinesHeading }),
              el(
                "span",
                {
                  class:
                    "inline-flex items-center justify-center size-6 rounded-[min(var(--radius-md),10px)] text-muted-foreground",
                  "aria-hidden": "true",
                },
                icon("plus", { size: 14, sw: 1.8 }),
              ),
            ),
            panelRoutinesEl,
          ),
        ),
      ),
    ),
    dialogLayerEl,
  );
  rootEl.replaceChildren(shellRoot);

  let runId = 0;
  let currentIndex = 0;
  let paused = false;
  let pendingAdvance = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, reduced ? 0 : ms));
  const scrollBottom = () => {
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  };

  function renderSidebar(activeBotKey, isWorking) {
    const groups = BOT_GROUPS.map((g) => {
      const gear = g.first
        ? el(
            "span",
            {
              "aria-hidden": "true",
              class:
                "col-start-1 row-start-1 self-center justify-self-end text-muted-foreground/70 me-7 inline-flex items-center justify-center size-6",
            },
            icon("settings", { size: 13, sw: 1.8 }),
          )
        : null;
      const pad = g.first ? " pe-7" : "";
      const rows = g.bots.map((k) => renderSidebarRow(k, activeBotKey, isWorking));
      return el(
        "div",
        { "data-slot": "collapsible", "data-open": "", class: "flex flex-col gap-0.5" },
        el(
          "div",
          { role: "group", class: "group/header mt-1.5 grid rounded-lg" },
          el(
            "div",
            {
              class:
                "select-none col-start-1 row-start-1 flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-start text-body-sm text-muted-foreground",
            },
            el(
              "span",
              { class: `flex min-w-0 items-center gap-1.5 truncate${pad}` },
              el("span", { class: "truncate", text: g.label }),
            ),
            el(
              "span",
              {
                "aria-hidden": "true",
                class: "grid shrink-0 place-items-center text-muted-foreground/60",
              },
              icon("chevron-down", { size: 13, sw: 1.8 }),
            ),
          ),
          gear,
        ),
        el("div", { class: "flex flex-col gap-0.5" }, rows),
      );
    });
    rosterEl.replaceChildren(...groups);
  }

  function applyBotChrome(scene, isWorking) {
    const bot = data.bots[scene.bot];
    renderSidebar(scene.bot, isWorking);
    headerAvatarEl.replaceChildren(renderAvatar(bot, 24, { working: isWorking }));
    headerNameEl.textContent = bot.name;
    placeholderEl.textContent = `${data.composer} ${bot.name}`;
    transcriptEl.style.setProperty("--chat-user", bot.bubbleBg);
    transcriptEl.style.setProperty("--chat-user-foreground", bot.bubbleFg);
    sendBtnEl.style.setProperty("--chat-user", bot.bubbleBg);
    sendBtnEl.style.setProperty("--chat-user-foreground", bot.bubbleFg);

    panelAvatarEl.replaceChildren(renderAvatar(bot, 60, { working: isWorking }));
    panelNameEl.textContent = bot.name;
    panelRoleEl.textContent = bot.role;
    panelComputerEl.replaceChildren(renderComputerScreen(scene, bot));
    panelRoutinesEl.replaceChildren(renderRoutines(bot));
  }

  function appendNode(parent, node) {
    parent.append(node);
    scrollBottom();
    return node;
  }

  function buildToolsNode(items, live, doneCount, duration) {
    const labelText = live ? data.working : data.done;
    const subText = live ? `${items.length} ${data.toolsCount}` : duration;
    const triggerTone = live ? "text-foreground/75" : "text-muted-foreground";
    const rows = items
      .map((item, idx) => {
        if (idx < doneCount) {
          return el(
            "div",
            { class: "flex min-w-0 items-center gap-2 leading-5" },
            el("span", { class: "text-label text-success", text: "✓" }),
            el("span", {
              class: "min-w-0 flex-1 truncate text-body-sm text-muted-foreground",
              text: item,
            }),
          );
        }
        if (idx === doneCount && live) {
          return el(
            "div",
            { class: "flex min-w-0 items-center gap-2 leading-5" },
            el("span", {
              class:
                "text-label text-warning motion-safe:animate-[rkPulse_1.2s_ease-in-out_infinite]",
              text: "◷",
            }),
            el("span", {
              class: "min-w-0 flex-1 truncate text-body-sm text-foreground",
              text: item,
            }),
          );
        }
        return null;
      })
      .filter(Boolean);

    return el(
      "div",
      { class: "flex justify-start dm-pop", dir: "ltr", "data-testid": "tool-activity-line" },
      el(
        "div",
        { class: "max-w-full min-w-0 ps-1" },
        el(
          "div",
          {
            "data-slot": "collapsible",
            "data-testid": "tool-activity",
            "data-open": "",
            "data-panel-open": "",
            class: "group",
          },
          el(
            "button",
            {
              type: "button",
              "data-slot": "collapsible-trigger",
              "data-panel-open": "",
              "aria-expanded": "true",
              class: `flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-md py-0.5 pe-1.5 text-body-sm font-medium outline-none hover:text-foreground/75 ${triggerTone}`,
            },
            icon("chevron-right", {
              size: 14,
              sw: 1.8,
              cls: "transition-transform duration-150 group-data-panel-open:rotate-90",
            }),
            el(
              "span",
              { class: "flex items-center gap-2" },
              el("span", { text: labelText }),
              el("span", { text: subText }),
            ),
          ),
          el(
            "div",
            { "data-slot": "collapsible-content", "data-open": "", class: "min-h-0" },
            el(
              "div",
              { class: "ms-[7px] mt-0.5 border-s border-border ps-3" },
              el("div", { class: "space-y-0.5", "data-testid": "tool-rows" }, rows),
            ),
          ),
        ),
      ),
    );
  }

  function showCatalogDialog() {
    const cat = data.catalog;
    const pills = cat.categories.map((label, i) => {
      const cls =
        i === 0
          ? "inline-flex shrink-0 items-center justify-center rounded-[min(var(--radius-md),12px)] bg-secondary text-secondary-foreground h-7 px-2.5 text-body-sm font-medium"
          : "inline-flex shrink-0 items-center justify-center rounded-[min(var(--radius-md),12px)] text-muted-foreground hover:bg-accent hover:text-foreground h-7 px-2.5 text-body-sm font-medium";
      return el("span", { class: cls, text: label });
    });

    const cards = cat.items.map((item, i) =>
      el(
        "button",
        {
          type: "button",
          "data-template-card": i,
          tabIndex: -1,
          class:
            "flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-border/70 p-3 text-start transition-all hover:bg-accent/60",
        },
        el(
          "span",
          { class: "flex min-w-0 items-center gap-2.5" },
          el("img", { class: "h-9 w-9 shrink-0", src: item.avatar, alt: "" }),
          el(
            "span",
            { class: "min-w-0 flex-1" },
            el("span", {
              class: "block truncate text-body font-medium text-foreground",
              text: item.name,
            }),
            el("span", {
              class: "line-clamp-2 text-body-sm text-muted-foreground",
              text: item.text,
            }),
          ),
        ),
        el(
          "span",
          {
            class:
              "dm-sample block h-20 overflow-hidden rounded-xl border border-border/60 bg-background px-3 py-2 text-body-sm mask-b-from-60%",
          },
          renderMdLite(item.sample),
        ),
      ),
    );

    dialogLayerEl.className = "fixed inset-0 z-50 flex items-center justify-center p-4";
    dialogLayerEl.replaceChildren(
      el("div", { class: "fixed inset-0 bg-overlay backdrop-blur" }),
      el(
        "div",
        {
          role: "dialog",
          "data-slot": "dialog-content",
          "data-testid": "bot-templates-dialog",
          style: "max-width:660px",
          class:
            "relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-card text-body text-foreground ring-1 ring-foreground/10 shadow-xl dm-pop",
        },
        el(
          "div",
          {
            "data-slot": "dialog-header",
            class: "flex flex-row items-center justify-between px-6 pt-5 pb-3",
          },
          el("h2", {
            "data-slot": "dialog-title",
            class: "font-medium text-heading2 text-foreground",
            text: cat.title,
          }),
          el(
            "span",
            { class: ICON_BTN_SM, "aria-hidden": "true" },
            icon("x", { size: 16, sw: 1.8 }),
          ),
        ),
        el(
          "div",
          { class: "min-h-0 flex-1 overflow-y-auto px-6 pb-5" },
          el("div", { class: "mb-3 flex flex-wrap gap-1.5" }, pills),
          cat.soon
            ? el("p", { class: "mb-3 text-body-sm text-muted-foreground", text: cat.soon })
            : null,
          el("div", { class: "grid grid-cols-1 gap-2.5 sm:grid-cols-2" }, cards),
        ),
      ),
    );
  }

  function hideCatalogDialog() {
    dialogLayerEl.className = "hidden";
    dialogLayerEl.replaceChildren();
  }

  function notifyParent(index) {
    try {
      window.parent.postMessage({ type: "vnbot-demo-active", index }, window.location.origin);
    } catch {}
  }

  async function play(index) {
    const id = ++runId;
    currentIndex = index;
    const scene = data.scenes[index];
    const bot = data.bots[scene.bot];

    hideCatalogDialog();
    transcriptEl.replaceChildren(
      el("h3", {
        "data-testid": "time-separator",
        class: "mt-1 select-none text-center text-label font-normal text-muted-foreground",
        text: data.today,
      }),
    );
    applyBotChrome(scene, false);

    if (scene.catalog && !reduced) {
      showCatalogDialog();
      await sleep(1100);
      if (id !== runId) return;
      const firstCard = dialogLayerEl.querySelector(
        `[data-template-card="${data.catalog.highlightIndex ?? 0}"]`,
      );
      if (firstCard) {
        firstCard.classList.add("ring-2", "ring-primary", "bg-accent/60");
      }
      await sleep(750);
      if (id !== runId) return;
      hideCatalogDialog();
    }

    for (const step of scene.steps) {
      if (id !== runId) return;

      if (step.from === "ext") {
        appendNode(transcriptEl, buildExtMessageNode(step));
        await sleep(550);
        continue;
      }

      if (step.from === "me") {
        appendNode(transcriptEl, buildUserMessageNode(step));
        await sleep(550);
        continue;
      }

      if (step.from === "tools") {
        if (reduced) {
          const node = appendNode(
            transcriptEl,
            buildToolsNode(step.items, false, step.items.length, step.duration),
          );
          wireCollapsible(node);
          continue;
        }
        applyBotChrome(scene, true);
        let node = appendNode(transcriptEl, buildToolsNode(step.items, true, 0, step.duration));
        for (let i = 0; i < step.items.length; i++) {
          await sleep(520);
          if (id !== runId) return;
          const replacement = buildToolsNode(
            step.items,
            i + 1 < step.items.length,
            i + 1,
            step.duration,
          );
          replacement.classList.remove("dm-pop");
          node.replaceWith(replacement);
          node = replacement;
          scrollBottom();
        }
        wireCollapsible(node);
        await sleep(220);
        continue;
      }

      if (step.from === "bot") {
        if (!reduced) {
          applyBotChrome(scene, true);
          const indicator = appendNode(transcriptEl, buildWorkingIndicatorNode(bot));
          await sleep(650);
          if (id !== runId) return;
          indicator.remove();
        }
        applyBotChrome(scene, false);
        appendNode(transcriptEl, buildBotMessageNode(step));
        await sleep(450);
        continue;
      }

      if (step.from === "draft") {
        const card = appendNode(transcriptEl, buildDraftCardNode(step, reduced));
        if (!reduced) {
          await sleep(1050);
          if (id !== runId) return;
          const sendBtn = card.querySelector("[data-draft-send]");
          if (sendBtn) sendBtn.style.transform = "scale(0.95)";
          await sleep(180);
          if (id !== runId) return;
          const footer = card.querySelector("[data-draft-footer]");
          if (footer) {
            footer.replaceChildren(buildApprovedNode(step.approved));
          }
          await sleep(280);
          if (id !== runId) return;
        }
        if (step.afterTool) {
          appendNode(
            transcriptEl,
            el(
              "div",
              { class: "flex justify-start dm-pop ps-1" },
              el(
                "div",
                { class: "flex min-w-0 items-center gap-2 leading-5" },
                el("span", { class: "text-label text-success", text: "✓" }),
                el("span", {
                  class: "min-w-0 truncate text-body-sm text-muted-foreground",
                  text: step.afterTool,
                }),
              ),
            ),
          );
        }
      }
    }

    applyBotChrome(scene, false);
    if (reduced) return;

    await sleep(4600);
    if (id !== runId) return;
    if (paused) {
      pendingAdvance = true;
    } else {
      const next = (index + 1) % data.scenes.length;
      notifyParent(next);
      play(next);
    }
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "vnbot-demo-theme") {
      applyTheme(msg.theme);
    } else if (msg.type === "vnbot-demo-scene" && typeof msg.index === "number") {
      pendingAdvance = false;
      play(msg.index);
    } else if (msg.type === "vnbot-demo-pause") {
      paused = Boolean(msg.paused);
      if (!paused && pendingAdvance) {
        pendingAdvance = false;
        const next = (currentIndex + 1) % data.scenes.length;
        notifyParent(next);
        play(next);
      }
    }
  });

  document.addEventListener("mouseenter", () => {
    paused = true;
  });
  document.addEventListener("mouseleave", () => {
    paused = false;
    if (pendingAdvance) {
      pendingAdvance = false;
      const next = (currentIndex + 1) % data.scenes.length;
      notifyParent(next);
      play(next);
    }
  });

  play(0);
}
