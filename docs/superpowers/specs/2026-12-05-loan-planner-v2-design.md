# Loan planner v2: simpler planner

> Revises `docs/superpowers/specs/2026-12-02-loan-planner-design.md` (issue #123, PR #168) after the owner's manual test on 2026-12-05. That spec still holds for loans, rates, payments, bank figures, interest maths (§5), screens other than the planner, cost rules (§13) and the Phase 2 rules. **This document replaces its §8 (what can be spared), §9 (plans) and the parts of §7, §10, §11 and §16 that depend on them.** Mockup: `docs/superpowers/mockups/loan-planner/3-planner-v2.html` (owner: "looks right").

## 1. Intent

The first planner compared four plans built from an estimate of spare money and adopted one as a fixed payday line. In use it did not match how the owner works. He uses the planner for three things:

1. **Know the interest bill in advance.** Pre-calculate the interest due at the end of each interest period, based on the principal actually still owed (after the payments he recorded). Periods can be a month, a year, or several years (some contracts bill interest once every 2 or 3 years).
2. **Set one monthly amount and see where it leads.** He puts a recurring amount toward the loan each month, either a fixed amount or a percentage of that month's income. The app splits it into "save for interest" and "pay principal", and shows when the loan would be finished if the principal part goes to the bank every month at today's rate.
3. **Decide himself between saving and prepaying.** He compares savings rates (published by banks/fintech apps) with the loan rate. The app does **not** take a savings rate as a planner input. Interest money always goes into a term deposit that matures a few days before the interest date; the app only **suggests** this (amount + "pick a term ending before <date>"). Recording deposits is a later ticket (#175).

## 2. Goals, non-goals, anti-goals

**Goals**
- One planner setting per user: monthly amount, fixed (₫) or percentage of income. **(owner)**
- From it: this month's interest saving and principal part, the estimated end date, and the next interest bills. **(owner)**
- Interest schedule supports "every N months" and "every N years" (N = 1, 2, 3 …). **(owner)**
- The distribution page (Gợi ý phân bổ) shows a bullet-list summary, both on payday and before payday. **(owner, wording below)**
- Keep the Quỹ nhà 12-month stressed cover, with a clear message whenever it adds money. **(owner: "keep it, I will update later")**
- Remove what the new shape makes redundant (§9). **(owner)**

**Non-goals**
- Savings rates, deposit interest or deposit tracking in the planner (#175 later).
- Choosing between plans, adopting a plan, comparing scenarios.
- Moving money or paying the bank automatically. Payments are still recorded through "+".
- Early-payment fee UI (stays hidden; separate follow-up).

**Anti-goals**
- The app telling the owner whether to save or prepay. He decides.
- A plan amount that silently exceeds what was entered, or a principal part that goes negative without a visible warning.
- Two settings that both claim to decide the loan's payday amount (the old "Số cố định lấy ra trước" plus a plan line).

## 3. Interest schedule: every N months / N years

- `LoanInterestSchedule` gains an interval: monthly and yearly schedules take `every` (integer ≥ 1, default 1). Examples: monthly every 1 (TCB monthly contract), yearly every 1 (current TCB, 25/12), yearly every 2 or 3. Weekly and explicit dates stay as they are. **(owner; shape of the field is the builder's)**
- Interest dates for "yearly every N" run from the first interest date in steps of N years; "monthly every N" likewise in N-month steps, with the existing month-end clamping.
- Period interest (§5.1 of the old spec) is unchanged: daily accrual on the end-of-day balance over the whole period, rounded once. A 2- or 3-year period simply spans more segments.
- The loan form's interest-schedule control gains the interval ("mỗi 2 năm", REVIEW).

## 4. The monthly amount

- Stored per user (replaces the old planner row's fields): mode `fixed` | `percent`, `amount` (₫) or `percent` (whole percent, 1–100). **(owner)**
- **Fixed:** the same amount every payday.
- **Percent:** on payday, that payday's actual income (if it is 0 or not in yet, fall back to the 3-month average and say so in the summary — my call) (the income the #122 distribution run already uses for the suggestion) × percent. Before payday and on the planner screen, the estimated income per period = **average of the last 3 complete months' income** (from the #115 monthly sums, transfers excluded). **(my call: 3-month average)**
- One amount covers all of the owner's own loans. The wife's contract (`paid_by = 'other'`) stays out of everything, as before.

## 5. The split: interest saving and principal

For each payday (the plan's fixed distribution day; or monthly on the 1st if there is no current plan/day — my call):

1. **Which bill:** a payday's interest saving goes toward the **first interest date strictly after the payday**.
2. **Interest saving** for a loan, for the **next** interest bill = max(0, estimated bill − **already saved**) ÷ **paydays left** before it. **(owner, 2026-12-05: option B)**
   - **Already saved** ("Đã để dành cho kỳ này", REVIEW): one optional number per own loan the owner types and updates now and then; default 0. It is stored with the interest date it refers to and is ignored once that date has passed (the next period starts at 0). It is not deposit tracking (#175).
   - **Paydays counted:** paydays p with (next payday from today, today included if today's run has not happened) ≤ p < interest date. A payday on or after the interest date belongs to the following bill. At least 1. **(my call)**
   - **Later bills** (projection only): already saved = 0 at the start of the period, divisor = paydays p with previous interest date ≤ p < interest date. **(my call)**
3. The estimated period interest uses the principal actually owed (recorded payments and bank figures, as today) and assumes the **planned principal parts are paid on each payday** at today's rate (latest rate entry). Because the saving depends on the principal and the principal part depends on the saving, solve it by iteration until it settles (to the đồng or a few rounds). **(my call; method left to builder)**
4. **Principal part** = monthly amount − Σ interest savings of all own loans. It first covers each loan's **contract-required** principal for that month, then the rest goes to the **highest-rate** own loan, then the next. The saving for a loan only changes at its period boundary or when the owner edits "already saved", so the principal part does not swing month to month. **(my call)**
5. **Contract-required principal** (equal/annuity loans) is part of the principal part; if the principal part is smaller than what the contract requires that month, show "Chưa đủ gốc bắt buộc · thiếu …" (REVIEW) and use the required amount in the projection.
6. If the monthly amount is **below the interest saving**: principal part = 0, show "Chưa đủ để dành lãi · thiếu …/tháng" (REVIEW), and the end date shows the contract end.
7. **Deposit suggestion** next to the interest saving: "Gửi tiết kiệm kỳ hạn đáo hạn trước <interest date> (ví dụ <interest date − 5 days>)" (REVIEW). **(owner: a few days before; my call: 5 days in the example)**

## 6. What the planner screen shows (mockup screen 1)

- **Mỗi tháng dành cho khoản vay**: segmented Số cố định / % thu nhập, one amount field. In percent mode a line shows the estimated income it is based on.
- **Tháng này chia**: per own loan, "Để dành lãi" (amount, which interest date, that period's estimated interest) + the deposit hint; then "Trả gốc" (the principal part, per loan if more than one).
- **Xong nợ dự kiến**: month/year if the principal part is paid every payday at today's rate; under it the contract end and total remaining interest (plan vs contract).
- **Kỳ lãi sắp tới**: the next two interest dates per own loan with their estimates. The first uses only recorded payments up to today plus planned principal parts until that date. Keep the "ước tính · ngân hàng quyết định" disclaimer.
- **Máy tính nhanh** (optional link, §8).
- Recomputes live as the amount is typed (core runs in the browser; save on blur/confirm).

## 7. Distribution page (Gợi ý phân bổ)

- At the top of the suggestion, a **bullet list** summary. **(owner, wording)**
  - **On payday:** "Thu nhập kỳ này: X" · "Phân bổ A để dành lãi <loan name>" (+ "→ gửi kỳ hạn đáo hạn trước <date>") · "Phân bổ B trả gốc <loan name>" · the Quỹ nhà cover line (below) · "Phân bổ C vào tài sản".
  - **Before payday:** "Thu nhập ước tính mỗi kỳ: X (TB 3 tháng)" · "Có thể phân bổ A để dành lãi …" · "Có thể phân bổ B trả gốc …" · cover line · "Có thể phân bổ C vào tài sản".
- **Funding order** when income is short: interest savings → cover top-up → principal part → the plan's asset lines. **(my call: interest is a hard bill, the cushion protects it, principal is optional)** Display order follows the mockup.
- **Short income:** a part that is not fully funded shows its shortfall in the summary ("Để dành lãi … · thiếu X", REVIEW); nothing is carried over automatically. The planner's end-date projection always assumes the full planned amount; the distribution page shows what actually happened. **(my call)**
- The loan amounts are taken **off the top** before the plan's own lines; there is no longer a per-plan off-the-top/share choice for the loan. **(owner: "Số cố định lấy ra trước" removed)**
- **Destination wallet** for both the interest saving and the principal part: the loan's linked fund wallet (Quỹ nhà). The owner then moves interest money into a deposit and records bank payments through "+" as today. **(my call)**
- The fixed distribution day and manual run (old §15 L3) stay.

## 8. Kept: Quỹ nhà 12-month stressed cover; optional quick calculator

- **Cover** stays as in the old §7 (12 months at +2 points, both editable), supplied as the fund's priority target at read time. Drop the "principal collected" add-on (it relied on the adopted line); target = cover.
- **Top-up** = max(0, cover − fund balance − this payday's interest savings), capped as before. Message always shown: "Quỹ nhà đã đủ 12 tháng lãi (lãi +2%) · không cần thêm" or "Quỹ nhà · thêm X để giữ đủ 12 tháng lãi (lãi suất mới Y% +2%)" (REVIEW). **(owner: keep with a clear message; my call: count this payday's saving so it is not funded twice)**
- **Quick calculator** (optional, small sheet from the planner): amount, savings rate %, term (months), loan rate (prefilled with the current rate, editable) → savings interest earned vs loan interest saved by prepaying that amount for the same days. Nothing stored; no effect on the planner. **(owner: "can provide, not required")** If time is short, ship without it.

## 9. Removals (cleanup of this branch's own code)

Remove, with their tests, types, i18n keys, hooks and seed/test-note parts:
- Plan modes and comparison: contract / comfortable / fastest / custom, `buildLoanPlans` plan modes, `compareSchedules`-for-plans, the 12-month plan rows, PlanCard and the stacked-cards UI.
- Spare estimate: `spareEstimate`, median of 6 months, excluded months, margin, "Có thể dành mỗi tháng".
- Adopt: `POST /me/personal/loans/planner/adopt`, adopted plan, `adopted_line_id`, the payday line it creates, line-drift sync, "Cập nhật", `adoptedLineAmount`.
- Funding mode off_top/share for the loan, "Số cố định lấy ra trước" as a loan setting, `pay_extra` (interest_dates/monthly).
- Sắp tới "trả thêm gốc" estimate (collected + months × line), `computeCollectedByWallet` / `loadCollectedForWallet` and the collected-principal target add-on.
Keep: loans, rates, figures, payments via "+", part defaults, loan page (minus the plan row text, which now shows the monthly amount and end date), contract schedule ("Lịch theo hợp đồng"), Quỹ nhà page, fixed-day trigger, `lineId`/`reason` on accept parts if the new lines use them.
Unused helpers left after removal (e.g. `solveAnnuityPayment` if only plans used it) go too, unless the contract schedule needs them.

## 10. Data

- Migration `0044_personal_contract_loans.sql` is **not merged yet** (PR #168), so **edit it in place** rather than adding 0045: replace the `personal_loan_planner` columns with `mode` ('fixed'|'percent'), `amount`, `percent`, `updated_at`. Interval lives in `interest_json` (no column); a missing `every` reads as 1, so no data change for existing rows, and the same validator covers API input. "Already saved" lives in the planner row as JSON keyed by loan id: `{ amount, forDate }`. **(my call)** 0044 has only been applied to local databases (the main worktree, this worktree, e2e), never to a shared or deployed D1, so editing it is safe. Local databases that already applied 0044 (the main worktree, this worktree) must be reset or patched by hand before testing; the test note says how.
- `libs/api/db/src/schema.ts` follows by hand.

## 11. Screens

Per mockup `3-planner-v2.html`. Planner reached from the loan page and from Kế hoạch as before. The loan page's planner row shows "35.000.000₫/tháng · xong 05/2036" (or "Chưa đặt"). Phone and desktop, web and Zalo, Friendly Ledger rules. After the build: Impeccable critique then audit, fix findings (owner rule).

## 12. Tests and done-when

- Core: interval schedules (yearly every 2/3, monthly every 3) produce the right dates and period interest; split solves to a stable result; amount below saving → warning state, principal 0; required principal shortfall; end-date projection matches a hand-computed case; percent mode uses actual income on payday and the 3-month average otherwise; wife's loan ignored; CPU within the old §13 budget (benchmark kept).
- API: planner GET/PUT (fixed and percent, validation, 404 for other users); distribution suggestion contains the summary items and funding order; cover top-up counts this payday's saving; removed routes are gone.
- Web: planner screen states (fixed, percent, short), live recompute, distribution summary bullets on payday and before payday; style guard.
- Seed + `docs/manual-testing/seed-cheat-sheet.md` updated (planner at 35.000.000₫ fixed; a 2-year-interest example loan optional).
- e2e golden-path and walkthrough pass; then tunnel from the main worktree (owner rule).

## 13. Left to the builder

The API returns the computed planner (including the 3-month income average and each loan's state); the web may rerun the core split live while the amount is typed. Field shapes, iteration method for the split, component structure, where the summary is computed (API vs web) as long as payday and before-payday use the same arithmetic, exact REVIEW copy, whether the quick calculator ships.

## 14. Follow-ups

- #175 record term deposits.
- Early-payment fee UI (fields hidden; still needs its own issue).
