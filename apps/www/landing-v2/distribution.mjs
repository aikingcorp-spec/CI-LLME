// This module runs at build time. Desktop artifacts and a server release have
// independent release cycles; a desktop installer cannot deploy a VPS.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCustomerRelease } from "@rakazo/updater/server-release";

const here = dirname(fileURLToPath(import.meta.url));

export const CLOUD_COMMERCIAL_ENABLED = process.env.LANDING_CLOUD_COMMERCIAL_ENABLED === "true";

const desktopManifest = JSON.parse(readFileSync(join(here, "../../desktop/package.json"), "utf8"));
const desktopVersion = (process.env.LANDING_DESKTOP_VERSION || desktopManifest.version).replace(/^v/, "");
const desktopBaseUrl = (process.env.LANDING_DESKTOP_BASE_URL || "https://dl.vnbot.run/desktop").replace(/\/+$/, "");

function loadChecksums() {
  if (process.env.LANDING_DESKTOP_CHECKSUMS_JSON) {
    try {
      const parsed = JSON.parse(process.env.LANDING_DESKTOP_CHECKSUMS_JSON);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // Ignore malformed env checksum map during build
    }
  }
  const localPath = join(here, "checksums.json");
  if (existsSync(localPath)) {
    try {
      const parsed = JSON.parse(readFileSync(localPath, "utf8"));
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // Ignore malformed local checksum map
    }
  }
  return {};
}

const checksums = loadChecksums();

const rawFormats = [
  {
    id: "win-msi",
    os: "windows",
    recommended: true,
    filename: `VNBot-${desktopVersion}.msi`,
    labelVi: "Windows (.msi — Khuyên dùng)",
    labelEn: "Windows (.msi — Recommended)",
    hintVi: "Cài cho tài khoản hiện tại, không cần quyền Admin",
    hintEn: "Per-user installer, no Administrator required",
  },
  {
    id: "win-exe",
    os: "windows",
    recommended: false,
    filename: `VNBot-Setup-${desktopVersion}.exe`,
    labelVi: "Windows (.exe)",
    labelEn: "Windows (.exe)",
    hintVi: "Trình cài đặt NSIS 64-bit truyền thống",
    hintEn: "Standard 64-bit NSIS setup installer",
  },
  {
    id: "mac-dmg",
    os: "mac",
    recommended: true,
    filename: `VNBot-${desktopVersion}-universal.dmg`,
    labelVi: "macOS (.dmg Universal)",
    labelEn: "macOS (.dmg Universal)",
    hintVi: "Hỗ trợ cả Apple Silicon (M1–M4) & Intel",
    hintEn: "Supports Apple Silicon (M1–M4) & Intel",
  },
  {
    id: "linux-appimage",
    os: "linux",
    recommended: true,
    filename: `VNBot-${desktopVersion}.AppImage`,
    labelVi: "Linux (.AppImage)",
    labelEn: "Linux (.AppImage)",
    hintVi: "Chạy trực tiếp trên mọi bản phân phối Linux 64-bit",
    hintEn: "Portable 64-bit binary for any Linux distribution",
  },
  {
    id: "linux-deb",
    os: "linux",
    recommended: false,
    filename: `vnbot_${desktopVersion}_amd64.deb`,
    labelVi: "Linux (.deb Ubuntu/Debian)",
    labelEn: "Linux (.deb Ubuntu/Debian)",
    hintVi: "Gói cài đặt chuẩn cho Ubuntu, Debian, Linux Mint",
    hintEn: "Native package for Ubuntu, Debian, Linux Mint",
  },
];

export const desktopRelease = {
  version: desktopVersion,
  baseUrl: desktopBaseUrl,
  sha256sumsUrl: `${desktopBaseUrl}/SHA256SUMS.txt`,
  previewNotice: process.env.LANDING_DESKTOP_PREVIEW_NOTICE?.trim() || null,
  formats: rawFormats.map((f) => ({
    ...f,
    url: `${desktopBaseUrl}/${f.filename}`,
    sha256: typeof checksums[f.filename] === "string" ? checksums[f.filename] : null,
  })),
};

