# Journey audit, wave 1: things that were broken (fix/journey-wave-1)

Test on a phone (Android Chrome, Zalo's in-app browser and the Mini App where noted), Vietnamese. Seed first: `npm run seed:local` already gives each owner two waiting capture items (see [seed-cheat-sheet.md](./seed-cheat-sheet.md), "Android capture inbox items").

## 1. Old email links still work (ST-1)
1. Take any group link `/j/<token>` and change `/j/` to `/g/`, keep `#settle` on the end: `/g/<token>#settle`.
2. Expect: the address turns into `/j/<token>#settle` and the group opens as before.
3. New emails (payment, new expense, monthly notice, loan reminder) now link to `/j/…`.

## 2. Sharing the view-only link in the Mini App (GR-1)
1. In the Mini App, open a group → share sheet → **view-only** row → Share.
2. Expect: the Zalo card reads `Xem chi tiêu nhóm …` / `Liên kết chỉ để xem, không sửa được.`, and opening it gives the read-only page. The group (edit) row still shares `Tham gia nhóm …`.
3. Same check on web with the phone's share button.

## 3. Notification settings inside Zalo (ON-3)
- In the Mini App: no **Liên kết Google** button; instead "manage on web" text and a button with the site name and an external-link icon.
- In Zalo's in-app browser: the hint `Zalo chặn liên kết Google ở đây…`.
- In Chrome: the **Liên kết Google** button as before.

## 4. Expense form when the group won't load (GR-5)
1. Open `/t/<tripId>/expenses/new`, then turn on airplane mode and reload (or open a group id that doesn't exist).
2. Expect: an error with **Thử lại** (Retry), not a grey skeleton forever. With `?type=income` the title is the fund-income title.

## 5. New tag on a group row in Spending Book (GR-6)
1. Spending Book → **Tất cả** → tap a group expense row → Tags → type a brand-new tag name → done.
2. Expect: it saves (no "Tag not found"), the tag shows on the row, and it is in **Thẻ** afterwards.

## 6. Merging accounts (ON-1)
1. Account B (one that has Spending Book wallets or transactions) gets a merge request; open **Review & merge**.
2. Expect: a red warning with an alert icon: `Sổ chi tiêu của bạn (…) sẽ bị xóa vĩnh viễn, không chuyển sang tài khoản của …`.
3. An account with no wallets and no transactions sees no warning.
4. Confirming the merge now succeeds even when B had notification settings (it used to fail).

## 7. Undoing an import (CP-2)
1. Inbox → an import → **Hoàn tác**.
2. Expect: `Đang hoàn tác…`, then `Đang hoàn tác… (đã xóa N)` while it runs; the sheet closes only when everything is gone.
3. If it stops early (very large import, or lose the network midway): the sheet stays open with a neutral note `Đã xóa N khoản, vẫn còn…` and a **Tiếp tục hoàn tác** button that finishes the job.

## 8. Opening an older transaction by link (PM-4, PM-5)
1. Open a transaction from two or more months ago, copy its `/entries/<id>` address, and open it in a new tab (or reload).
2. Expect: the transaction shows, not "Không tìm thấy".
3. Reports → a category → a transaction recorded by a recurring rule: it shows its rule link, and no **Lặp lại khoản này** button.

## 9. Spending Book rows (PM-6)
1. With capture items waiting (the seed adds two): the book shows a **Chờ xác nhận** row with a `2 chờ` pill, opening `/inbox`.
2. **Định kỳ & chờ xác nhận** now always opens `/recurring` (it used to jump to the inbox).
3. Gear menu: a new **Khoản định kỳ** row opens `/recurring`.
4. Dismiss both capture items: the **Chờ xác nhận** row disappears.

## 10. Mini App header on the entry page (PM-2)
1. In the Mini App, tap **+**.
2. Expect: the back button and the Chi / Thu / Chuyển tabs sit below the status bar and to the left of Zalo's `··· ×` capsule. With a saving wallet, check the **Gửi tiết kiệm** tab isn't cut off.

## 11. Capture and import screens in the Mini App (CP-4)
- **Settings → Nhập giao dịch → Tự động nhập**: the endpoint shown starts with the real site address, not the Zalo one.
- **Android setup → Cài MacroDroid** in the Mini App: if Zalo blocks Google Play, a snackbar says the link was copied and to paste it into Chrome.
- **Import → copy the AI instruction**: it copies (snackbar `Đã chép`).
- **Group → Chấm sao (ratings)** as a guest: Google and Zalo buttons with short labels; in the Mini App the Zalo sign-in.
