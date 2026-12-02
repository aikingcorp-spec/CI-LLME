import {lucide} from "./icons.mjs";
import { downloadOptions } from "./distribution.mjs";
import { esc } from "./html.mjs";

export const guidesRoot = "hostinger/";
const affiliate = "https://www.hostinger.com/vn?REFERRALCODE=SLJAIKINGASO";
const terms = "https://www.hostinger.com/vn/legal/referral-program-agreement";
const support = "https://www.hostinger.com/support/";
const deploy = support + "deploy-on-hostinger-button/";
const manager =
  support + "12040815-how-to-deploy-your-first-container-with-hostinger-docker-manager/";
const projects = support + "hostinger-vps-how-to-manage-your-docker-projects/";
const dns = support + "1583227-how-to-point-a-domain-to-your-vps-at-hostinger/";
const backups = support + "1583232-how-to-back-up-or-restore-a-vps-at-hostinger/";
const troubleshooting = support + "12040867-troubleshooting-common-docker-manager-issues/";
const referral = "https://www.hostinger.com/vn/referral-program";
const texts = {
  vi: {
    vps: [
      "Chọn VPS có Docker",
      "Chọn máy theo khối lượng công việc và thời gian bạn muốn bot trực.",
      [
        [
          "Ước lượng một ca làm việc",
          "Ghi lại số bot mở trình duyệt cùng lúc, dung lượng tệp cần giữ và thời điểm nhiều việc nhất. Nếu đã chạy thử trên máy của bạn, dùng mức tiêu thụ thực tế để so các gói VPS.",
        ],
        [
          "Chọn môi trường Docker",
          "Ở Hostinger, chọn VPS có Docker. Sau khi máy sẵn sàng, mở hPanel, vào VPS, chọn Quản lý (Manage) cạnh máy vừa thuê rồi tìm Docker Manager ở cột trái.",
          "projects",
        ],
        [
          "Kiểm tra tổng tiền",
          "Khách mới đủ điều kiện được giảm 20% cho giao dịch đầu khi thuê VPS từ 12 tháng qua liên kết giới thiệu. Xem giá kỳ đầu, giá gia hạn và chi phí sao lưu ở trang thanh toán trước khi xác nhận.",
        ],
      ],
    ],
    install: [
      "Cài VNBot bằng Docker Manager",
      "Bạn sẽ tạo một dự án trên VPS rồi mở VNBot bằng trình duyệt.",
      [
        [
          "Chuẩn bị máy",
          "Với VPS mới, đường dẫn Deploy on Hostinger mang theo cấu hình VNBot. Sau khi thanh toán, Hostinger chuẩn bị Docker và mở Docker Manager. Nếu đã có VPS với Docker, vào VPS → Manage → Docker Manager → Projects.",
          "projects",
        ],
        [
          "Mở cấu hình VNBot",
          "Trên VPS đã có, chọn Compose → Compose from URL. Dùng đường dẫn tệp Compose từ mục Tải VNBot → Docker. Nếu đi từ nút Deploy on Hostinger, cấu hình đã được điền sẵn.",
          "compose",
        ],
        [
          "Kiểm tra rồi triển khai",
          "Đặt tên dự án để nhận ra VNBot trong danh sách, điền VNBOT_DOMAIN (tên miền của bạn), VNBOT_OWNER_EMAIL (email chủ máy) và hộp thư gửi mã đăng nhập qua SMTP_URL, EMAIL_FROM. Tên miền cần trỏ về VPS và cổng 80, 443 cần mở cho HTTPS. Chọn Deploy. Ở Projects, mở dự án vừa tạo và kiểm tra các dịch vụ đã khởi động.",
          "from-url",
        ],
        [
          "Mở VNBot",
          "Dùng địa chỉ HTTPS bạn đã cấu hình cho VNBot. Đăng nhập bằng email chủ máy rồi thử giao việc. Trước khi giao việc cần Máy bot có trình duyệt, quản trị viên cần chạy script computer-network.sh đi kèm bản phát hành trong Terminal của VPS để thiết lập tường lửa cho Docker. Đọc bài Tên miền nếu đây là lần đầu bạn truy cập máy từ bên ngoài.",
          "vnbot-sign-in",
        ],
      ],
    ],
    domain: [
      "Dùng tên miền của bạn",
      "Mở VNBot tại một địa chỉ dễ nhớ như bot.example.com, kể cả khi dùng Free.",
      [
        [
          "Trỏ tên miền phụ",
          "Lấy địa chỉ IPv4 của VPS ở hPanel. Trong dịch vụ đang quản lý DNS, thêm bản ghi A cho tên bot trỏ vào IPv4 đó. Chỉ đổi tên miền phụ để giữ nguyên website và email đang dùng.",
          "dns-record",
        ],
        [
          "Kiểm tra tên miền",
          "Thay tên ví dụ bằng tên của bạn và chạy lệnh sau trên máy của bạn. Địa chỉ trả về phải khớp với IPv4 đã nhập.",
          null,
          "nslookup bot.example.com",
        ],
        [
          "Mở bằng HTTPS",
          "Điền tên miền vào VNBOT_DOMAIN trong dự án. Cho phép truy cập cổng 80 và 443 để Caddy cấp chứng chỉ và phục vụ HTTPS. Thử mở từ một mạng khác, kiểm tra trình duyệt chấp nhận chứng chỉ rồi đăng nhập. Chỉ xuất bản cổng web.",
        ],
      ],
    ],
    remote: [
      "Chọn cách truy cập từ xa",
      "Địa chỉ bạn mở phụ thuộc vào máy nào đang giữ dữ liệu.",
      [
        [
          "VNBot trên VPS của bạn",
          "Mở tên miền HTTPS đã trỏ tới VPS và đăng nhập vào đúng bản VNBot đó. Với Free, bạn tự quản lý DNS, chứng chỉ và thời gian hoạt động của VPS.",
        ],
        [
          "VNBot trên Máy của bạn",
          "Nếu dùng Cổng điều khiển từ xa do AIKING cung cấp, bật Điều khiển từ xa trong VNBot khi tài khoản có quyền, giữ máy đang chạy rồi mở cổng từ thiết bị khác.",
        ],
        [
          "Làm cùng đồng nghiệp",
          "Organization quản lý thành viên và quyền. Gói Team cấp quyền theo gói cho Organization. Khi mời người vào Space, chọn đúng Space và tài khoản. Thuê một VPS chỉ cung cấp hạ tầng.",
        ],
      ],
    ],
    updates: [
      "Cập nhật bản Docker",
      "Dùng lại dự án và dữ liệu khi chuyển sang bản phát hành mới.",
      [
        [
          "Trước khi đổi phiên bản",
          "Ghi lại phiên bản đang dùng, tên dự án và thời điểm sao lưu. Dừng các việc đang chạy rồi tạo snapshot trước khi nâng cấp.",
        ],
        [
          "Mở đúng dự án",
          "Trong Docker Manager → Projects, mở dự án VNBot hiện tại. Đối chiếu cấu hình phiên bản mới từ AIKING, giữ nguyên ổ lưu dữ liệu và các thiết lập riêng trước khi triển khai lại.",
          "project-status",
        ],
        [
          "Kiểm tra sau cập nhật",
          "Đăng nhập bằng tài khoản cũ. Mở lịch sử trò chuyện, tệp đính kèm và một bot đã cài. Gửi tin nhắn thử trước khi cho bot tiếp tục lịch làm việc.",
        ],
      ],
    ],
    backup: [
      "Sao lưu và khôi phục",
      "Bản sao cần giữ được cuộc trò chuyện, tệp và các kết nối của bot.",
      [
        [
          "Chọn thời điểm",
          "Đợi các việc đang chạy hoàn tất rồi tạm dừng hoạt động ghi. Trong phần quản lý VPS, mở Backups & snapshots và kiểm tra bản sao gần nhất.",
        ],
        [
          "Tạo snapshot trước thay đổi",
          "Tạo snapshot toàn bộ VPS để giữ cùng bộ ổ lưu dữ liệu, khóa mã hóa và chứng chỉ HTTPS. Ghi lại thời điểm và phiên bản tương ứng. Lưu riêng các thông tin phục hồi ở nơi bạn kiểm soát.",
          "snapshot",
        ],
        [
          "Kiểm tra khả năng phục hồi",
          "Khôi phục snapshot sẽ ghi đè VPS hiện tại. Đọc lại thời điểm, lưu những thay đổi mới cần giữ rồi mới xác nhận. Sau khi khôi phục, mở lại một cuộc trò chuyện, tệp và kết nối trước khi chạy lịch.",
          "backup-list",
        ],
      ],
    ],
    troubleshooting: [
      "Xử lý lỗi khi triển khai",
      "Bắt đầu ở bước đầu tiên chưa thành công.",
      [
        [
          "Docker Manager báo lỗi",
          "Tìm tên dự án ở Projects, rồi mở nút Terminal (Web Console) ở góc trên bên phải. Thay vnbot trong lệnh bên dưới bằng tên dự án của bạn để đọc nhật ký triển khai. Nếu có lỗi tải image, kiểm tra lại đường dẫn Compose bản phát hành.",
          "project-status",
          "cat /docker/vnbot/.build.log",
        ],
        [
          "Tên miền chưa mở được",
          "Kiểm tra IPv4, bản ghi DNS và chứng chỉ HTTPS. Nếu Projects báo dịch vụ đang chạy nhưng trình duyệt không kết nối được, đối chiếu địa chỉ công khai và cổng web.",
        ],
        [
          "Đăng nhập được nhưng không thấy bot",
          "Đối chiếu tên miền, email và Space đang mở. Trước khi tạo bot mới, kiểm tra dự án còn gắn đúng ổ dữ liệu cũ. Khi nhờ hỗ trợ, chỉ gửi thời điểm và thông báo lỗi đã che thông tin riêng.",
        ],
      ],
    ],
    cloud: [
      "VPS riêng hay VNBot Cloud?",
      "Quyết định dựa vào người sẽ chăm máy mỗi ngày.",
      [
        [
          "Bạn tự vận hành",
          "Bạn chọn nhà cung cấp VPS, quản lý tên miền và quyết định lúc cập nhật. Bot có thể làm việc lúc bạn tắt máy cá nhân nếu VPS còn chạy. Chi phí VPS do bạn trả cho nhà cung cấp.",
        ],
        [
          "Bạn dùng VNBot Cloud",
          "AIKING giữ hạ tầng hoạt động. Bạn chọn gói theo quyền lợi và nhu cầu làm việc của đội bot. Kiểm tra giá kỳ đầu, giá gia hạn và quyền lợi trước khi chọn gói.",
        ],
        [
          "Bạn vận hành cho cả đội",
          "Chọn quyền và số thành viên theo Organization. Nếu cần AIKING triển khai trên hạ tầng doanh nghiệp, xem dịch vụ Business. Nếu tự vận hành cho riêng mình, bạn vẫn có thể dùng Free.",
        ],
      ],
    ],
  },
  en: {
    vps: [
      "Choose a Docker VPS",
      "Size the server for your bots’ busiest shift.",
      [
        [
          "Estimate your workload",
          "Count concurrent browsers, files you need to retain and peak activity. If you already run VNBot locally, use those measurements to compare VPS plans.",
        ],
        [
          "Select a Docker environment",
          "Choose a VPS with Docker. Once it is ready, open VPS in hPanel, choose Manage beside the server and find Docker Manager in the sidebar.",
          "projects",
        ],
        [
          "Check the renewal price",
          "Eligible new customers get 20% off their first qualifying VPS purchase for a term of at least 12 months through the referral link. Review the initial total, renewal price and backup costs at checkout.",
        ],
      ],
    ],
    install: [
      "Install with Docker Manager",
      "Create a project on your VPS and open VNBot in a browser.",
      [
        [
          "Prepare your server",
          "For a new VPS, Deploy on Hostinger carries the VNBot configuration through checkout. Hostinger prepares Docker and opens Docker Manager. For an existing Docker VPS, go to VPS → Manage → Docker Manager → Projects.",
          "projects",
        ],
        [
          "Load VNBot’s configuration",
          "On an existing VPS, select Compose → Compose from URL. Paste the release Compose URL from Download VNBot → Docker. Deploy on Hostinger fills the configuration for you.",
          "compose",
        ],
        [
          "Review and deploy",
          "Choose a project name, set VNBOT_DOMAIN to your hostname, VNBOT_OWNER_EMAIL to the owner email and SMTP_URL and EMAIL_FROM for sign-in mail. Point the hostname to your VPS and allow ports 80 and 443 for HTTPS. Select Deploy. Open the project in Projects and check that its services started.",
          "from-url",
        ],
        [
          "Open VNBot",
          "Open the HTTPS address you configured for VNBot. Sign in with the owner email and send a test task. Before using a bot computer or browser, the VPS administrator must run the computer-network.sh script supplied with the release in the VPS terminal to configure Docker firewall rules. See the domain guide if this is your first visit from another network.",
          "vnbot-sign-in",
        ],
      ],
    ],
    domain: [
      "Use your own domain",
      "Open your instance at an address such as bot.example.com, including on Free.",
      [
        [
          "Point a subdomain",
          "Copy the VPS IPv4 address from hPanel. At your DNS provider, create an A record named bot pointing to that IP. Using a subdomain leaves your existing website and mail in place.",
          "dns-record",
        ],
        [
          "Check the address",
          "Replace the example below with your subdomain and run it from your own computer. Compare the result with your VPS IPv4.",
          null,
          "nslookup bot.example.com",
        ],
        [
          "Open over HTTPS",
          "Set VNBOT_DOMAIN in the project. Allow ports 80 and 443 so Caddy can issue a certificate and serve HTTPS. Open the site from another network, verify the certificate and sign in. Expose only the web endpoint.",
        ],
      ],
    ],
    remote: [
      "Access from another device",
      "The address you open depends on which machine holds your data.",
      [
        [
          "Your VPS",
          "Open the HTTPS domain pointing to your server. With Free, you manage DNS, certificates and availability yourself.",
        ],
        [
          "Your computer",
          "To use AIKING’s remote access portal, enable remote access in VNBot with an eligible account. Keep the computer running and open the portal on a second device.",
        ],
        [
          "Your colleagues",
          "An Organization manages membership and permissions. The Team plan grants entitlements to that Organization. Invite colleagues to their intended Space. Renting a VPS pays for hosting.",
        ],
      ],
    ],
    updates: [
      "Update a Docker installation",
      "Keep your project and its data across releases.",
      [
        [
          "Prepare for the update",
          "Record the running version, project name and latest backup time. Let running work finish, then take a snapshot.",
        ],
        [
          "Open the existing project",
          "Open your existing VNBot project from Docker Manager → Projects. Review AIKING’s new release configuration and retain the existing volumes and private settings when redeploying.",
          "project-status",
        ],
        [
          "Verify your data",
          "Sign in with the original account. Open an existing conversation, attachment and bot. Send a test message before resuming scheduled work.",
        ],
      ],
    ],
    backup: [
      "Back up and recover",
      "Keep the conversations, files and connections your bots need.",
      [
        [
          "Choose a quiet time",
          "Let current tasks finish and pause writes. In the VPS management panel open Backups & snapshots and check the last backup time.",
        ],
        [
          "Take a snapshot",
          "Snapshot the whole VPS so data volumes, encryption keys and HTTPS certificates can be restored together. Record the release and time. Store your recovery information separately.",
          "snapshot",
        ],
        [
          "Verify recovery",
          "Restoring a snapshot replaces the current VPS state. Check its timestamp and save newer changes you need before confirming. Open an old conversation, file and connection before resuming schedules.",
          "backup-list",
        ],
      ],
    ],
    troubleshooting: [
      "Troubleshoot a deployment",
      "Start with the first step that fails.",
      [
        [
          "A service fails to start",
          "Find the project name under Projects and open Terminal (Web Console) in the upper right. Replace vnbot in the command below with the project name to read its deployment log. If an image fails to download, check the release Compose URL.",
          "project-status",
          "cat /docker/vnbot/.build.log",
        ],
        [
          "The domain does not open",
          "Check the VPS IPv4, DNS record and HTTPS certificate. If the project is running but unreachable, check its public address and web port.",
        ],
        [
          "Your bots are missing",
          "Verify the domain, email and Space. Check that the original volume is still mounted before creating another bot. Redact private information from diagnostic messages.",
        ],
      ],
    ],
    cloud: [
      "Your VPS or VNBot Cloud?",
      "Choose who will take care of the server each day.",
      [
        [
          "Self-host",
          "Choose a VPS provider, manage your domain and decide when to update. Bots can work while your personal computer is off if the VPS is running. You pay the hosting provider for the VPS.",
        ],
        [
          "Use VNBot Cloud",
          "AIKING operates the infrastructure. Choose a plan for the benefits and work your team needs. Check the first term, renewal and included benefits.",
        ],
        [
          "Work with your team",
          "Choose the plan and membership for the Organization. Business is available for assisted deployment on company infrastructure. Free is available for personal self-hosting.",
        ],
      ],
    ],
  },
};
const sources = {
  vps: [manager, referral],
  install: [deploy, manager],
  domain: [dns],
  remote: ["https://app.vnbot.run"],
  updates: [projects],
  backup: [backups],
  troubleshooting: [troubleshooting, projects],
  cloud: [],
};
const related = {
  vps: ["install", "cloud"],
  install: ["domain", "troubleshooting"],
  domain: ["remote", "install"],
  remote: ["domain", "cloud"],
  updates: ["backup", "troubleshooting"],
  backup: ["updates", "troubleshooting"],
  troubleshooting: ["install", "domain"],
  cloud: ["vps", "remote"],
};
const screenshots = {
  "dns-record": [
    "Bản ghi A trong hPanel: chọn loại, nhập tên và IPv4 của VPS",
    "An A record in hPanel: type, hostname and VPS IPv4",
    support + "4468886-how-to-manage-a-records-in-hostinger/",
  ],
  snapshot: ["Nút Create Snapshot trong hPanel", "Create Snapshot in hPanel", backups],
  "backup-list": [
    "Vị trí snapshot trong danh sách bản sao VPS",
    "The saved snapshot above the VPS backup list",
    backups,
  ],
  "project-status": [
    "Danh sách dự án và trạng thái trong Docker Manager",
    "Project list and status in Docker Manager",
    projects,
  ],
  "vnbot-sign-in": [
    "Màn hình đăng nhập trên bản thử VNBot",
    "Sign-in screen on the VNBot test instance",
  ],
  projects: ["Projects trong Docker Manager", "Projects in Docker Manager", projects],
  compose: ["Menu Compose trong Docker Manager", "The Compose menu in Docker Manager", manager],
  "from-url": [
    "Biểu mẫu Compose from URL và nút Deploy",
    "Compose from URL form and Deploy button",
    manager,
  ],
};
const langCopy = (t, vi, en) => (t.lang === "vi" ? vi : en);
function figure(t, id) {
  const [vi, en, url] = screenshots[id],
    caption = langCopy(t, vi, en);
  return `<figure class="hpanel-shot"><a href="/img/hostinger/${id}.webp"><img src="/img/hostinger/${id}.webp" loading="lazy" alt="${esc(caption)}"></a><figcaption>${esc(caption)}${url ? ` · <a href="${url}">Hostinger</a>` : ""}</figcaption></figure>`;
}
function guideSidebar(t, current) {
  const tx = texts[t.lang],
    word = langCopy(t, "Tìm bài hướng dẫn", "Search guides");
  return `<details class="guide-nav-disclosure" open><summary>${langCopy(t, "Tìm và chọn bài hướng dẫn", "Find a guide")}</summary><nav class="docs-side" aria-label="${word}" data-guide-search><a class="docs-home" href="${t.path}${guidesRoot}">${langCopy(t, "Hướng dẫn VPS", "VPS guides")}</a>
    <label hidden><input type="search" placeholder="${word}" aria-label="${word}"></label>${Object.entries(
      tx,
    )
      .map(
        ([id, [title, desc, steps]]) =>
          `<a data-guide-entry="${esc([title, desc, ...steps.map((s) => s[0])].join(" "))}" href="${t.path}${guidesRoot}${id}/"${id === current ? ' aria-current="page"' : ""}>${esc(title)}</a>`,
      )
      .join(
        "",
      )}<p hidden role="status">${langCopy(t, "Không tìm thấy bài.", "No matching guide.")}</p></nav></details>`;
}
function code(t, cmd) {
  return `<div class="guide-command"><pre><code>${esc(cmd)}</code></pre><button type="button" data-copy>${langCopy(t, "Sao chép", "Copy")}</button><span aria-live="polite"></span></div>`;
}
export function guidePages(t, shell) {
  const tx = texts[t.lang],
    base = t.path + guidesRoot,
    label = langCopy(t, "Hướng dẫn VPS Hostinger", "Hostinger VPS guides"),
    intro = langCopy(
      t,
      "Chọn máy, cài VNBot và mở đội bot từ tên miền riêng của bạn.",
      "Choose a server, install VNBot and access your bots on your own domain.",
    );
  const ids = Object.keys(tx);
  const link = (id) => `<a href="${base}${id}/">${esc(tx[id][0])}</a>`;
  const options = downloadOptions(t.lang);
  const host = options.find((o) => o.id === "hostinger"),
    docker = options.find((o) => o.id === "docker");
  const firewall = docker?.href ? new URL("computer-network.sh", docker.href).href : null;
  const installActions =
    host?.href && new URL(host.href, "https://vnbot.run").searchParams.has("compose_url")
      ? `<div class="guide-actions"><a class="btn btn-primary" rel="sponsored noopener" href="${esc(host.href)}">Deploy on Hostinger ${lucide("arrow-up-right",15)}</a>${docker?.href ? `<a href="${esc(docker.href)}">Docker Compose ${lucide("download",15)}</a>` : ""}</div>`
      : `<p class="release-notice">${langCopy(t, "Bản Docker dành cho VPS đang được chuẩn bị. Hãy chờ liên kết phát hành ở mục Tải VNBot trước khi thuê máy để cài.", "The Docker release for VPS is being prepared. Check Download VNBot for the release link before renting a server to install it.")}</p>`;
  const crumbs = (title) =>
    `<nav class="crumbs" aria-label="Breadcrumb"><a href="${t.path}">VNBot</a> / <a href="${base}">${label}</a>${title ? ` / <span>${esc(title)}</span>` : ""}</nav>`;
  const cards = ids.map((id) => `<li>${link(id)}<p>${esc(tx[id][1])}</p></li>`).join("");
  const hub = shell(t, {
    slug: guidesRoot,
    title: label,
    description: intro,
    body: `<div class="w docs">${guideSidebar(t, "")}<article class="guide guide-hub">${crumbs("")}<h1>${label}</h1><p class="guide-lead">${intro}</p>${installActions}<ol class="guide-index">${cards}</ol>${campaign(t)}</article></div>`,
  });
  return [
    [guidesRoot, hub],
    ...ids.map((id, i) => {
      const [title, description, sections] = tx[id],
        slug = guidesRoot + id + "/";
      const steps = sections
        .map(
          ([head, body, img, cmd], j) =>
            `<section id="step-${j + 1}"><h2>${esc(head)}</h2><p>${esc(body)}</p>${cmd ? code(t, cmd) : ""}${firewall && id === "install" && img === "vnbot-sign-in" ? `<a href="${esc(firewall)}">${langCopy(t, "Tải script cấu hình mạng cho Máy bot", "Download the bot computer network setup script")}</a>` : ""}${img ? figure(t, img) : ""}</section>`,
        )
        .join("");
      const toc = `<nav class="guide-toc" aria-label="${langCopy(t, "Trong bài", "On this page")}"><strong>${langCopy(t, "Trong bài", "On this page")}</strong>${sections.map(([head], j) => `<a href="#step-${j + 1}">${esc(head)}</a>`).join("")}</nav>`;
      const body = `<div class="w docs">${guideSidebar(t, id)}<article class="guide">${crumbs(title)}<h1>${esc(title)}</h1><p class="guide-lead">${esc(description)}</p>${id === "install" ? installActions : ""}<details class="mobile-toc"><summary>${langCopy(t, "Trong bài", "On this page")}</summary>${toc}</details>${steps}
    <aside class="guide-related"><h2>${langCopy(t, "Đọc tiếp", "Related guides")}</h2>${related[id].map(link).join("")}${sources[id].map((url) => `<a href="${url}">${url === referral ? langCopy(t, "Chương trình giới thiệu Hostinger", "Hostinger referral program") : id === "remote" ? langCopy(t, "Mở Cổng điều khiển từ xa", "Open the remote access portal") : url === deploy ? "Deploy on Hostinger" : url === manager ? "Hostinger Docker Manager" : langCopy(t, "Tài liệu Hostinger", "Hostinger documentation")} ${lucide("arrow-up-right",15)}</a>`).join("")}</aside>
    <nav class="guide-pager">${i ? `<a rel="prev" href="${base}${ids[i - 1]}/">${lucide("arrow-left",15)} ${esc(tx[ids[i - 1]][0])}</a>` : ""}${i < ids.length - 1 ? `<a rel="next" href="${base}${ids[i + 1]}/">${esc(tx[ids[i + 1]][0])} ${lucide("arrow-right",15)}</a>` : ""}</nav>${id === "vps" ? campaign(t) : `<a class="guide-partner" href="${affiliate}" rel="sponsored noopener">${langCopy(t, "Xem ưu đãi VPS tại Hostinger", "View VPS offers at Hostinger")} ${lucide("arrow-up-right",15)}</a>`}</article>${toc}</div>`;
      return [slug, shell(t, { slug, title, description, body })];
    }),
  ];
}