const formatUrl = (id) => desktopRelease.formats.find((f) => f.id === id)?.url;

export const landingLinks = {
  start: "https://app.vnbot.run/sign-up",
  help: "https://vnbot.run/help",
  support: "https://vnbot.run/support/",
  catalog: "https://vnbot.run/kho-bot",
  zaloGroup: "https://zalo.me/g/qd14ki3pghxb5u3enjxh",
  fanpage: "https://www.facebook.com/profile.php?id=61574988445270",
  aiking: "https://aikingx.com",
  workshop: "https://store.vnbot.run/su-kien/bot-la-gi-tu-chatbot-den-doi-bot-agent",
  store: "https://store.vnbot.run/",
  downloads: {
    windowsMsi: formatUrl("win-msi"),
    windows: formatUrl("win-exe"),
    mac: formatUrl("mac-dmg"),
    linux: formatUrl("linux-appimage"),
    linuxDeb: formatUrl("linux-deb"),
    sha256sums: desktopRelease.sha256sumsUrl,
  },
};

const server = process.env.LANDING_SERVER_COMPOSE_URL
  ? await resolveCustomerRelease(process.env.LANDING_SERVER_COMPOSE_URL)
  : null;

const serverVersion = (process.env.LANDING_SERVER_VERSION || desktopVersion).replace(/^v/, "");
const defaultComposeUrl = `https://dl.vnbot.run/server/v${serverVersion}/docker-compose.yml`;
const defaultFirewallUrl = `https://dl.vnbot.run/server/v${serverVersion}/computer-network.sh`;

export const serverRelease = {
  isLive: Boolean(server),
  version: serverVersion,
  composeUrl: server?.compose ?? defaultComposeUrl,
  firewallUrl: server?.compose ? new URL("computer-network.sh", server.compose).href : defaultFirewallUrl,
  deployUrl: server?.deploy ?? null,
};

export function downloadOptions(lang) {
  const vi = lang !== "en";
  return [
    ...desktopRelease.formats.map((f) => ({
      id: f.id,
      os: f.os,
      recommended: f.recommended,
      filename: f.filename,
      label: vi ? f.labelVi : f.labelEn,
      hint: vi ? f.hintVi : f.hintEn,
      href: f.url,
      sha256: f.sha256,
    })),
    {
      id: "docker",
      os: "server",
      label: vi ? "Docker (VPS Linux)" : "Docker (Linux VPS)",
      hint: vi ? "Tự vận hành trên máy chủ" : "Self-host on your server",
      href: server?.compose ?? null,
    },
    {
      id: "hostinger",
      os: "server",
      label: vi ? "Triển khai trên Hostinger" : "Deploy on Hostinger",
      hint: "Docker Manager",
      href: server?.deploy ?? null,
    },
  ];
}

