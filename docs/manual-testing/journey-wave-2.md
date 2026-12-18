# Journey audit, wave 2: fewer requests (fix/journey-wave-2)

Wave 2 cuts Worker/D1 requests and round trips. Nothing should look different, except the points marked **New**. Test on a phone (Android Chrome, plus the Mini App where noted), Vietnamese, after `npm run seed:local` ([seed-cheat-sheet.md](./seed-cheat-sheet.md)). Keep the browser's Network tab (or `chrome://inspect`) open where a step counts requests.

## 1. Group pages poll less (GR-2, ON-4)
1. Open a group (`/t/<id>`), wait 30 s with Network open.
2. Expect: the first `/version` call comes about 20 s after the page loads (not straight away), then every 20 s. The group still refreshes when someone else adds an expense.
3. Open the group's **Cài đặt** and **Hoạt động** pages: expect no `/version` calls at all there.
4. Move between screens for a minute: `/api/me` is fetched at most once a minute, not on every screen.

## 2. Guests and personal screens skip the group ledger (GR-3, ON-9, PM-3)
1. Signed out, open a group link `/j/<token>` and the group list: expect no `/api/me/ledger` call (no 401 in the console).
2. Signed in, open **Sổ chi tiêu**, **Ví**, a wallet, **Thẻ**, **Tài sản**: the bottom bar shows at once (it used to vanish until the ledger loaded), and no `/api/trips/…` call is made. The **+** button still opens the add menu.
3. Add a group expense: no `/api/me/people/…` group-people call. In a 1:1 (direct) expense the people list still loads.

## 3. New personal expense (PM-1, GR-12)
1. **Thêm chi tiêu**, type an amount quickly (e.g. `125000`): the duplicate check (`dismissed-match`) runs once after you stop typing, not on every digit.
2. Without opening **Chia với**, save: no `/api/trips/…` or groups call is made.
3. Open **Chia với**: people and the group pill appear (one short load), splitting and saving work as before. Editing an existing 1:1 entry works as before.

## 4. Zalo Mini App start (ON-5)
1. Close and reopen the Mini App.
2. **New:** a grey loading list shows straight away instead of a blank white screen, then the app opens signed in.
3. Expect a single `/api/me` call at start.

## 5. Guest link opens faster (ON-7)
1. In a fresh browser profile, open a group link `/j/<token>`: you land on **Bạn là ai?** after one `/api/links/…` request (no `/api/trips/…` first).
2. Pick a name, close, reopen the link: you land on **Bạn nợ** (`/owe`) directly.
3. Signed in as a member, open the same link: you land on `/t/<id>`.
4. **New:** if the link fails to load (go offline), the error now has **Thử lại**.

## 6. Inbox: skip duplicates in one go (CP-5)
1. Import the seed spreadsheet ([spreadsheet-import.md](./spreadsheet-import.md)) so the import group has likely duplicates.
2. Inbox → the import card → **Bỏ qua khoản trùng**: one `dismiss-batch` request, the duplicates disappear, toast as before.

## 7. Allocation confirm in one go (CP-5)
1. Open `/allocation/confirm/seed-<o>-loan-sug-today` (3 transfers), untick one, confirm.
2. Expect: one `confirm-batch` request, two transfers saved, one skipped, back to **Định kỳ** with the toast.
3. **New:** if some fail, an error says how many went through, and the ones that failed stay on the list.

## 8. Saving bank details in many groups (ST-21)
1. **Tài khoản → Ngân hàng**, save new bank details as a member of several groups.
2. Expect: saved at once; each active group's **Hoạt động** shows the bank update. Archived groups get no activity row (bank details are per person, so they still show the new account).

## 9. Emails (CP-1, ST-22): checked by tests
The weekly loan reminder and monthly notice now load everyone in a few queries, send at most 20 emails per run and finish the rest in the next hours (loan reminders until 05:00 UTC Monday, monthly notice until 04:00 UTC on the 1st). **New:** the monthly notice totals each currency separately and uses the group's language. A new expense email is sent to every recipient even if one address fails.