export function campaign(t) {
  const vi = t.lang === "vi";
  return `<aside class="partner-campaign" id="aiking-hostinger"><div class="campaign-copy">
    <div class="campaign-brands"><img src="/brand/aiking-group.webp" alt="AIKING" width="52" height="50"><span aria-hidden="true">×</span><img src="/brand/hostinger-logo.svg" alt="Hostinger" width="123" height="25"></div>
    <h2>${vi ? "Giảm " : ""}<strong>20<span>%</span></strong> ${vi ? "khi thuê VPS lần đầu" : "off your first VPS purchase"}</h2>
    <p>${vi ? "Dành cho khách mới chọn VPS từ 12 tháng qua liên kết giới thiệu. Kiểm tra mức giảm và giá gia hạn trên đơn của bạn trước khi thanh toán." : "For eligible new customers on VPS terms of 12 months or more. The discount applies to the first purchase. Check your total and renewal price at Hostinger."}</p>
    <div class="campaign-actions"><a class="btn btn-primary" rel="sponsored noopener" href="${affiliate}">${vi ? "Xem ưu đãi tại Hostinger" : "See my VPS offer"} ${lucide("arrow-up-right",15)}</a><a href="${t.path}${guidesRoot}install/">${vi ? "Xem cách cài VNBot" : "See how to install VNBot"} ${lucide("arrow-right",15)}</a></div>
    <small>${vi ? "Liên kết giới thiệu" : "Referral link"} · <a href="${terms}">${vi ? "Điều kiện áp dụng" : "Offer terms"}</a></small></div>
    <img class="server-illustration" src="/img/hostinger/server-studio.webp" width="1050" height="788" decoding="async" alt=""></aside>`;
}
