import { esc } from "./html.mjs";

const comparisons = [
  [
    "grok-bot",
    "Grok Bot",
    "https://grok.com/marketplace",
    "Bạn có thể tìm bot theo công việc hoặc người đăng, xem mục nổi bật rồi thêm bot từ danh mục của Grok.",
    "Search the Grok marketplace by task or maker, browse featured bots and add a bot from its listing.",
    "Trong Kho bot VNBot, mở một Mẫu bot để xem kết quả mẫu và ứng dụng cần kết nối trước khi thêm.",
    "In VNBot, open a template to preview its output and check which apps it needs before adding it.",
  ],
  [
    "openclaw",
    "OpenClaw",
    "https://docs.openclaw.ai/",
    "OpenClaw có hướng dẫn tự vận hành gateway và kết nối các kênh nhắn tin.",
    "OpenClaw documents how to host its gateway and connect messaging channels.",
    "Với VNBot, bạn có thể cài trên Máy của bạn hoặc vận hành Máy Team rồi mời đồng nghiệp vào Space.",
    "Install VNBot on your computer or run a team server and invite colleagues to a Space.",
  ],
  [
    "hermes-agent",
    "Hermes Agent",
    "https://hermes-agent.nousresearch.com/docs",
    "Hermes Agent của Nous Research tạo kỹ năng từ kinh nghiệm làm việc rồi chỉnh kỹ năng qua các lần sử dụng.",
    "Hermes Agent by Nous Research creates skills from experience and refines them as it uses them.",
    "Trong VNBot, bạn có thể bắt đầu từ kỹ năng có sẵn của một Mẫu bot và xem việc bot được lên lịch thực hiện.",
    "In VNBot, start with the skills in a bot template and review the work it is scheduled to do.",
  ],
  [
    "chatgpt-work",
    "ChatGPT Work",
    "https://openai.com/index/chatgpt-for-your-most-ambitious-work/",
    "ChatGPT Work của OpenAI nhận mục tiêu và thực hiện công việc nhiều bước qua ứng dụng và tệp.",
    "OpenAI’s ChatGPT Work takes a goal and carries out longer tasks across apps and files.",
    "VNBot tổ chức công việc theo bot. Bạn có thể giao thư đến cho một bot và bản tin buổi sáng cho bot khác.",
    "VNBot organises work by bot. You can assign inbox triage to one bot and morning briefings to another.",
  ],
  [
    "claude-cowork",
    "Claude (Cowork)",
    "https://claude.com/product/cowork",
    "Anthropic đang đưa Cowork vào Claude. Khi bạn giao việc liên quan đến tệp, Claude có thể làm trong thư mục và công cụ bạn chọn.",
    "Anthropic is bringing Cowork into Claude. For file-based tasks, Claude can work in the folders and tools you choose.",
    "Trong VNBot, bạn chọn bot đảm nhiệm công việc và ứng dụng bot được kết nối, rồi xem lại kết quả trong cuộc trò chuyện.",
    "In VNBot, choose a bot for the task and the apps it can connect to, then review the result in its conversation.",
  ],
];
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

export function discovery(t, shell) {
  const vi = t.lang === "vi";
  const pages = [];
  for (const [root, label, rows] of [
    ["so-sanh/", vi ? "So sánh" : "Compare", comparisons],
    ["nha-cung-cap/", vi ? "Nhà cung cấp AI" : "AI providers", providers],
  ]) {
    const directory = rows
      .map(([id, name]) => `<a href="${t.path}${root}${id}/">${esc(name)}</a>`)
      .join("");
    const intro =
      root === "so-sanh/"
        ? vi
          ? "Đối chiếu cách giao việc, chọn bot và sử dụng tệp trong từng sản phẩm."
          : "Compare how each product handles tasks, bots and files."
        : vi
          ? "Xem loại đầu vào và công cụ từng nhà cung cấp hỗ trợ."
          : "Explore the inputs and tools each provider supports.";
    const wrap = (body) => `<section><div class="w discovery-story">${body}</div></section>`;
    pages.push([
      root,
      shell(t, {
        slug: root,
        title: label + " · VNBot",
        description: intro,
        body: wrap(
          `<h1>${label}</h1><p>${intro}</p><div class="discovery-directory">${directory}</div>`,
        ),
      }),
    ]);
    for (const [id, name, url, v, e, vs, es] of rows) {
      const slug = root + id + "/";
      const title = vs ? (vi ? "VNBot và " : "VNBot and ") + name : name;
      const desc = vi ? v : e;
      pages.push([
        slug,
        shell(t, {
          slug,
          title: title + " · VNBot",
          description: desc,
          body: wrap(
            `<a href="${t.path}${root}">← ${label}</a><h1>${esc(title)}</h1><p>${esc(desc)} <a href="${url}">${name} ↗</a></p>${vs ? `<h2>VNBot</h2><p>${vi ? vs : es}</p>` : ""}<a class="specimen-link" href="${t.path}kho-bot/">${vi ? "Khám phá Kho bot" : "Explore bot templates"} →</a>`,
          ),
        }),
      ]);
    }
  }
  return pages;
}

export function discoveryFooter(t) {
  return [
    [t.lang === "vi" ? "So sánh" : "Compare", "so-sanh/", comparisons],
    [t.lang === "vi" ? "Nhà cung cấp AI" : "AI providers", "nha-cung-cap/", providers],
  ].map(([title,root,rows]) => `<div><h4><a href="${t.path}${root}">${title}</a></h4>
    ${rows.map(([id,name]) => `<a href="${t.path}${root}${id}/">${esc(name)}</a>`).join("")}</div>`).join("");
}
