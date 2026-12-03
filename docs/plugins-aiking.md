# Plugins bên ngoài VNBot

Mở **Tích hợp → Plugins** để xem nguồn AIKING, plugin cộng đồng, plugin thử nghiệm và các plugin đã cài. Liên hệ qua [trợ giúp VNBot](https://vnbot.run/help/) để đề xuất plugin cho AIKING.

## Danh mục AIKING

Đặt `VNBOT_PLUGIN_REGISTRY_URL` trên API thành URL HTTPS của một tệp JSON công khai. API tải có giới hạn kích thước và kiểm tra địa chỉ đích để ngăn SSRF. Khi chưa cấu hình hoặc khi nguồn AIKING không truy cập được, các nguồn cộng đồng vẫn có thể tải độc lập.

Danh mục chấp nhận mảng hoặc đối tượng chứa mảng `plugins`. Mỗi bản ghi có `name` và `source` là URL repo GitHub, có thể kèm `#thư-mục`. Dùng `sha` dài 40 ký tự để ghim bản phát hành và `version` để hiển thị số phiên bản. Nếu thiếu SHA và URL không có ref, `version` được dùng làm Git ref. Có thể thêm `displayName`, `description`, `category`, `logo` và `homepage` HTTPS, cùng `hasConnector` và `skillCount` cho phần mô tả. `runtime` hoặc `runtimes` nhận `cloud`, `desktop` và `self-host`. Dùng `official` để đánh dấu bản AIKING, dùng `experimental` hoặc `localOnly` cho add-on giới hạn triển khai.

Tham khảo [registry.json](examples/vnbot-plugins/registry.json). Repo và SHA trong tệp đều là ví dụ giữ chỗ. API xác minh nội dung Git ở bước xem trước. Khi cài, API đọc lại commit đã ghim và đối chiếu digest người dùng xác nhận.

## Cập nhật tại chỗ

Mở một plugin **Đã cài**, chọn **Kiểm tra cập nhật**, xem bản mới rồi chọn **Cập nhật**. API đối chiếu commit và digest mới với bản cài. Plugin AIKING dùng bản ghim từ danh mục. Nguồn nhập trực tiếp dùng ref đã chọn hoặc nhánh mặc định. Plugin, kỹ năng và cấu hình MCP cập nhật trong một giao dịch.

Máy chủ MCP hiện có giữ nguyên bản ghi, thông tin xác thực, phiên OAuth và liên kết với bot. Cập nhật tự động cần giữ nguyên tên của từng máy chủ MCP, giao thức và origin gồm scheme, host, port. Nếu một trong các giá trị đó đổi, hãy cấu hình kết nối mới và cấp quyền riêng cho nó. Headers đã lưu tiếp tục dùng giá trị hiện tại. Nếu nội dung đổi sau khi xem trước hoặc có chỉnh sửa đồng thời, hãy kiểm tra lại.

## Gửi sự kiện đến webhook của bot

1. Bật trigger webhook trên một lịch chạy đang hoạt động của chủ bot. Tạo webhook secret cho bot trong VNBot và giữ secret trong kho bí mật của add-on.
2. Gửi JSON tối đa 64 KiB tới `POST /api/v1/bots/:botId/webhook` trên địa chỉ VNBot mà add-on truy cập được. Header `Authorization: Bearer <bot-webhook-secret>` xác thực riêng bot đó. Dùng một `Idempotency-Key` ổn định khi gửi lại cùng sự kiện.
3. Nếu không có lịch chạy đang bật trigger, API trả `ok: true, ignored: true`. Chỉ đưa trường cần thiết vào JSON, vì dữ liệu webhook được chuyển tới lịch chạy dưới dạng dữ liệu bên ngoài.

```bash
curl --request POST 'http://127.0.0.1:3100/api/v1/bots/BOT_ID/webhook' \
  --header "Authorization: Bearer ${BOT_WEBHOOK_SECRET}" \
  --header 'Content-Type: application/json' \
  --header 'Idempotency-Key: example-delivery-1' \
  --data '{"type":"example.received","id":"demo-1"}'
```

## Add-on thử nghiệm trên máy

**Thử nghiệm cộng đồng (không chính thức) · Chỉ chạy trên Máy của bạn / Self-host**

Add-on thử nghiệm cần hai cờ `VNBOT_ALLOW_LOCAL_ADDONS=true` và `MCP_ALLOW_PRIVATE_ENDPOINT=true` trên API. Đưa các biến vào môi trường của tiến trình API theo cơ chế triển khai hiện có. Worker cần chính sách endpoint tương ứng nếu thực thi công cụ MCP. Để các cờ này tắt trên VNBot Cloud dùng chung. Add-on tự chạy tiến trình cầu nối và VNBot dùng MCP qua HTTP(S) hoặc nhận sự kiện ở webhook của bot. Xem [scaffold Zalo zca](examples/vnbot-plugins/zalo-zca/README.md) để biết cách cấu hình và rủi ro đối với tài khoản Zalo.

Khai báo cờ thử nghiệm và danh sách runtime trong cả danh mục và `plugin.json`. Nhờ đó API áp dụng giới hạn ngay cả khi người dùng dán URL repo lúc danh mục đang ngoại tuyến.
