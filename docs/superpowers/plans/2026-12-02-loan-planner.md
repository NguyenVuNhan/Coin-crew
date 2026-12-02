# Loan Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In this repo, implementer tasks run as Orca workers per the `gemini-execution` skill (CLAUDE.md); the planner reviews and runs the tests.

**Goal:** Contract loans (Techcombank house loan and future ones) with interest worked out the bank's way, payments recorded through the "+" entry screen, a 12-month interest cover that drives the #122 house fund, and three comparable payoff plans that feed the payday distribution.

**Architecture:** All arithmetic is pure functions in `libs/shared/core/src/contractLoan*.ts`. The API adds new tables (migration `0044`) and routes under `/me/personal/loans…` behind `requirePersonal`; it plugs the loan's cover into the #122 input assembly in `allocationRun.ts` without touching `allocationSuggest.ts`. The web side adds hooks in `@cc/web-data-access`, copy in `@cc/web-i18n`, and screens in `@cc/web-screens` (loans inside Kế hoạch, a loan row in `EntryPage`).

**Tech Stack:** TypeScript 7 (`tsc`), Hono + Drizzle on Cloudflare D1, Vitest (`cloudflare:test` for the API), React + React Query + react-router, shadcn/ui + Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-02-loan-planner-design.md` (owner decisions in §15–§16 win over earlier sections). Demo: `docs/superpowers/mockups/loan-planner/2-whole-flow.html`.

## Global Constraints

- Additive migrations only: new tables and indexes in `apps/api/migrations/0044_personal_contract_loans.sql`; never add a column to an existing table; keep `libs/api/db/src/schema.ts` in step by hand; never run `drizzle-kit generate`.
- Do not edit: `libs/api/db/src/commit.ts` (`commitTripWrite`/`guardedTripWrite`), `computeBalances`, `computeShares`, `suggestTransfers`, `apps/api/src/trips/snapshot.ts`, `apps/api/src/me/{balances,settle,ledger}.ts`, `libs/api/auth/src/device.ts`, expense/payment routes, and `libs/shared/core/src/allocationSuggest.ts` (spec §7: "No change to the #122 arithmetic").
- Never edit or delete an existing test. Implementers add tests; the planner runs them.
- ≤ 50 DB queries per request; state the cost of each new route in its handler comment (spec §13).
- Every new route uses `requirePersonal`; another user's id → 404; switch off → refused.
- Money is integer VND; rates are integers in **millionths per year** (`rateMicro`: 9,5% → `95_000`); stress margin in the same unit (default `20_000` = +2 points).
- Interest: `Σ balance × rateMicro × days / (1_000_000 × 365)` over a period split at every balance or rate change, rounded **once per period** with `Math.round`. Day count default `skip_first` (skip the disbursement/period-start day, count the last).
- Code names: `contractLoan…` / `personal_contract_loan…`, never "ledger", never bare "loan" in API paths that could be confused with the Phase 1 direct-group loans (`/me/personal/loans` is fine, it is under `personal`). UI never reuses the "Vay / nợ" tab; the new row is "Khoản vay ngân hàng".
- UI: real components (`@cc/web-ui` wrappers first), theme colours only, `tabular-nums` money, 16px fields, ≥44px targets, phones first at 375px; new Vietnamese lines in `libs/web/i18n/src/vi.ts` end with `// REVIEW`; English in `en.ts`.
- No push/SMS/email about personal money. The app never pays.

## Review Focus

1. **A payment dated before the latest bank figure** — the replay must start from the latest figure on or before `today` and only apply payments **after** that figure's date (Task 1 test `ignores payments on or before the latest figure`).
2. **A loan whose rate history has no entry on or before the start date** — reject on save (422) rather than computing 0% interest (Task 4 test `rejects a loan without a first rate on the start date`).
3. **Interest dates that fall on 29–31 in short months, and weekly loans** — monthly day 31 lands on the month's last day; weekly uses the weekday (Task 1 test `monthly day 31 clamps to month end`).
4. **Deleting a transaction that is a loan payment** (from the transactions list) — the link row must go too, so principal left goes back up (Task 5 test `deleting the wallet transaction removes the loan payment`).
5. **A loan paid off or with principal 0 / end date passed** — plans hidden, cover 0, no negative interest (Task 3 test `paid-off loan gives zero cover and no plans`).

