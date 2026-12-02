// All copy for landing v2, one object per language. Section order and decisions: specs/070-landing-v2/SPEC.md (plan repo).
import {
  CLOUD_COMMERCIAL_ENABLED,
  desktopRelease,
  downloadsSectionCopy,
  landingLinks,
} from "./distribution.mjs";

export const vi = {
  lang: "vi",
  path: "/",
  other: { label: "English", href: "/en/" },
  links: landingLinks,
  meta: {
    title: "VNBot: Đội ngũ AI của riêng bạn",
    description:
      "Dùng tài khoản AI bạn đã có để lập một đội bot làm việc bằng tiếng Việt. Đội bot tự thao tác trên máy tính, giữ kỹ năng và tự chạy theo lịch. Bắt đầu miễn phí.",
  },
  nav: {
    features: "Đội bot làm gì",
    team: "Cho đội nhóm",
    how: "Cách dùng",
    compare: "AI của bạn",
    faq: "Hỏi đáp",
    help: "Hướng dẫn",
    theme: "Đổi giao diện sáng tối",
    menu: "Mở menu",
  },
  hero: {
    eyebrow: "Nhân viên AI cho người Việt",
    title: "Đội ngũ AI của riêng bạn",
    titleHtml: 'Đội ngũ AI <span class="hl">của riêng bạn</span>',
    pillars: ["AI của bạn", "Kỹ năng của bạn", "Bạn duyệt việc quan trọng"],
    sub: "Dùng tài khoản AI bạn đã có, giao việc bằng tiếng Việt. Đội bot tự thao tác trên máy tính, chạy theo lịch và báo kết quả cho bạn.",
    start: CLOUD_COMMERCIAL_ENABLED ? "Dùng thử miễn phí" : "Tải VNBot miễn phí",
    startNote: CLOUD_COMMERCIAL_ENABLED
      ? "7 ngày trên VNBot Cloud · Không cần thẻ"
      : `Phiên bản ${desktopRelease.version} miễn phí · Windows, macOS, Linux`,
    download: "Tải bản miễn phí",
    downloadFor: { windows: "Tải cho Windows", mac: "Tải cho Mac", linux: "Tải cho Linux" },
    demoNote: "Giao diện thật của app · dữ liệu mẫu",
  },
  demo: {
    lead: "Chọn một việc để xem bot làm.",
    tabs: ["Một ngày làm việc", "Chăm sóc khách", "Zalo", "Báo cáo sáng", "Cài từ Kho bot"],
    composer: "Nhắn cho",
    working: "Đang làm…",
    done: "Xong",
    toolsCount: "công cụ",
    today: "Hôm nay 09:41",
    computerHeading: "Máy tính",
    openComputer: "Mở",
    asleep: "Đang ngủ",
    wake: "Đánh thức",
    routinesHeading: "Quy trình",
    newRoutine: "Quy trình mới",
    modelLabel: "GPT-5",
    sections: { pinned: "Đã ghim", content: "Nội dung", sales: "Bán hàng" },
    bots: {
      cskh: {
        name: "Sen",
        role: "Chăm sóc khách",
        shape: "sen",
        body: "#F1A4A4",
        tone: "light",
        bubbleBg: "#C97F80",
        bubbleFg: "#FFFFFF",
        time: "09:41",
        preview: "Đã gửi báo giá trà sen cho khách",
        routine: { name: "Trực tin nhắn Telegram", schedule: "Khi có tin mới" },
      },
      post: {
        name: "Áo Dài",
        role: "Biên tập nội dung",
        shape: "aodai",
        body: "#C8322B",
        tone: "dark",
        bubbleBg: "#C8322B",
        bubbleFg: "#FFFFFF",
        time: "08:00",
        preview: "Bài ra mắt đã xếp lịch thứ Hai 08:00",
        routine: { name: "Đăng bài ra mắt", schedule: "Thứ Hai lúc 08:00" },
      },
      report: {
        name: "Chưng",
        role: "Báo cáo",
        shape: "chung",
        body: "#93A460",
        tone: "dark",
        bubbleBg: "#8A9B57",
        bubbleFg: "#FFFFFF",
        time: "07:02",
        preview: "Doanh thu hôm qua 18,4 triệu (+12%)",
        routine: { name: "Báo cáo sáng", schedule: "Hằng ngày lúc 07:00" },
      },
      sales: {
        name: "Bản tin buổi sáng",
        role: "Mẫu bot từ Kho bot",
        shape: "ran",
        body: "#4D5A80",
        tone: "dark",
        bubbleBg: "#4D5A80",
        bubbleFg: "#FFFFFF",
        time: "Mới",
        preview: "Bot mới từ Kho bot",
        routine: { name: "Bản tin buổi sáng", schedule: "7:30 thứ Hai–thứ Sáu · tạm dừng" },
      },
    },
    scenes: [
      {
        bot: "post",
        screen: "Bài ra mắt · Trà sen hộp quà",
        pc: {
          post: {
            image: "Trà sen hộp quà\nRa mắt thứ Hai",
            text: "Sen Tây Hồ ướp thủ công, hộp quà kèm thiệp viết tay. Đặt trước hôm nay, giao kịp dịp biếu Tết.",
          },
        },
        steps: [
          {
            from: "me",
            text: "Tuần sau ra mắt trà sen hộp quà. Tìm 3 đối thủ, viết bài giới thiệu, làm ảnh và lên lịch đăng 8 giờ sáng thứ Hai nhé.",
          },
          {
            from: "tools",
            duration: "52s",
            items: [
              "Mở trình duyệt · tìm 3 đối thủ",
              "Ghi giá vào bảng · Giá đối thủ.xlsx",
              "Viết bài · 2 phiên bản",
              "Tạo ảnh · hop-qua-tra-sen.png",
              "Tạo lịch · Thứ Hai lúc 08:00",
            ],
          },
          {
            from: "bot",
            text: "Xong rồi anh. Bảng giá 3 đối thủ nằm trên máy bot. Bài viết nhấn vào điểm khác: sen ướp thủ công, hộp quà có sẵn thiệp. Bài và ảnh đã xếp lịch 8:00 thứ Hai, tối Chủ nhật em gửi anh duyệt trước khi đăng.",
          },
        ],
      },
      {
        bot: "cskh",
        screen: "Bảng giá 2026.xlsx",
        pc: {
          sheet: [
            ["Sản phẩm", "Giá", "Ship"],
            ["Trà sen 1 hộp", "160.000", "30.000"],
            ["Combo 3 hộp", "450.000", "Miễn phí"],
            ["Combo 5 hộp", "720.000", "Miễn phí"],
            ["Đà Nẵng", "2–3 ngày", ""],
          ],
        },
        steps: [
          {
            from: "ext",
            who: "Khách · Telegram",
            text: "Shop ơi, combo 3 hộp trà sen giá bao nhiêu? Ship về Đà Nẵng mất mấy ngày?",
          },
          {
            from: "tools",
            duration: "4s",
            items: ["Đọc bảng giá · Bảng giá 2026.xlsx", "Tra phí ship · Đà Nẵng"],
          },
          {
            from: "bot",
            text: "Mình đã tra bảng giá và phí vận chuyển Đà Nẵng. Anh duyệt bản nháp bên dưới là gửi luôn:",
          },
          {
            from: "draft",
            source: "Bản nháp Telegram",
            toLabel: "Tới",
            to: "Khách · Telegram",
            body: "Dạ combo 3 hộp trà sen là 450.000đ, đang được miễn phí ship. Về Đà Nẵng mất 2–3 ngày ạ. Anh/chị cho em xin địa chỉ để lên đơn nhé!",
            discard: "Hủy bỏ",
            send: "Gửi",
            approved: "Đã duyệt",
            afterTool: "Đã gửi cho khách trên Telegram",
          },
        ],
      },
      {
        bot: "cskh",
        screen: "Zalo · chạy trên Máy của bạn",
        pc: {
          sheet: [
            ["Sản phẩm", "Còn", "Giao HN"],
            ["Hộp quà trà sen", "24", "Trong ngày"],
            ["Combo 3 hộp", "40", "Trong ngày"],
            ["Trà sen 1 hộp", "120", "Trong ngày"],
          ],
        },
        steps: [
          {
            from: "ext",
            who: "Khách · Zalo",
            text: "Chị ơi hộp quà trà sen còn không ạ? Giao trong ngày ở Cầu Giấy được không chị?",
          },
          {
            from: "tools",
            duration: "3s",
            items: ["Đọc tin Zalo · qua plugin", "Kiểm hàng · Tồn kho.xlsx"],
          },
          {
            from: "bot",
            text: "Hộp quà còn 24 hộp và giao trong ngày ở Hà Nội. Anh duyệt bản nháp bên dưới là gửi luôn:",
          },
          {
            from: "draft",
            source: "Bản nháp Zalo",
            toLabel: "Tới",
            to: "Khách · Zalo",
            body: "Dạ hộp quà trà sen vẫn còn ạ, bên em giao trong ngày ở Cầu Giấy. Chị gửi em địa chỉ và giờ nhận để em lên đơn nhé!",
            discard: "Hủy bỏ",
            send: "Gửi",
            approved: "Đã duyệt",
            afterTool: "Đã gửi cho khách trên Zalo",
          },
        ],
      },
      {
        bot: "report",
        screen: "Doanh thu tháng 12.xlsx",
        pc: {
          sheet: [
            ["Ngày", "Đơn", "Doanh thu"],
            ["28/12", "11", "14,2tr"],
            ["29/12", "12", "16,4tr"],
            ["30/12", "14", "18,4tr"],
            ["Tổng", "37", "49,0tr"],
          ],
        },
        steps: [
          {
            from: "tools",
            duration: "9s",
            items: [
              "Lịch chạy · 07:00 mỗi sáng",
              "Đọc Google Sheets · Doanh thu tháng 12",
              "Đọc Gmail · 14 đơn mới",
            ],
          },
          {
            from: "bot",
            text: "Báo cáo sáng nay:",
            bullets: [
              "Doanh thu hôm qua 18,4 triệu, tăng 12%",
              "14 đơn mới, 2 đơn cần gọi xác nhận",
              "Combo trà sen bán chạy nhất tuần",
            ],
          },
        ],
      },
      {
        bot: "sales",
        screen: "Kho bot",
        pc: { idle: true },
        catalog: true,
        steps: [
          {
            from: "tools",
            duration: "2s",
            items: ["Mở Kho bot", "Tạo bot · Bản tin buổi sáng"],
          },
          {
            from: "bot",
            text: "Chào anh! Em là Bản tin buổi sáng. 7:30 mỗi sáng thứ Hai đến thứ Sáu, em gửi anh lịch trong ngày, thư cần trả lời và tin đáng chú ý. Anh cho em biết anh ở thành phố nào và muốn theo dõi chủ đề gì nhé. Lịch chạy đang tạm dừng, anh bật lên khi đã kết nối Gmail và Google Calendar.",
          },
        ],
      },
    ],
    catalog: {
      title: "Kho bot",
      closeLabel: "Đóng Kho bot",
      all: "Tất cả",
      soon: "Bộ mẫu mới đang được soạn.",
      highlight: "morning-briefing",
    },
  },
  features: {
    eyebrow: "Đội bot làm gì",
    title: "Hôm nay bạn giao việc gì?",
    figure: "Mít tìm vé máy bay, Rắn tìm phòng, Sen lên lịch đi Đà Lạt trong cùng một cuộc trò chuyện.",
    zoom: "Phóng to cuộc trò chuyện nhóm đi Đà Lạt",
    sub: "Sen trả lời khách. Chưng gom số liệu. Bạn có thể nhắn riêng từng bot hoặc gọi cả đội vào cùng một cuộc trò chuyện.",
    items: [
      { mascot: "sen", title: "Chăm sóc khách", text: "Trả lời khách qua Telegram, WhatsApp, Slack, và Zalo qua plugin trên Máy của bạn." },
      { mascot: "aodai", title: "Đăng bài theo lịch", text: "Soạn bài, hẹn giờ và đăng lên mạng xã hội bạn kết nối." },
      { mascot: "non", title: "Làm ảnh và video", text: "Tạo ảnh từ một câu mô tả, bằng công cụ AI bạn kết nối." },
      { mascot: "chung", title: "Báo cáo mỗi sáng", text: "Gom số liệu từ Gmail, Google Sheets và gửi bạn bản tóm tắt." },
      { mascot: "longden", title: "Theo dõi thị trường", text: "Canh giá đối thủ, tin tức, sản phẩm mới và báo khi có thay đổi." },
      { mascot: "tre", title: "Việc web lặp lại", text: "Nhập liệu, điền biểu mẫu, tải file trên web thay bạn." },
      { mascot: "suong", title: "Dạy bằng cách làm mẫu", text: "Quay màn hình làm một lần, lần sau bot tự làm lại." },
      { mascot: "ran", title: "Cả nhóm cùng làm", text: "Giao thẳng cho bot bạn cần, hoặc để bot trưởng nhóm chia việc cho cả đội." },
    ],
  },
  how: {
    eyebrow: "Cách dùng",
    title: "Ba bước để có đội AI",
    steps: [
      { title: "Chọn bot", text: "Nhập bot mẫu có sẵn hoặc tự tạo bot với vai trò bạn cần." },
      { title: "Nhắn việc", text: "Giao việc bằng tiếng Việt, như nhắn cho đồng nghiệp." },
      { title: "Đội bot tự làm", text: "Bot tự thao tác trên máy tính, chạy theo lịch và báo kết quả cho bạn." },
    ],
  },
  team: {
    eyebrow: "Cho đội nhóm",
    title: "Cả công ty một đội AI",
    sub: "Mỗi phòng ban một không gian riêng, với bot, kỹ năng và dữ liệu của mình. Cả công ty dùng chung một gói.",
    org: "Trà Sen Tây Hồ",
    spaces: [
      { name: "Marketing", bots: ["aodai", "non"], people: 3 },
      { name: "Bán hàng", bots: ["sen", "ran"], people: 5 },
      { name: "Vận hành", bots: ["chung", "tre"], people: 2 },
    ],
    peopleLabel: "người",
    more: "Cho doanh nghiệp",
    items: [
      { title: "Một gói cho cả đội, tới 20 người", text: "Với gói Team, nhân viên không phải mua riêng." },
      { title: "Làm thẳng hoặc qua trưởng nhóm", text: "Nhắn thẳng bot Marketing, bot Nghiên cứu, hoặc để bot trưởng nhóm điều phối." },
      { title: "Bot giỏi lên nhờ cả đội", text: "Mỗi kỹ năng một người dạy, cả phòng cùng dùng.", pending: "01" },
      { title: "Có hóa đơn cho doanh nghiệp", text: "AIKING xuất hóa đơn theo thông tin công ty." },
    ],
    cta: "Xem gói Team",
  },
  aiPlus: {
    eyebrow: "AI của bạn",
    title: "Giao việc bằng tài khoản AI bạn đang dùng",
    brain: {
      label: "Bộ não bạn đã có",
      text: "Kết nối tài khoản bạn muốn dùng để bot đọc thư, viết nháp và phân tích số liệu.",
    },
    plus: "Những việc bạn có thể giao",
    caps: [
      { icon: "users", title: "Một đội, mỗi bot một vai", text: "Bot đăng bài, bot chăm khách, bot báo cáo. Mỗi bot nhớ việc của mình." },
      { icon: "monitor", title: "Tự thao tác trên máy", text: "Mở trình duyệt, điền biểu mẫu, xử lý file thay bạn." },
      { icon: "clock", title: "Tự chạy theo lịch", text: "Bản tin 7:30 sáng, bài đăng thứ Hai. Trên VNBot Cloud, bot làm cả khi bạn tắt máy." },
      { icon: "message-square", title: "Nhận việc ở nơi bạn nhắn", text: "Telegram, Slack, WhatsApp, và Zalo qua plugin trên Máy của bạn (Desktop / tự vận hành)." },
      { icon: "book-open", title: "Kỹ năng ở lại với bot", text: "Dạy một lần bằng lời dặn hoặc làm mẫu, lần sau bot tự làm." },
      { icon: "shield-check", title: "Bạn duyệt việc quan trọng", text: "Bạn chọn việc nào bot phải hỏi trước khi làm." },
    ],
    foot: "Không mua thêm gói AI. Đổi sang AI khác lúc nào cũng được, đội bot vẫn giữ kỹ năng.",
  },
  kho: {
    eyebrow: "Kho bot",
    title: "Chọn bot đầu tiên cho đội của bạn",
    sub: "Đội bạn đang thiếu người làm gì? Chọn một chuyên môn, xem bot đã biết làm gì rồi thêm vào đội.",
    more: "Xem cả Kho bot",
  },
  integrations: {
    eyebrow: "Mở rộng",
    title: "Làm việc với ứng dụng và tài khoản AI bạn đang dùng",
    pillars: [
      { title: "Ứng dụng", text: "Gmail, Google Sheets, Notion và hàng trăm ứng dụng khác." },
      { title: "Plugin", text: "Zalo (chạy trên Máy của bạn) và các plugin cộng đồng mở rộng khả năng cho bot." },
      { title: "Kỹ năng", text: "Dạy bot bằng một lời dặn, hoặc quay màn hình làm mẫu một lần." },
    ],
    apps: "Ứng dụng",
    ai: "Tài khoản AI bạn đã có",
    zalo: "Zalo · trên Máy của bạn",
  },
  trust: {
    eyebrow: "An toàn",
    title: "Bạn luôn nắm quyền",
    items: [
      { title: "Bạn chọn dữ liệu nằm ở đâu", text: "Dùng trên máy thì dữ liệu ở ngay máy bạn. Dùng Cloud thì dữ liệu được mã hóa khi lưu." },
      { title: "Việc quan trọng chờ bạn duyệt", text: "Bạn chọn việc nào bot phải hỏi trước, như gửi tin cho khách hay xóa dữ liệu." },
      { title: "Chỉ dùng thứ bạn cho phép", text: "Bot chỉ mở những ứng dụng bạn đã kết nối và cho phép." },
      { title: "Bot là của bạn", text: "Xuất bot ra file để sao lưu hoặc mang sang máy khác." },
    ],
  },
  downloadsSection: downloadsSectionCopy.vi,
  plans: {
    eyebrow: "Chọn cách dùng",
    title: "Đội bot sẽ làm việc ở đâu?",
    full: "Xem bảng giá đầy đủ",
    local: {
      name: "Máy của bạn",
      price: "Miễn phí",
      text: "Cài app desktop trên máy tính cá nhân, dùng tài khoản AI bạn đã có. Bot làm việc khi máy bạn bật.",
      points: ["Windows (.msi/.exe), macOS, Linux", "Dữ liệu ở ngay máy bạn", "22 mẫu bot tiếng Việt miễn phí"],
    },
    cloud: CLOUD_COMMERCIAL_ENABLED
      ? {
          name: "VNBot Cloud",
          price: "Từ 199.000đ/tháng",
          text: "Đội bot có máy bot đám mây, vẫn làm khi bạn tắt máy.",
          points: ["Máy bot đám mây riêng", "Dùng từ điện thoại, máy nào cũng được", "Chia sẻ bot cho cả đội"],
        }
      : {
          name: "VNBot Cloud",
          price: "Sắp ra mắt",
          comingSoon: true,
          text: "Đội bot có máy bot đám mây riêng, vẫn làm cả khi bạn tắt máy.",
          points: ["Máy bot đám mây riêng 24/7", "Dùng từ điện thoại, máy nào cũng được", "Chia sẻ bot cho cả đội"],
          ctaLabel: "Sắp ra mắt",
        },
    self: {
      name: "Máy chủ của bạn",
      price: "Tự vận hành",
      text: "Triển khai bằng Docker Compose trên VPS Linux hoặc Docker Manager của Hostinger (dùng được cả với tài khoản chưa có gói Cloud).",
      points: ["Dữ liệu nằm ở máy chủ bạn chọn", "Chi phí máy chủ cố định", "Có lệnh Docker & hướng dẫn từng bước"],
      cta: "Xem cách tự vận hành",
      slug: "tu-van-hanh/",
    },
  },
  news: {
    eyebrow: "Luôn có cái mới",
    title: "Các bản cập nhật VNBot",
    items: [
      { tag: desktopRelease.version, text: "22 mẫu bot tiếng Việt miễn phí trên VNBot Desktop." },
      { tag: desktopRelease.version, text: "Hỗ trợ bộ cài Windows (.msi, .exe), macOS Universal (.dmg), Linux (.AppImage, .deb)." },
      { tag: desktopRelease.version, text: "Tự vận hành Docker Compose trên VPS Linux cho tài khoản chưa có gói Cloud." },
    ],
    more: "Xem tất cả",
    pending: "19",
  },
  ecosystem: {
    eyebrow: "Hệ sinh thái AIKING",
    title: "Bạn đã làm được gì với bot?",
    resource: "Xem bộ hướng dẫn thiết kế banner bán hàng",
    workshop: "Workshop đã diễn ra · Xem nội dung",
    workshopAlt: "Workshop AIKING ngày 18/11: Từ chatbot đến một đội AI.",
    items: [
      { key: "community", title: "Cộng đồng hơn 1.000 thành viên", text: "Mang câu hỏi hoặc quy trình bạn vừa làm vào nhóm Zalo để trao đổi với người đang dùng VNBot.", cta: "Vào nhóm Zalo" },
      { key: "store", title: "AIKING Store", text: "Tìm tài nguyên cho việc đang làm, hoặc đăng bán bộ câu lệnh, kỹ năng và quy trình bạn tự viết.", cta: "Khám phá Store" },
      { key: "help", title: "Tài liệu tiếng Việt", text: "Hướng dẫn từng bước, kèm workshop khi AIKING mở lịch.", cta: "Đọc hướng dẫn" },
      { key: "hostinger", title: "Đối tác Hostinger", text: "Hạ tầng khi bạn muốn tự vận hành VNBot.", cta: "Tự vận hành" },
    ],
  },
  faq: {
    eyebrow: "Hỏi đáp",
    title: "Bạn còn băn khoăn?",
    items: [
      { q: "Tôi không biết công nghệ, dùng được không?", a: "Được. Bạn nhắn việc bằng tiếng Việt như nhắn cho nhân viên. Có sẵn 22 bot mẫu để bắt đầu ngay, không cần cài đặt gì phức tạp." },
      { q: "Đã có ChatGPT, Claude rồi, cần VNBot làm gì?", a: "VNBot làm việc cùng tài khoản AI bạn đã có. ChatGPT, Claude là bộ não. Những việc bạn có thể giao: mỗi bot giữ một vai, tự thao tác trên máy tính, nhớ việc và tự chạy theo lịch." },
      {
        q: "Có miễn phí thật không, có mất phí ngầm không?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "App trên máy miễn phí. VNBot Cloud có dùng thử miễn phí, không cần thẻ. Bạn chỉ trả tiền khi chủ động mua gói."
          : "VNBot Desktop trên máy tính miễn phí 100%, không cần thẻ thanh toán và không mất phí ngầm. VNBot Cloud (máy bot đám mây trả phí) hiện đang ở trạng thái Sắp ra mắt.",
      },
      { q: "Dùng tài khoản ChatGPT hoặc Claude tôi đang trả tiền được không?", a: "Được. Bot chạy bằng tài khoản AI của bạn, nên bạn không phải mua thêm gói AI. Bot dùng vào hạn mức của tài khoản đó như khi bạn tự dùng." },
      {
        q: "Tắt máy thì bot có làm tiếp không?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "App trên máy chỉ làm việc khi máy bạn bật. Muốn bot làm cả khi bạn tắt máy, hãy dùng VNBot Cloud."
          : "App trên máy chỉ làm việc khi máy bạn bật. Để bot chạy 24/7 khi tắt máy cá nhân, bạn có thể tự vận hành bằng Docker trên VPS Linux (dùng được với tài khoản chưa có gói Cloud), hoặc chờ VNBot Cloud sắp ra mắt.",
      },
      {
        q: "Tôi có phải tự thuê máy chủ không?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "Không. Bản miễn phí chạy trên máy bạn, VNBot Cloud đã có máy sẵn cho bot. Máy chủ riêng chỉ dành cho ai muốn tự vận hành."
          : "Không bắt buộc. Bản miễn phí chạy ngay trên máy tính cá nhân của bạn. Máy chủ riêng chỉ dành cho ai muốn tự vận hành bằng Docker trên VPS.",
      },
      {
        q: CLOUD_COMMERCIAL_ENABLED ? "Hết dùng thử thì bot của tôi đi đâu?" : "Khi VNBot Cloud ra mắt, dữ liệu từ máy tính có chuyển lên được không?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "Máy bot đám mây dừng, bot và dữ liệu được giữ 30 ngày. Trong thời gian đó, bạn có thể mua gói để chạy tiếp, hoặc xuất bot ra file để dùng miễn phí trên máy của bạn."
          : "Được. Toàn bộ bot và kỹ năng bạn tạo trên VNBot Desktop có thể xuất ra file để sao lưu hoặc chuyển sang môi trường khác bất kỳ lúc nào.",
      },
      { q: "Bot cài từ Kho bot có còn khi tôi ngừng gói không?", a: "Còn. Toàn bộ 22 mẫu bot tiếng Việt hiện tại đều miễn phí và chạy trên máy bạn. Chỉ Bộ bot đặc quyền phát hành riêng mới cần gói." },
      {
        q: "Máy tôi yếu có chạy được không?",
        a: "Cài trên máy: Windows 10/11 64-bit, macOS hoặc Linux 64-bit, nên có 8 GB RAM và còn trống khoảng 2 GB ổ (thêm khoảng 3 GB nếu chọn chế độ Bảo mật dữ liệu). Nếu muốn chạy từ xa trên thiết bị yếu, bạn có thể tự vận hành bằng Docker trên VPS hoặc chờ VNBot Cloud sắp ra mắt.",
      },
      { q: "Dữ liệu của tôi có an toàn không?", a: "Bạn quyết định dữ liệu nằm ở đâu. Dùng trên máy thì dữ liệu ở ngay máy bạn. Dùng máy chủ tự vận hành thì dữ liệu ở VPS của bạn. Bot chỉ dùng những ứng dụng bạn cho phép, và hỏi bạn trước khi gửi tin, xóa dữ liệu hay thanh toán." },
      { q: "Dùng với Zalo được không?", a: "Được, qua plugin cộng đồng chạy trên Máy của bạn (bản Desktop hoặc tự vận hành; không áp dụng cho VNBot Cloud). Vào nhóm Zalo cộng đồng VNBot để được hướng dẫn cài." },
      { q: "AIKING Store là gì?", a: "Nơi cộng đồng chia sẻ và mua bán skill, template, prompt và workflow. Tài nguyên có nhãn \"Dùng được với VNBot\" đưa được vào bot của bạn." },
      {
        q: "Thanh toán thế nào?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "Chuyển khoản qua mã QR ngân hàng, có hóa đơn. Gói được kích hoạt ngay khi tiền về."
          : "VNBot Desktop hoàn toàn miễn phí. Các gói VNBot Cloud trả phí đang ở trạng thái Sắp ra mắt; doanh nghiệp cần triển khai riêng có thể liên hệ trực tiếp với AIKING.",
      },
      { q: "Doanh nghiệp muốn triển khai riêng thì sao?", a: "Doanh nghiệp cần triển khai riêng trên hạ tầng công ty có thể liên hệ hợp tác trực tiếp với AIKING qua gói Business." },
    ],
  },
  closing: CLOUD_COMMERCIAL_ENABLED
    ? {
        title: "Giao việc đầu tiên cho bot",
        sub: "Dùng thử VNBot Cloud 7 ngày, hoặc tải bản miễn phí cho máy của bạn.",
      }
    : {
        title: "Tải VNBot miễn phí ngay hôm nay",
        sub: "Cài đặt trên Windows, macOS, Linux trong vài phút — hoặc tự vận hành bằng Docker trên VPS Linux.",
      },
  footer: {
    tagline: "Đội ngũ AI của riêng bạn.",
    by: "Một sản phẩm của",
    product: "Sản phẩm",
    business: "Doanh nghiệp",
    partner: "Hợp tác với AIKING",
    community: "Cộng đồng",
    zalo: "Nhóm Zalo VNBot",
    fanpage: "Fanpage",
    help: "Hướng dẫn",
    catalog: "Kho bot mẫu",
    store: "AIKING Store",
    selfHost: "Tự vận hành",
    news: "Có gì mới",
    otherBuilds: "Các bản tải khác",
    rights: "Bản quyền thuộc AIKING.",
  },
  preview: {
    badge: "Mẫu",
    note: "Bản xem trước: các mục gắn nhãn Mẫu chưa đăng lên vnbot.run.",
  },
};

export { en } from "./content-en.mjs";

