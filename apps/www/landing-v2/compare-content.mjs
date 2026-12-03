// Each entry pairs the reviewed Vietnamese copy with its English edition.
export const checkedOn = "2026-12-02";
export const criteria = {
  roles: [
    ["Chia việc", "Dividing work"],
    [
      "Mỗi bot có vai trò, hướng dẫn và cuộc trò chuyện riêng.",
      "Give each bot a role, instructions and a conversation.",
    ],
  ],
  models: [
    ["Chọn AI", "Model choice"],
    [
      "Chọn model từ kết nối AI tương thích mà bạn đã thiết lập.",
      "Choose a model from a compatible AI connection you have set up.",
    ],
  ],
  skills: [
    ["Giữ cách làm", "Reusable methods"],
    [
      "Lưu hướng dẫn nghiệp vụ thành kỹ năng của bot. Mẫu bot có thể mang theo nhiều kỹ năng.",
      "Save a method as a bot skill. A template can include several skills.",
    ],
  ],
  templates: [
    ["Thử một bot", "Trying a bot"],
    [
      "Xem kỹ năng và ứng dụng cần có trước khi thêm Mẫu bot từ Kho bot.",
      "Check the skills and required apps before adding a template from the catalog.",
    ],
  ],
  schedule: [
    ["Việc định kỳ", "Recurring work"],
    [
      "Lịch gắn với bot. Lịch đi kèm Mẫu bot chỉ chạy sau khi bạn bật.",
      "Schedules belong to a bot. Schedules imported with a template start paused.",
    ],
  ],
  team: [
    ["Cùng làm việc", "Working together"],
    [
      "Mời đồng nghiệp vào Space để cùng giao việc và theo dõi hội thoại của nhóm.",
      "Invite colleagues to a Space to assign work and follow group conversations.",
    ],
  ],
  tools: [
    ["Kết nối ứng dụng", "Connecting apps"],
    [
      "Chọn kết nối cho việc cần làm, đăng nhập dịch vụ tương ứng rồi thử trên một việc nhỏ.",
      "Choose the relevant connection, sign in to the service and test it with a small task.",
    ],
  ],
  machines: [
    ["Máy làm việc", "Where work runs"],
    [
      "Dùng Máy của bạn trên desktop hoặc chọn VNBot Cloud để AIKING vận hành.",
      "Use your own computer on desktop or choose AIKING-managed VNBot Cloud.",
    ],
  ],
  money: [
    ["Khoản cần trả", "What you pay for"],
    [
      "Desktop có bản Free. Cloud có phí theo gói; tài khoản AI và dịch vụ ngoài có hạn mức riêng.",
      "Desktop has a Free option. Cloud has plan fees. Your AI account and external services have their own limits.",
    ],
  ],
  files: [
    ["Làm việc với tệp", "Working with files"],
    [
      "Gửi tệp vào hội thoại và xem lại kết quả cùng bot phụ trách.",
      "Attach files to a conversation and review the result with the responsible bot.",
    ],
  ],
};
export const comparisons = [
  {
    id: "grok-bot",
    name: "Grok Bot",
    logo: "grok",
    angle: [
      "Đội bot trong Space hay đồng đội ngay trong Slack?",
      "A team of bots in a Space, or a teammate in Slack?",
    ],
    intro: [
      "Cả hai đều cho phép giao một vai trò lâu dài cho bot. Hãy bắt đầu từ nơi đồng nghiệp của bạn thực sự đọc và duyệt công việc.",
      "Both products let a bot own a recurring job. Start with the place where colleagues actually read and approve work.",
    ],
    verdict: [
      [
        "Bạn muốn chọn kết nối AI, dùng giao diện tiếng Việt và thử đội bot trên máy đang có.",
        "You want to choose the AI connection, work in Vietnamese and try a bot team on a computer you own.",
      ],
      [
        "Cả nhóm đã làm việc trong Slack hoặc Teams và muốn gọi cùng một Team Bot ngay trong luồng trao đổi.",
        "Your team works in Slack or Teams and wants to call the same Team Bot into an existing thread.",
      ],
    ],
    rows: [
      [
        "roles",
        [
          "Tạo nhiều bot, giao việc song song và chuyển việc giữa chúng.",
          "Create bots that can work in parallel and hand tasks to each other.",
        ],
        0,
      ],
      [
        "team",
        [
          "Team Bot dùng chung ứng dụng, kỹ năng và tệp. Cuộc chat riêng với từng người vẫn tách biệt.",
          "A Team Bot shares apps, skills and files while keeping each person’s private chat separate.",
        ],
        1,
      ],
      [
        "templates",
        [
          "Chọn một bot trong Marketplace rồi mở hồ sơ để xem trước khi thêm.",
          "Browse Marketplace listings and open a bot’s profile before adding it.",
        ],
        2,
      ],
      [
        "skills",
        [
          "Gắn kỹ năng và routine vào bot đảm nhiệm công việc.",
          "Give the responsible bot skills and routines.",
        ],
        3,
      ],
      [
        "tools",
        [
          "Có thể thêm bot vào Slack hoặc Microsoft Teams theo quyền của nhóm.",
          "Add a bot to Slack or Microsoft Teams with the appropriate team permissions.",
        ],
        1,
      ],
      [
        "machines",
        [
          "Bot có máy tính riêng để dùng ứng dụng và website đã đăng nhập.",
          "A bot has its own computer for the apps and websites you sign in to.",
        ],
        0,
      ],
      [
        "schedule",
        [
          "Thiết lập routine và điều kiện kích hoạt trong Grok Bot.",
          "Configure routines and their triggers in Grok Bot.",
        ],
        3,
      ],
      [
        "models",
        [
          "Quyền dùng bot và lựa chọn trong sản phẩm đi theo tài khoản Grok.",
          "Bot access and available in-product choices depend on the Grok account.",
        ],
        3,
      ],
    ],
    sections: [
      [
        ["Một bot chung, nhiều người giao việc", "One shared bot, several colleagues"],
        [
          "Trong Grok, người quản lý có thể thay thiết lập của Team Bot; cộng tác viên có thể trò chuyện và dạy bot. Với VNBot, bắt đầu từ Space: mời đúng người, đưa bot vào cuộc trò chuyện chung rồi thống nhất ai sẽ duyệt kết quả. Khi bàn giao, hãy thử bằng tài khoản của người nhận.",
          "Grok separates Team Bot managers, who change settings, from collaborators, who chat with and teach the bot. In VNBot, start with the Space: invite the right people, bring the bot into a group conversation and decide who reviews its output. Test the handover using the recipient’s account.",
        ],
      ],
      [
        ["Có sẵn tài khoản AI thì thử gì trước?", "Already paying for AI?"],
        [
          "Trong VNBot, kiểm tra phương thức kết nối được hỗ trợ cho tài khoản của bạn, chọn model rồi giao cùng một việc ngắn. Với Grok Bot, thử việc đó ở nơi nhóm đang làm việc và xem ai có thể xem, sửa hoặc duyệt kết quả.",
          "In VNBot, check the connection method for your account, select the model and try one short assignment. In Grok Bot, give it the same brief in the team’s usual channel and see who can read, edit or approve the result.",
        ],
      ],
    ],
    example: [
      ["Bàn giao khách hàng sau cuộc họp", "Handing over an account after a meeting"],
      [
        "Cho bot ghi chú đã được phép dùng. Với Grok Bot, để người phụ trách gọi bot ngay trong thread Slack. Với VNBot, đưa ghi chú vào Space bán hàng và giao bot soạn thư. Cả hai lần, người phụ trách kiểm tra tên khách, cam kết và ngày hẹn trước khi gửi.",
        "Supply meeting notes you have permission to use. In Grok Bot, let the account owner call the bot into a Slack thread. In VNBot, give the notes to a sales bot in the team Space. In either case, the account owner checks names, commitments and dates before sending.",
      ],
    ],
    faq: [
      [
        ["Có mang bot từ Grok sang VNBot được không?", "Can I move a Grok bot into VNBot?"],
        [
          "Bạn có thể dùng lại hướng dẫn mà mình có quyền sao chép. Hãy tạo bot trong VNBot, cấu hình lại kết nối và thử đầu ra. Hai định dạng chưa có bộ chuyển trực tiếp được xác nhận.",
          "Reuse instructions you have permission to copy. Create a VNBot bot, reconnect the apps and test its output. A direct package converter has not been verified.",
        ],
      ],
      [
        ["Dùng VNBot Cloud có bao gồm mọi phí AI không?", "Does VNBot Cloud cover all AI usage?"],
        [
          "Gói Cloud chi trả cho dịch vụ vận hành và quyền lợi của gói. Hạn mức của tài khoản AI hoặc API bạn kết nối vẫn do nhà cung cấp đó quy định.",
          "Cloud covers managed operation and plan benefits. The AI account or API you connect retains its provider’s usage limits.",
        ],
      ],
    ],
    sources: [
      ["Grok Bot", "https://grok.com/product/bot"],
      ["Team Bots", "https://docs.grok.com/grok-bot/team-bots"],
      ["Grok Marketplace", "https://grok.com/marketplace"],
      ["Grok Bot Docs", "https://docs.grok.com/grok-bot/overview"],
    ],
    related: ["chatgpt-work", "hermes-agent"],
    cta: "catalog",
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    logo: "openclaw",
    angle: [
      "Ai sẽ trông máy và các kênh nhắn tin?",
      "Who will look after the server and messaging channels?",
    ],
    intro: [
      "OpenClaw đặt gateway ở giữa các kênh chat, model và công cụ. VNBot đặt bot vào một Space để mọi người cùng giao việc. Khác biệt thấy rõ nhất sau ngày cài đặt.",
      "OpenClaw connects messaging channels, models and tools through a gateway. VNBot brings people and bots into a Space. The difference becomes clear after installation day.",
    ],
    verdict: [
      [
        "Bạn cần giao việc bằng tiếng Việt trên desktop và muốn có lựa chọn Cloud do AIKING vận hành.",
        "You want a Vietnamese desktop workspace with the option of AIKING-managed Cloud.",
      ],
      [
        "Bạn có người chăm gateway và muốn quyết định tin nhắn ở từng kênh sẽ tới agent nào.",
        "Someone can maintain the gateway and you want to control which agent receives messages from each channel.",
      ],
    ],
    rows: [
      [
        "roles",
        [
          "Định tuyến theo kênh hoặc tài khoản tới agent có workspace riêng.",
          "Route a channel or account to an agent with its own workspace.",
        ],
        1,
      ],
      [
        "machines",
        [
          "Cài gateway trên máy bạn quản trị. Dashboard kết nối tới gateway đó.",
          "Install a gateway on a machine you administer. Its dashboard connects to that gateway.",
        ],
        0,
      ],
      [
        "models",
        [
          "Khai báo provider và chọn model trong cấu hình OpenClaw.",
          "Configure providers and select a model in OpenClaw.",
        ],
        2,
      ],
      [
        "tools",
        [
          "Có plugin kênh Zalo qua Bot API với quy tắc riêng cho tin trực tiếp và nhóm.",
          "A Zalo Bot API plugin has distinct rules for direct messages and groups.",
        ],
        3,
      ],
      [
        "team",
        [
          "Cấu hình định tuyến tách agent và phiên làm việc theo tài khoản hoặc người gửi.",
          "Routing rules separate agents and sessions by account or sender.",
        ],
        1,
      ],
      [
        "skills",
        [
          "Mở rộng gateway và agent bằng plugin, công cụ và kỹ năng.",
          "Extend a gateway and its agents with plugins, tools and skills.",
        ],
        0,
      ],
      [
        "money",
        [
          "Có thể tự chạy bản mã nguồn mở. Ngân sách phụ thuộc máy, model và dịch vụ bạn chọn.",
          "Self-host the open-source release. Budget for the machine, model and services you select.",
        ],
        4,
      ],
    ],
    sections: [
      [
        ["Một tin Zalo sẽ đến đâu?", "Trace a single Zalo message"],
        [
          "OpenClaw phân biệt bot tạo qua Zalo Bot Creator với Zalo Official Account. Trước khi chọn cho cửa hàng, xác định bạn cần trả lời người nhắn bot, làm việc trong nhóm hay quản lý khách của OA. Với VNBot, mở đúng kết nối và thử bằng chính loại tài khoản đó; một logo Zalo chưa trả lời được câu hỏi về quyền gửi tin.",
          "OpenClaw distinguishes a Zalo Bot Creator bot from an Official Account. Decide whether the shop needs bot messages, group replies or customer care through an OA. In VNBot, inspect the actual connection and test that account type. A Zalo logo alone cannot tell you which messages it may send.",
        ],
      ],
      [
        ["Tên miền của máy và quyền Team", "A server address and a team subscription"],
        [
          "Tên miền riêng dẫn đến máy chủ mà bạn quản trị. Cổng điều khiển từ xa của AIKING là một dịch vụ khác. Organization quản lý thành viên; quyền của gói Team đi theo gói. Nếu muốn cài trên VPS, xem trạng thái bản Docker trong hướng dẫn trước khi thuê máy.",
          "A custom domain points to the server you administer. AIKING’s remote access portal is a separate service. An Organization manages members; Team entitlements come with the plan. For a VPS installation, check the Docker release status in the guide before renting a server.",
        ],
      ],
    ],
    example: [
      ["Cửa hàng nhận yêu cầu từ hai kênh", "A shop taking requests in two channels"],
      [
        "Thử với một tin của khách và một tin nội bộ. Trên OpenClaw, kiểm tra mỗi tin tới đúng agent qua gateway. Trong VNBot, giao bot bán hàng và bot nội bộ hai tài liệu riêng trong đúng Space. Yêu cầu người vận hành chỉ ra ai xem được từng kết quả.",
        "Test one customer message and one internal message. In OpenClaw, verify that the gateway routes each to the intended agent. In VNBot, give the sales and internal bots separate documents in the intended Spaces. Ask the operator to show who can see each result.",
      ],
    ],
    faq: [
      [
        ["Cần mua VPS để thử VNBot không?", "Do I need a VPS to try VNBot?"],
        [
          "Có thể bắt đầu bằng bản desktop trên Máy của bạn. VPS chỉ cần nếu bạn chọn vận hành trên máy chủ riêng.",
          "Start with the desktop app on your computer. A VPS is needed only if you choose to operate your own server.",
        ],
      ],
      [
        [
          "Trước khi đưa gateway vào làm việc cần tính khoản nào?",
          "What should a team budget for a gateway?",
        ],
        [
          "Tính máy chạy thường trực, model, sao lưu và thời gian người quản trị dành để phục hồi. Với VNBot Cloud, đối chiếu quyền lợi vận hành và hạn mức của gói cùng tài khoản AI sẽ dùng.",
          "Include an always-on machine, model usage, backups and the administrator’s recovery time. For VNBot Cloud, compare the managed benefits, plan limits and AI account you intend to use.",
        ],
      ],
    ],
    sources: [
      ["OpenClaw Docs", "https://docs.openclaw.ai/"],
      ["Multi-agent routing", "https://docs.openclaw.ai/concepts/multi-agent"],
      ["Model providers", "https://docs.openclaw.ai/concepts/model-providers"],
      ["Zalo channel", "https://docs.openclaw.ai/channels/zalo"],
      ["OpenClaw repository", "https://github.com/openclaw/openclaw"],
    ],
    related: ["hermes-agent", "grok-bot"],
    cta: "hosting",
  },
  {
    id: "hermes-agent",
    name: "Hermes Agent",
    logo: "hermes",
    angle: [
      "Kỹ năng hình thành sau mỗi việc hay được chuẩn bị trước?",
      "Should a skill grow from experience or start with a proven brief?",
    ],
    intro: [
      "Hermes có thể rút một cách làm thành kỹ năng rồi sửa nó qua các lần dùng. Trong VNBot, bạn có thể đọc kỹ năng của một Mẫu bot trước khi đưa nhân viên AI đó vào đội.",
      "Hermes can turn a successful method into a skill and refine it with use. In VNBot, you can inspect a template’s skills before bringing that AI specialist into your team.",
    ],
    verdict: [
      [
        "Bạn đã có quy trình để bàn giao và muốn mỗi người biết bot nào phụ trách phần việc của mình.",
        "You have a procedure to hand over and want colleagues to know which bot owns each job.",
      ],
      [
        "Bạn muốn khảo sát những gì agent học được qua nhiều lần làm và chỉnh kỹ năng ngay trong môi trường Hermes.",
        "You want to examine what an agent learns over repeated jobs and edit the resulting skills inside Hermes.",
      ],
    ],
    rows: [
      [
        "roles",
        [
          "Dùng profile riêng để tách cấu hình, kỹ năng và phiên làm việc.",
          "Use separate profiles to isolate configuration, skills and sessions.",
        ],
        1,
      ],
      [
        "skills",
        [
          "Agent có thể viết kỹ năng từ kinh nghiệm, rồi hoàn thiện khi sử dụng lại.",
          "An agent can write a skill from experience and improve it during reuse.",
        ],
        0,
      ],
      [
        "schedule",
        [
          "Cron tạo lịch và đích nhận kết quả. Dashboard cho phép tạm dừng, chạy thử hoặc bật lại.",
          "Create a cron job with a delivery target. Pause, test or resume it from the dashboard.",
        ],
        2,
      ],
      [
        "models",
        [
          "Chọn model và provider theo profile đang dùng.",
          "Set a model and provider for the active profile.",
        ],
        1,
      ],
      [
        "machines",
        [
          "Có bộ cài Hermes Desktop và cách cài dòng lệnh cho người tự vận hành.",
          "Hermes offers a desktop installer and a command-line installation path.",
        ],
        0,
      ],
      [
        "tools",
        [
          "Gateway nối agent với các kênh như Telegram, Discord, Slack hoặc email.",
          "A gateway connects the agent to channels including Telegram, Discord, Slack and email.",
        ],
        3,
      ],
      [
        "templates",
        [
          "Marketplace và Skills Hub cho phép tìm tài nguyên để mở rộng agent.",
          "The marketplace and Skills Hub offer resources for extending an agent.",
        ],
        0,
      ],
      [
        "money",
        [
          "Khi tự vận hành, tính riêng máy chủ, model và những công cụ có phí bạn bật.",
          "When self-hosting, account for compute, model access and any paid tools you enable.",
        ],
        3,
      ],
    ],
    sections: [
      [
        ["Bàn giao được một cách làm", "A procedure someone else can repeat"],
        [
          "Lấy quy trình đối soát đơn hàng làm ví dụ. Một kỹ năng hữu ích cần nói được cột nào là mã đơn, thế nào là lệch tiền và xuất bảng theo mẫu nào. Trong VNBot, chủ bot có thể đưa các quy tắc đó vào kỹ năng theo vai trò. Với Hermes, cho agent xử lý dữ liệu thử, xem lại kỹ năng nó đúc kết rồi sửa trước khi giao dữ liệu thật.",
          "For an order reconciliation, specify which column carries the order ID, what counts as a mismatch and how to format the output. A VNBot owner can put those rules in the role’s skill. In Hermes, use sample data and inspect the skill the agent develops before trying it on live records.",
        ],
      ],
      [
        ["Đặt lịch và biết kết quả đi đâu", "A schedule needs a destination"],
        [
          "Hermes cho chọn nơi nhận kết quả cron và quản lý lịch trên dashboard. Với VNBot, mở lịch của bot trong Space, xác nhận nội dung và bật khi đã thử một lượt. Nếu tự chạy trên máy cá nhân, hãy tính cả những ngày máy tắt hoặc mất mạng.",
          "Hermes lets you choose a delivery target and manage the cron job on its dashboard. In VNBot, open the bot’s schedule in the Space, review the instructions and enable it after a trial run. For a personal machine, allow for days it is offline or switched off.",
        ],
      ],
    ],
    example: [
      ["Theo dõi giá nhà cung cấp mỗi tuần", "A weekly supplier price review"],
      [
        "Cùng một bảng giá, yêu cầu bot đánh dấu mặt hàng tăng giá và dẫn lại dòng nguồn. Với Hermes, xem kỹ năng còn dùng đúng khi đổi tên cột không. Với VNBot, nhờ một đồng nghiệp mở bot, đọc kỹ năng và kiểm tra bản tổng hợp tuần sau.",
        "Use the same price sheet and ask for increases with a source row for each. In Hermes, see whether the learned method survives a renamed column. In VNBot, have a colleague open the bot, read its skill and check next week’s summary.",
      ],
    ],
    faq: [
      [
        ["Hermes có giao diện quản lý lịch không?", "Can I manage Hermes schedules visually?"],
        [
          "Có. Dashboard của Hermes hiển thị lịch, lần chạy gần nhất, lần kế tiếp và nút tạm dừng. Gateway cần sẵn sàng để thực hiện việc đã lên lịch.",
          "Yes. The Hermes dashboard lists the schedule, recent runs and the next run, with a pause control. The gateway must be available to execute scheduled agent work.",
        ],
      ],
      [
        [
          "Dùng lại kỹ năng Hermes trong VNBot thế nào?",
          "How can I reuse a Hermes skill in VNBot?",
        ],
        [
          "Đọc giấy phép và các công cụ kỹ năng cần. Chuyển phần hướng dẫn bạn có quyền dùng vào kỹ năng VNBot, cấu hình kết nối rồi thử lại trên cùng đầu vào.",
          "Check its licence and tool requirements. Transfer the instructions you may use into a VNBot skill, configure the connections and test on the same input.",
        ],
      ],
    ],
    sources: [
      ["Hermes Agent Docs", "https://hermes-agent.nousresearch.com/docs"],
      [
        "Web dashboard",
        "https://hermes-agent.nousresearch.com/docs/user-guide/features/web-dashboard",
      ],
      ["Scheduled tasks", "https://hermes-agent.nousresearch.com/docs/user-guide/features/cron"],
      ["Messaging gateway", "https://hermes-agent.nousresearch.com/docs/user-guide/messaging"],
    ],
    related: ["openclaw", "claude-cowork"],
    cta: "catalog",
  },
  {
    id: "chatgpt-work",
    name: "ChatGPT Work",
    logo: "chatgpt",
    angle: [
      "Giao trọn một dự án hay xây các vai trò dùng lại?",
      "Hand over a whole project or build roles you can reuse?",
    ],
    intro: [
      "ChatGPT Work nhận một mục tiêu, làm qua nhiều bước rồi bàn giao tài liệu. VNBot cho bạn chia công việc thành các vai trò cố định và chọn kết nối AI cho đội bot.",
      "ChatGPT Work takes a project goal through several steps to a deliverable. VNBot lets you divide the job into lasting roles and choose the AI connections behind the team.",
    ],
    verdict: [
      [
        "Bạn tổ chức nhiều chiến dịch tương tự nhau và muốn giữ riêng hướng dẫn, kỹ năng và lịch của từng bot.",
        "You run similar campaigns repeatedly and want each bot to keep its own instructions, skills and schedule.",
      ],
      [
        "Tệp và ứng dụng đã nằm trong ChatGPT; bạn muốn giao một mục tiêu rồi nhận bản hoàn chỉnh để duyệt.",
        "Your files and apps are already in ChatGPT and you want to delegate one goal and review a finished deliverable.",
      ],
    ],
    rows: [
      [
        "roles",
        [
          "Bắt đầu từ mục tiêu trong Work, theo dõi tiến độ và điều chỉnh yêu cầu giữa chừng.",
          "Start with a goal in Work, monitor progress and steer it as it goes.",
        ],
        0,
      ],
      [
        "models",
        [
          "Model xuất hiện trong Work theo gói, loại tài khoản và thiết lập workspace.",
          "Choices in the Work model picker depend on plan, seat and workspace.",
        ],
        1,
      ],
      [
        "files",
        [
          "Tạo kết quả như bảng tính, slide hoặc tài liệu từ tệp và ứng dụng đã kết nối.",
          "Produce spreadsheets, slides or documents using files and connected apps.",
        ],
        0,
      ],
      [
        "tools",
        [
          "Work có thể kết hợp ứng dụng và trình duyệt cloud cho website được hỗ trợ.",
          "Work can combine connected apps with a cloud browser on supported sites.",
        ],
        2,
      ],
      [
        "schedule",
        [
          "Có thể giao lại công việc lặp theo cơ chế tự động hóa của ChatGPT, tùy quyền được cấp.",
          "Delegate recurring work through ChatGPT’s automations where enabled.",
        ],
        0,
      ],
      [
        "machines",
        [
          "Tác vụ trên trình duyệt cloud có thể tiếp tục sau khi bạn đóng máy; lúc cần đăng nhập nó sẽ chờ.",
          "Cloud browser tasks can continue after you close your computer and pause for sign-in.",
        ],
        2,
      ],
      [
        "team",
        [
          "Quản trị viên có thể kiểm soát tính năng và ứng dụng của workspace.",
          "Workspace administrators can control available capabilities and apps.",
        ],
        0,
      ],
      [
        "money",
        [
          "Mức sử dụng Work theo cơ chế của Codex; kiểm tra phần đi kèm và credit bổ sung trên gói của bạn.",
          "Work follows the Codex usage structure. Check your plan’s included usage and extra credits.",
        ],
        1,
      ],
    ],
    sections: [
      [
        ["Từ brief tới bản có thể gửi đi", "From brief to deliverable"],
        [
          "Với Work, ghi rõ tệp nguồn, người sẽ đọc và đầu ra cần giao. Ví dụ, yêu cầu một bảng giá có công thức và ba slide để chủ cửa hàng quyết định. Trong VNBot, có thể giao phần kiểm số liệu và phần soạn slide cho hai bot có hướng dẫn riêng, rồi duyệt cùng nhóm trong Space.",
          "In Work, specify the source files, audience and format, such as a price sheet with formulas and three slides for a shop owner. In VNBot, assign the number checks and the slide draft to bots with separate instructions, then review both with the team in its Space.",
        ],
      ],
      [
        ["Khi công việc cần vào một website", "When the job requires a website login"],
        [
          "Trình duyệt cloud của Work có thể chờ bạn đăng nhập hoặc xác nhận. Với VNBot, thử đúng việc trên Máy bot và kết nối đã chọn. Ở cả hai bên, hãy thử tới bước ra được tài liệu cuối cùng; chỉ kiểm tra rằng bot mở được trang đầu sẽ bỏ sót quyền tải tệp hoặc gửi biểu mẫu.",
          "Work’s cloud browser can pause for sign-in or confirmation. In VNBot, test the actual task on the chosen bot computer and connection. For either product, go as far as the final document. Opening the first page alone does not verify permission to download a file or submit a form.",
        ],
      ],
    ],
    example: [
      ["Chuẩn bị chiến dịch khai trương", "Preparing an opening campaign"],
      [
        "Giao Work một bảng sản phẩm và brief để lập kế hoạch ra mắt. Trong VNBot, giao bot nghiên cứu tìm câu hỏi khách thường hỏi, rồi chuyển những kết quả đã kiểm cho bot nội dung viết bài. So thời gian người phụ trách phải bỏ ra để sửa giá, nguồn và giọng thương hiệu.",
        "Give Work a product list and a brief for the launch plan. In VNBot, have a research bot identify customer questions, then pass checked findings to a content bot. Compare the reviewer’s time correcting prices, sources and brand voice.",
      ],
    ],
    faq: [
      [
        [
          "Tài khoản ChatGPT có tự cấp một API key cho VNBot?",
          "Does a ChatGPT account automatically give VNBot an API key?",
        ],
        [
          "Quyền trong ChatGPT và quyền API là hai cách truy cập khác nhau. Trong VNBot, chọn đúng kết nối được hỗ trợ cho tài khoản bạn có rồi kiểm tra model thực sự xuất hiện.",
          "ChatGPT access and API access are different. Choose the supported connection for your account in VNBot and check which models appear.",
        ],
      ],
      [
        [
          "Trình duyệt cloud trong Work có trên mọi gói?",
          "Is the Work cloud browser on every plan?",
        ],
        [
          "OpenAI liệt kê các gói trả phí đủ điều kiện, khu vực hỗ trợ và quyền workspace. Free và Go hiện nằm ngoài danh sách cho tính năng này.",
          "OpenAI lists eligible paid plans, supported regions and workspace permissions. Free and Go are currently excluded from this feature.",
        ],
      ],
    ],
    sources: [
      ["ChatGPT Work", "https://openai.com/index/chatgpt-for-your-most-ambitious-work/"],
      [
        "ChatGPT Work and Codex",
        "https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex",
      ],
      [
        "Cloud browser",
        "https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt",
      ],
    ],
    related: ["claude-cowork", "grok-bot"],
    cta: "providers",
  },
  {
    id: "claude-cowork",
    name: "Claude Cowork",
    logo: "claude",
    angle: [
      "Làm việc ngay trong thư mục hay phân vai cho cả đội?",
      "Work inside a folder or give the team distinct roles?",
    ],
    intro: [
      "Cowork đưa Claude vào tệp và công cụ bạn chọn. Anthropic đang gộp trải nghiệm này vào Claude theo từng gói. VNBot tổ chức công việc quanh các bot riêng trong Space.",
      "Cowork brings Claude into the files and tools you choose. Anthropic is folding that experience into Claude plan by plan. VNBot organises work around individual bots in a Space.",
    ],
    verdict: [
      [
        "Bạn muốn dùng các model tương thích cho những vai trò khác nhau và giữ hướng dẫn riêng cho từng bot.",
        "You want compatible models for different roles and a distinct set of instructions for each bot.",
      ],
      [
        "Bạn dùng Claude hằng ngày và cần bàn giao một thư mục, bộ công cụ hoặc việc theo lịch cho Claude xử lý.",
        "You already use Claude and want to hand it a folder, a set of tools or a recurring assignment.",
      ],
    ],
    rows: [
      [
        "roles",
        [
          "Giao một dự án cho Claude, theo dõi các bước và chỉnh hướng trong lúc chạy.",
          "Give Claude a project, follow its steps and steer the work in progress.",
        ],
        0,
      ],
      [
        "models",
        [
          "Dùng Claude theo quyền trên tài khoản và workspace của bạn.",
          "Use Claude within the access available to your account and workspace.",
        ],
        1,
      ],
      [
        "files",
        [
          "Cho phép Claude làm việc trong thư mục đã chọn; quyền trên tệp phụ thuộc môi trường.",
          "Give Claude access to a chosen folder. File access depends on the runtime.",
        ],
        0,
      ],
      [
        "skills",
        [
          "Có thể bổ sung skill và plugin theo loại công việc trong Cowork.",
          "Add skills and plugins for the kind of work you are delegating.",
        ],
        1,
      ],
      [
        "tools",
        [
          "Dùng các connector và công cụ được bật trong môi trường Claude.",
          "Use the connectors and tools enabled in the Claude environment.",
        ],
        1,
      ],
      [
        "schedule",
        [
          "Tác vụ hẹn giờ chạy từ xa và đọc được tệp lưu trong tài khoản Claude cùng các kết nối đã cấp quyền.",
          "Scheduled work runs remotely with account files and authorised connectors.",
        ],
        2,
      ],
      [
        "machines",
        [
          "Có trải nghiệm desktop, web và mobile theo gói, hệ điều hành và quyền quản trị.",
          "Desktop, web and mobile availability depends on plan, OS and admin settings.",
        ],
        1,
      ],
      [
        "money",
        [
          "Cowork nằm trong các gói Claude trả phí đủ điều kiện và dùng hạn mức của tài khoản.",
          "Cowork is included on eligible paid Claude plans and draws on account usage.",
        ],
        1,
      ],
    ],
    sections: [
      [
        ["Thư mục làm việc cần giới hạn tới đâu?", "How much of a folder should you share?"],
        [
          "Với Cowork, hãy thử trên bản sao của thư mục cần xử lý. Nêu rõ tệp nào được phép sửa, kết quả lưu ở đâu và khi nào cần hỏi lại. Với VNBot, đưa đúng tệp vào cuộc trò chuyện của bot phụ trách, rồi kiểm tra đầu ra ở đó trước khi sử dụng cho khách.",
          "Try Cowork on a copy of the working folder. Specify the files Claude may change, the output location and when it should ask. In VNBot, attach the relevant files to the responsible bot’s conversation and review its output there before using it with a client.",
        ],
      ],
      [
        ["Lịch buổi sáng có đọc được tệp hôm qua?", "Can a morning task read yesterday’s file?"],
        [
          "Lịch của Claude vẫn chạy khi bạn đóng laptop. Để dùng bảng tính buổi sáng, lưu tệp vào tài khoản Claude hoặc đặt nó ở dịch vụ Claude có thể truy cập qua kết nối đã cấp quyền. Với VNBot, kiểm tra máy sẽ thực thi, kết nối của bot và trạng thái lịch. Chạy thử bằng chính tệp dự kiến dùng ngày mai.",
          "Claude’s schedule runs with the laptop closed. For a morning spreadsheet task, save the file to the Claude account or put it in a service accessible through an authorised connector. In VNBot, verify the execution machine, bot connection and schedule state. Test with the file you expect it to use tomorrow.",
        ],
      ],
    ],
    example: [
      [
        "Từ hóa đơn tháng này tới bảng chi phí",
        "Turning a month of invoices into an expense sheet",
      ],
      [
        "Đưa bản sao năm hóa đơn cho Cowork và yêu cầu lập bảng, dẫn từng dòng về tệp gốc. Trong VNBot, giao cùng bộ tệp cho bot văn phòng với kỹ năng đối chiếu tiền và ngày. Kiểm tra hóa đơn thiếu thuế suất có được đánh dấu để người làm kế toán xử lý không.",
        "Give Cowork five sample invoices and ask for a sheet linking each row to its source. In VNBot, give the same files to an office bot with a date and amount reconciliation skill. See whether an invoice with a missing tax rate is flagged for the bookkeeper.",
      ],
    ],
    faq: [
      [
        ["Vì sao trong Claude không thấy nút Cowork?", "Why has the Cowork option disappeared?"],
        [
          "Anthropic đang hợp nhất Chat và Cowork. Trên tài khoản đã chuyển, bạn có thể giao việc ngay trong Claude. Với tài khoản tổ chức, hỏi quản trị viên về quyền sử dụng.",
          "Anthropic is unifying chat and Cowork. Accounts that have switched can delegate work directly in Claude. For an organisation account, check access with the administrator.",
        ],
      ],
      [
        [
          "Dùng thẳng plugin Claude trong VNBot được không?",
          "Can I install a Claude plugin directly into VNBot?",
        ],
        [
          "Hãy kiểm tra định dạng, quyền sử dụng, công cụ cần có và cách đăng nhập. Nếu chỉ cần quy trình viết trong skill, chuyển phần bạn có quyền dùng và thử trên dữ liệu mẫu trước.",
          "Check the format, usage rights, required tools and sign-in method. If you only need its written procedure, transfer the portion you may use and test it with sample data first.",
        ],
      ],
    ],
    sources: [
      ["Claude Cowork", "https://claude.com/product/cowork"],
      [
        "Getting started",
        "https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork",
      ],
      [
        "Scheduled tasks",
        "https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork",
      ],
    ],
    related: ["chatgpt-work", "hermes-agent"],
    cta: "providers",
  },
];
