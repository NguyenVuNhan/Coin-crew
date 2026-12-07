# Loan planner v3 (loan in the allocation plan, grouped confirm) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move each loan's monthly amount into the allocation plan, count "Đã để dành" from confirmed interest transfers, turn the planner into a view, and confirm a payday's transfers together with checkboxes.

**Architecture:** A new `personal_alloc_plan_loans` table holds one fixed or percent line per loan per plan. The planner API and the distribution suggestion read the plan's loan lines, and run `planLoanMonthly` once per loan on that loan's own amount. "Đã để dành" = confirmed `alloc_transfer` parts for `loan-int:<loanId>` since the last interest date (joined to live transactions), plus the typed amount. On the web, the plan screen gets a "Số cố định mong muốn" section and a "Khoản vay" tab. The planner screen loses its amount setting. A new `/allocation/confirm/:groupKey` screen confirms one accepted suggestion's transfers, with checkboxes.

**Tech Stack:** Hono + Drizzle on D1, Vitest (`cloudflare:test`), React + React Query, shadcn/Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-02-loan-planner-design.md`. **§17 is the revision this plan implements**; §8–§10 still hold where §17 does not change them. Mockup: `docs/superpowers/mockups/loan-planner/5-confirm-flow.html`.

## Global Constraints

- All the #123 rules still hold:
  - `requirePersonal` on every route, and 404 for another user's data.
  - ≤50 D1 queries per request.
  - Money is integer ₫ and rates are in millionths.
  - No "ledger" naming, and no "loan" alone in code names.
  - The wife's contract (`paid_by = 'other'`) is excluded everywhere.
- `libs/shared/core/src/allocationSuggest.ts` is not edited.
- **Never edit or delete a test that exists on `origin/main`.** Main's web fixtures of `AllocPlanView` have no `loans` key, so web code reads `plan.loans ?? []`. API responses always include `loans`. Main's `alloc-plans.test.tsx` needs:
  - testids `alloc-adv-lean`, `alloc-adv-trigger`, `alloc-adv-rounding` (still in "Nâng cao");
  - `alloc-adv-fixed`, which opens `alloc-fixed-sheet` and whose text holds the fixed summary (e.g. "Quỹ khẩn cấp 2.000.000₫").
- Tests created on this branch (see `git diff --name-status origin/main...HEAD`) may be rewritten where the code they cover changes.
- Migration `apps/api/migrations/0046_personal_contract_loans.sql` is edited in place (unmerged). `libs/api/db/src/schema.ts` is kept in step by hand. Never run `drizzle-kit generate`.
- New vi strings carry `// REVIEW`. Copy comes from spec §17 and the mockup verbatim where given.
- UI follows DESIGN.md:
  - app wrappers (`Button`, `Sheet`, `Modal`, `Pill`, `Amount`, `InlineError`);
  - `min-h-11` targets, `tabular-nums` money, `text-base` fields;
  - no raw hex, no raw `<select>` (use `NativeSelect`);
  - keep the `fsl-*` and `data-testid` hooks on kept elements.
- Workers do not run git, build or e2e.

## Review Focus

1. **A loan in the percent section must not count toward the 100% total** of the plan's other lines, and the total label must not say "over".
2. **"Đã để dành" from a merged transfer:** when the interest saving and the principal share one transfer, count only the interest part, capped by the transaction amount. An edited or deleted transaction must change the count.
3. **Grouped confirm with a failing item:** if confirm #2 of 3 fails, #1 stays confirmed, the page shows the error, and the unconfirmed rows stay listed. No double confirm on a retry: confirmed items are gone from the waiting list.
4. **A plan with no loan lines** behaves exactly as #122: no loan lines in the suggestion, and no `loanSummary` unless a loan fund wallet exists.
5. **Deleting or archiving a loan** removes its plan line (cascade), or the API skips archived and paid-off loans. The plan screen must not crash on an unknown loanId.

---

### Task 1: Plan loan lines: storage and plan API

**Files:**
- Modify:
  - `apps/api/migrations/0046_personal_contract_loans.sql`
  - `libs/api/db/src/schema.ts`
  - `libs/shared/core/src/api-types.ts`
  - `apps/api/src/personal/allocationPlans.ts`
