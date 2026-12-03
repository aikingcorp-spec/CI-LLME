# Phát hành một Bộ bot

1. Mở `packages/core/src/bots/catalog.vi.json`. Trong `collections`, đặt mã ổn định và tên Bộ bot, liệt kê mã các Mẫu bot trong `templates`. Nếu nhiều mẫu dùng chung một skill, khai báo skill một lần trong `skillPacks` rồi thêm mã gói vào Bộ bot. Nội dung trong gói dùng chung là công khai.
2. Thêm Mẫu bot vào `templates`. Ghi một câu cho biết bot làm được gì, hai hoặc ba `firstTasks` có thể gửi ngay và một `sampleResult` viết sẵn. Dùng `learn` cho liên kết HTTPS tới bài học nếu có. Mẫu thử dùng mã bắt đầu bằng `demo-`, tên có nhãn “Mẫu” và `demo: true`. Đặt cờ cho cả Bộ bot và gói skill dùng chung.
3. Với bản cơ bản, đặt `access: "free"` và viết lời dặn, nội dung skill, lịch chạy. Ở từng skill và lịch chạy, ghi “Cần có” vào `requires`. Dùng mã trong `packages/core/src/bots/catalog-dependencies.json`; nếu không cần gì, ghi `{}`. Lịch có thể gọi skill của mẫu hoặc của gói dùng chung bằng đúng tên sau dấu @.
4. Với phần chuyên sâu, đặt `access: {"plans":["standard","pro"]}` cho Starter và Team, chỉ tới mã mẫu miễn phí cùng bộ bằng `basicEdition`. Phần công khai chỉ ghi mô tả và yêu cầu. Lưu lời dặn, thân skill và lịch chạy trong tệp JSON riêng ngoài repo và bộ cài. Đặt VNBOT_PRIVATE_CATALOG_FILE tới tệp này ở máy chủ và khi chạy kiểm phát hành. Tệp docs/examples/kho-bot/demo-content.json chỉ chứa dữ liệu giả để thử.
5. Khi cập nhật, giữ nguyên mã, tăng `version` và thêm ghi chú vào `changelog` với khoá là phiên bản mới. Giữ các ghi chú cũ. Nếu sửa gói skill dùng chung, tăng phiên bản gói và các Mẫu bot dùng gói đó. Tăng phiên bản Bộ bot và ghi rõ trong changelog của bộ khi phát hành đợt mới.
6. Chạy `pnpm catalog:check` từ thư mục gốc. Sửa lỗi được báo trước khi gửi bản phát hành. Dùng `COMMERCE_DEMO=1` khi tạo trang Kho bot ở staging **và** khi chạy API staging. Trỏ `VNBOT_BOT_CATALOG_URL` tới catalog staging đó. Production để trống biến demo khi tạo trang và khi chạy API.

## Ví dụ với Bộ bot Văn phòng

Chạy hai lệnh sau trên cây mã đã cài dependencies:

```sh
pnpm catalog:check docs/examples/kho-bot/demo-v1.json
pnpm catalog:check
```

Bản đầu của `demo-lich-thu` ghép thư Gmail với cuộc hẹn trên Lịch. Ở bản 2, skill “Lich thu” tìm cả việc đến hạn giữa buổi họp. So sánh phần `body` và ghi chú `changelog["2"]` trong catalog hiện tại. Để thử cập nhật trên staging, lần lượt dùng tệp ví dụ rồi catalog hiện tại ở cùng địa chỉ catalog; chờ bộ nhớ đệm API hết hạn (một phút). Lịch “Trước giờ làm” được cài ở trạng thái tắt. API kiểm quyền nhận bản mới theo gói đang hoạt động và Quà của Organization.

## Bàn giao cho Landing và app · 080-07, 23, 08, 09

