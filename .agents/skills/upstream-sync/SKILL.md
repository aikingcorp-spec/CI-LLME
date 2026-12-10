---
name: upstream-sync
description: Lấy thay đổi từ upstream Rakazo vào VNBot từng commit một, có ghi sổ. Gồm phân loại, chủ chọn, cherry-pick, review hai trục và kiểm tình huống. Dùng khi muốn xem upstream có gì mới, khi muốn lấy một bản sửa của Rakazo, hoặc khi dời mốc upstream.
---

# Kéo upstream

VNBot không có lịch sử git chung với Rakazo. Vì vậy repo dùng hai thứ để biết đã lấy gì:

- **Sổ** `docs/upstream/ledger.tsv`: ghi **mốc** (dòng `base`, là commit Rakazo mà VNBot dựng lên) và mọi quyết định không lấy nguyên một commit.
- **Trailer** `(cherry picked from commit …)` do `git cherry-pick -x` để lại: mỗi commit mang trailer này được tính là đã lấy.

Nguyên tắc chung: **VNBot thắng**. Lấy logic upstream, giữ màn hình, câu chữ và hành vi VNBot đang có. Không để chữ "rakazo" lọt ra chỗ người dùng thấy.

## 1. Phân loại

```sh
node scripts/upstream/triage.mjs        # thêm --no-fetch nếu vừa fetch
```

Script fetch upstream vào `refs/upstream/*`, rồi thử từng commit kể từ mốc lên HEAD trong một index tạm. Nó không đụng tới cây làm việc. Kết quả nằm ở `.tmp/upstream/triage-<ngày>.tsv`, mỗi commit một dòng: bản phát hành upstream, PR, `status`, có migration không, vùng code, số file VNBot đã sửa mà commit chạm tới, và file xung đột.

Ý nghĩa của `status`:

| status | Nghĩa |
|---|---|
| `clean` | Commit áp thẳng vào HEAD. |
| `clean-3way` | Commit áp được nhờ gộp ba chiều. |
| `already` | Thay đổi đã có trong HEAD. |
| `conflict` | Commit không áp được khi đứng một mình. |
| `taken` / `skipped` / … | Đã có quyết định từ trước. |

`status` chấm từng commit riêng lẻ trên HEAD. Một `conflict` thường chỉ nghĩa là commit cần một commit upstream khác đi trước.

**Xong khi** có file TSV hôm nay và đã in phần tóm tắt.

## 2. Chọn

Chủ chọn **phạm vi** trước: một bản phát hành, một vùng (`adapters`, `desktop`, migration…), hoặc một nhóm như "sửa lỗi kẹt máy". Không đọc cả nghìn dòng một lượt.

Với mỗi dòng trong phạm vi:

1. Đọc PR upstream: `gh pr view <pr> --repo elie222/rakazo --json title,body`.
2. Với commit `conflict`, tìm **chuỗi** commit phải đi trước nó: `git log --oneline <mốc>..refs/upstream/main -- <file xung đột>`.
3. Xếp vào một trong bốn quyết định:
   - **lấy** (`taken`): sửa lỗi bảo mật, mất dữ liệu, kẹt hoặc treo, sai tiền, hoặc sửa code mà VNBot đang chạy.
   - **lấy có sửa** (`adapted`): cần đổi logic upstream cho hợp VNBot, ví dụ vì màn hình VNBot khác hoặc vì quyết định trong S00.
   - **bỏ** (`skipped`): chỉ đụng `apps/www`, chỉ dành cho bản hosted của Rakazo, là workflow CI hay phát hành mà VNBot đã tắt, hoặc thay màn hình VNBot đã có.
   - **để sau** (`deferred`): tính năng mới cần chủ quyết, migration kéo theo chuỗi dài, hoặc phụ thuộc một commit chưa lấy.

Trình chủ một bảng tiếng Việt dễ đọc. Mỗi dòng gồm: PR; người dùng được gì, nói bằng một câu; quyết định; lý do; chuỗi phụ thuộc; có migration không. Rồi **dừng lại chờ chủ đồng ý**.

**Xong khi** mọi dòng trong phạm vi đều có quyết định kèm lý do, và chủ đã đồng ý danh sách lấy. Sau đó ghi các dòng `skipped`, `deferred` và `adapted` vào sổ, kèm ghi chú vì sao.

## 3. Lấy từng cái

Mỗi mục (hoặc mỗi chuỗi) đi trên một nhánh riêng, tách từ `main`:

```sh
git switch -c upstream/<pr>-<tên-ngắn> main
git cherry-pick -x <commit…>             # theo đúng thứ tự upstream
```

- **Khi xung đột:** giữ hành vi VNBot trong code VNBot đã sửa, lấy logic upstream ở phần còn lại. Nếu phải đổi logic upstream thì mục đó thành `adapted`. Khi đó ghi trong commit message chỗ nào khác và vì sao, rồi thêm một dòng vào sổ.
- **Migration:** giữ nguyên tên thư mục và thứ tự của upstream. Kiểm tra migration chạy được với code bản trước, theo `AGENTS.md`.
- **Lấy file từ commit khác:** dùng `git show <commit>:<file>`. Không bao giờ dùng `git checkout <commit> -- .`.
- **Kiểm:**
  - test của các gói bị chạm;
  - typecheck các gói đó;
  - `pnpm checks`.

  Với mục `adapted`, chứng minh test mới **đỏ** trên code cũ.

**Xong khi**:

- mọi commit đã cherry-pick đều mang trailer `-x`;
- các lệnh kiểm ở trên đã chạy và xanh, kết quả ghi vào báo cáo;
- chạy lại `triage.mjs --no-fetch` thì mục đó hiện `taken`.

## 4. Review

Chạy skill `code-review` với mốc so sánh là `main`.

- **Spec** là ba thứ: PR upstream (tiêu đề và mô tả), quyết định trong sổ, và nguyên tắc VNBot thắng. Trục Spec hỏi: commit có làm đúng điều PR upstream hứa không, có kéo theo gì ngoài phạm vi không, và có làm mất hành vi VNBot nào không.
- **Standards** là `AGENTS.md` và `CONTRIBUTING.md`.

Khi mục đó chạm vào cách người dùng thấy hoặc làm, hoặc chạm một góc ★ (tiền, dữ liệu và quyền, đăng nhập), chạy thêm skill `verification-vnbot`.

**Xong khi** đã có báo cáo của cả hai trục. Mỗi phát hiện hoặc đã sửa, hoặc đã được chủ chấp nhận và ghi lại.

## 5. Bàn giao

- Mỗi mục hoặc chuỗi là một PR vào `main`. Tiêu đề giữ tiêu đề upstream và thêm `(upstream #<pr>)`. Mô tả theo skill `pr`, nêu rõ là `taken` hay `adapted`.
- Chỉ push và mở PR khi chủ đồng ý. Chủ là người merge.

## Dời mốc

Mốc chỉ đổi khi chủ chọn cập nhật lớn, tức merge cả một bản phát hành upstream. Khi đó, sau khi merge xong:

1. Thêm dòng `base` mới vào sổ.
2. Xoá các dòng có commit nằm trước mốc mới.