- Test (new): `apps/api/test/personal-allocation-plan-loans.test.ts`

**Interfaces (Produces):**
```ts
// api-types.ts
export type AllocPlanLoanMode = 'fixed' | 'percent';
export interface AllocPlanLoanLineView { loanId: string; mode: AllocPlanLoanMode; amount: number | null; bps: number | null; }
// AllocPlanView gains:   loans: AllocPlanLoanLineView[];   (sorted by sort_order, always present in API responses)
// AllocPlanInput gains:  loans?: { loanId: string; mode: AllocPlanLoanMode; amount?: number | null; bps?: number | null }[];
```
`schema.ts`: `personalAllocPlanLoans`, appended next to the loan block with the comment "(0046, #123 §17.5)".

- [ ] **Step 1: Migration.**
  - In `0046`, `personal_loan_planner` keeps only `user_id` (PK), `saved_json` and `updated_at`. Drop `mode`, `amount` and `percent`, and change `schema.ts` to match.
  - Add a table:
```sql
CREATE TABLE `personal_alloc_plan_loans` (
  `plan_id` text NOT NULL REFERENCES `personal_alloc_plans`(`id`) ON DELETE CASCADE,
  `loan_id` text NOT NULL REFERENCES `personal_contract_loans`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `mode` text NOT NULL CHECK (`mode` IN ('fixed', 'percent')),
  `amount` integer,
  `bps` integer,
  `sort_order` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`plan_id`, `loan_id`),
  CHECK ((`mode` = 'fixed' AND `amount` IS NOT NULL AND `amount` >= 0 AND `bps` IS NULL) OR (`mode` = 'percent' AND `bps` BETWEEN 1 AND 10000 AND `amount` IS NULL))
);
CREATE INDEX `personal_alloc_plan_loans_user_idx` ON `personal_alloc_plan_loans` (`user_id`);
```
  Separate the statements with `--> statement-breakpoint` as the file already does.
- [ ] **Step 2: Failing tests** in the new test file:
  - `create plan with a fixed loan line returns loans [{loanId, mode:'fixed', amount: 35000000, bps: null}]`.
  - `percent line stores bps 3000 and amount null`.
  - `PUT replaces loan lines; GET lists them in input order`.
  - `rejects 422: duplicate loanId, fixed without amount, percent bps 0 or 10001, both amount and bps`.
  - `rejects 404 for another user's loan`, and `rejects 422 for paid_by 'other', archived loans`.
  - `deleting the loan removes the line`.
  - `plans without loan lines return loans: []`.
  Follow the setup of `apps/api/test/personal-contract-loans.test.ts` for creating loans.
- [ ] **Step 3: Implement.**
  - In `allocationPlans.ts`, parse `loans` in `parsePlanInput`. A missing `loans` key on PUT means "keep the existing lines"; an empty array clears them.
  - Verify ownership in the same metadata load: one extra query on `personal_contract_loans` by id list.
  - Write the lines with the plan's delete+insert batch.
  - Read them in the plan view loader with one extra query for all plans.
