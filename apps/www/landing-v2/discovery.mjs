import { readFileSync } from "node:fs";
import { comparisons, criteria, checkedOn } from "./compare-content.mjs";
import { esc } from "./html.mjs";
import { lucide } from "./icons.mjs";

const providers = [
  [
    "openai",
    "OpenAI",
    "https://developers.openai.com/api/docs",
    "API của OpenAI hỗ trợ tạo văn bản, viết mã và xử lý ảnh. Tra danh mục model để chọn đầu vào phù hợp với việc cần làm.",
    "The OpenAI API supports text, code and image inputs for supported models. Check the model catalog against your task.",
  ],
  [
    "anthropic",
    "Anthropic",
    "https://platform.claude.com/docs/en/intro",
    "Claude nhận văn bản và hình ảnh. Messages API cho phép ứng dụng gửi yêu cầu đến model Claude.",
    "Claude accepts text and images. Applications can send prompts to Claude models through the Messages API.",
  ],
  [
    "google",
    "Google Gemini",
    "https://ai.google.dev/gemini-api/docs",
    "Gemini API có model xử lý nhiều loại dữ liệu. Google cũng cung cấp Live API cho giọng nói và video trực tiếp.",
    "The Gemini API includes multimodal models. Google also offers the Live API for streaming voice and video.",
  ],
];

const root = "so-sanh/";
const comparePath = (t, id = "") => t.path + root + (id ? id + "/" : "");
const copy = (t, pair) => esc(pair[t.lang === "vi" ? 0 : 1]);
const words = (t, vi, en) => copy(t, [vi, en]);
const logos = Object.fromEntries(
  comparisons.map(({ logo }) => {
    if (logo === "hermes" || logo === "openclaw") {
      // Official product marks from Hermes' docs header and OpenClaw's app icon.
      return [logo, `<img src="/img/compare/${logo}.webp" alt="" width="56" height="56">`];
    }
    const source = new URL(`../src/components/provider-logos/${logo}.svg`, import.meta.url);
    return [logo, readFileSync(source, "utf8")];
  }),
);
const wordmark = `<img class="theme-light-only" src="/brand/wordmark-light.svg" alt="" width="115" height="35"><img class="theme-dark-only" src="/brand/wordmark-dark.svg" alt="" width="115" height="35">`;
const mark = (item) =>
  `<span aria-hidden="true" class="cmp-mark cmp-mark-${item.logo}">${logos[item.logo]}</span>`;
function indexLinks(t, rows) {
  return `<ul class="cmp-index">${rows.map((item) => `<li><a href="${comparePath(t, item.id)}">${mark(item)}<span><strong>VNBot ${words(t, "và", "and")} ${esc(item.name)}</strong><small>${copy(t, item.angle)}</small></span><span class="cmp-forward">${lucide("arrow-right", 20)}</span></a></li>`).join("")}</ul>`;
}
function comparison(t, shell, item, pricingPath) {
  const { name, id, intro, verdict, sources } = item;
  const title = "VNBot " + words(t, "và", "and") + " " + name;
  const guide = words(t, "So sánh", "Compare");
  const matrixTitle = words(t, "Đối chiếu từng tiêu chí", "Side by side");
  const faqTitle = words(t, "Câu hỏi thường gặp", "Common questions");
  const detailsTitle = words(t, "Khi đưa vào công việc", "In everyday work");
  const exampleTitle = words(t, "Thử trên cùng một việc", "Try them on the same brief");
  const sourceTitle = words(t, "Tài liệu đối chiếu", "Sources");
  const updated = words(t, "Đối chiếu ngày 2 tháng 12, 2026", "Reviewed 2 December 2026");
  const sections = [
    ["criteria", matrixTitle],
    ["work", detailsTitle],
    ["example", exampleTitle],
    ["faq", faqTitle],
    ["sources", sourceTitle],
  ];
  const rows = item.rows
    .map(([key, alternative, ref]) => {
      const [criterion, ours] = criteria[key];
      return `<tr><th scope="row">${copy(t, criterion)}</th><td><b aria-hidden="true">VNBot</b>${copy(t, ours)}</td><td><b aria-hidden="true">${esc(name)}</b>${copy(t, alternative)} <sup><a href="#source-${ref + 1}" aria-label="${sourceTitle} ${ref + 1}">[${ref + 1}]</a></sup></td></tr>`;
    })
    .join("");
  const sourceList = sources
    .map(
      ([label, href], i) =>
        `<li id="source-${i + 1}"><a href="${esc(href)}">${esc(label)} ${lucide("arrow-up-right", 14)}</a></li>`,
    )
    .join("");
  const ctas = {
    catalog: ["kho-bot/", ["Khám phá Kho bot", "Explore the bot catalog"]],
    hosting: ["hostinger/", ["Xem hướng dẫn VPS", "Read the VPS guides"]],
    providers: ["nha-cung-cap/", ["Xem nhà cung cấp AI", "Explore AI providers"]],
  };
  const [ctaRoute, ctaText] = ctas[item.cta];
  const body = `<article class="cmp-story w">
  <header class="cmp-opening">
    <nav class="cmp-crumb" aria-label="${words(t, "Đường dẫn", "Breadcrumb")}"><a href="${t.path}">VNBot</a><span aria-hidden="true">/</span><a href="${comparePath(t)}">${guide}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(name)}</span></nav>
    <div class="cmp-intro"><div><h1>${esc(title)}</h1><p class="cmp-deck">${copy(t, item.angle)}</p><p class="cmp-intro-text">${copy(t, intro)}</p></div>
    <div class="cmp-pair" aria-hidden="true"><span class="cmp-vnbot">${wordmark}</span><span class="cmp-slash"></span>${mark(item)}</div></div>
    <div class="cmp-verdict"><h2>${words(t, "Chọn nhanh", "Quick verdict")}</h2><div><h3>VNBot</h3><p>${copy(t, verdict[0])}</p></div><div><h3>${esc(name)}</h3><p>${copy(t, verdict[1])}</p></div></div>
  </header>
  <div class="cmp-reading"><nav class="cmp-contents" aria-label="${words(t, "Mục lục", "Contents")}">${sections.map(([anchor, label]) => `<a href="#${anchor}">${label}</a>`).join("")}</nav>
  <div class="cmp-body">
    <section id="criteria"><h2>${matrixTitle}</h2><table class="cmp-matrix" role="table" aria-label="${esc(title)}"><thead><tr><th scope="col">${words(t, "Tiêu chí", "Criterion")}</th><th scope="col">VNBot</th><th scope="col">${esc(name)}</th></tr></thead><tbody>${rows}</tbody></table></section>
    <section id="work"><h2>${detailsTitle}</h2>${item.sections.map(([q, a]) => `<h3>${copy(t, q)}</h3><p>${copy(t, a)}</p>`).join("")}</section>
    <section id="example" class="cmp-example"><h2>${exampleTitle}</h2><h3>${copy(t, item.example[0])}</h3><p>${copy(t, item.example[1])}</p></section>
    <section id="faq"><h2>${faqTitle}</h2><div class="cmp-faq">${item.faq.map(([q, a]) => `<details><summary>${copy(t, q)}</summary><p>${copy(t, a)}</p></details>`).join("")}</div></section>
    <section id="sources"><h2>${sourceTitle}</h2><p class="cmp-reviewed"><time datetime="${checkedOn}">${updated}</time></p><ol class="cmp-sources">${sourceList}<li><a href="https://vnbot.run/help/">${words(t, "Sổ tay VNBot 0.6.0", "VNBot 0.6.0 handbook")}</a></li></ol></section>
    <div class="cmp-actions"><a class="btn btn-primary" href="${t.path}${ctaRoute}">${copy(t, ctaText)} ${lucide("arrow-right", 18)}</a><a class="btn btn-ghost" href="${t.path}${pricingPath}">${words(t, "Xem bảng giá VNBot", "See VNBot pricing")}</a></div>
    <section class="cmp-related"><h2>${words(t, "Đọc tiếp", "Related comparisons")}</h2>${indexLinks(
      t,
      item.related.map((id) => comparisons.find((i) => i.id === id)),
    )}</section>
  </div></div></article>`;
  const slug = root + id + "/";
  return [slug, shell(t, { slug, title, description: copy(t, intro), body })];
}

