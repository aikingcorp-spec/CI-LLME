# Zalo zca

**Thử nghiệm cộng đồng (không chính thức) · Chỉ chạy trên Máy của bạn / Self-host**

Cầu nối dùng `zca-js` có thể gây mất phiên đăng nhập hoặc khiến tài khoản Zalo bị hạn chế. Dùng tài khoản thử và kiểm tra điều khoản của Zalo trước khi kết nối. Giữ dữ liệu đăng nhập trong cấu hình riêng của cầu nối. Tuyệt đối tránh chạy trên VNBot Cloud dùng chung.

## Nối qua MCP

1. Vận hành một cầu nối tương thích MCP Streamable HTTP cạnh tiến trình VNBot. Bind cầu nối vào loopback. Bắt đầu bằng các thao tác chỉ đọc và dữ liệu giả.
2. Bật `VNBOT_ALLOW_LOCAL_ADDONS=true` và `MCP_ALLOW_PRIVATE_ENDPOINT=true` cho API self-host. Cấu hình `MCP_ALLOW_PRIVATE_ENDPOINT=true` trên worker chạy công cụ. Nếu VNBot chạy trong container thì địa chỉ loopback phải tới được cầu nối từ các tiến trình đó.
3. Đặt [mcp.json](mcp.json) cạnh [plugin.json](plugin.json) trong repo nguồn. Mẫu dùng `http://127.0.0.1:8787/mcp`. Đổi cổng nếu cầu nối dùng một cổng khác.
4. Ghim SHA vừa phát hành trong danh mục. Trong **Tích hợp → Plugins**, mở chi tiết, xem địa chỉ MCP rồi cài. Dùng cài đặt MCP để thêm thông tin xác thực nếu cầu nối yêu cầu. Giữ token và cookie bên ngoài manifest.

## Nối sự kiện vào bot

Cầu nối có thể gửi sự kiện đã lọc tới webhook riêng của bot, dùng token riêng và chỉ gửi dữ liệu mà lịch chạy cần. Xem [hướng dẫn webhook và danh mục AIKING](../../../plugins-aiking.md).