export const downloadsSectionCopy = {
  vi: {
    eyebrow: "Tải về miễn phí",
    title: `Tải VNBot ${desktopRelease.version} cho máy của bạn`,
    sub: "Chọn bộ cài phù hợp với hệ điều hành. Đã mở sẵn toàn bộ 22 mẫu bot tiếng Việt và dùng với tài khoản AI bạn đang có.",
    recommendedBadge: "Khuyên dùng",
    sha256Label: "SHA-256",
    sha256PendingLabel: "Xem mã băm trong SHA256SUMS.txt",
    sha256Heading: "Kiểm tra toàn vẹn SHA-256",
    sha256Note: `Bản phát hành ${desktopRelease.version} hiện chưa ký chứng chỉ số thương mại, nên hệ điều hành có thể hiện cảnh báo nguồn chưa xác minh. Luôn đối chiếu mã băm SHA-256 với tệp SHA256SUMS.txt chính thức trước khi chạy.`,
    sha256ListLabel: "Mở danh sách SHA256SUMS.txt",
    verifyCommands: [
      { os: "Windows (PowerShell)", cmd: `Get-FileHash .\\VNBot-${desktopRelease.version}.msi -Algorithm SHA256` },
      { os: "macOS (Terminal)", cmd: `shasum -a 256 ~/Downloads/VNBot-${desktopRelease.version}-universal.dmg` },
      { os: "Linux (Terminal)", cmd: `sha256sum VNBot-${desktopRelease.version}.AppImage vnbot_${desktopRelease.version}_amd64.deb` },
    ],
    unsignedTitle: "Hướng dẫn mở bộ cài trên Windows, macOS và Linux",
    unsignedItems: [
      {
        title: "Windows (SmartScreen)",
        text: "Khuyên dùng tệp .msi (cài cho riêng tài khoản hiện tại, không cần quyền Administrator). Nếu Windows SmartScreen hiện thông báo \"Windows protected your PC\", bấm \"More info\" (Thông tin thêm) rồi chọn \"Run anyway\" (Vẫn chạy).",
      },
      {
        title: "macOS (Gatekeeper)",
        text: "Mở tệp .dmg và kéo VNBot vào Applications. Nếu macOS báo nhà phát triển chưa xác minh, nhấp chuột phải (hoặc giữ Control + nhấp) vào VNBot.app → chọn Open, hoặc vào System Settings → Privacy & Security → chọn Open Anyway.",
      },
      {
        title: "Linux (.AppImage / .deb)",
        text: `Với .AppImage: chạy chmod +x VNBot-${desktopRelease.version}.AppImage && ./VNBot-${desktopRelease.version}.AppImage. Với Ubuntu/Debian (.deb): chạy sudo apt install ./vnbot_${desktopRelease.version}_amd64.deb.`,
      },
    ],
  },
  en: {
    eyebrow: "Free download",
    title: `Download VNBot ${desktopRelease.version} for your computer`,
    sub: "Choose the installer for your OS. All 22 Vietnamese bot templates are free out of the box using your existing AI account.",
    recommendedBadge: "Recommended",
    sha256Label: "SHA-256",
    sha256PendingLabel: "Published in SHA256SUMS.txt",
    sha256Heading: "Verify SHA-256 checksum",
    sha256Note: `Desktop ${desktopRelease.version} installers are early-access builds without commercial code-signing certificates, so your OS may show an unverified-publisher prompt. Always check the SHA-256 hash against SHA256SUMS.txt before running.`,
    sha256ListLabel: "Open SHA256SUMS.txt",
    verifyCommands: [
      { os: "Windows (PowerShell)", cmd: `Get-FileHash .\\VNBot-${desktopRelease.version}.msi -Algorithm SHA256` },
      { os: "macOS (Terminal)", cmd: `shasum -a 256 ~/Downloads/VNBot-${desktopRelease.version}-universal.dmg` },
      { os: "Linux (Terminal)", cmd: `sha256sum VNBot-${desktopRelease.version}.AppImage vnbot_${desktopRelease.version}_amd64.deb` },
    ],
    unsignedTitle: "How to open installers safely on Windows, macOS, and Linux",
    unsignedItems: [
      {
        title: "Windows (SmartScreen)",
        text: "Use the recommended .msi installer (per-user install, no Administrator privileges needed). If Windows SmartScreen shows \"Windows protected your PC\", click \"More info\" and then \"Run anyway\".",
      },
      {
        title: "macOS (Gatekeeper)",
        text: "Open the .dmg and drag VNBot into Applications. If macOS warns about an unidentified developer, right-click (or Control-click) VNBot.app → choose Open, or go to System Settings → Privacy & Security → Open Anyway.",
      },
      {
        title: "Linux (.AppImage / .deb)",
        text: `For .AppImage: run chmod +x VNBot-${desktopRelease.version}.AppImage && ./VNBot-${desktopRelease.version}.AppImage. For Ubuntu/Debian (.deb): run sudo apt install ./vnbot_${desktopRelease.version}_amd64.deb.`,
      },
    ],
  },
};

