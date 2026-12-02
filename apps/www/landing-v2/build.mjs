// Builds landing v2 into dist/ (Vietnamese at /, English at /en/) and a single Worker module that
// serves it with the files embedded. Run: node apps/www/landing-v2/build.mjs
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { demoCatalog, catalogShelf, catalog, catalogV2, packages, market, botPages } from "./catalog.mjs";
import { discovery, discoveryFooter } from "./discovery.mjs";
import { campaign, guidePages, guidesRoot } from "./guides.mjs";
import { downloadOptions } from "./distribution.mjs";
import { esc } from "./html.mjs";
import { en, vi } from "./content.mjs";
import { enPages, viPages } from "./pages.mjs";

vi.pages = viPages;
en.pages = enPages;

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../../..");
const pub = join(here, "../public/landing");
const brand = join(here, "../../web/public/brand");
const avatarsDir = join(repoRoot, "packages/ui-web/src/vnbot-avatars");
const demoDir = join(here, "demo");
const dist = join(here, "dist");

const revision = (name) => createHash("sha256").update(readFileSync(join(here, name))).digest("hex").slice(0, 12);
const stylesheet = ["styles.css", "market.css", "guides.css"].map(f => readFileSync(join(here, f),"utf8")).join("\n");
const styleRevision = createHash("sha256").update(stylesheet).digest("hex").slice(0,12);
const scriptRevision = revision("app.js");

const DEMO_ICONS = [
  "search", "bell", "panel-left-close", "plus", "settings", "chevron-down", "chevron-right",
  "phone", "arrow-up", "more-horizontal", "x", "maximize-2", "clock", "message-square",
  "check", "shopping-bag", "headphones", "pen-line", "calculator",
  // Kho bot (same icons as the app's dialog) and page icons
  "sun", "inbox", "git-pull-request", "telescope", "layout-template", "lock",
  "users", "monitor", "book-open", "shield-check",
];
const DEMO_SHAPES = ["sen", "aodai", "chung", "ran"];
// --preview builds the reviewer copy for the preview Worker: items still waiting on a ticket
// (`pending` in content.mjs) are shown with a "Mẫu" tag. The vnbot.run build leaves them out.
const PREVIEW = process.argv.includes("--preview");
// The preview copy may point sign-up at a staging address given at build time, so a reviewer can
// walk the trial; the address never lives in the repository.
if (PREVIEW && process.env.LANDING_PREVIEW_START_URL) vi.links.start = process.env.LANDING_PREVIEW_START_URL; // vi and en share one links object

function loadDemoIcons() {
  const pnpmDir = join(repoRoot, "node_modules/.pnpm");
  const pkg = readdirSync(pnpmDir).find((d) => d.startsWith("lucide-react@"));
  if (!pkg) throw new Error("lucide-react not found in node_modules/.pnpm");
  const dir = join(pnpmDir, pkg, "node_modules/lucide-react/dist/esm/icons");
  const out = {};
  for (const name of DEMO_ICONS) {
    let src = readFileSync(join(dir, `${name}.mjs`), "utf8");
    const alias = src.match(/from\s+['"]\.\/([^'"]+\.mjs)['"]/);
    if (alias && !src.includes("__iconData")) src = readFileSync(join(dir, alias[1]), "utf8");
    const match = src.match(/const __iconData = (\{[\s\S]*?\r?\n\});/);
    if (!match) throw new Error(`Failed to parse lucide icon: ${name}`);
    const { node: nodes } = new Function(`return (${match[1]})`)();
    out[name] = nodes
      .map(([tag, attrs]) => {
        const a = Object.entries(attrs)
          .filter(([k]) => k !== "key")
          .map(([k, v]) => `${k}="${esc(v)}"`)
          .join(" ");
        return `<${tag}${a ? " " + a : ""}/>`;
      })
      .join("");
  }
  return out;
}

function loadDemoAvatars() {
  return Object.fromEntries(
    DEMO_SHAPES.map((shape) => [shape, readFileSync(join(avatarsDir, `${shape}.svg`), "utf8").trim()]),
  );
}

const DEMO_ICON_MAP = loadDemoIcons();
const DEMO_AVATAR_MAP = loadDemoAvatars();
const APP_CSS_FILES = [
  "index-CFT4Okwx.css",
  "src-BmTIYadF.css",
  "markdown-uEAkazhJ.css",
  "primitives-CuR7VhTK.css",
];

const MASCOT_CARD = {
  sen: "sen/prop-256.webp",
  aodai: "aodai/prop-256.webp",
  non: "non/prop-256.webp",
  chung: "chung/prop-256.webp",
  longden: "longden/bounce-256.webp",
  tre: "tre/prop-256.webp",
  suong: "suong/prop-256.webp",
  ran: "ran/tilt-256.webp",
};

const APP_LOGOS = [
  ["gmail", "Gmail", "#EA4335"],
  ["googlesheets", "Google Sheets", "#34A853"],
  ["googledrive", "Google Drive", "#4285F4"],
  ["googlecalendar", "Google Calendar", "#4285F4"],
  ["telegram", "Telegram", "#26A5E4"],
  ["slack", "Slack", "#4A154B"],
  ["whatsapp", "WhatsApp", "#25D366"],
  ["notion", "Notion", null],
  ["github", "GitHub", null],
  ["facebook", "Facebook", "#0866FF"],
  ["tiktok", "TikTok", null],
];
const AI_LOGOS = [
  ["openai", "ChatGPT", null],
  ["claude", "Claude", "#D97757"],
  ["googlegemini", "Gemini", "#8E75B2"],
  ["x", "Grok", null],
];
const logoPath = (name) =>
  readFileSync(join(here, "assets/logos", `${name}.svg`), "utf8").match(/<path d="([^"]+)"/)[1];
