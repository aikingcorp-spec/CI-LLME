import {
  CLOUD_COMMERCIAL_ENABLED,
  desktopRelease,
  downloadsSectionCopy,
  landingLinks,
} from "./distribution.mjs";

export const en = {
  lang: "en",
  path: "/en/",
  other: { label: "Tiếng Việt", href: "/" },
  links: landingLinks,
  meta: {
    title: "VNBot: Your own AI team",
    description:
      "Turn the AI account you already pay for into a team of bots. Your bots work on the computer, keep their skills and run on a schedule. Start free.",
  },
  nav: {
    features: "What the team does",
    team: "For teams",
    how: "How it works",
    compare: "Your AI",
    faq: "FAQ",
    help: "Help",
    theme: "Toggle light and dark",
    menu: "Open menu",
  },
  hero: {
    eyebrow: "AI employees for Vietnam",
    title: "Your own AI team",
    titleHtml: 'Your own <span class="hl">AI team</span>',
    pillars: ["Your AI", "Your skills", "You approve key actions"],
    sub: "Bring the AI account you already have and hand over work in plain words. Your bots work on the computer, run on a schedule and report back.",
    start: CLOUD_COMMERCIAL_ENABLED ? "Try it free" : "Download VNBot free",
    startNote: CLOUD_COMMERCIAL_ENABLED
      ? "7 days on VNBot Cloud · No card needed"
      : `Version ${desktopRelease.version} free · Windows, macOS, Linux`,
    download: "Download free",
    downloadFor: { windows: "Download for Windows", mac: "Download for Mac", linux: "Download for Linux" },
    demoNote: "The real app interface · sample data",
  },
  demo: {
    lead: "This is the real VNBot app. Click through each job.",
    tabs: ["A day of work", "Customer care", "Zalo", "Morning report", "Add from Kho bot"],
    composer: "Message",
    working: "Working…",
    done: "Done",
    toolsCount: "tools",
    today: "Today 09:41",
    computerHeading: "Computer",
    openComputer: "Open",
    asleep: "Asleep",
    wake: "Wake",
    routinesHeading: "Routines",
    newRoutine: "New routine",
    modelLabel: "GPT-5",
    sections: { pinned: "Pinned", content: "Content", sales: "Sales" },
    bots: {
      cskh: {
        name: "Sen",
        role: "Customer care",
        shape: "sen",
        body: "#F1A4A4",
        tone: "light",
        bubbleBg: "#C97F80",
        bubbleFg: "#FFFFFF",
        time: "09:41",
        preview: "Sent lotus tea quote on Telegram",
        routine: { name: "Telegram inbox", schedule: "On new message" },
      },
      post: {
        name: "Ao Dai",
        role: "Content editor",
        shape: "aodai",
        body: "#C8322B",
        tone: "dark",
        bubbleBg: "#C8322B",
        bubbleFg: "#FFFFFF",
        time: "08:00",
        preview: "Launch post scheduled for Monday 08:00",
        routine: { name: "Launch post", schedule: "Monday at 08:00" },
      },
      report: {
        name: "Chung",
        role: "Reports",
        shape: "chung",
        body: "#93A460",
        tone: "dark",
        bubbleBg: "#8A9B57",
        bubbleFg: "#FFFFFF",
        time: "07:02",
        preview: "Yesterday's revenue 18.4M (+12%)",
        routine: { name: "Morning report", schedule: "Daily at 07:00" },
      },
      sales: {
        name: "Bản tin buổi sáng",
        role: "Template from Kho bot",
        shape: "ran",
        body: "#4D5A80",
        tone: "dark",
        bubbleBg: "#4D5A80",
        bubbleFg: "#FFFFFF",
        time: "New",
        preview: "New bot from Kho bot",
        routine: { name: "Bản tin buổi sáng", schedule: "7:30 Mon–Fri · paused" },
      },
    },
    scenes: [
      {
        bot: "post",
        screen: "Launch post · Lotus tea gift box",
        pc: {
          post: {
            image: "Lotus tea gift box\nLaunching Monday",
            text: "West Lake lotus, scented by hand, in a gift box with a handwritten card. Pre-order today for New Year gifting.",
          },
        },
        steps: [
          {
            from: "me",
            text: "We launch the lotus tea gift box next week. Find 3 competitors, write an intro post, make an image and schedule it for 8am Monday.",
          },
          {
            from: "tools",
            duration: "52s",
            items: [
              "Open browser · find 3 competitors",
              "Record prices · Competitor prices.xlsx",
              "Write post · 2 versions",
              "Create image · lotus-gift-box.png",
              "Create schedule · Monday at 08:00",
            ],
          },
          {
            from: "bot",
            text: "Done. The 3 competitors' prices are on the bot's computer. The post leads with what sets us apart: hand-scented lotus and a gift box with a card. Post and image are scheduled for 8:00 Monday; I'll send them to you Sunday evening to approve.",
          },
        ],
      },
      {
        bot: "cskh",
        screen: "Price list 2026.xlsx",
        pc: {
          sheet: [
            ["Product", "Price", "Shipping"],
            ["Lotus tea, 1 box", "160,000", "30,000"],
            ["Set of 3", "450,000", "Free"],
            ["Set of 5", "720,000", "Free"],
            ["Da Nang", "2–3 days", ""],
          ],
        },
        steps: [
          {
            from: "ext",
            who: "Customer · Telegram",
            text: "Hi! How much is the 3-box lotus tea set, and how long does shipping to Da Nang take?",
          },
          {
            from: "tools",
            duration: "4s",
            items: ["Read price list · Price list 2026.xlsx", "Check shipping · Da Nang"],
          },
          {
            from: "bot",
            text: "I checked the price list and Da Nang shipping. Approve the draft below to send it:",
          },
          {
            from: "draft",
            source: "Telegram draft",
            toLabel: "To",
            to: "Customer · Telegram",
            body: "The 3-box lotus tea set is 450,000đ with free shipping right now. Delivery to Da Nang takes 2–3 days. Could you share your address so we can place the order?",
            discard: "Discard",
            send: "Send",
            approved: "Approved",
            afterTool: "Sent to the customer on Telegram",
          },
        ],
      },
      {
        bot: "cskh",
        screen: "Zalo · running on your computer",
        pc: {
          sheet: [
            ["Product", "In stock", "Hanoi delivery"],
            ["Lotus tea gift box", "24", "Same day"],
            ["Set of 3", "40", "Same day"],
            ["Lotus tea, 1 box", "120", "Same day"],
          ],
        },
        steps: [
          {
            from: "ext",
            who: "Customer · Zalo",
            text: "Hi, do you still have the lotus tea gift box? Can you deliver to Cau Giay today?",
          },
          {
            from: "tools",
            duration: "3s",
            items: ["Read Zalo message · via plugin", "Check stock · Inventory.xlsx"],
          },
          {
            from: "bot",
            text: "24 gift boxes left, same-day delivery in Hanoi. Approve the draft below to send it:",
          },
          {
            from: "draft",
            source: "Zalo draft",
            toLabel: "To",
            to: "Customer · Zalo",
            body: "Yes, the lotus tea gift box is in stock and we deliver to Cau Giay today. Send us your address and a delivery time and we'll place the order!",
            discard: "Discard",
            send: "Send",
            approved: "Approved",
            afterTool: "Sent to the customer on Zalo",
          },
        ],
      },
      {
        bot: "report",
        screen: "December revenue.xlsx",
        pc: {
          sheet: [
            ["Date", "Orders", "Revenue"],
            ["Dec 28", "11", "14.2M"],
            ["Dec 29", "12", "16.4M"],
            ["Dec 30", "14", "18.4M"],
            ["Total", "37", "49.0M"],
          ],
        },
        steps: [
          {
            from: "tools",
            duration: "9s",
            items: [
              "Schedule · 07:00 every morning",
              "Read Google Sheets · December revenue",
              "Read Gmail · 14 new orders",
            ],
          },
          {
            from: "bot",
            text: "This morning's report:",
            bullets: [
              "Yesterday's revenue 18.4M đ, up 12%",
              "14 new orders, 2 need a confirmation call",
              "Lotus tea set is the week's best seller",
            ],
          },
        ],
      },
      {
        bot: "sales",
        screen: "Bot templates",
        pc: { idle: true },
        catalog: true,
        steps: [
          {
            from: "tools",
            duration: "2s",
            items: ["Open Kho bot", "Create bot · Bản tin buổi sáng"],
          },
          {
            from: "bot",
            text: "Hi! I'm Bản tin buổi sáng. At 7:30 every weekday I'll send you today's calendar, emails that need a reply and news worth knowing. Which city are you in, and which topics should I follow? The routine stays paused until you connect Gmail and Google Calendar and turn it on.",
          },
        ],
      },
    ],
    catalog: {
      title: "Kho bot",
      closeLabel: "Close Kho bot",
      all: "All",
      soon: "More templates are being written.",
      highlight: "morning-briefing",
    },
  },
  features: {
    eyebrow: "What the team does",
    title: "What’s on your desk today?",
    figure: "Three bots work together on flights, rooms and an itinerary in a VNBot group chat.",
    zoom: "Enlarge the group conversation",
    sub: "Sen answers customers. Chưng gathers the numbers. Message a bot directly or bring the team into one conversation.",
    items: [
      { mascot: "sen", title: "Customer care", text: "Answer customers on Telegram, WhatsApp, Slack, and Zalo through a plugin on your computer." },
      { mascot: "aodai", title: "Scheduled posts", text: "Draft, schedule and publish posts to the social accounts you connect." },
      { mascot: "non", title: "Images and video", text: "Create images from one sentence, with the AI tool you connect." },
      { mascot: "chung", title: "Morning reports", text: "Pull numbers from Gmail and Google Sheets and send you a summary." },
      { mascot: "longden", title: "Market watch", text: "Track competitor prices, news and new products, and tell you what changed." },
      { mascot: "tre", title: "Repetitive web work", text: "Enter data, fill forms and download files on the web for you." },
      { mascot: "suong", title: "Learns by watching", text: "Record your screen once; next time the bot does it for you." },
      { mascot: "ran", title: "Bots work together", text: "Message the bot you need directly, or let a lead bot split the work across the team." },
    ],
  },
  how: {
    eyebrow: "How it works",
    title: "Three steps to your AI team",
    steps: [
      { title: "Pick a bot", text: "Add a ready-made template or create a bot for the role you need." },
      { title: "Message the task", text: "Describe the job in plain words, as you would to a colleague." },
      { title: "The team does it", text: "Bots work on the computer, run on schedule and report back." },
    ],
  },
  team: {
    eyebrow: "For teams",
    title: "One AI team for the whole company",
    sub: "A space per department, with its own bots, skills and data. The whole company shares one plan.",
    org: "West Lake Lotus Tea",
    spaces: [
      { name: "Marketing", bots: ["aodai", "non"], people: 3 },
      { name: "Sales", bots: ["sen", "ran"], people: 5 },
      { name: "Operations", bots: ["chung", "tre"], people: 2 },
    ],
    peopleLabel: "people",
    more: "For business",
    items: [
      { title: "One plan for the team, up to 20 people", text: "With the Team plan, nobody buys a seat of their own." },
      { title: "Direct or through a lead", text: "Message the Marketing or Research bot directly, or let a lead bot coordinate." },
      { title: "Bots improve with the team", text: "One person teaches a skill, the whole department uses it.", pending: "01" },
      { title: "Invoices for companies", text: "AIKING issues invoices in your company's name." },
    ],
    cta: "See the Team plan",
  },
  aiPlus: {
    eyebrow: "Your AI",
    title: "Put your existing AI account to work",
    brain: {
      label: "The brain you already have",
      text: "Connect the account you want your bots to use for reading, drafting and analysis.",
    },
    plus: "What you can delegate",
    caps: [
      { icon: "users", title: "A team, one role per bot", text: "One bot posts, one looks after customers, one reports. Each remembers its own work." },
      { icon: "monitor", title: "Works on the computer", text: "Opens the browser, fills in forms and handles files for you." },
      { icon: "clock", title: "Runs on a schedule", text: "A 7:30 briefing, a Monday post. On VNBot Cloud, bots work while your computer is off." },
      { icon: "message-square", title: "Takes work where you chat", text: "Telegram, Slack, WhatsApp, and Zalo via plugin on your computer (Desktop or self-hosted)." },
      { icon: "book-open", title: "Skills stay with the bot", text: "Teach once with an instruction or a demonstration; next time the bot does it." },
      { icon: "shield-check", title: "You approve what matters", text: "You choose which actions a bot must ask about first." },
    ],
    foot: "No extra AI plan to buy. Switch to another AI any time; your team keeps its skills.",
  },
  kho: {
    eyebrow: "Kho bot",
    title: "Pick the first bot for your team",
    sub: "Who does your team need? Explore a specialty, see what each bot brings and add one to your team.",
    more: "See all of Kho bot",
  },
  integrations: {
    eyebrow: "Extend",
    title: "Works with the apps and AI accounts you already use",
    pillars: [
      { title: "Apps", text: "Gmail, Google Sheets, Notion and hundreds more." },
      { title: "Plugins", text: "Zalo (on your computer) and community plugins that give bots new abilities." },
      { title: "Skills", text: "Teach a bot with one instruction, or record your screen once." },
    ],
    apps: "Apps",
    ai: "AI accounts you already have",
    zalo: "Zalo · on your computer",
  },
  trust: {
    eyebrow: "Safety",
    title: "You stay in charge",
    items: [
      { title: "You choose where data lives", text: "On your machine, data stays on your machine. On Cloud, it is encrypted at rest." },
      { title: "Important actions wait for you", text: "You choose which actions a bot must ask about first, like messaging a customer or deleting data." },
      { title: "Only what you allow", text: "Bots only open the apps you have connected and allowed." },
      { title: "Your bots are yours", text: "Export a bot to a file to back it up or move it to another computer." },
    ],
  },
  downloadsSection: downloadsSectionCopy.en,
  plans: {
    eyebrow: "Choose how to run it",
    title: "Where will your bots work?",
    full: "See full pricing",
    local: {
      name: "Your computer",
      price: "Free",
      text: "Install the desktop app on a personal computer and use the AI account you already have. Bots work while your machine is on.",
      points: ["Windows (.msi/.exe), macOS, Linux", "Data stays on your machine", "22 free Vietnamese bot templates"],
    },
    cloud: CLOUD_COMMERCIAL_ENABLED
      ? {
          name: "VNBot Cloud",
          price: "From 199,000đ/month",
          text: "Your bots get a cloud bot computer and keep working when yours is off.",
          points: ["A cloud bot computer of your own", "Use it from your phone or any device", "Share bots with your team"],
        }
      : {
          name: "VNBot Cloud",
          price: "Coming soon",
          comingSoon: true,
          text: "Your bots get a cloud bot computer and keep working when yours is off.",
          points: ["24/7 cloud bot computer", "Use it from your phone or any device", "Share bots with your team"],
          ctaLabel: "Coming soon",
        },
    self: {
      name: "Your own server",
      price: "Self-hosted",
      text: "Deploy with Docker Compose on any Linux VPS or Hostinger Docker Manager (works even with an account without a Cloud plan).",
      points: ["Data stays on the server you choose", "A fixed server cost", "Linux Docker commands & step-by-step guide"],
      cta: "See how to self-host",
      slug: "tu-van-hanh/",
    },
  },
  news: {
    eyebrow: "Always something new",
    title: "VNBot release notes",
    items: [
      { tag: desktopRelease.version, text: "All 22 Vietnamese bot templates are free on VNBot Desktop." },
      { tag: desktopRelease.version, text: "Installers for Windows (.msi, .exe), macOS Universal (.dmg), and Linux (.AppImage, .deb)." },
      { tag: desktopRelease.version, text: "Self-host with Docker Compose on Linux VPS even for an account without a Cloud plan." },
    ],
    more: "See everything",
    pending: "19",
  },
  ecosystem: {
    eyebrow: "The AIKING ecosystem",
    title: "What have you built with your bots?",
    resource: "Explore the sales banner design guide",
    workshop: "Past workshop · View session details",
    workshopAlt: "AIKING workshop on November 18: From a chatbot to an AI team.",
    items: [
      { key: "community", title: "A community of 1,000+ members", text: "Bring a question or a workflow to the Zalo group and compare notes with other VNBot users.", cta: "Join the Zalo group" },
      { key: "store", title: "AIKING Store", text: "Skills, templates, prompts and workflows for people who work with AI. Publish your own and earn from it.", cta: "Explore the Store" },
      { key: "help", title: "Guides", text: "Step-by-step guides, plus workshops when AIKING runs them.", cta: "Read the guides" },
      { key: "hostinger", title: "Hostinger partner", text: "Infrastructure when you want to run VNBot yourself.", cta: "Self-host" },
    ],
  },
  faq: {
    eyebrow: "FAQ",
    title: "Still wondering?",
    items: [
      { q: "I'm not technical. Can I use it?", a: "Yes. You message tasks in plain words, the way you would to a colleague. All 22 ready-made templates get you started without complicated setup." },
      { q: "I already have ChatGPT or Claude. Why VNBot?", a: "VNBot works with the AI account you already have. ChatGPT and Claude are the brain; VNBot gives it a team: one role per bot, work on the computer, memory and a schedule." },
      {
        q: "Is it really free? Any hidden fees?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "The desktop app is free. VNBot Cloud has a free trial with no card. You only pay when you choose to buy a plan."
          : "VNBot Desktop is 100% free with no credit card and no hidden fees. Commercial VNBot Cloud plans are currently marked Coming soon.",
      },
      { q: "Can I use the ChatGPT or Claude account I pay for?", a: "Yes. Bots run on your own AI account, so there is no extra AI plan to buy. They use that account's allowance just as you would." },
      {
        q: "Do bots keep working when I turn my computer off?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "The desktop app works while your machine is on. To keep bots working when it is off, use VNBot Cloud."
          : "The desktop app works while your machine is on. To keep bots working 24/7 while your personal machine is off, self-host with Docker on a Linux VPS (supported even for an account without a Cloud plan) or wait for VNBot Cloud (Coming soon).",
      },
      {
        q: "Do I need to rent a server?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "No. The free app runs on your computer and VNBot Cloud comes with a computer for your bots. Your own server is only for people who want to self-host."
          : "Not required. The free Desktop app runs on your personal computer. Renting a Linux VPS is only if you want to self-host with Docker.",
      },
      {
        q: CLOUD_COMMERCIAL_ENABLED ? "What happens to my bots when the trial ends?" : "When VNBot Cloud launches, can I move bots from my computer?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "Your bots, skills and data are kept for 30 days. In that time you can buy a plan to keep going, or export your bots and use them free on your own computer."
          : "Yes. Any bot or skill you build on VNBot Desktop can be exported to a portable file for backup or moving between machines anytime.",
      },
      { q: "Do bots from Kho bot stay if I stop paying?", a: "Yes. All 22 Vietnamese bot templates are free and keep running on your computer. Only curated paid Bộ bot packs require a plan." },
      { q: "Will it run on a modest computer?", a: "To install Desktop locally: Windows 10/11 64-bit, macOS, or 64-bit Linux, 8 GB of RAM recommended and about 2 GB free disk. To offload work 24/7, self-host on a VPS or check back for VNBot Cloud (Coming soon)." },
      { q: "Is my data safe?", a: "You decide where your data lives. On your machine it stays on your machine. On a self-hosted VPS it stays on your server. Bots only use the apps you allow, and ask before sending messages, deleting data or paying." },
      { q: "Does it work with Zalo?", a: "Yes, through a community plugin running on your own computer (Desktop or self-hosted; not available on VNBot Cloud). Join the VNBot Zalo community group for setup help." },
      { q: "What is AIKING Store?", a: "Where the community shares and sells skills, templates, prompts and workflows. Resources marked \"Works with VNBot\" can go straight into your bots." },
      {
        q: "How do I pay?",
        a: CLOUD_COMMERCIAL_ENABLED
          ? "By bank transfer with a QR code, with an invoice. Your plan starts as soon as the payment arrives."
          : "VNBot Desktop is completely free. Commercial VNBot Cloud plans are Coming soon; companies needing dedicated deployments can contact AIKING.",
      },
      { q: "We're a company and want our own deployment.", a: "For a dedicated deployment on your own infrastructure, partner with AIKING via Business." },
    ],
  },
  closing: CLOUD_COMMERCIAL_ENABLED
    ? {
        title: "Give your first bot a task",
        sub: "Try VNBot Cloud for 7 days, or download the free app for your computer.",
      }
    : {
        title: "Download VNBot free today",
        sub: "Install on Windows, macOS, or Linux in minutes — or self-host with Docker on a Linux VPS.",
      },
  footer: {
    tagline: "Your own AI team.",
    by: "A product of",
    product: "Product",
    business: "Business",
    partner: "Partner with AIKING",
    community: "Community",
    zalo: "VNBot Zalo group",
    fanpage: "Fanpage",
    help: "Help",
    catalog: "Bot templates",
    store: "AIKING Store",
    selfHost: "Self-hosting",
    news: "What's new",
    otherBuilds: "Other downloads",
    rights: "© AIKING.",
  },
  preview: {
    badge: "Sample",
    note: "Preview: items marked Sample are not published on vnbot.run yet.",
  },
};
