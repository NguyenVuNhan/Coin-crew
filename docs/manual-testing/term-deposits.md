# Term deposits in saving wallets (end date, interest, reminders, planner)

Design: `docs/superpowers/specs/2026-12-11-term-deposit-end-date-design.md`. Test on a phone, Vietnamese. Seed first: `npm run seed:local` puts three deposits in **Quỹ nhà** (the saving wallet that funds `Techcombank – HĐ chính`, whose yearly interest is due **25/12**):

| Deposit | Amount · rate | Ends | State |
|---|---|---|---|
| "soon" | 100.000.000₫ · 4,8% · 6 tháng | in **5 days** | active, inside the 5-day reminder window, before the 25/12 bill |
| "after-bill" | 60.000.000₫ · 4,5% · 3 tháng | **30/12** (5 days after the bill) | active, still locked on 25/12 |
| "matured" | 50.000.000₫ · 5,0% | 01/09 | already back: principal + 1.260.274₫ interest |

## 1. Saving wallet screen
1. Open **Ví → Quỹ nhà**.
2. Expect under the balance: a lock line `Đang gửi tiết kiệm 160.000.000₫, chưa tính`.
3. Section **Đang gửi · 2 khoản**, earliest end date first: `Đáo hạn …`, meta `6 tháng · 4,8%/năm · gửi …`, amount, Leaf `+… lãi`, pill `còn 5 ngày` (accent: inside the reminder window) and `còn … ngày` (neutral) for the other.
4. Tap a deposit: the sheet shows its details, a status pill, **Sửa**, **Tất toán trước hạn** and **Xóa khoản gửi**.

## 2. Adding a deposit (entry page)
1. In **Quỹ nhà** tap **+** (or the **Gửi tiết kiệm có kỳ hạn** row when a saving wallet has none).
2. Expect three tabs only: **Gửi tiết kiệm · Thu · Chuyển**, and the hint `Trong ví tiết kiệm, tiền ra chỉ ghi là khoản gửi có kỳ hạn.` No category grid.
3. Enter **50.000.000**, rate **5,2**, tap **6 tháng**: the end date fills in and the Jade box shows `Ngày … tiền tự về lại ví:` with principal and `Lãi (ước tính)`.
4. Leave the rate empty: **Lưu khoản tiết kiệm** is disabled and says `Nhập lãi suất`. Enter more than the balance: it says `Ví chỉ còn …`.
5. Save: a snackbar `Đã gửi tiết kiệm … · đáo hạn …` with **Hoàn tác**. Undo removes it; otherwise the balance drops by the amount and the deposit joins the list.
6. Switch the wallet to an everyday one: the tab goes back to **Chi** with the category grid, and the amount stays.
7. Back-dated deposit: start **01/01**, end **01/04** this year, save → it is returned at once (status `Đã về ví 01/04`, principal and `Lãi` rows in the wallet's history, no reminder).

## 3. Close early and delete
1. Open the "after-bill" deposit → **Tất toán trước hạn** → confirm: only the principal comes back today, no interest row.
2. Open the returned "matured" deposit (from the list's history rows) → **Xóa khoản gửi** → confirm: its three rows go, and the balance drops by just its interest.
3. In the transaction list, tap a `Gửi tiết kiệm` row: it shows the deposit, not Edit/Delete.

## 4. Loan planner
1. Open **Khoản vay → Techcombank – HĐ chính → Kế hoạch**.
2. Expect on the 25/12 bill a muted lock note: `Khoản 60.xxx.xxx₫ đáo hạn 30/12, sau kỳ này nên chưa tính.` The "soon" deposit (ending before 25/12) **is** counted toward the bill.
3. Section **Tiền tiết kiệm sắp về** lists both active deposits (date block, `Quỹ nhà · 6 tháng`, principal + interest), footer `Gốc + lãi ước tính, về lại ví vào ngày đáo hạn.`

### 4b. Which bill each deposit pays (#175)
Each deposit goes to the first interest bill on or after its end date, for a loan paid from the same wallet. Display only: the planner's amounts don't change.
1. The lock note on the 25/12 bill now ends with `Dùng cho kỳ 25/12/<next year>.` (the "after-bill" deposit ends 30/12, so it goes to next year's bill).
2. **Các kỳ lãi sau**, on the 25/12/<next year> bill: a Jade box `Tiết kiệm về 30/12/<this year>: +60.xxx.xxx₫` and, since 60tr is far less than a yearly bill, `còn thiếu …` on the right. The `nếu theo kế hoạch trên` line stays.
3. **Tiền tiết kiệm sắp về**, second line of each row:
   - "soon": `Kỳ lãi 25/12/<this year> · Techcombank – HĐ chính · …`. For the next bill the status is the planner's own (same as the `Đã đủ` / `Còn thiếu` pill on that bill), so the two never disagree.
   - "after-bill": `Kỳ lãi 25/12/<next year> · Techcombank – HĐ chính · góp 60.xxx.xxx₫ / …`.
4. Add a deposit in **Quỹ du lịch** (no loan uses it; e.g. 5.000.000₫, 3 tháng): its row says `Ví này không trả khoản vay nào`.
5. Add a second deposit in **Quỹ nhà** ending after 30/12: it joins the same next-year bill, and the bill box sums both.

## 5. Reminders
1. Account menu → **Thông báo**: the card **Tiết kiệm đáo hạn** (switch on) and **Nhắc trước 5 ngày** with −/+ (1–30). Tap + three times quickly: it shows 8 and saves once.
2. Push (needs push turned on for this device): the hourly job (at 20 past, `apps/api/src/schedule.ts`) sends `Còn 5 ngày: tiết kiệm đáo hạn` at 09:20 Vietnam time for the "soon" deposit, and on its end date returns the money by itself and sends `Hôm nay tiết kiệm đáo hạn`. Local dev doesn't run cron jobs, so on the tunnel check the push on the real deployment, or trust the job's tests (`apps/api/test/term-deposit-job.test.ts`).

## 6. Overview
- **Sổ chi tiêu**: under the total, a muted `+ 160.000.000₫ đang gửi tiết kiệm`.