---

## File Structure

| File | Responsibility |
|---|---|
| `libs/shared/core/src/contractLoan.ts` | types, `rateOn`, `interestDates`, `periodInterest`, `loanState` |
| `libs/shared/core/src/contractLoanSchedule.ts` | `buildSchedule`, `prepayFee`, `compareSchedules` |
| `libs/shared/core/src/contractLoanPlan.ts` | `coverTarget`, `spareEstimate`, `buildLoanPlans` |
| `libs/shared/core/src/api-types.ts` | `ContractLoan*` request/response types (append) |
| `libs/shared/core/src/__tests__/contract-loan*.test.ts` | pure-function tests |
| `apps/api/migrations/0044_personal_contract_loans.sql`, `libs/api/db/src/schema.ts` | new tables |
| `apps/api/src/personal/contractLoans.ts` | loan CRUD, rates, figures, loan view |
| `apps/api/src/personal/contractLoanPayments.ts` | record/delete payments (wallet or other), part defaults |
| `apps/api/src/personal/contractLoanPlanner.ts` | spare months, plans, adopt, fund settings, `loadLoanFundOverrides` |
| `apps/api/src/personal/allocationRun.ts` | call `loadLoanFundOverrides` (input assembly only) |
| `apps/api/src/personal/allocationDayTrigger.ts` | fixed-day distribution trigger (cron) |
| `apps/api/test/personal-contract-loans*.test.ts` | API tests |
| `libs/web/data-access/src/contractLoans.ts` | hooks |
| `libs/web/screens/src/screens/LoanScreen.tsx`, `LoanFormScreen.tsx`, `LoanPlansScreen.tsx`, `LoanFundScreen.tsx` | screens |
| `libs/web/screens/src/components/loans/*` | `LoansSection`, `EntryLoanRow`, `RateSheet`, `BankFigureSheet`, `PlanCard` |

---

### Task 1: Core — rates, interest dates, period interest, loan state

**Files:**
- Create: `libs/shared/core/src/contractLoan.ts`, `libs/shared/core/src/__tests__/contract-loan-state.test.ts`
- Modify: `libs/shared/core/src/index.ts` (export)

**Interfaces:**
- Produces:
```ts
export type LoanInterestSchedule =
  | { kind: 'weekly'; weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 }
  | { kind: 'monthly'; day: number }            // 1..31, clamps to month end
  | { kind: 'yearly'; mmdd: string }            // 'MM-DD'
  | { kind: 'dates'; dates: string[] };         // 'YYYY-MM-DD', sorted
export type LoanPrincipalMode = 'free' | 'equal' | 'annuity';
export interface LoanRateEntry { fromDate: string; partAMicro: number; partBMicro: number }
export interface LoanFeeTier { fromMonth: number; feeBps: number }   // loan month 1-based
export interface ContractLoanTerms {
  principal: number; startDate: string; endDate: string;
  interest: LoanInterestSchedule; principalMode: LoanPrincipalMode; graceEnd: string | null;
  shortenOnPrepay: boolean; dayCount: 'skip_first' | 'skip_last';
  rates: LoanRateEntry[]; fees: LoanFeeTier[]; feeFreePerYear: number; minPrepay: number;
}
export interface LoanPaymentPart { date: string; part: 'principal' | 'interest' | 'fee'; amount: number }
export interface LoanBankFigure { date: string; principalLeft: number; interestDue: number | null }
export interface LoanState {
  principalLeft: number; interestAccrued: number; interestOverdue: number;
  lastInterestDate: string | null; nextInterestDate: string | null; nextInterestEstimate: number;
  figureDiff: { date: string; app: number; bank: number } | null;  // principal at the latest figure's date
  paidOff: boolean;
}
export function rateOn(rates: LoanRateEntry[], day: string): number;            // micro; throws if none
export function interestDates(t: ContractLoanTerms, from: string, to: string): string[]; // (from, to]
export function periodInterest(t: ContractLoanTerms, balanceChanges: { date: string; principalLeft: number }[], from: string, to: string): number;
export function loanState(t: ContractLoanTerms, payments: LoanPaymentPart[], figures: LoanBankFigure[], today: string): LoanState;
```

