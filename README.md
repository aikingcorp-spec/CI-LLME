<div align="center">

<img src="apps/desktop/assets/icon.png" alt="VNBot" width="96" height="96" />

# VNBot

**Trợ lý AI làm việc thật cho người Việt: có máy tính riêng, nhớ việc, tự chạy theo lịch.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![CI](https://github.com/aikingcorp-spec/VNBot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aikingcorp-spec/VNBot/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-0.6.1-brightgreen.svg)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)

[Tải về](https://vnbot.run) · [Hướng dẫn](https://vnbot.run/help) · [Kho bot](https://vnbot.run/kho-bot) · [Báo lỗi](https://github.com/aikingcorp-spec/VNBot/issues) · [English](#english)

</div>

---

VNBot giúp chủ shop, doanh nghiệp nhỏ và người làm việc một mình có những con bot làm việc thật: trả lời khách, đọc mail, làm báo cáo, nhắn Telegram, dùng máy tính thay mình. Giao diện tiếng Việt trước, có English.

Mã nguồn mở theo giấy phép GNU AGPL-3.0. Bạn có thể dùng bản cài sẵn, tự chạy trên máy chủ của mình bằng Docker, hoặc sửa và đóng góp.

## Tính năng

|                              |                                                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 🖥️ **Bot có máy tính riêng** | Tìm web, đọc và ghi tệp, mở trình duyệt, chạy lệnh trong máy của bot. Bạn xem màn hình và giành quyền điều khiển bất cứ lúc nào.               |
| 🔌 **Kết nối ứng dụng**      | Gmail, Google Sheets, Notion, Slack… qua Marketplace. Chủ máy dán key một lần, mọi người trên máy dùng chung và tự kết nối tài khoản của mình. |
| 🗣️ **Giọng nói**             | Nghe, chép chữ, đọc lại câu trả lời. Gọi thoại với bot và giao việc ngay trong cuộc gọi.                                                       |
| ⏰ **Việc tự động**          | Chạy theo lịch hoặc khi có thay đổi.                                                                                                           |
| 👥 **Space và mời người**    | Mời nhân viên vào đúng Space, mỗi người dùng tài khoản của chính mình.                                                                         |
| 🌐 **Kết nối từ xa**         | Mở app trên máy tính từ điện thoại hoặc máy khác. Một công tắc trong Cài đặt, mặc định tắt.                                                    |
| 🔐 **Dữ liệu của bạn**       | Chạy trên máy bạn hoặc máy chủ của bạn. Bạn tự chọn model AI (ChatGPT, Claude, Gemini, model chạy local…).                                     |

## Bắt đầu

### Cách 1: Cài app (khuyên dùng)

Tải bộ cài cho Windows, macOS hoặc Linux tại **[vnbot.run](https://vnbot.run)**, mở app, đăng nhập bằng email. Xem [hướng dẫn](https://vnbot.run/help) nếu cần.

### Cách 2: Tự chạy bằng Docker

Cần [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows bật WSL 2) và Git. Lần đầu build mất một lúc và cần khoảng 15–20 GB trống.

**1. Tải mã nguồn**

```bash
git clone https://github.com/aikingcorp-spec/VNBot.git vnbot
cd vnbot
cp .env.example .env
```

**2. Tạo các khóa bí mật.** Trên macOS/Linux:

```bash
for name in POSTGRES_PASSWORD POSTGRES_APP_PASSWORD BETTER_AUTH_SECRET ENCRYPTION_KEY SANDBOX_SUPERVISOR_TOKEN SCREEN_PROXY_SECRET; do
  sed -i.bak "s|^$name=.*|$name=$(openssl rand -hex 32)|" .env
done && rm -f .env.bak
```

Trên Windows (PowerShell):

```powershell
function New-Secret { "$([guid]::NewGuid().ToString('N'))$([guid]::NewGuid().ToString('N'))" }
$lines = Get-Content .env
foreach ($name in 'POSTGRES_PASSWORD','POSTGRES_APP_PASSWORD','BETTER_AUTH_SECRET','ENCRYPTION_KEY','SANDBOX_SUPERVISOR_TOKEN','SCREEN_PROXY_SECRET') {
  $lines = $lines -replace "^$name=.*", "$name=$(New-Secret)"
}
Set-Content .env $lines
```

Giữ file `.env` này cẩn thận. Đổi `ENCRYPTION_KEY` sau khi đã dùng sẽ làm mất các key đã lưu.

**3. Mail để nhận mã đăng nhập.** Mở `.env`, điền hai dòng. Ví dụ Gmail dùng [mật khẩu ứng dụng](https://myaccount.google.com/apppasswords); chữ `@` trong tên đăng nhập viết thành `%40`:

```
SMTP_URL=smtps://ten-ban%40gmail.com:mat-khau-ung-dung@smtp.gmail.com:465
EMAIL_FROM=VNBot <ten-ban@gmail.com>
```

**4. Chạy**

```bash
docker compose --env-file .env -f infra/compose/docker-compose.yml up -d --build
```

**5. Mở** [http://127.0.0.1:5173](http://127.0.0.1:5173), nhập email và mã nhận được trong mail. Sau đó vào Cài đặt để kết nối model AI.

Dừng: `docker compose --env-file .env -f infra/compose/docker-compose.yml down`. Thêm `-v` sẽ xóa luôn dữ liệu.

Muốn mở từ máy khác hoặc điện thoại thì cần thêm tunnel; trên chính máy này dùng `127.0.0.1` là đủ, kể cả micro cho cuộc gọi. Cấu hình nâng cao nằm trong [`docs/`](docs).

## Phát triển

Cần Node.js 24 (từ 24.15.0) và pnpm 12.

```bash
pnpm install
pnpm dev        # chạy API, worker và web ở chế độ phát triển
pnpm test       # unit test
pnpm checks     # kiểm tra quy ước của repo
pnpm format     # định dạng bằng Biome
```

### Cấu trúc repo

| Thư mục        | Nội dung                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `apps/api`     | Máy chủ API (Hono, oRPC, Better Auth)                                                                                   |
| `apps/worker`  | Tiến trình chạy bot, lịch và việc nền (Graphile Worker)                                                                 |
| `apps/web`     | Giao diện web, cũng là giao diện của app desktop (React, Vite)                                                          |
| `apps/desktop` | App desktop Windows, macOS, Linux (Electron)                                                                            |
| `apps/mobile`  | App điện thoại (Expo)                                                                                                   |
| `apps/www`     | Trang giới thiệu vnbot.run                                                                                              |
| `packages/*`   | Phần dùng chung: hợp đồng API, cơ sở dữ liệu (Prisma, PostgreSQL), xác thực, adapter cho model AI, máy tính và tích hợp |
| `infra/`       | Docker Compose, ảnh máy bot, cấu hình tự cài đặt                                                                        |

Quy ước code nằm trong [AGENTS.md](AGENTS.md) và [CONTRIBUTING.md](CONTRIBUTING.md).

## Đóng góp

Mọi đóng góp đều được hoan nghênh: báo lỗi, đề xuất, dịch, sửa tài liệu hay gửi pull request.

1. Mở [issue](https://github.com/aikingcorp-spec/VNBot/issues) để mô tả lỗi hoặc ý tưởng trước khi làm thay đổi lớn.
2. Fork repo, tạo nhánh, mỗi pull request chỉ làm một việc.
3. Chạy `pnpm test` và `pnpm checks` trước khi gửi. Mô tả PR theo mẫu What / Why / Changes / Tested.

Lỗi bảo mật xin **không** mở issue công khai; báo riêng theo [SECURITY.md](SECURITY.md).

## Nguồn gốc và giấy phép

VNBot được xây dựng trên [Rakazo](https://github.com/elie222/rakazo), dự án mã nguồn mở theo giấy phép Apache 2.0. Cảm ơn các tác giả Rakazo. VNBot bổ sung giao diện tiếng Việt, kho bot, bản desktop cài sẵn và các tính năng cho người dùng Việt Nam.

VNBot phát hành theo [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). Nói gọn: bạn được dùng, sửa và phân phối lại; nếu phân phối bản đã sửa, hoặc cho người khác dùng bản đã sửa qua mạng, bạn phải công khai mã nguồn của bản đó theo cùng giấy phép.

Phần mã lấy từ Rakazo vẫn giữ giấy phép Apache 2.0 gốc ([LICENSE-APACHE](LICENSE-APACHE)). Chi tiết ghi công ở [NOTICE](NOTICE).

---

## English

**VNBot** gives small businesses and solo workers AI teammates that do real work: answer customers, read email, build reports, message on Telegram, and use a computer on your behalf. Vietnamese-first UI, with English available.

- **Install the app** for Windows, macOS or Linux from [vnbot.run](https://vnbot.run), or **self-host** with Docker using the steps above.
- **Bring your own model**: ChatGPT, Claude, Gemini, local models and other compatible providers.
- **Develop**: Node.js 24 and pnpm 12, then `pnpm install && pnpm dev`. Conventions are in [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

VNBot is built on [Rakazo](https://github.com/elie222/rakazo) (Apache-2.0, see [LICENSE-APACHE](LICENSE-APACHE)). VNBot itself is released under the [GNU AGPL-3.0](LICENSE): if you distribute a modified version, or let others use one over a network, you must publish its source under the same license.
