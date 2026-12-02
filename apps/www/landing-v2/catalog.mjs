import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {lucide} from "./icons.mjs";
import { esc } from "./html.mjs";
import { CLOUD_COMMERCIAL_ENABLED } from "./distribution.mjs";

// Render the public route used by the app, with the same parser and release filter.
const source = fileURLToPath(new URL("../../../", import.meta.url));
const PREVIEW = process.argv.includes("--preview");
export const SHOW_COMMERCE_OFFER = PREVIEW
  ? process.env.COMMERCE_DEMO !== "0"
  : process.env.COMMERCE_DEMO === "1";

export const { catalog, packages, catalogV2, avatarAssets } = JSON.parse(
  execFileSync(
    join(source, "node_modules/.bin/tsx"),
    [
      "-e",
      'import {GET as avatar} from "./apps/www/src/pages/kho-bot/avatars/[id].svg.ts";import {GET as legacy} from "./apps/www/src/pages/kho-bot/catalog.json.ts"; import {GET as current} from "./apps/www/src/pages/kho-bot/catalog-v2.json.ts"; import {GET as metadata} from "./apps/www/src/pages/kho-bot/packages.json.ts"; Promise.all([legacy(),current(),metadata()].map(r=>r.json())).then(async ([catalog,catalogV2,packages])=>{const avatarAssets=await Promise.all(packages.templates.map(async t=>[t.avatar.imagePath,await avatar({params:{id:t.id}}).text()]));process.stdout.write(JSON.stringify({catalog,catalogV2,packages,avatarAssets}))})',
    ],
    {
      cwd: source,
      encoding: "utf8",
      env: {
        ...process.env,
        COMMERCE_DEMO: PREVIEW && SHOW_COMMERCE_OFFER ? "1" : "0",
      },
    },
  ),
);
function templates(t, preview) {
  return packages.templates
    .filter((tpl) => preview || !tpl.demo)
    .map((tpl) => {
      const translation = t.pages.kho.translations?.[tpl.id];
      const sample = tpl.sampleResult ?? tpl.sample;
      return translation?.version === tpl.version
        ? { ...tpl, sample, ...translation }
        : { ...tpl, sample };
    });
}
const APP_NAMES = {
  x: "X",
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googlesheets: "Google Sheets",
  googledrive: "Google Drive",
  googledocs: "Google Docs",
  googleslides: "Google Slides",
  github: "GitHub",
  notion: "Notion",
  slack: "Slack",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  zalo: "Zalo",
  figma: "Figma",
  linear: "Linear",
  facebook: "Facebook",
  tiktok: "TikTok",
};
const DAYS = {
  vi: ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

/** Catalog samples are trusted Markdown with only **bold** and "- " bullets. */
function mdLite(text) {
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.join("")}</ul>`);
    list = [];
  };
  for (const line of String(text ?? "").split("\n")) {
    const inline = esc(line.replace(/^- /, "")).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    if (line.startsWith("- ")) list.push(`<li>${inline}</li>`);
    else if (line.trim()) {
      flush();
      out.push(`<p>${inline}</p>`);
    }
  }
  flush();
  return out.join("");
}

function scheduleText(tpl, lang) {
  const crons = (tpl.routines ?? []).flatMap((r) => r.crons ?? []);
  if (!crons.length) return null;
  const parts = crons.map((c) => c.split(" "));
  if (
    !parts.every(
      ([minute, hour, dom, month, dow]) =>
        /^\d+$/.test(minute) &&
        /^\d+$/.test(hour) &&
        dom === "*" &&
        month === "*" &&
        /^(?:\*|[0-6](?:-[0-6])?)$/.test(dow),
    )
  )
    return crons.join(" · ");
  const days = (dow) => {
    const d = DAYS[lang];
    if (dow === "*") return lang === "vi" ? "hằng ngày" : "daily";
    const range = dow.match(/^(\d)-(\d)$/);
    if (range) return `${d[+range[1]]}–${d[+range[2]]}`;
    if (/^\d$/.test(dow)) return lang === "vi" ? `${d[+dow]} hằng tuần` : `every ${d[+dow]}`;
    return "";
  };
  const time = (p) => `${p[1]}:${p[0].padStart(2, "0")}`;
  if (parts.every((p) => p[4] === parts[0][4])) {
    return `${parts.map(time).join(lang === "vi" ? " và " : " and ")}, ${days(parts[0][4])}`;
  }
  return parts.map((p) => `${time(p)}, ${days(p[4])}`).join("; ");
}

export function demoCatalog(t, preview) {
  const entries = templates(t, preview);
  const c = t.demo.catalog;
  const items = entries.map((tpl) => ({
    id: tpl.id,
    avatar: portraitPath(tpl),
    name: tpl.name,
    text: tpl.description || tpl.summary,
    sample: tpl.sample ?? "",
  }));
  return {
    title: c.title,
    closeLabel: c.closeLabel,
    categories: [c.all, ...new Set(entries.map((tpl) => tpl.category).filter(Boolean))],
    items,
    highlightIndex: Math.max(
      0,
      items.findIndex((item) => item.id === c.highlight),
    ),
    soon: items.length <= 4 ? c.soon : "",
  };
}

function portraitPath(tpl) {
  return tpl.avatar.imagePath;
}
function portrait(tpl, size) {
  const path = portraitPath(tpl);
  return `<img class="bot-portrait" src="${esc(path)}" width="${size}" height="${size}" alt="" loading="lazy">`;
}
export function catalogShelf(t, preview) {
  const copy = t.pages.kho;
  const items = featuredBots(templates(t, preview));
  const index = items
    .map(
      (tpl) =>
        `<a href="#${esc(tpl.id)}" data-category="${esc(tpl.category ?? "")}">${portrait(tpl, 52)}<span>${esc(displayName(tpl))}</span></a>`,
    )
    .join("");
  const panels = items
    .map((tpl) => {
      const schedule = scheduleText(tpl, t.lang);
      const apps = (tpl.integrations ?? []).map((app) => APP_NAMES[app] ?? app);
      return `<article class="specimen" id="${esc(tpl.id)}">
      <header><div><span class="specimen-label">${esc(access(t, tpl))}</span>
      <h3>${esc(displayName(tpl))}</h3><p>${esc(tpl.description || tpl.summary)}</p></div>${portrait(tpl, 148)}</header>
      <div class="specimen-sheet"><strong class="kicker">${esc(copy.sample)}</strong>${mdLite(tpl.sample)}</div>
      <dl class="specimen-meta">${apps.length ? `<div><dt>${esc(copy.needs)}</dt><dd>${esc(apps.join(", "))}</dd></div>` : ""}
      ${schedule ? `<div><dt>${esc(copy.schedule)}</dt><dd>${esc(schedule)}</dd></div>` : ""}</dl>
      <a class="specimen-link" href="${t.path}kho-bot/${esc(tpl.id)}/">${esc(copy.view)} ${lucide("arrow-right",16)}</a></article>`;
    })
    .join("");
  return `<div class="catalog" data-catalog><div class="cabinet"><nav class="cabinet-index" aria-label="${esc(copy.eyebrow)}">${index}</nav>
    <div class="cabinet-panels" aria-live="polite">${panels}</div></div>
    </div>`;
}

function access(t, tpl) {
  if (tpl.access && tpl.access !== "free") {
    if (t.lang === "vi") return tpl.accessLabel;
    return tpl.access.plans.map((p) => ({ standard: "Starter", pro: "Team" })[p]).join(" / ");
  }
  return t.pages.kho.plan[tpl.requiredPlan ?? "free"];
}

const detail = (t, tpl) => t.path + tpl.detailPath.slice(1);
function add(t, tpl, compact = false) {
  if (!CLOUD_COMMERCIAL_ENABLED) {
    const label = t.lang === "vi" ? "Tải app để cài" : "Get desktop app";
    const downloadHref = `${t.path}#tai-ve`;
    return `<a class="${compact ? "row-add" : "btn btn-primary btn-sm"}" aria-label="${esc(label + " · " + tpl.name)}" href="${esc(downloadHref)}">${lucide("download", 16)} ${label}</a>`;
  }
  const url = new URL(tpl.addPath, t.links.start);
  const label = t.lang === "vi" ? "Thêm bot" : "Add bot";
  return `<a class="${compact ? "row-add" : "btn btn-primary btn-sm"}" aria-label="${esc(label + " · " + tpl.name)}" href="${esc(url.href)}">${lucide("plus",16)} ${label}</a>`;
}

