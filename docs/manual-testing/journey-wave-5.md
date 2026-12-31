# Journey audit, wave 5: new capabilities and safety nets (fix/journey-wave-5)

Account deletion, an iPhone capture guide, safer AI calls and twelve new end-to-end specs. Test on a phone, Vietnamese, after `npm run seed:local` ([seed-cheat-sheet.md](./seed-cheat-sheet.md)). The tunnel database has migration `0051_user_delete_after` applied.

## 1. Delete my account (ON-16)
1. Open the account menu (your avatar) → **Xóa tài khoản**. The sheet lists what goes and when (date 30 days from today), with **Xóa tài khoản sau 30 ngày** in red and **Hủy** below.
2. **Hủy** closes it and nothing changes.
3. Confirm: Home shows an amber banner "deleted in 30 days (date)" and **Giữ tài khoản**. Everything else works as usual.
4. Sign out and back in: the banner is still there.
5. Tap **Giữ tài khoản**: the banner goes away and the account is kept.
6. The privacy notice (section 7) says you can delete from the account menu.

The actual removal after 30 days runs in an hourly job and is checked by tests (see 4).

## 2. iPhone capture guide (CP-7)
1. **Cài đặt → Nhập giao dịch → Tự động nhập** has a new row **Cài trên iPhone**.
2. The guide has four numbered steps: create a key (link back), build the Shortcut (URL, POST, header, body fields), the Personal Automation, and test (link to the inbox).
3. **Sao chép** next to the URL copies the full address; next to the header it copies `Bearer ` so you only paste your key after it. Each shows a short confirmation.
4. The note at the bottom links to importing a statement.

## 3. AI booking extraction (CP-8)
1. In a sport group, add an expense from a booking screenshot: it still fills in as before.
2. A screenshot the AI can't read leaves the form empty with no error, as before.

## 4. Checked by tests
- Accounts past their 30 days are removed in batches of 10 per run: sign-ins, Spending Book, banks and notifications are deleted; shared groups keep the person's name and payments; groups they organise pass to another signed-in member or are deleted if nobody else is left.
- AI calls send the key in a header instead of the URL, give up after 15 seconds and show a generic message on failure.
- New end-to-end specs: group FX, archive/delete, rollback, group split from an entry; personal expense/income/transfer, wallets, transactions, holdings; inbox, loans, recurring, ratings.

## Known gap
- A group whose only other active members are guests keeps the deleted person as organiser (nobody signed in to hand it to). Owner decision pending.
