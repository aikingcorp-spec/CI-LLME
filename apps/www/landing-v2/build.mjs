// Builds landing v2 into dist/ (Vietnamese at /, English at /en/) and a single Worker module that
// serves it with the files embedded. Run: node apps/www/landing-v2/build.mjs
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  demoCatalog,
  catalogShelf,
  catalog,
  catalogV2,
  packages,
  avatarAssets,
  market,
  botPages,
} from "./catalog.mjs";
import { discovery, discoveryFooter } from "./discovery.mjs";
import { campaign, codeBlock, guidePages, guidesRoot, linuxDockerCommands } from "./guides.mjs";
import { productShowcase } from "./product-showcase.mjs";
import { CLOUD_COMMERCIAL_ENABLED, desktopRelease, downloadOptions, serverRelease } from "./distribution.mjs";
import { lucide, DEMO_ICON_MAP } from "./icons.mjs";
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
const stylesheet = ["styles.css", "market.css", "guides.css", "compare.css"].map(f => readFileSync(join(here, f),"utf8")).join("\n");
const styleRevision = createHash("sha256").update(stylesheet).digest("hex").slice(0,12);
const scriptRevision = revision("app.js");
const demoPlayerPath = `demo/player-${revision("demo/demo.js")}.js`;

const DEMO_SHAPES = ["sen", "aodai", "chung", "ran"];
// --preview builds the reviewer copy for the preview Worker: items still waiting on a ticket
// (`pending` in content.mjs) are shown with a "Mẫu" tag. The vnbot.run build leaves them out.
const PREVIEW = process.argv.includes("--preview");
// The preview copy may point sign-up at a staging address given at build time, so a reviewer can
// walk the trial; the address never lives in the repository.
if (PREVIEW && process.env.LANDING_PREVIEW_START_URL) vi.links.start = process.env.LANDING_PREVIEW_START_URL; // vi and en share one links object

function loadDemoAvatars() {
  return Object.fromEntries(
    DEMO_SHAPES.map((shape) => [shape, readFileSync(join(avatarsDir, `${shape}.svg`), "utf8").trim()]),
  );
}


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

const zaloChip = (t) =>
  `<span class="chip"><svg viewBox="0 0 24 24" aria-hidden="true" fill="#0068FF"><path d="${logoPath("zalo")}"/></svg>${esc(t.integrations.zalo)}</span>`;


function writeDemo(t, directory) {
  const payload = {
    ...t.demo,
    catalog: demoCatalog(t, PREVIEW),
    avatars: DEMO_AVATAR_MAP,
    icons: DEMO_ICON_MAP,
  };
  const sceneModule = `import { mountDemo } from "/${demoPlayerPath}";\nmountDemo(${JSON.stringify(payload)});\n`;
  const sceneRevision = createHash("sha256").update(sceneModule).digest("hex").slice(0, 12);
  const scenePath = `${directory}/scene-${sceneRevision}.js`;
  write(scenePath, sceneModule);
  const cssLinks = APP_CSS_FILES.map((f) => `<link rel="stylesheet" href="/demo/app-css/${f}">`).join("\n");
  write(`${directory}/index.html`, `<!doctype html>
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
<script type="module" src="/${scenePath}"></script>
</body>
</html>
`);
}

// ---- Page shell ----
const pageOn = (page) => Boolean(page) && (!page.pending || PREVIEW);
const primaryStartUrl = (t) => (CLOUD_COMMERCIAL_ENABLED ? t.links.start : `${t.path}#tai-ve`);
const routes = [
  ["kho-bot/", "kho", khoPage],
  ["bang-gia/", "pricing", pricingPage],
  ["doanh-nghiep/", "business", businessPage],
  ["tu-van-hanh/", "selfHost", selfHostPage],
  ["co-gi-moi/", "news", newsPage],
  ["support/", "support", supportPage],
];
const pageBySlug = (t) => Object.fromEntries(routes.map(([slug, key]) => [slug, t.pages[key]]));
const href = (t, slug) => `${t.path}${slug}`;
const teamHref = t => href(t, pageOn(t.pages.pricing) ? "bang-gia/#plan-team" : "doanh-nghiep/#plan-team");
const tag = (t, item) => (item?.pending && PREVIEW ? ` <span class="tag-sample">${esc(t.preview.badge)}</span>` : "");
const visible = (item) => !item?.pending || PREVIEW;

