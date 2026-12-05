# Loan planner v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the four-plan loan planner with one monthly amount that splits into interest saving + principal, show it as a bullet summary on the distribution page, and remove the parts of #123 the new shape makes redundant (code and documents).

**Architecture:** A new pure core module `contractLoanMonthly.ts` computes the split, the end date and the next bills; the API stores one planner row per user and injects the loan amounts as ordered fixed lines into the existing #122 suggestion (no change to `allocationSuggest.ts`); the web gets a rewritten planner screen and a summary block on Gợi ý phân bổ. Old plan/spare/adopt code and its tests are deleted (all new in this branch).

**Tech Stack:** Nx monorepo, TypeScript, Hono + Drizzle on Cloudflare D1, React + React Query, shadcn/Tailwind v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-loan-planner-v2-design.md` (revises `docs/superpowers/specs/2026-12-02-loan-planner-design.md`). Mockup: `docs/superpowers/mockups/loan-planner/3-planner-v2.html`.

## Global Constraints

- Phase 2 rules from #123 unchanged: `requirePersonal` on every route, 404 for another user's data; ≤50 D1 queries per request and ~10 ms CPU (old spec §13; keep the core benchmark); money is integer ₫, rates in millionths; nothing new visible with the personal switch off; no "ledger" naming; no "loan" alone for code names (use `contractLoan…` / `personal_loan…`); same screens in `apps/web` and `apps/zalo`.
- `libs/shared/core/src/allocationSuggest.ts` is not edited.
- Never edit or delete a test that exists on `main`. Tests created in this branch (#123) may be rewritten or deleted when the code they cover is removed.
- Migration `apps/api/migrations/0044_personal_contract_loans.sql` is edited in place (unmerged); `libs/api/db/src/schema.ts` kept in step by hand; never run `drizzle-kit generate`.
- New vi strings carry `// REVIEW`; copy from the spec and mockup verbatim where given.
- UI: DESIGN.md rules, app wrappers (`Button`, `Sheet`, `Modal`…), `min-h-11` targets, `tabular-nums` money, `text-base` fields, no raw hex; keep `fsl-*`/`data-testid` hooks on kept elements.
- The wife's contract (`paid_by = 'other'`) is excluded from the planner, the split and the cover.
- Workers do not run git, build or e2e.

## Review Focus

1. Payday on the interest date itself, or today = interest date → that payday belongs to the **following** bill; no division by zero (divisor ≥ 1). (Task 2)
2. "Already saved" ≥ bill estimate, or its `forDate` already passed → saving 0 (never negative) / ignored. (Task 2)
3. Percent mode with no income on payday, or fewer than 3 complete months of history (0 months → estimate 0, shown as such). (Tasks 2, 4)
4. A paid-off loan, a loan whose end date is before its next interest date, and a loan with `interest.every = 3` (36 paydays in the period). (Tasks 1, 2)
5. Income smaller than the interest saving on payday → interest line partly funded, cover/principal/assets shown as short, nothing negative. (Task 4)

---

### Task 1: Interest every N months / N years

**Files:**
- Modify: `libs/shared/core/src/contractLoan.ts` (`LoanInterestSchedule`, `interestDates`)
- Modify: `apps/api/src/personal/contractLoans.ts` (interest schedule validation on POST/PUT)
- Test: `libs/shared/core/test/contract-loan-state.test.ts`, `apps/api/test/personal-contract-loans.test.ts`

**Interfaces:**
- Produces: `{ kind: 'monthly'; day: number; every?: number }` and `{ kind: 'yearly'; mmdd: string; every?: number }`; missing `every` = 1; integer 1–12 for monthly, 1–5 for yearly.

