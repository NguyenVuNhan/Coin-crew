# Loan planner

Date: 2026-12-02 · Issue: [#123](https://github.com/NguyenVuNhan/Coin-crew/issues/123) (Phase 2 · Stage 3 · sub-task 12 of 12; epic #55) · Blocked by #122 (merged).

Builds on: `2026-11-29-distribution-and-payday-suggestion-design.md` (#122: plans, fixed lines, funds, the payday suggestion, `libs/shared/core/src/allocationSuggest.ts`), `2026-11-27-recurring-transactions-design.md` (#117: rules, "to confirm", `personal_planned_items`), `2026-11-24-reports-spending-and-income-design.md` (#115: monthly income and spending sums), `2026-11-16-wallets-and-transactions-design.md` (#113).

Background research (public sources, not the owner's contract): Techcombank home loans and Vietnamese interest rules, summarised in §3.

Lines marked **(owner)** were said or confirmed by the owner in the brainstorm on 2026-12-02. Lines marked **(my call)** were proposed by the writer; the owner may overrule them.

> **The 11 Phase 2 rules in issue #123 apply unchanged.** In short: additive migrations only (new tables and indexes; never a column on an existing table); do not edit the group money code listed in the issue; never edit or delete an existing test; at most 50 queries per request and inside the daily row limits; nothing new visible or reachable with the personal switch off; personal data private; hand-written SQL migrations (next free number `0044`; `0043` went to group multi-currency #167); money is whole numbers; no push, SMS or email about personal money; do not use the name "ledger", and not "loan" alone for code that could be confused with Phase 1 person-to-person loans in the direct group (use `personal_loan…` / `contractLoan…`); same screens in `apps/web` and `apps/zalo`.

---

## 1. Intent

The owner has a 4.000.000.000₫ house loan from Techcombank, in **two contracts**; one is a "bonus" contract with a lower rate. Their wife is on one contract and pays a monthly amount the owner does not control. **(owner)**

To the owner, paying the loan has two parts **(owner)**:

1. **Interest** is a hard bill: the bank sets the amount and the exact day.
2. **Principal** is theirs to time. They can pay it back whenever they want, or keep the money in savings when savings earn more than the loan costs. They check and compare rates themselves each quarter and decide; the app does not decide this. **(owner)**

The risk they guard against today with a flat 40.000.000₫ a month into the house fund: **several months with no income while the base rate goes up**. The planner replaces that flat number with one worked out from the loan: the house fund always holds **at least 12 months of interest** at a stressed rate, and only money beyond that is free for principal or savings. **(owner: 12 months; the flat 40M was a placeholder from #122)**

The planner **extends the #122 distribution**: the house line in the payday plan is worked out from the loan and the adopted plan, so the two screens never disagree. **(owner)**

The issue's suggested-schedule features stay in (spare estimate, suggested plans, comparing plans, adopting one). **(owner: "include that here")** The owner stays the judge: they can change the payday distribution or skip a planned principal payment at any time, and the planner recalculates.

## 2. Goals, non-goals, anti-goals

### Goals
1. Enter **several loans** (both contracts now, a future loan later) as their contracts and statements say (§4). **(owner: "my next loan")**
2. **What is owed now** per loan and in total: principal left, interest built up so far, next interest date and amount (§5).
3. **Payments** recorded against a loan, split into principal and interest; from a wallet (ordinary transaction) or from **outside** (the wife's payments) (§6). **(owner)**
4. **Correct from the bank's figures at any time**; the bank's figures always win (§5.4). **(issue req. 2)**
5. **The contract schedule**: each future due date with payment, principal part, interest part and balance after (§5.3).
6. **Interest cover**: the house fund's target is 12 months of interest at a stressed rate, kept current (§7). **(owner)**
7. **What can be spared** each month, estimated from history and overridable (§8).
8. **Suggested plans** compared side by side ("Chỉ theo hợp đồng", "Thoải mái", "Nhanh nhất"), each with monthly amount, end date and total interest; **adopt** one (§9).
9. **Stays current**: a recorded payment, a rate change or a changed spare amount recalculates and says what changed (§9.4).
10. Plain statement that figures are estimates from the owner's own entries; the bank's statement is the authority (issue req. 14).

### Non-goals
- Deciding between paying principal and keeping money in savings; no savings-rate input. **(owner)**
- Loans between friends (Phase 1 direct group). Applying for or comparing loans. Market or rate forecasts. Moving money.
- Reading the bank's app, PDFs or messages. The owner types the figures.
- Currencies other than VND for loans. **(my call; both loans are VND)**

### Anti-goals (a failure even if it works)
- A suggested month that takes more than the spare amount minus the margin (issue req. 10).
- The interest cover silently short after a rate change.
- The loan screen and the payday plan giving different house amounts.
- Treating the wife's payments as the owner's money, or as coming out of the owner's wallets.
- Any figure presented as the bank's truth.

## 3. How a Techcombank home loan works (research, not confirmed for this loan)

- **Rate** = **lãi suất cơ sở** (base rate, set by the bank, reset on a fixed period) + **biên độ** (margin, fixed in the contract); often a fixed preferential rate first. The owner's words: a "yearly interest" (may never change) plus a "floating interest" (changes about once a year); on the bonus contract floating is 0. **(owner)** The app stores a rate as **two parts added together** and does not need to know which is which.
- **Interest by law** (Circular 14/2017/TT-NHNN): accrues **daily on the outstanding principal**, year = **365 days**: `interest = Σ balance × annual rate × days / 365`. A prepayment lowers interest from that day on. This matches what the bank told the owner. **(owner + research)**
- **Early-repayment fee**: set by the contract, often % by loan year. Not on the owner's current loans; a future loan may charge a fee when paying **over a certain amount**. **(owner)**
- **Co-borrowers**: the bank applies any money paid into the loan; it does not track who paid.

**Still unknown until the owner checks Techcombank Mobile → Vay** (expected 2026-12-02; not a blocker **(owner)**): each contract's amount, start date, term, interest due day and frequency (monthly or yearly), principal schedule (if any), current rate parts, reset date, and which contract the wife pays. The model below covers every combination; the bank figures become test fixtures (§12).

## 4. A loan

Each contract is one loan. **(my call: the bonus contract is just a second loan with its own rate)**

- **Name** and **lender** (free text, e.g. "Techcombank – HĐ chính").
- **Amount borrowed** and **start date** (disbursement). **End date** (term end; principal must be zero by then).
- **Interest dates**: **weekly** on a weekday, **monthly** on day N, **yearly** on a month and day, or a custom list of dates (the owner has had weekly and monthly contracts before; the current Techcombank one is yearly). Interest for a period is due on its date. **(issue req. 1)**
- **Principal schedule** **(my call: all three, since a future loan may differ)**:
  - **Free**: none required before the end date (the owner's description of their loan **(owner)**);
  - **Equal principal**: a fixed amount on each interest date (gốc đều, dư nợ giảm dần);
  - **Annuity**: a fixed total each period, recomputed after a rate change or prepayment (niên kim);
  - optionally a **grace end date** before which no principal is due.
- **Rate history**: a list of `(from date, part A %, part B %)`; the rate on a day is A + B from the latest entry on or before it. The owner adds an entry when the bank changes a rate. Stored in **basis points × 100 (millionths)** so 9,95% is exact. **(my call)**
- **Early-payment terms**: allowed or not; a list of fee tiers `(from loan month, fee %)`; an amount per loan year that is **fee-free** (fee only on the part above it) **(owner: "over a certain amount")**; a minimum prepayment. All optional; empty = free.
- **Who pays**: the owner, or **someone else** (the wife). A loan paid by someone else is shown for total debt only and left out of plans and cover (§15 L2). **(owner)**
- **House fund**: the wallet that holds money for this loan (a #122 fund wallet). Several loans can share one. **(my call)**

## 5. Arithmetic (pure functions in `libs/shared/core`, new file e.g. `contractLoan.ts`)

All amounts are integer VND. Rates may be used in floating point inside, but every amount that leaves a function is an integer.

### 5.1 Interest for a period
For a period `(from, to]` split at every balance change (payment) and rate change: `Σ round?(balance × rate × days / 365)`. **Rounding: compute the exact sum for the period, round once to whole ₫ (half up).** **(my call; adjust to match the bank's statement in §12 — the statement test decides)** Day count: skip the first day, count the last (Circular 14 allows either; the builder makes it a loan setting defaulting to this, if the statement shows the other).

### 5.2 State on a day
Replay from the start date (or from the latest **bank figure**, §5.4): payments reduce principal by their principal part; interest accrues per §5.1; interest paid clears interest due. Output: principal left, interest built up since the last interest date, interest overdue (if any), next interest date and its projected amount.

### 5.3 Schedule
From today to the end date: one row per interest date with payment, principal part, interest part, balance after. Uses the current rate for all future periods (the "contract schedule"); the stressed rate for the cover (§7). For **Free** principal the contract schedule pays all principal on the end date.

### 5.4 Bank figures win
The owner can enter a **bank figure** for a loan: a date, the principal left, and optionally the interest due for the current period. Replays start from the latest bank figure. When a bank figure differs from what the app computed for that date, the loan shows the difference once ("Ngân hàng: … · App: … · lệch …", REVIEW). **(my call)**

### 5.5 Prepayment
`prepay(loan state, amount, date)` → fee (tiers, fee-free allowance, minimum), new state. After a prepayment: Free → nothing else changes; Equal principal → **same end date, smaller principal per period**; Annuity → **same end date, smaller payment**. A setting "rút ngắn thời hạn" (shorten the term instead) per loan. **(my call; Techcombank's default is unknown, §3)**

### 5.6 Interest saved / sooner
Compare two schedules: total interest difference and end-date difference.

## 6. Payments

- **From the owner**: ordinary personal transactions out of a wallet (usually the house fund), one per part (interest, principal, fee), **linked to a loan** in a new table. **The owner picks each part's category** from their own list (no new fixed categories), and **whether it counts in reports** (the existing per-transaction "exclude from reports"). The app remembers both per loan and part as the next default. The app **adds tags** using the existing tags: one for the contract (e.g. `#HĐ-chính`) and `#Lãi` / `#Gốc` (and `#Phí`), created on first use. Recorded only from the loan page (§10.3). **(owner, 2026-12-02)**
- **One part per payment, recorded through the existing "+" entry screen** (`EntryPage`). An expense gets a **"Khoản vay ngân hàng"** row (like the event row): pick the loan and **Trả gốc / Trả lãi** (no "both": paying both means recording twice). Choosing it applies the category, report choice and tags remembered for that loan and part. The amount is typed; for interest the app's estimate is a **reference line only**, never prefilled. The loan page's "Ghi khoản trả" and its Sắp tới rows open the same "+" screen with the loan and part already chosen (URL params, as `?planned=` does today). Keep it clearly apart from the Phase 1 "Vay / nợ" tab (friends' loans). **(owner, 2026-12-02)**
- **From outside** (the wife): a loan payment with no transaction and no wallet, marked "người khác trả" (REVIEW). Recorded by hand, or as an expected payment each month the owner ticks when the bank figure confirms it. It reduces the loan but never touches the owner's wallets or reports. **(owner: not in their control; my call: how it is recorded)**
- If the review inbox (#118) captures a bank-debit message, matching it to a loan is **not** in this ticket. **(issue)**

## 7. Interest cover and the house fund

- **Cover** for a fund = Σ over the owner's own loans (not the wife's, §15 L2) of the interest due in the next **12 months**, computed on today's principal with the rate **raised by a stress margin** (default **+2 percentage points**) — **both the 12 months and the stress margin are editable** on the house fund's page ("Cách tính mục tiêu") **(owner)**. **(owner: 12 months and the wife's contract left out; my call: +2 points)**
- Interest coming due inside the next 12 months is part of the cover, not extra: the fund pays it from the cover and the cover tops itself back up.
- The cover becomes the fund's **target** in #122, **fill first** (priority fund), no due date. It is **supplied at read time** from the loan, not typed: the #122 input assembly (`apps/api/src/personal/allocationRun.ts`, not `allocationSuggest.ts`) asks the loan code for the settings of any fund wallet linked to a loan and uses them **instead of** the stored `personal_alloc_wallets` row: target = cover + principal collected for the next bank payment (below), priority on, no due date. The stored row is left untouched (unlinking restores it). **No change to the #122 arithmetic.** **(owner: #122 note §12; my call: override at read time)**
- **Principal collected but not yet paid** sits in the same fund wallet. So that it never makes the cover look full, the supplied target is cover + that collected amount (the sum of the adopted plan's principal-line amounts confirmed into the fund since the last principal payment to the bank). When the principal is paid, both the wallet and the target drop together. **(my call)**
- The #122 fund editor shows a loan-linked wallet's target as read-only "Tính từ khoản vay" (REVIEW) with a link to the loan. **(my call)**
- When the rate changes or principal goes down, the cover is recomputed; if the fund is now short, the loan screen and the next payday suggestion say by how much.
- The flat 40M fixed line is replaced by: priority-fund top-up (the cover) + the adopted plan's principal line (§9.3). The owner removes the old fixed line by hand; the plan screen offers to when a plan is adopted. **(my call)**

## 8. What can be spared

- From the #115 monthly sums: per month, income − spending, **excluding** transfers, loan principal and interest payments, and money moved by the #122 distribution. **(my call: so the loan does not count against itself)**
- Shown as the median of the last 6 complete months (or all available), with each month listed so irregular months (Tết, a yearly bill, a yearly interest payment) are visible and can be **left out** by the owner. **(my call: median)**
- With fewer than **3** months: "Ước tính còn yếu" (REVIEW) and a typed figure is required. **(issue req. 7)**
- The owner can always **type** the figure instead. Stored per user.
- **Safety margin**: an amount kept back each month (owner sets; default 0). Emergency fund staying at target is already guaranteed by #122 priority funds; the planner only reads whether it is full and warns if not. **(my call)**

**Available for the loan each month** depends on how the current distribution plan funds the loan: off the top, or as a share (§15 L1). **(owner)**

## 9. Plans

### 9.1 The three plans
All plans first keep the cover full (§7) and pay every required interest and principal amount.

- **Chỉ theo hợp đồng** (contract only): no extra principal.
- **Thoải mái** (comfortable): 50% of available each month goes to extra principal. **(my call: 50%, editable)**
- **Nhanh nhất** (fastest): 100% of available.

Optionally a fourth "Tự đặt" (custom) with a typed monthly amount. **(my call)**

Each shows: monthly amount to the house fund, end date, total interest from today, interest saved and months sooner than contract only, and the first 12 months as rows. Labels REVIEW.

### 9.2 When extra principal goes to the bank
Money for extra principal collects in the house fund and is **paid on each interest date** (one bank trip; for a yearly-interest loan this is yearly). A per-plan option pays it **monthly** instead. Extra principal goes to the **highest-rate** loan first (after fees), so the bonus contract is paid last. **(my call)**

### 9.3 Adopting a plan
- The plan's **extra-principal** amount per payday becomes a **fixed line** in the current #122 plan into the house fund, with a worked-out amount. The cover top-up is **not** in this line; it comes through the priority fund (§7), so nothing is paid twice. The plan screen shows the two together as the house amount. Its first payday after adoption uses it. **(owner: "seems so"; my call: the split)**
- The plan's bank payments (required interest and extra principal) are listed on the loan page under **Sắp tới**, computed live, and recorded from there (§10.3). They are **not** put into "to confirm". The app never pays. **(owner, 2026-12-02 shape; replaces issue req. 12's "to confirm")**

### 9.4 Staying current
On a recorded payment, a new rate entry, a bank figure, or a changed spare figure: recompute and show a one-line "đã thay đổi" note on the loan screen (e.g. "Lãi suất 10,5% → 11,2%: quỹ cần thêm 3.400.000₫; kết thúc trễ 2 tháng", REVIEW). Skipping a planned principal payment (because the owner kept it in savings) is a normal change, not an error. **(issue req. 13)**

### 9.5 The guarantee
No month of any suggested plan sends more to the house fund than **available** (§8) plus the cover top-up, and the cover top-up is capped by the #122 priority cap. Tested (§12).

**Required payments win.** If a required interest or principal payment is larger than available + the cover, the plan still shows it and marks that month **"thiếu …"** (short by …, REVIEW) in red, so the shortfall is visible; it never quietly stretches anything. The guarantee test excludes required payments and checks only the extra principal. **(my call; only a future loan with scheduled principal can hit this)**

## 10. Screens (shaped with /impeccable on 2026-12-02)

Mode: **Operate**, inside the existing Friendly Ledger world (DESIGN.md); no new visual direction. Phones first at 375px; real components, wrappers first; Vietnamese first, new lines `// REVIEW`. Mockup: `docs/superpowers/mockups/loan-planner/1-compare-plans.png` (option A chosen; illustrative numbers).

**Job.** The owner opens this a few times a month on the phone: to see how much is still owed and when it ends, to record a bank payment, and each quarter to re-check the plan. Success = they trust the numbers enough to replace their flat 40M.

1. **Entry: inside Kế hoạch.** **(owner)** The Kế hoạch screen (`AllocPlansScreen`, reached from the Sổ chi tiêu "Kế hoạch" row) gets a **"Khoản vay"** section: one white grouped row per loan (name, principal left in `tabular-nums`, meta "xong 03/2039"), and "+ Thêm khoản vay". No new top-level row on Sổ chi tiêu.
2. **Loan page** — hero is **principal left + end date** **(owner)**: summary card with "Còn nợ gốc" as the one display-size amount (Ink: a debt you hold is not money in/out this moment), and "Xong nợ 03/2039 theo kế hoạch Thoải mái" under it. Then, in order:
   - **Sắp tới** list: next interest date and amount; planned extra principal payments of the adopted plan; each row has a "Ghi" action that opens the record sheet prefilled.
   - **Quỹ nhà** row: cover status ("Đủ 12 tháng lãi" in Leaf, or "Thiếu 3.400.000₫" in Turmeric with words), opens the fund wallet.
   - **Lãi suất** row: "9,5% (7,0% + 2,5%)", pen icon → add a rate change (date, two parts).
   - The one-line "đã thay đổi" note (§9.4) as a Jade Mist note when something just changed.
   - **Đã trả** list (payments, newest first, principal/interest split on the meta line; "người khác trả" rows marked with a neutral pill).
   - Ghost actions: "Nhập số liệu ngân hàng", "Lịch theo hợp đồng" (the contract schedule rows), "Kế hoạch trả nợ".
   - Primary bottom bar: **"Ghi khoản trả"**.
   - The advice line once, muted.
3. **Ghi khoản trả** = the existing **"+" Thêm giao dịch** screen with a "Khoản vay ngân hàng" row (loan picker + Trả gốc / Trả lãi switch, hint line under it); category, wallet (default the house fund), report choice and date as usual; "Người khác trả" is a choice in the loan row that saves a loan payment with no wallet transaction. Opened from "+" (owner adds the loan row) or from the loan page (prefilled). **(owner)**
4. **Kế hoạch trả nợ** — **option A, stacked cards** **(owner)**: the spare-money card on top (amount, "Trung vị 6 tháng · giữ lại …", "Sửa" opens the months list where months can be left out or a figure typed; weak-estimate state when < 3 months); "So sánh" label; one white card per plan (name; rows: Trả thêm gốc / tháng, Xong nợ, Tổng lãi; a Leaf line "Bớt … lãi · xong sớm …" except on contract only); the adopted card carries an accent outline and "Đang dùng" pill; tapping a card selects it and expands its next 12 months; bottom primary "Áp dụng “<plan>”" (disabled on the adopted plan). A "Tự đặt" card holds an amount field.
5. **Loan form** (own route, from "+ Thêm khoản vay" and the loan page's pen): name, lender, amount, start and end dates, interest dates (monthly day / yearly date / list), principal mode, first rate entry (two parts), house fund wallet picker, "Người khác trả" switch; collapsed "Nâng cao": early-payment terms, shorten-on-prepay, day count.
6. **Nhập số liệu ngân hàng** (`Sheet`): date, principal left, interest due (optional); after saving, a one-line difference vs the app's figure.

**States:** no loan (EmptyState in the Khoản vay section with one line and "Thêm khoản vay"); loan with no payments; cover short; rate just changed; estimate weak (< 3 months: card asks for a figure, plans disabled until given); required payment larger than available ("thiếu" in Lychee with words, §9.5); loan paid off (hero "Đã trả xong" in Leaf, plans hidden); "người khác trả" loan (no plans, no cover, history and principal only); loading skeletons; inline save errors.

**Anti-goals for the screens:** a bank-app look (dense tables of figures; the contract schedule is a grouped list, not a grid); accent colour on any amount; more than one primary per view; the plan comparison hiding the end date or total interest.

## 11. Data (migration `0044`, new tables only)

Names are suggestions. All rows carry `user_id`; every query filters by it.

- `personal_contract_loans` (id, user_id, name, lender, principal, start_date, end_date, interest_schedule json (monthly day / yearly mmdd / dates), principal_mode `free|equal|annuity`, grace_end null, shorten_on_prepay 0/1, day_count, paid_by `owner|other`, other_payer_name null, other_amount null, other_day null, fund_wallet_id null → personal_wallets, archived_at null, created_at, updated_at).
- `personal_contract_loan_rates` (id, loan_id, user_id, from_date, part_a_micro, part_b_micro).
- `personal_contract_loan_fees` (loan_id, user_id, from_month, fee_bps; plus fee_free_per_year and min_prepay on the loan row).
- `personal_contract_loan_payments` (id, loan_id, user_id, date, transaction_id null → personal_transactions, principal, interest, fee, source `wallet|other`).
- `personal_contract_loan_figures` (id, loan_id, user_id, date, principal_left, interest_due null).
- `personal_loan_planner` (user_id pk, spare_override null, margin, excluded_months json, stress_bps default 200, adopted_plan json null, updated_at).

API under `/me/personal/loans/…`, behind `requirePersonal`; another user's id → 404.

## 12. Tests and done-when

- Pure functions with tests: fixed rate; a rate change mid-period; an early payment with a fee (tiers + fee-free allowance + minimum); yearly interest dates; free / equal / annuity principal; a bank figure overriding the replay; the cover with a stress margin. **(issue)**
- **Matches the bank**: the owner's Techcombank figures for **at least three due dates** become a fixture; the computed interest matches to the ₫. If it doesn't, adjust rounding/day count (§5.1), not the test.
- **Never short**: property test that no month of any plan exceeds available + cover top-up. **(issue)**
- The #122 suggestion with a loan-linked fund uses the loan's cover as target; `allocationSuggest.ts` unchanged (test).
- Switch off → nothing new on screen or via the API; second account → 404 on every route.
- `npm test`, `npm run typecheck`, `npm run lint`, e2e `golden-path` and `walkthrough` pass.
- The owner sees each plan's end date and total interest and adopts one; the payday plan then shows the same house amount.

## 13. Cost (rule 4)

| Action | Queries | Rows read | Rows written |
|---|---|---|---|
| Loans list / detail | ≈ 6 (loans, rates, fees, payments, figures, fund wallet values) | tens–hundreds (payments grow ~24/yr/loan) | 0 |
| Plans | above + #115 monthly sums (≈ 3) | + 6–12 month rows | 0 |
| Adopt | ≈ 6 + 1 batch | small | ≈ 1 + 12–24 planned items + 1 plan line |
| Record payment / rate / figure | ≈ 3 | small | 1–2 |
| Payday suggestion | +3 (loans linked to fund wallets, rates, payments) | small | 0 |

## 14. Left to the builder

File and component names, exact table/column names, JSON vs child rows for the interest schedule, the replay's internal shape, where the cover is plugged into the #122 input assembly (outside `allocationSuggest.ts`), chart/table details.

## 16. Owner decisions from the demo (2026-12-02)

| # | Decision | Source |
|---|---|---|
| L5 | Payment parts use **categories the owner picks**, not new fixed categories; the app tags them (contract + Lãi/Gốc/Phí) with the existing tags feature. | owner |
| L6 | **Counting in reports is the owner's choice** per part (remembered per loan). Defaults on first use: interest counts, principal does not. | owner (choice); my call (defaults) |
| L7 | **Quỹ nhà is an ordinary wallet**, marked as a #122 fund and linked to the loan. No new wallet type. | owner asked; my call |
| L9 | **Payments are recorded one part at a time** (gốc or lãi; no "both"), each amount typed; no automatic split; the interest estimate is a hint only. | owner |
| L10 | **Payments go through the existing "+" entry screen** with a loan row, not a separate sheet. | owner |
| L11 | **Interest interval** can be weekly, monthly, yearly or custom dates. | owner |
| L8 | **Stress margin and months of cover are editable** per house fund (defaults +2 points, 12 months). | owner |

Demo: `docs/superpowers/mockups/loan-planner/2-whole-flow.html`.

## 15. Owner decisions from the builder check (2026-12-02)

| # | Decision | Source |
|---|---|---|
| L1 | **Both ways of funding extra principal are supported, chosen per #122 distribution plan** (the owner already switches between plans). **Off the top**: the loan plan's extra principal is a fixed line before the percentages (like today's 40M); "available" (§8) = spare − margin − other fixed lines. **As a share**: the house fund is a percentage line in the distribution plan; "available" = that line's expected amount (its percentage of spare − margin − fixed lines), so the percentages are never squeezed. In both, the 12-month cover tops up first as a priority fund (§7). Adopting a loan plan (§9.3) writes the fixed line only in off-the-top distribution plans; in share plans it only reads the share. | owner |
| L2 | **The wife's contract is left out**: no extra principal is ever suggested for it, it is not in the cover, and nothing she pays counts as the owner's money or reduces the owner's contract(s). It is still entered as a loan ("người khác trả") so the total debt is visible. Plans compute for the owner's own contract(s) only. | owner |
| L3 | **Fixed distribution day**: a #122 distribution plan can be triggered on a fixed day of the month (new trigger option next to the income trigger), preparing the payday suggestion that day. The owner can still open the distribution page earlier and run it by hand. This adds a trigger value; the #122 arithmetic is unchanged. Stored in a new table keyed by plan (rule 1: no column on an existing table). | owner (day); my call (storage) |
| L4 | **Required payments win** over the cap and show "thiếu" (§9.5); principal collected for the next bank payment is added to the cover target (§7); a linked loan overrides the fund's stored settings at read time (§7). | my call |