const professions = [
  ["creative", "Sáng tạo & Media", "Creative & media", ["Sáng tạo nội dung", "Nội dung"]],
  ["marketing", "Marketing", "Marketing", ["Tiếp thị"]],
  ["sales", "Bán hàng & CSKH", "Sales & support", ["Bán hàng", "Kinh doanh"]],
  ["research", "Nghiên cứu", "Research", ["Nghiên cứu", "Research"]],
  ["office", "Văn phòng & Vận hành", "Office & operations", ["Văn phòng", "Công việc", "Work", "Vận hành"]],
  ["engineering", "Kỹ thuật", "Engineering", ["Kỹ thuật", "Lập trình", "Development", "Công nghệ"]],
  ["hr", "Nhân sự", "HR & Recruiting", ["Nhân sự"]],
  ["personal", "Cá nhân", "Personal", ["Cá nhân"]],
];
function featuredBots(entries) {
  const candidates = [...entries.filter((b) => b.demo), ...entries.filter((b) => !b.demo)];
  const roles = new Set(),
    shapes = new Set(),
    featured = [];
  for (const bot of candidates) {
    if (roles.has(bot.category) || shapes.has(bot.avatar.shape)) continue;
    featured.push(bot);
    roles.add(bot.category);
    shapes.add(bot.avatar.shape);
    if (featured.length === 4) break;
  }
  return [...featured, ...candidates.filter((bot) => !featured.includes(bot))].slice(0, 4);
}
const publisher = (tpl) => tpl.publisher;
const displayName = (tpl) => (tpl.demo ? tpl.name.replace(/ \(Mẫu\)$/, "") : tpl.name);
function featureTile(t, tpl) {
  return `<a class="feature-bot" href="${detail(t, tpl)}" data-bot-link>${portrait(tpl, 124)}<strong>${esc(displayName(tpl))}</strong><small>${esc(publisher(tpl))}</small></a>`;
}
function botRow(t, tpl) {
  const sets = packages.collections.filter((g) => g.templates.includes(tpl.id)).map((g) => g.id);
  return `<li class="bot-row" data-market-item data-sets="${esc(sets.join(" "))}">
    <a href="${detail(t, tpl)}" data-bot-link>${portrait(tpl, 58)}<span><b>${esc(displayName(tpl))}</b><small>${esc(publisher(tpl))} · ${esc(access(t, tpl))}</small><span class="bot-summary">${esc(tpl.description)}</span></span></a>${add(t, tpl, true)}</li>`;
}
export function market(t, preview) {
  const vi = t.lang === "vi";
  const entries = templates(t, preview);
  const sections = professions
    .map(([key, v, e, categories]) => ({
      key,
      name: vi ? v : e,
      bots: entries.filter((x) => [v, e, ...categories].includes(x.category)),
    }))
    .filter((s) => s.bots.length);
  const known = new Set(sections.flatMap((s) => s.bots.map((b) => b.id)));
  const other = entries.filter((b) => !known.has(b.id));
  if (other.length)
    sections.push({
      key: "other",
      name: vi ? "Chuyên môn khác" : "Other specialties",
      bots: other,
    });
  // Each featured role comes from a different profession, with an editorial preference for the launch collection.
  const featured = featuredBots(entries);
  const all = vi ? "Tất cả" : "All";
  return `<div data-market class="market">
    <div class="market-tools" hidden><label class="market-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/></svg><input type="search" aria-label="${vi ? "Tìm bot" : "Search bots"}" placeholder="${vi ? "Tìm tên bot hoặc công việc bạn cần giao" : "Search by name or the work you need done"}"></label>
    <div class="market-filters" aria-label="${vi ? "Chuyên môn" : "Specialties"}">${[["", all], ...sections.map((s) => [s.key, s.name])].map(([key, name]) => `<button data-profession="${key}" aria-pressed="${!key}">${esc(name)}</button>`).join("")}</div>
    ${packages.collections.length ? `<label class="set-filter">${vi ? "Bộ bot" : "Collections"} <select data-collection><option value="">${all}</option>${packages.collections.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></label>` : ""}</div>
    <div data-featured><h2>${vi ? "Bot nổi bật" : "Featured bots"}</h2><div class="featured-rail">${featured.map((tpl) => featureTile(t, tpl)).join("")}</div></div>
    ${sections.map((s) => `<section class="profession" data-market-group="${s.key}"><h2>${esc(s.name)}</h2><ul class="bot-rows">${s.bots.map((tpl) => botRow(t, tpl)).join("")}</ul></section>`).join("")}
    <p role="status" data-empty hidden>${vi ? "Không tìm thấy bot phù hợp." : "No matching bots."}</p>
    <dialog class="bot-dialog" aria-labelledby="bot-title"></dialog></div>`;
}
const logos = new Set([
  "x",
  "gmail",
  "googlecalendar",
  "googlesheets",
  "googledrive",
  "googledocs",
  "googleslides",
  "github",
  "notion",
  "slack",
  "telegram",
  "whatsapp",
  "facebook",
  "tiktok",
  "zalo",
  "figma",
  "linear",
]);
// Only the public release is available here. Privileged skill bodies never enter the website build.
function skillPanel(tpl, skills, vi) {
  const entry = catalogV2.templates.find((item) => item.id === tpl.id);
  const packIds = new Set(catalogV2.collections.filter((c) => c.templates.includes(tpl.id)).flatMap((c) => c.skillPacks));
  const bodies = new Map([
    ...catalogV2.skillPacks.filter((pack) => packIds.has(pack.id)).flatMap((pack) => pack.skills),
    ...(entry?.access === "free" ? entry.skills : []),
  ].map((skill) => [skill.name, skill.body]));
  return skills.map((skill, i) => {
    const body = bodies.get(skill.name);
    const apps = (skill.requires.apps ?? []).map((id) => APP_NAMES[id] ?? id);
    const connections = apps.length
      ? `<p class="skill-connections">${vi ? "Kết nối" : "Connections"} · ${esc(apps.join(", "))}</p>`
      : "";
    const heading = `<strong>${esc(skill.displayName)}</strong><span>${esc(skill.description)}</span>`;
    if (!body) return `<div class="skill-summary">${heading}${connections}</div>`;
    return `<details class="skill-method"${i === 0 ? " open" : ""}><summary><span>${heading}</span>${lucide("chevron-down",16)}</summary>
      <div><small>${vi ? "Cách bot thực hiện" : "How the bot works"}</small>${mdLite(body)}${connections}</div></details>`;
  }).join("");
}
function botSheet(t, tpl) {
  const vi = t.lang === "vi",
    sections = [];
  const skills = tpl.skills ?? [],
    routines = tpl.routines ?? [];
  const apps = tpl.integrations;
  const requirements = [
    ...new Set(
      [...skills, ...routines].flatMap(({ requires }) => [
        ...(requires.plugins ?? []),
        ...(requires.modelCapabilities ?? []),
        ...(requires.computerKind ? [requires.computerKind] : []),
      ]),
    ),
  ];
  const label = (v, e) => (vi ? v : e);
  const groups = packages.collections.filter((g) => g.templates.includes(tpl.id));
  const list = (items) => `<ul>${items.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`;
  const addSection = (id, title, body) => sections.push({ id, title, body });
  addSection(
    "overview",
    label("Tổng quan", "Overview"),
    `<p class="sheet-intro">${esc(tpl.description)}</p>${tpl.sample ? `<div class="bot-output"><strong>${esc(t.pages.kho.sample)}</strong>${mdLite(tpl.sample)}</div>` : ""}${groups.map((g) => `<a class="collection-link" href="${t.path}kho-bot/bo/${esc(g.id)}/">${label("Bộ bot", "Collection")} · ${esc(g.name)} ${lucide("arrow-right",16)}</a>`).join("")}`,
  );
  const tasks = tpl.firstTasks ?? [];
  if (tpl.setup.length || tpl.setupKnowledge.length || tasks.length || requirements.length)
    addSection(
      "setup",
      label("Kiến thức thiết lập", "Setup knowledge"),
      `${tpl.setup.length ? list(tpl.setup) : ""}${requirements.length ? `<h3>${label("Cần chuẩn bị", "Requirements")}</h3>${list(requirements.map((value) => ({ desktop: label("Máy bot có màn hình", "Bot computer with a desktop"), "image-generation": label("Model tạo ảnh", "Image generation model") })[value] ?? value))}` : ""}${tpl.setupKnowledge.map((k) => `<h3>${esc(k.title)}</h3><p>${esc(k.content)}</p>`).join("")}${tasks.length ? `<h3>${label("Việc đầu tiên có thể giao", "Try asking")}</h3>${list(tasks)}` : ""}`,
    );
  if (skills.length)
    addSection(
      "skills",
      label("Kỹ năng", "Skills"),
      skillPanel(tpl, skills, vi),
    );
  if (routines.length)
    addSection(
      "routines",
      label("Lịch tự động", "Routines"),
      `<p>${esc(t.pages.kho.paused)}</p><dl>${routines.map((r) => `<div><dt>${esc(r.name)}</dt><dd>${esc(r.description !== r.name ? r.description ?? "" : "")}</dd><dd>${esc(scheduleText({ routines: [r] }, t.lang) ?? "")}</dd></div>`).join("")}</dl>`,
    );
  addSection(
      "connections",
      label("Kết nối", "Connections"),
      apps.length ? `<div class="connection-list">${apps.map((a) => `<span>${logos.has(a) ? `<img width="18" height="18" src="/img/connectors/${a}.svg" alt="">` : ""}${esc(APP_NAMES[a] ?? a)}</span>`).join("")}</div>` : `<p>${label("Bạn có thể giao việc cho bot này mà chưa cần kết nối ứng dụng.", "You can use this bot without connecting an app.")}</p>`,
    );
  return `<article class="bot-sheet" data-bot-sheet><header>${portrait(tpl, 90)}<div><h1 id="bot-title">${esc(displayName(tpl))}</h1><p>${esc(publisher(tpl))}${tpl.demo ? " · " + label("Mẫu", "Demo") : ""} · v${esc(tpl.version)} · ${skills.length} ${label("kỹ năng", "skills")} · ${routines.length} ${label("lịch", "routines")} · ${esc(access(t, tpl))}</p></div>
    <div class="sheet-actions"><button type="button" data-share-bot class="btn btn-ghost btn-sm">${lucide("copy",16)}<span>${label("Sao chép liên kết", "Copy link")}</span></button>${add(t, tpl)}<button class="sheet-close icon-btn" data-close-bot aria-label="${label("Đóng", "Close")}" hidden>${lucide("x",18)}</button></div></header>
    <div class="sheet-layout"><nav data-sheet-tabs aria-label="${label("Nội dung bot", "Bot details")}" hidden>${sections.map((s) => `<button type="button" id="tab-${s.id}" aria-controls="bot-${s.id}">${lucide(({overview:"layout-template",setup:"book-open",skills:"layers",routines:"clock",connections:"network"})[s.id],16)}<span>${s.title}</span></button>`).join("")}</nav>
    <div class="sheet-scroll">${sections.map((s) => `<section data-bot-panel id="bot-${s.id}"><h2>${s.title}</h2>${s.body}</section>`).join("")}</div></div></article>`;
}
export function botPages(t, preview, shell) {
  const entries = templates(t, preview);
  const back = `<a class="market-back" href="${t.path}kho-bot/">${lucide("arrow-left",16)} ${t.lang === "vi" ? "Kho bot" : "Bot marketplace"}</a>`;
  const details = entries.map((tpl) => {
    const slug = "kho-bot/" + tpl.id + "/";
    return [
      slug,
      shell(t, {
        slug,
        title: displayName(tpl) + " · VNBot",
        description: tpl.description,
        image: portraitPath(tpl),
        body: `<div class="w detail-page">${back}${botSheet(t, tpl)}</div>`,
      }),
    ];
  });
  const collections = packages.collections.map((g) => {
    const slug = "kho-bot/bo/" + g.id + "/",
      members = g.templates.map((id) => entries.find((tpl) => tpl.id === id)).filter(Boolean);
    return [
      slug,
      shell(t, {
        slug,
        title: g.name + " · VNBot",
        description: members.map((tpl) => tpl.name).join(" · "),
        body: `<section class="w market">${back}<h1>${esc(g.name)}</h1><ul class="bot-rows">${members.map((tpl) => botRow(t, tpl)).join("")}</ul><dialog class="bot-dialog" aria-labelledby="bot-title"></dialog></section>`,
      }),
    ];
  });
  return [...details, ...collections];
}
