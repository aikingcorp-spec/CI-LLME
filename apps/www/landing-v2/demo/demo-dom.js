const SVG_NS = "http://www.w3.org/2000/svg";

function appendChild(parent, child) {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) {
    for (const item of child) appendChild(parent, item);
    return;
  }
  parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
}

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === "class") node.className = val;
      else if (key === "style") node.style.cssText = val;
      else if (key === "text") node.textContent = String(val);
      else if (val === true) node.setAttribute(key, "");
      else node.setAttribute(key, String(val));
    }
  }
  for (const child of children) appendChild(node, child);
  return node;
}

export function svgEl(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      node.setAttribute(key, val === true ? "" : String(val));
    }
  }
  for (const child of children) appendChild(node, child);
  return node;
}

export function parseSvgElement(markup) {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName !== "svg") return null;
  return document.importNode(root, true);
}

function appendInlineBold(parent, text) {
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (const match of text.matchAll(re)) {
    if (match.index > last) {
      parent.append(document.createTextNode(text.slice(last, match.index)));
    }
    parent.append(el("strong", null, match[1]));
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parent.append(document.createTextNode(text.slice(last)));
  }
}

export function renderMdLite(text) {
  const frag = document.createDocumentFragment();
  let listEl = null;
  const flushList = () => {
    if (listEl) {
      frag.append(listEl);
      listEl = null;
    }
  };
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("- ")) {
      if (!listEl) listEl = el("ul");
      const li = el("li");
      appendInlineBold(li, line.slice(2));
      listEl.append(li);
    } else if (line.trim()) {
      flushList();
      const p = el("p");
      appendInlineBold(p, line);
      frag.append(p);
    }
  }
  flushList();
  return frag;
}

