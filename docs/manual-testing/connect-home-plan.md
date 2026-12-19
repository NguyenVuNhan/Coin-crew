# One home and planning on the Recurring page (feat/connect-home-plan)

B1 and B5 from the feature map ([spec](../superpowers/specs/2026-12-19-connect-home-and-plan-design.md), [mockup](https://claude.ai/artifact/FSBR3TEszpYxV46U2v4xMP)). Test on a phone, Vietnamese, after `npm run seed:local` ([seed-cheat-sheet.md](./seed-cheat-sheet.md)). No migration.

The seed gives you balances in several groups and in your quick-expense ledger, a payday plan with three waiting transfers, two waiting card captures, and a bank loan.

## 1. The first tab
1. With the Sổ chi tiêu on, the first tab in the bottom bar shows the **house** icon. On a computer the side menu says **Trang chủ**. It opens the Sổ chi tiêu home.
2. Turn the Sổ chi tiêu off in the account menu. The tab keeps the same icon and name and opens the groups home as before. No review row, no Định kỳ and no loans appear there.
3. Turn it back on.

## 2. People, by group (Sổ chi tiêu home → **Mọi người nợ bạn**)
1. The row on the home says what people owe you. When you owe someone, the grey line names the group: **Bạn nợ … ở <nhóm>**, or **Bạn nợ … ở N nhóm** when it's more than one.
2. Tap it. The page opens on **Theo nhóm**. Each group is its own white list:
   - The top row shows the group name, **N người còn số dư**, and on the right **Bạn nợ** in red or **Nợ bạn** in green with the amount.
   - Groups where you owe come first, then groups that owe you, the bigger amount first.
   - Your quick-expense ledger is its own section, **Khoản chi nhanh**.
3. Tap a group's top row: the group opens. Back returns to Mọi người. Tapping **Khoản chi nhanh** opens your ledger.
4. Tap a person: their page opens, as before.
5. At the bottom: "Nhóm đã xong không hiện ở đây. Tất cả nhóm có ở tab Nhóm."
6. Switch to **Theo người**: the old list (one row per person, net across groups), now with visible **Nợ bạn** and **Bạn nợ** labels above its two lists.
7. Leave the page and come back, or reload: it stays on **Theo người**. Switch back to **Theo nhóm** for the rest.
8. With the Sổ chi tiêu off, the groups home has the same switch above its people list.

## 3. One review row (Sổ chi tiêu home)
1. **Chờ xem lại** is the first row of the list. Its grey line says what's inside (**2 giao dịch thẻ · 3 khoản định kỳ** with the seed), and the pill says the total (**5 chờ**).
2. Open it: the review page lists the same number of items in its main list. "Not a payment" captures are not counted.
3. The **Định kỳ** row has no pill any more. Its grey line still says the rule count and what goes out in the next 30 days.

## 4. The Recurring page (Sổ chi tiêu home → **Định kỳ**)
Top to bottom:
1. No "Chờ xác nhận" section: everything waiting is reviewed from the home's **Chờ xem lại** row.
2. The next-30-days total, then the upcoming list (unchanged).
3. **Quy tắc**: your rules, as before.
4. **Kế hoạch ngày lương** with a small **Nâng cao** label: the seeded plan. Tap it: the plan screen opens as before.
5. **Khoản vay**: the seeded loan. Tap it: the loan page opens. **+ Thêm** adds a loan.
6. The **+** in the header opens a small menu: **Quy tắc mới** (the entry form with Repeat on), **Kế hoạch ngày lương** (a new, empty plan), **Khoản vay** (the new-loan form).
7. Open the plan screen directly (Báo cáo → payday view → plans): the loans section is gone from there, and back still returns to Báo cáo.

## 5. Settings menu (Sổ chi tiêu home → gear)
1. The menu lists Ví, Danh mục, Tài sản, Thẻ, Ngân sách, Khóa nhập tự động and Nhập từ bảng tính, plus the two switches below.
2. **Định kỳ** and **Kế hoạch phân bổ** are no longer in it.

## 6. Zalo Mini App
Nothing here is platform-specific. If you test in the Mini App, the same screens apply (left-aligned header title).

## 7. Checked by tests
- The home's review count equals the review page's main list for the same data (API test with captures, a not-a-payment capture, a waiting recurring item and a payday batch).
- People by group: default view, remembered choice, owe-first order, settled groups hidden, the Khoản chi nhanh section, and a settled person whose payment still waits.
- Recurring page sections, the + menu targets, no loans on the plan screen, and the settings menu without Định kỳ or Kế hoạch phân bổ.

## Known gaps
- With the Recurring page's waiting section gone (owner's call), check-ins (keep or pause a rule), rule suggestions and the payday batch confirm screen have no special buttons any more: the review page lists them as plain rows. Payday transfers can still be confirmed one by one there. Follow-up: teach `/inbox` those actions.
- The next-30-days total doesn't include loan payments yet.