function downloads(t) {
  const vi = t.lang === "vi";
  const options = downloadOptions(t.lang);
  const symbolFor = (os, id) => {
    if (os === "windows") return "monitor";
    if (os === "mac") return "laptop";
    if (os === "linux") return "terminal";
    if (id === "docker") return "container";
    return "server";
  };
  const links = options.map(({ id, os, label, href: linkHref }) => {
    const content = `${lucide(symbolFor(os, id), 19)}<span>${esc(label)}</span>`;
    if (linkHref) {
      return `<a href="${esc(linkHref)}"${id === "hostinger" ? ' rel="sponsored noopener"' : ""}>${content}${lucide("arrow-up-right", 15)}</a>`;
    }
    if (id === "docker") {
      return `<a href="${t.path}tu-van-hanh/#linux-docker">${content}<small>${vi ? "Lệnh & hướng dẫn" : "CLI & guide"}</small>${lucide("arrow-right", 15)}</a>`;
    }
    if (id === "hostinger") {
      return `<a href="${t.path}hostinger/install/">${content}<small>Docker Manager</small>${lucide("arrow-right", 15)}</a>`;
    }
    return `<span class="unavailable">${content}<small>${vi ? "Chờ phát hành" : "Awaiting release"}</small></span>`;
  });
  const previewNoticeHtml = desktopRelease.previewNotice
    ? `<p class="guide-subnote dl-preview-notice" role="note">${esc(desktopRelease.previewNotice)}</p>`
    : "";
  return `<details name="navigation" data-flyout class="download-menu"><summary>${vi ? "Tải VNBot" : "Download VNBot"}${lucide("chevron-down", 15)}</summary><div class="flyout download-options">${previewNoticeHtml}${links.join("")}
    <a class="download-guide" href="${t.path}#tai-ve">${lucide("shield-check", 19)}<span>${vi ? "Tất cả bộ cài & mã SHA-256" : "All installers & SHA-256"}</span>${lucide("arrow-right", 15)}</a>
    <a class="download-guide" href="${t.path}tu-van-hanh/#linux-docker">${lucide("terminal", 19)}<span>${vi ? "Lệnh Docker Compose (VPS Linux)" : "Docker Compose (Linux VPS)"}</span>${lucide("arrow-right", 15)}</a>
    <a class="download-guide" href="${t.path}hostinger/install/">${lucide("book-open", 19)}<span>${vi ? "Hướng dẫn Hostinger Docker Manager" : "Hostinger Docker Manager guide"}</span>${lucide("arrow-right", 15)}</a></div></details>`;
}
function navLinks(t, slug) {
  const vi = t.lang === "vi", pages = pageBySlug(t);
  const destination = n => pageOn(pages[n.slug]) ? href(t,n.slug) : n.fallback ? t.path+n.fallback : null;
  const link = (label,url,icon) => url ? `<a href="${esc(url)}"${url === href(t,slug) ? ' aria-current="page"' : ""}>${icon ? lucide(icon,18) : ""}<span>${esc(label)}</span></a>` : "";
  const icons = {"kho-bot/":"users","doanh-nghiep/":"building-2","tu-van-hanh/":"server","co-gi-moi/":"newspaper"};
  const product = t.pages.nav.filter(n=>n.slug!=="bang-gia/").map(n=>link(n.label,destination(n),icons[n.slug])).join("");
  const resource = [
    [vi ? "Hướng dẫn VPS" : "VPS guides", href(t, guidesRoot), "terminal"],
    [vi ? "Nhà cung cấp AI" : "AI providers", href(t, "nha-cung-cap/"), "layers"],
    [vi ? "So sánh" : "Compare", href(t, "so-sanh/"), "list-filter"],
    [vi ? "Hỗ trợ" : "Support", href(t, "support/"), "globe"],
    [t.nav.help, t.links.help, "book-open"],
  ];
  const pricing = t.pages.nav.find(n=>n.slug==="bang-gia/");
  const pricingHref = vi ? destination(pricing) : href(t, "pricing/");
  return `<details class="nav-mega" name="navigation" data-flyout><summary>${vi?"Khám phá":"Explore"}${lucide("chevron-down",15)}</summary><div class="flyout mega-panel">
    <div><strong>${vi?"Sản phẩm":"Product"}</strong>${product}</div><div><strong>${vi?"Tài nguyên":"Resources"}</strong>${resource.map(args=>link(...args)).join("")}</div></div></details>${link(vi?"Kho bot":"Marketplace",href(t,"kho-bot/"))}${link(pricing.label,pricingHref)}${downloads(t)}`;
}
function footerLinks(t, group) {
  const pages = pageBySlug(t);
  return group.links
    .map((l) => {
      if (l.downloads) return downloads(t);
      if (l.help) return `<a href="${t.links.help}">${esc(l.label)}</a>`;
      if (l.aiking) return `<a href="${t.links.aiking}" rel="noopener">${esc(l.label)}</a>`;
      if (l.slug === "dieu-khoan/" || l.slug === "terms/" || l.slug === "quyen-rieng-tu/" || l.slug === "privacy/" || l.slug === "pricing/") {
        return `<a href="${href(t, l.slug)}">${esc(l.label)}</a>`;
      }
      if (l.slug === "bang-gia/" && t.lang === "en") return `<a href="${href(t, "pricing/")}">${esc(l.label)}</a>`;
      return pageOn(pages[l.slug]) ? `<a href="${href(t, l.slug)}">${esc(l.label)}</a>` : "";
    })
    .join("");
}

