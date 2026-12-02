# Distribution, plans and the payday suggestion

Date: 2026-11-29 · Issue: [#122](https://github.com/NguyenVuNhan/Coin-crew/issues/122) (Phase 2 · Stage 3 · sub-task 11 of 12; epic #55) · Blocked by #117 (closed) · Blocks #123.

Builds on: `2026-11-13-phase-2-personal-money-breakdown-design.md` (D1–D9), `2026-11-16-wallets-and-transactions-design.md` (#113: wallet kinds, W9 asset groups, W11 holdings at cost, W12 VND cost, W19c "no rate yet"), `2026-11-22-balance-caching-design.md` (#109: `loadCachedWalletsSummary`), `2026-11-24-reports-spending-and-income-design.md` (#115: chart component), `2026-11-27-recurring-transactions-design.md` (#117: rules, the "to confirm" list, `personal_planned_items`).

Lines marked **(owner)** were decided or confirmed by the owner in the brainstorm on 2026-11-29. Lines marked **(my call)** were proposed by the writer and not objected to, or not asked; the owner may overrule them.

> **The 11 Phase 2 rules in issue #122 apply unchanged.** In short: additive migrations only (new tables and indexes; never a column on an existing table); do not edit the group money code listed in the issue; never edit or delete an existing test; at most 50 queries per request and stay inside the daily row limits; nothing new is visible or reachable with the personal area off; personal data is private; hand-written SQL migrations (next free number is `0042`); money is whole numbers in the smallest unit; no push, SMS or email about personal money; do not use the name "ledger" (and not "fund" for code names either: `libs/shared/core/src/fund.ts` is the Phase 1 sport-group fund); same screens in `apps/web` and `apps/zalo`.

---

## 1. Intent

The owner decides **how** to spread money elsewhere (they think it through with Gemini, looking at the market and how their investments are doing). CoinCrew's job is the **arithmetic**: turn the percentages they set into exact amounts, two levels deep (per kind, then per service inside a kind), and lean those amounts toward whatever is behind target. **(owner)**

A typical month: salary 50.000.000₫ arrives; 40.000.000₫ always goes to the house loan; bills due before next payday are set aside; a monthly ETF buy rule already runs; what is left is split by the owner's percentages, leaning toward kinds that are under target. The owner adjusts if they want, accepts, and the transfers wait in "to confirm" until the owner has actually made them. **The app never moves money.** **(owner)**

The owner also wants to **see** the spread: how much they have put into each kind and each service, against their target.

## 2. Goals, non-goals, anti-goals

### Goals
1. Bar charts of the spread **by kind** and **by service**, each with amounts and percentages, against target with the gap in ₫; tapping a bar shows what it is made of (issue req. 5–7).
2. **Several saved plans**, each with its own percentages per kind, percentages per service inside each kind, fixed amounts, and lean strength (§5). **(owner)**
3. **Funds**: wallets with a purpose and a target amount, optionally a yearly due date (house saving), optionally "fill first" (emergency fund) (§6). **(owner for the shapes; issue req. 3, 12)**
4. **The payday suggestion**, prepared by itself when the salary is recorded, taking fixed amounts, upcoming bills and recurring investment buys into account (§7–8). **(owner)**
5. Advice to **lower a recurring buy** that keeps pushing a kind over target (§8.4). **(owner)**
6. Adjust any line, then accept into the "to confirm" list (issue req. 15).
7. **Set a rate for a wallet that has none**, so USD/USDT wallets join the VND view (§10). **(owner: "support that minor enhancement here")**
8. A note for #123 so the loan ticket picks up what was agreed here (§12). **(owner)**

### Non-goals
- Market prices, profit and loss, returns (epic #58). Tax. Recommending assets or services.
- **Working out loan interest** month by month; the owner types the year-end amount for now and #123 fills it in later (§6.3). **(owner)**
- Moving money, editing a recurring rule on the owner's behalf.
- Deciding the percentages for the owner. The app never proposes percentages.

### Anti-goals (a failure even if it works)
- A distribution that anyone could read as "what it is worth". It is always "what you paid for what you still hold".
- Parts that do not add up to the amount being split, even by 1₫.
- A kind with a target that gets nothing only because it is over target (unless the owner picked "fastest catch-up", or a recurring buy already covers its share, §8.3).
- A suggestion that silently leaves out a wallet (no rate, archived) without saying so.
- Anything moving a balance before the owner confirms it in "to confirm".

## 3. Decisions

| # | Decision | Source |
|---|---|---|
| A1 | **"Already in" = what the owner paid for what they still hold.** A buy adds its cost; a sell removes the cost of the part sold (average cost, as holdings already do), never the sale price. Profit simply lands as cash in the wallet. Never market value. | owner |
| A2 | **Kinds** = asset groups (W9, `personal_assets.group_name`: Crypto, Cổ phiếu, ETF, Vàng and the owner's own) **plus** cash kinds the owner names for wallets (Tiết kiệm, Quỹ khẩn cấp…). Nothing hard-coded beyond the existing starter groups. | owner ("yes" to the mapping); my call (cash kinds named per wallet) |
| A3 | **Services** = wallets. An investment wallet (SSI, VCBF, Binance…) is one service; its holdings split across kinds by asset group. A cash wallet assigned to a kind is a service of that kind. | owner |
| A4 | **Lean rule: Option 1, "lean by how far off"** (§8.1), at **both** levels (kinds, and services inside a kind). One strength setting per plan. | owner |
| A5 | **Fixed amounts come off the top** before any percentage. The house loan is a fixed line, not one of the percentages. | owner |
| A6 | **Several plans**, each with its own percentages, fixed amounts and lean strength. One plan is **current**; the payday suggestion uses it, and the suggestion screen can switch to another plan for that run. | owner (several plans, own config); my call (current plan) |
| A7 | **Prepared at payday.** When the plan's trigger income is recorded, a suggestion appears in "to confirm". | owner |
| A8 | **Recurring transactions count.** Bills due before the next payday are set aside; recurring buys/transfers into a kind count toward that kind's share (§8.3). | owner (recurring investments); my call (bills set aside: proposed, not objected to) |
| A9 | **Advice to lower a recurring buy** when it alone exceeds its kind's share; link to the rule; never edit it. | owner |
| A10 | **Funds** have a finish line: an amount (emergency fund) or an amount and a yearly date (house saving). | owner (shapes); my call (details §6) |
| A11 | **House saving target is typed by the owner for now** (principal + their interest estimate). #123 fills it from the loan schedule later. | owner |
| A12 | **One VND view.** Non-VND wallets count at their VND cost (W12). Wallets without a rate are left out with a visible notice and a "set rate" action (§10). | issue req. 8; owner (the rate fix) |
| A13 | **Rounded** to a step (default 10.000₫), largest-remainder so parts always add up exactly (§8.5). | issue req. 14; my call (step, method) |
| A14 | **Explained once, advice only**: the screen states once that this is arithmetic on the owner's own targets, not financial advice, and that amounts are "what you paid", not value. | issue req. 5, 16 |

## 4. What counts where

For each wallet (not archived, with a VND value):

- **Investment wallet**: each holding's `costVnd` (from `loadCachedWalletsSummary`) goes to the kind named by its asset's group, service = this wallet. Its **cash** counts through **earmarks** first (§4.1); any cash not earmarked goes to the wallet's assigned kind if the owner set one, otherwise to a separate line **"Tiền chờ đầu tư"** (REVIEW) shown under the chart and left out of the percentages. **(my call)**
- **Everyday wallet with a kind assigned** (Tiết kiệm…): its cash VND value goes to that kind, service = this wallet.
- **Everyday wallet with no kind**: not part of the distribution (spending money). **(my call)**
- **Funds** (§6) are wallets with a kind like any other, plus a target.
- Negative values count as 0 for shares (a wallet in the red does not make others look bigger). **(my call)**

Kinds have a **stable id** in a new `personal_alloc_kinds` table (id, user_id, name, asset_group_name null). Plans, services and wallet kinds point at the id, so renaming a kind never cuts it off. Asset groups are linked by `asset_group_name` (case-insensitive) and created lazily when the distribution is first read. If an asset group is renamed in the asset code, the kind keeps its id and shows "không còn tài sản nào" (REVIEW) with a one-tap "link to group" fix; the asset code is not changed. **(my call, from the reviewer's question)**

### 4.1 Earmarked cash ("đang chờ mua")
The owner often leaves money sitting in a broker or a savings wallet for weeks, waiting for a better rate, before buying (or before converting to USDT). **(owner)** So money that a suggestion sent for a kind keeps counting toward that kind until it is spent:

- When an `alloc_transfer` item is confirmed, its transaction carries an **earmark**: the kind (or kinds: one transfer to SSI can carry Cổ phiếu and ETF) and the VND amount for each, kept in the planned item's `meta` (no new table; the item already links `transaction_id`).
- A **buy** of an asset in kind X in that wallet uses up X's earmark there first (by VND cost).
- A **transfer out** of a wallet holding earmarks carries them along in proportion to the amount moved (VND cost, so VND → USDT works). The transfer's detail shows "Mang theo: Crypto 3.000.000₫" (REVIEW). Changing the split on a transfer is not in this ticket. **(my call)**
- Earmarks in a wallet never count for more than its cash (an expense that drains the wallet shrinks them, largest first).
- On the charts, earmarked cash shows inside its kind as a lighter "đang chờ mua" part of the bar, so "already in" stays honest.

All of this is a pure replay in `libs/shared/core` from entries plus confirmed alloc items.

## 5. Plans

A plan has:

- **Name**, and whether it is **current** (exactly one current plan once any plan exists).
- **Trigger** (optional): the income that starts a payday suggestion: a recurring income rule, or an income category (Lương) in a chosen wallet. Without a trigger the owner runs the plan by hand. **(my call)**
- **Fixed lines** (advanced): in order; each is a **transfer to one of the owner's own wallets** (Accept only creates transfers). Example: 40.000.000₫ → "Trả nợ nhà" savings wallet. The owner keeps that money there until the yearly loan payment. **(owner)** A fixed line can **link a recurring transfer rule** (the owner plans to make the 40M a rule): then its amount is the rule's, the rule's occurrence is not counted again under bills (§8.3), and the line shows "đã có lệnh định kỳ". A fund with a date can be a fixed line whose amount is worked out (§6.2). A fixed line into a wallet that belongs to a kind in the plan counts toward that kind's share, like a recurring buy (§8.3). **(owner: house money goes by transfer to a savings wallet; my call: rule link, counting)**
- **Kind percentages**: whole percents (or basis points; builder's choice) adding up to exactly 100. Kinds may be left out.
- **Service percentages inside each kind**: adding up to 100 per kind. A kind with a single wallet needs none. A wallet that holds the kind but is missing from the plan gets nothing new and is shown as "không có trong kế hoạch" (REVIEW). **(my call)**
- **Lean strength** (advanced), §8.1. Default "Vừa" (normal).
- **Rounding step** (advanced), default 10.000₫.

Editing a plan never changes suggestions already accepted.

## 6. Funds

A fund is a wallet (usually everyday) with a kind and a **target amount** (VND or the wallet's currency). Three shapes **(owner for the idea; my call for fields)**:

1. **Emergency fund**: target, no date, optional **"Ưu tiên lấp đầy"** (fill first). Target can be typed, or offered as "6 tháng chi tiêu" from the reports' average monthly spending (issue req. 3).
2. **Yearly-due fund** (house saving at the year's end): target and a **due day of the year** (month + day; the owner said the date is approximate and about the same every year). "Saved" is the fund wallet's VND value. Each payday it asks for `ceil((target − saved) / paydays left until and including the due date)`, rounded up to the step (0 if already full). The cycle runs from the day after one due date to the next: the day after the due date, the next year's cycle starts with whatever is still in the wallet counted as saved (so an unpaid or partly paid year simply carries forward; nothing needs to detect "the payment"). The target carries over unless edited. It sits in the plan as a fixed line with a worked-out amount; if a recurring transfer rule already feeds it, the rule's amount is shown next to the worked-out one with advice when they differ. **(my call)**
3. **Ongoing**: no target; it is just a kind with a percentage.

**Fill first (§8.2):** a priority fund below target takes what it is missing before the percentages, capped by a per-plan "at most N% of the free money" (default 50%). **(my call)**

### 6.3 House loan
In this ticket the house loan is a fixed line and/or a yearly-due fund whose target the owner types (principal for the year + their own interest estimate). **(owner)** Nothing here computes interest.

## 7. Payday: from salary to suggestion

1. The trigger income is recorded (or a recurring income occurrence confirmed). The server adds **one** planned item of kind `alloc_suggestion` (Gợi ý phân bổ) to "to confirm", holding the plan id, the amount and the date. Recording the same income again (edit) does not add a second one: one suggestion per (plan, income transaction). **(my call)**
2. Opening it computes the suggestion **live** from today's data (not stored at trigger time), so it is never stale. **(my call)**
3. The owner can change the amount, switch plan, or change any line (§9), then **accept**.
4. Accepting creates **one `alloc_transfer` planned item per destination wallet** (lines going to the same wallet are combined; SSI gets one transfer for its Cổ phiếu and ETF parts), each a transfer draft from the salary wallet using the existing transfer pair shape, with the kind breakdown in `meta` (§4.1). Across currencies the received amount is left for the owner to type when confirming. Lines into the salary wallet itself make no item. The `alloc_suggestion` item is marked confirmed. **(my call: transfers, not buys; buying stays a separate step the owner does when they choose)**
5. Each `alloc_transfer` is confirmed or skipped like any other planned item (#117). Nothing moves a balance until then.

The owner can also open the suggestion by hand ("Tôi có tiền rảnh", REVIEW) and type any amount.

## 8. The arithmetic (pure functions in `libs/shared/core`)

Put it in a new file (for example `libs/shared/core/src/allocation.ts`). All inputs and outputs are integers in VND; weights in between may be computed in floating point, but every amount that leaves the function is an integer and the parts add up exactly. **(my call)**

### 8.0 Order
```
free = amount
  − fixed lines (in order; stop at 0, later lines shown as "không đủ")
  − priority funds (8.2)
  − bills due before next payday (8.3)
split the rest by kind (8.1, with recurring buys folded in, 8.3)
split each kind by service (8.1 again)
round (8.5)
```

### 8.1 Lean by how far off (Option 1, owner)
For the kinds in the plan, with target share `t_i` (sums to 1) and current share `a_i` = held_i / Σ held over those kinds:

```
w_i = t_i × (t_i / a_i) ^ s        share_i = w_i / Σ w
```

- `s` = strength. Presets: **Không nghiêng** (0, plain split), **Nhẹ** (0.5), **Vừa** (1, default), **Mạnh** (2), and **Nhanh nhất** (fastest catch-up: fill the gaps to target after this money, proportionally; over-target kinds get 0). Labels REVIEW.
- `a_i = 0` (nothing held yet) → ratio capped at 10. Nothing held in any kind → plain split. **(my call)**
- One-sentence explanation in the screen: "Loại nào đang dưới mục tiêu được nhiều hơn, loại nào đang vượt được ít hơn, nhưng loại nào cũng có phần." (REVIEW)
- The same formula splits a kind's money across its services, using each service's held amount **of that kind**.

**Worked example (owner's case, used in tests).** Target Tiết kiệm 50 / Crypto 30 / Cổ phiếu 20; held 20M / 60M / 20M; 10.000.000₫ to split; s = 1:

| | Tiết kiệm | Crypto | Cổ phiếu |
|---|---|---|---|
| t / a | 0.5 / 0.2 | 0.3 / 0.6 | 0.2 / 0.2 |
| w | 1.25 | 0.15 | 0.20 |
| exact | 7.812.500 | 937.500 | 1.250.000 |
| rounded (10.000) | 7.810.000 | 940.000 | 1.250.000 |

Sum 10.000.000. With 1.000.000₫ (the issue's case): exact 781.250 / 93.750 / 125.000 → 780.000 / 90.000 / 130.000 (largest remainder). Every kind gets something, crypto least.

### 8.2 Priority funds
A fund with "fill first" and `saved < target` takes `min(target − saved, cap × free)`, rounded to the step, before the percentages. Its kind still takes part in the percentages afterwards. **(my call)**

### 8.3 Recurring transactions (#117 rules)
Window: from today to the next trigger date (next occurrence of the trigger rule; else +1 month). Active rules only.

- **Expense rules on the salary wallet** (bills): their amounts in the window are set aside from `free` and listed as "Đã dành cho hóa đơn" (REVIEW). "Ask for the amount" rules use their usual amount. **(my call, not objected to)**
- **Transfer rules from the salary wallet**: linked to a fixed line → that line (§5). Otherwise, into a wallet of a kind in the plan → count like a buy below. Otherwise → set aside like a bill.
- **Buy rules in any investment wallet** (the ETF buy in SSI): the owner pays for these by transferring from the salary each month. **(owner)** So each buy due in the window is a **required part** of its kind and service: R_i (kind) and R_ij (that wallet).
  - Kind split: compute shares on the remaining free money as usual, then each kind gets `max(share_i, R_i)`; if some kinds were raised to R_i, the other kinds are scaled down so the total still equals the free money. Services likewise inside the kind, with R_ij as the floor.
  - The line to SSI therefore includes the money for the ETF buy plus whatever else SSI gets (ETF extra, Cổ phiếu), and Accept sends it as one transfer (§7.4). The earmark (§4.1) is then used up by the buy itself.
  - If the R floors alone add up to more than the free money, they are paid in due-date order and the rest show as "không đủ".
- No kind with a target gets 0 because of this; a kind can only get 0 under "Nhanh nhất".

### 8.4 Advice on recurring rules
If, at the plan's lean, `R_i > share_i` for a kind on this run (the buy forces the kind above what the plan would give it), show a line: "Lệnh mua định kỳ ETF 2.000.000₫ đang đẩy ETF vượt mục tiêu; khoảng 1.200.000₫ sẽ khớp kế hoạch." (REVIEW) with a link to the rule. The suggested amount is `share_i` (rounded). Shown in the suggestion only; never changes the rule. **(owner)**

### 8.5 Rounding
Floor each part to the step, then hand the leftover steps to the parts with the largest remainders (ties: larger target first, then name). If the amount is smaller than one step per part, the step drops to 1.000₫, then 1₫. Fixed lines are taken as typed. The total always equals the amount entered. **(issue; my call for method)**

### 8.6 Reasons
Each line gets one plain reason from a small set: "đúng mục tiêu", "dưới mục tiêu X% nên được nhiều hơn", "vượt mục tiêu X% nên được ít hơn lần này", "đã có lệnh định kỳ", "quỹ ưu tiên còn thiếu Y", "số cố định". (REVIEW) **(issue req. 13)**

### 8.7 Tests required (Done when)
Owner's case above (10M and 1M); already on target (= plain split); one kind far over; nothing held; a priority fund below target; a yearly-due fund amount; a recurring buy smaller than and larger than its share; bills set aside; a tiny amount (below one step per part); rounding remainders; parts always sum to the amount (property test over random inputs); "Nhanh nhất" gives 0 to over-target kinds; service level with an unlisted wallet; a buy rule larger than its kind's share (floor, others scaled); one transfer per wallet carrying two kinds; earmarks: confirmed, partly used by a buy, carried by a VND→USDT transfer, capped by cash; a fixed line linked to a rule is not counted twice; a yearly fund after its due date.

## 9. Adjusting by hand

Changing a line's amount keeps the total: the difference is taken from (or given to) the other **percentage** lines in proportion to their current amounts, never from fixed lines or lines the owner already changed (those are "locked", shown with a lock icon). If everything is locked, the difference is shown as "còn lệch ±X" (REVIEW) and Accept stays disabled until it is 0. **(my call)**

## 10. Setting a rate for a wallet without one

Today a USD/USDT wallet without a rate stays "chưa có tỷ giá" (W19c). The wallet form already lets the owner edit `startCostVnd` when the starting amount is not 0. What is missing **(my reading of the code; the owner should confirm the gap matches theirs)**:

- A wallet whose starting amount is 0 and whose money arrived by income or a sell (not a transfer) has no way to get a rate.
- The "chưa có tỷ giá" label is not a way in.

Fix: the "chưa có tỷ giá" line (wallets list, wallet page, distribution notice) opens **"Đặt tỷ giá"** (REVIEW): the owner types the VND value of the wallet's **current** balance (shown back as "≈ 1 USDT = X₫"). **One path for every case:** it is stored in a new table `personal_wallet_rates` (wallet_id pk, user_id, for_amount, vnd_amount, set_on), never in `startCostVnd`. The W12 replay takes it as an optional input: if the wallet has no rate at `set_on`, its VND cost at that date is set to `vnd_amount` (i.e. the rate `vnd_amount / for_amount` applies to all money in it at that point, starting amount included); everything after averages exactly as today. A wallet that already has a rate shows no such action (its rate comes from real transfers). The change to `wallets.ts` is additive (new optional input, old behaviour when absent) and every existing test stays green. **(my call, from the reviewer's question)**

## 11. Screens (shaped with `/impeccable` and confirmed by the owner on 2026-11-29)

Mockup: `docs/superpowers/mockups/distribution/1-five-screens.html` (throwaway wireframes, made-up numbers). Mode: Operate. Inside the Friendly Ledger world; no new tokens, no new components beyond what is listed. Phones first at 375px; Vietnamese first, new vi lines marked `// REVIEW`; both shells.

**Owner's picks:** used **on the phone** at payday; the page leads with **what to do next**; it lives **inside Báo cáo** as a tab. **(owner)**

1. **Báo cáo → tab "Phân bổ"** (a two-option segmented switch "Thu chi | Phân bổ" at the top of `/reports`; "Thu chi" is today's report unchanged).
   - **Payday card** (only while an `alloc_suggestion` waits): Turmeric icon tile (needs action), "Lương tháng 12 đã về", one line naming the plan, primary button "Xem gợi ý 50.000.000₫".
   - **"Có tiền rảnh?"** white block: amount field (16px, the usual amount entry) + secondary "Chia"; a muted line naming the current plan.
   - **"Tiền bạn đã bỏ vào"** section label with a 44px gear (→ plans), then "Theo loại | Theo nơi giữ" switch.
   - **Bars**: one white grouped list, a row per kind (or wallet): name + amount at cost on top; a 10px track with the fill in the theme accent, a dark target tick, and a hatched accent part for earmarked "đang chờ mua" cash; under it "22% · mục tiêu 50%" on the left and the gap words on the right ("thiếu 28.000.000₫" semibold Ink, "vượt …" / "gần đúng" / "đúng mục tiêu" muted). **No money colours on gaps**: being under target is not money owed. Kinds without a target say "không có mục tiêu" and have no tick.
   - One muted info line: "Tính theo số tiền bạn đã trả cho phần đang giữ, không phải giá trị thị trường…" (wording for owner approval, issue Done-when).
   - Notice row per wallet without a rate: Turmeric clock tile, "1 ví chưa có tỷ giá", accent "Đặt" → rate sheet.
2. **Bar breakdown** (`Sheet`): title "Crypto · 52.000.000₫", meta "52% … · mục tiêu 30%", then "Theo nơi giữ" and "Theo tài sản" lists (amounts at cost, earmarked rows say "đang chờ mua"), ghost "Xem giao dịch". From "Theo nơi giữ" it lists kinds inside that wallet.
3. **Gợi ý phân bổ** (own route): summary card (source line "Lương 30/11 · Ví ngân hàng", 30px amount with a pen icon to change it, accent plan pill with a chevron to switch plan, muted "Nghiêng: Vừa"); "Lấy ra trước" list with its subtotal (fixed lines, bills); "Chia theo mục tiêu" list with its subtotal: each line an editable amount field + one-line reason, wallets indented under their kind with a hairline left rule, lines to the same wallet merged ("Cổ phiếu & ETF ở SSI"); an edited line shows a lock icon; the advice card (Jade Mist bulb tile, bold rule and amount, accent "Sửa lệnh") only when it applies; the not-financial-advice line once, muted; bottom bar: "4 lệnh chuyển sẽ vào Chờ xác nhận" + one primary "Đưa vào Chờ xác nhận".
4. **Kế hoạch** (from the gear, and from Settings): plan chips at the top (current one in Jade Mist with ✓, "+" chip to add), pen in the header to rename/delete; "Tỷ lệ mong muốn" with a running total on the right (Leaf "100% ✓" only at exactly 100, else muted "còn 5%" / "thừa 5%"); a row per kind with its wallets' split as a meta line (tap → the same layout per wallet) and a 16px percent field; "+ Thêm loại"; a muted line naming held kinds left out; "Nâng cao" list: fixed lines, lean (with its one sentence), trigger, rounding; primary "Lưu kế hoạch", disabled until 100%.
5. **Wallet form → "Dùng cho phân bổ"** section: "Loại" row (picker), "Là một quỹ" switch; when on, a block with "Mục tiêu" amount field + hint ("Gốc năm nay + lãi bạn ước tính. Sau này phần vay nhà sẽ tự điền."), "Không hạn | Hạn mỗi năm" switch, "Khoảng ngày" row, and a live line on what this payday needs. "Ưu tiên lấp đầy" switch for funds without a date.
6. **"Đặt tỷ giá" sheet**: title "Đặt tỷ giá cho {wallet}", "Ví đang có 1.250 USDT. Số này đáng bao nhiêu tiền Việt?", VND amount field, the implied rate shown back ("≈ 1 USDT = 26.000₫ · chỉ dùng cho tiền trong ví trước hôm nay"), primary "Lưu tỷ giá".

**States the builder must cover:** no plan yet (Phân bổ shows the bars without ticks and an `EmptyState` "Đặt tỷ lệ mong muốn" → plan editor; "Có tiền rảnh?" hidden until a plan exists); nothing held; all wallets unrated; amount smaller than one step per line; fixed lines larger than the amount ("không đủ" rows); a plan whose kind no longer has holdings; loading skeletons; save errors inline (`InlineError`).

**Early principal payments** to the house loan are recorded as ordinary transactions out of the fund wallet; the owner lowers the fund's target by hand until #123 recalculates it. No helper prompt. **(owner)**

## 11b. Kinds are "Đầu tư" sub-categories (owner, 2026-11-30)

Supersedes A2 and the kinds table in §13 where they differ.

| # | Decision | Source |
|---|---|---|
| A15 | **A kind is a sub-category of a fixed "Đầu tư" parent category.** ETF is one kind across every wallet that holds it. | owner |
| A16 | **Asset "Nhóm" stays free text** and is matched to the sub-category by name (case- and diacritic-insensitive). Asset creation is unchanged. | owner |
| A17 | **"Put in" for a kind** = holdings whose asset Nhóm matches, at cost, plus money recorded in that sub-category (expenses into it count as put in, income from it as taken out). | owner (counts); my call (sign) |
| A18 | **"Thêm loại" is one step, like picking a category for an expense:** the shared `CategoryPicker` limited to Đầu tư sub-categories turned on in **at least one wallet** and not already in the plan (its "+" opens the existing new-category form with parent Đầu tư); primary "Thêm vào kế hoạch"; the new line lands with an empty, focused percentage. **No wallet step:** the wallets that hold a kind are the wallets where that sub-category is turned on (per-wallet category visibility, `isCategoryVisibleIn`). They become the line's wallet split (even at first, editable as today); turning the category on or off for a wallet later adds or drops that wallet from the split. | owner |
| A19 | **"Đầu tư" is seeded only for allocation** (a separate starter list, added once when the allocation screens are first used; it is not part of the group-expense fixed categories). Its default per-wallet visibility is unchanged; for allocation, **the wallets holding a kind are the wallets where its sub-category is explicitly turned on** (Danh mục → per-wallet visibility), plus any wallet holding assets whose Nhóm matches. Changed from "visible by default in investment wallets" so no existing test or group-expense behaviour changes. | my call |
| A21 | **Wording:** a kind is called a **danh mục (đầu tư)** everywhere, never "loại": the add action and its sheet title "Thêm danh mục đầu tư"; "Theo loại" → "Theo danh mục" (Phân bổ switch and breakdown sheet); the lean sentence says "danh mục nào…"; the wallet form's "Loại" → "Danh mục đầu tư". English: "Add investment category", "By category", "Investment category". | owner |
| A22 | **Single-kind wallets count their cash:** a wallet whose only turned-on Đầu tư sub-category is X (and holds no assets of another kind) counts its free cash toward X, so a savings wallet fed by plain transfers shows under Tiết kiệm. Wallets with several kinds keep free cash as "Tiền chờ đầu tư". | my call (keeps §4's savings behaviour) |
| A20 | **`personal_alloc_kinds` goes away**: plan lines, plan services and wallet settings reference `personal_categories.id`. Migration 0042 has never run remotely, so it is rewritten in place (local DBs: drop the alloc tables and re-apply). The wallet form's "Loại" becomes the same sub-category picker. | my call (owner confirmed the brief) |

Out of scope: renaming/deleting categories (stays in Danh mục), changing asset creation. Must not break: existing category lists and pickers, assets, recorded money, existing `fsl-*`/`data-testid`. Mockup: `docs/superpowers/mockups/distribution/2-add-kind.html`.

## 11c. Simplified plan lines (owner, 2026-11-30) — supersedes §11b and A15–A22

| # | Decision | Source |
|---|---|---|
| B1 | **A plan line is one of three things:** a **category** turned on in at least one wallet (any category, default per-wallet visibility counts; no "Đầu tư" parent), an **individual asset** (E1VFVN30, BTC…), or a **whole wallet**. Asset groups are not lines: a group is just a category. | owner |
| B2 | **What a line counts:** category = money recorded in that category (expense adds, income subtracts); asset = holdings of that asset at cost; wallet = the wallet's whole VND value (cash + holdings at cost). | owner (lines); my call (sign for categories) |
| B3 | **A line's wallet split** = the wallets that use it: where the category is visible (`isCategoryVisibleIn`), where the asset is held, or the wallet itself. Even at first, editable as before. | owner |
| B4 | **Removed:** the "Đầu tư" starter list and its seeding/adoption, the "must be a Đầu tư sub-category" check, matching an asset's Nhóm to a category by name, the "only one kind turned on → whole balance" rule, `walletsHoldingKind`/`soleCashKind`. Wording stays "danh mục" (A21) where it means a category; the add action becomes **"Thêm vào kế hoạch"** with three tabs: Danh mục / Tài sản / Ví. | owner (removal); my call (tabs) |
| B5 | **Data:** plan lines and services carry `target_type IN ('category','asset','wallet')` + `target_id` instead of `category_id`; 0042 is rewritten in place again (never ran remotely). | my call |
| B6 | A future **goal wallet type** may replace whole-wallet lines for savings/funds; not built now. | owner (later) |

## 12. Note for #123 (post as a comment on #123 once this design is approved)

- The house loan in #122 is a **fixed line** in a plan and/or a **yearly-due fund** (target + approximate due day, repeating each year).
- For now the owner **types** the year's target (principal + estimated interest). #123 should **fill that target in from the loan schedule** and keep it updated, with interest **recalculated each month on the remaining principal**.
- #123 must not need any change to the #122 arithmetic: it only supplies the fund's target (and possibly the fixed monthly payment).

## 13. Data (migration `0042`, new tables only)

Names are suggestions; the builder may adjust. All rows carry `user_id`; every query filters by it.

- `personal_alloc_kinds` (id, user_id, name, asset_group_name null, sort_order; unique (user_id, lower(name))).
- `personal_alloc_wallets` (wallet_id pk → personal_wallets, user_id, kind_id null, fund_target null, fund_target_currency null, fund_due_mmdd null, fund_priority 0/1, updated_at).
- `personal_alloc_plans` (id, user_id, name, is_current 0/1 with a partial unique index per user, lean_preset, round_step, priority_cap_pct, trigger_rule_id null, trigger_category_id null, trigger_wallet_id null, sort_order, created_at, updated_at).
- `personal_alloc_plan_lines` (id, plan_id, user_id, line_type `fixed`|`kind`, sort_order, kind_id null, wallet_id null, rule_id null, amount null, bps null).
- `personal_alloc_plan_services` (plan_id, user_id, kind_id, wallet_id, bps; pk (plan_id, kind_id, wallet_id)).
- `personal_wallet_rates` (§10).
- `personal_planned_items` gains two new **kind values** (`alloc_suggestion`, `alloc_transfer`); no column change (`kind` has no CHECK constraint). The existing unique `(user_id, kind, ref_key)` index gives "one suggestion per (plan, income transaction)" with `ref_key = <plan id>:<transaction id>`, and one transfer item per accepted line with `ref_key = <suggestion id>:<line>`.

API under `/me/personal/allocation/…`, all behind `requirePersonal`; another user's id → 404.

## 14. Cost (rule 4)

| Action | Queries | Rows read | Rows written |
|---|---|---|---|
| Distribution view | ≈ 6 (cached wallet summary as today, assets, alloc_wallets, current plan + lines + services) | wallets + holdings + assets + plan rows (tens) | 0 |
| Suggestion (open) | ≈ 10 (above + active rules + income row) | + rules (tens) | 0 |
| Accept | ≈ 4 + 1 batch insert | small | 1 + number of lines (≈ 10) |
| Save plan | ≈ 4 (replace lines/services in one batch) | small | ≈ 20 |
| Payday trigger | +2 on the income write path (find plan by trigger; insert if absent) | 1–2 | 0–1 |

All well inside 50 queries per request and the daily limits.

## 15. Privacy and the switch (rules 5–6)

Tests: a user with the personal switch off sees no Phân bổ entry and gets 403/404 from every new route; a second account cannot read or change another user's plans, wallet kinds/funds, rates or suggestions (404).

## 16. Done when

- The owner's case (1M and 10M; 50/30/20; crypto heavily over) gives every kind something, crypto the least, and sums exactly (unit test, §8.7).
- The §8.7 tests pass for the pure functions in `libs/shared/core`.
- The charts match the holdings and wallet values for the same data (test).
- A payday income creates exactly one suggestion; accepting creates the transfer items in "to confirm"; nothing moves until they are confirmed (API test).
- A wallet without a rate can be given one and then appears in the VND view (test).
- The owner approves the wording that explains "what you paid" and "not financial advice".
- `npm test`, `npm run typecheck`, `npm run lint`, and the e2e specs `golden-path` and `walkthrough` pass.

## 17. Left to the builder

File and component names, exact table/column names, percent vs basis-point storage, the exact query shape, where the payday hook sits in the income write path (outside the group money code), chart details within the #115 component.