- [ ] **Step 4:** Run the new test file, plus `apps/api/test/personal-allocation-plans.test.ts` (main's, unchanged), and typecheck.

### Task 2: Planner API, counted savings and per-loan suggestion lines

**Files:**
- Modify:
  - `apps/api/src/personal/contractLoanPlanner.ts`
  - `apps/api/src/personal/allocationRun.ts`
  - `libs/shared/core/src/contractLoanMonthly.ts` (only add `loanLineAmount`)
  - `libs/shared/core/src/api-types.ts`
- Tests (rewrite these branch tests):
  - `apps/api/test/personal-contract-loan-planner.test.ts`
  - `apps/api/test/personal-allocation-loan-summary.test.ts`
  - `libs/shared/core/test/contract-loan-monthly.test.ts` (add cases only)

**Interfaces:**
- Consumes: Task 1 (`personalAllocPlanLoans`, `AllocPlanLoanLineView`).
- Produces:
```ts
// contractLoanMonthly.ts
export function loanLineAmount(line: { mode: 'fixed' | 'percent'; amount: number | null; bps: number | null }, income: number): number;
//   fixed → amount ?? 0; percent → Math.round(income * (bps ?? 0) / 10000); never negative
// api-types.ts — replaces ContractLoanPlannerResponse / ContractLoanPlannerInput
export interface CountedSavingTransfer { plannedItemId: string; transactionId: string; date: string; amount: number; }
export interface ContractLoanPlannerLoanView {
  id: string; name: string; rateMicro: number; principalLeft: number;
  planLine: { planId: string; planName: string; mode: AllocPlanLoanMode; amount: number | null; bps: number | null; perPayday: number } | null;
  counted: { forDate: string | null; total: number; transfers: CountedSavingTransfer[] };
  typed: AlreadySaved | null;
  result: PlannerResult | null; // planLoanMonthly for this loan alone; null when planLine is null or perPayday is 0
}
export interface ContractLoanPlannerResponse { incomeEstimate: { amount: number; months: string[] }; paydayDay: number; loans: ContractLoanPlannerLoanView[]; }
export interface ContractLoanPlannerInput { alreadySaved?: Record<string, AlreadySaved | null>; }
// SuggestRequest gains: paydayDate?: string  ('YYYY-MM-DD'; the alloc_suggestion item's dueOn)
// AllocLoanSummaryItem 'interest' and 'principal' gain: noFund?: boolean
```
`PlannerSetting` and `PlannerMode` stay as internal inputs of `planLoanMonthly` (callers pass `{ mode: 'fixed', amount: loanLineAmount(...), percent: 0 }`).

- [ ] **Step 1: Failing tests.**
  - **Core:** `loanLineAmount`:
    - fixed 35_000_000 → 35_000_000;
    - percent 3000 on 40_000_000 → 12_000_000;
    - percent with income 0 → 0;
    - null amount → 0.
  - **Planner API:**
    - `GET: loan not in the current plan → planLine null, result null`.
    - `GET: fixed line → planLine.perPayday = amount and result.loans[0].loanId = loan`.
    - `GET: percent line uses incomeEstimate.amount`.
    - `counted: two confirmed alloc_transfer items with a loan-int part after lastInterestDate sum into counted.total; one dated before lastInterestDate is ignored; a waiting or skipped one is ignored`.
    - `counted: merged transfer (loan-int part 3_000_000 + loan-prin part 20_000_000, transaction 23_000_000) counts 3_000_000; after editing the transaction to 2_000_000 it counts 2_000_000`.
    - `counted: deleting the transaction drops it`.
    - `alreadySaved passed to the engine = counted.total + typed.amount when typed.forDate equals the loan's nextInterestDate`.
    - `PUT accepts only alreadySaved; mode/amount/percent are ignored`.
    - Build the confirmed items through the real accept and confirm endpoints: `POST /me/personal/allocation/accept` with parts carrying `lineId: 'loan-int:<id>'`, then `POST /me/personal/planned/:id/confirm`.
  - **Suggestion:**
    - `no loan lines in the run plan → no loan-int/loan-prin fixed lines`.
    - `fixed loan line 35_000_000 → interest + principal lines sum ≤ 35_000_000 and go to the fund wallet`.
    - `percent line 30% of amount 40_000_000 → 12_000_000 budget`.
    - `basis payday + paydayDate 2027-01-05 with today 2027-01-09 plans for the 2027-01-05 payday` (final-review item 1).
    - `cover: when the cap or income is 0 and the need is > 0, the cover item has short = need and amount 0`; it is never "ok" (item 3).
    - `loan without a fund wallet → interest/principal summary items have noFund: true and short 0` (item 4).
- [ ] **Step 2: Implement.**
  - `loadPlannerContext(db, userId, today, planId?)` reads:
    - the run plan's loan lines (`planId` given), else the current plan's;
    - the plan name;
    - the counted savings, in one query: `personal_planned_items` (kind `alloc_transfer`, status `confirmed`, `transaction_id` not null, `meta LIKE '%loan-int:%'`) inner join `personal_transactions` on id and user.
  - Filter per loan in JS: `dueOn > (state.lastInterestDate ?? terms.startDate)`.
  - Count rule (§17.3): the transaction amount when the interest part is the item's only part, else `min(part.amount, tx amount)`.
  - The planner GET and the suggestion run `planLoanMonthly` per loan, with `alreadySaved = { forDate: state.nextInterestDate, amount: counted.total + typed }`.
  - Remove the planner `setting`. Keep the query count within §13 and note the new cost in the route comment.
- [ ] **Step 3:** Run the three test files, plus main's `personal-allocation-run.test.ts` and `personal-allocation-accept.test.ts` unchanged, and typecheck.

### Task 3: Web data and copy; plan screen loan lines

**Files:**
- Modify:
  - `libs/web/data-access/src/contractLoans.ts` (types follow Task 2; `useSaveLoanPlanner` sends only `alreadySaved`)
  - `libs/web/data-access/src/allocation.ts` (`useSuggestion` passes `paydayDate`)
  - `libs/web/i18n/src/en.ts`, `vi.ts`
  - `libs/web/screens/src/screens/AllocPlansScreen.tsx`
  - `libs/web/screens/src/components/allocation/*` (if a new `AllocPlanLoanRow.tsx` helps)
- Test (new): `libs/web/screens/src/screens/__tests__/alloc-plan-loans.test.tsx`

**Copy** (vi / en):
- `alloc.fixedSection` = "Số cố định mong muốn" / "Target fixed amounts"
- `alloc.addFixedRow` = "Thêm số cố định" / "Add fixed amount"
- `alloc.addTabLoan` = "Khoản vay" / "Loans"
- `alloc.loanModeFixed` = "Số cố định" / "Fixed amount"
- `alloc.loanModePercent` = "% thu nhập" / "% of income"
- `alloc.loanPctNote` = "% thu nhập · không tính vào 100%" / "% of income · not part of 100%"
- `alloc.loanLineMeta` = "Lãi + gốc · xong dự kiến {end}" / "Interest + principal · done by {end}"
- `alloc.loanLineMetaNone` = "Lãi + gốc" / "Interest + principal"

**Behaviour** (§17.1):
- **Draft and save:** `loanLines` draft state, initialised from `plan.loans ?? []` and sent as `loans` in the save input.
- **"Số cố định mong muốn":**
  - Renders above "Tỷ lệ mong muốn" when the draft has a fixed loan or a #122 fixed line.
  - Contents: loan rows (house icon, name, meta, amount `MoneyInput`-style field like `alloc-fixed-amount`), then the #122 fixed row. That row is the moved button `alloc-adv-fixed`: label `alloc.fixedLinesTitle` becomes `alloc.fixedSection` in the row title, and it keeps `{fixedSummary}`.
  - With no fixed lines at all, the section is replaced by one row `alloc-adv-fixed` ("Thêm số cố định", summary "—"), placed under the percent list card.
  - "Nâng cao" keeps lean, trigger and rounding.
- **Percent loan rows** sit inside the percent list card with a `%` input and the sub-line `alloc.loanPctNote`. They are **excluded from `totalKindBps`**.
- **Add sheet:**
  - A new tab `alloc.addTabLoan` lists own, unpaid, unarchived loans not already in the draft (`useLoans`).
  - Picking one shows a two-option toggle (fixed / %) and adds the row with an empty amount.
  - The new row's input gets focus (the pattern of `focusKindId`).
- **Remove:** a row has the same remove affordance as kinds. Look at how kinds are removed in this screen and mirror it.
- **testids:**
  - `alloc-plan-loan-<loanId>`, `alloc-plan-loan-amount-<loanId>`, `alloc-plan-loan-pct-<loanId>`;
  - `alloc-add-tab-loan`, `alloc-add-loan-<loanId>`, `alloc-add-loan-mode-fixed`, `alloc-add-loan-mode-percent`.

- [ ] Tests:
  - `fixed section hidden with no fixed lines; alloc-adv-fixed row shows under percent list`.
  - `adding a loan as fixed shows the section and saves loans:[{loanId, mode:'fixed', amount}]`.
  - `percent loan excluded from 100% total`.
  - `plan fixture without loans key renders`.
- [ ] Run the new test plus main's `alloc-plans.test.tsx` unchanged, and typecheck and lint.

### Task 4: Planner screen as a view

**Files:**
- Modify: `libs/web/screens/src/screens/LoanPlannerScreen.tsx`, and i18n keys as needed.
- Test (rewrite, branch-only): `libs/web/screens/src/screens/__tests__/loan-planner.test.tsx`

**Behaviour** (§17.2, mockup panel 4):
- **Remove:** the amount card (mode toggle, amount, percent) and its save logic.
- **Per loan with `planLine`:**
  - The `Pill` "Trong kế hoạch “{plan}”".
  - "Mỗi kỳ: {amount} (số cố định)" or "Mỗi kỳ: {pct}% thu nhập ≈ {amount}".
  - The link "Sửa trong kế hoạch" to `/allocation/plans`.
  - End date, next interest bill, and a progress bar of `counted.total + typed` against the bill.
  - The sub-line "Đã để dành {total} = {counted} từ {n} chuyển khoản đã xác nhận + {typed} bạn nhập".
  - An expandable list of counted transfers (date, amount).
  - The saving per payday, the deposit hint, and the upcoming bills (existing parts).
  - The "Bạn nhập thêm (ngoài app)" field. It saves on blur, like today's already-saved field, and keeps that pending-save fix: queue a second blur rather than dropping it.
- **Per loan without `planLine`:**
  - Muted card, `Pill` "Chưa trong kế hoạch".
  - Text: "Thêm vào “Số cố định” hoặc “Tỷ lệ mong muốn” để bật kế hoạch."
  - `Button` "Thêm vào kế hoạch phân bổ" with `href="/allocation/plans"`.
- **Keep** the quick-calc sheet.
- **Copy:** vi as written above; en: "In plan “{plan}”", "Not in a plan", "Edit in plan", "Add to allocation plan", "Add it to “Target fixed amounts” or “Target percentages” to turn the planner on.", "Saved outside the app".
- [ ] Tests: `not-in-plan card with link`, `in-plan card shows per-payday amount and counted breakdown`, `typed field saves alreadySaved only`.

### Task 5: Grouped payday confirm

**Files:**
- Create:
  - `libs/web/screens/src/screens/AllocConfirmScreen.tsx`
  - `libs/web/screens/src/components/allocation/allocTransferGroups.ts`
- Modify:
  - `libs/web/screens/src/App.tsx` (route `/allocation/confirm/:groupKey` inside `PersonalRoute`)
  - `RecurringScreen.tsx` (waiting list)
  - `SpendingBook.tsx` (home waiting count)
  - `AllocSuggestScreen.tsx` (after accept: navigate to the group)
  - i18n
- Tests (new):
  - `libs/web/screens/src/screens/__tests__/alloc-confirm.test.tsx`
  - `libs/web/screens/src/components/allocation/__tests__/alloc-transfer-groups.test.ts`

**Interfaces:**
```ts
export interface AllocTransferGroup { key: string; dueOn: string; planId: string | null; items: PlannedItemView[]; total: number; }
export function allocGroupKey(item: PlannedItemView): string; // meta.suggestionItemId if string, else `${meta.planId ?? 'none'}~${item.dueOn}`
export function groupAllocTransfers(items: PlannedItemView[]): AllocTransferGroup[]; // only kind 'alloc_transfer' && status 'waiting'; order by dueOn then first appearance
```

**Behaviour** (§17.4, mockup panels 1–2):
- **RecurringScreen and the home count:**
  - Waiting `alloc_transfer` items render as one row per group. It is a `Link` to `/allocation/confirm/<encoded key>`, `data-testid="alloc-confirm-group"`.
  - Title "Phân bổ {date}" / "Distribution {date}". Meta "{n} chuyển khoản · {total}" / "{n} transfers · {total}".
  - Other waiting kinds are unchanged. The count in the heading and on the home pill counts a group as one.
- **AllocConfirmScreen:**
  - Loads `usePlannedItems` (`@cc/web-data-access/recurring`). Not found or empty → `EmptyState` "Đã xác nhận hết" with a link back.
  - **Summary card:** the §9 bullets, built from the items' `meta.parts` reasons (`loan_interest`, `loan_principal`, `loan_cover`, others → assets), using the loan names from `useLoans`.
  - **Rows:** each item is a `TransactionRow` (`components/TransactionRow.tsx`) fed a synthetic `BookRow` built from `item.draft`: type transfer, wallet to toWallet, amount, date `dueOn`.
  - A `Checkbox` (shadcn `ui/checkbox`) sits left of each row, `aria-label` the row title, checked by default.
  - Tapping the row (`onOpenEntry`) navigates to `/entries/new?planned=<id>`. That is the same edit-and-confirm as other waiting items.
  - **Footer `Button`:** "Xác nhận {n} chuyển khoản · {total}" / "Confirm {n} transfers · {total}". It is disabled when nothing is checked, and while the run is in flight.
  - **Run:** confirm the checked items, then skip the unchecked ones, sequentially, with the existing `useConfirmPlanned` / `useSkipPlanned` mutations (`mutateAsync`).
  - **On error:** stop, show `InlineError`, and let the list refetch so done items vanish.
  - **On success:** a `Snackbar`, then navigate to `/recurring`.
  - **testids:** `alloc-confirm-row-<id>`, `alloc-confirm-check-<id>`, `alloc-confirm-submit`, `alloc-confirm-summary`.
- **AllocSuggestScreen:** after `useAcceptSuggestion` succeeds, navigate to `/allocation/confirm/<allocGroupKey(res.items[0])>` when `res.items.length > 0`. Keep the existing toast text.
- [ ] Tests:
  - group helper: key by suggestionItemId, fallback key, ignores non-waiting;
  - screen: unchecking one then submitting calls confirm for 2 and skip for 1;
  - a failing confirm stops and shows the error;
  - recurring list shows one group row for 3 transfers.
- [ ] Run the new tests plus main's `recurring-screen.test.tsx`, `recurring-home-row.test.tsx` and `alloc-suggest.test.tsx` unchanged, and typecheck and lint.

### Task 6: Seed, test note, dead copy

**Files:**
- `scripts/seed-local.mjs`
- `scripts/seed-local-loans.test.mjs`
- `docs/manual-testing/seed-cheat-sheet.md`
- `libs/web/i18n/src/en.ts` and `vi.ts`
- `libs/web/i18n/src/__tests__/loan-planner-keys.test.ts`

- **Seed:**
  - Remove the planner mode/amount row. Keep a `personal_loan_planner` row with `saved_json` `{}`.
  - Add a `personal_alloc_plan_loans` row: the current plan, the owner's loan, fixed 35.000.000.
  - Add one confirmed `alloc_transfer` with a `loan-int:<loan>` part and its real transfer transaction (2 months ago, 3.000.000) so "Đã để dành" shows a counted transfer.
  - Add one waiting group of 3 `alloc_transfer` items (same `meta.suggestionItemId`, dueOn today) for the confirm page.
  - Remove the stale "spare window" comments.
- **Test note:** rewrite the "## Khoản vay (#123)" steps for the plan line, the confirm page and the counted savings. Add: "local DBs that applied an earlier 0046 must be reset (same steps as above)".
- **Remove the dead keys:**
  - `endByPlan`, `upcomingPlanMeta`, `planRowNone`, `planRowCurrent`, `fundPrincipalCollected`;
  - all `loans.plan.*` and the planner amount keys no longer used after Task 4.
  - Grep each key before removing it. Keep `adoptConfirmCancel`, `planRowDetail` and `planRowTitle` if they are still used.
- **Code clean-up:** remove the dead `upcomingExtraPrincipal` branch.
- **Branch test:** rename the "ledger" fixture names in the branch test `alloc-loan-summary.test.tsx`.
- [ ] Run `node --test scripts/seed-local-loans.test.mjs` and the i18n key test, and typecheck.

## After the tasks (controller)
1. Final whole-branch review (opus), one fix wave, then a scoped re-review.
2. Impeccable critique, then audit, on the plan screen, planner, confirm page and distribution summary; fix the findings.
3. Full `npm test`, typecheck and lint; build; `npm run e2e -- golden-path`; walkthrough.
4. `git push --force-with-lease` and the PR #168 description; main-worktree hand-off with tunnel and browser verification.
