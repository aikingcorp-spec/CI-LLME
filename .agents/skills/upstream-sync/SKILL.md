---
name: upstream-sync
description: Chọn và kiểm chứng thay đổi từ Rakazo cho VNBot theo phạm vi đã chốt.
---

# Đồng bộ upstream

## Chốt đúng hai đầu

- Xem `git status -sb`, `git worktree list`, `git remote -v` và các PR đang mở. Không đưa URL chứa thông tin đăng nhập vào báo cáo. Xác nhận remote đích là VNBot trước khi tạo nhánh hay push. Có checkout dùng Rakazo làm origin.
- Fetch nhánh đích. Dùng SHA từ remote VNBot đã kiểm tra làm mốc so sánh. Giữ nguyên công việc dở của phiên khác. Tra `docs/upstream/ledger.tsv` và các nhánh chưa nhập để tránh làm trùng.
- Ưu tiên bản phát hành ổn định. Xét riêng các sửa lỗi sau tag. Ví dụ rà thay đổi trong một bản phát hành từ thư mục gốc

```sh
node scripts/upstream/triage.mjs --from refs/upstream/tags/v0.25.0 --to refs/upstream/tags/v0.26.0
```

Lệnh fetch vào `refs/upstream/*`. Dùng `--no-fetch` để lặp trên cùng bộ ref. Bỏ `--from` để rà từ dòng base mới nhất. Bỏ `--to` để rà đến upstream main. Khoảng tính sau mốc đầu đến hết mốc cuối theo first parent. Kết quả trong `.tmp/upstream/` ghi ba mã commit (VNBot, đầu và cuối) cùng mã băm nội dung. Nếu tag hoặc quyết định thay đổi kết quả, báo cáo cũ vẫn còn. Ghi ba mốc vào PR.

## Chọn theo hành vi

- Đọc diff, test và chuỗi phụ thuộc. Xem cả migration, khóa phiên bản, quyền, dữ liệu và chi phí. `clean` hoặc `clean-3way` chỉ cho biết Git áp được. Với `conflict`, xem lịch sử file để tìm thay đổi cần đi trước. Với `already`, kiểm lại hành vi.
- Chọn một tình huống khách gặp và nêu kết quả mong đợi. Thực hiện trong phạm vi đã duyệt. Chỉ hỏi chủ sản phẩm khi còn mâu thuẫn có ảnh hưởng đến khách, kèm đề xuất và hệ quả.
- Trên nhánh sạch của VNBot, dùng `git cherry-pick -x <sha>` theo thứ tự phụ thuộc. Giữ nhận diện, quyền, tương thích dữ liệu và thông báo giấy phép. Khi phải chỉnh, giới hạn khác biệt ở chỗ nối với VNBot. Ghi lý do và một dòng `Upstream-adapted: <sha đủ 40 ký tự>` cho mỗi thay đổi đã điều chỉnh. Giữ các dòng này nếu squash.
- Ghi quyết định hoãn hoặc bỏ cùng lý do và điều kiện xét lại vào sổ. Chỉ dời base sau khi đã nhập và kiểm đầy đủ cả mốc. Không đánh dấu một bản phát hành đã nhập chỉ vì lấy một số bản sửa.

## Kiểm và bàn giao

Trước khi kiểm workspace trên Linux, kiểm tra `python3 -I -V` cho các bài dò tác vụ nền và dung lượng ổ tạm. Khi ổ tạm nhỏ hơn mức dự phòng của workspace, đặt `TMPDIR` cho riêng lượt kiểm trên ổ đủ chỗ rồi dọn thư mục thử. Giữ nguyên mức dự phòng và bài thử thiếu dung lượng.

Tái hiện lỗi trước khi sửa. Chạy tuần tự test liên quan, lệnh check của gói và `pnpm checks`. Rà diff theo mục tiêu người dùng và quy ước repo. Dùng CI hiện có, sau đó kiểm độc lập bằng verification-vnbot trên môi trường cô lập. Kiểm cả quyền sai, trạng thái cũ và đường phục hồi nếu liên quan. Ghi bằng chứng, khác biệt và giới hạn vào ticket hoặc PR. Chỉ push theo quyền đã được giao. Không tự merge hoặc triển khai.
