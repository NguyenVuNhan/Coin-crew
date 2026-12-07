# New entry page: loans under "Chia với ai?", group split

Seed first: `npm run seed:local` (or `-- --reset`). It gives you ledger people (An, Dũng, Chi), groups you run (Đà Lạt, Phú Quốc, Cầu lông T5…), ~18 months of entries for the "Gần đây" row, and an old loan "Cho Dũng mượn" (500.000₫, cash) saved the old way.

Test on a phone first (keypad flow), then on a computer (two columns from 1024px).

## Tabs and categories
1. The **+** menu offers only Khoản chi and Khoản thu (no Vay/Nợ). `/entries/new`: tabs are **Chi · Thu · Chuyển**. No Vay/Nợ tab, no transfer tile in the grid.
2. With the keypad open, "Gần đây" shows up to 4 recent categories. On **Thu**, the row is filled even with few incomes.
3. After Xong, the amount folds to one line with the wallet chip beside it. A big amount (15.000.000₫) is never cut. On a narrow phone the chip shrinks or wraps under it.
4. Save says **Chọn danh mục** until a category is picked. Tapping it jumps to the grid.

## Split with people
5. Tap "Chia với ai?". You are **not** in the list. The count ("0/2 người") doesn't count you. The sheet is searchable.
6. Pick An → the row reads "Phần bạn … · An nợ bạn …". **Cho việc gì** is now required: the placeholder reads "Ví dụ: Cà phê" and the reason line sits under it.
7. Save → the snackbar restates it ("Đã lưu · An nợ bạn …") with **Thêm khoản nữa** (no Close).

## Someone else paid ("Người trả")
- With An picked, a **Người trả: Bạn ⌄** chip sits beside **Cách chia**. Pick **An** → the row reads "An trả · Bạn nợ An …". The wallet chip says **Không trừ ví**. Save reads "Lưu · Bạn nợ An …".
- In the sheet, "Tôi cũng chia phần" is on and locked ("Bật: An trả nên bạn có phần"), even if it was off before.
- Save → in Sổ chi tiêu only your share counts as spending, and the wallet balance doesn't change.
- Pick **Bạn** again → back to "An nợ bạn …". Untick An in the sheet → the payer goes back to you.
- With a group: pick a member as Người trả → the row reads "<tên> trả · phần bạn …", and the group expense shows that member as payer.

## Lending (old Vay/Nợ)
8. In the sheet, turn **Tôi cũng chia phần** off (it sits at the top of the sheet) → it becomes a loan. The category grid is replaced by a read-only **Danh mục: Cho vay** row, "Khoản vay không tính vào chi tiêu". The note reason reads "Để An biết khoản vay này là gì".
9. Turn the switch back on → the grid returns with nothing picked.
10. **Thu** with a person = borrowing ("Vay"): only one lender can be picked, and the category is fixed to Đi vay.
11. Closing the people sheet puts focus back on the "Chia với ai?" row. `/entries/new?type=loan-debt` is gone: it opens a normal Chi entry.
12. Open the seeded **Cho Dũng mượn** from Sổ chi tiêu: it should open and edit as a loan to Dũng.

## Split with a group
13. In the sheet, tap a group pill (e.g. **Đà Lạt (seed) · 5**): members are listed, all ticked. The heading reads "Ai tham gia · 5/5 gồm bạn". Bỏ chọn hết / Chọn hết work, and unticking one updates the count.
14. Xong → the row shows the group, the count and your share. Save reads "Thêm … vào Đà Lạt (seed)" and adds a real group expense (check the group page).
15. Switch off + group = you paid for the picked members (they owe you everything).

## Hardening
16. Type an amount, leave the page (back → Discard is not needed: just close the tab), reopen `/entries/new`. The banner "Tiếp tục khoản đang nhập dở?" shows a preview (e.g. "99.000₫ · Ăn uống"). Tiếp tục restores it; Nhập mới clears it.
17. Computer: Ctrl+Enter saves. Two columns, with Save at the end of the right column (no bottom bar).
18. Computer: an invalid amount (e.g. `5++`) shows "Kiểm tra lại số tiền" under the field.
