// Copy for the landing's deeper pages and the shared header and footer, one object per language.
// Decisions: spec 080 (plan repo), WORDING.md and DELIVERY.md. Items marked `pending` wait on a ticket
// and only appear in the --preview build with a "Mẫu" tag; Cloud commercial plans toggle via LANDING_CLOUD_COMMERCIAL_ENABLED.
import { CLOUD_COMMERCIAL_ENABLED, desktopRelease } from "./distribution.mjs";

export const viPages = {
  nav: [
    { slug: "kho-bot/", label: "Kho bot" },
    { slug: "bang-gia/", label: "Bảng giá" },
    { slug: "doanh-nghiep/", label: "Doanh nghiệp" },
    { slug: "tu-van-hanh/", label: "Tự vận hành" },
    { slug: "co-gi-moi/", label: "Có gì mới" },
  ],
  footer: {
    product: {
      title: "Sản phẩm",
      links: [
        { slug: "kho-bot/", label: "Kho bot" },
        { slug: "bang-gia/", label: "Bảng giá" },
        { slug: "co-gi-moi/", label: "Có gì mới" },
        { slug: "support/", label: "Hỗ trợ" },
        { help: true, label: "Hướng dẫn" },
        { downloads: true, label: "Các bản tải khác" },
      ],
    },
    business: {
      title: "Doanh nghiệp",
      links: [
        { slug: "doanh-nghiep/", label: "Cho doanh nghiệp" },
        { slug: "tu-van-hanh/", label: "Tự vận hành" },
        { aiking: true, label: "Hợp tác với AIKING" },
      ],
    },
    legal: {
      title: "Pháp lý",
      links: [
        { slug: "dieu-khoan/", label: "Điều khoản sử dụng" },
        { slug: "quyen-rieng-tu/", label: "Chính sách bảo mật" },
      ],
    },
  },
  pricing: {
    title: "Bảng giá VNBot",
    description: CLOUD_COMMERCIAL_ENABLED
      ? "Bắt đầu miễn phí trên máy của bạn. Lên VNBot Cloud khi muốn bot làm cả lúc bạn tắt máy."
      : "Tải và dùng miễn phí 100% trên máy của bạn hoặc tự vận hành bằng Docker. VNBot Cloud sắp ra mắt.",
    eyebrow: "Bảng giá",
    h1: "Chọn cách dùng phù hợp",
    sub: CLOUD_COMMERCIAL_ENABLED
      ? "Bắt đầu miễn phí trên máy của bạn. Lên VNBot Cloud khi muốn bot làm cả lúc bạn tắt máy."
      : "Bắt đầu miễn phí 100% trên máy tính cá nhân với 22 mẫu bot tiếng Việt. VNBot Cloud (máy bot đám mây) đang hoàn thiện và sẽ sớm ra mắt.",
    monthly: "Theo tháng",
    yearly: "Theo năm",
    yearlyNote: "chỉ tính 10 tháng",
    included: "Gói có gì",
    gifts: "Quà khi tham gia",
    plans: CLOUD_COMMERCIAL_ENABLED
      ? [
          {
            key: "free",
            name: "Free",
            price: "0đ",
            lead: "Dùng ngay trên máy của bạn",
            points: ["Bot làm việc trên máy tính của bạn", "Dùng tài khoản ChatGPT, Claude bạn đang có", "22 mẫu bot tiếng Việt miễn phí", "Windows (.msi/.exe), macOS, Linux"],
            cta: "download",
          },
          {
            key: "starter",
            name: "gói Starter",
            price: "199.000đ",
            priceYear: "1.990.000đ",
            lead: "Cho cá nhân và nhóm nhỏ, tới 5 người",
            points: [
              "Máy bot đám mây, bot làm cả khi bạn tắt máy",
              "Hạn mức máy hằng tháng, hiện theo phần trăm",
              "Hạn mức lưu trữ 10 GB",
              "Bộ bot đặc quyền và bản cập nhật chính thức",
            ],
            gifts: [{ text: "Một Bộ bot đặc quyền, giữ vĩnh viễn", pending: "quà" }],
            cta: "start",
            ctaLabel: "Dùng thử 7 ngày",
            highlight: true,
          },
          {
            key: "team",
            name: "gói Team",
            price: "599.000đ",
            priceYear: "5.990.000đ",
            lead: "Cho đội tới 20 người",
            points: ["Thêm tài nguyên cho đội bot", "Mỗi phòng ban một không gian riêng", "Hạn mức lưu trữ 30 GB", "Mọi Bộ bot đặc quyền"],
            gifts: [{ text: "Bộ bot cho phòng ban", pending: "quà" }],
            cta: "start",
            ctaLabel: "Chọn gói Team",
          },
          {
            key: "business",
            name: "Business",
            price: "Liên hệ",
            lead: "Khi doanh nghiệp cần hạ tầng riêng",
            points: ["Máy Team trên máy chủ của bạn", "Bộ bot theo quy trình riêng", "Hợp đồng và hóa đơn"],
            cta: "aiking",
            ctaLabel: "Liên hệ AIKING",
          },
        ]
      : [
          {
            key: "free",
            name: "Free Desktop",
            price: "0đ",
            lead: "Dùng ngay trên máy cá nhân của bạn",
            points: [
              "Bot chạy trực tiếp trên máy tính Windows, macOS, Linux",
              "Dùng tài khoản ChatGPT, Claude, Gemini, Grok bạn đã có",
              "Toàn bộ 22 mẫu bot tiếng Việt & kỹ năng đầy đủ",
              "Cũng có thể tự vận hành Docker trên VPS với tài khoản chưa có gói Cloud",
            ],
            cta: "download",
            highlight: true,
          },
          {
            key: "starter",
            name: "gói Starter",
            price: "Sắp ra mắt",
            comingSoon: true,
            statusBadge: "Sắp ra mắt",
            lead: "VNBot Cloud cho cá nhân và nhóm nhỏ, tới 5 người",
            points: [
              "Máy bot đám mây, bot làm cả khi bạn tắt máy",
              "Hạn mức máy hằng tháng rõ ràng theo phần trăm",
              "Lưu trữ đám mây 10 GB",
              "Bộ bot đặc quyền do AIKING tuyển chọn",
            ],
            cta: "comingSoon",
            ctaLabel: "Sắp ra mắt",
          },
          {
            key: "team",
            name: "gói Team",
            price: "Sắp ra mắt",
            comingSoon: true,
            statusBadge: "Sắp ra mắt",
            lead: "VNBot Cloud cho đội tới 20 người",
            points: [
              "Tài nguyên đám mây lớn hơn cho cả phòng ban",
              "Mỗi phòng ban một không gian làm việc riêng",
              "Lưu trữ đám mây 30 GB",
              "Quyền quản lý thành viên theo Organization",
            ],
            cta: "comingSoon",
            ctaLabel: "Sắp ra mắt",
          },
          {
            key: "business",
            name: "Business",
            price: "Liên hệ",
            lead: "Khi doanh nghiệp cần hạ tầng riêng",
            points: ["Triển khai trên máy chủ của doanh nghiệp", "Bộ bot theo quy trình riêng", "Hợp đồng và hóa đơn VAT"],
            cta: "aiking",
            ctaLabel: "Liên hệ AIKING",
          },
        ],
    per: { month: "/tháng", year: "/năm" },
    tiers: {
      title: "Quyền lợi theo cách dùng",
      cols: [
        { title: "Ai cũng có (Miễn phí)", items: ["App Desktop cho Windows, macOS, Linux", "22 mẫu bot tiếng Việt trong Kho bot", "Tự vận hành Docker cho tài khoản chưa có gói Cloud", "Cộng đồng AIKING & tài liệu tiếng Việt"] },
        {
          title: CLOUD_COMMERCIAL_ENABLED ? "Gói trả phí có thêm" : "VNBot Cloud (Sắp ra mắt)",
          items: ["Máy bot đám mây 24/7 khi bạn tắt máy", "Bộ bot đặc quyền AIKING phát hành riêng", "Quản lý đội nhóm & lưu trữ đám mây"],
        },
        { title: "Ưu đãi đối tác", items: ["AIKING Store", "Hostinger, khi thuê VPS để tự vận hành"] },
      ],
    },
    trial: CLOUD_COMMERCIAL_ENABLED
      ? {
          title: "Dùng thử VNBot Cloud",
          items: [
            "7 ngày, không cần thẻ",
            "Xác minh số điện thoại qua Zalo",
            "Máy bot đám mây cỡ nhỏ. Hạn mức dùng thử hiện rõ trước khi bạn bắt đầu.",
            "Hết dùng thử, bot và dữ liệu được giữ 30 ngày",
          ],
        }
      : {
          title: "VNBot Cloud sắp ra mắt",
          items: [
            "Hạ tầng VNBot Cloud trả phí đang hoàn thiện và chưa mở đăng ký thương mại.",
            "Bạn có thể tải VNBot Desktop miễn phí ngay hôm nay để chạy đầy đủ 22 mẫu bot trên máy của mình.",
            "Khi VNBot Cloud mở, bạn chỉ cần xuất file bot từ máy tính hoặc tiếp tục dùng song song.",
          ],
        },
    payment: CLOUD_COMMERCIAL_ENABLED
      ? {
          title: "Thanh toán",
          items: [
            "Chuyển khoản bằng mã QR ngân hàng. Gói kích hoạt ngay khi tiền về.",
            "Không tự trừ tiền. Hết kỳ, bạn chủ động gia hạn.",
            "Có hóa đơn cho doanh nghiệp.",
          ],
        }
      : {
          title: "Dùng miễn phí & Tự vận hành",
          items: [
            `VNBot Desktop bản ${desktopRelease.version} miễn phí 100%, không cần thẻ thanh toán.`,
            "Nếu có tài khoản chưa có gói Cloud, bạn vẫn có thể tự vận hành VNBot bằng Docker trên VPS Linux của mình.",
            "Liên hệ AIKING nếu doanh nghiệp cần tư vấn triển khai riêng.",
          ],
        },
    faq: CLOUD_COMMERCIAL_ENABLED
      ? [
          { q: "Hết hạn mức máy thì sao?", a: "Máy bot đám mây tạm dừng tới ngày làm mới. Bot, kỹ năng và dữ liệu vẫn còn nguyên. Bạn có thể nâng gói, hoặc dùng bot trên máy của bạn." },
          { q: "Nâng gói giữa kỳ tính tiền thế nào?", a: "Gói mới bắt đầu ngay khi tiền về. Phần tiền còn lại của gói cũ được trừ vào, làm tròn xuống tới 1.000đ." },
          { q: "Hạ gói thì sao?", a: "Gói thấp hơn bắt đầu khi kỳ bạn đã trả kết thúc." },
          { q: "Có hoàn tiền phần chưa dùng không?", a: "Không. Vì vậy bạn nên dùng thử 7 ngày trước khi mua." },
          { q: "Ngừng gói thì bot của tôi ra sao?", a: "Máy bot đám mây dừng, dữ liệu được giữ 30 ngày. Trong thời gian đó bạn có thể gia hạn, hoặc xuất bot ra file để dùng tiếp trên máy của bạn." },
        ]
      : [
          { q: "Bản Desktop có mất phí không?", a: "Không. VNBot Desktop miễn phí 100%, chạy trên Windows, macOS và Linux với tài khoản AI bạn đang có." },
          { q: "Khi nào VNBot Cloud mở đăng ký?", a: "VNBot Cloud đang ở trạng thái Sắp ra mắt. Chúng tôi sẽ thông báo trên vnbot.run và nhóm Zalo cộng đồng ngay khi mở hạ tầng thương mại." },
          { q: "Tài khoản chưa có gói Cloud có chạy bot 24/7 được không?", a: "Được. Bạn có thể tự vận hành VNBot bằng Docker Compose trên VPS Linux riêng bất kỳ lúc nào mà không cần gói Cloud." },
          { q: "Doanh nghiệp muốn triển khai riêng thì sao?", a: "Liên hệ AIKING để được tư vấn gói Business chạy trên hạ tầng riêng và xuất hóa đơn công ty." },
        ],
    faqTitle: CLOUD_COMMERCIAL_ENABLED ? "Câu hỏi về thanh toán" : "Câu hỏi thường gặp",
  },
  kho: {
    title: "Kho bot VNBot",
    description: "Đội bạn đang thiếu người làm gì? Chọn một chuyên môn, xem bot đã biết làm gì rồi thêm vào đội.",
    eyebrow: "Kho bot",
    h1: "Chọn bot đầu tiên cho đội của bạn",
    sub: "Xem bot sẽ gửi gì, cần kết nối ứng dụng nào và chạy lúc mấy giờ. Cài mẫu trong VNBot, rồi chỉnh lời dặn và bật lịch của riêng bạn.",
    all: "Tất cả",
    sample: "Kết quả mẫu", category: "Lọc theo công việc", view: "Xem mẫu trong Kho bot",
    soon: "Khi có phiên bản mới, bạn chọn lúc cập nhật bot đã cài.",
    needs: "Cần kết nối",
    schedule: "Lịch chạy",
    paused: "tạm dừng cho tới khi bạn bật",
    plan: { free: "Miễn phí", starter: "gói Starter", pro: "gói Team" },
    install: "Thêm một bot vào đội của bạn",
    installHelp: "Trong app VNBot, mở Kho bot, chọn mẫu rồi bấm Tạo bot. Bạn quyết định khi nào bot bắt đầu chạy.",
    storeLine: "Tìm thêm skill, template và workflow trên AIKING Store",
  },
  business: {
    title: "VNBot cho doanh nghiệp",
    description: "Cả công ty một đội AI, mỗi phòng ban một không gian riêng.",
    eyebrow: "Cho doanh nghiệp",
    h1: "Cả công ty một đội AI",
    sub: "Mỗi phòng ban một không gian riêng. Cả công ty dùng chung một hạ tầng hoặc gói Team khi VNBot Cloud ra mắt.",
    orgTitle: "Mỗi phòng ban một không gian làm việc",
    orgPoints: [
      { text: "Mời đồng nghiệp vào Organization bằng email." },
      { text: "Mỗi không gian có bot, kỹ năng và dữ liệu riêng: Marketing không lẫn với Bán hàng." },
      { text: "Chủ quản lý gói, thanh toán và khóa bí mật. Thành viên giao việc và chỉnh bot dùng chung." },
    ],
    howTitle: "Cả đội làm việc với bot",
    how: [
      { icon: "users", title: "Giao thẳng hoặc qua trưởng nhóm", text: "Nhắn thẳng bot Marketing hay bot Nghiên cứu, hoặc để bot trưởng nhóm chia việc." },
      { icon: "book-open", title: "Nhân viên dạy bot", text: "Ai giỏi việc gì thì dạy bot việc đó. Cả phòng dùng chung kỹ năng.", pending: "01" },
      { icon: "shield-check", title: "Dữ liệu nằm đúng chỗ", text: "Chạy trên máy cá nhân, tự vận hành trên VPS riêng hoặc trên hạ tầng doanh nghiệp." },
    ],
    plansTitle: "Gói cho đội",
    faq: [
      { q: "Nhân viên có phải mua gói riêng không?", a: "Không. Với Docker tự vận hành hoặc gói Team khi Cloud ra mắt, nhân viên trong Organization dùng chung không gian làm việc." },
      { q: "Có hóa đơn cho công ty không?", a: "Có. AIKING xuất hóa đơn VAT cho doanh nghiệp ký hợp đồng Business." },
      { q: "Chúng tôi muốn chạy trên máy chủ riêng?", a: "Bạn có thể tự vận hành VNBot bằng Docker trên VPS Linux, kể cả với tài khoản chưa có gói Cloud. Nếu muốn AIKING triển khai cho doanh nghiệp, chọn Business." },
    ],
    cta: "Nói chuyện với AIKING",
  },
  selfHost: {
    title: "Tự vận hành VNBot",
    description: "Đội bot chạy trên máy chủ Linux của bạn bằng Docker Compose, không cần mã nguồn.",
    eyebrow: "Tự vận hành",
    h1: "Đội bot chạy trên máy chủ của bạn",
    sub: "Bạn chọn nơi lưu dữ liệu, triển khai bằng Docker Compose trên VPS Linux hoặc Docker Manager và tự quản lý chi phí hạ tầng.",
    ways: {
      title: "Bốn cách chạy VNBot",
      rows: [
        { name: "Máy của bạn", text: "App desktop cho máy tính cá nhân (Windows, macOS, Linux). Miễn phí, bot làm việc khi máy bạn bật." },
        {
          name: "VNBot Cloud",
          text: CLOUD_COMMERCIAL_ENABLED
            ? "AIKING lo máy bot đám mây. Bot làm cả khi bạn tắt máy."
            : "Sắp ra mắt: AIKING lo máy bot đám mây để bot làm cả khi bạn tắt máy.",
        },
        { name: "Máy chủ của bạn", text: "Tự vận hành bằng Docker Compose trên VPS Linux hoặc Hostinger Docker Manager, dùng được cả với tài khoản chưa có gói Cloud. Bạn trả phí VPS, quản lý tên miền, cập nhật và sao lưu." },
        { name: "Business", text: "AIKING triển khai trên hạ tầng của doanh nghiệp." },
      ],
    },
    docker: {
      eyebrow: "Docker trên VPS Linux",
      title: "Cài VNBot bằng Docker Compose (không cần mã nguồn)",
      sub: "Bạn không cần tải hay build mã nguồn. Chỉ cần tải đúng 2 tệp phát hành là docker-compose.yml và script tường lửa computer-network.sh.",
      liveNote: "Lệnh bên dưới đã gắn sẵn đường dẫn bản phát hành VNBot Server đang hoạt động.",
      fallbackNote: "Lệnh bên dưới sử dụng URL phát hành theo phiên bản hiện hành của VNBot Server. Hãy kiểm tra và điền đủ 4 biến trong tệp .env trước khi khởi chạy.",
      steps: [
        {
          title: "1. Tạo thư mục và tải tệp phát hành",
          text: "Tạo thư mục làm việc trên VPS Linux (Ubuntu / Debian đã cài Docker Engine & Docker Compose v2) và tải tệp cấu hình cùng script mạng:",
        },
        {
          title: "2. Tạo tệp .env với 4 biến bắt buộc",
          text: "Trỏ bản ghi A của tên miền (ví dụ bot.example.com) về IPv4 của VPS, mở cổng 80 và 443, rồi điền đủ 4 giá trị bên dưới:",
        },
        {
          title: "3. Chạy script tường lửa và khởi động Docker",
          text: "Chạy computer-network.sh bằng quyền root (trên Linux Docker Engine dùng iptables) để khóa truy cập mạng nội bộ cho container trình duyệt của bot, sau đó bật hệ thống:",
        },
        {
          title: "4. Kiểm tra trạng thái và health check",
          text: "Đợi các dịch vụ khởi động xong, kiểm tra container và cổng /health trước khi mở địa chỉ HTTPS để đăng nhập bằng email chủ máy:",
        },
      ],
    },
    help: "Cần người cài giúp? Liên hệ AIKING về gói Business.",
  },
  news: {
    pending: "19",
    title: "Có gì mới trong VNBot",
    description: "Những thay đổi mới nhất của VNBot.",
    eyebrow: "Có gì mới",
    h1: "Các bản cập nhật VNBot",
    releases: [
      {
        tag: desktopRelease.version,
        title: "VNBot Desktop & 22 mẫu bot miễn phí",
        items: [
          "Toàn bộ 22 mẫu bot tiếng Việt trong Kho bot đều miễn phí trên VNBot Desktop.",
          "Bổ sung bộ cài Windows (.msi không cần quyền Admin, .exe), macOS Universal (.dmg) và Linux (.AppImage, .deb).",
          "Tự vận hành Docker Compose trên VPS Linux với tài khoản chưa có gói Cloud.",
          "VNBot Cloud đang hoàn thiện hạ tầng và sẽ sớm ra mắt.",
        ],
      },
    ],
  },
  terms: {
    title: "Điều khoản sử dụng VNBot",
    description: "Điều khoản sử dụng phần mềm VNBot Desktop, bản tự vận hành và dịch vụ liên quan do AIKING phát hành.",
    eyebrow: "Pháp lý",
    h1: "Điều khoản sử dụng",
    sub: "Áp dụng cho phần mềm VNBot (Windows, macOS, Linux), bản Docker tự vận hành và các trang thông tin tại vnbot.run.",
    updated: "Cập nhật lần cuối: 02/12/2026 · Đơn vị phát hành: AIKING",
    sections: [
      {
        title: "1. Phạm vi và đơn vị phát hành",
        paragraphs: [
          "VNBot là sản phẩm phần mềm do AIKING (aikingx.com) phát triển và phát hành. Khi tải xuống, cài đặt hoặc sử dụng VNBot Desktop, bộ cài Docker tự vận hành hoặc dịch vụ trực tuyến trên vnbot.run, bạn đồng ý với các điều khoản dưới đây.",
        ],
      },
      {
        title: "2. Tài khoản AI và khóa API của bạn",
        paragraphs: [
          "VNBot hoạt động theo mô hình dùng tài khoản AI sẵn có của bạn (ChatGPT, Claude, Gemini, Grok hoặc nhà cung cấp bạn cấu hình). Chi phí, hạn mức sử dụng và chính sách nội dung của mô hình AI tuân theo thỏa thuận giữa bạn và nhà cung cấp đó.",
          "Bạn chịu trách nhiệm bảo mật khóa API, phiên đăng nhập ứng dụng kết nối (Gmail, Google Workspace, Telegram, Slack, Zalo…) và nội dung tác vụ giao cho bot.",
        ],
      },
      {
        title: "3. Quyền sở hữu dữ liệu và bot",
        paragraphs: [
          "Toàn bộ bot, kỹ năng, lời dặn (instructions) và dữ liệu đầu ra bạn tạo ra trên VNBot thuộc quyền kiểm soát của bạn. Với bản VNBot Desktop và bản tự vận hành trên VPS Linux, dữ liệu được lưu tại máy tính hoặc máy chủ do bạn quản lý.",
        ],
      },
      {
        title: "4. An toàn vận hành và trách nhiệm người dùng",
        paragraphs: [
          "VNBot hỗ trợ cơ chế phê duyệt trước đối với các thao tác quan trọng (gửi tin nhắn ra ngoài, xóa dữ liệu, thao tác trình duyệt). Bạn có trách nhiệm kiểm tra cấu hình quyền và không sử dụng VNBot vào mục đích vi phạm pháp luật, gửi thư rác hoặc xâm phạm hệ thống của bên thứ ba.",
          `Bản cài đặt Desktop ${desktopRelease.version} hiện là bản phát hành sớm chưa ký chứng chỉ số thương mại; bạn nên tải từ nguồn chính thức tại vnbot.run và kiểm tra mã băm SHA-256 trước khi chạy.`,
        ],
      },
      {
        title: "5. Liên hệ",
        paragraphs: [
          "Mọi câu hỏi về điều khoản sử dụng vui lòng gửi về email hello@vnbot.run hoặc liên hệ AIKING tại https://aikingx.com.",
        ],
      },
    ],
  },
  privacy: {
    title: "Chính sách bảo mật VNBot",
    description: "Cách VNBot xử lý dữ liệu trên máy cá nhân, máy chủ tự vận hành và tài khoản của bạn.",
    eyebrow: "Pháp lý",
    h1: "Chính sách bảo mật",
    sub: "Dữ liệu làm việc thuộc về bạn. Trên VNBot Desktop và bản tự vận hành, dữ liệu ở ngay thiết bị hoặc máy chủ bạn chọn.",
    updated: "Cập nhật lần cuối: 02/12/2026 · Đơn vị chịu trách nhiệm: AIKING",
    sections: [
      {
        title: "1. Dữ liệu khi bạn dùng VNBot Desktop",
        paragraphs: [
          "Cuộc trò chuyện, tệp đính kèm, cấu hình bot, kỹ năng và khóa API của bạn được lưu cục bộ trên máy tính cá nhân của bạn.",
          "Khi bạn giao việc, yêu cầu được gửi trực tiếp tới nhà cung cấp AI hoặc ứng dụng bạn đã kết nối và cho phép. AIKING không bán và không sử dụng dữ liệu công việc cục bộ của bạn để huấn luyện mô hình AI.",
        ],
      },
      {
        title: "2. Dữ liệu khi bạn tự vận hành trên VPS",
        paragraphs: [
          "Khi triển khai bằng Docker Compose trên VPS Linux với tài khoản chưa có gói Cloud hoặc tài khoản doanh nghiệp tự vận hành, toàn bộ cơ sở dữ liệu, tệp và nhật ký nằm trên ổ lưu trữ của VPS do bạn quản lý hoàn toàn.",
        ],
      },
      {
        title: "3. Thông tin tài khoản và liên hệ hỗ trợ",
        paragraphs: [
          "Nếu bạn tạo tài khoản trực tuyến hoặc liên hệ hỗ trợ qua email hello@vnbot.run, chúng tôi chỉ thu thập địa chỉ email, thông tin xác thực cần thiết và nội dung yêu cầu hỗ trợ để phục vụ vận hành dịch vụ.",
        ],
      },
      {
        title: "4. Quyền kiểm soát và yêu cầu xóa dữ liệu",
        paragraphs: [
          "Bạn có thể xuất bot ra tệp sao lưu hoặc xóa dữ liệu cục bộ bất kỳ lúc nào ngay trên ứng dụng. Đối với dữ liệu tài khoản trực tuyến, bạn có thể gửi yêu cầu truy xuất hoặc xóa dữ liệu về email hello@vnbot.run.",
        ],
      },
    ],
  },
  support: {
    title: "Hỗ trợ VNBot",
    description: "Kênh hỗ trợ cộng đồng Zalo, email kỹ thuật, hướng dẫn cài đặt Desktop và tự vận hành Docker.",
    eyebrow: "Hỗ trợ",
    h1: "Trung tâm hỗ trợ VNBot",
    sub: "Chọn kênh phù hợp để được giải đáp nhanh về cài đặt Desktop, kết nối AI/ứng dụng và tự vận hành VPS.",
    cards: [
      {
        title: "Nhóm Zalo cộng đồng VNBot",
        text: "Hỏi đáp trực tiếp với đội ngũ AIKING và cộng đồng hơn 1.000 người dùng đang chạy bot hằng ngày.",
        cta: "Vào nhóm Zalo",
        hrefKey: "zaloGroup",
        external: true,
      },
      {
        title: "Email hỗ trợ kỹ thuật",
        text: `Gửi mô tả lỗi, hệ điều hành, phiên bản VNBot (ví dụ ${desktopRelease.version}) và ảnh chụp màn hình đã che thông tin nhạy cảm tới hello@vnbot.run.`,
        cta: "Gửi email hello@vnbot.run",
        href: "mailto:hello@vnbot.run",
        external: false,
      },
      {
        title: "Cài đặt Desktop & xử lý SmartScreen / Gatekeeper",
        text: "Tải đúng file cho Windows (.msi/.exe), macOS (.dmg) hoặc Linux (.AppImage/.deb) và làm theo hướng dẫn mở ứng dụng an toàn.",
        cta: "Tới mục Tải VNBot",
        slug: "#tai-ve",
      },
      {
        title: "Tự vận hành Docker trên VPS Linux",
        text: "Xem lệnh cài đặt Docker Compose từng bước và hướng dẫn cấu hình tên miền, tường lửa, sao lưu trên VPS.",
        cta: "Xem hướng dẫn Tự vận hành",
        slug: "tu-van-hanh/",
      },
    ],
    checklistTitle: "Khi cần gửi báo lỗi nhanh",
    checklist: [
      "Ghi rõ hệ điều hành (Windows 10/11, macOS Apple Silicon/Intel, Ubuntu/Debian) và phiên bản VNBot đang dùng.",
      "Nếu gặp lỗi khi mở file cài đặt, thử kiểm tra mã băm SHA-256 và đọc hướng dẫn SmartScreen / Gatekeeper tại mục Tải về.",
      "Luôn che API key, mật khẩu và thông tin khách hàng trước khi gửi ảnh chụp hoặc nhật ký lỗi.",
    ],
  },
  ctaBand: CLOUD_COMMERCIAL_ENABLED
    ? {
        title: "Giao việc đầu tiên cho bot",
        sub: "Dùng thử VNBot Cloud 7 ngày, hoặc tải bản miễn phí cho máy của bạn.",
      }
    : {
        title: "Tải VNBot miễn phí cho máy của bạn",
        sub: "Cài đặt miễn phí trên Windows, macOS, Linux với 22 mẫu bot tiếng Việt hoặc tự vận hành bằng Docker.",
      },
};