- [ ] **Step 1: Failing core tests** in `contract-loan-state.test.ts`:
  - `interestDates` for yearly `mmdd '12-25'`, `every: 2`, start `2024-03-15`, from `2024-03-15` to `2031-01-01` → `['2024-12-25','2026-12-25','2028-12-25','2030-12-25']` (anchor = first interest date after start, then N-year steps).
  - monthly `day 31`, `every: 3`, start `2026-01-10` → `2026-01-31, 2026-04-30, 2026-07-31` (clamped).
  - `every` absent equals `every: 1` (existing yearly fixture unchanged).
  - `periodInterest` over a 2-year period on 2.600.000.000 at 9,5% with no payments = round(2.6e9 × 95_000 × 730 / 365e6) = 494.000.000.
- [ ] **Step 2: Run** `cd libs/shared/core && npx vitest run test/contract-loan-state.test.ts` → the new cases FAIL.
- [ ] **Step 3: Implement** the `every` step in `interestDates` (anchor on the first date the `every: 1` rule would give after `startDate`).
- [ ] **Step 4: API test + validation:** POST a loan with `interest: { kind: 'yearly', mmdd: '12-25', every: 2 }` → 201 and the GET echoes `every: 2`; `every: 0` and `every: 6` (yearly) → 422. Implement in the existing schedule validator.
- [ ] **Step 5: Run** core file + `cd apps/api && npx vitest run test/personal-contract-loans.test.ts` → PASS.
- [ ] **Step 6: Commit** `feat(loans): interest every N months or years (#123)`.

### Task 2: Core monthly split, end date and bills; remove plan code

**Files:**
- Create: `libs/shared/core/src/contractLoanMonthly.ts`
- Modify: `libs/shared/core/src/contractLoanPlan.ts` (keep `LoanWithState`, `coverTarget`; delete `SpareMonth`, `spareEstimate`, `LoanPlanKey`, `LoanPlanMonth`, `LoanPlanView`, `buildLoanPlans` and their helpers)
- Modify: `libs/shared/core/src/contractLoanSchedule.ts` (delete `compareSchedules` and `solveAnnuityPayment` only if nothing left uses them — `buildSchedule` for annuity loans may)
- Modify: `libs/shared/core/src/index.ts` exports
- Create: `libs/shared/core/test/contract-loan-monthly.test.ts`; rewrite `libs/shared/core/test/contract-loan-plan.test.ts` to cover only `coverTarget` (keep its cases) and delete the plan/spare cases; move the CPU benchmark to the new test file.

**Interfaces:**
- Consumes: `LoanWithState`, `loanState`, `periodInterest`, `interestDates`, `buildSchedule` (for required principal of equal/annuity loans).
- Produces (exact):
```ts
export type PlannerMode = 'fixed' | 'percent';
export interface PlannerSetting { mode: PlannerMode; amount: number; percent: number } // percent 0..100
export interface AlreadySaved { amount: number; forDate: string }
export interface PlannerLoan extends LoanWithState { name: string; alreadySaved: AlreadySaved | null }
export interface PlannerInput {
  loans: PlannerLoan[];            // own loans only (caller filters paid_by 'other')
  today: string;                   // 'YYYY-MM-DD'
  paydayDay: number;               // 1..28; current plan's fixed day, else 1
  setting: PlannerSetting;
  income: number;                  // ₫ used for percent mode
}
export interface PlannerLoanMonth {
  loanId: string;
  forDate: string;                 // interest date this saving is for
  billEstimate: number;            // estimated interest of that period
  interestSaving: number;          // max(0, bill − alreadySaved) ÷ paydaysLeft, rounded up to 1.000 ₫
  depositBefore: string;           // forDate − 5 days
  requiredPrincipal: number;       // contract-required principal this month (0 for free loans)
  principal: number;               // principal part assigned to this loan
}
export interface PlannerBill { loanId: string; date: string; estimate: number }
export interface PlannerResult {
  monthlyAmount: number;           // fixed amount, or round(income × percent / 100)
  loans: PlannerLoanMonth[];
  interestShort: number;           // Σ savings − amount when positive, else 0
  requiredShort: number;           // Σ required − principal part when positive, else 0
  endDate: string | null;          // last payday that clears every loan; null when interestShort > 0
  contractEndDate: string;         // latest terms.endDate
  totalInterest: number;           // remaining interest under the plan
  contractTotalInterest: number;   // remaining interest with no extra principal
  bills: PlannerBill[];            // next 2 interest dates per loan, projected with the plan
}
export function paydaysBetween(fromIncl: string, toExcl: string, paydayDay: number): string[];
export function planLoanMonthly(input: PlannerInput): PlannerResult;
```
- Rules (spec §5): the next payday p ≥ today (today included); a payday's saving goes to the first interest date **strictly after** p; paydays left = `paydaysBetween(nextPayday, forDate, paydayDay).length`, min 1; `alreadySaved` used only when `forDate` matches, else 0; later bills in the projection start at 0 saved and divide by paydays in [previous interest date, date). Principal part = amount − Σ savings; first each loan's `requiredPrincipal`, rest to highest current rate first (ties: larger principalLeft first). Bill estimates assume the planned principal is paid on each payday at the latest rate; iterate split ↔ estimate until the savings stop changing (max 8 rounds). Round savings **up** to the next 1.000 ₫ (my call: never under-save).