function startButtons(t) {
  const startHref = primaryStartUrl(t);
  const icon = CLOUD_COMMERCIAL_ENABLED ? lucide("arrow-up-right", 18) : lucide("download", 18);
  return `<div class="cta">
      <div class="cta-col"><a class="btn btn-primary" href="${esc(startHref)}">${esc(t.hero.start)} ${icon}</a><span class="note">${esc(t.hero.startNote)}</span></div>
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

function shell(t, { slug = "", otherSlug = slug, canonicalUrl = null, viHrefOverride = null, enHrefOverride = null, noindex = false, title, description, image = "/landing/img/og.jpg", body }) {
  const url = canonicalUrl ?? `https://vnbot.run${t.path}${slug}`;
  const viSlug = t.lang === "vi" ? slug : otherSlug;
  const enSlug = t.lang === "en" ? slug : otherSlug;
  const viHref = viHrefOverride ?? `/${viSlug}`;
  const enHref = enHrefOverride ?? `/en/${enSlug}`;
  const otherHref = t.lang === "vi" ? enHref : viHref;
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${PREVIEW || noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="canonical" href="${esc(url)}">
<link rel="alternate" hreflang="vi" href="https://vnbot.run${esc(viHref)}">
<link rel="alternate" hreflang="en" href="https://vnbot.run${esc(enHref)}">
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
    <a class="lang" href="${esc(otherHref)}" hreflang="${t.lang === "vi" ? "en" : "vi"}">${esc(t.other.label)}</a>
    <button class="icon-btn" type="button" data-theme-toggle aria-label="${esc(t.nav.theme)}"><span class="theme-light-only">${lucide("moon",18)}</span><span class="theme-dark-only">${lucide("sun",18)}</span></button>
    <a class="btn btn-primary btn-sm" href="${esc(primaryStartUrl(t))}">${esc(t.hero.start)}</a>
    <details class="menu" data-flyout><summary class="icon-btn" aria-label="${esc(t.nav.menu)}">${lucide("menu",18)}</summary>
      <div class="menu-panel">${navLinks(t, slug)}<a href="${esc(otherHref)}">${esc(t.other.label)}</a><a href="${esc(primaryStartUrl(t))}">${esc(t.hero.start)}</a></div>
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
    <div><h4>${t.lang === "vi" ? "Tài nguyên" : "Resources"}</h4><a href="${t.links.help}">${esc(t.nav.help)}</a><a href="${href(t,guidesRoot)}">${t.lang === "vi" ? "Hướng dẫn VPS" : "VPS guides"}</a><a href="${href(t,"support/")}">${t.lang === "vi" ? "Hỗ trợ" : "Support"}</a></div>
    <div><h4>${t.lang==="vi"?"Hệ sinh thái":"Ecosystem"}</h4><a href="${t.links.store}" rel="noopener">${esc(t.footer.store)}</a><a href="${t.links.zaloGroup}" rel="noopener">${esc(t.footer.zalo)}</a><a href="${t.links.fanpage}" rel="noopener">${esc(t.footer.fanpage)}</a></div>
    <div><h4>${esc(t.pages.footer.legal.title)}</h4>${footerLinks(t, t.pages.footer.legal)}<a href="https://www.hostinger.com/vn/legal/referral-program-agreement" rel="noopener">${t.lang==="vi"?"Điều khoản ưu đãi đối tác Hostinger":"Hostinger partner referral terms"}</a></div>
  </div>
  <div class="ft-bottom"><span>${esc(t.footer.rights)}</span><span><a href="${esc(viHref)}">Tiếng Việt</a> · <a href="${esc(enHref)}">English</a></span></div>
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
  if (p.cta === "download") return `<div class="pc-download"><a class="btn btn-primary" href="${esc(t.path + "#tai-ve")}">${lucide("download", 18)} ${esc(t.lang === "vi" ? "Tải bản miễn phí" : "Download free")}</a></div>`;
  if (p.cta === "comingSoon") return `<span class="btn btn-ghost btn-soon" aria-disabled="true">${esc(p.ctaLabel)}</span>`;
  if (p.cta === "aiking") return `<a class="btn btn-ghost" href="${t.links.aiking}" rel="noopener">${esc(p.ctaLabel)}</a>`;
  const url = new URL(t.links.start);
  url.searchParams.set("plan", p.key);
  url.searchParams.set("interval", "month");
  return `<a data-plan-cta class="btn ${p.highlight ? "btn-primary" : "btn-ghost"}" href="${esc(url.href)}">${esc(p.ctaLabel)} ${lucide("arrow-up-right",18)}</a>`;
}

function priceCard(t, p, showPrice = true) {
  const pr = t.pages.pricing;
  const gifts = (p.gifts ?? []).filter(visible);
  const amount = showPrice || !p.priceYear ? p.price : t.plans.cloud.priceFallback;
  const price = showPrice && p.priceYear
    ? `<div class="pc-price"><span data-price-month>${esc(amount)}<small>${esc(pr.per.month)}</small></span><span data-price-year hidden>${esc(p.priceYear)}<small>${esc(pr.per.year)}</small></span></div>`
    : `<div class="pc-price">${esc(amount)}</div>`;
  const badge = p.statusBadge ? ` <span class="tag-soon">${esc(p.statusBadge)}</span>` : "";
  return `<div id="plan-${esc(p.key)}" class="pc${p.highlight ? " hl" : ""}${p.comingSoon ? " is-soon" : ""} rv">
    <h3>${esc(p.name)}${badge}${showPrice && p.priceYear ? tag(t, { pending: "gia" }) : ""}</h3>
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
        <span>${esc(resource)} ${lucide("arrow-up-right",18)}</span></a>
      <a class="eco-link" href="${t.links.store}">${esc(store.cta)} ${lucide("arrow-up-right",18)}</a>
    </article>
    <div class="eco-index"><a class="workshop" href="${t.links.workshop}">
      <img src="/img/aiking-workshop.webp" width="900" height="507" loading="lazy" alt="${esc(workshopAlt)}">
      <span>${esc(workshop)} ${lucide("arrow-up-right",18)}</span></a>
      ${items.filter((item) => item !== store && item.key !== "hostinger" && visible(item)).map((item) => `<a class="eco-item" href="${destinations[item.key]}">
        <h3>${esc(item.title)}${tag(t, item)}</h3><p>${esc(item.text)}</p><span class="eco-link">${esc(item.cta)} ${lucide("arrow-up-right",18)}</span></a>`).join("")}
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
  ${productShowcase(t, aiRows)}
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
  <p class="center"><a class="btn btn-ghost" href="${href(t, "kho-bot/")}">${esc(t.kho.more)} ${lucide("arrow-right",18)}</a></p>
</div></section>

<section id="team" class="alt"><div class="w split">
  <div class="split-text rv">
    <span class="kicker">${esc(t.team.eyebrow)}</span>
    <h2>${esc(t.team.title)}</h2>
    <p class="lead">${esc(t.team.sub)}</p>
    <ul class="checks">${t.team.items.filter(visible).map((it) => `<li><b>${esc(it.title)}${tag(t, it)}</b><span>${esc(it.text)}</span></li>`).join("")}</ul>
    <div class="split-actions"><a class="btn btn-ghost" href="${teamHref(t)}">${esc(t.team.cta)}</a><a class="btn btn-ghost" href="${href(t, "doanh-nghiep/")}">${esc(t.team.more)} ${lucide("arrow-right",18)}</a></div>
  </div>
  ${orgMock(t.team)}
</div></section>

<section id="trust"><div class="w editorial">
  <div class="sec-head rv"><span class="kicker">${esc(t.trust.eyebrow)}</span><h2>${esc(t.trust.title)}</h2></div>
  <div class="trust-list">${t.trust.items.map((it, i) => `<div class="trust-item rv"><span class="cap-icon">${[lucide("lock",18), lucide("shield-check",18), lucide("plug",18), lucide("file-input",18)][i]}</span><div><h3>${esc(it.title)}</h3><p>${esc(it.text)}</p></div></div>`).join("")}</div>
</div></section>

<section id="plans" class="alt"><div class="w">
  <div class="sec-head rv"><span class="kicker">${esc(t.plans.eyebrow)}</span><h2>${esc(t.plans.title)}</h2></div>
  <div class="plans n${plans.length}">${plans
    .map(([k, hl]) => {
      const p = t.plans[k];
      const price = p.pricePending && !PREVIEW ? p.priceFallback : p.price;
      const action =
        k === "local"
          ? `<a class="btn btn-primary" href="${esc(t.path + "#tai-ve")}">${lucide("download", 18)} ${esc(t.lang === "vi" ? "Tải bản miễn phí" : "Download free")}</a>`
          : k === "cloud"
            ? p.comingSoon
              ? `<span class="btn btn-ghost btn-soon" aria-disabled="true">${esc(p.ctaLabel)}</span>`
              : `<a class="btn btn-primary" href="${t.links.start}">${esc(t.hero.start)} ${lucide("arrow-up-right",18)}</a>`
            : `<a class="btn btn-ghost" href="${href(t, p.slug)}">${esc(p.cta)} ${lucide("arrow-right",18)}</a>`;
      return `<div class="plan${hl ? " cloud" : ""}${p.comingSoon ? " is-soon" : ""} rv"><h3>${esc(p.name)}${tag(t, p)}</h3><div class="price">${esc(price)}${p.pricePending ? tag(t, { pending: p.pricePending }) : ""}</div><p>${esc(p.text)}</p><ul>${p.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${action}</div>`;
    })
    .join("")}
  </div>
  <p class="center"><a href="${href(t, t.lang === "vi" ? "bang-gia/" : "pricing/")}">${esc(t.plans.full)} ${lucide("arrow-right",18)}</a></p>
