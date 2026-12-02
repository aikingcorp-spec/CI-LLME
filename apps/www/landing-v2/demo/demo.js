(() => {
  const dataEl = document.getElementById("demo-data");
  const rootEl = document.getElementById("root");
  if (!dataEl || !rootEl) return;

  const data = JSON.parse(dataEl.textContent);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  // Unique prefix per rendered mascot SVG so #eye and #gingham never collide.
  let svgUid = 0;
  function renderAvatar(bot, size, { working = false, extraRootClass = "", dimmed = false } = {}) {
    const uid = `v${++svgUid}`;
    let svg = data.avatars[bot.shape] || "";
    svg = svg
      .replace(/\bid="([^"]+)"/g, (_, id) => `id="${uid}-${id}"`)
      .replace(/\b(xlink:href|href)="#([^"]+)"/g, (_, attr, id) => `${attr}="#${uid}-${id}"`)
      .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${uid}-${id})`)
      .replace("<svg ", '<svg width="100%" height="100%" style="width:100%;height:100%;display:block" ');
    const toneAttr = bot.tone === "light" ? ' data-body-tone="light"' : "";
    const ringStyle = working
      ? `inset:-4px;width:${size + 8}px;height:${size + 8}px`
      : `width:${size}px;height:${size}px`;
    const ringClass = working
      ? "rakazo-bot-avatar-ring rakazo-bot-avatar-ring-working absolute pointer-events-none"
      : "absolute pointer-events-none";
    const ringBody = working
      ? '<circle cx="24" cy="24" r="22" class="stroke-status-working" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="45 80"/>'
      : "";
    const dimClass = dimmed ? " opacity-50 grayscale" : "";
    return `<div class="rakazo-bot-avatar relative shrink-0 select-none${extraRootClass ? " " + extraRootClass : ""}${dimClass}" data-activity="${working ? "working" : "idle"}" data-working="${working ? "true" : "false"}" data-paused="false" style="width:${size}px;height:${size}px"><div data-vnbot-avatar="" data-vnbot-shape="${bot.shape}"${toneAttr} style="--body:${bot.body};width:${size}px;height:${size}px">${svg}</div><svg class="${ringClass}" style="${ringStyle}" viewBox="0 0 48 48" fill="none" aria-hidden="true">${ringBody}</svg></div>`;
  }

  function icon(name, { size = 16, sw = 1.8, cls = "" } = {}) {
    const inner = data.icons[name] || "";
    const sizeAttrs = cls && /\bsize-/.test(cls) ? "" : ` width="${size}" height="${size}"`;
    const clsAttr = cls ? ` class="lucide lucide-${name} ${cls}"` : ` class="lucide lucide-${name}"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${sizeAttrs}${clsAttr} aria-hidden="true">${inner}</svg>`;
  }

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
  const BOT_TO_SCENE = { cskh: 0, post: 1, report: 2, sales: 3 };

  function renderSidebarRow(botKey, activeKey, isWorking) {
    const bot = data.bots[botKey];
    const active = botKey === activeKey;
    const workingNow = active && isWorking;
    const btnCls = active
      ? "select-none flex items-center w-full gap-3 rounded-xl px-2.5 py-[10px] text-start bg-sidebar-accent cursor-pointer"
      : "select-none flex items-center w-full gap-3 rounded-xl px-2.5 py-[10px] text-start group-hover/row:bg-accent cursor-pointer";
    const previewHtml = workingNow
      ? `<div dir="auto" class="mt-1 truncate text-label font-semibold text-status-working">${esc(data.working)}</div>`
      : `<div dir="auto" data-roster-preview="true" class="mt-1 truncate text-label text-muted-foreground">${esc(bot.preview)}</div>`;
    return `<div class="group/row relative" style="opacity:1">
      <button type="button" data-roster-bot-id="${botKey}"${active ? ' aria-current="page"' : ""} class="${btnCls}">
        ${renderAvatar(bot, 38, { working: workingNow })}
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-1.5">
            <div class="flex min-w-0 items-center gap-1.5 overflow-hidden">
              <span dir="auto" data-roster-bot-name="" class="max-w-full shrink-0 truncate text-body-sm text-foreground font-medium">${esc(bot.name)}</span>
            </div>
            <div class="flex shrink-0 items-center gap-1.5">
              <span data-roster-time="" class="text-label text-faint-foreground tabular-nums">${esc(bot.time)}</span>
            </div>
          </div>
          ${previewHtml}
        </div>
      </button>
    </div>`;
  }

  function renderComputerScreen(scene, bot) {
    if (scene.pc?.idle) {
      return `<div data-testid="computer-preview" data-state="idle" class="flex aspect-[16/10] flex-col items-center justify-center gap-2.5 rounded-xl bg-muted/50 px-4">
        <span aria-hidden="true" class="relative">${renderAvatar(bot, 40, { dimmed: true })}<span class="absolute -end-3 -top-2 text-caption font-medium leading-none text-muted-foreground/70">z<sup>z</sup></span></span>
        <span class="text-body-sm text-muted-foreground">${esc(data.asleep)}</span>
        <span class="inline-flex items-center justify-center rounded-[min(var(--radius-md),12px)] bg-secondary px-2.5 h-7 text-body-sm font-medium text-secondary-foreground">${esc(data.wake)}</span>
      </div>`;
    }
    let inner = "";
    if (scene.pc?.sheet) {
      const cells = scene.pc.sheet
        .flatMap((row, r) =>
          row.map(
            (cell, c) =>
              `<span class="dm-cell${r === 0 ? " dm-cell-h" : ""}" style="animation-delay:${(r * 3 + c) * 35}ms">${esc(cell)}</span>`,
          ),
        )
        .join("");
      inner = `<div class="dm-sheet">${cells}</div>`;
    } else if (scene.pc?.post) {
      inner = `<div class="dm-post"><div class="dm-post-pic">${esc(scene.pc.post.image)}</div><p class="dm-post-txt">${esc(scene.pc.post.text)}</p></div>`;
    }
    return `<div data-testid="computer-preview" data-state="running" class="group relative rounded-xl bg-muted/50 aspect-[16/10] overflow-hidden border border-border/60">
      <div class="dm-win">
        <div class="dm-win-bar"><i></i><i></i><i></i><span>${esc(scene.screen)}</span></div>
        <div class="dm-win-body">${inner}</div>
      </div>
      <div aria-hidden="true" class="absolute inset-0 flex items-center justify-center bg-overlay/40 opacity-0 transition-opacity group-hover:opacity-100">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-background px-3 py-1.5 text-body-sm text-foreground shadow-md">${icon("maximize-2", { size: 13, sw: 1.9 })}${esc(data.openComputer)}</span>
      </div>
    </div>`;
  }

  function renderRoutines(bot) {
    if (!bot.routine) {
      return `<div class="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-muted/50 px-3.5 text-start text-body-sm text-foreground">
        <span>${esc(data.newRoutine)}</span>
        ${icon("plus", { size: 15, sw: 1.7, cls: "text-muted-foreground" })}
      </div>`;
    }
    return `<div class="flex w-full items-center gap-2 rounded-xl px-2 py-2 hover:bg-accent">
      <div class="flex min-w-0 flex-1 items-center gap-2.5 text-start">
        <span class="grid h-5 w-5 shrink-0 place-items-center">${icon("clock", { size: 15, sw: 1.7, cls: "text-muted-foreground" })}</span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-body font-medium text-foreground" dir="auto">${esc(bot.routine.name)}</span>
          <span class="flex min-w-0 flex-wrap gap-x-2 text-label text-muted-foreground/80"><span class="truncate">${esc(bot.routine.schedule)}</span></span>
        </span>
      </div>
      <span role="switch" aria-checked="true" data-slot="switch" data-size="default" data-checked="" style="height:18.4px;width:32px" class="peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent data-checked:bg-primary">
        <span data-slot="switch-thumb" data-checked="" class="pointer-events-none block rounded-full bg-background group-data-[size=default]/switch:size-4 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)]"></span>
      </span>
    </div>`;
  }

  // Initial static shell scaffold
  rootEl.innerHTML = `
  <div data-slot="sidebar-wrapper" data-testid="shell-root" style="--sidebar-width:252px;--sidebar-width-icon:252px"
    class="group/sidebar-wrapper w-full relative flex h-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground/90">
    <div class="group peer hidden shrink-0 text-sidebar-foreground md:block" data-state="expanded" data-variant="sidebar" data-side="left" data-slot="sidebar">
      <div data-slot="sidebar-gap" class="relative w-(--sidebar-width) bg-transparent"></div>
      <aside data-slot="sidebar-container" data-side="left" data-testid="bots-sidebar" data-bots-sidebar-density="comfortable" data-collapsed="false"
        class="fixed inset-y-0 left-0 z-10 hidden w-(--sidebar-width) md:flex border-r h-full overflow-hidden border-sidebar-border">
        <div data-sidebar="sidebar" data-slot="sidebar-inner" class="flex size-full flex-col bg-sidebar">
          <div class="app-drag flex items-center justify-between px-4 pb-2.5 pt-3.5">
            <span class="flex items-center gap-2 text-body font-semibold text-sidebar-foreground">
              <img src="/brand/wordmark-light.svg" alt="VNBot" class="dm-light h-4 w-auto">
              <img src="/brand/wordmark-dark.svg" alt="VNBot" class="dm-dark h-4 w-auto">
            </span>
            <div class="relative flex items-center gap-0.5">
              <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("search", { size: 15, sw: 1.8 })}</span>
              <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("bell", { size: 15, sw: 1.8 })}</span>
              <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("panel-left-close", { size: 15, sw: 1.8 })}</span>
              <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("plus", { size: 15, sw: 1.8 })}</span>
            </div>
          </div>
          <div data-roster class="rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2.5"></div>
        </div>
      </aside>
    </div>

    <main data-space-switch="main" class="relative isolate flex min-w-0 flex-1 flex-col bg-background">
      <div class="relative flex min-h-0 flex-1 flex-col">
        <div aria-hidden="true" data-testid="chat-top-fade" class="chat-top-fade pointer-events-none absolute inset-x-0 top-0 z-[5]"></div>
        <div data-testid="chat-header" class="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-4 py-3 [&_button]:pointer-events-auto">
          <div class="flex items-center">
            <span class="${HEADER_PILL} size-8 md:hidden" aria-hidden="true">${icon("panel-left-close", { size: 15, sw: 1.7 })}</span>
          </div>
          <button type="button" data-testid="bot-settings-trigger" class="${HEADER_PILL} h-auto min-w-0 gap-2 py-1 ps-1 pe-3.5">
            <span data-header-avatar></span>
            <span class="min-w-0"><span data-header-name class="block truncate text-body font-medium text-foreground" dir="auto"></span></span>
          </button>
          <div class="flex items-center justify-self-end gap-2">
            <span class="${HEADER_PILL} size-8" aria-hidden="true">${icon("phone", { size: 15, sw: 1.65 })}</span>
          </div>
        </div>

        <div class="relative flex min-h-0 flex-1">
          <div data-testid="transcript" data-transcript style="padding-top:62px"
            class="rk-scroll isolate flex min-h-0 flex-1 flex-col gap-2.5 overflow-x-hidden overflow-y-auto pb-8 px-4">
          </div>
        </div>
      </div>

      <div class="pointer-events-none relative z-30 -mt-4">
        <fieldset aria-label="Message composer" class="@container/composer relative z-30 m-0 min-w-0 border-0 px-4 pb-3 pt-0 [&>*]:pointer-events-auto pointer-events-none">
          <div data-testid="composer-bar" data-expanded="false" class="grid grid-cols-[auto_minmax(6rem,1fr)_minmax(0,auto)] content-end items-center rounded-[26px] border border-border pe-2.5 ps-3 bg-background dark:bg-card gap-x-3 py-2">
            <span aria-hidden="true" class="inline-flex items-center justify-center size-8 col-start-1 shrink-0 rounded-full border border-border bg-muted text-muted-foreground">${icon("plus", { size: 15, sw: 2 })}</span>
            <div data-testid="composer-field" class="flex min-w-0 items-center col-start-2">
              <span data-composer-placeholder class="truncate px-0.5 text-body text-muted-foreground"></span>
            </div>
            <div class="col-start-3 flex min-w-0 items-center gap-1.5 justify-self-end">
              <span class="flex h-8 min-w-0 items-center gap-1 rounded-full px-2 text-body-sm text-muted-foreground">
                <span class="truncate text-foreground @max-xs/composer:hidden">${esc(data.modelLabel)}</span>
                ${icon("chevron-down", { size: 14, sw: 1.8, cls: "shrink-0 @max-xs/composer:hidden" })}
              </span>
              <span data-send-btn class="inline-flex items-center justify-center size-8 shrink-0 rounded-full bg-chat-user text-chat-user-foreground">${icon("arrow-up", { size: 15, sw: 2.2 })}</span>
            </div>
          </div>
        </fieldset>
      </div>
    </main>

    <aside tabindex="-1" data-testid="side-panel" data-panel="settings"
      class="demo-side-panel relative z-20 min-h-0 shrink-0 flex-col overflow-hidden bg-background border-s border-sidebar-border">
      <div class="rk-scroll h-full w-full overflow-y-auto px-4 pt-3 pb-4">
        <div class="mb-2 flex items-center justify-end gap-1">
          <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("more-horizontal", { size: 16, sw: 1.75 })}</span>
          <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("x", { size: 16, sw: 1.75 })}</span>
        </div>
        <div data-testid="bot-profile-header" class="flex flex-col items-center pb-4 text-center">
          <div data-panel-avatar></div>
          <div data-panel-name class="mt-2 text-heading2 font-semibold text-foreground"></div>
          <div data-panel-role class="text-body-sm text-muted-foreground"></div>
        </div>
        <div class="space-y-5">
          <section>
            <h3 data-slot="section-heading" class="font-medium text-label text-muted-foreground mb-2 flex min-h-6 items-center justify-between">${esc(data.computerHeading)}</h3>
            <div data-panel-computer></div>
          </section>
          <section>
            <h3 data-slot="section-heading" class="font-medium text-label text-muted-foreground mb-1.5 flex min-h-6 items-center justify-between">
              <span>${esc(data.routinesHeading)}</span>
              <span class="inline-flex items-center justify-center size-6 rounded-[min(var(--radius-md),10px)] text-muted-foreground" aria-hidden="true">${icon("plus", { size: 14, sw: 1.8 })}</span>
            </h3>
            <div data-panel-routines></div>
          </section>
        </div>
      </div>
    </aside>

    <div data-dialog-layer class="hidden"></div>
  </div>`;

  const rosterEl = rootEl.querySelector("[data-roster]");
  const headerAvatarEl = rootEl.querySelector("[data-header-avatar]");
  const headerNameEl = rootEl.querySelector("[data-header-name]");
  const transcriptEl = rootEl.querySelector("[data-transcript]");
  const placeholderEl = rootEl.querySelector("[data-composer-placeholder]");
  const sendBtnEl = rootEl.querySelector("[data-send-btn]");
  const panelAvatarEl = rootEl.querySelector("[data-panel-avatar]");
  const panelNameEl = rootEl.querySelector("[data-panel-name]");
  const panelRoleEl = rootEl.querySelector("[data-panel-role]");
  const panelComputerEl = rootEl.querySelector("[data-panel-computer]");
  const panelRoutinesEl = rootEl.querySelector("[data-panel-routines]");
  const dialogLayerEl = rootEl.querySelector("[data-dialog-layer]");

  let runId = 0;
  let currentIndex = 0;
  let paused = false;
  let pendingAdvance = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, reduced ? 0 : ms));
  const scrollBottom = () => {
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  };

  function renderSidebar(activeBotKey, isWorking) {
    rosterEl.innerHTML = BOT_GROUPS.map((g) => {
      const gear = g.first
        ? `<span aria-hidden="true" class="col-start-1 row-start-1 self-center justify-self-end text-muted-foreground/70 me-7 inline-flex items-center justify-center size-6">${icon("settings", { size: 13, sw: 1.8 })}</span>`
        : "";
      const pad = g.first ? " pe-7" : "";
      const rows = g.bots.map((k) => renderSidebarRow(k, activeBotKey, isWorking)).join("");
      return `<div data-slot="collapsible" data-open="" class="flex flex-col gap-0.5">
        <div role="group" class="group/header mt-1.5 grid rounded-lg">
          <div class="select-none col-start-1 row-start-1 flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-start text-body-sm text-muted-foreground">
            <span class="flex min-w-0 items-center gap-1.5 truncate${pad}"><span class="truncate">${esc(g.label)}</span></span>
            <span aria-hidden="true" class="grid shrink-0 place-items-center text-muted-foreground/60">${icon("chevron-down", { size: 13, sw: 1.8 })}</span>
          </div>
          ${gear}
        </div>
        <div class="flex flex-col gap-0.5">${rows}</div>
      </div>`;
    }).join("");

    for (const btn of rosterEl.querySelectorAll("[data-roster-bot-id]")) {
      btn.addEventListener("click", () => {
        const idx = BOT_TO_SCENE[btn.dataset.rosterBotId];
        if (typeof idx === "number") {
          play(idx);
          notifyParent(idx);
        }
      });
    }
  }

  function applyBotChrome(scene, isWorking) {
    const bot = data.bots[scene.bot];
    renderSidebar(scene.bot, isWorking);
    headerAvatarEl.innerHTML = renderAvatar(bot, 24, { working: isWorking });
    headerNameEl.textContent = bot.name;
    placeholderEl.textContent = `${data.composer} ${bot.name}`;
    transcriptEl.style.setProperty("--chat-user", bot.bubbleBg);
    transcriptEl.style.setProperty("--chat-user-foreground", bot.bubbleFg);
    sendBtnEl.style.setProperty("--chat-user", bot.bubbleBg);
    sendBtnEl.style.setProperty("--chat-user-foreground", bot.bubbleFg);

    panelAvatarEl.innerHTML = renderAvatar(bot, 60, { working: isWorking });
    panelNameEl.textContent = bot.name;
    panelRoleEl.textContent = bot.role;
    panelComputerEl.innerHTML = renderComputerScreen(scene, bot);
    panelRoutinesEl.innerHTML = renderRoutines(bot);
  }

  function appendHtml(parent, html) {
    const wrap = document.createElement("div");
    wrap.innerHTML = html.trim();
    const node = wrap.firstElementChild;
    parent.append(node);
    scrollBottom();
    return node;
  }

  function buildToolsNode(items, live, doneCount, duration) {
    const labelText = live ? data.working : data.done;
    const subText = live ? `${items.length} ${data.toolsCount}` : duration;
    const triggerTone = live ? "text-foreground/75" : "text-muted-foreground";
    const rowsHtml = items
      .map((item, idx) => {
        if (idx < doneCount) {
          return `<div class="flex min-w-0 items-center gap-2 leading-5">
            <span class="text-label text-success">✓</span>
            <span class="min-w-0 flex-1 truncate text-body-sm text-muted-foreground">${esc(item)}</span>
          </div>`;
        }
        if (idx === doneCount && live) {
          return `<div class="flex min-w-0 items-center gap-2 leading-5">
            <span class="text-label text-warning motion-safe:animate-[rkPulse_1.2s_ease-in-out_infinite]">◷</span>
            <span class="min-w-0 flex-1 truncate text-body-sm text-foreground">${esc(item)}</span>
          </div>`;
        }
        return "";
      })
      .join("");

    return `<div class="flex justify-start dm-pop" dir="ltr" data-testid="tool-activity-line">
      <div class="max-w-full min-w-0 ps-1">
        <div data-slot="collapsible" data-testid="tool-activity" data-open="" data-panel-open="" class="group">
          <button type="button" data-slot="collapsible-trigger" data-panel-open="" aria-expanded="true"
            class="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-md py-0.5 pe-1.5 text-body-sm font-medium outline-none hover:text-foreground/75 ${triggerTone}">
            ${icon("chevron-right", { size: 14, sw: 1.8, cls: "transition-transform duration-150 group-data-panel-open:rotate-90" })}
            <span class="flex items-center gap-2"><span>${esc(labelText)}</span><span>${esc(subText)}</span></span>
          </button>
          <div data-slot="collapsible-content" data-open="" class="min-h-0">
            <div class="ms-[7px] mt-0.5 border-s border-border ps-3">
              <div class="space-y-0.5" data-testid="tool-rows">${rowsHtml}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function wireCollapsible(node) {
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

  function buildBotMessageHtml(step) {
    const bullets = step.bullets
      ? `<ul>${step.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`
      : "";
    return `<div class="group/message relative dm-pop">
      <div class="relative flex justify-start">
        <div data-testid="message-bubble-frame" style="max-width:min(90%,36rem)" class="relative w-fit min-w-0">
          <div class="relative flex flex-col gap-2">
            <div class="relative flex w-fit max-w-full justify-start">
              <div data-testid="message-bot-bubble" dir="auto" class="max-w-full rounded-2xl bg-muted px-4 py-2.5 text-body text-foreground">
                <div class="rk-chat-markdown"><p>${esc(step.text)}</p>${bullets}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function buildUserMessageHtml(step) {
    return `<div class="group/message relative dm-pop">
      <div class="relative flex justify-end">
        <div data-testid="message-bubble-frame" style="max-width:min(84%,36rem)" class="relative w-fit min-w-0">
          <div class="relative flex flex-col gap-2 items-end">
            <div class="relative flex w-fit max-w-full justify-end">
              <div data-testid="message-user-bubble" dir="auto" class="max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl px-4 py-2.5 text-body bg-chat-user text-chat-user-foreground">${esc(step.text)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function buildExtMessageHtml(step) {
    return `<div class="group/message relative dm-pop">
      <div class="relative flex justify-start">
        <div data-testid="message-bubble-frame" style="max-width:min(88%,36rem)" class="relative w-fit min-w-0">
          <div class="mb-1 text-body-sm font-semibold tracking-tight text-muted-foreground">${esc(step.who)}</div>
          <div class="relative flex flex-col gap-2">
            <div class="relative flex w-fit max-w-full justify-start">
              <div dir="auto" class="max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl bg-muted px-4 py-2.5 text-body text-foreground/90">${esc(step.text)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function buildDraftCardHtml(step, approved) {
    const footer = approved
      ? `<div class="flex items-center gap-1.5 text-body-sm font-medium text-muted-foreground">${icon("check", { size: 14, sw: 2.2, cls: "text-success" })}<span>${esc(step.approved)}</span></div>`
      : `<button type="button" class="${GHOST_BTN_SM}" tabindex="-1">${esc(step.discard)}</button>
         <button type="button" data-draft-send class="${PRIMARY_BTN_SM}" tabindex="-1">${esc(step.send)}</button>`;
    return `<div class="group/message relative dm-pop">
      <div class="relative flex justify-start">
        <div data-testid="message-bubble-frame" style="max-width:min(96%,34rem)" class="relative w-full min-w-0">
          <div data-testid="outgoing-draft-card" class="rounded-2xl bg-card w-full min-w-0 overflow-hidden border border-border">
            <div class="px-4 pt-3.5">
              <div class="flex items-center gap-2 text-body-sm text-muted-foreground">
                ${icon("message-square", { size: 14, sw: 1.8, cls: "shrink-0" })}
                <span>${esc(step.source)}</span>
              </div>
              <div class="mt-2.5 flex min-w-0 items-baseline gap-2.5 border-b border-border pb-2">
                <span class="shrink-0 text-body-sm text-muted-foreground">${esc(step.toLabel)}</span>
                <p class="min-w-0 truncate text-body text-foreground">${esc(step.to)}</p>
              </div>
              <div class="py-3">
                <p class="whitespace-pre-wrap break-words text-body leading-relaxed text-foreground">${esc(step.body)}</p>
              </div>
            </div>
            <div data-draft-footer class="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/30 px-4 py-2.5">
              ${footer}
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }

  function buildWorkingIndicatorHtml(bot) {
    return `<div role="status" class="flex min-h-9 min-w-0 items-center gap-2.5 px-1 dm-pop">
      ${renderAvatar(bot, 26, { working: true, extraRootClass: "rakazo-group-avatar" })}
      <span dir="auto" class="block min-w-0 truncate text-body text-muted-foreground"><span class="text-shimmer">${esc(data.working)}</span></span>
    </div>`;
  }

  function showCatalogDialog() {
    const cat = data.catalog;
    const pills = cat.categories
      .map((label, i) => {
        const cls =
          i === 0
            ? "inline-flex shrink-0 items-center justify-center rounded-[min(var(--radius-md),12px)] bg-secondary text-secondary-foreground h-7 px-2.5 text-body-sm font-medium"
            : "inline-flex shrink-0 items-center justify-center rounded-[min(var(--radius-md),12px)] text-muted-foreground hover:bg-accent hover:text-foreground h-7 px-2.5 text-body-sm font-medium";
        return `<span class="${cls}">${esc(label)}</span>`;
      })
      .join("");
    const cards = cat.items
      .map(
        (item, i) => `<button type="button" data-template-card="${i}" tabindex="-1"
          class="flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl border border-border/70 p-3 text-start transition-all hover:bg-accent/60">
          <span class="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" class="grid shrink-0 place-items-center border border-border/60 bg-muted text-foreground h-9 w-9 rounded-xl">${icon(item.icon, { size: 17, sw: 1.8 })}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-body font-medium text-foreground">${esc(item.name)}</span>
              <span class="line-clamp-2 text-body-sm text-muted-foreground">${esc(item.text)}</span>
            </span>
          </span>
          <span class="dm-sample block h-20 overflow-hidden rounded-xl border border-border/60 bg-background px-3 py-2 text-body-sm mask-b-from-60%">${item.sampleHtml}</span>
        </button>`,
      )
      .join("");

    dialogLayerEl.className = "fixed inset-0 z-50 flex items-center justify-center p-4";
    dialogLayerEl.innerHTML = `
      <div class="fixed inset-0 bg-overlay backdrop-blur"></div>
      <div role="dialog" data-slot="dialog-content" data-testid="bot-templates-dialog" style="max-width:660px"
        class="relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-card text-body text-foreground ring-1 ring-foreground/10 shadow-xl dm-pop">
        <div data-slot="dialog-header" class="flex flex-row items-center justify-between px-6 pt-5 pb-3">
          <h2 data-slot="dialog-title" class="font-medium text-heading2 text-foreground">${esc(cat.title)}</h2>
          <span class="${ICON_BTN_SM}" aria-hidden="true">${icon("x", { size: 16, sw: 1.8 })}</span>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
          <div class="mb-3 flex flex-wrap gap-1.5">${pills}</div>
          ${cat.soon ? `<p class="mb-3 text-body-sm text-muted-foreground">${esc(cat.soon)}</p>` : ""}
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">${cards}</div>
        </div>
      </div>`;
  }

  function hideCatalogDialog() {
    dialogLayerEl.className = "hidden";
    dialogLayerEl.innerHTML = "";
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
    transcriptEl.innerHTML = `<h3 data-testid="time-separator" class="mt-1 select-none text-center text-label font-normal text-muted-foreground">${esc(data.today)}</h3>`;
    applyBotChrome(scene, false);

    if (scene.catalog && !reduced) {
      showCatalogDialog();
      await sleep(1100);
      if (id !== runId) return;
      const firstCard = dialogLayerEl.querySelector(`[data-template-card="${data.catalog.highlightIndex ?? 0}"]`);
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
        appendHtml(transcriptEl, buildExtMessageHtml(step));
        await sleep(550);
        continue;
      }

      if (step.from === "me") {
        appendHtml(transcriptEl, buildUserMessageHtml(step));
        await sleep(550);
        continue;
      }

      if (step.from === "tools") {
        if (reduced) {
          const node = appendHtml(transcriptEl, buildToolsNode(step.items, false, step.items.length, step.duration));
          wireCollapsible(node);
          continue;
        }
        applyBotChrome(scene, true);
        let node = appendHtml(transcriptEl, buildToolsNode(step.items, true, 0, step.duration));
        for (let i = 0; i < step.items.length; i++) {
          await sleep(520);
          if (id !== runId) return;
          const next = document.createElement("div");
          next.innerHTML = buildToolsNode(step.items, i + 1 < step.items.length, i + 1, step.duration).trim();
          const replacement = next.firstElementChild;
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
          const indicator = appendHtml(transcriptEl, buildWorkingIndicatorHtml(bot));
          await sleep(650);
          if (id !== runId) return;
          indicator.remove();
        }
        applyBotChrome(scene, false);
        appendHtml(transcriptEl, buildBotMessageHtml(step));
        await sleep(450);
        continue;
      }

      if (step.from === "draft") {
        const card = appendHtml(transcriptEl, buildDraftCardHtml(step, reduced));
        if (!reduced) {
          await sleep(1050);
          if (id !== runId) return;
          const sendBtn = card.querySelector("[data-draft-send]");
          if (sendBtn) sendBtn.style.transform = "scale(0.95)";
          await sleep(180);
          if (id !== runId) return;
          const footer = card.querySelector("[data-draft-footer]");
          if (footer) {
            footer.innerHTML = `<div class="flex items-center gap-1.5 text-body-sm font-medium text-muted-foreground">${icon("check", { size: 14, sw: 2.2, cls: "text-success" })}<span>${esc(step.approved)}</span></div>`;
          }
          await sleep(280);
          if (id !== runId) return;
        }
        if (step.afterTool) {
          appendHtml(
            transcriptEl,
            `<div class="flex justify-start dm-pop ps-1"><div class="flex min-w-0 items-center gap-2 leading-5"><span class="text-label text-success">✓</span><span class="min-w-0 truncate text-body-sm text-muted-foreground">${esc(step.afterTool)}</span></div></div>`,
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
})();