- [ ] **Step 1: Failing tests** in `contract-loan-monthly.test.ts` (fixture: seed main loan — 2.800.000.000 from 2024-03-15 to 2046-03-15, yearly 12-25, free principal, rate 7,0%+2,5%, payments 2025-12-25 interest 266.000.000 / principal 150.000.000, 2026-11-10 principal 50.000.000; today 2026-12-06; paydayDay 26):
  - `paydaysBetween('2026-12-06','2027-12-25',26)` has 12 dates, first `2026-12-26`, last `2027-11-26`.
  - fixed 35.000.000: `loans[0].forDate = '2027-12-25'`, `depositBefore = '2027-12-20'`, `interestSaving` × 12 ≥ `billEstimate` and < `billEstimate` + 12.000, `principal = 35.000.000 − interestSaving`, `endDate` between `2036-01-01` and `2036-12-31`, `contractEndDate = '2046-03-15'`, `totalInterest < contractTotalInterest`.
  - payday on the interest date: paydayDay 25, today 2026-12-25 → forDate `2027-12-25`.
  - alreadySaved `{ amount: 10_000_000_000, forDate: '2027-12-25' }` → saving 0; with `forDate: '2026-12-25'` (passed) → ignored.
  - fixed 5.000.000 → `interestShort > 0`, every `principal = 0`, `endDate = null`.
  - percent 30 with income 0 → `monthlyAmount = 0` (caller supplies the fallback income; core stays pure).
  - yearly `every: 3` loan → paydays left counted to the 3-year date (36 from a period start).
  - two loans 9,5% and 6,5% → spare principal goes to the 9,5% loan only.
  - equal-principal loan: `requiredPrincipal > 0`, and amount below savings + required → `requiredShort > 0`.
  - paid-off loan in the list → no row, no NaN.
  - benchmark: two loans to 2039 (3 tỷ yearly free + 1 tỷ monthly annuity), median of 20 runs of `planLoanMonthly` < 30 ms.
