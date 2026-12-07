# Loan planner v4 (saving wallets, yearly minimum, simpler pages) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Implement spec §18:
- a "Tiết kiệm" wallet kind with a goal;
- "Đã để dành" = the saving wallet's balance;
- a yearly minimum principal;
- simpler planner, loan and loan-form pages;
- the add-to-plan mode picked from where you start.

**Spec:** `docs/superpowers/specs/2026-12-02-loan-planner-design.md` **§18** (it amends §7, §10, §17).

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
- `WalletKind` stays `'everyday' | 'investment'` plus the new `'saving'`. Main's web fixtures have no `savingGoal` key, so web reads `wallet.savingGoal ?? null`.

## Review Focus
1. **A saving wallet linked to two loans:** the balance goes to the earliest bill first, and the other loan gets the rest. No double counting.
2. **Fund wallet rules:**
   - Changing a loan's fund wallet to a non-saving wallet → 422.
   - Archiving or deleting the saving wallet → the loan's fund wallet becomes null (existing `ON DELETE SET NULL`), and the planner shows "Chưa chọn ví tiết kiệm".
3. **Yearly minimum vs the plan's amount:** when the plan's amount is below it, "Chưa đủ gốc bắt buộc" shows the shortfall.
4. **Main's tests:**
   - `alloc-plans.test.tsx`: `alloc-adv-fixed` → `alloc-fixed-sheet` → `alloc-fixed-add` still adds a wallet fixed line.
   - The transactions-screen tests on main still pass with the new `?tag=` support.
5. **A saving wallet with no goal:** the create form refuses to save without a goal. An API-created one (goal null) renders without crashing.

---

### Task 1: Loans and planner API (§18.2, §18.3, §18.5 data, §18.7)
**Files:**
- `apps/api/migrations/0046_personal_contract_loans.sql`
- `libs/api/db/src/schema.ts`
- `libs/shared/core/src/api-types.ts`
- `libs/shared/core/src/contractLoan.ts` (terms gain `minPrincipalPerYear`)
- `libs/shared/core/src/contractLoanMonthly.ts` (required principal ≥ `ceil(minPerYear/12 /1000)*1000` per payday when > 0)
- `apps/api/src/personal/contractLoans.ts` (read/write `minPrincipalPerYear`; fund wallet must be kind `saving` or 422)
- `apps/api/src/personal/contractLoanPlanner.ts`:
  - `saved` = the fund wallet VND balance, assigned earliest bill first across loans sharing a wallet;
  - remove the counted query, the typed amount and the PUT route;
  - `ContractLoanFundView.nextBill`.
- `apps/api/src/personal/allocationRun.ts` (`alreadySaved` from the wallet balance)
- The `personal_loan_planner` table is dropped (migration, schema, seed references).
- **Tests (branch files, rewrite as needed):**
  - `personal-contract-loan-planner.test.ts`, `personal-contract-loans.test.ts`, `personal-allocation-loan-summary.test.ts`;
  - `contract-loan-monthly.test.ts` (add);
  - for any fixture fund wallet, create it with `kind: 'saving'` (wallet create already accepts `kind`; Task 1 adds `'saving'` to `isWalletKind` and `WalletKind` so this works).

**Interfaces (Produces):**
```ts
// api-types.ts
type WalletKind = 'everyday' | 'investment' | 'saving'
ContractLoanView / input: minPrincipalPerYear: number
ContractLoanFundView.nextBill: { date: string; amount: number; depositBefore: string } | null
ContractLoanPlannerLoanView: { id; name; rateMicro; principalLeft; minPrincipalPerYear; fundWalletId: string | null; saved: number; planLine; result } // counted/typed removed
ContractLoanPlannerInput removed
```
- [ ] **Tests:**
  - fund wallet not saving → 422;
  - two loans on one wallet split the balance by earliest bill;
  - min 120_000_000/year → required principal per payday ≥ 10_000_000, and a smaller plan amount gives requiredShort > 0;
  - `nextBill` on the fund view;
  - the planner GET has no `counted`/`typed`;
  - the PUT planner route → 404.
- [ ] **Run:** these files, plus main's `personal-allocation-run`, `personal-allocation-accept` and `personal-wallets*` tests unchanged, and typecheck and lint.

### Task 2: Saving wallet API (§18.1, §18.7)
**Files:**
- `0046` migration and `schema.ts` (`personal_saving_goals`)
- `apps/api/src/personal/wallets.ts`:
  - `savingGoal` on views;
  - create/update input `savingGoal?: { targetAmount: number; targetDate: string } | null`;
  - only allowed when kind is `saving` (else 422);
  - writes in the same batch.
- `api-types.ts`
- **Tests (new file):** `apps/api/test/personal-saving-wallets.test.ts`

**Interfaces:** `WalletDetailView.savingGoal?: { targetAmount: number; targetDate: string } | null` (optional in the type, always sent by the API).
- [ ] **Tests:**
  - create a saving wallet with a goal → the GET returns it;
  - update the goal, then clear it;
  - a goal on an everyday wallet → 422;
  - another user's wallet → 404;
  - deleting the wallet removes the goal.