- [ ] **Step 1: Write the failing tests** in `contract-loan-state.test.ts`:
  - `fixed rate, one month`: principal 2_600_000_000, rate 7,0%+2,5% (`70_000`+`25_000`), monthly day 25, start 2026-01-25; `periodInterest` 2026-11-25→2026-12-25 = `Math.round(2_600_000_000 * 95_000 * 30 / 365e6)` = **20_301_370**.
  - `rate change mid-period`: same loan, entry `{fromDate:'2026-12-11', 70_000, 40_000}` (days 11-26..12-10 old, 12-11..12-25 new); period 11-25→12-25 = round(2.6e9×0.095×15/365 + 2.6e9×0.110×15/365) = **21_904_110**.
  - `yearly interest dates`: yearly `'12-25'`, `interestDates` 2026-01-01→2028-12-31 = `['2026-12-25','2027-12-25','2028-12-25']`.
  - `weekly interest dates`: weekday 1, 2026-12-01→2026-12-15 = `['2026-12-07','2026-12-14']`.
  - `monthly day 31 clamps to month end`: day 31, 2027-02-01→2027-03-31 = `['2027-02-28','2027-03-31']`.
  - `principal payment lowers interest from that day`: payment principal 100_000_000 on 2026-12-11 (a day's interest uses that day's end-of-day balance and that day's rate, Circular 14); interest 11-25→12-25 = round(2.6e9×0.095×15/365 + 2.5e9×0.095×15/365).
  - `bank figure overrides replay` and `ignores payments on or before the latest figure`: figure {2026-12-01, principalLeft 2_500_000_000}; a principal payment dated 2026-11-30 is ignored; `principalLeft` = 2_500_000_000; `figureDiff` = {date:'2026-12-01', app:2_600_000_000, bank:2_500_000_000}.
  - `interest paid clears accrued`: an interest payment on 2026-12-25 of the period's amount → `interestAccrued` 0 the next day, `lastInterestDate` '2026-12-25'.
  - `paid off`: principal payments summing to principal → `paidOff` true, `nextInterestEstimate` 0.
- [ ] **Step 2:** Run `npx vitest run libs/shared/core/src/__tests__/contract-loan-state.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3:** Implement in `contractLoan.ts`. Replay: start from the latest figure with `date <= today` (else `startDate`/`principal`), apply principal parts dated after it in date order, split each interest period at payment dates and rate `fromDate`s, `dayCount` decides which boundary day counts. `interestOverdue` = estimate for interest dates already passed without an interest payment on/after them.
- [ ] **Step 4:** Run the test file — Expected: PASS. Run `npm run typecheck` — no errors.
- [ ] **Step 5:** Commit `feat(core): contract loan interest and state (#123)`.

### Task 2: Core — schedule, prepayment fee, comparison

**Files:**
- Create: `libs/shared/core/src/contractLoanSchedule.ts`, `libs/shared/core/src/__tests__/contract-loan-schedule.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `rateOn`, `interestDates`, `periodInterest`.
- Produces:
```ts
export interface ScheduleRow { date: string; payment: number; principal: number; interest: number; balanceAfter: number }
export interface ExtraPrincipal { date: string; amount: number }
export function buildSchedule(t: ContractLoanTerms, state: LoanState, today: string, opts?: { rateBumpMicro?: number; extra?: ExtraPrincipal[] }): ScheduleRow[];
export function prepayFee(t: ContractLoanTerms, amount: number, date: string, prepaidThisLoanYear: number): { fee: number; belowMin: boolean };
export function compareSchedules(base: ScheduleRow[], other: ScheduleRow[]): { interestSaved: number; monthsSooner: number; endDate: string };
```

- [ ] **Step 1: Write the failing tests:**
  - `free principal pays all at end date`: last row `principal === state.principalLeft`, `balanceAfter 0`, date = endDate.
  - `equal principal`: 1_200_000_000 over 12 monthly dates → each row principal 100_000_000, interest falls each row.
  - `annuity payment is constant until a rate change`: rows before the change have equal `payment` (±1₫ last row); after `rateBumpMicro` 10_000 the payment is higher.
  - `grace end: no principal before graceEnd`.
  - `extra principal shortens a free loan` and `equal + shortenOnPrepay=false keeps end date, lowers principal per row`.
  - `prepay fee tiers + allowance + minimum`: fees `[{fromMonth:1,feeBps:300},{fromMonth:37,feeBps:100},{fromMonth:61,feeBps:0}]`, feeFreePerYear 200_000_000, minPrepay 50_000_000; month 10, amount 300_000_000, prepaid 0 → fee `3_000_000` (3% of the 100M above allowance); month 40 → `1_000_000`; month 70 → 0; amount 10_000_000 → `belowMin true`.
  - `compareSchedules`: interestSaved = Σ interest(base) − Σ interest(other); monthsSooner from end dates.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement. Rows are one per interest date from `today` to `endDate`; `rateBumpMicro` is added to every future rate; extra principal is applied on its date before that row's interest is cut.
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(core): contract loan schedule and prepay fee (#123)`.

### Task 3: Core — cover, spare estimate, plans

**Files:**
- Create: `libs/shared/core/src/contractLoanPlan.ts`, `libs/shared/core/src/__tests__/contract-loan-plan.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
```ts
export interface LoanWithState { id: string; terms: ContractLoanTerms; state: LoanState }
export function coverTarget(loans: LoanWithState[], today: string, months: number, stressMicro: number): number;
export interface SpareMonth { month: string; income: number; spending: number }  // 'YYYY-MM', complete months only
export function spareEstimate(months: SpareMonth[], excluded: string[], override: number | null): { amount: number | null; basedOn: string[]; weak: boolean };
export type LoanPlanKey = 'contract' | 'comfortable' | 'fastest' | 'custom';
export interface LoanPlanMonth { month: string; extra: number; required: number; short: number }
export interface LoanPlanView { key: LoanPlanKey; monthlyExtra: number; endDate: string; totalInterest: number; interestSaved: number; monthsSooner: number; months: LoanPlanMonth[] }  // months: next 12
export function buildLoanPlans(input: { loans: LoanWithState[]; today: string; available: number; comfortablePct: number; custom: number | null; payExtra: 'interest_dates' | 'monthly' }): LoanPlanView[];
```

- [ ] **Step 1: Write the failing tests:**
  - `cover = 12 months of stressed interest on today's principal`: one loan 2.6e9 at 9,5%, stress 20_000 → Σ of `periodInterest` over interest dates in the next 12 months at 11,5% (yearly loan: one period of 365 days → round(2.6e9×0.115) = 299_000_000).
  - `paid-off loan gives zero cover and no plans`.
  - `spare: median of last 6, excluded months left out`: incomes/spending giving [15.1, 17.0, 16.4, 2.0, 16.0, 18.3] million, exclude the 2.0 month → 16_400_000; `basedOn` lists the 5 months.
  - `spare: weak under 3 months`: 2 months, no override → `{amount:null, weak:true}`; with override 10_000_000 → amount 10_000_000, weak true.
  - `plans: contract/comfortable/fastest`: available 16_000_000, comfortablePct 50 → monthlyExtra 0 / 8_000_000 / 16_000_000; fastest has the earliest endDate and lowest totalInterest.
  - `extra goes to the highest-rate loan first`: two loans 9,5% and 6,0% → fastest's extra reduces only the 9,5% loan until it is paid.
  - `never short: no month's extra exceeds available` — property test over 200 random `available` ∈ [0, 50M] and 1–3 loans: every `months[i].extra <= available`.
  - `required payment larger than available is shown as short`: an equal-principal loan with required 30M/month and available 10M → `short === required − available` (extra 0), plan still listed.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement. Median of the included months' `income − spending` (even count: lower middle). With `payExtra:'interest_dates'` monthly extra accumulates and is applied on the loan's next interest date.
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(core): loan cover, spare estimate and plans (#123)`.

### Task 4: DB + loan routes

**Files:**
- Create: `apps/api/migrations/0044_personal_contract_loans.sql`, `apps/api/src/personal/contractLoans.ts`, `apps/api/test/personal-contract-loans.test.ts`
- Modify: `libs/api/db/src/schema.ts` (append tables), `apps/api/src/personal/routes.ts` (mount), `libs/shared/core/src/api-types.ts` (append types)

**Tables** (all with `user_id` → users, cascade; indexes on `user_id` and on `loan_id`):
- `personal_contract_loans`: id, user_id, name, lender, principal, start_date, end_date, interest_json, principal_mode CHECK in ('free','equal','annuity'), grace_end, shorten_on_prepay 0/1, day_count CHECK in ('skip_first','skip_last'), fee_free_per_year default 0, min_prepay default 0, paid_by CHECK in ('owner','other'), fund_wallet_id → personal_wallets (set null), archived_at, created_at, updated_at.
- `personal_contract_loan_rates`: id, loan_id (cascade), user_id, from_date, part_a_micro, part_b_micro; unique (loan_id, from_date).
- `personal_contract_loan_fees`: loan_id, user_id, from_month, fee_bps; pk (loan_id, from_month).
- `personal_contract_loan_payments`: id, loan_id (cascade), user_id, date, part CHECK in ('principal','interest','fee'), amount, transaction_id → personal_transactions (**cascade**, Review Focus 4), source CHECK in ('wallet','other'), created_at.
- `personal_contract_loan_figures`: id, loan_id (cascade), user_id, date, principal_left, interest_due null; unique (loan_id, date).
- `personal_contract_loan_part_defaults`: loan_id, user_id, part, category_id → personal_categories (set null), exclude_from_reports 0/1; pk (loan_id, part).
- `personal_loan_fund_settings`: wallet_id pk → personal_wallets (cascade), user_id, cover_months default 12, stress_micro default 20000, updated_at.
- `personal_loan_planner`: user_id pk, spare_override null, margin default 0, excluded_months_json default '[]', comfortable_pct default 50, custom_monthly null, pay_extra CHECK in ('interest_dates','monthly') default 'interest_dates', adopted_plan CHECK in ('contract','comfortable','fastest','custom') null, adopted_line_id null, updated_at.
- `personal_alloc_plan_day_triggers`: plan_id pk → personal_alloc_plans (cascade), user_id, day (1..28 CHECK).

**Routes** (`contractLoanRoutes()`): `GET /me/personal/loans` (list with state), `POST /me/personal/loans`, `GET|PUT|DELETE /me/personal/loans/:id` (GET returns `ContractLoanView` = terms + state + `upcoming` (next interest + adopted plan's next extra) + `schedule` + `payments`), `POST /me/personal/loans/:id/rates`, `POST /me/personal/loans/:id/figures`. Rate, figure and payment responses carry `change: LoanChange = { nextInterest: [before, after]; endDate: [before, after]; coverShort: [before, after] }` (spec §9.4) for the "đã thay đổi" note.

- [ ] **Step 1: Write the failing tests:** `creates and reads a loan with state` (principalLeft = principal); `rejects a loan without a first rate on the start date` (422); `adding a rate entry changes nextInterestEstimate`; `bank figure sets principalLeft and figureDiff`; `rate change returns change.nextInterest and change.endDate before/after`; `switch off → 403 on every loan route`; `second account → 404` on GET/PUT/DELETE/rates/figures; `delete removes rates, figures, payments`.
- [ ] **Step 2:** Run `npm test -- --project api personal-contract-loans` (or the repo's Nx api test target filtered to the file) — FAIL.
- [ ] **Step 3:** Write the migration and schema, types (`ContractLoanInput`, `ContractLoanView`, `ContractLoansResponse`), and routes. GET /loans: 5 queries (loans, rates, fees, payments, figures) for all loans of the user.
- [ ] **Step 4:** Apply locally: `npx wrangler d1 migrations apply DB --local` in `apps/api`; run tests — PASS.
- [ ] **Step 5:** Commit `feat(api): contract loans tables and routes (#123)` — the migration file is committed only once the owner says so (hand-written migrations rule); until then keep it staged out and say so in the report.

### Task 5: Loan payments

**Files:**
- Create: `apps/api/src/personal/contractLoanPayments.ts`, `apps/api/test/personal-contract-loan-payments.test.ts`
- Modify: `apps/api/src/personal/routes.ts`, `libs/shared/core/src/api-types.ts`

**Interfaces:**
- Consumes: `prepareEntryWrite`, `commitPersonalWrite` (entryWrite), `resolveTags`.
- Produces: `POST /me/personal/loans/:id/payments` body `ContractLoanPaymentInput = { part: 'principal'|'interest'|'fee'; amount: number; date: string; source: 'wallet'|'other'; walletId?: string; categoryId?: string; excludeFromReports?: boolean; tags?: string[]; note?: string }` → `{ payment, entry: EntryView | null, loan: ContractLoanView }`; `DELETE /me/personal/loans/:id/payments/:paymentId` (also deletes its transaction); `GET /me/personal/loans/:id/part-defaults` → `{ principal, interest, fee }: { categoryId: string|null; excludeFromReports: boolean; tags: string[] }`.

- [ ] **Step 1: Write the failing tests:** `wallet principal payment creates one expense with the chosen category, tags #<loan-tag> and #Gốc, excludeFromReports true by default, and lowers principalLeft`; `interest payment defaults to counted in reports, tag #Lãi`; `source other creates no transaction and no wallet change`; `part defaults remember the last category and report choice per loan+part`; `deleting the wallet transaction removes the loan payment` (DELETE /me/personal/transactions/:id → loan principalLeft back up); `second account cannot post to my loan` (404); `fee part rejected when the loan has no fee tiers` (422).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement: build an `EntryInput` of type `expense` and add the loan-payment insert + part-defaults upsert to the same `items` batch passed to `commitPersonalWrite`. Contract tag name = `HĐ-` + loan name slug unless the owner already used another tag for this loan (stored in part defaults). Defaults on first use: principal excluded, interest/fee counted.
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(api): record contract loan payments (#123)`.

### Task 6: Planner, fund settings, adopt, #122 hook

**Files:**
- Create: `apps/api/src/personal/contractLoanPlanner.ts`, `apps/api/src/personal/allocationDayTrigger.ts`, `apps/api/test/personal-contract-loan-planner.test.ts`
- Modify: `apps/api/src/personal/allocationRun.ts` (input assembly only), `apps/api/src/personal/routes.ts`, the scheduled handler that calls `runRecurring` (add `runAllocDayTriggers`), `apps/api/src/personal/allocationPlans.ts` (read/write `dayOfMonth` in the plan's trigger via the new table), `libs/shared/core/src/api-types.ts`

**Interfaces:**
- Produces:
  - `GET /me/personal/loans/planner` → `{ spare: { amount, basedOn, weak, months: SpareMonth[] }, margin, available, fundingMode: 'off_top'|'share', plans: LoanPlanView[], adopted: LoanPlanKey|null, settings }`; `PUT /me/personal/loans/planner` (spareOverride, margin, excludedMonths, comfortablePct, custom, payExtra); `POST /me/personal/loans/planner/adopt` `{ plan: LoanPlanKey }`.
  - `GET|PUT /me/personal/loans/funds/:walletId` → `{ coverMonths, stressMicro, cover, collected, target, have }`.
  - `export async function loadLoanFundOverrides(db: Db, userId: string, today: string): Promise<Map<string, { target: number; priority: true; dueMmdd: null }>>` — consumed by `allocationRun.ts` to replace matching `allocWallets` rows before the priority-fund loop.
- Rules (spec §7, §8, §15 L1–L4): available = (off_top) spare − margin − other fixed lines of the current distribution plan, or (share) the house fund's percentage line × (spare − margin − fixed lines); target = cover + collected, where collected = Σ confirmed `alloc_transfer` amounts for the adopted line into the fund wallet since the latest principal payment; loans with `paid_by='other'` are excluded from cover and plans; spare months exclude transactions linked to loan payments, transfers, and `exclude_from_reports=1`. Adopt (off_top) upserts one fixed line into the current plan with `amount = monthlyExtra` and stores its id in `adopted_line_id`; in share mode it writes nothing to the plan.

- [ ] **Step 1: Write the failing tests:** `spare months come from recorded income and spending, loan payments left out`; `weak estimate disables plans until an override is set`; `adopt comfortable writes one fixed line of 8_000_000 into the current plan; adopting fastest updates the same line`; `suggestion uses the loan cover as the fund target and allocationSuggest is unchanged` (run the #122 suggest route with a loan-linked fund: priority line `missing = cover − have`); `collected principal is added to the target`; `stress and months are editable and change the target`; `wife's loan (paid_by other) is not in cover or plans`; `fixed-day trigger queues one suggestion on that day, not twice`; `switch off / second account` on every new route.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement. `git diff libs/shared/core/src/allocationSuggest.ts` must stay empty.
- [ ] **Step 4:** Run the new tests plus `personal-allocation-*.test.ts` — all PASS.
- [ ] **Step 5:** Commit `feat(api): loan planner, cover and #122 hook (#123)`.

### Task 7: Data-access hooks and copy

**Files:**
- Create: `libs/web/data-access/src/contractLoans.ts`, `libs/web/data-access/src/__tests__/contract-loans-hooks.test.tsx`
- Modify: `libs/web/i18n/src/vi.ts`, `libs/web/i18n/src/en.ts`

**Interfaces:**
- Produces: keys `LOANS_KEY = ['me','personal','loans']`; hooks `useLoans()`, `useLoan(id)`, `useSaveLoan()`, `useDeleteLoan()`, `useAddLoanRate(id)`, `useAddBankFigure(id)`, `useRecordLoanPayment(id)`, `useDeleteLoanPayment(id)`, `useLoanPartDefaults(id)`, `useLoanPlanner()`, `useSaveLoanPlanner()`, `useAdoptLoanPlan()`, `useLoanFund(walletId)`, `useSaveLoanFund(walletId)`. Every mutation invalidates `LOANS_KEY`; payments also invalidate `WALLETS_KEY`, `PERSONAL_SUMMARY_KEY`, `PERSONAL_REPORT_KEY`; adopt and fund saves also invalidate `ALLOC_PLANS_KEY` and `ALLOC_SUGGEST_KEY`.
- Copy keys under `loans.*` for every string in the demo, Vietnamese as in the demo, each `// REVIEW`.

- [ ] **Step 1:** Test `recording a payment invalidates loans, wallets and reports`; `adopting invalidates allocation plans`. Run — FAIL.
- [ ] **Step 2:** Implement following `allocation.ts`. Run — PASS. Commit `feat(web): loan hooks and copy (#123)`.

### Task 8: Screens — loans in Kế hoạch, loan page, loan form, rate and bank-figure sheets

**Files:**
- Create: `libs/web/screens/src/screens/LoanScreen.tsx`, `LoanFormScreen.tsx`, `libs/web/screens/src/components/loans/{LoansSection,LoanRateSheet,BankFigureSheet}.tsx`, `libs/web/screens/src/screens/__tests__/loan-screen.test.tsx`
- Modify: `libs/web/screens/src/screens/AllocPlansScreen.tsx` (add `<LoansSection/>`), `libs/web/screens/src/App.tsx` (routes `/loans/new`, `/loans/:id`, `/loans/:id/edit` inside `PersonalRoute`)

Layout and states: spec §10.1–10.2, 10.5–10.6 and the demo. Test ids: `loans-section`, `loan-row`, `loan-principal-left`, `loan-end-date`, `loan-upcoming`, `loan-cover-status`, `loan-record-payment`.

- [ ] **Step 1:** Tests: `Kế hoạch shows a Khoản vay section with one row per loan`; `empty state offers Thêm khoản vay`; `loan page shows principal left and end date first`; `cover short shows Turmeric pill with the missing amount in words`; `other-paid loan shows no plan or cover rows`; `paid-off loan shows Đã trả xong`; `after a rate change the Jade Mist change note shows the before/after interest and end date`; `Ghi khoản trả navigates to /entry?loan=<id>&part=principal`. Run — FAIL.
- [ ] **Step 2:** Implement with `Button`, `Sheet`, `Pill`, `Amount`, `Skeleton`, `InlineError`. Run — PASS; `npm run lint` clean (style-guard included). Commit `feat(web): loans in Kế hoạch and the loan page (#123)`.

### Task 9: Screens — loan row in the "+" entry screen

**Files:**
- Create: `libs/web/screens/src/components/loans/EntryLoanRow.tsx`, `libs/web/screens/src/screens/__tests__/entry-loan-row.test.tsx`
- Modify: `libs/web/screens/src/screens/EntryPage.tsx`

Behaviour (spec §6, §10.3, L9–L10): on the expense tab only (never on "Vay / nợ"), a "Khoản vay ngân hàng" row: loan picker, **Trả gốc / Trả lãi** switch, "Người khác trả" choice; choosing a loan+part applies `useLoanPartDefaults` (category, report switch, tags); the interest hint is a reference line, the amount field stays empty; saving with a loan selected calls `useRecordLoanPayment` instead of the plain create. URL params `loan` and `part` (`principal`|`interest`) preselect it. Test ids `entry-loan-row`, `entry-loan-part`.

- [ ] **Step 1:** Tests: `?loan=&part=principal preselects the loan and Trả gốc`; `choosing Trả lãi shows the estimate as text and leaves the amount empty`; `save posts to the loan payment route with categoryId, tags and excludeFromReports`; `Người khác trả hides the wallet field`; `loan row is absent on the Vay / nợ tab`. Run — FAIL.
- [ ] **Step 2:** Implement. Run new tests and existing `EntryPage` tests — PASS. Commit `feat(web): record loan payments from the entry screen (#123)`.

### Task 10: Screens — plan comparison, house fund settings, day trigger

**Files:**
- Create: `libs/web/screens/src/screens/LoanPlansScreen.tsx`, `LoanFundScreen.tsx`, `libs/web/screens/src/components/loans/PlanCard.tsx`, `libs/web/screens/src/screens/__tests__/loan-plans.test.tsx`
- Modify: `App.tsx` (`/loans/plans`, `/loans/funds/:walletId`), `libs/web/screens/src/components/allocation/WalletAllocSection.tsx` (read-only "Tính từ khoản vay" target for a loan-linked wallet), `AllocPlansScreen.tsx` (trigger option "Ngày cố định mỗi tháng")

Layout: spec §10.4 option A (stacked cards; adopted card outlined + "Đang dùng"; tap expands next 12 months; one primary "Áp dụng “<plan>”" in the bottom bar, disabled for the adopted plan; confirm `Modal` listing what changes). Fund screen: in-fund amount, cover, collected, target, editable months and stress (`Sheet`). Test ids `loan-plan-card`, `loan-plan-adopt`, `loan-fund-stress`, `loan-fund-months`.

- [ ] **Step 1:** Tests: `three cards with monthly extra, end date, total interest`; `weak estimate disables Áp dụng and asks for a figure`; `adopt confirms then calls useAdoptLoanPlan`; `editing stress to 3% saves stressMicro 30000`; `loan-linked wallet shows the target read-only`; `plan trigger can be a fixed day`. Run — FAIL.
- [ ] **Step 2:** Implement. Run — PASS. Commit `feat(web): loan plans and house fund settings (#123)`.

### Task 11: Seed and manual test note

**Files:**
- Modify: `scripts/seed-local.mjs`, `docs/manual-testing/seed-cheat-sheet.md`
- Test: add `scripts/seed-local-loans.test.mjs` (do not edit `scripts/seed-local.test.mjs`)

Seed for the personal-area test user: a "Quỹ nhà" wallet with ~310.000.000₫ and a #122 fund link; loan "Techcombank – HĐ chính" (2.800.000.000₫, start 2024-03-15, end 2046-03-15, yearly interest 12-25, free principal, rates 7,0% + 2,5% from start, fund = Quỹ nhà) with two principal payments and one yearly interest payment; loan "Techcombank – HĐ ưu đãi" (1.200.000.000₫, `paid_by='other'`); 6 months of income/spending with one irregular month; a current distribution plan with a fixed day. The cheat sheet gets a "Khoản vay (#123)" section: where to click, what each screen should show, the 10 demo steps as a checklist.

- [ ] **Step 1:** Test `seed creates two loans, one other-paid, and a loan-linked fund` (query the local D1 after seeding). Run — FAIL.
- [ ] **Step 2:** Extend the seed (idempotent, like the existing sections) and the cheat sheet. Run — PASS. Commit `chore: seed and test note for loans (#123)`.

### Task 12: Whole-branch verification and hand-off

- [ ] Run `/impeccable critique` on the new screens, then `/impeccable audit`; fix every P1/P2 and cheap P3 finding before hand-off.


- [ ] Run `npm test`, `npm run typecheck`, `npm run lint` — all pass.
- [ ] `npm run build` then `npm run e2e -- golden-path` and `npm run e2e -- walkthrough` — pass.
- [ ] Add a fixture test `matches the bank for three due dates` in `contract-loan-state.test.ts` once the owner provides Techcombank Mobile → Vay figures (blocked on owner; if it fails, adjust day count/rounding, not the test).
- [ ] `git diff main -- libs/shared/core/src/allocationSuggest.ts libs/api/db/src/commit.ts apps/api/src/me` is empty.
- [ ] Push, open the PR into `main`; check the branch out in the main worktree `C:\repo\experience\coin-crew` (remove it from this Orca worktree first), apply migrations `--local`, run the seed, start `npm run tunnel` there (detached), verify in a real browser, hand the URL to the owner.