export function createDemoRenderers(data) {
  // Unique prefix per rendered mascot SVG so #eye and #gingham never collide.
  let svgUid = 0;
  function renderAvatar(bot, size, { working = false, extraRootClass = "", dimmed = false } = {}) {
    const uid = `v${++svgUid}`;
    let svg = data.avatars[bot.shape] || "";
    svg = svg
      .replace(/\bid="([^"]+)"/g, (_, id) => `id="${uid}-${id}"`)
      .replace(/\b(xlink:href|href)="#([^"]+)"/g, (_, attr, id) => `${attr}="#${uid}-${id}"`)
      .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${uid}-${id})`);

    const svgNode = svg ? parseSvgElement(svg) : null;
    if (svgNode) {
      svgNode.setAttribute("width", "100%");
      svgNode.setAttribute("height", "100%");
      svgNode.style.width = "100%";
      svgNode.style.height = "100%";
      svgNode.style.display = "block";
    }

    const avatarInner = el(
      "div",
      {
        "data-vnbot-avatar": "",
        "data-vnbot-shape": bot.shape,
        "data-body-tone": bot.tone === "light" ? "light" : null,
        style: `--body:${bot.body};width:${size}px;height:${size}px`,
      },
      svgNode,
    );

    const ringStyle = working
      ? `inset:-4px;width:${size + 8}px;height:${size + 8}px`
      : `width:${size}px;height:${size}px`;
    const ringClass = working
      ? "rakazo-bot-avatar-ring rakazo-bot-avatar-ring-working absolute pointer-events-none"
      : "absolute pointer-events-none";
    const ringSvg = svgEl(
      "svg",
      {
        class: ringClass,
        style: ringStyle,
        viewBox: "0 0 48 48",
        fill: "none",
        "aria-hidden": "true",
      },
      working
        ? svgEl("circle", {
            cx: "24",
            cy: "24",
            r: "22",
            class: "stroke-status-working",
            "stroke-width": "3.2",
            "stroke-linecap": "round",
            "stroke-dasharray": "45 80",
          })
        : null,
    );

    const dimClass = dimmed ? " opacity-50 grayscale" : "";
    return el(
      "div",
      {
        class: `rakazo-bot-avatar relative shrink-0 select-none${extraRootClass ? " " + extraRootClass : ""}${dimClass}`,
        "data-activity": working ? "working" : "idle",
        "data-working": working ? "true" : "false",
        "data-paused": "false",
        style: `width:${size}px;height:${size}px`,
      },
      avatarInner,
      ringSvg,
    );
  }

  function icon(name, { size = 16, sw = 1.8, cls = "" } = {}) {
    const inner = data.icons[name] || "";
    const parsed = parseSvgElement(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`,
    );
    const svgNode = parsed || svgEl("svg", { viewBox: "0 0 24 24" });
    svgNode.setAttribute("fill", "none");
    svgNode.setAttribute("stroke", "currentColor");
    svgNode.setAttribute("stroke-width", String(sw));
    svgNode.setAttribute("stroke-linecap", "round");
    svgNode.setAttribute("stroke-linejoin", "round");
    if (!(cls && /\bsize-/.test(cls))) {
      svgNode.setAttribute("width", String(size));
      svgNode.setAttribute("height", String(size));
    }
    svgNode.setAttribute("class", cls ? `lucide lucide-${name} ${cls}` : `lucide lucide-${name}`);
    svgNode.setAttribute("aria-hidden", "true");
    return svgNode;
  }

  function renderComputerScreen(scene, bot) {
    if (scene.pc?.idle) {
      return el(
        "div",
        {
          "data-testid": "computer-preview",
          "data-state": "idle",
          class:
            "flex aspect-[16/10] flex-col items-center justify-center gap-2.5 rounded-xl bg-muted/50 px-4",
        },
        el(
          "span",
          { "aria-hidden": "true", class: "relative" },
          renderAvatar(bot, 40, { dimmed: true }),
          el(
            "span",
            {
              class:
                "absolute -end-3 -top-2 text-caption font-medium leading-none text-muted-foreground/70",
            },
            "z",
            el("sup", null, "z"),
          ),
        ),
        el("span", { class: "text-body-sm text-muted-foreground", text: data.asleep }),
        el("span", {
          class:
            "inline-flex items-center justify-center rounded-[min(var(--radius-md),12px)] bg-secondary px-2.5 h-7 text-body-sm font-medium text-secondary-foreground",
          text: data.wake,
        }),
      );
    }

    let inner = null;
    if (scene.pc?.sheet) {
      const cells = scene.pc.sheet.flatMap((row, r) =>
        row.map((cell, c) =>
          el("span", {
            class: `dm-cell${r === 0 ? " dm-cell-h" : ""}`,
            style: `animation-delay:${(r * 3 + c) * 35}ms`,
            text: cell,
          }),
        ),
      );
      inner = el("div", { class: "dm-sheet" }, cells);
    } else if (scene.pc?.post) {
      inner = el(
        "div",
        { class: "dm-post" },
        el("div", { class: "dm-post-pic", text: scene.pc.post.image }),
        el("p", { class: "dm-post-txt", text: scene.pc.post.text }),
      );
    }

    return el(
      "div",
      {
        "data-testid": "computer-preview",
        "data-state": "running",
        class:
          "group relative rounded-xl bg-muted/50 aspect-[16/10] overflow-hidden border border-border/60",
      },
      el(
        "div",
        { class: "dm-win" },
        el(
          "div",
          { class: "dm-win-bar" },
          el("i"),
          el("i"),
          el("i"),
          el("span", { text: scene.screen }),
        ),
        el("div", { class: "dm-win-body" }, inner),
      ),
      el(
        "div",
        {
          "aria-hidden": "true",
          class:
            "absolute inset-0 flex items-center justify-center bg-overlay/40 opacity-0 transition-opacity group-hover:opacity-100",
        },
        el(
          "span",
          {
            class:
              "inline-flex items-center gap-1.5 rounded-full bg-background px-3 py-1.5 text-body-sm text-foreground shadow-md",
          },
          icon("maximize-2", { size: 13, sw: 1.9 }),
          data.openComputer,
        ),
      ),
    );
  }

  function renderRoutines(bot) {
    if (!bot.routine) {
      return el(
        "div",
        {
          class:
            "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-muted/50 px-3.5 text-start text-body-sm text-foreground",
        },
        el("span", { text: data.newRoutine }),
        icon("plus", { size: 15, sw: 1.7, cls: "text-muted-foreground" }),
      );
    }
    return el(
      "div",
      { class: "flex w-full items-center gap-2 rounded-xl px-2 py-2 hover:bg-accent" },
      el(
        "div",
        { class: "flex min-w-0 flex-1 items-center gap-2.5 text-start" },
        el(
          "span",
          { class: "grid h-5 w-5 shrink-0 place-items-center" },
          icon("clock", { size: 15, sw: 1.7, cls: "text-muted-foreground" }),
        ),
        el(
          "span",
          { class: "min-w-0 flex-1" },
          el("span", {
            class: "block truncate text-body font-medium text-foreground",
            dir: "auto",
            text: bot.routine.name,
          }),
          el(
            "span",
            { class: "flex min-w-0 flex-wrap gap-x-2 text-label text-muted-foreground/80" },
            el("span", { class: "truncate", text: bot.routine.schedule }),
          ),
        ),
      ),
      el(
        "span",
        {
          role: "switch",
          "aria-checked": "true",
          "data-slot": "switch",
          "data-size": "default",
          "data-checked": "",
          style: "height:18.4px;width:32px",
          class:
            "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent data-checked:bg-primary",
        },
        el("span", {
          "data-slot": "switch-thumb",
          "data-checked": "",
          class:
            "pointer-events-none block rounded-full bg-background group-data-[size=default]/switch:size-4 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)]",
        }),
      ),
    );
  }

  return { renderAvatar, icon, renderComputerScreen, renderRoutines };
}
