# Feature libraries: one check for the whole stack

Seven stacked PRs move budgets, events, loans, payday split, reports, capture and groups into their own libraries. Nothing should look or work differently. Test the top branch (`chore/split-groups`): it contains all seven. Phone first, then computer.

The first three steps cover the only wiring that changed: screens that show another feature's piece now get it from the app.

1. **Ngân sách → a budget → tap a transaction.** The entry sheet opens. Edit the note, close it, and tap a group's row too.
2. **Báo cáo → a category → tap a transaction.** The same sheet opens.
3. **Báo cáo → Phân bổ**, then back to **Thu chi**. Both tabs load.
4. **Định kỳ → + → Kế hoạch ngày lương**: add a line, then create a category from there.
5. **Danh mục**: add and edit a category, and choose which wallets show it.
6. **Open each area once:** a loan, a term deposit in Quỹ nhà, an event, Chờ xác nhận, Nhập file, and the notification setup page.
7. **Groups:** add a bill, open Đánh giá người chơi and the awards page (its lettering loads), open a guest link, and show a payment QR code.
8. **Reload** on a budget, a report category and a group page. Each opens again directly.