- [ ] **Step 2: Run** `cd libs/shared/core && npx vitest run test/contract-loan-monthly.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `contractLoanMonthly.ts`; delete the plan/spare code and its tests listed above; fix exports.
- [ ] **Step 4: Run** `cd libs/shared/core && npx vitest run` → all PASS; `NX_DAEMON=false npm run typecheck` may fail only in API/web files that Tasks 3–7 rewrite — list them in the report.
- [ ] **Step 5: Commit** `feat(loans): monthly split core, drop plan comparison (#123)`.

### Task 3: Planner storage and API; remove adopt, funding mode, collected

**Files:**
- Modify: `apps/api/migrations/0044_personal_contract_loans.sql` (`personal_loan_planner` table only), `libs/api/db/src/schema.ts`
- Modify: `apps/api/src/personal/contractLoanPlanner.ts` (GET/PUT planner rewritten; delete adopt route, `detectFundingMode`, `computeCollectedByWallet`/`loadCollectedForWallet`, adopted-line sync; `loadLoanFundOverrides` target = cover only)
- Modify: `apps/api/src/personal/contractLoans.ts` (`buildUpcoming`: drop the extra-principal item; loan list/bundle: drop adopted fields; remove the import cycle)
- Modify: `libs/shared/core/src/api-types.ts` (planner types; delete `LoanFundingMode`, `ContractLoanPlannerSettings`, `ContractLoanPlannerAdoptInput`, `collected` in `ContractLoanFundView`)
- Test: rewrite `apps/api/test/personal-contract-loan-planner.test.ts` (branch-new file)

**Interfaces:**
- Table: `personal_loan_planner(user_id PK → users, mode text NOT NULL DEFAULT 'fixed' CHECK IN ('fixed','percent'), amount integer NOT NULL DEFAULT 0 CHECK ≥ 0, percent integer NOT NULL DEFAULT 0 CHECK 0..100, saved_json text NOT NULL DEFAULT '{}', updated_at text NOT NULL)`.
- Produces (api-types):
```ts
export interface ContractLoanPlannerResponse {
  setting: PlannerSetting | null;                 // null until first PUT
  alreadySaved: Record<string, AlreadySaved>;     // by loan id, stale entries dropped
  incomeEstimate: { amount: number; months: string[] }; // avg of last 3 complete months ('YYYY-MM'), transfers excluded
  paydayDay: number;
  loans: { id: string; name: string; rateMicro: number; principalLeft: number }[]; // own, not paid off
  result: PlannerResult | null;                   // computed with income = incomeEstimate.amount
}
export interface ContractLoanPlannerInput {
  mode?: PlannerMode; amount?: number; percent?: number;
  alreadySaved?: Record<string, AlreadySaved | null>; // null clears
}
```
- `GET/PUT /me/personal/loans/planner` (PUT returns the same response). Income average: reuse the #115 monthly sums loader the old spare estimate used; months with no data are skipped; 0 months → amount 0.
- Produces for Task 4: `loadPlannerContext(db, userId, today): Promise<{ setting: PlannerSetting | null; plannerLoans: PlannerLoan[]; paydayDay: number; incomeEstimate: { amount: number; months: string[] }; fundByLoanId: Map<string, string> }>` exported from `contractLoanPlanner.ts`.

- [ ] **Step 1: Failing API tests:** GET before any PUT → `setting: null`, `result: null`; PUT fixed 35.000.000 → `result.loans[0].interestSaving > 0`; PUT percent 30 → `result.monthlyAmount = round(incomeEstimate.amount × 0.3)`; PUT `percent: 101` or negative amount → 422; PUT `alreadySaved` for another user's loan id → 404; `alreadySaved` with a passed `forDate` is not returned; wife's loan absent from `loans`; `POST /me/personal/loans/planner/adopt` → 404; another user GET → own empty data (no leak); query count ≤ 50 (existing counter helper).
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/personal-contract-loan-planner.test.ts` → FAIL.
- [ ] **Step 3: Implement**; edit the migration and schema; delete the removed code paths and their response fields; `buildUpcoming` keeps required interest/principal items only.
- [ ] **Step 4: Run** `cd apps/api && npx vitest run test/personal-contract-loan*.test.ts test/personal-allocation-*.test.ts` → PASS (fix branch-new tests that asserted removed fields; never main's).
- [ ] **Step 5: Commit** `feat(loans): planner setting API, remove adopt and funding mode (#123)`.

### Task 4: Loan lines and summary in the distribution suggestion

**Files:**
- Modify: `apps/api/src/personal/allocationRun.ts` (suggest + accept), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-allocation-loan-summary.test.ts` (new)

**Interfaces:**
- Consumes: `loadPlannerContext`, `planLoanMonthly`, `coverTarget` via `loadLoanFundOverrides`.
- Request: `SuggestRequest.basis?: 'payday' | 'estimate'` (web sends `'payday'` when it came from a waiting payday item, else `'estimate'`).
- Response adds `loanSummary: AllocLoanSummary | null` (null when no planner setting and no loan fund):
```ts
export interface AllocLoanSummary {
  basis: 'payday' | 'estimate';
  income: number; incomeSource: 'actual' | 'average'; // 'average' when estimate, or payday amount was 0
  items: (
    | { kind: 'interest'; loanId: string; loanName: string; amount: number; short: number; depositBefore: string }
    | { kind: 'cover'; walletId: string; walletName: string; amount: number; short: number; coverMonths: number; stressMicro: number; rateMicro: number }
    | { kind: 'principal'; loanId: string; loanName: string; amount: number; short: number }
    | { kind: 'assets'; amount: number }
  )[];
}
```
- Mechanism (no change to `allocationSuggest.ts`): before calling the suggester, prepend fixed lines in this order — `loan-int:<loanId>` per loan, `loan-cover:<walletId>` (amount = min(max(0, cover − fund balance − Σ this payday's interest savings for loans on that fund), amount × priorityCapPct / 100)), `loan-prin:<loanId>` per loan — all with `walletId` = the loan's fund wallet; and drop loan-linked wallets from `priorityFunds`. The suggester's in-order fixed handling produces the short lines. `assets` = sum of the remaining split lines. Percent mode on payday uses the request `amount`; if it is 0, use `incomeEstimate.amount` and `incomeSource: 'average'`.
- Accept: the loan fixed lines become transfers to the fund wallet like any fixed line, with `reason` set to `loan_interest` / `loan_cover` / `loan_principal` on the accept parts (existing `lineId`/`reason` fields).

- [ ] **Step 1: Failing tests:** seed user with planner fixed 35.000.000 and the seed loans; suggest `amount 60.000.000, basis 'payday'` → items in order interest, cover, principal, assets; interest amount = planner saving; `assets` = 60.000.000 − loan items; cover `amount 0` when the fund covers 12 months; after adding a rate entry of +4 points → cover `amount > 0` and `rateMicro` = new rate; `amount 10.000.000` → interest partly funded, `short > 0` on interest, principal `amount 0`; `basis 'estimate'` → `incomeSource 'average'` only when amount came from the estimate (the web passes the estimate as amount); percent mode with `amount 0` on payday → falls back to the average; wife's loan never appears; no planner and no loan fund → `loanSummary: null` and the response equals today's for a non-loan user (regression).
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/personal-allocation-loan-summary.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd apps/api && npx vitest run test/personal-allocation-*.test.ts test/personal-contract-loan*.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(loans): loan lines and summary in payday distribution (#123)`.

### Task 5: Data-access hooks and copy

**Files:**
- Modify: `libs/web/data-access/src/contractLoans.ts` (`useLoanPlanner`, `useSaveLoanPlanner`; delete `useAdoptLoanPlan` and spare/plan helpers), `libs/web/data-access/src/__tests__/contract-loans-hooks.test.tsx` (branch-new)
- Modify: `libs/web/i18n/src/vi.ts`, `libs/web/i18n/src/en.ts` (`loans.planner.*`, `alloc.loanSummary.*`; delete keys only the removed UI used)

- [ ] **Step 1:** hook tests: GET planner returns the response; PUT invalidates `LOANS_KEY` and the allocation suggestion key.
- [ ] **Step 2:** copy (vi verbatim, `// REVIEW`): "Mỗi tháng dành cho khoản vay", "Số cố định", "% thu nhập", "Tháng này chia", "Để dành lãi", "Trả gốc", "Gửi tiết kiệm kỳ hạn đáo hạn trước {date} (ví dụ {example})", "Đã để dành cho kỳ này", "Xong nợ dự kiến", "Theo hợp đồng", "Tổng lãi còn lại", "Kỳ lãi sắp tới", "Chưa đủ để dành lãi · thiếu {amount}/tháng", "Chưa đủ gốc bắt buộc · thiếu {amount}", "Máy tính nhanh: gửi tiết kiệm hay trả trước?", "Không ảnh hưởng kế hoạch"; summary: "Thu nhập kỳ này: {amount}", "Thu nhập ước tính mỗi kỳ: {amount} (TB 3 tháng)", "Phân bổ {amount} để dành lãi {loan}", "Có thể phân bổ {amount} để dành lãi {loan}", same pair for "trả gốc" and "vào tài sản", "→ gửi kỳ hạn đáo hạn trước {date}", "Quỹ nhà đã đủ {months} tháng lãi (lãi +{stress}) · không cần thêm", "{wallet} · thêm {amount} để giữ đủ {months} tháng lãi (lãi suất {rate} +{stress})", "· thiếu {amount}"; interval: "mỗi {n} tháng", "mỗi {n} năm". English equivalents.
- [ ] **Step 3: Run** `npm test -w @cc/web-data-access` and `npm test -w @cc/web-i18n` → PASS.
- [ ] **Step 4: Commit** `feat(loans): planner hooks and copy (#123)`.

### Task 6: Planner screen, loan page, fund page, loan form interval

**Files:**
- Create: `libs/web/screens/src/screens/LoanPlannerScreen.tsx`, `libs/web/screens/src/components/loans/LoanQuickCalcSheet.tsx` (optional)
- Delete: `libs/web/screens/src/screens/LoanPlansScreen.tsx`, `libs/web/screens/src/components/loans/PlanCard.tsx`, `libs/web/screens/src/screens/__tests__/loan-plans.test.tsx` (branch-new)
- Modify: `LoanScreen.tsx` (planner row "{amount}/tháng · xong {MM/YYYY}" or "Chưa đặt"), `LoanFundScreen.tsx` (no collected), `LoanFormScreen.tsx` (interval select next to the schedule), `apps/web` + `apps/zalo` routes: `/loans/plans` → `LoanPlannerScreen` (keep the path)
- Test: `libs/web/screens/src/screens/__tests__/loan-planner.test.tsx` (new), update branch-new `loan-screen.test.tsx`

**Interfaces:** Consumes Task 5 hooks and `planLoanMonthly` (rerun in the browser while typing; save on blur/Enter with the server response as the source of truth).

- [ ] **Step 1: Failing tests:** renders the segmented control and amount; typing 35.000.000 shows "Để dành lãi" with the saving and "Trả gốc" with the rest and an end date; percent mode shows the income line; 5.000.000 shows the "Chưa đủ để dành lãi" warning and no end date; editing "Đã để dành cho kỳ này" PUTs `alreadySaved`; no plan cards / "Áp dụng" anywhere; loan page planner row text; loan form sends `every: 2`.
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- src/screens/__tests__/loan` → FAIL.
- [ ] **Step 3: Implement** per mockup screen 1; quick calculator sheet: inputs amount, savings rate %, term months, loan rate (prefilled) → "Lãi tiết kiệm" vs "Lãi vay tiết kiệm được" for the same days; nothing stored.
- [ ] **Step 4: Run** the loan tests + `src/test/style-guard.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(web): simpler loan planner screen (#123)`.

### Task 7: Distribution summary; remove the old loan funding UI

**Files:**
- Modify: `libs/web/screens/src/screens/AllocSuggestScreen.tsx` (send `basis`; render `loanSummary` as a bullet list card at the top; default amount before payday = planner `incomeEstimate.amount`)
- Modify: `libs/web/screens/src/screens/AllocPlansScreen.tsx`, `libs/web/screens/src/components/loans/LoansSection.tsx` (remove "Số cố định lấy ra trước"/off-top-vs-share and adopted-line UI; keep the loans section and fixed day)
- Test: `libs/web/screens/src/screens/__tests__/alloc-loan-summary.test.tsx` (new); branch-new alloc tests updated only where they asserted removed UI

- [ ] **Step 1: Failing tests:** payday basis → bullets "Thu nhập kỳ này", "Phân bổ … để dành lãi Techcombank – HĐ chính → gửi kỳ hạn đáo hạn trước 20/12/2027", "Phân bổ … trả gốc …", cover line, "Phân bổ … vào tài sản" in that order; estimate basis → "Thu nhập ước tính mỗi kỳ … (TB 3 tháng)" and "Có thể phân bổ …"; short interest shows "· thiếu"; `loanSummary: null` → no card; AllocPlansScreen has no "Số cố định lấy ra trước".
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- src/screens/__tests__/alloc` → FAIL.
- [ ] **Step 3: Implement** per mockup screens 2–3 (`<ul>` list, readable on phone).
- [ ] **Step 4: Run** `npm test -w @cc/web-screens` → PASS; `NX_DAEMON=false npm run typecheck` and `npm run lint` → PASS.
- [ ] **Step 5: Commit** `feat(web): loan summary on payday distribution (#123)`.

### Task 8: Seed and test note

**Files:** `scripts/seed-local.mjs` (`buildLoanSeedSql`), `scripts/seed-local-loans.test.mjs`, `docs/manual-testing/seed-cheat-sheet.md` (Khoản vay section)

- [ ] **Step 1:** seed: planner row fixed 35.000.000, `saved_json` `{}`; no adopted line; distribution plan `Lương tháng` keeps day 26 and its 40/35/25 lines minus any loan line; optional third own loan with `every: 2` is **not** added (keep the list readable — my call). Seed test asserts the planner row and that no fixed line targets Quỹ nhà.
- [ ] **Step 2:** rewrite the Khoản vay section of the cheat sheet: what each screen shows (planner screen, loan page row, distribution summary before payday and on day 26, cover line after a rate change), a 8–10 step checklist, and how to reset a local DB that applied the old 0044 (`rm -rf apps/api/.wrangler/state` then migrations apply + `npm run seed:local`, or the manual SQL to recreate `personal_loan_planner`).
- [ ] **Step 3: Run** `node --test scripts/seed-local.test.mjs scripts/seed-local-loans.test.mjs` → PASS.
- [ ] **Step 4: Commit** `chore: seed and test note for planner v2 (#123)`.

### Task 9: Clean up the old documents

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-loan-planner-design.md` — becomes the single current spec: fold in the v2 content (intent, monthly amount, split, distribution summary, cover kept with the new top-up rule, interval, data), delete the old §8 and §9, the adopt/funding-mode/collected parts of §7, the plan screens in §10, the old planner table in §11, and the §15/§16 decisions that v2 overturned (keep the ones still true, e.g. payments via "+", categories/tags, Quỹ nhà an ordinary wallet). Keep the research §3 and the maths §5.
- Delete: `docs/superpowers/specs/2026-12-05-loan-planner-v2-design.md` (merged into the above), `docs/superpowers/plans/2026-12-02-loan-planner.md` (describes removed code), `docs/superpowers/mockups/loan-planner/1-compare-plans.html`, `1-compare-plans.png`, `2-whole-flow.html`.
- Modify: code comments that cite the deleted files (`grep -rn "2026-12-05-loan-planner-v2\|plans/2026-12-02-loan-planner" apps libs scripts docs`) → point at the merged spec.

- [ ] **Step 1:** rewrite the spec; delete the files; fix references.
- [ ] **Step 2: Verify** the grep returns nothing and `git grep -n "Thoải mái\|Nhanh nhất\|adopt" -- docs/superpowers/specs/2026-12-02-loan-planner-design.md` returns nothing.
- [ ] **Step 3: Commit** `docs(loans): one current spec for the loan planner (#123)`.

## After the tasks (controller)

1. Whole-branch review, one fix wave, scoped re-review.
2. Impeccable critique then audit of the planner, loan page and distribution summary; fix findings.
3. Full `npm test`, typecheck, lint; `npm run e2e -- golden-path` and `WALKTHROUGH=1` walkthrough.
4. Push (PR #168 updates); tunnel from the main worktree after resetting its local DB and seeding; browser-verify; hand off for the owner's manual test.