**Nguồn cho card và modal** là `GET /kho-bot/packages.json`. Contract TypeScript nằm ở `packages/contracts/src/bots/template-catalog.ts`, kiểu `PublicCatalogPackages`, hàm `publicCatalogPackages`. Handler tại `apps/www/src/pages/kho-bot/packages.json.ts`. Feed trả `{ version: 1, collections, templates }`. Catalog sản phẩm hiện hành phát hành sẵn **22 Mẫu bot tiếng Việt miễn phí** (4 mẫu nền + 18 mẫu vai trò trong 6 Bộ bot, `demo: false`, `access: "free"`). Các Mẫu bot thương mại hoặc nội dung đặc quyền do AIKING tự huấn luyện được tách riêng qua `VNBOT_PRIVATE_CATALOG_FILE`, và các mục thử nghiệm `demo: true` chỉ xuất hiện khi bật `COMMERCE_DEMO=1` trên môi trường staging/dev.

| Chỗ Landing dùng           | Trường của từng Mẫu bot                                                                                                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thẻ, lọc theo nghề         | `id, name, summary, category, demo, avatar`. Dùng `avatar.imagePath` trên origin website. App dùng cùng hình dạng và màu qua `avatarSet, color`.                                                      |
| Bộ bot                     | Nối `collectionIds` với `collections[].id`. Mỗi bộ có tên, phiên bản và danh sách mã mẫu.                                                                                                             |
| Tổng quan                  | `publisher, description, version, firstTasks, sampleResult`.                                                                                                                                          |
| Thiết lập                  | `setup[]` là việc người dùng chuẩn bị. `setupKnowledge[]` gồm tiêu đề và nội dung kiến thức nghề nghiệp do AIKING soạn, cũng là tài liệu nhập vào riêng bot.                                          |
| Kỹ năng, lịch              | `skills[]` có tên, mô tả và `requires`; đã gồm kỹ năng chung của Bộ bot. `routines[]` có tên, mô tả, `paused`, `requires` và biểu thức lịch khi công khai. Lấy số đếm từ độ dài mỗi mảng.             |
| Kết nối                    | `integrations[]` là mã ứng dụng. `requires` trên từng năng lực cho biết ứng dụng, khả năng model, plugin hoặc loại Máy bot liên quan. Trạng thái kết nối thật thuộc Space trong app.                  |
| Quyền, chia sẻ và Thêm bot | `access, accessLabel, basicEdition?` mô tả quyền của mẫu. Landing xử lý `detailPath` trên origin website. Mở `addPath` trên origin app tương ứng môi trường; đường dẫn có dạng `/app?templates=<id>`. |

Mục rỗng có thể ẩn. Các feed tĩnh lấy từ cùng catalog đã kiểm schema. Feed modal chỉ chiếu trường hiển thị được duyệt. `GET /kho-bot/catalog.json` chiếu về schema v1 (`LegacyTemplateCatalogSchema`) để client đời cũ tiếp tục nhập được. App mới lấy bản phát hành có Bộ bot và thiết lập từ `GET /kho-bot/catalog-v2.json`; server vẫn đọc được cả v1 và v2. Đặt `VNBOT_BOT_CATALOG_URL` đúng feed phát hành ở staging.

Sau đăng nhập và onboarding, app mở màn xác nhận đúng mã đã chọn. Người dùng chọn **Tạo bot** để nhập, hoặc **Mở** khi đã có bot. RPC `bots/templates` trả `collectionNames, firstTasks, requirements, installedVersion, releaseNote, setup, setupKnowledge` khi có dữ liệu. Quyền cài và quyền cập nhật được kiểm lại tại RPC ghi. Lịch mới ở trạng thái tắt.

Quà thuộc một Organization và một mã Mẫu bot. Lệnh quản trị `catalog gift <organization-id> <template-id> <owns|no-ownership> <none|while-plan|forever|YYYY-MM-DD>` đặt riêng quyền sở hữu và cập nhật. Ngày hết quyền tính lúc 00:00 UTC. Trước khi thử cần migration `20270101000009_catalog_content_gifts`.

### Nguồn tham khảo và quyền sử dụng

18 vai trò tiếng Việt trong 6 Bộ bot hiện hành (bên cạnh 4 mẫu nền = 22 Mẫu bot miễn phí) do VNBot tự soạn lại toàn bộ lời dặn, kỹ năng, lịch chạy và kiến thức nghiệp vụ cho thị trường Việt Nam. Các ảnh dùng registry linh vật sẵn có của VNBot.