export function discovery(t, shell, pricingPath = "#plans") {
  const vi = t.lang === "vi";
  const label = words(t, "So sánh VNBot", "Compare VNBot");
  const desc = words(
    t,
    "Xem từng sản phẩm dùng model nào, làm việc ở đâu và ai chịu trách nhiệm khi bot chạy theo lịch.",
    "Compare where each product runs, which models it uses and who looks after scheduled work.",
  );
  const pages = [
    [
      root,
      shell(t, {
        slug: root,
        title: label,
        description: desc,
        body: `<div class="cmp-hub w"><header><h1>${label}</h1><p class="cmp-deck">${desc}</p></header>${indexLinks(t, comparisons)}</div>`,
      }),
    ],
    ...comparisons.map((item) => comparison(t, shell, item, pricingPath)),
  ];
  const directory = "nha-cung-cap/",
    title = vi ? "Nhà cung cấp AI" : "AI providers";
  const wrap = (body) => `<section><div class="w discovery-story">${body}</div></section>`;
  const providerIntro = vi
    ? "Xem loại đầu vào và công cụ từng nhà cung cấp hỗ trợ."
    : "Explore the inputs and tools each provider supports.";
  pages.push([
    directory,
    shell(t, {
      slug: directory,
      title: title + " · VNBot",
      description: providerIntro,
      body: wrap(
        `<h1>${title}</h1><p>${providerIntro}</p><div class="discovery-directory">${providers.map(([id, name]) => `<a href="${t.path}${directory}${id}/">${esc(name)}</a>`).join("")}</div>`,
      ),
    }),
  ]);
  for (const [id, name, url, v, e] of providers) {
    const slug = directory + id + "/",
      description = vi ? v : e;
    pages.push([
      slug,
      shell(t, {
        slug,
        title: name + " · VNBot",
        description,
        body: wrap(
          `<a href="${t.path}${directory}" class="cmp-provider-link">${lucide("arrow-left", 16)} ${title}</a><h1>${esc(name)}</h1><p>${esc(description)} <a href="${url}" class="cmp-provider-link">${esc(name)} ${lucide("arrow-up-right", 16)}</a></p><a class="specimen-link" href="${t.path}kho-bot/">${vi ? "Khám phá Kho bot" : "Explore bot templates"} ${lucide("arrow-right", 18)}</a>`,
        ),
      }),
    ]);
  }
  return pages;
}

export function discoveryFooter(t) {
  return [
    [words(t, "So sánh", "Compare"), root, comparisons.map(({ id, name }) => [id, name])],
    [words(t, "Nhà cung cấp AI", "AI providers"), "nha-cung-cap/", providers],
  ]
    .map(
      ([title, dir, rows]) =>
        `<div><h4><a href="${t.path}${dir}">${title}</a></h4>${rows.map(([id, name]) => `<a href="${t.path}${dir}${id}/">${esc(name)}</a>`).join("")}</div>`,
    )
    .join("");
}
