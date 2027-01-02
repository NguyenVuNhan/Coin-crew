# Review scheduled items (`/inbox`)

Test on a phone first, then a computer. Sign in on the local app, run `npm run seed:local`, and set the app to Vietnamese. Open Home (**Sổ chi tiêu**), note the **Chờ xác nhận** badge, then tap that row. If the phone opens in card view, tap **Xem danh sách**.

Use a fresh seed when repeating actions that resolve the same row. On a disposable local database, `npm run seed:local -- --reset` restores the seed fixtures. Finish any new transfer batches and delete any rule you created from a suggestion before reseeding for another pass.

## 1. Phone, selection mode

1. Tap **Chọn**. The four kinds below stay visible and muted with **Cần quyết định riêng**. They have no checkbox, and tapping a row leaves the sheet closed.
2. Tap **Chọn tất cả**. Only the other rows get checkmarks. The count on **Xác nhận … khoản** excludes the four kinds.
3. Tap **Hủy**. The note goes away and the rows open again.

## 2. Phone, check-in and rule suggestion

1. Tap **Internet FPT còn dùng không?**. The sheet shows the rule and its check-in details. Tap the rule name in the sheet to open its detail page, then return to the inbox.
2. Tap **Vẫn dùng**. Expect the check-in to leave the inbox and the Internet FPT rule to stay active under **Định kỳ**. On a fresh pass, tap **Tạm dừng** instead and check that the rule is paused.
3. Tap **Tự ghi Hóa đơn mỗi tháng?**. The sheet shows 880.000₫ on day 10 each month. Tap **Tạo quy tắc** → an active monthly **Tiền điện** rule appears under **Định kỳ**. On a fresh pass, tap **Không** instead and check that no rule is added.
4. After either decision, the phone sheet moves to the next waiting item or closes at the end. Return to Home after each decision and check that **Chờ xác nhận** drops by one.

## 3. Phone, payday split and queued transfers

1. Tap **Gợi ý phân bổ**. The sheet offers **Xem gợi ý 45.000.000₫** and **Bỏ qua**. Tap **Bỏ qua** to remove the suggestion and check that **Chờ xác nhận** drops by one.
2. On a fresh pass, tap **Xem gợi ý 45.000.000₫**. Expect **Gợi ý phân bổ** (`/allocation/suggest?itemId=…`) with the **Lương tháng** plan and 45.000.000₫ filled in. The header back button leads to **Báo cáo → Phân bổ**. Opening the suggestion leaves it waiting.
3. Tap **Đưa vào Chờ xác nhận**. The suggestion is replaced by the proposed transfers and the batch review opens. The Book counts each newly queued transfer, so the badge may increase at this step.
4. Back in the inbox, tap any of the three original rows titled **Chuyển tiền phân bổ vào …** for **Quỹ nhà**, **SSI (seed)**, or **Tikop (seed)**. The sheet shows the transfer details. Tap **Xem các khoản chuyển** → the same **Phân bổ** batch opens from any of those rows.
5. Tap a transfer in the batch to open its entry form. Return to the batch, leave at least one transfer checked and uncheck another. Tap **Xác nhận … chuyển khoản** → checked transfers are recorded, unchecked transfers are skipped, and you land on **Định kỳ**. On a fresh pass, uncheck all three and tap **Bỏ qua 3 chuyển khoản** → you land on **Định kỳ** with no transfers from that batch recorded.
6. Return to Home. **Chờ xác nhận** drops by three for the original batch. If you also accepted the payday suggestion, resolve its new batch and check that the badge drops by the number of transfers resolved there.

## 4. Computer (≥1024px)

1. With a fresh seed, open **Chờ xác nhận** again. The rows are on the left. Click each kind and check its title and actions in the right panel.
2. Repeat the phone actions from the panel. Resolving a check-in or suggestion advances the panel to another waiting row. The two payday review links open the same pages as on the phone.
3. Repeat **Chọn → Chọn tất cả**. Check the muted rows and the decision note. Clicking a muted row leaves the panel on its current item. Tap **Hủy** and check that the same row opens again.
4. After resolving items, return to Home and compare the **Chờ xác nhận** badge with the remaining waiting rows. The badge row disappears if you clear the whole inbox.