export const enPages = {
  nav: [
    { slug: "kho-bot/", label: "Kho bot" },
    { slug: "bang-gia/", label: "Pricing" },
    { slug: "doanh-nghiep/", label: "Business" },
    { slug: "tu-van-hanh/", label: "Self-hosting" },
    { slug: "co-gi-moi/", label: "What's new" },
  ],
  footer: {
    product: {
      title: "Product",
      links: [
        { slug: "kho-bot/", label: "Kho bot" },
        { slug: "bang-gia/", label: "Pricing" },
        { slug: "co-gi-moi/", label: "What's new" },
        { slug: "support/", label: "Support" },
        { help: true, label: "Help" },
        { downloads: true, label: "Other downloads" },
      ],
    },
    business: {
      title: "Business",
      links: [
        { slug: "doanh-nghiep/", label: "For business" },
        { slug: "tu-van-hanh/", label: "Self-hosting" },
        { aiking: true, label: "Partner with AIKING" },
      ],
    },
    legal: {
      title: "Legal",
      links: [
        { slug: "terms/", label: "Terms of Service" },
        { slug: "privacy/", label: "Privacy Policy" },
      ],
    },
  },
  pricing: {
    title: "VNBot pricing",
    description: CLOUD_COMMERCIAL_ENABLED
      ? "Start free on your own computer. Move to VNBot Cloud when you want bots working while it is off."
      : "100% free on your own computer or self-host with Docker. VNBot Cloud is coming soon.",
    eyebrow: "Pricing",
    h1: "Choose how to run VNBot",
    sub: CLOUD_COMMERCIAL_ENABLED
      ? "Start free on your own computer. Move to VNBot Cloud when you want bots working while it is off."
      : "Start 100% free on your personal computer with all 22 Vietnamese bot templates. VNBot Cloud is coming soon.",
    monthly: "Monthly",
    yearly: "Yearly",
    yearlyNote: "pay for 10 months",
    included: "What's included",
    gifts: "Joining gift",
    plans: CLOUD_COMMERCIAL_ENABLED
      ? [
          {
            key: "free",
            name: "Free",
            price: "0đ",
            lead: "Use it on your own computer",
            points: ["Bots work on your computer", "Use the ChatGPT or Claude account you have", "22 free bot templates", "Windows, Mac, Linux"],
            cta: "download",
          },
          {
            key: "starter",
            name: "Starter",
            price: "199,000đ",
            priceYear: "1,990,000đ",
            lead: "For individuals and small teams, up to 5 people",
            points: [
              "A cloud bot computer that works while yours is off",
              "A monthly computer allowance, shown as a percentage",
              "10 GB of storage",
              "Premium Bộ bot and official updates",
            ],
            gifts: [{ text: "One premium Bộ bot, yours to keep", pending: "gift" }],
            cta: "start",
            ctaLabel: "Try it for 7 days",
            highlight: true,
          },
          {
            key: "team",
            name: "Team",
            price: "599,000đ",
            priceYear: "5,990,000đ",
            lead: "For teams of up to 20 people",
            points: ["More computing capacity for your bots", "A space per department", "30 GB of storage", "Every premium Bộ bot"],
            gifts: [{ text: "Department Bộ bot", pending: "gift" }],
            cta: "start",
            ctaLabel: "Choose Team",
          },
          {
            key: "business",
            name: "Business",
            price: "Contact us",
            lead: "When the company needs its own infrastructure",
            points: ["A Team computer on your own server", "Bộ bot built around your process", "Contract and invoices"],
            cta: "aiking",
            ctaLabel: "Talk to AIKING",
          },
        ]
      : [
          {
            key: "free",
            name: "Free Desktop",
            price: "0đ",
            lead: "Use it free on your own computer",
            points: [
              "Bots work directly on Windows, macOS, and Linux",
              "Use the ChatGPT, Claude, Gemini, or Grok account you already have",
              "All 22 Vietnamese bot templates & full skills included",
              "Or self-host with Docker on a Linux VPS even with an account without a Cloud plan",
            ],
            cta: "download",
            highlight: true,
          },
          {
            key: "starter",
            name: "Starter",
            price: "Coming soon",
            comingSoon: true,
            statusBadge: "Coming soon",
            lead: "VNBot Cloud for individuals and small teams, up to 5 people",
            points: [
              "A cloud bot computer that works while yours is off",
              "Monthly computer allowance shown clearly as a percentage",
              "10 GB cloud storage",
              "Curated AIKING bot packs",
            ],
            cta: "comingSoon",
            ctaLabel: "Coming soon",
          },
          {
            key: "team",
            name: "Team",
            price: "Coming soon",
            comingSoon: true,
            statusBadge: "Coming soon",
            lead: "VNBot Cloud for teams of up to 20 people",
            points: [
              "More cloud capacity for departments",
              "A dedicated workspace per department",
              "30 GB cloud storage",
              "Organization member management",
            ],
            cta: "comingSoon",
            ctaLabel: "Coming soon",
          },
          {
            key: "business",
            name: "Business",
            price: "Contact us",
            lead: "When the company needs its own infrastructure",
            points: ["Deployed on your company server", "Bộ bot built around your process", "Contract and invoices"],
            cta: "aiking",
            ctaLabel: "Talk to AIKING",
          },
        ],
    per: { month: "/month", year: "/year" },
    tiers: {
      title: "Plan benefits",
      cols: [
        { title: "Everyone gets (Free)", items: ["The free desktop app for Windows, macOS, Linux", "All 22 bot templates in Kho bot", "Self-host Docker for an account without a Cloud plan", "AIKING community & guides"] },
        {
          title: CLOUD_COMMERCIAL_ENABLED ? "Paid plans add" : "VNBot Cloud (Coming soon)",
          items: ["24/7 cloud bot computer while yours is off", "Premium Bộ bot curated by AIKING", "Cloud team management & storage"],
        },
        { title: "Partner offers", items: ["AIKING Store", "Hostinger, when you rent a VPS to self-host"] },
      ],
    },
    trial: CLOUD_COMMERCIAL_ENABLED
      ? {
          title: "VNBot Cloud trial",
          items: [
            "7 days, no card",
            "Phone verification through Zalo",
            "A small cloud bot computer. The trial allowance is shown before you start.",
            "When the trial ends, your bots and data are kept for 30 days",
          ],
        }
      : {
          title: "VNBot Cloud — Coming soon",
          items: [
            "Commercial VNBot Cloud plans are currently being finalized.",
            "Download VNBot Desktop free today to run all 22 templates locally on your machine.",
            "When VNBot Cloud launches, you can export your bots or keep running locally.",
          ],
        },
    payment: CLOUD_COMMERCIAL_ENABLED
      ? {
          title: "Payment",
          items: [
            "Bank transfer with a QR code. Your plan starts as soon as the money arrives.",
            "Nothing is charged automatically. You renew when the period ends.",
            "Invoices for companies.",
          ],
        }
      : {
          title: "Free Desktop & Self-hosting",
          items: [
            `VNBot Desktop ${desktopRelease.version} is 100% free with no credit card required.`,
            "With an account without a Cloud plan, you can still self-host VNBot with Docker on any Linux VPS.",
            "Contact AIKING for dedicated Business infrastructure deployments.",
          ],
        },
    faq: CLOUD_COMMERCIAL_ENABLED
      ? [
          { q: "What happens when the computer allowance runs out?", a: "The cloud bot computer pauses until the reset date. Bots, skills and data stay as they are. You can upgrade, or run the bots on your own computer." },
          { q: "How does an upgrade mid-period work?", a: "The new plan starts as soon as the money arrives. What is left of the old plan is deducted, rounded down to 1,000đ." },
          { q: "What about a downgrade?", a: "The lower plan starts when the period you paid for ends." },
          { q: "Do you refund unused time?", a: "No, so we suggest the 7-day trial before you buy." },
          { q: "What happens to my bots if I stop paying?", a: "The cloud bot computer stops and your data is kept for 30 days. In that time you can renew, or export your bots and keep using them on your own computer." },
        ]
      : [
          { q: "Is the Desktop app really free?", a: "Yes. VNBot Desktop is 100% free on Windows, macOS, and Linux using the AI account you already pay for." },
          { q: "When will VNBot Cloud launch?", a: "VNBot Cloud is currently Coming soon. We will announce availability on vnbot.run and in our Zalo community once commercial sign-ups open." },
          { q: "Can an account without a Cloud plan run bots 24/7?", a: "Yes. You can self-host VNBot with Docker Compose on your own Linux VPS at any time without needing a Cloud plan." },
          { q: "Can our company get a dedicated deployment?", a: "Contact AIKING for a Business deployment on company infrastructure with formal contracts and invoices." },
        ],
    faqTitle: CLOUD_COMMERCIAL_ENABLED ? "Payment questions" : "Frequently asked questions",
  },
  kho: {
    title: "VNBot Kho bot",
    translations: {
      "morning-briefing": {
        version: 2, name: "Morning briefing", category: "Work",
        description: "Your calendar, emails to answer and news worth reading each morning.",
        sample: "**Today**\n- Design meeting at 10.\n- One contract is waiting for a signature.",
      },
      "inbox-triage": {
        version: 2, name: "Inbox triage", category: "Work",
        description: "Sorts incoming email and drafts replies.",
        sample: "**Needs a reply**\n- A customer wants to reschedule a meeting. A draft is ready.",
      },
      "pr-reviewer": {
        version: 2, name: "Code review", category: "Development",
        description: "Reviews pull requests waiting for your attention.",
        sample: "**Changes to review**\n- Missing test for a dropped connection.",
      },
      "topic-watch": {
        version: 2, name: "Topic watch", category: "Research",
        description: "Summarises what changed this week across the topics you follow.",
        sample: "**This week**\n- The project published a new release.",
      },
    },
    description: "Who does your team need? Explore a specialty, see what each bot brings and add one to your team.",
    eyebrow: "Kho bot",
    h1: "Pick the first bot for your team",
    sub: "Preview the output, connections and schedule. Install a template in VNBot to give your bot instructions and turn on its routine.",
    all: "All",
    sample: "Sample output", category: "Filter by category", view: "View in the catalog",
    soon: "When a new version is available, you choose when to update your bot.",
    needs: "Connects to",
    schedule: "Schedule",
    paused: "paused until you turn it on",
    plan: { free: "Free", starter: "Starter", pro: "Team" },
    install: "Add a bot to your team",
    installHelp: "In the VNBot app, open Kho bot, choose a template and select Create bot. Turn on its schedule when you’re ready.",
    storeLine: "Find more skills, templates and workflows on AIKING Store",
  },
  business: {
    title: "VNBot for business",
    description: "One AI team for the company, one space per department.",
    eyebrow: "For business",
    h1: "One AI team for the whole company",
    sub: "A space per department, whether self-hosted on your infrastructure or on VNBot Cloud when it launches.",
    orgTitle: "A workspace for each department",
    orgPoints: [
      { text: "Invite colleagues to your Organization by email." },
      { text: "Each space has its own bots, skills and data: Marketing stays apart from Sales." },
      { text: "Owners manage the plan, payments and secrets. Members hand off work and edit shared bots." },
    ],
    howTitle: "How the team works with bots",
    how: [
      { icon: "users", title: "Direct or through a lead", text: "Message the Marketing or Research bot directly, or let a lead bot split the work." },
      { icon: "book-open", title: "Your people teach the bots", text: "Whoever knows a job best teaches it. The whole department shares the skill.", pending: "01" },
      { icon: "shield-check", title: "Data stays where it belongs", text: "Keep data on your personal computer, on a self-hosted Linux VPS, or on company servers." },
    ],
    plansTitle: "Plans for teams",
    faq: [
      { q: "Does every employee need a plan?", a: "No. Self-hosted team setups and the upcoming Team plan cover team members in one Organization." },
      { q: "Can we get a company invoice?", a: "Yes. AIKING issues invoices to companies on Business agreements." },
      { q: "We want to run it on our own servers.", a: "Self-host with Docker on your own Linux VPS, including with an account without a Cloud plan. Choose Business if you want AIKING to deploy it for your company." },
    ],
    cta: "Talk to AIKING",
  },
  selfHost: {
    title: "Self-host VNBot",
    description: "Your AI team on your own Linux server using Docker Compose, with no source code needed.",
    eyebrow: "Self-hosting",
    h1: "Your AI team on your own server",
    sub: "Choose where your data lives, deploy with Docker Compose on any Linux VPS or Hostinger Docker Manager, and manage your own hosting costs.",
    ways: {
      title: "Four ways to run VNBot",
      rows: [
        { name: "Your computer", text: "Desktop app for personal computers (Windows, macOS, Linux). Free; bots work while your computer is on." },
        {
          name: "VNBot Cloud",
          text: CLOUD_COMMERCIAL_ENABLED
            ? "AIKING runs the cloud bot computer. Bots work while yours is off."
            : "Coming soon: AIKING runs the cloud bot computer so bots keep working while yours is off.",
        },
        { name: "Your own server", text: "Self-host with Docker Compose on a Linux VPS or Hostinger Docker Manager, even with an account without a Cloud plan. You pay for hosting and manage the domain, updates and backups." },
        { name: "Business", text: "AIKING deploys on your company's infrastructure." },
      ],
    },
    docker: {
      eyebrow: "Docker on Linux VPS",
      title: "Install VNBot with Docker Compose (no source code)",
      sub: "You do not need to clone or build source code. Download only the two release files: docker-compose.yml and computer-network.sh.",
      liveNote: "The commands below are prefilled with the active VNBot Server release URL.",
      fallbackNote: "The commands below use the versioned VNBot Server release URLs. Review and fill in the 4 required variables in .env before starting.",
      steps: [
        {
          title: "1. Create a folder and download release files",
          text: "On a Linux VPS (Ubuntu / Debian with Docker Engine & Docker Compose v2), create a directory and download docker-compose.yml and computer-network.sh:",
        },
        {
          title: "2. Create .env with the 4 required variables",
          text: "Point an A record for your hostname (such as bot.example.com) to the VPS IPv4 address, allow ports 80 and 443, and write .env:",
        },
        {
          title: "3. Run the firewall script and start Docker",
          text: "Run computer-network.sh as root (requires Linux Docker Engine with iptables) to isolate the bot computer container network, then start services:",
        },
        {
          title: "4. Verify containers and health",
          text: "Confirm the services are running and the internal /health check returns HTTP 200 before signing in at your HTTPS domain:",
        },
      ],
    },
    help: "Want someone to install it? Ask AIKING about Business.",
  },
  news: {
    pending: "19",
    title: "What's new in VNBot",
    description: "The latest changes in VNBot.",
    eyebrow: "What's new",
    h1: "VNBot release notes",
    releases: [
      {
        tag: desktopRelease.version,
        title: "VNBot Desktop & 22 free bot templates",
        items: [
          "All 22 Vietnamese role bots in Kho bot are now free on VNBot Desktop.",
          "Installers available for Windows (.msi without admin, .exe), macOS Universal (.dmg), and Linux (.AppImage, .deb).",
          "Self-host with Docker Compose on a Linux VPS even with an account without a Cloud plan.",
          "VNBot Cloud commercial plans are marked Coming soon.",
        ],
      },
    ],
  },
  terms: {
    title: "VNBot Terms of Service",
    description: "Terms of service for VNBot Desktop, self-hosted deployments, and vnbot.run services published by AIKING.",
    eyebrow: "Legal",
    h1: "Terms of Service",
    sub: "Applies to VNBot Desktop (Windows, macOS, Linux), self-hosted Docker releases, and web properties on vnbot.run.",
    updated: "Last updated: 2 December 2026 · Publisher: AIKING",
    sections: [
      {
        title: "1. Scope and publisher",
        paragraphs: [
          "VNBot is developed and published by AIKING (aikingx.com). By downloading, installing, or using VNBot Desktop, self-hosted server releases, or pages on vnbot.run, you agree to these terms.",
        ],
      },
      {
        title: "2. Your AI accounts and API keys",
        paragraphs: [
          "VNBot uses the AI accounts you already bring (such as ChatGPT, Claude, Gemini, or Grok). Usage limits, billing, and acceptable use for those models remain governed by your agreement with each AI provider.",
          "You are responsible for safeguarding your API keys, connected app sessions (such as Gmail, Google Workspace, Telegram, Slack, or Zalo), and the tasks you delegate.",
        ],
      },
      {
        title: "3. Data and bot ownership",
        paragraphs: [
          "All bots, skills, instructions, and files you create remain yours. In VNBot Desktop and self-hosted deployments, your data lives on the computer or server you control.",
        ],
      },
      {
        title: "4. Safe operation and early-access installers",
        paragraphs: [
          "VNBot includes approval prompts for sensitive actions such as sending external messages or deleting files. You are responsible for reviewing permissions and using VNBot lawfully.",
          `Desktop ${desktopRelease.version} installers are early-access builds without commercial code-signing certificates; always download from vnbot.run and verify SHA-256 checksums before running.`,
        ],
      },
      {
        title: "5. Contact",
        paragraphs: [
          "For legal or terms inquiries, contact hello@vnbot.run or visit https://aikingx.com.",
        ],
      },
    ],
  },
  privacy: {
    title: "VNBot Privacy Policy",
    description: "How VNBot handles data on your computer, self-hosted server, and online account.",
    eyebrow: "Legal",
    h1: "Privacy Policy",
    sub: "Your work belongs to you. With VNBot Desktop and self-hosting, your data stays on the machine you choose.",
    updated: "Last updated: 2 December 2026 · Controller: AIKING",
    sections: [
      {
        title: "1. Data on VNBot Desktop",
        paragraphs: [
          "Conversations, attachments, bot definitions, skills, and API keys are stored locally on your computer.",
          "When you run tasks, requests go directly from your machine to the AI provider and app integrations you explicitly connected. AIKING does not sell your local workspace data or use it to train models.",
        ],
      },
      {
        title: "2. Self-hosted VPS deployments",
        paragraphs: [
          "When self-hosting with Docker Compose on a Linux VPS—including with an account without a Cloud plan—databases, files, and logs remain on the server storage you manage.",
        ],
      },
      {
        title: "3. Account and support information",
        paragraphs: [
          "If you sign in to an online account or contact hello@vnbot.run for support, we process only the email address, authentication data, and diagnostic information you choose to share.",
        ],
      },
      {
        title: "4. Data export and deletion",
        paragraphs: [
          "You can export bots to files or remove local data at any time inside the app. To request access or deletion for online account records, email hello@vnbot.run.",
        ],
      },
    ],
  },
  support: {
    title: "VNBot Support",
    description: "Community Zalo support, technical email contact, Desktop installer help, and Docker self-hosting guides.",
    eyebrow: "Support",
    h1: "VNBot Support Center",
    sub: "Get help with Desktop installation, AI/app connections, and Docker VPS self-hosting.",
    cards: [
      {
        title: "VNBot Zalo Community",
        text: "Ask questions and share workflows with AIKING and 1,000+ VNBot users.",
        cta: "Join Zalo group",
        hrefKey: "zaloGroup",
        external: true,
      },
      {
        title: "Technical Support Email",
        text: `Send your OS, VNBot version (e.g. ${desktopRelease.version}), and redacted screenshots or error details to hello@vnbot.run.`,
        cta: "Email hello@vnbot.run",
        href: "mailto:hello@vnbot.run",
        external: false,
      },
      {
        title: "Desktop Install & SmartScreen / Gatekeeper",
        text: "Download Windows (.msi/.exe), macOS (.dmg), or Linux (.AppImage/.deb) and follow the safe opening instructions.",
        cta: "Go to Downloads",
        slug: "#tai-ve",
      },
      {
        title: "Self-hosting with Docker Compose",
        text: "Step-by-step Linux VPS commands, domain HTTPS setup, firewall script, and backup guides.",
        cta: "View Self-hosting guide",
        slug: "tu-van-hanh/",
      },
    ],
    checklistTitle: "Before reporting an issue",
    checklist: [
      "Include your OS (Windows 10/11, macOS Apple Silicon/Intel, Ubuntu/Debian) and VNBot version.",
      "If blocked by Windows SmartScreen or macOS Gatekeeper, verify SHA-256 and use the More info → Run anyway or Right-click → Open steps in the Download section.",
      "Always redact API keys, passwords, and private customer data before sharing logs or screenshots.",
    ],
  },
  ctaBand: CLOUD_COMMERCIAL_ENABLED
    ? {
        title: "Give your first bot a task",
        sub: "Try VNBot Cloud for 7 days, or download the free app for your computer.",
      }
    : {
        title: "Download VNBot free for your computer",
        sub: "Install free on Windows, macOS, or Linux with 22 Vietnamese bot templates, or self-host with Docker.",
      },
};