### Task 3: Web — saving wallet create/edit and goal card (§18.1)
**Files:**
- `libs/web/data-access` (types)
- the wallet create/edit UI (find it from `WalletsScreen.tsx` / `FirstWalletSheet.tsx`; add "Tiết kiệm" to the kind choice)
- `WalletScreen.tsx` (goal card)
- i18n
- **Tests (new):** `libs/web/screens/src/screens/__tests__/saving-wallet.test.tsx`

**Behaviour:**
- **Kind "Tiết kiệm":** the form shows a two-option goal choice, "Mục tiêu số tiền" / "Gắn khoản vay".
  - **Target:** amount (`AmountField`) and date (`DateField`/date input like other forms).
  - **Loan:** a list of own unarchived loans with checkboxes. On save, update each picked loan's `fundWalletId` to the new wallet (`useSaveLoan`).
  - Save is disabled until the goal is complete.
- **Goal card on `WalletScreen` for saving wallets:**
  - **Target:** progress, remaining, date, and "≈ {x}/tháng".
  - **Loan:** `useLoanFund(walletId)`. It shows "Lãi phải trả {date}: {bill}", progress, the deposit hint, and a second line for the 12-month cover with "Đủ" / "Thiếu {x}".
  - Over the goal → "Đã đủ".
- **Copy (vi // REVIEW / en):**
  - "Tiết kiệm" / "Saving";
  - "Mục tiêu số tiền" / "Amount goal";
  - "Gắn khoản vay" / "Link a loan";
  - "Đạt {amount} trước {date}" / "Reach {amount} by {date}";
  - "Đã đủ" / "Goal reached";
  - "≈ {amount}/tháng" / "≈ {amount}/month".

### Task 4: Web — loan form, loan page, planner, plan add-flow, transactions tag filter (§18.2–§18.6)
**Files:**
- `LoanFormScreen.tsx`:
  - principal mode → `NativeSelect`;
  - remove the shorten toggle and the day-count setting;
  - add "Gốc tối thiểu mỗi năm" (`AmountField`);
  - the fund picker lists only saving wallets, with a "Tạo ví tiết kiệm" link to the wallet create flow.
- `LoanScreen.tsx`:
  - the "Lãi phải trả {date}" progress (from `useLoanFund` `nextBill` and `have`);
  - replace the "Đã trả" list with the row "Xem các khoản đã trả" → `/transactions?tag=<tagId>`. Find the loan's tag id from its part defaults (`useLoanPartDefaults`); hide the row when there is no tag.
- `TransactionsScreen.tsx`: read `?tag=` into the existing tag filter.
- `LoanPlannerScreen.tsx`:
  - remove the progress bar, the counted list and the typed field;
  - add a `Button` "Ghi số đã để dành trước đây" that opens a `Sheet` with the saving wallet's start amount (`AmountField`) and saves through the wallet update hook;
  - show "Gốc tối thiểu: {x}/năm" when > 0;
  - with no fund wallet, show "Chưa chọn ví tiết kiệm" and a link to the loan edit page.
- `AllocPlansScreen.tsx`, `AllocPlanLoanRow.tsx`:
  - the fixed-line sheet (`alloc-fixed-sheet`) gains a "Khoản vay" list, which adds as fixed;
  - the add sheet's loan tab adds as percent with no mode toggle (remove `alloc-add-loan-mode-*`);
  - a loan already in the other section shows "Chuyển sang số cố định" / "Chuyển sang %" and moves when picked;
  - the row meta shows "tối thiểu gốc {x}/năm" when > 0.
- i18n
- **Tests:** rewrite the branch tests `loan-planner.test.tsx`, `loan-screen.test.tsx` and `alloc-plan-loans.test.tsx`; add `loan-form-v4.test.tsx` and `transactions-tag-param.test.tsx`.

### Task 5: Seed, test note, copy clean-up
- **Seed:**
  - "Quỹ nhà" becomes kind `saving`, with no target goal; it is linked by the loan.
  - Add one target-goal saving wallet, "Quỹ du lịch": 30.000.000 ₫ by about 6 months from now.
  - Remove the `personal_loan_planner` row.
  - The loan gets `min_principal_per_year` 100.000.000.
- **Test note:** rewrite the "## Khoản vay" section for §18.
- **Copy:** remove i18n keys left unused by Tasks 1–4 (grep each). Update `loan-planner-keys.test.ts`.
- **Run:** `node --test scripts/seed-local-loans.test.mjs`, the i18n tests and typecheck.

## After the tasks (controller)
1. Final review (opus), fix wave, re-review.
2. Impeccable critique, then audit; fix the findings.
3. Full tests, e2e, push.
4. Main-worktree reset of the loan tables, then migrate, seed, restart the tunnel and verify in the browser.
