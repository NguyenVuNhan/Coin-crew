# Wallet multi-currency (Sổ chi tiêu): manual checklist

Seeded by `npm run seed:local -- --reset` (`scripts/seed-local.mjs`), once per signed-in user. Open **Sổ chi tiêu** (`/transactions` or `/personal`) to see the seeded foreign-currency entries.

> **Note:** The checks below assume a fresh `npm run seed:local -- --reset`.

---

## 1. Setup & seeded rows to verify

- [ ] **Reset & seed.** Run `npm run seed:local -- --reset`, then open `/transactions` (refresh once if needed so the bumped sync epoch downloads the fresh copy).
- [ ] **Seeded rows in the list.** Within the last 7 days, expect:
  - **Lẩu Haidilao** (`Techcombank (seed)`): shows `−120,00 CNY` with `≈ 432.000₫` underneath (`rateMode: 'rate'`).
  - **Trà sữa + quà** (`Techcombank (seed)`): shows `−560,00 CNY` with exact `2.017.000₫` underneath, no `≈` (`rateMode: 'total'`, bank total).
  - **Taxi** (`USD Card`): shows `−85,00 CNY` with `≈ 11,77 $` (`rateMode: 'rate'`, `rateSource: 'online'`).
- [ ] **Transaction detail.** Open **Trà sữa + quà** and **Lẩu Haidilao**. Expect the foreign hero amount (`560,00 CNY` / `120,00 CNY`), converted wallet amount underneath (`2.017.000₫` / `≈ 432.000₫`), and the **"Tỷ giá"** fact row (`1 CNY ≈ 3.601,79₫ · Từ tổng ngân hàng` / `1 CNY = 3.600₫`).

---

## 2. Create a ¥ entry via unit rate (VND wallet)

- [ ] **Open currency picker.** On a new expense in `Techcombank (seed)`, tap the currency pill (`Chọn tiền tệ (VND)`). Expect **"Chọn tiền tệ"** with **"Đã dùng trước đây"** at the top (`CNY`).
- [ ] **Enter unit rate.** Tap `CNY` → advances to **"Tỷ giá · Nhân dân tệ"**. In **"1 CNY bằng bao nhiêu VND?"**, enter `3600` and tap **"Dùng tỷ giá này"**.
- [ ] **Save.** Enter `120` (`120,00 CNY`) and save. Expect `432.000₫` calculated VND and the row showing `120,00 CNY` / `432.000₫`.

---

## 3. Create a ¥ entry via bank total & subtraction

- [ ] **Enter amount & subtract balances.** On a new expense in `Techcombank (seed)`, enter `185` (`185,00 CNY`) → tap **"Nhập tỷ giá"** / **"Sửa tỷ giá"** → in **"Hoặc nhập tổng VND ngân hàng trừ"** (`VD: 668k hoặc 15000000-14331550`), type `15000000`, tap **"Chèn dấu trừ"** (`−`), then type `14331550`.
- [ ] **Verify synced rate & strip.** Expect `668.450₫` total, origin badge **"Từ tổng ngân hàng"**, and derived unit rate. Tap **"Dùng tỷ giá này"**; expect the strip under the amount field to show **"Tổng thẻ 668.450₫"**.
- [ ] **Editing amount releases lock.** Change `185` to `200`. Expect the notice **"Tổng thẻ không còn áp dụng, giờ tính theo tỷ giá."** and the VND total to recalculate from the active unit rate.

---

## 4. USD wallet case (`USD Card`)

- [ ] **Switch wallet to `USD Card`.** On a new expense, pick **`USD Card`** (`USD`), then tap the currency pill (`Chọn tiền tệ (USD)`) and pick `CNY`.
- [ ] **Pair-mode labels.** Expect **"Bao nhiêu CNY bằng 1 USD?"** (always strong currency first; it never flips) and **"Hoặc nhập tổng bị trừ theo USD"** (placeholder `"Ví dụ: 16,61"`).
- [ ] **Save & verify.** Enter `85` (`85,00 CNY`) with unit rate `7,2239` (or the online rate). Typing `0,14` instead shows the far-off warning **"Tỷ giá này khác xa mức thường gặp…"** → tap **"Dùng tỷ giá này"** and save. Expect `11,77 $` deducted from `USD Card` and row/detail showing `85,00 CNY` and `≈ 11,77 $`.
- [ ] **Switch back to wallet currency.** In the currency sheet, tap **"Dùng USD"** (or **"Chuyển về VND"** on a VND wallet) to return to the wallet's own currency.

---

## 5. Edit & undo delete

- [ ] **Edit foreign entry.** Open **Lẩu Haidilao** → tap edit. Expect the keypad to open in `CNY` (`120`) with the existing rate (`3600`). Change the amount or rate, save, and verify the updated `CNY` and `VND` values on the detail and list views.
- [ ] **Delete & undo.** Delete the entry, then tap **Hoàn tác** (Undo) on the toast. Expect both the transaction and its `fx` details (`120,00 CNY`, rate) to be restored in the list and detail views.

---

## 6. Capture SMS `"CNY 120"` duplicate & confirm flow

- [ ] **Send a capture SMS.** Create or copy a key in **Cài đặt → Khóa nhập tự động**, then `POST` an SMS containing `"CNY 120"` (e.g. a card charge for `CNY 120` matching the recent **Lẩu Haidilao** entry).
- [ ] **Duplicate flag in inbox.** Open the capture inbox (`… khoản nhập tự động đang chờ`). Expect the captured item to be flagged **"Có thể trùng"** alongside the seeded `CNY 120` entry.
- [ ] **Confirm / merge.** Open **"Kiểm tra trùng giao dịch"** to merge (**"Đã gộp khoản trùng"**) or confirm as a new entry; verify the resulting entry preserves `CNY 120` and its converted wallet amount.

---

## 7. Offline / feed-down manual rate

- [ ] **Block online rate fetch.** In DevTools → Network, set **Offline** (or block the FX rate endpoint), then open **"Chọn tiền tệ"** and pick an unused currency (e.g. `JPY` or `THB`) or tap **"Lấy tỷ giá online"** on `CNY`.
- [ ] **Fallback to manual.** Expect **"Chưa lấy được tỷ giá online. Bạn hãy tự nhập."**; enter a manual rate (origin **"Tự nhập"**) and confirm saving still succeeds.

---

## 8. Repeat lock (`Lặp lại`)

- [ ] **Setting Repeat resets FX.** On a foreign-currency entry (e.g. `CNY`), tap **"Lặp lại"** and choose any schedule (other than **"Không lặp"**). Expect the entry to convert to the wallet's currency (`VND` or `USD`) and clear the foreign currency.
- [ ] **FX disabled while Repeat is active.** With **"Lặp lại"** set to a schedule, expect the currency picker button to be unavailable/locked so a foreign currency cannot be selected until Repeat is set back to **"Không lặp"**.