</div></section>

${downloadsBand(t)}

${ecosystem(t)}
<div class="w">${campaign(t, true, PREVIEW)}</div>

<section id="faq" class="alt"><div class="w editorial">
  <div class="sec-head rv"><span class="kicker">${esc(t.faq.eyebrow)}</span><h2>${esc(t.faq.title)}</h2></div>
  ${faqList(t.faq.items)}
</div></section>

${closingBand(t, t.closing.title, t.closing.sub)}`;
  return shell(t, { title: t.meta.title, description: t.meta.description, body });
}

function downloadsBand(t) {
  const d = t.downloadsSection;
  const vi = t.lang === "vi";
  const formats = desktopRelease.formats;
  const iconForOs = (os) => (os === "windows" ? "monitor" : os === "mac" ? "laptop" : "terminal");
  const cards = formats
    .map((f) => {
      const label = vi ? f.labelVi : f.labelEn;
      const hint = vi ? f.hintVi : f.hintEn;
      const hashLine = f.sha256
        ? `<code class="dl-hash">${esc(f.sha256)}</code>`
        : `<span class="dl-hash-pending">${esc(d.sha256PendingLabel)}</span>`;
      return `<article class="dl-card${f.recommended ? " is-rec" : ""} rv">
        <div class="dl-card-head">
          <span class="cap-icon">${lucide(iconForOs(f.os), 18)}</span>
          <div>
            <h3>${esc(label)}</h3>
            <p>${esc(hint)}</p>
          </div>
        </div>
        <div class="dl-meta">
          <div><small>${vi ? "Tệp cài đặt" : "Installer"}</small><code>${esc(f.filename)}</code></div>
          <div><small>${esc(d.sha256Label)}</small>${hashLine}</div>
        </div>
        <a class="btn ${f.recommended ? "btn-primary" : "btn-ghost"}" href="${esc(f.url)}">${lucide("download", 17)} ${esc(vi ? "Tải xuống" : "Download")}</a>
      </article>`;
    })
    .join("");
  const unsigned = d.unsignedItems
    .map((item) => `<div class="dl-guide-item"><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></div>`)
    .join("");
  const cmds = d.verifyCommands
    .map(
      (item) =>
        `<div class="dl-cmd-item"><strong>${esc(item.os)}</strong>${codeBlock(t, item.cmd)}</div>`,
    )
    .join("");
  const previewNoticeHtml = desktopRelease.previewNotice
    ? `<p class="release-notice dl-preview-notice" role="note">${esc(desktopRelease.previewNotice)}</p>`
    : "";
  return `<section id="tai-ve" class="dl-section"><div class="w">
    <div class="sec-head rv"><span class="kicker">${esc(d.eyebrow)}</span><h2>${esc(d.title)}</h2><p>${esc(d.sub)}</p></div>
    ${previewNoticeHtml}
    <div class="dl-grid">${cards}</div>
    <div class="dl-safety rv">
      <div class="dl-panel">
        <h3>${esc(d.unsignedTitle)}</h3>
        <div class="dl-guide-list">${unsigned}</div>
      </div>
      <div class="dl-panel">
        <h3>${esc(d.sha256Heading)}</h3>
        <p class="dl-sha-note">${esc(d.sha256Note)}</p>
        <div class="dl-cmds">${cmds}</div>
        <p class="dl-sums-link"><a href="${esc(desktopRelease.sha256sumsUrl)}">${esc(d.sha256ListLabel)} ${lucide("arrow-up-right", 15)}</a></p>
      </div>
    </div>
  </div></section>`;
}

// ---- Deep pages ----
function pricingPage(t, opts = {}) {
  const pr = t.pages.pricing;
  const slug = opts.slug ?? (t.lang === "vi" ? "bang-gia/" : "pricing/");
  const otherSlug = opts.otherSlug ?? (t.lang === "vi" ? "pricing/" : "bang-gia/");
  const hasYearly = pr.plans.some((p) => p.priceYear);
  const toggle = hasYearly
    ? `<div class="billing" role="group" aria-label="${esc(pr.monthly)} / ${esc(pr.yearly)}"><button type="button" data-billing="month" aria-pressed="true">${esc(pr.monthly)}</button><button type="button" data-billing="year" aria-pressed="false">${esc(pr.yearly)} <span>${esc(pr.yearlyNote)}</span></button></div>`
    : "";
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
  return shell(t, { slug, otherSlug, canonicalUrl: opts.canonicalUrl ?? null, noindex: opts.noindex ?? false, title: pr.title, description: pr.description, body });
}

function khoPage(t) {
  const k = t.pages.kho;
  const body = `<section class="market-hero"><div class="w"><h1>${t.lang === "vi" ? "Kho bot" : "Bot catalog"}</h1><p>${esc(k.description)}</p></div></section>
