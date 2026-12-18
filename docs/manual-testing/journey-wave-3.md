# Journey audit, wave 3: everyday speed (fix/journey-wave-3)

Fewer taps for daily tasks and a lighter first load. Test on a phone (Android Chrome), Vietnamese, after `npm run seed:local` ([seed-cheat-sheet.md](./seed-cheat-sheet.md)).

## 1. One tap to log an expense (PM-7)
1. With Sổ chi tiêu on, tap the round **+** at the bottom.
2. Expect: the new expense page opens at once (no little Chi / Thu menu). Thu is one tab away at the top.
3. Inside a group, **+** still adds a group expense as before.

## 2. Group expense form (GR-4)
1. In a group, add an expense: the **Cho việc gì** field is focused straight away.
2. Fill it in, tap **Lưu & thêm**: it saves, the toast shows, and a fresh form opens with the same payer and split.
3. Type a title and amount, leave the page, come back: **Đã khôi phục khoản chi chưa lưu.** with **Bỏ**. Bỏ clears it; saving clears it too.
4. Enter `500` ₫: a confirm sheet asks if the amount is right before saving.
5. Leave the title empty and tap Save: the title field gets focus and its error, nothing is sent. With exact amounts that don't add up (or more than the group fund holds), Save stays greyed out under the message, as before.

## 3. A new user sees where to start (ON-2)
1. Sign in with a fresh Google account (no groups): **Chia tiền cùng bạn bè** card with **Tạo nhóm** on the home screen, opening the create-group page.
2. With a pending account merge or group proposal, its banner now also shows on the home screen.

## 4. Settled up (ST-2)
1. Open a person you owe (Người → a name), settle everything.
2. Expect: **Bạn và {tên} đã hết nợ nhau** with a back button, instead of "không tìm thấy".

## 5. Page not found (ON-10)
1. Open `/khong-co-trang-nay`: **Không tìm thấy trang này** with **Về trang chính**.
2. Wallets, transactions, loans, recurring, tags, events and crew awards still open (a short skeleton the first time).

## 6. Sổ chi tiêu overview (PM-8, PM-11)
1. Open Sổ chi tiêu: the wallet pie shows names and %, no amounts.
2. The month line shows **Chi · Thu · Chênh lệch** (green when you earned more, red when you spent more) and opens **Báo cáo** when tapped; a grey bar shows while it loads.
3. Recent entries and totals appear together rather than one after another.
