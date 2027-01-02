# Phone test for Vietcombank screenshots

## Using your own screenshots on the private review site

Use Chrome on Android or Safari on iPhone. Sign in to your own account. Take screenshots of the Vietcombank balance notification list. Keep the date, time and amount visible. Overlap the last couple of notifications with the next picture so you can spot any gaps. Keep the originals on your phone and leave personal details out of bug reports.

**Before choosing pictures**, know what gets saved. Your phone reads the screenshots. The pictures and balances stay on the phone. Once reading finishes, CoinCrew sends the lines it read to its server for comparison, even before you confirm a transaction. It keeps them for up to 90 days, including the date, time, amount, last four account digits, transaction code and the bank's words. Leaving the check can move unresolved lines to your inbox.

1. Open **Sổ chi tiêu / Spending book**. Tap the gear **Cài đặt sổ chi tiêu / Spending book settings** → **Nhập giao dịch / Import** → **Ảnh chụp màn hình / Screenshots**.
2. Tap **Tải bộ đọc và chọn ảnh / Download and choose pictures** the first time (about 24 MB, depending on the phone). When the reader is already available, tap **Chọn ảnh / Choose pictures**. Select the screenshots together.
3. Open a missing line and tap **Chọn ví / Choose the wallet**. Match the last four digits to the correct wallet. Wait for the comparison before deciding what to save.
4. Tap **Xem tất cả 12 khoản / Check all 12** (the number varies). Compare each amount, direction, date and time with the originals. For a gap, return to the result and tap **Thêm ảnh / Add pictures**. Check for an existing transaction before saving a missing line.
5. To record a genuine missing transaction, tap **Chọn danh mục / Choose a category**, pick a category, then **Xác nhận / Confirm**. For an expense you cannot place, **Không nhớ, lưu vào mục Chung / I don't remember, save as Other** saves it for later review.
6. To remove the stored comparison early, use **Xóa lần đối chiếu này / Delete this check**. Saved transactions remain. To reverse an import, open its history on **Nhập giao dịch / Import**, tap **Hoàn tác nhập / Undo import** and review the items carefully before confirming. Undo also deletes the check.

## Repeatable test with made-up data only

Use a separate local test account and database with the picture fixtures. Keep this exercise off the owner's review site. The automated phone flow in `e2e/picture-import.spec.ts` uses a 375 × 812 window. For a manual run, transfer the original files `e2e/fixtures/pictures/list-1.png` and `list-2.png` without chat compression.

- Choose both pictures. Two notifications overlap. Expect 12 items read and 5 missing. Before you choose the wallet, the page asks you to choose one and leaves out the comparison totals.
- Choose the fixture's Vietcombank wallet. Seven payments already exist. Doubtful digits may put some under review. Save one expense with a category and another as Other. Open **Check all 12** and compare against the originals.
- Leave the check and open it on another device. Check that the lines are available without the pictures. In the inbox, check the screenshot label and the bank name. Try **Undo import** from Import history after handling the lines. Use a separate check to test **Delete this check**.

## Regression checks

- A date split across lines after a hyphen should still be read.
- With picture access enabled, the inbox should identify screenshots without showing Sheet or the internal source code.
- Undo should remain available in import history after all lines are handled.

## What passes

In the isolated test account, select ten separate copies of the fixture pictures in one batch. Use five copies of each file.

| Phone | It passes when | If not |
|---|---|---|
| an Android phone, Chrome | 10 pictures, no crash, at most 4 seconds each | It is fixed before merging |
| iPhone, Safari | 10 pictures, twice, no page reload, at most 10 seconds each. The second time nothing is downloaded | We allow only 5 pictures at a time and test again. If it still fails, pictures stay off on iPhone and iPad, and we merge for Android |

## Please note down

- For each phone: time for the first download, time per picture, and anything wrong.
- Any amount, date or time that differs from the picture **without** a warning beside it. This is the most important thing to report.
- Anything that was hard to understand.
