# Text, API types and the two entry forms: one check for the whole stack

Six stacked PRs. The first four only move text, API hooks, rules and types to the library that owns them. The last two cut the group expense form and the entry page into smaller components. Nothing should look or work differently. Test the top branch (`chore/split-entry-page`): it contains all six. Phone first, then computer.

**The + entry page (most of the change)**

1. **+ → Chi:** type an amount and a note, pick a suggested note, change the category, open the tags and add one. Save, then save another with the save-and-add button.
2. **Switch the tabs** Chi, Thu and Chuyển tiền, and change the wallet on each. For a transfer, choose a loan as the source, then remove it.
3. **Leave halfway:** type an amount and go back. **Bỏ khoản đang nhập?** appears. Keep editing, go back again and discard. Then start one more, reload the page, and use **Tiếp tục** on the draft banner.
4. **Another currency:** change the currency of a new entry, set the rate, and save.
5. **An investment wallet:** buy something, then try to sell more than you hold. The error shows under **Số lượng**.
6. **Edit an old entry:** turn **Không tính vào báo cáo** on, save, and open it again.

**The group expense form**

7. **A normal bill:** set **Cho việc gì**, the day and **Người trả**, then try each way to split: equal, exact amounts, percent, shares, adjust. The line under the picker follows what you type.
8. **A sport session**, in **Cầu lông CN (seed)**: pick a new place under **Địa điểm**, add two courts under **Sân & khung giờ**, a shuttle row and **Phụ phí**. Try each choice under **Cách tính nam / nữ**, give someone a guest, and save. Open it again to edit: everything is still there.

**Text and types**

9. **Change the language** to English and back. Open the Book, a budget, a loan, a report, an event, Nhập file and a group. No screen shows a raw key such as `entry.whatFor`.
10. **Open a guest link** and the awards page in both languages.
