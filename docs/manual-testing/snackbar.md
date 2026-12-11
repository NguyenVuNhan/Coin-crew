# Snackbar: confirm-only, never in the way (#184)

Test on a phone (Android Chrome or Zalo), Vietnamese. Seed first: `npm run seed:local` adds a monthly **Cà phê** budget of 300.000₫ (sub-category of Ăn uống) to your book.

## 1. Saving an expense that hits a budget
1. Tap **+**, enter **150.000**, pick **Cà phê**, tap **Lưu**.
2. Expect: back on the list, a dark snackbar above the nav with
   - line 1: `Đã chi 150.000₫ · Cà phê`
   - line 2: a ⚡ or 🚫 icon and `Chi nhanh quá` / `Sắp chạm mức` / `Đã vượt mức` (no figures)
   - actions under it, right-aligned: **Xem** (opens the budget) and **Hoàn tác** (removes the expense).
3. Save another 200.000₫ coffee: line 2 becomes `Đã vượt mức` with the 🚫 icon.
4. Hold a finger on the snackbar: it stays while held, and closes about 2–3 s after you let go. Swipe it down: it closes.

## 2. "Lưu & thêm" (several in a row)
1. Tap **+**, enter an amount, pick a category, tap **Lưu & thêm** (beside Lưu).
2. Expect: a fresh empty form of the same type opens, the number pad is up, and the confirmation sits **above** the number pad, never on the keys.
3. Tapping a key closes the snackbar (it doesn't stack up).

## 3. Adding several people in a row (your report)
1. Open a group → **Người** (People). Type a name, press Enter; repeat 4–5 times with the keyboard up.
2. Expect: each `Đã thêm …` slides in above the add bar; the field and its **+** buttons are never covered; the keyboard stays up.
3. Tap **Hoàn tác**: only the last name goes, and the keyboard stays up.
4. Type a name that's already listed (the hint grows the bar): the snackbar moves up with it.
5. On **Tạo nhóm** (create group), type the start of a friend's name so suggestions open: the snackbar never sits on the list; picking a suggestion closes it.

## 4. Edits and plain notices
- Edit a coffee expense and save: `Đã lưu`, the budget line, and only **Xem**.
- Edit something with no budget: just the message, no button.