const chip = ([name, label, color], extra = "") =>
  `<span class="chip"><svg viewBox="0 0 24 24" aria-hidden="true" fill="${color ?? "currentColor"}"><path d="${logoPath(name)}"/></svg>${esc(label)}${extra}</span>`;

const ICON = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 12l2 2 4-4"/><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15l3 3 3-3"/></svg>',
  plug: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/></svg>',
};
const zaloChip = (t) =>
  `<span class="chip"><svg viewBox="0 0 24 24" aria-hidden="true" fill="#0068FF"><path d="${logoPath("zalo")}"/></svg>${esc(t.integrations.zalo)}</span>`;


function demoPage(t) {
  const payload = {
    ...t.demo,
    catalog: demoCatalog(t, PREVIEW),
    avatars: DEMO_AVATAR_MAP,
    icons: DEMO_ICON_MAP,
  };
  const cssLinks = APP_CSS_FILES.map((f) => `<link rel="stylesheet" href="/demo/app-css/${f}">`).join("\n");
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>VNBot Demo</title>
<script>try{var s=localStorage.getItem("vnbot-theme");var d=s==="dark"||(s!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";document.documentElement.style.colorScheme=d?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";document.documentElement.style.colorScheme="light";}</script>
${cssLinks}
<style>
@font-face{font-family:BVP;src:url(/fonts/bvp-Regular.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:BVP;src:url(/fonts/bvp-SemiBold.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:BVP;src:url(/fonts/bvp-Bold.woff2) format("woff2");font-weight:700;font-display:swap}
:root{--font-sans:BVP,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
html,body,#root{height:100%;margin:0;overflow:hidden}
.chat-top-fade{height:68px!important;background:linear-gradient(to bottom,var(--background) 0%,var(--background) 54%,color-mix(in srgb,var(--background) 82%,transparent) 76%,transparent 100%)!important}
.demo-side-panel{display:none;width:292px}
@media (min-width:980px){.demo-side-panel{display:flex}}
[data-theme="dark"] .dm-light{display:none}
[data-theme="light"] .dm-dark{display:none}
.dm-pop{animation:dmPop .24s cubic-bezier(.22,1,.36,1) both}
@keyframes dmPop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.dm-win{height:100%;display:flex;flex-direction:column;background:#1a1a18;color:#e9e4d8}
.dm-win-bar{display:flex;align-items:center;gap:4px;padding:6px 8px;background:#242421;border-bottom:1px solid rgba(255,255,255,.07);font-size:10px;color:#b8b5aa}
.dm-win-bar i{width:6px;height:6px;border-radius:50%;background:#55534c;display:inline-block}
.dm-win-bar span{margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dm-win-body{flex:1;padding:7px;background:#f5f2ea;overflow:hidden;display:flex;flex-direction:column}
[data-theme="dark"] .dm-win-body{background:#181816}
.dm-sheet{display:grid;grid-template-columns:1.25fr .85fr .9fr;gap:2px;font-size:9.5px;line-height:1.25;color:#232320}
[data-theme="dark"] .dm-sheet{color:#e6e3da}
.dm-cell{background:#fff;border-radius:3px;padding:3.5px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:dmPop .22s ease both}
[data-theme="dark"] .dm-cell{background:#242422}
.dm-cell-h{background:#6d7c3d;color:#fff;font-weight:600}
[data-theme="dark"] .dm-cell-h{background:#7d8e4b;color:#11140a}
.dm-post{height:100%;display:flex;flex-direction:column;border-radius:7px;overflow:hidden;background:#fff;border:1px solid rgba(0,0,0,.06)}
[data-theme="dark"] .dm-post{background:#242422;border-color:rgba(255,255,255,.08)}
.dm-post-pic{flex:1;min-height:54px;white-space:pre-line;background:radial-gradient(circle at 28% 30%,#f2c46d,transparent 46%),linear-gradient(135deg,#6d7c3d,#9eb068);display:grid;place-items:center;text-align:center;color:#fff;font-weight:700;font-size:11px;line-height:1.25;padding:6px}
.dm-post-txt{margin:0;padding:6px 8px;font-size:9.5px;line-height:1.35;color:#2b2b28;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
[data-theme="dark"] .dm-post-txt{color:#dedbd2}
.dm-sample p{margin:0}.dm-sample ul{margin:2px 0 0;padding-left:16px}.dm-sample li{margin:0}
@media (prefers-reduced-motion:reduce){.dm-pop,.dm-cell{animation:none!important}}
</style>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="demo-data">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>
<script src="/demo/demo.js" defer></script>
</body>
</html>
`;
}

const lucide = (name, size = 20) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DEMO_ICON_MAP[name] ?? ""}</svg>`;

// ---- Page shell ----
const pageOn = (page) => Boolean(page) && (!page.pending || PREVIEW);
const routes = [
  ["kho-bot/", "kho", khoPage],
  ["bang-gia/", "pricing", pricingPage],
  ["doanh-nghiep/", "business", businessPage],
  ["tu-van-hanh/", "selfHost", selfHostPage],
  ["co-gi-moi/", "news", newsPage],
];
const pageBySlug = (t) => Object.fromEntries(routes.map(([slug, key]) => [slug, t.pages[key]]));
const href = (t, slug) => `${t.path}${slug}`;
const teamHref = t => href(t, pageOn(t.pages.pricing) ? "bang-gia/#plan-team" : "doanh-nghiep/#plan-team");
const tag = (t, item) => (item?.pending && PREVIEW ? ` <span class="tag-sample">${esc(t.preview.badge)}</span>` : "");
const visible = (item) => !item?.pending || PREVIEW;

function downloads(t) {
  const vi=t.lang==="vi";
  return `<details name="navigation" data-flyout class="download-menu"><summary>${vi?"Tải VNBot":"Download VNBot"} <span aria-hidden="true">⌄</span></summary><div class="flyout download-options">${downloadOptions(t.lang).map(item=>item.href?`<a href="${esc(item.href)}"${item.id==="hostinger"?' rel="sponsored noopener"':""}>${esc(item.label)} <span aria-hidden="true">↗</span></a>`:`<span class="unavailable">${esc(item.label)}<small>${vi?"Chưa có bản Docker công khai":"Public Docker release pending"}</small></span>`).join("")}<a href="${t.path}hostinger/install/">${vi?"Hướng dẫn cài trên VPS":"VPS installation guide"} →</a></div></details>`;
}
function navLinks(t, slug) {
  const vi=t.lang==="vi", pages=pageBySlug(t);
  const destination=n=>pageOn(pages[n.slug])?href(t,n.slug):n.fallback?t.path+n.fallback:null;
  const link=(label,url)=>url?`<a href="${esc(url)}"${url===href(t,slug)?' aria-current="page"':""}>${esc(label)}</a>`:"";
  const product=t.pages.nav.filter(n=>n.slug!=="bang-gia/").map(n=>link(n.label,destination(n))).join("");
  const resource=[[vi?"Hướng dẫn VPS":"VPS guides",href(t,guidesRoot)],[vi?"Nhà cung cấp AI":"AI providers",href(t,"nha-cung-cap/")],[vi?"So sánh":"Compare",href(t,"so-sanh/")],[t.nav.help,t.links.help]];
  const pricing=t.pages.nav.find(n=>n.slug==="bang-gia/");
  return `<details class="nav-mega" name="navigation" data-flyout><summary>${vi?"Khám phá":"Explore"} <span aria-hidden="true">⌄</span></summary><div class="flyout mega-panel">
    <div><strong>${vi?"Sản phẩm":"Product"}</strong>${product}</div><div><strong>${vi?"Tài nguyên":"Resources"}</strong>${resource.map(([label,url])=>link(label,url)).join("")}</div>
    <a class="mega-feature" href="${t.path}kho-bot/"><img src="/img/mascots/sen/prop-256.webp" alt="" width="70" height="70"><b>${vi?"Tìm bot cho đội của bạn":"Find your next teammate"} →</b></a></div></details>${link(vi?"Kho bot":"Marketplace",href(t,"kho-bot/"))}${link(pricing.label,destination(pricing))}${downloads(t)}`;
}
function footerLinks(t, group) {
  const pages = pageBySlug(t);
  return group.links
    .map((l) => {
      if (l.downloads) return downloads(t);
      if (l.help) return `<a href="${t.links.help}">${esc(l.label)}</a>`;
      if (l.aiking) return `<a href="${t.links.aiking}" rel="noopener">${esc(l.label)}</a>`;
      return pageOn(pages[l.slug]) ? `<a href="${href(t, l.slug)}">${esc(l.label)}</a>` : "";
    })
    .join("");
}

function startButtons(t) {
  return `<div class="cta">
      <div class="cta-col"><a class="btn btn-primary" href="${t.links.start}">${esc(t.hero.start)} ${ICON.arrow}</a><span class="note">${esc(t.hero.startNote)}</span></div>
      <div class="cta-col cta-download">${downloads(t)}</div>
    </div>`;
}

function closingBand(t, title, sub) {
  return `<section><div class="w">
  <div class="closing rv">
    <h2>${esc(title)}</h2><p>${esc(sub)}</p>
    ${startButtons(t)}
    <div class="mascots" aria-hidden="true">${["ran", "sen", "longden", "non", "chung", "tre", "suong", "aodai"].map((m) => `<img src="/img/mascots/${m}/jump-128.webp" alt="" width="96" height="96" loading="lazy">`).join("")}</div>
  </div>
</div></section>`;
}

function shell(t, { slug = "", title, description, image = "/landing/img/og.jpg", body }) {
  const url = `https://vnbot.run${t.path}${slug}`;
  const otherHref = `${t.other.href}${slug}`;
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${PREVIEW ? '<meta name="robots" content="noindex">' : ""}
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="vi" href="https://vnbot.run/${slug}">
<link rel="alternate" hreflang="en" href="https://vnbot.run/en/${slug}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="https://vnbot.run${esc(image)}">
<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#161616" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/bvp-ExtraBold.woff2" as="font" type="font/woff2" crossorigin>
<script>document.documentElement.classList.add("js");try{var s=localStorage.getItem("vnbot-theme");if(s==="light"||s==="dark")document.documentElement.dataset.theme=s}catch(e){}</script>
<link rel="stylesheet" href="/styles.css?v=${styleRevision}">
</head>
<body>
<a class="skip" href="#main">${t.lang === "vi" ? "Bỏ qua tới nội dung" : "Skip to content"}</a>
<header class="hdr"><div class="w glass-bar">
  <a class="brand" href="${t.path}" aria-label="VNBot"><img class="theme-light-only" src="/brand/wordmark-light.svg" alt="VNBot" width="100" height="30"><img class="theme-dark-only" src="/brand/wordmark-dark.svg" alt="VNBot" width="100" height="30"></a>
  <nav class="nav" aria-label="${t.lang === "vi" ? "Chính" : "Main"}">${navLinks(t, slug)}</nav>
  <div class="hdr-actions">
    <a class="lang" href="${otherHref}" hreflang="${t.lang === "vi" ? "en" : "vi"}">${esc(t.other.label)}</a>
    <button class="icon-btn" type="button" data-theme-toggle aria-label="${esc(t.nav.theme)}"><span class="theme-light-only">${ICON.moon}</span><span class="theme-dark-only">${ICON.sun}</span></button>
    <a class="btn btn-primary btn-sm" href="${t.links.start}">${esc(t.hero.start)}</a>
    <details class="menu" data-flyout><summary class="icon-btn" aria-label="${esc(t.nav.menu)}">${ICON.menu}</summary>
      <div class="menu-panel">${navLinks(t, slug)}<a href="${otherHref}">${esc(t.other.label)}</a><a href="${t.links.start}">${esc(t.hero.start)}</a></div>
    </details>
  </div>
</div></header>
${PREVIEW ? `<p class="preview-note">${esc(t.preview.note)}</p>` : ""}
<main id="main">
${body}
</main>

<footer><div class="w">
  <div class="ft">
    <div>
      <a class="brand" href="${t.path}" aria-label="VNBot"><img class="theme-light-only" src="/brand/wordmark-light.svg" alt="VNBot" width="94" height="28"><img class="theme-dark-only" src="/brand/wordmark-dark.svg" alt="VNBot" width="94" height="28"></a>
      <p class="ft-tagline">${esc(t.footer.tagline)}</p>
      <p class="by">${esc(t.footer.by)} <a href="${t.links.aiking}" rel="noopener">AIKING</a></p>
      <div class="socials">
        <a href="${t.links.fanpage}" rel="noopener" aria-label="${esc(t.footer.fanpage)}"><svg viewBox="0 0 24 24" fill="#0866FF" aria-hidden="true"><path d="${logoPath("facebook")}"/></svg></a>
        <a href="${t.links.zaloGroup}" rel="noopener" aria-label="${esc(t.footer.zalo)}"><svg viewBox="0 0 24 24" fill="#0068FF" aria-hidden="true"><path d="${logoPath("zalo")}"/></svg></a>
      </div>
    </div>
    <div><h4>${esc(t.pages.footer.product.title)}</h4>${footerLinks(t, t.pages.footer.product)}</div>
    <div><h4>${esc(t.pages.footer.business.title)}</h4>${footerLinks(t, t.pages.footer.business)}</div>
    ${discoveryFooter(t)}
    <div><h4>${t.lang === "vi" ? "Tài nguyên" : "Resources"}</h4><a href="${t.links.help}">${esc(t.nav.help)}</a><a href="${href(t,guidesRoot)}">${t.lang === "vi" ? "Hướng dẫn VPS" : "VPS guides"}</a></div>
    <div><h4>${t.lang==="vi"?"Hệ sinh thái":"Ecosystem"}</h4><a href="${t.links.store}" rel="noopener">${esc(t.footer.store)}</a><a href="${t.links.zaloGroup}" rel="noopener">${esc(t.footer.zalo)}</a><a href="${t.links.fanpage}" rel="noopener">${esc(t.footer.fanpage)}</a></div>
    <div><h4>${t.lang==="vi"?"Pháp lý":"Legal"}</h4><a href="https://www.hostinger.com/vn/legal/referral-program-agreement">${t.lang==="vi"?"Điều khoản ưu đãi Hostinger":"Hostinger referral terms"}</a></div>
  </div>
  <div class="ft-bottom"><span>${esc(t.footer.rights)}</span><span><a href="/${slug}">Tiếng Việt</a> · <a href="/en/${slug}">English</a></span></div>
</div></footer>
<script src="/app.js?v=${scriptRevision}" defer></script>
</body>
</html>
`;
}

// ---- Shared blocks ----
function orgMock(team) {
  return `<div class="org rv">
    <div class="org-head"><span class="org-logo" aria-hidden="true">${esc(team.org.split(" ").map((w) => w[0]).slice(0, 2).join(""))}</span><b>${esc(team.org)}</b></div>
    ${team.spaces.map((s) => `<div class="org-space"><span class="org-name">${esc(s.name)}</span><span class="org-bots">${s.bots.map((b) => `<img src="/img/mascots/${b}/jump-128.webp" alt="" width="30" height="30" loading="lazy">`).join("")}</span><span class="org-people">${s.people} ${esc(team.peopleLabel)}</span></div>`).join("")}
  </div>`;
}

function planCta(t, p) {
  if (p.cta === "download") return `<div class="pc-download">${downloads(t)}</div>`;
  if (p.cta === "aiking") return `<a class="btn btn-ghost" href="${t.links.aiking}" rel="noopener">${esc(p.ctaLabel)}</a>`;
  const url = new URL(t.links.start);
  url.searchParams.set("plan", p.key);
  url.searchParams.set("interval", "month");
  return `<a data-plan-cta class="btn ${p.highlight ? "btn-primary" : "btn-ghost"}" href="${esc(url.href)}">${esc(p.ctaLabel)} ${ICON.arrow}</a>`;
}

function priceCard(t, p, showPrice = true) {
  const pr = t.pages.pricing;
  const gifts = (p.gifts ?? []).filter(visible);
  const amount = showPrice || !p.priceYear ? p.price : t.plans.cloud.priceFallback;
  const price = showPrice && p.priceYear
    ? `<div class="pc-price"><span data-price-month>${esc(amount)}<small>${esc(pr.per.month)}</small></span><span data-price-year hidden>${esc(p.priceYear)}<small>${esc(pr.per.year)}</small></span></div>`
    : `<div class="pc-price">${esc(amount)}</div>`;
  return `<div id="plan-${esc(p.key)}" class="pc${p.highlight ? " hl" : ""} rv">
    <h3>${esc(p.name)}${showPrice && p.priceYear ? tag(t, { pending: "gia" }) : ""}</h3>
    <p class="pc-lead">${esc(p.lead)}</p>
    ${price}
    <ul class="pc-list">${p.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    ${gifts.length ? `<div class="pc-gift"><span class="pc-gift-label">${esc(pr.gifts)}</span>${gifts.map((g) => `<span>${esc(g.text)}${tag(t, g)}</span>`).join("")}</div>` : ""}
    ${planCta(t, p)}
  </div>`;
}

function faqList(items) {
  return `<div class="faq">${items.map((f) => `<details class="rv"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div>`;
}

function pageHero({ eyebrow, h1, sub }, extra = "") {
  return `<section class="page-hero${extra ? " billing-hero" : ""}"><div class="w">
  <span class="eyebrow">${esc(eyebrow)}</span>
  <h1>${esc(h1)}</h1>
  ${sub ? `<p class="sub">${esc(sub)}</p>` : ""}${extra}
</div></section>`;
}

// ---- Home ----
function ecosystem(t) {
  const { items, eyebrow, title, workshop, workshopAlt, resource } = t.ecosystem;
  const store = items.find((item) => item.key === "store");
  const destinations = { community: t.links.zaloGroup, help: t.links.help, hostinger: href(t, "tu-van-hanh/") };
  return `<section id="ecosystem"><div class="w">
    <header class="eco-heading"><img src="/brand/aiking-group.webp" alt="" width="56" height="54" loading="lazy">
      <div><span class="kicker">${esc(eyebrow)}</span><h2>${esc(title)}</h2></div></header>
    <div class="eco"><article class="store-feature">
      <h3>${esc(store.title)}</h3><p>${esc(store.text)}</p>
      <a class="store-cover" href="${t.links.store}?view=store&amp;resource=AIK-DOC-001">
        <img src="/img/store-banner-guide.webp" width="800" height="274" alt="" loading="lazy">
        <span>${esc(resource)} ${ICON.arrow}</span></a>
      <a class="eco-link" href="${t.links.store}">${esc(store.cta)} ${ICON.arrow}</a>
    </article>
    <div class="eco-index"><a class="workshop" href="${t.links.workshop}">
      <img src="/img/aiking-workshop.webp" width="900" height="507" loading="lazy" alt="${esc(workshopAlt)}">
      <span>${esc(workshop)} ${ICON.arrow}</span></a>
      ${items.filter((item) => item !== store && item.key !== "hostinger" && visible(item)).map((item) => `<a class="eco-item" href="${destinations[item.key]}">
        <h3>${esc(item.title)}${tag(t, item)}</h3><p>${esc(item.text)}</p><span class="eco-link">${esc(item.cta)} ${ICON.arrow}</span></a>`).join("")}
    </div></div>
  </div></section>`;
}

function home(t) {
  const appRows = APP_LOGOS.map((l) => chip(l)).join("") + zaloChip(t);
  const aiRows = AI_LOGOS.map((l) => chip(l)).join("");
  const a = t.aiPlus;
  const plans = [["local", false], ["cloud", true], ["self", false]].filter(([k]) => t.plans[k] && visible(t.plans[k]));
  const body = `<section class="hero"><div class="w hero-grid">
  <div class="hero-copy">
    <span class="eyebrow">${esc(t.hero.eyebrow)}</span>
    <h1>${t.hero.titleHtml}</h1>
    <p class="sub">${esc(t.hero.sub)}</p>
    ${startButtons(t)}
    <ul class="pillars">${t.hero.pillars.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
  </div>
  <div class="demo rv">
    <p class="demo-lead">${esc(t.demo.lead)}</p>
    <div class="tabs" role="tablist">${t.demo.tabs.map((name, i) => `<button class="tab" type="button" role="tab" data-tab aria-selected="${i === 0}">${esc(name)}</button>`).join("")}</div>
    <div class="demo-shell"><iframe class="demo-frame" data-demo-frame src="${t.lang === "vi" ? "/demo/" : "/demo/en/"}" title="${esc(t.hero.demoNote)}" loading="eager"></iframe></div>
    <p class="demo-note">${esc(t.hero.demoNote)}</p>
  </div>
</div></section>

<section id="integrations" class="logos alt"><div class="w">
  <p class="logos-title rv">${esc(t.integrations.title)}</p>
  <div class="marquee" aria-label="${esc(t.integrations.apps)}"><div class="marquee-track">${appRows}${appRows.replaceAll('<span class="chip">', '<span class="chip" aria-hidden="true">')}</div></div>
  <div class="marquee rev" aria-label="${esc(t.integrations.ai)}"><div class="marquee-track">${aiRows.repeat(3)}${aiRows.repeat(3).replaceAll('<span class="chip">', '<span class="chip" aria-hidden="true">')}</div></div>
</div></section>

<section id="ai"><div class="w">
  <div class="sec-head rv"><span class="kicker">${esc(a.eyebrow)}</span><h2>${esc(a.title)}</h2></div>
  <div class="product-bento">
    <div class="brain rv"><div class="brain-portrait" aria-hidden="true"><img src="/img/mascots/non/prop-256.webp" width="110" height="110" alt=""></div>
      <span class="brain-label">${esc(a.brain.label)}</span>
      <div class="brain-chips">${aiRows}</div>
      <p>${esc(a.brain.text)}</p>
    </div>
    <article class="showcase-collab rv"><div><h3>${esc(a.caps[0].title)}</h3><p>${esc(a.caps[0].text)}</p></div><a href="/img/group-${t.lang}.webp" aria-label="${esc(t.features.zoom)}"><img src="/img/group-${t.lang}.webp" width="960" height="496" loading="lazy" alt="${esc(t.features.figure)}"></a></article>
    <article class="showcase-routine rv"><div class="routine-face"><img src="/img/mascots/chung/prop-256.webp" alt="" width="60" height="60"><time datetime="07:30">07:30</time></div><h3>${esc(a.caps[2].title)}</h3><p>${esc(a.caps[2].text)}</p></article>
    <div class="bento-index">${[1,3,4,5].map(i=>a.caps[i]).map(c=>`<div><span class="cap-icon">${lucide(c.icon,19)}</span><div><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p></div></div>`).join("")}</div>
  </div>
  <p class="aiplus-foot rv">${esc(a.foot)}</p>
</div></section>

<section id="features" class="alt"><div class="w roles">
  <div class="role-intro">
    <span class="kicker">${esc(t.features.eyebrow)}</span><h2>${esc(t.features.title)}</h2><p class="lead">${esc(t.features.sub)}</p>
    <div class="role-portraits" aria-hidden="true">${["sen","tre","ran"].map(m=>`<img src="/img/mascots/${MASCOT_CARD[m]}" alt="" width="105" height="105" loading="lazy">`).join("")}</div>
  </div>
  <div class="roster">${t.features.items.map((f,i) => `<details name="role"${i === 0 ? " open" : ""}><summary><img src="/img/mascots/${MASCOT_CARD[f.mascot]}" alt="" width="56" height="56" loading="lazy">${esc(f.title)}</summary><p>${esc(f.text)}</p></details>`).join("")}</div>
</div></section>

<section id="kho"><div class="w">
  <div class="sec-head rv"><span class="kicker">${esc(t.kho.eyebrow)}</span><h2>${esc(t.kho.title)}</h2><p>${esc(t.kho.sub)}</p></div>
  ${catalogShelf(t, PREVIEW)}
  <p class="center"><a class="btn btn-ghost" href="${href(t, "kho-bot/")}">${esc(t.kho.more)} ${ICON.arrow}</a></p>
</div></section>

<section id="team" class="alt"><div class="w split">
  <div class="split-text rv">
    <span class="kicker">${esc(t.team.eyebrow)}</span>
    <h2>${esc(t.team.title)}</h2>
    <p class="lead">${esc(t.team.sub)}</p>
    <ul class="checks">${t.team.items.filter(visible).map((it) => `<li><b>${esc(it.title)}${tag(t, it)}</b><span>${esc(it.text)}</span></li>`).join("")}</ul>
    <div class="split-actions"><a class="btn btn-ghost" href="${teamHref(t)}">${esc(t.team.cta)}</a><a class="btn btn-ghost" href="${href(t, "doanh-nghiep/")}">${esc(t.team.more)} ${ICON.arrow}</a></div>
  </div>
  ${orgMock(t.team)}
</div></section>

<section id="trust"><div class="w editorial">
  <div class="sec-head rv"><span class="kicker">${esc(t.trust.eyebrow)}</span><h2>${esc(t.trust.title)}</h2></div>
  <div class="trust-list">${t.trust.items.map((it, i) => `<div class="trust-item rv"><span class="cap-icon">${[ICON.lock, ICON.hand, ICON.plug, ICON.file][i]}</span><div><h3>${esc(it.title)}</h3><p>${esc(it.text)}</p></div></div>`).join("")}</div>
</div></section>

<section id="plans" class="alt"><div class="w">
  <div class="sec-head rv"><span class="kicker">${esc(t.plans.eyebrow)}</span><h2>${esc(t.plans.title)}</h2></div>
  <div class="plans n${plans.length}">${plans
    .map(([k, hl]) => {
      const p = t.plans[k];
      const price = p.pricePending && !PREVIEW ? p.priceFallback : p.price;
      const action =
        k === "local"
          ? downloads(t)
          : k === "cloud"
            ? `<a class="btn btn-primary" href="${t.links.start}">${esc(t.hero.start)} ${ICON.arrow}</a>`
            : `<a class="btn btn-ghost" href="${href(t, p.slug)}">${esc(p.cta)} ${ICON.arrow}</a>`;
      return `<div class="plan${hl ? " cloud" : ""} rv"><h3>${esc(p.name)}${tag(t, p)}</h3><div class="price">${esc(price)}${p.pricePending ? tag(t, { pending: p.pricePending }) : ""}</div><p>${esc(p.text)}</p><ul>${p.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${action}</div>`;
    })
    .join("")}
  </div>
  ${pageOn(t.pages.pricing) ? `<p class="center"><a href="${href(t, "bang-gia/")}">${esc(t.plans.full)} ${ICON.arrow}</a></p>` : ""}
</div></section>

${ecosystem(t)}
<div class="w">${campaign(t)}</div>

<section id="faq" class="alt"><div class="w editorial">
  <div class="sec-head rv"><span class="kicker">${esc(t.faq.eyebrow)}</span><h2>${esc(t.faq.title)}</h2></div>
  ${faqList(t.faq.items)}
</div></section>

${closingBand(t, t.closing.title, t.closing.sub)}`;
  return shell(t, { title: t.meta.title, description: t.meta.description, body });
}

// ---- Deep pages ----
function pricingPage(t) {
  const pr = t.pages.pricing;
  const toggle = `<div class="billing" role="group" aria-label="${esc(pr.monthly)} / ${esc(pr.yearly)}"><button type="button" data-billing="month" aria-pressed="true">${esc(pr.monthly)}</button><button type="button" data-billing="year" aria-pressed="false">${esc(pr.yearly)} <span>${esc(pr.yearlyNote)}</span></button></div>`;
  const body = `${pageHero(pr, toggle)}
<section class="tight"><div class="w">
  <div class="pc-grid">${pr.plans.map((p) => priceCard(t, p)).join("")}</div>
  <div class="tiers rv"><h2 class="tiers-title">${esc(pr.tiers.title)}</h2><div class="tiers-cols">${pr.tiers.cols.filter(visible).map((c) => `<div><h3>${esc(c.title)}${tag(t, c)}</h3><ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}</div></div>
</div></section>
<section class="alt"><div class="w two-col">
  <div class="box rv"><h2>${esc(pr.trial.title)}</h2><ul class="pc-list">${pr.trial.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
  <div class="box rv"><h2>${esc(pr.payment.title)}</h2><ul class="pc-list">${pr.payment.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
</div></section>
<section><div class="w editorial">
  <div class="sec-head rv"><h2>${esc(pr.faqTitle)}</h2></div>
  ${faqList(pr.faq)}
</div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, { slug: "bang-gia/", title: pr.title, description: pr.description, body });
}

function khoPage(t) {
  const k = t.pages.kho;
  const body = `<section class="market-hero"><div class="w"><h1>${t.lang === "vi" ? "Kho bot" : "Bot catalog"}</h1><p>${esc(k.description)}</p></div></section>
<section class="tight"><div class="w">
  ${market(t, PREVIEW)}
  <p class="center"><a href="${t.links.store}" rel="noopener">${esc(k.storeLine)} ${ICON.arrow}</a></p>
</div></section>
${closingBand(t, k.install, k.installHelp)}`;
  return shell(t, { slug: "kho-bot/", title: k.title, description: k.description, body });
}

function businessPage(t) {
  const b = t.pages.business;
  const pr = t.pages.pricing;
  const teamPlans = pr.plans.filter((p) => p.key === "team" || p.key === "business");
  const body = `<section><div class="w split business-intro">
  <div><span class="kicker">${esc(b.eyebrow)}</span><h1>${esc(b.h1)}</h1><p class="lead">${esc(b.sub)}</p>
  <div class="split-actions"><a class="btn btn-primary" href="#team-plans">${esc(b.plansTitle)} ${ICON.arrow}</a>
  <a class="btn btn-ghost" href="${t.links.aiking}">${esc(b.cta)}</a></div></div>
  ${orgMock(t.team)}
</div></section>
<section class="alt"><div class="w editorial">
  <div class="split-text"><h2>${esc(b.orgTitle)}</h2><ul class="checks">${b.orgPoints.map((p) => `<li><span>${esc(p.text)}</span></li>`).join("")}</ul></div>
  <div><h2 class="tiers-title">${esc(b.howTitle)}</h2><div class="trust-list">${b.how.filter(visible).map((h) => `<div class="trust-item"><span class="cap-icon">${lucide(h.icon)}</span><div><h3>${esc(h.title)}${tag(t, h)}</h3><p>${esc(h.text)}</p></div></div>`).join("")}</div></div>
</div></section>
<section id="team-plans"><div class="w">
  <div class="sec-head rv"><h2>${esc(b.plansTitle)}</h2></div>
  <div class="pc-grid two">${teamPlans.map((p) => priceCard(t, p, pageOn(pr))).join("")}</div>
</div></section>
<section class="alt"><div class="w">${faqList(b.faq)}</div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, { slug: "doanh-nghiep/", title: b.title, description: b.description, body });
}

function selfHostPage(t) {
  const s = t.pages.selfHost;
  const body = `${pageHero(s)}
<section class="tight"><div class="w">
  <div class="sec-head rv"><h2>${esc(s.ways.title)}</h2></div>
  <dl class="ways">${s.ways.rows.map((r) => `<div class="way rv"><dt>${esc(r.name)}</dt><dd>${esc(r.text)}</dd></div>`).join("")}</dl>
</div></section>
<section class="alt"><div class="w"><a class="btn btn-ghost" href="${href(t,guidesRoot)}">${t.lang === "vi" ? "Đọc hướng dẫn VPS Hostinger" : "Read the Hostinger VPS guides"} ${ICON.arrow}</a>${campaign(t)}</div></section>
<section><div class="w"><p class="center"><a href="${t.links.aiking}" rel="noopener">${esc(s.help)} ${ICON.arrow}</a></p></div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, { slug: "tu-van-hanh/", title: s.title, description: s.description, body });
}

function newsPage(t) {
  const n = t.pages.news;
  const body = `${pageHero(n)}
<section class="tight"><div class="w">
  ${n.releases.map((r) => `<article class="release rv"><span class="news-tag">${esc(r.tag)}</span><h2>${esc(r.title)}</h2><ul class="pc-list">${r.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></article>`).join("")}
</div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, { slug: "co-gi-moi/", title: n.title, description: n.description, body });
}

function sitePages(t) {
  const pages = [["", home(t)]];
  for (const [slug, key, render] of routes) {
    if (pageOn(t.pages[key])) pages.push([slug, render(t)]);
  }
  return [...pages,...botPages(t,PREVIEW,shell),...discovery(t,shell),...guidePages(t,shell)];
}

rmSync(dist, { recursive: true, force: true });
const write = (path, body) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), body);
};
const copy = (from, to) => {
  mkdirSync(dirname(join(dist, to)), { recursive: true });
  copyFileSync(from, join(dist, to));
};
const urls = [];
for (const t of [vi, en]) {
  for (const [slug, html] of sitePages(t)) {
    write(`${t.path.slice(1)}${slug}index.html`, html);
    urls.push("https://vnbot.run"+t.path+slug);
  }
}
if (!PREVIEW) write("sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url=>`<url><loc>${esc(url)}</loc></url>`).join("")}</urlset>`);
write("robots.txt",PREVIEW?"User-agent: *\nDisallow: /\n":"User-agent: *\nDisallow: /demo/\nSitemap: https://vnbot.run/sitemap.xml\n");
write("kho-bot/catalog.json", JSON.stringify(catalog));
write("kho-bot/catalog-v2.json", JSON.stringify(catalogV2));
write("kho-bot/packages.json", JSON.stringify(packages));
for (const tpl of packages.templates) {
  // The app's fixed SVG anatomy is drawn with its registry's body colour.
  const {shape,body,imagePath} = tpl.avatar;
  if(!/^(sen|non|chung|ran|aodai)$/.test(shape) || !/^#[0-9A-F]{6}$/i.test(body)) throw Error("Invalid catalog avatar");
  const vector=readFileSync(join(avatarsDir,shape+".svg"),"utf8").replace("<svg ",`<svg style="--body:${body}" `);
  write("img/bot-avatar/"+tpl.id+".svg",vector);
  if (!/^\/landing\/img\/mascots\/[a-z]+\/[a-z]+-\d+\.webp$/.test(imagePath)) throw Error("Invalid portrait path");
  copy(join(pub,imagePath.slice("/landing/".length)),imagePath.slice(1));
}
for (const name of readdirSync(join(here,"assets/logos"))) copy(join(here,"assets/logos",name),"img/connectors/"+name);
for (const name of readdirSync(join(here,"assets/hostinger"))) copy(join(here,"assets/hostinger",name),"img/hostinger/"+name);
write("demo/index.html", demoPage(vi));
write("demo/en/index.html", demoPage(en));
write("styles.css",stylesheet);
copy(join(here, "app.js"), "app.js");
copy(join(demoDir, "demo.js"), "demo/demo.js");
for (const f of APP_CSS_FILES) copy(join(demoDir, "app-css", f), `demo/app-css/${f}`);
for (const f of readdirSync(join(pub, "fonts")).filter((f) => f.endsWith(".woff2"))) copy(join(pub, "fonts", f), `fonts/${f}`);
const mascots = new Set([...Object.values(MASCOT_CARD), ..."ran sen longden non chung tre suong aodai".split(" ").map((m) => `${m}/jump-128.webp`)]);
for (const m of mascots) copy(join(pub, "img/mascots", m), `img/mascots/${m}`);
copy(join(brand, "vnbot-wordmark-light.svg"), "brand/wordmark-light.svg");
copy(join(brand, "vnbot-wordmark-dark.svg"), "brand/wordmark-dark.svg");
for (const lang of ["vi", "en"]) copy(join(pub, `img/group-${lang}.webp`), `img/group-${lang}.webp`);
copy(join(here, "assets/store-banner-guide.webp"), "img/store-banner-guide.webp");
copy(join(here, "assets/aiking-workshop.webp"), "img/aiking-workshop.webp");
copy(join(here, "assets/hostinger-logo.svg"), "brand/hostinger-logo.svg");
copy(join(here, "assets/aiking-group.webp"), "brand/aiking-group.webp");
copy(join(pub,"img/og.jpg"), "landing/img/og.jpg");
copy(join(pub, "favicon-32.png"), "favicon-32.png");
copy(join(pub, "apple-touch-icon.png"), "apple-touch-icon.png");
copy(join(pub, "favicon.ico"), "favicon.ico");

// One Worker module with every file embedded, so a deploy is a single script upload.
const TYPES = { txt:"text/plain; charset=utf-8", xml:"application/xml", jpg: "image/jpeg", json: "application/json", html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", svg: "image/svg+xml", webp: "image/webp", png: "image/png", ico: "image/x-icon", woff2: "font/woff2" };
const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
};
walk(dist);
const table = files.map((full) => {
  const path = `/${relative(dist, full)}`.replace(/\/index\.html$/, "/");
  const ext = full.split(".").pop();
  return [path, TYPES[ext] ?? "application/octet-stream", readFileSync(full).toString("base64")];
});
const worker = `const FILES = ${JSON.stringify(Object.fromEntries(table.map(([p, t, b]) => [p, [t, b]])))};
const decode = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
export default {
  async fetch(request) {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path === "/en") return Response.redirect(url.origin + "/en/", 301);
    const hit = FILES[path] ?? FILES[path.endsWith("/") ? path : path + "/"];
    if (!hit) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
    const [type, body] = hit;
    const html = type.startsWith("text/html");
    return new Response(decode(body), { headers: { "content-type": type, "cache-control": html ? "no-cache" : "public, max-age=3600", ...(${PREVIEW} || path.startsWith("/demo/") || path === "/demo" || url.hostname !== "vnbot.run" ? {"x-robots-tag":"noindex"} : {}) } });
  },
};
`;
writeFileSync(join(here, "dist-worker.mjs"), worker);
console.log(`${PREVIEW ? "preview " : ""}built ${files.length} files, worker ${(worker.length / 1024).toFixed(0)} KB`);
