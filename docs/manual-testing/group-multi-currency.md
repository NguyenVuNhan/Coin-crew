# Group multi-currency: manual checklist

Seeded by `npm run seed:local` (`scripts/seed-local.mjs`), once per signed-in user (`<o>` = first 8 alphanumerics of your `users.id`). Open **Thượng Hải** (`/t/seed-<o>-shanghai`) or its guest link (`/j/seed-<o>-mc-g`).

> **Note:** The checks below assume a fresh `npm run seed:local -- --reset`.

---

## 1. Settings switch (on / off)

- [ ] **Open Settings.** In **Thượng Hải** → **Cài đặt**, find **"Nhiều loại tiền"** (`"Cho phép nhập chi tiêu bằng ngoại tệ. Mọi khoản vẫn được tính và thanh toán bằng VND."`), switched **ON**.
- [ ] **Turn OFF.** Toggle **"Nhiều loại tiền"** off. Expect hint: `"Đã tắt. Các khoản ngoại tệ đã nhập vẫn được giữ nguyên."` and activity line `"{actor} đã tắt nhiều loại tiền"`.
- [ ] **Existing foreign expenses stay editable.** Open **Lẩu Trùng Khánh** → edit its note or amount in `CNY` and save — succeeds. Try adding a **new** expense: currency picker is hidden / foreign currency entry is blocked.
- [ ] **Turn ON.** Toggle **"Nhiều loại tiền"** back on (activity shows `"{actor} đã bật nhiều loại tiền"`).

---

## 2. Add a CNY expense via unit rate

- [ ] **Open currency picker.** Tap **Thêm chi tiêu** → tap the currency pill (`Chọn tiền tệ (CNY)` / `VND`). Expect **"Chọn tiền tệ"** with **"Đã dùng trong nhóm"** at the top (`CNY`, `JPY`).
- [ ] **Select CNY & enter unit rate.** Tap `CNY` → advances to **"Tỷ giá · Nhân dân tệ"**. In **"1 CNY bằng bao nhiêu VND?"**, enter `3600` and tap **"Dùng tỷ giá này"**.
- [ ] **Save.** Enter `100` (`100,00 CNY`) and save. Expect `360.000₫` calculated VND.

---

## 3. Add a CNY expense via bank total & subtraction

- [ ] **Disabled before amount.** On a new expense with empty amount, open **"Nhập tỷ giá"** / **"Sửa tỷ giá"**. Expect **"Hoặc nhập tổng VND ngân hàng trừ"** to show `"Nhập số tiền trước để dùng mục này."`.
- [ ] **Enter amount & subtract balances.** Enter `185` (`185,00 CNY`) on the form → tap **"Sửa tỷ giá"** → in **"Hoặc nhập tổng VND ngân hàng trừ"** (`VD: 668k hoặc 15000000-14331550`), type `15000000`, tap **"Chèn dấu trừ"** (`−`), then type `14331550`.
- [ ] **Verify synced rate.** Expect `668.450₫` total, origin badge **"Từ tổng ngân hàng"**, and derived unit rate `≈ 3.613,24₫`. Tap **"Dùng tỷ giá này"**.

---

## 4. "Tổng thẻ" strip & notice after editing the amount

- [ ] **Bank total strip.** With the bank total applied above, expect the strip under the amount field to display `"Tổng thẻ 668.450₫"`.
- [ ] **Edit the foreign amount.** Change `185` to `200`. Expect the notice `"Tổng thẻ không còn áp dụng, giờ tính theo tỷ giá."` and the VND total to recalculate from the active unit rate.

---

## 5. Over-limit error

- [ ] **Exceed max VND.** Enter a huge foreign amount (or rate) so the converted VND exceeds the maximum. Expect error: `"Số tiền quy đổi quá lớn, kiểm tra lại số tiền hoặc tỷ giá."` and saving is blocked.

---

## 6. Online rate

- [ ] **First-time currency fetch.** In **"Chọn tiền tệ"**, pick an unused currency (e.g. `THB` or `USD`, captioned `"Tỷ giá online sẽ được lấy khi bạn chọn"`). Expect `"Đang lấy tỷ giá trực tuyến…"` briefly, then the rate fills in with origin **"Tỷ giá online"** (or **"Tỷ giá online (đã lưu trước đó)"** if cached/stale).
- [ ] **Manual refresh.** On `CNY`, tap **"Lấy tỷ giá online"** inside **"Tỷ giá · Nhân dân tệ"** to refresh from the online feed. (If offline, expect `"Chưa lấy được tỷ giá online. Bạn hãy tự nhập."`.)

---

## 7. List, details, and history (codes & exact vs `≈` VND)

- [ ] **Expense list (`Thượng Hải`).**
  - **Lẩu Trùng Khánh:** shows `61,67 CNY` and `≈ 222.817₫` (plus total `185,00 CNY` / `668.450₫`).
  - **Vé tàu cao tốc:** shows `100,00 CNY` and exact `360.000₫` (total `300,00 CNY` / `1.080.000₫`).
  - **Đồ ăn sân bay:** shows `700 JPY` / `1.200 JPY` and exact `117.600₫` / `201.600₫`.
  - **Sim 4G:** VND-only (`300.000₫`), no foreign currency code.
- [ ] **Expense details.** Open **Lẩu Trùng Khánh**. Expect foreign hero total (`185,00 CNY`), `≈ 668.450₫` underneath, **"Tỷ giá"** fact row (`1 CNY ≈ 3.613,24₫`), and per-person foreign (`61,67 CNY`, `61,67 CNY`, `61,66 CNY`) + VND shares.
- [ ] **History.** Edit any foreign expense and open its **Lịch sử** tab. Expect foreign amounts and VND totals shown on each version, and rolling back restores `fx` details.

---

## 8. Guest pay screen lines

- [ ] **Open as An.** Open `/j/seed-<o>-mc-g` in a private window and pick **An**.
- [ ] **Approx share + remaining after paid.** Open **Lẩu Trùng Khánh** pay screen. Expect:
  - `"Phần của An: 61,67 CNY ≈ 222.817₫"` (or `"= …"` on **Vé tàu cao tốc**).
  - Remaining line reflecting the `100.000₫` confirmed payment and/or group netting (`"Còn phải trả … sau khi trừ 100.000₫ đã trả"` or `"Còn phải trả … sau khi trừ 100.000₫ đã trả và bù trừ các khoản khác với … trong nhóm"`).

---

## 9. Bill share text

- [ ] **Share bill.** On **Lẩu Trùng Khánh** or **Vé tàu cao tốc**, open **Chia sẻ hóa đơn** (Bill share). Expect the receipt context line `"Hóa đơn gốc: {amount} · tỷ giá {rate}"` alongside the VND split/VietQR details.
