# Loan planner

Date: 2026-12-02 (revised 2026-12-05 after manual test) · Issue: [#123](https://github.com/NguyenVuNhan/Coin-crew/issues/123) (Phase 2 · Stage 3 · sub-task 12 of 12; epic #55) · Blocked by #122 (merged).

Builds on: `2026-11-29-distribution-and-payday-suggestion-design.md` (#122: plans, fixed lines, funds, the payday suggestion, `libs/shared/core/src/allocationSuggest.ts`), `2026-11-27-recurring-transactions-design.md` (#117: rules, "to confirm", `personal_planned_items`), `2026-11-24-reports-spending-and-income-design.md` (#115: monthly income and spending sums), `2026-11-16-wallets-and-transactions-design.md` (#113).

Background research (public sources, not the owner's contract): Techcombank home loans and Vietnamese interest rules, summarised in §3.

Mockup: `docs/superpowers/mockups/loan-planner/3-planner-v2.html` (owner: "looks right").

Lines marked **(owner)** were said or confirmed by the owner in the brainstorms on 2026-12-02 and 2026-12-05. Lines marked **(my call)** were proposed by the writer or builder; the owner may overrule them.

> **The 11 Phase 2 rules in issue #123 apply unchanged.** In short: additive migrations only (new tables and indexes; never a column on an existing table); do not edit the group money code listed in the issue; never edit or delete an existing test; at most 50 queries per request and inside the daily row limits; nothing new visible or reachable with the personal switch off; personal data private; hand-written SQL migrations (next free number `0046`; `0043`–`0045` went to group multi-currency #167, wallet currencies #169 and imports #172); money is whole numbers; no push, SMS or email about personal money; do not use the name "ledger", and not "loan" alone for code that could be confused with Phase 1 person-to-person loans in the direct group (use `personal_loan…` / `contractLoan…`); same screens in `apps/web` and `apps/zalo`.

---

## 1. Intent

The owner has a 4.000.000.000₫ house loan from Techcombank, in **two contracts**; one is a "bonus" contract with a lower rate. Their wife is on one contract and pays a monthly amount the owner does not control. **(owner)**

To the owner, paying the loan has two parts **(owner)**:

1. **Interest** is a hard bill: the bank sets the amount and the exact day.
2. **Principal** is theirs to time. They can pay it back whenever they want, or keep the money in savings when savings earn more than the loan costs. They check and compare rates themselves and decide; the app does not decide this. **(owner)**

The risk they guard against with Quỹ nhà: **several months with no income while the base rate goes up**. The house fund holds **at least 12 months of interest** at a stressed rate, kept up to date with a clear message whenever it needs a top-up. **(owner: 12 months; "keep it, I will update later")**

In day-to-day use, the owner uses the planner for three things **(owner, 2026-12-05)**:

1. **Know the interest bill in advance.** Pre-calculate the interest due at the end of each interest period, based on the principal actually still owed (after the payments he recorded). Periods can be a month, a year, or several years (some contracts bill interest once every 2 or 3 years).
2. **Set one monthly amount and see where it leads.** He puts a recurring amount toward the loan each month, either a fixed amount or a percentage of that month's income. The app splits it into "save for interest" and "pay principal", and shows when the loan would be finished if the principal part goes to the bank every month at today's rate.
3. **Decide himself between saving and prepaying.** He compares savings rates (published by banks/fintech apps) with the loan rate. The app does **not** take a savings rate as a planner input. Interest money always goes into a term deposit that matures a few days before the interest date; the app only **suggests** this (amount + "pick a term ending before <date>"). Recording deposits is a later ticket (#175).

## 2. Goals, non-goals, anti-goals

### Goals
1. Enter **several loans** (both contracts now, a future loan later) as their contracts and statements say (§4). **(owner: "my next loan")**
2. **Interest schedule** supports "every N months" and "every N years" (N = 1, 2, 3 …), plus weekly and explicit dates (§4). **(owner)**
3. **What is owed now** per loan and in total: principal left, interest built up so far, next interest date and amount (§5).
4. **Payments** recorded against a loan, split into principal and interest; from a wallet (ordinary transaction) or from **outside** (the wife's payments) (§6). **(owner)**
5. **Correct from the bank's figures at any time**; the bank's figures always win (§5.4). **(issue req. 2)**
6. **The contract schedule**: each future due date with payment, principal part, interest part and balance after (§5.3).
7. **Interest cover**: keep the Quỹ nhà 12-month stressed cover, with a clear message whenever it adds money (§7). **(owner: "keep it, I will update later")**
8. **One planner setting per user**: monthly amount, fixed (₫) or percentage of income (§8.1). **(owner)**
9. **Split and projection**: from that monthly amount, compute this month's interest saving and principal part, the estimated end date, and the next interest bills (§8.2). **(owner)**
10. **Distribution page (Gợi ý phân bổ)**: show a bullet-list summary, both on payday and before payday (§9). **(owner, wording in §9)**
11. Plain statement that figures are estimates from the owner's own entries; the bank's statement is the authority (issue req. 14).

### Non-goals
- Savings rates, deposit interest or deposit tracking in the planner (#175 later). **(owner)**
- Choosing between multiple plans or comparing plan scenarios.
- Moving money or paying the bank automatically. Payments are still recorded through "+".
- Early-payment fee UI (stays hidden; separate follow-up).
- Loans between friends (Phase 1 direct group). Applying for or comparing loans. Market or rate forecasts.
- Reading the bank's app, PDFs or messages. The owner types the figures.
- Currencies other than VND for loans. **(my call; both loans are VND)**

### Anti-goals (a failure even if it works)
- The app telling the owner whether to save or prepay. He decides.
- A planned amount that silently exceeds what was entered, or a principal part that goes negative without a visible warning.
- The interest cover silently short after a rate change.
- Two settings that both claim to decide the loan's payday amount.
- Treating the wife's payments as the owner's money, or as coming out of the owner's wallets.
- Any figure presented as the bank's truth.

## 3. How a Techcombank home loan works (research, not confirmed for this loan)

- **Rate** = **lãi suất cơ sở** (base rate, set by the bank, reset on a fixed period) + **biên độ** (margin, fixed in the contract); often a fixed preferential rate first. The owner's words: a "yearly interest" (may never change) plus a "floating interest" (changes about once a year); on the bonus contract floating is 0. **(owner)** The app stores a rate as **two parts added together** and does not need to know which is which.
- **Interest by law** (Circular 14/2017/TT-NHNN): accrues **daily on the outstanding principal**, year = **365 days**: `interest = Σ balance × annual rate × days / 365`. A prepayment lowers interest from that day on. This matches what the bank told the owner. **(owner + research)**
- **Early-repayment fee**: set by the contract, often % by loan year. Not on the owner's current loans; a future loan may charge a fee when paying **over a certain amount**. **(owner)**
- **Co-borrowers**: the bank applies any money paid into the loan; it does not track who paid.

**Still unknown until the owner checks Techcombank Mobile → Vay** (not a blocker **(owner)**): each contract's amount, start date, term, interest due day and frequency (monthly or yearly), principal schedule (if any), current rate parts, reset date, and which contract the wife pays. The model below covers every combination; the bank figures become test fixtures (§12).

## 4. A loan

Each contract is one loan. **(my call: the bonus contract is just a second loan with its own rate)**

- **Name** and **lender** (free text, e.g. "Techcombank – HĐ chính").
- **Amount borrowed** and **start date** (disbursement). **End date** (term end; principal must be zero by then).
- **Interest dates**: **weekly** on a weekday, **monthly** on day N (with optional `every`, integer 1–12, default 1), **yearly** on a month and day (with optional `every`, integer 1–5, default 1), or a custom list of dates. Examples: monthly every 1 (TCB monthly contract), yearly every 1 (current TCB, 25/12), yearly every 2 or 3. Interest dates for "yearly every N" run from the first interest date after the start date in steps of N years; "monthly every N" likewise in N-month steps, with month-end clamping. Interest for a period is due on its date. **(issue req. 1; owner: every N months/years; shape of the field is the builder's)**
- **Principal schedule** **(my call: all three, since a future loan may differ)**:
  - **Free**: none required before the end date (the owner's description of their loan **(owner)**);
  - **Equal principal**: a fixed amount on each interest date (gốc đều, dư nợ giảm dần);
  - **Annuity**: a fixed total each period, recomputed after a rate change or prepayment (niên kim);
  - optionally a **grace end date** before which no principal is due.
- **Rate history**: a list of `(from date, part A %, part B %)`; the rate on a day is A + B from the latest entry on or before it. The owner adds an entry when the bank changes a rate. Stored in **basis points × 100 (millionths)** so 9,95% is exact. **(my call)**
- **Early-payment terms**: allowed or not; a list of fee tiers `(from loan month, fee %)`; an amount per loan year that is **fee-free** (fee only on the part above it) **(owner: "over a certain amount")**; a minimum prepayment. All optional; empty = free. (UI stays hidden for now; separate follow-up.)
- **Who pays**: the owner, or **someone else** (the wife). A loan paid by someone else is shown for total debt only and left out of the planner, the split, and cover (§15 L2). **(owner)**
- **House fund**: the wallet that holds money for this loan (a #122 fund wallet). Several loans can share one. **(my call)**

## 5. Arithmetic (pure functions in `libs/shared/core`)

Implemented in `contractLoan.ts`, `contractLoanSchedule.ts`, `contractLoanPlan.ts`, and `contractLoanMonthly.ts`.

All amounts are integer VND. Rates may be used in floating point inside, but every amount that leaves a function is an integer.

### 5.1 Interest for a period
For a period `(from, to]` split at every balance change (payment) and rate change: `Σ round?(balance × rate × days / 365)`. **Rounding: compute the exact sum for the period, round once to whole ₫ (half up).** **(my call; adjust to match the bank's statement in §12 — the statement test decides)** Day count: skip the first day, count the last (Circular 14 allows either; the builder makes it a loan setting defaulting to this, if the statement shows the other). A 2- or 3-year period simply spans more segments.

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

- **From the owner**: ordinary personal transactions out of a wallet (usually the house fund), one per part (interest, principal, fee), **linked to a loan** in a new table. **The owner picks each part's category** from their own list (no new fixed categories), and **whether it counts in reports** (the existing per-transaction "exclude from reports"). The app remembers both per loan and part as the next default. The app **adds tags** using the existing tags: one for the contract (e.g. `#HĐ-chính`) and `#Lãi` / `#Gốc` (and `#Phí`), created on first use. **(owner, 2026-12-02)**
- **One part per payment, recorded through the existing "+" entry screen** (`EntryPage`). An expense gets a **"Khoản vay ngân hàng"** row (like the event row): pick the loan and **Trả gốc / Trả lãi** (no "both": paying both means recording twice). Choosing it applies the category, report choice and tags remembered for that loan and part. The amount is typed; for interest the app's estimate is a **reference line only**, never prefilled. The loan page's "Ghi khoản trả" and its Sắp tới rows open the same "+" screen with the loan and part already chosen (URL params, as `?planned=` does today). Keep it clearly apart from the Phase 1 "Vay / nợ" tab (friends' loans). **(owner, 2026-12-02)**
- **From outside** (the wife): a loan payment with no transaction and no wallet, marked "người khác trả" (REVIEW). Recorded by hand, or as an expected payment each month the owner ticks when the bank figure confirms it. It reduces the loan but never touches the owner's wallets or reports. **(owner: not in their control; my call: how it is recorded)**
- If the review inbox (#118) captures a bank-debit message, matching it to a loan is **not** in this ticket. **(issue)**

## 7. Interest cover and the house fund

- **Cover** for a fund = Σ over the owner's own loans (not the wife's, §15 L2) of the interest due in the next **12 months**, computed on today's principal with the rate **raised by a stress margin** (default **+2 percentage points**) — **both the 12 months and the stress margin are editable** on the house fund's page ("Cách tính mục tiêu") **(owner)**. **(owner: 12 months and the wife's contract left out; my call: +2 points)**
- Interest coming due inside the next 12 months is part of the cover, not extra: the fund pays it from the cover and the cover tops itself back up.
- The cover becomes the fund's **target** in #122, **fill first** (priority fund), no due date. It is **supplied at read time** from the loan, not typed: the #122 input assembly (`apps/api/src/personal/allocationRun.ts`, not `allocationSuggest.ts`) asks the loan code for the settings of any fund wallet linked to a loan and uses them **instead of** the stored `personal_alloc_wallets` row: target = cover, priority on, no due date. The stored row is left untouched (unlinking restores it). **No change to the #122 arithmetic (`allocationSuggest.ts`).** **(owner: #122 note §12; my call: override at read time)**
- **Top-up** = `max(0, cover − fund balance − this payday's interest savings)`, capped as before. **(my call: count this payday's saving so it is not funded twice)**
- **Message always shown** on the distribution summary: `"Quỹ nhà đã đủ 12 tháng lãi (lãi +2%) · không cần thêm"` or `"Quỹ nhà · thêm X để giữ đủ 12 tháng lãi (lãi suất mới Y% +2%)"` (REVIEW). **(owner: keep with a clear message)**
- The #122 fund editor shows a loan-linked wallet's target as read-only `"Tính từ khoản vay"` (REVIEW) with a link to the loan. **(my call)**
- When the rate changes or principal goes down, the cover is recomputed; if the fund is now short, the loan screen and the next payday suggestion say by how much.

## 8. The monthly amount and split

### 8.1 The monthly amount
> **Superseded by §17.1** (2026-12-06): the amount is a line of the allocation plan, per loan.

- Stored per user: mode `fixed` | `percent`, `amount` (₫) or `percent` (whole percent, 0–100; 1–100 when active). **(owner)**
- **Fixed:** the same amount every payday.
- **Percent:** on payday, that payday's actual income (if it is 0 or not in yet, fall back to the 3-month average and say so in the summary — **(my call)**) (the income the #122 distribution run already uses for the suggestion) × percent. Before payday and on the planner screen, the estimated income per period = **average of the last 3 complete months' income** (from the #115 monthly sums, transfers excluded). **(my call: 3-month average)**
- One amount covers all of the owner's own loans. The wife's contract (`paid_by = 'other'`) stays out of everything, as before.

### 8.2 The split: interest saving and principal
For each payday (the plan's fixed distribution day; or monthly on the 1st if there is no current plan/day — **(my call)**):

1. **Which bill:** a payday's interest saving goes toward the **first interest date strictly after the payday**.
2. **Interest saving** for a loan, for the **next** interest bill = `max(0, estimated bill − already saved) ÷ paydays left` before it, **rounded up to the next 1.000 ₫**. **(owner, 2026-12-05: option B; my call: round up to next 1.000 ₫)**
   - **Already saved** (§17.3 adds counted transfers to this typed amount) (`"Đã để dành cho kỳ này"`, REVIEW): one optional number per own loan the owner types and updates now and then; default 0. It is stored with the interest date it refers to (`{ amount, forDate }`) and is ignored once that date has passed (the next period starts at 0). It is not deposit tracking (#175).
   - **Paydays counted:** paydays `p` with (next payday from today, today included if today's run has not happened) ≤ `p` < interest date. A payday on or after the interest date belongs to the following bill. At least 1. **(my call)**
   - **Later bills** (projection only): already saved = 0 at the start of the period, divisor = paydays `p` with previous interest date ≤ `p` < interest date. **(my call)**
3. The estimated period interest uses the principal actually owed (recorded payments and bank figures, as today) and assumes the **planned principal parts are paid on each payday** at today's rate (latest rate entry). Because the saving depends on the principal and the principal part depends on the saving, solve it by iteration until it settles (to the đồng or a few rounds). **(my call; method left to builder)**
4. **Principal part** = monthly amount − Σ interest savings of all own loans. It first covers each loan's **contract-required** principal for that month, then the rest goes to the **highest-rate** own loan, then the next. The saving for a loan only changes at its period boundary or when the owner edits "already saved", so the principal part does not swing month to month. **(my call)**
5. **Contract-required principal** (equal/annuity loans) is part of the principal part; if the principal part is smaller than what the contract requires that month, show `"Chưa đủ gốc bắt buộc · thiếu …"` (REVIEW) and use the required amount in the projection.
6. If the monthly amount is **below the interest saving**: principal part = 0, show `"Chưa đủ để dành lãi · thiếu …/tháng"` (REVIEW), and the end date shows the contract end.
7. **Deposit suggestion** next to the interest saving: `"Gửi tiết kiệm kỳ hạn đáo hạn trước <interest date> (ví dụ <interest date − 5 days>)"` (REVIEW). **(owner: a few days before; my call: 5 days in the example)**

## 9. Distribution page (Gợi ý phân bổ)

- At the top of the suggestion, a **bullet list** summary. **(owner, wording)**
  - **On payday:** `"Thu nhập kỳ này: X"` · `"Phân bổ A để dành lãi <loan name>"` (+ `"→ gửi kỳ hạn đáo hạn trước <date>"`) · `"Phân bổ B trả gốc <loan name>"` · the Quỹ nhà cover line (§7) · `"Phân bổ C vào tài sản"`.
  - **Before payday:** `"Thu nhập ước tính mỗi kỳ: X (TB 3 tháng)"` · `"Có thể phân bổ A để dành lãi …"` · `"Có thể phân bổ B trả gốc …"` · cover line (§7) · `"Có thể phân bổ C vào tài sản"`.
- **Funding order** when income is short: interest savings → cover top-up → principal part → the plan's asset lines. **(my call: interest is a hard bill, the cushion protects it, principal is optional)** Display order follows the mockup.
- **Short income:** a part that is not fully funded shows its shortfall in the summary (`"Để dành lãi … · thiếu X"`, REVIEW); nothing is carried over automatically. The planner's end-date projection always assumes the full planned amount; the distribution page shows what actually happened. **(my call)**
- (§17.1 replaces this bullet.) The loan amounts are taken **off the top** before the plan's own lines; there is no longer a per-plan off-the-top/share choice for the loan. The #122 `"Số cố định lấy ra trước"` section on Kế hoạch stays for general fixed lines; only the loan-specific funding UI was removed. **(my call, owner to confirm)**
- **Destination wallet** for both the interest saving and the principal part: the loan's linked fund wallet (Quỹ nhà). The owner then moves interest money into a deposit and records bank payments through "+" as today. **(my call)**
- The fixed distribution day and manual run (§15 L3) stay.
- **API response shape:** `SuggestResponse.loanSummary` is optional (`undefined` is treated as `null`) so existing #122 client tests stay untouched. **(my call)**

## 10. Screens

Mode: **Operate**, inside the existing Friendly Ledger world (DESIGN.md); no new visual direction. Phones first at 375px; real components, wrappers first; Vietnamese first, new lines `// REVIEW`. Mockup: `docs/superpowers/mockups/loan-planner/3-planner-v2.html`. Phone and desktop, web and Zalo. After the build: Impeccable critique then audit, fix findings **(owner rule)**.

**Job.** The owner opens this a few times a month on the phone: to see how much is still owed and when it ends, to record a bank payment, and to check or adjust the monthly loan amount and payday split.

1. **Entry: inside Kế hoạch.** **(owner)** The Kế hoạch screen (`AllocPlansScreen`, reached from the Sổ chi tiêu "Kế hoạch" row) gets a **"Khoản vay"** section: one white grouped row per loan (name, principal left in `tabular-nums`, meta `"xong 03/2039"`), a link to the planner, and `"+ Thêm khoản vay"`. No new top-level row on Sổ chi tiêu.
2. **Loan page** — hero is **principal left + end date** **(owner)**: summary card with `"Còn nợ gốc"` as the one display-size amount (Ink: a debt you hold is not money in/out this moment), and the planner row showing `"35.000.000₫/tháng · xong 05/2036"` (or `"Chưa đặt"`). Then, in order:
   - **Sắp tới** list: upcoming interest date and estimated amount; each row has a `"Ghi"` action that opens the "+" entry screen prefilled.
   - **Quỹ nhà** row: cover status (`"Đủ 12 tháng lãi"` in Leaf, or `"Thiếu 3.400.000₫"` in Turmeric with words), opens the fund wallet.
   - **Lãi suất** row: `"9,5% (7,0% + 2,5%)"`, pen icon → add a rate change (date, two parts).
   - **Đã trả** list (payments, newest first, principal/interest split on the meta line; `"người khác trả"` rows marked with a neutral pill).
   - Ghost actions: `"Nhập số liệu ngân hàng"`, `"Lịch theo hợp đồng"` (the contract schedule rows), `"Kế hoạch trả nợ"`.
   - Primary bottom bar: **"Ghi khoản trả"**.
   - The advice line once, muted (`"ước tính · ngân hàng quyết định"`).
3. **Ghi khoản trả** = the existing **"+" Thêm giao dịch** screen with a `"Khoản vay ngân hàng"` row (loan picker + `Trả gốc / Trả lãi` switch, hint line under it); category, wallet (default the house fund), report choice and date as usual; `"Người khác trả"` is a choice in the loan row that saves a loan payment with no wallet transaction. Opened from "+" (owner adds the loan row) or from the loan page (prefilled). **(owner)**
4. **Kế hoạch trả nợ (planner screen, mockup screen 1)** — reached from the loan page and from Kế hoạch:
   - **Mỗi tháng dành cho khoản vay**: segmented `Số cố định` / `% thu nhập`, one amount field. In percent mode a line shows the estimated income it is based on (3-month average).
   - **Tháng này chia**: per own loan, `"Để dành lãi"` (amount, which interest date, that period's estimated interest, `"Đã để dành cho kỳ này"` input) + the deposit hint; then `"Trả gốc"` (the principal part, per loan if more than one).
   - **Xong nợ dự kiến**: month/year if the principal part is paid every payday at today's rate; under it the contract end and total remaining interest (plan vs contract).
   - **Kỳ lãi sắp tới**: the next two interest dates per own loan with their estimates. The first uses only recorded payments up to today plus planned principal parts until that date. Keep the `"ước tính · ngân hàng quyết định"` disclaimer.
   - **Máy tính nhanh** (optional, small sheet from the planner): amount, savings rate %, term (months), loan rate (prefilled with the current rate, editable) → savings interest earned vs loan interest saved by prepaying that amount for the same days. Nothing stored; no effect on the planner. **(owner: "can provide, not required")**
   - Recomputes live as the amount is typed (core runs in the browser; save on blur/confirm).
5. **Loan form** (own route, from `"+ Thêm khoản vay"` and the loan page's pen): name, lender, amount, start and end dates, interest dates (weekly / monthly day with interval / yearly date with interval e.g. `"mỗi 2 năm"` REVIEW / list), principal mode, first rate entry (two parts), house fund wallet picker, `"Người khác trả"` switch; collapsed `"Nâng cao"`: shorten-on-prepay, day count. (Early-payment fee fields stay hidden for now.)
6. **Nhập số liệu ngân hàng** (`Sheet`): date, principal left, interest due (optional); after saving, a one-line difference vs the app's figure.

**States:** no loan (EmptyState in the Khoản vay section with one line and `"Thêm khoản vay"`); loan with no payments; cover short; rate just changed; planner not set (`"Chưa đặt"`); percent mode with 0 income history (estimate 0, shown as such); monthly amount below interest saving (`"Chưa đủ để dành lãi · thiếu …/tháng"` in Lychee, principal 0); principal part below contract-required principal (`"Chưa đủ gốc bắt buộc · thiếu …"` in Lychee); income short on payday (shortfall shown in summary); loan paid off (hero `"Đã trả xong"` in Leaf); `"người khác trả"` loan (no planner, no cover, history and principal only); loading skeletons; inline save errors.

**Anti-goals for the screens:** a bank-app look (dense tables of figures; the contract schedule is a grouped list, not a grid); accent colour on any amount; more than one primary per view.

## 11. Data (migration `0046`, new tables only)

All rows carry `user_id`; every query filters by it. `apps/api/migrations/0046_personal_contract_loans.sql` is hand-written; `libs/api/db/src/schema.ts` follows by hand.

- `personal_contract_loans` (`id`, `user_id`, `name`, `lender`, `principal`, `start_date`, `end_date`, `interest_json` [weekly / monthly `{ day, every? }` / yearly `{ mmdd, every? }` / dates; missing `every` reads as 1], `principal_mode` `free|equal|annuity`, `grace_end` null, `shorten_on_prepay` 0/1, `day_count` `skip_first|skip_last`, `fee_free_per_year`, `min_prepay`, `paid_by` `owner|other`, `fund_wallet_id` null → `personal_wallets`, `archived_at` null, `created_at`, `updated_at`).
- `personal_contract_loan_rates` (`id`, `loan_id`, `user_id`, `from_date`, `part_a_micro`, `part_b_micro`).
- `personal_contract_loan_fees` (`loan_id`, `user_id`, `from_month`, `fee_bps`).
- `personal_contract_loan_payments` (`id`, `loan_id`, `user_id`, `date`, `part` `principal|interest|fee`, `amount`, `transaction_id` null → `personal_transactions`, `source` `wallet|other`, `created_at`).
- `personal_contract_loan_figures` (`id`, `loan_id`, `user_id`, `date`, `principal_left`, `interest_due` null).
- `personal_contract_loan_part_defaults` (`loan_id`, `user_id`, `part`, `category_id` null → `personal_categories`, `exclude_from_reports` 0/1, `tags_json`).
- `personal_loan_fund_settings` (`wallet_id` pk → `personal_wallets`, `user_id`, `cover_months` default 12, `stress_micro` default 20000, `updated_at`).
- `personal_loan_planner` (`user_id` pk, `mode` `'fixed'|'percent'`, `amount`, `percent` 0–100, `saved_json` keyed by loan id → `{ amount, forDate }`, `updated_at`). **(my call: `saved_json` in planner row)**
- `personal_alloc_plan_day_triggers` (`plan_id` pk → `personal_alloc_plans`, `user_id`, `day_of_month`, `updated_at`). **(my call: storage for L3)**

API under `/me/personal/loans/…`, behind `requirePersonal`; another user's id → 404.

## 12. Tests and done-when

- **Core**: fixed rate; a rate change mid-period; early payment with a fee (tiers + fee-free allowance + minimum); interval schedules (yearly every 2/3, monthly every 3) produce the right dates and period interest; free / equal / annuity principal; bank figure overriding the replay; cover with a stress margin; split solves to a stable result; interest saving rounded up to next 1.000 ₫; amount below saving → warning state, principal 0; required principal shortfall; end-date projection matches a hand-computed case; percent mode uses actual income on payday and the 3-month average otherwise; wife's loan ignored; CPU within the §13 budget (benchmark kept).
- **Matches the bank**: the owner's Techcombank figures for **at least three due dates** become a fixture; the computed interest matches to the ₫. If it doesn't, adjust rounding/day count (§5.1), not the test.
- **API**: planner GET/PUT (fixed and percent, validation, 404 for other users); distribution suggestion contains the summary items and funding order; cover top-up counts this payday's saving; `#122` suggestion with a loan-linked fund uses the loan's cover as target; `allocationSuggest.ts` unchanged (test); switch off → nothing new on screen or via the API; second account → 404 on every route.
- **Web**: planner screen states (fixed, percent, short), live recompute, distribution summary bullets on payday and before payday; style guard.
- **Seed & docs**: seed + `docs/manual-testing/seed-cheat-sheet.md` updated (planner at 35.000.000₫ fixed).
- `npm test`, `npm run typecheck`, `npm run lint`, e2e `golden-path` and `walkthrough` pass; then tunnel from the main worktree **(owner rule)**.

## 13. Cost (rule 4)

| Action | Queries | Rows read | Rows written |
|---|---|---|---|
| Loans list / detail | ≈ 6 (loans, rates, fees, payments, figures, fund wallet values) | tens–hundreds (payments grow ~24/yr/loan) | 0 |
| Planner (GET / PUT) | above + #115 monthly sums (≈ 3) + planner row | + 3–6 month rows | 0 (GET) / 1 (PUT) |
| Record payment / rate / figure | ≈ 3 | small | 1–2 |
| Payday suggestion | +3–4 (loans linked to fund wallets, rates, payments, planner) | small | 0 |

## 14. Left to the builder

File and component names, exact table/column names, JSON vs child rows for the interest schedule, the replay's internal shape, iteration method for the split, where the cover is plugged into the #122 input assembly (outside `allocationSuggest.ts`), where the distribution summary is computed (API vs web) as long as payday and before-payday use the same arithmetic, exact REVIEW copy, whether the quick calculator ships.

## 15. Owner decisions (2026-12-02 & 2026-12-05)

| # | Decision | Source |
|---|---|---|
| L2 | **The wife's contract is left out**: never included in the planner, the split, or the cover, and nothing she pays counts as the owner's money or reduces the owner's contract(s). It is still entered as a loan (`"người khác trả"`) so total debt is visible. | owner |
| L3 | **Fixed distribution day**: a #122 distribution plan can be triggered on a fixed day of the month (new trigger option next to the income trigger), preparing the payday suggestion that day. The owner can still open the distribution page earlier and run it by hand. Stored in a new table keyed by plan (rule 1: no column on an existing table); `#122` arithmetic unchanged. | owner (day); my call (storage) |
| L4 | **Linked loan overrides fund settings at read time** (§7); `allocationSuggest.ts` is unchanged. | my call |
| L5 | Payment parts use **categories the owner picks**, not new fixed categories; the app tags them (contract + `#Lãi`/`#Gốc`/`#Phí`) with the existing tags feature. | owner |
| L6 | **Counting in reports is the owner's choice** per part (remembered per loan). Defaults on first use: interest counts, principal does not. | owner (choice); my call (defaults) |
| L7 | **Quỹ nhà is an ordinary wallet**, marked as a #122 fund and linked to the loan. No new wallet type. | owner asked; my call |
| L8 | **Stress margin and months of cover are editable** per house fund (defaults +2 points, 12 months). | owner |
| L9 | **Payments are recorded one part at a time** (gốc or lãi; no "both"), each amount typed; no automatic split; the interest estimate is a hint only. | owner |
| L10 | **Payments go through the existing "+" entry screen** with a loan row, not a separate sheet. | owner |
| L11 | **Interest interval** can be weekly, monthly (every N months), yearly (every N years), or custom dates. | owner |
| L12 | **Single monthly amount** (fixed ₫ or % of income) replaces multi-plan comparison; split into interest saving + principal; bullet-list summary on Gợi ý phân bổ. | owner (2026-12-05) |
| L13 | **Interest saving formula**: `max(0, estimated bill − already saved) ÷ paydays left`, rounded up to the next 1.000 ₫. | owner (formula, option B); my call (1.000 ₫ round-up) |
| L14 | **Cover top-up counts this payday's interest savings** so it is not funded twice; clear status message always shown. | owner (keep with message); my call (offset) |
| L15 | **General `"Số cố định lấy ra trước"` section stays** on Kế hoạch for non-loan fixed lines; only the loan-specific funding UI was removed. | my call, owner to confirm |
| L16 | **`SuggestResponse.loanSummary` is optional** (`undefined` = `null`) so existing #122 tests remain untouched. | my call |

## 16. Follow-ups

- `#175` record term deposits.
- Early-payment fee UI (fields hidden; separate issue).

## 17. Revision 2026-12-06: the loan lives in the allocation plan; grouped payday confirm

**Owner, 2026-12-06** (mockup `docs/superpowers/mockups/loan-planner/5-confirm-flow.html`, "Seems so"). This section replaces §8.1, the "Already saved" bullet of §8.2, the off-the-top bullet of §9, and the planner's amount setting in §10. Where they disagree, this section wins.

### 17.1 The loan amount is a line of the allocation plan
- On Kế hoạch (`/allocation/plans`) a loan can be added to a plan in two ways (owner):
  - **"Số cố định mong muốn"** (REVIEW; new section): a fixed ₫ per payday.
  - **"Tỷ lệ mong muốn"**: a percent of that payday's income.
- **A loan's percent counts toward the plan's 100% total.** Its row says `"% thu nhập"` (REVIEW). On payday it takes that share of income off the top, and the remaining lines split the rest proportionally (holdings targets in `/distribution` and `allocationSuggest` normalize the non-loan lines to 100%). **(owner, 2026-12-07: replaces earlier call excluding percent loans from the 100% total)**
- One row per loan per plan. A loan is in either the fixed or the percent section, never both. Only own loans (`paid_by = 'owner'`), not archived and not paid off, can be added.
- **"Số cố định mong muốn" section:** it shows only when the plan has a fixed line: a #122 fixed line or a fixed loan. It lists loan rows, each with an amount field, plus one row for the #122 fixed lines that opens the existing fixed-line sheet (testid `alloc-adv-fixed`, its text still the fixed summary). When there is no fixed line, a single row "Thêm số cố định" (same testid) sits under the percent list. The "Số cố định lấy ra trước" row leaves "Nâng cao". **(owner: removed from Nâng cao; my call: the section exists only with content)**
- "Thêm vào kế hoạch" gets a **"Khoản vay"** tab. Picking a loan asks fixed ₫ or %, then the amount.
- The loan's amount is split per §8.2: interest saving first, the rest to principal. **Each loan is planned on its own amount** (no pooling across loans); a loan's own amount pays its own interest saving and principal. **(my call)**
- **Percent base:** on payday, that payday's income. Before payday and on the planner screen, the 3-month average (§8.1's estimate). Amount = `round(income × bps / 10000)`.
- Plans that are not current do not drive the planner. The planner and the payday suggestion read the **current** plan (or the plan being run, for the suggestion).

### 17.2 The planner becomes a view
- The planner screen has **no amount setting**. Per own loan it shows:
  - Loan in the current plan: the line ("35.000.000 ₫ mỗi kỳ" or "30% thu nhập ≈ X"), a link "Sửa trong kế hoạch" to `/allocation/plans`, the end date, the next interest bill, the progress of "Đã để dành", the saving per payday and the deposit hint, and the upcoming bills.
  - Loan not in the current plan: muted, with `"Thêm vào “Số cố định” hoặc “Tỷ lệ mong muốn” để bật kế hoạch."` and a button "Thêm vào kế hoạch phân bổ" to `/allocation/plans`. **(owner: not active unless added)**
- The quick calculator (§10) stays.

### 17.3 "Đã để dành" is counted (option A)
- **Counted:** confirmed `alloc_transfer` planned items with `transactionId` set and `dueOn` after the loan's last interest date (`state.lastInterestDate`, else the start date), whose `meta.parts` has `lineId = 'loan-int:<loanId>'`, joined to the live transaction. **(owner: option A)**
- **The amount counted per transfer** is `min(that part's amount, the transaction's amount)` when the transfer has several parts, and the transaction's amount when the interest part is its only part. An edited transaction counts its new amount. A deleted transaction no longer counts (the join drops it). **(my call)**
- **Plus the typed amount**, "Bạn nhập thêm (ngoài app)" (REVIEW): the stored `{amount, forDate}` from §8.2, for money saved outside the app. Same expiry rule.
- `alreadySaved` in §8.2 = counted + typed. The planner shows both parts and the list of counted transfers (date, amount).
- After the interest date passes, both reset for the next period (the counted part through `lastInterestDate`, the typed part through `forDate`).

### 17.4 Grouped payday confirm
- Accepting a suggestion still creates one waiting `alloc_transfer` per destination wallet (#122). New: **"Định kỳ & chờ xác nhận" shows the transfers from one accepted suggestion as one row** ("Phân bổ <date> · N chuyển khoản · total"). It is grouped by `meta.suggestionItemId`, else by `meta.planId + dueOn`. **(owner)**
- Tapping the row opens **`/allocation/confirm/:groupKey`**:
  - The §9 bullet summary of the group.
  - The transfers as **`TransactionRow`** rows (the "Giao dịch gần đây" component), each with a checkbox, checked by default.
  - Tapping a row opens the same edit as other waiting items (`/entries/new?planned=<id>`), which saves and confirms that transfer.
  - One button, "Xác nhận N chuyển khoản · total", confirms the checked transfers and skips (dismisses) the unchecked ones, through the existing `/planned/:id/confirm` and `/planned/:id/skip`, one by one, in order.
  - An error stops the run and shows what is left. **(owner: uncheck what you don't accept; my call: reuse the per-item endpoints, no batch API)**
- After accepting a suggestion, the app opens that confirm page.
- The home pill on "Định kỳ & chờ xác nhận" counts a group as one.

### 17.5 Data
- **New table** `personal_alloc_plan_loans` (in `0046`):
  - `plan_id` → plans, cascade.
  - `loan_id` → `personal_contract_loans`, cascade.
  - `user_id`.
  - `mode` `fixed`|`percent`.
  - `amount` integer null, `bps` integer null, `sort_order`.
  - Primary key (`plan_id`, `loan_id`).
  - Checks: fixed → `amount` ≥ 0 not null; percent → `bps` 1..10000 not null.
- **`personal_loan_planner`** drops `mode`, `amount` and `percent`. It keeps `saved_json` (the typed part) and `updated_at`.
- **API:**
  - `AllocPlanView.loans: AllocPlanLoanLineView[]` and `AllocPlanInput.loans?`, with `{ loanId, mode, amount, bps }`.
  - The planner GET returns per loan its plan line (or null), the counted transfers, the typed amount and its own result.
  - The planner PUT accepts only `alreadySaved`.

## 18. Revision 2026-12-06 (2): Saving wallets, yearly minimum, simpler loan pages

**Owner, 2026-12-06** (owner feedback on the tunnel build, plus answers: saved = wallet balance; target = next bill + 12-month cover; yearly minimum = principal; history = a filtered list). This section wins over §7, §10, §17.2 and §17.3 where they disagree.

### 18.1 A new wallet type: "Tiết kiệm" (saving)
- Wallet kind `saving`, next to `everyday` and `investment`, stored in `personal_wallet_settings.kind`. In the UI it is "Tiết kiệm" / "Saving". **(owner)**
- **On creation, a saving wallet declares exactly one goal:**
  - **Target:** an amount and a target date ("Đạt {amount} trước {date}"). Stored in the new table `personal_saving_goals`.
  - **Loan:** link it to one or more own loans. That sets each loan's `fund_wallet_id` to this wallet.
  - **(owner)** A saving wallet can be edited later to switch its goal.
- **The loan's fund wallet picker** (loan form and planner) lists **only saving wallets**, plus a "Tạo ví tiết kiệm" link. **(owner)** The API rejects a non-saving fund wallet with 422 on loan create/update.
- **Wallet page of a saving wallet:** a goal card.
  - **Target goal:** the balance against the target, the remaining amount, the date, and "≈ {amount}/tháng" until the date.
  - **Loan goal:** the **closest goal** is the next interest bill of the linked loans: "Lãi phải trả {date}: {bill}", the balance against the bill, and the deposit hint (§8.2 item 7). It keeps a second line for the **12-month stressed cover** (§7) with "Đủ"/"Thiếu {x}", as today on Quỹ nhà. **(owner: bill + cover)**
  - **Going over the goal is fine:** the card shows "Đã đủ" and no warning. **(owner)**
- The #122 priority-fund cover top-up in the distribution stays (§7, §9 cover line), now keyed on the linked saving wallet.
- A saving wallet with a target goal gets no distribution line in this round. **(my call; follow-up)**

### 18.2 "Đã để dành" = the saving wallet's balance
- **Saved:** for a loan, "Đã để dành" toward its next interest bill = the **balance of its linked saving wallet** (VND value). Money moved in by any means counts. Paying the bank from it lowers it. **(owner)**
- **Shared wallet:** when one wallet serves several loans, the balance goes first to the loan with the earliest next bill. **(my call)**
- **Removed:** §17.3's transfer counting, the typed amount ("Bạn nhập thêm"), the `personal_loan_planner` table and the planner PUT.
- **"Ghi số đã để dành trước đây"** (owner: a button on the planner): opens a sheet that sets the saving wallet's **starting amount** (`start_amount` and `start_date` through the existing wallet update). **(my call: the opening balance, so reports are not distorted)**

### 18.3 Yearly minimum principal
- **Loan field:** `min_principal_per_year` (₫, default 0), "Gốc tối thiểu mỗi năm" (REVIEW). **(owner: principal per year)**
- **Planning:** for every principal mode, a payday's required principal is at least `ceil(min_principal_per_year / 12)`, rounded up to 1.000 ₫. It joins §8.2's contract-required principal, and the existing "Chưa đủ gốc bắt buộc · thiếu …" warning covers it.
- **Shown in the loan planning config:**
  - the plan's loan row meta: "tối thiểu gốc {x}/năm";
  - the planner card: "Gốc tối thiểu: {x}/năm".
  **(owner)**

### 18.4 Planner and loan page clean-up
- **Planner:**
  - **Removed:** the interest progress bar (it moves to the loan page), the counted-transfers list, and the "Bạn nhập thêm" field.
  - **Kept:** the plan line, end date, saving and principal per payday, deposit hint and bills.
  - **Added:** the "Ghi số đã để dành trước đây" button (§18.2).
- **Loan page:**
  - **Added:** the "Lãi phải trả {date}" progress against the saving wallet balance.
  - **Changed:** the "Đã trả" list is replaced by a row "Xem các khoản đã trả", which opens `/transactions?tag=<the loan's tag id>`. The transactions screen reads `?tag=` as its tag filter. **(owner)**

### 18.5 Loan form
- **"Trả gốc"** (free / equal / annuity) is a dropdown (`NativeSelect`). **(owner)**
- **"Rút ngắn thời hạn khi trả trước"** is removed. Loans default to shorten (`shorten_on_prepay = 1`). **(owner)**
- **"Cách tính ngày"** is removed from the form (distill). It defaults to `skip_first`, and existing values are kept. **(owner: distill)**
- **New:** "Gốc tối thiểu mỗi năm" (§18.3).

### 18.6 Adding a loan to a plan picks its mode from where you start
- **From "Số cố định mong muốn":**
  - The add row (`alloc-adv-fixed`) opens the fixed-line sheet.
  - That sheet gains a "Khoản vay" list. Picking a loan adds it as **fixed**.
- **From "Tỷ lệ mong muốn" → "Thêm vào kế hoạch" → Khoản vay:** picking a loan adds it as **percent**, with no toggle. **(owner)**
- **Moving a loan:** a loan already in the other section is listed with "Chuyển sang …". Picking it moves the line, since a loan is in one section only (§17.1). This also fixes "can't add to Tỷ lệ mong muốn" when the loan is already fixed. **(owner bug)**

### 18.7 Data (in `0046`, unmerged)
- **New table** `personal_saving_goals`:
  - `wallet_id` PK → `personal_wallets`, cascade;
  - `user_id`;
  - `target_amount` integer ≥ 0;
  - `target_date` text;
  - `updated_at`.
- **`personal_contract_loans`:**
  - adds `min_principal_per_year` integer NOT NULL DEFAULT 0;
  - `shorten_on_prepay` DEFAULT 1.
- **Dropped:** `personal_loan_planner`.
- **API:**
  - `WalletKind` gains `'saving'`.
  - Wallet views carry `savingGoal: { targetAmount, targetDate } | null`, and wallet input accepts `savingGoal`.
  - `ContractLoanFundView` gains `nextBill: { date, amount, depositBefore } | null`.
  - The planner loan view drops `counted` and `typed` and gains `saved: number` and `fundWalletId`.
