# Add from Sổ chi tiêu (`/transactions`)

Test on a phone first, then a computer. No new seed is needed: `npm run seed:local` already has Book entries today, yesterday, 7 and 29 days ago ([seed-cheat-sheet.md](./seed-cheat-sheet.md), Sổ chi tiêu section).

## 1. The bar and the big + are on the list
1. Open Sổ chi tiêu (`/transactions`).
2. Expect: the same floating bar as Home (Home / Groups / Activity) and the big **+** bottom-right. The last row is never hidden behind the bar when scrolled to the bottom.
3. Tap **+** → a new expense opens on **today**. Save (or go back) → you land on the list again.

## 2. Catching up a past day
1. Tap the date chip → pick the day **7 days ago** only (from = to = that day). The list shows just that day.
2. Tap **+** → the form opens on that day (the **Ngày** row shows it; with the keypad open, a yellow **Ghi cho dd/mm** pill shows too).
3. Type an amount, pick a category, **Lưu** → you are back on the same one-day list and the new row is in it.
4. Tap **+** again → it opens on that day again. Repeat a couple of times to check the "check the list, then add" loop.
5. **Lưu & thêm** (save and add another) → the next form also starts on that day.
6. In the form, tap the yellow pill (or pick another date) → the date changes as usual.

## 3. No day chosen, or a range
- A range of several days (e.g. **Tuần này**) or no date filter → **+** opens on today.
- After adding on a past day from the list, open Home and tap **+** → it opens on **today** (the list's day is not remembered).

## 4. Back to top
1. On a phone, open a long month and scroll down about two screens.
2. Expect: the round **↑** button sits just above the big **+**, centred on it, not overlapping. Tap it → back to the search box.
3. On a computer (≥1024px): the side panel shows **+ Thêm**, and **↑** sits in the bottom-right corner.