- Grok Bot Marketplace được dùng để đối chiếu cách khám phá và thêm nhân viên AI. Chưa xác định được giấy phép tái phân phối nội dung của từng bot. [Grok Marketplace](https://grok.com/marketplace)
- LobeChat Agent Market được đối chiếu về cách tổ chức vai trò. Repo công bố giấy phép MIT. [Kho tác giả](https://github.com/lobehub/lobe-chat-agents) · [Giấy phép](https://github.com/lobehub/lobe-chat-agents/blob/main/LICENSE)
- ClawHub được đối chiếu về cách mô tả và đóng phiên bản kỹ năng. Tài liệu định dạng quy định MIT-0 cho kỹ năng công bố trên kho. [Định dạng kỹ năng](https://github.com/openclaw/clawhub/blob/main/docs/skill-format.md)
- Dify Marketplace được đối chiếu về mô tả gói và phụ thuộc. Giấy phép dự án Dify dựa trên Apache 2.0 với điều kiện bổ sung; giấy phép đó không xác nhận quyền tái sử dụng của từng gói trên chợ. [Marketplace](https://marketplace.dify.ai/) · [Giấy phép dự án](https://github.com/langgenius/dify/blob/main/LICENSE)

## Bàn giao backend gói kỹ năng · 080-01 đến 06

| Hành động               | Giao diện tích hợp                                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mở một Mẫu bot          | Dùng `/app?templates=<id>`. `bots/templates` trả phiên bản, bot đã cài và các kỹ năng có bản riêng. Feed công khai tiếp tục dùng contract ở trên. Dùng tên hiển thị của catalog cho người đọc. Khóa import, tên trong lời gọi kỹ năng và tham chiếu trong lịch vẫn dùng tên kỹ thuật. |
| Tạo bản riêng           | `bots/copyOfficialSkill({botId, name})` trả `skillId`. Lượt chạy bình thường ưu tiên bản riêng gắn bot, sau đó tới bản chính thức. Người đang trò chuyện có thể chọn kỹ năng cá nhân bằng dấu gạch chéo.                                                                              |
| Cập nhật bot            | `bots/updateFromTemplate({botId, templateId, version, instructions})`. Giá trị `keep` giữ lời dặn hiện tại, `replace` lưu lịch sử rồi thay lời dặn. Khi bỏ trống, API dùng `keep`. Bản cập nhật và phiên bản đã cài ghi trong cùng giao dịch.                                         |
| Kiểm tra trước khi chạy | Gói đã cài lưu điều kiện cho từng kỹ năng và từng lịch. Lượt gọi đích danh kỹ năng kiểm điều kiện trước khi mở model. Lịch thiếu điều kiện giữ thời điểm chạy kế tiếp và báo một lần trong chat bot cho cùng tập điều kiện thiếu.                                                     |
| Chia sẻ qua file        | `botShares/exportFile` xuất `vnbot.bot` với snapshot v2. `botShares/previewFile({file})` xem trước theo quyền của Organization nhận. `botShares/importFile({file, importKey})` xác minh lại trước khi tạo bot. File v1 vẫn đọc được.                                                  |
| Chia sẻ qua link        | `botShares/preview({token})` và `botShares/import({token})` dùng cùng bộ xác minh với file. Các mục còn thiếu ở `items[].needs`. Bản sửa dựa trên gói đặc quyền chỉ được chép vào bot của người nhận đủ quyền.                                                                        |
| Đối chiếu plugin        | Tham chiếu mang tên, phiên bản và mã băm nguồn. Khi người nhận đã cài đúng plugin trong phạm vi Space, bot liên kết với kỹ năng của bản cài đó. Khi thiếu, màn xem trước hiện tên plugin cần cài.                                                                                     |

Contract file và link ở `packages/contracts/src/bots/bot-share.ts`. Dữ liệu gói đã cài và khai báo điều kiện ở `packages/contracts/src/bots/template-catalog.ts`. Kiểm chứng bằng ba Organization, qua RPC thật và PostgreSQL trong `packages/testkit/src/product/bot-shares.postgres.test.ts`. Hai hành trình trình duyệt ở `apps/web/e2e/bots/bot-templates.spec.ts`.