<section class="tight"><div class="w">
  ${market(t, PREVIEW)}
  <p class="center"><a href="${t.links.store}" rel="noopener">${esc(k.storeLine)} ${lucide("arrow-up-right",18)}</a></p>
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
  <div class="split-actions"><a class="btn btn-primary" href="#team-plans">${esc(b.plansTitle)} ${lucide("arrow-right",18)}</a>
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
  const d = s.docker;
  const cmds = linuxDockerCommands();
  const cmdList = [cmds.download, cmds.env, cmds.up, cmds.health];
  const vi = t.lang === "vi";
  const releaseActions = serverRelease.isLive
    ? `<div class="guide-actions"><a class="btn btn-primary" href="${esc(serverRelease.composeUrl)}">docker-compose.yml ${lucide("download", 16)}</a><a class="btn btn-ghost" href="${esc(serverRelease.firewallUrl)}">computer-network.sh ${lucide("download", 16)}</a>${serverRelease.deployUrl ? `<a class="btn btn-ghost" rel="sponsored noopener" href="${esc(serverRelease.deployUrl)}">Deploy on Hostinger ${lucide("arrow-up-right", 16)}</a>` : ""}</div>`
    : "";
  const body = `${pageHero(s)}
<section class="tight"><div class="w">
  <div class="sec-head rv"><h2>${esc(s.ways.title)}</h2></div>
  <dl class="ways">${s.ways.rows.map((r) => `<div class="way rv"><dt>${esc(r.name)}</dt><dd>${esc(r.text)}</dd></div>`).join("")}</dl>
</div></section>
<section id="linux-docker" class="alt"><div class="w docker-guide">
  <div class="sec-head rv"><span class="kicker">${esc(d.eyebrow)}</span><h2>${esc(d.title)}</h2><p>${esc(d.sub)}</p></div>
  <p class="release-notice docker-notice">${esc(cmds.isLive ? d.liveNote : d.fallbackNote)}</p>
  ${releaseActions}
  <ol class="docker-steps">${d.steps.map((st, idx) => `<li class="docker-step rv"><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p>${codeBlock(t, cmdList[idx])}</li>`).join("")}</ol>
  <div class="guide-actions docker-foot-actions"><a class="btn btn-ghost" href="${href(t, guidesRoot)}">${vi ? "Đọc hướng dẫn VPS Hostinger (Docker Manager)" : "Read Hostinger VPS guides (Docker Manager)"} ${lucide("arrow-right", 18)}</a></div>
  ${campaign(t, true, PREVIEW)}
</div></section>
<section><div class="w"><p class="center"><a href="${t.links.aiking}" rel="noopener">${esc(s.help)} ${lucide("arrow-up-right",18)}</a></p></div></section>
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

function legalPage(t, page, opts) {
  const body = `${pageHero(page)}
