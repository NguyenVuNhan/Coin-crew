# Spreadsheet import with review (Sổ chi tiêu): manual checklist

Seeded by `npm run seed:local -- --reset` (`scripts/seed-local.mjs`), once per signed-in user. Open **Sổ chi tiêu** → ⚙ settings → **"Nhập từ bảng tính"** (or `/inbox/import`; also linked from **Chờ xác nhận** when items are waiting) to test the full import flow (#119).

> **Note:** The checks below assume a fresh `npm run seed:local -- --reset`. Sample files live in [docs/manual-testing/samples/](./samples/).

---

## 1. Setup

- [ ] **Reset & seed.** Run `npm run seed:local -- --reset`.
- [ ] **Sign in & turn on Sổ chi tiêu.** Sign in on the local app and confirm **Sổ chi tiêu** is enabled (refresh once if needed so the bumped sync epoch downloads the fresh copy).
- [ ] **Verify seeded wallets & entries.** Expect `VCB (seed)` (`60.000.000₫`), `ACB (seed)` (`10.000.000₫`), `Infina (seed)` (`5.000.000₫`), `Tikop (seed)` (`25.000.000₫`), and `SSI (seed)` (`5.000.000₫`, investment), plus two November entries on `VCB (seed)`:
  - `2026-11-16 19:24` — `120.000₫` (`Thay nhớt`)
  - `2026-11-19 08:13` — `2.000.000₫` (`Chuyển khoản (đã ghi)`)

---

## 2. Gemini prompt (optional live-data check)

- [ ] **Open entry screen.** From **Chờ xác nhận**, tap **"Nhập từ bảng tính"**.
- [ ] **Copy prompt.** Expand **"Mẫu và câu lệnh cho Gemini"** and tap **"Sao chép câu lệnh"** (expect **"Đã sao chép câu lệnh"**).
- [ ] **Run in Gemini.** Paste into Gemini with Gmail enabled, let it save the sheet to Google Drive, and download as `.xlsx` (or copy rows to paste into the paste box).

---

## 3. Import the sample CSV (`gemini-sheet-sample.csv`)

- [ ] **Pick the sample file.** Tap **"Chọn tệp…"** (expect **"Tệp chỉ được đọc trên máy này, không lưu lại."**) and select [gemini-sheet-sample.csv](./samples/gemini-sheet-sample.csv). Because it matches the 12 template columns, it skips **"Chọn cột"** and goes straight to **"Kiểm tra trước khi lưu"**.
- [ ] **Check counts.** Without the two seeded duplicates, the 68-row file has **65** **"Mới"**, **3** **"Có thể trùng"** (two `500.000₫` wedding gifts on `2026-11-26` + one in-file pair), and **0** **"Không đọc được"**. With the seeded `120.000₫` (`Thay nhớt`) and `2.000.000₫` (`Chuyển khoản (đã ghi)`) rows present, expect the **"Có thể trùng"** count to increase (and the `2.000.000₫` row to flag as **"Khác loại · cần xem"** after sending).
- [ ] **Wallet suggestions & inline create.** Under **"Cần bạn chọn một lần · CoinCrew sẽ nhớ"**:
  - Expect `VCB 1111` to pre-suggest `VCB (seed)` (via `linked_bank_code = 'VCB'`) and `ACB 3333` to pre-suggest `ACB (seed)`.
  - For an unmapped wallet (e.g. `VCB 2222` or `ACB 4444`), open the picker and test **"Tạo ví “…”"** inline (or pick **"Để sau"** to test the card-review prompt in §5).
- [ ] **Create the `SSISCA` asset.** On **"Tài sản “SSISCA”"**, tap **"Tạo tài sản “SSISCA”"** → set **"Đơn vị"** (e.g. `ccq`) and **"Số chữ số thập phân"** (`1` or `2` for `25.3` units) → tap **"Dùng tài sản này"**.
- [ ] **Infina withdrawal destination.** On **"Rút từ Infina về ví… (6 dòng)"**, select `VCB (seed)`.
- [ ] **Allowance & pre-save note.** Confirm **"Hôm nay còn nhập được … dòng"** and **"Chưa có gì thay đổi số dư cho đến khi bạn xác nhận."** appear above **"Gửi … khoản vào hộp chờ"**.

---

## 4. Send + progress

- [ ] **Send to inbox.** Tap **"Gửi … khoản vào hộp chờ"**.
- [ ] **Progress bar.** Expect the **"{sent} / {total} khoản"** counter and progress bar (**"Có thể rời trang này; mở lại cùng tệp để gửi tiếp."**), ending on **Chờ xác nhận** filtered to this import.

---

## 5. Card review on phone (`375px`)

- [ ] **`Trong bảng tính` hint & assign-to-all.** On any item whose wallet or category was left **"Để sau"**, expect the **"Trong bảng tính: …"** hint. After assigning a wallet/category, expect **"Dùng … cho … khoản “…” khác?"** with **"Dùng cho tất cả"**.
- [ ] **`Khác loại` card.** Navigate to the `2026-11-19 08:13` `2.000.000₫` transfer (`VCB 1111 → ACB 3333`). Expect the **"Khác loại · cần xem"** pill and two stacked cards (**"Trong bảng tính"** vs **"Đã có trong sổ"** showing `Chuyển khoản (đã ghi)`), with three choices plus defer:
  - **"Dùng bản trong sheet"** (replaces the expense with the transfer; undo in §9 will restore the expense)
  - **"Giữ bản cũ"**
  - **"Khác, giữ cả hai"** (and **"Để sau"**)
- [ ] **Choose `"Dùng bản trong sheet"`.** Confirm the toast **"Đã dùng bản trong bảng tính"**.

---

## 6. List mode

- [ ] **Switch to list.** Tap **"Xem danh sách"**.
- [ ] **Import header.** Expect a single white header card showing **"Gemini"**, date range, **"{count} khoản · {duplicates} có thể trùng"**, **"nhãn #import #gemini"**, **"Xác nhận {count} khoản ổn"**, **"Bỏ qua {count} khoản trùng"**, and **"Hoàn tác nhập"**.
- [ ] **Batch actions.** Tap **"Xác nhận {count} khoản ổn"** to confirm all clean rows, and **"Bỏ qua {count} khoản trùng"** to dismiss the flagged duplicates (toast **"Đã bỏ qua {count} khoản trùng"**).

---

## 7. Re-import the same file

- [ ] **Import again.** Return to **"Nhập từ bảng tính"** and pick [gemini-sheet-sample.csv](./samples/gemini-sheet-sample.csv) a second time.
- [ ] **Exact-repeat detection.** On **"Kiểm tra trước khi lưu"**, expect **"Đã nhập trước đó · …"** and **0** new rows to send.

---

## 8. Messy bank export (`bank-export-sample.csv`)

- [ ] **Pick the messy CSV.** Select [bank-export-sample.csv](./samples/bank-export-sample.csv).
- [ ] **Mapping screen (`"Chọn cột"`).** Expect **"Hai cột tiền vào / tiền ra"** (`Ghi nợ` / `Ghi có`), **"Kiểu số"** `"1.245.000"`, **"Kiểu ngày"** `"dd/mm/yyyy"`, **"Nhận diện: số kiểu … · ngày …"**, and **"Xem trước 5 dòng đầu"** (e.g. `1.245.000₫`, `126.547₫`). Tap **"Tiếp tục"**.
- [ ] **3 unreadable rows with reasons.** On **"Kiểm tra trước khi lưu"**, expect **3** **"Không đọc được"** under **"Các dòng không đọc được"** (with **"Sao chép các dòng lỗi"**):
  - `31/11/2026` → **"Ngày không đọc được: 31/11/2026"**
  - Empty amounts → **"Thiếu số tiền"**
  - `abc` → **"Số tiền không đọc được: abc"**
- [ ] **Changed reference.** The file's `1.70762E+10` row shows a note under the counts: **"Mã tham chiếu bị Excel đổi · 1"**, with what that means and how to avoid it. The row can still be sent. Send it, then choose the same file again: the note is gone, because the row is already imported.

---

## 9. Undo the import

- [ ] **Open undo sheet.** From the import header in **Chờ xác nhận** (or **"Các lần nhập trước"** on **"Nhập từ bảng tính"**), tap **"Hoàn tác nhập"**.
- [ ] **Verify counts & notes.** Expect **"Hoàn tác lần nhập này?"** with exact counts (**"Xóa … giao dịch đã xác nhận (kể cả đã sửa)"**, **"{count} khoản đang chờ"**), **"Số dư các ví trở lại như trước khi nhập"**, and **"Khôi phục 1 giao dịch đã bị thay thế"** (for `Chuyển khoản (đã ghi)`).
- [ ] **Confirm undo.** Tap **"Hoàn tác … khoản"** (expect **"Đã hoàn tác … khoản"**). Verify wallet balances return to their seeded values (`VCB (seed)` back to `60.000.000₫` minus the two seeded expenses) and `Chuyển khoản (đã ghi)` is restored.

---

## 10. Personal switch off

- [ ] **Turn off Sổ chi tiêu.** In **Cài đặt**, disable **Sổ chi tiêu**.
- [ ] **No entry point.** Confirm **"Nhập từ bảng tính"** is hidden and `/transactions/import` (or any import route) is not reachable.

---

## 11. Zalo Mini App

- [ ] **File picker in Mini App.** Open the Zalo Mini App build, go to **Chờ xác nhận** → **"Nhập từ bảng tính"**, tap **"Chọn tệp…"**, and verify the platform file picker opens and reads `.csv` / `.xlsx` locally.