<section class="tight"><div class="w legal-doc">
  <p class="legal-updated">${esc(page.updated)}</p>
  ${page.sections
    .map(
      (sec) =>
        `<article class="legal-section"><h2>${esc(sec.title)}</h2>${sec.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}</article>`,
    )
    .join("")}
</div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, {
    slug: opts.slug,
    otherSlug: opts.otherSlug,
    canonicalUrl: opts.canonicalUrl ?? null,
    viHrefOverride: opts.viHrefOverride ?? null,
    enHrefOverride: opts.enHrefOverride ?? null,
    noindex: opts.noindex ?? false,
    title: page.title,
    description: page.description,
    body,
  });
}

function supportPage(t, opts = {}) {
  const sp = t.pages.support;
  const cards = sp.cards
    .map((card) => {
      const targetHref = card.href
        ? card.href
        : card.hrefKey
          ? t.links[card.hrefKey]
          : `${t.path}${card.slug}`;
      const icon = card.external ? lucide("arrow-up-right", 16) : lucide("arrow-right", 16);
      const rel = card.external ? ' rel="noopener"' : "";
      return `<article class="support-card rv">
        <h2>${esc(card.title)}</h2>
        <p>${esc(card.text)}</p>
        <a class="btn btn-ghost btn-sm" href="${esc(targetHref)}"${rel}>${esc(card.cta)} ${icon}</a>
      </article>`;
    })
    .join("");
  const body = `${pageHero(sp)}
<section class="tight"><div class="w">
  <div class="support-grid">${cards}</div>
  <div class="box support-checklist rv">
    <h2>${esc(sp.checklistTitle)}</h2>
    <ul class="pc-list">${sp.checklist.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
  </div>
</div></section>
${closingBand(t, t.pages.ctaBand.title, t.pages.ctaBand.sub)}`;
  return shell(t, {
    slug: opts.slug ?? "support/",
    otherSlug: opts.otherSlug ?? "support/",
    title: sp.title,
    description: sp.description,
    body,
  });
}

function sitePages(t) {
  const vi = t.lang === "vi";
  const canonicalPricingSlug = vi ? "bang-gia/" : "pricing/";
  const canonicalTermsSlug = vi ? "dieu-khoan/" : "terms/";
  const canonicalPrivacySlug = vi ? "quyen-rieng-tu/" : "privacy/";

  const pages = [
    ["", home(t), true],
    ["kho-bot/", khoPage(t), true],
    [canonicalPricingSlug, pricingPage(t, { slug: canonicalPricingSlug, otherSlug: vi ? "pricing/" : "bang-gia/" }), true],
    ["doanh-nghiep/", businessPage(t), true],
    ["tu-van-hanh/", selfHostPage(t), true],
    ["support/", supportPage(t), true],
    [canonicalTermsSlug, legalPage(t, t.pages.terms, { slug: canonicalTermsSlug, otherSlug: vi ? "terms/" : "dieu-khoan/" }), true],
    [canonicalPrivacySlug, legalPage(t, t.pages.privacy, { slug: canonicalPrivacySlug, otherSlug: vi ? "privacy/" : "quyen-rieng-tu/" }), true],
  ];

  if (pageOn(t.pages.news)) pages.push(["co-gi-moi/", newsPage(t), true]);

  if (vi) {
    pages.push([
      "pricing/",
      pricingPage(t, {
        slug: "pricing/",
        otherSlug: "pricing/",
        canonicalUrl: "https://vnbot.run/bang-gia/",
        noindex: true,
      }),
      false,
    ]);
    pages.push([
      "terms/",
      legalPage(en, en.pages.terms, {
        slug: "terms/",
        otherSlug: "dieu-khoan/",
        canonicalUrl: "https://vnbot.run/en/terms/",
        viHrefOverride: "/dieu-khoan/",
        enHrefOverride: "/en/terms/",
        noindex: true,
      }),
      false,
    ]);
    pages.push([
      "privacy/",
      legalPage(en, en.pages.privacy, {
        slug: "privacy/",
        otherSlug: "quyen-rieng-tu/",
        canonicalUrl: "https://vnbot.run/en/privacy/",
        viHrefOverride: "/quyen-rieng-tu/",
        enHrefOverride: "/en/privacy/",
        noindex: true,
      }),
      false,
    ]);
  } else {
    pages.push([
      "bang-gia/",
      pricingPage(t, {
        slug: "bang-gia/",
        otherSlug: "bang-gia/",
        canonicalUrl: "https://vnbot.run/en/pricing/",
        noindex: true,
      }),
      false,
    ]);
    pages.push([
      "dieu-khoan/",
      legalPage(t, t.pages.terms, {
        slug: "dieu-khoan/",
        otherSlug: "dieu-khoan/",
        canonicalUrl: "https://vnbot.run/en/terms/",
        noindex: true,
      }),
      false,
    ]);
    pages.push([
      "quyen-rieng-tu/",
      legalPage(t, t.pages.privacy, {
        slug: "quyen-rieng-tu/",
        otherSlug: "quyen-rieng-tu/",
        canonicalUrl: "https://vnbot.run/en/privacy/",
        noindex: true,
      }),
      false,
    ]);
  }

  return [
    ...pages,
    ...botPages(t, PREVIEW, shell).map(([s, h]) => [s, h, true]),
    ...discovery(t, shell, canonicalPricingSlug).map(([s, h]) => [s, h, true]),
    ...guidePages(t, shell, true, PREVIEW).map(([s, h]) => [s, h, true]),
  ];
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
  for (const [slug, html, inSitemap] of sitePages(t)) {
    write(`${t.path.slice(1)}${slug}index.html`, html);
    if (inSitemap) urls.push("https://vnbot.run"+t.path+slug);
  }
}
if (!PREVIEW) write("sitemap.xml",`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url=>`<url><loc>${esc(url)}</loc></url>`).join("")}</urlset>`);
write("robots.txt",PREVIEW?"User-agent: *\nDisallow: /\n":"User-agent: *\nDisallow: /demo/\nSitemap: https://vnbot.run/sitemap.xml\n");
write("kho-bot/catalog.json", JSON.stringify(catalog));
write("kho-bot/catalog-v2.json", JSON.stringify(catalogV2));
write("kho-bot/packages.json", JSON.stringify(packages));
for (const [path, svg] of avatarAssets) write(path.slice(1), svg);
for (const name of readdirSync(join(here,"assets/logos"))) copy(join(here,"assets/logos",name),"img/connectors/"+name);
for (const name of readdirSync(join(here,"assets/compare"))) copy(join(here,"assets/compare",name),"img/compare/"+name);
for (const name of readdirSync(join(here,"assets/hostinger"))) copy(join(here,"assets/hostinger",name),"img/hostinger/"+name);
writeDemo(vi, "demo");
writeDemo(en, "demo/en");
write("styles.css",stylesheet);
copy(join(here, "app.js"), "app.js");
copy(join(demoDir, "demo.js"), demoPlayerPath);
copy(join(demoDir, "demo-dom.js"), "demo/demo-dom.js");
copy(join(demoDir, "demo-nodes.js"), "demo/demo-nodes.js");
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
