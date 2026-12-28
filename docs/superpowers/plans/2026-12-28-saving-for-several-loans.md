# One Saving for Several Loans: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule). The coordinator reviews every diff and runs the tests. Gemini may add tests but never edits, deletes or runs them. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A saving can count for up to 10 loans, divided automatically or by typed amounts, and every đồng counts for one loan only.

**Architecture:** One pure function in `@cc/core-loans` divides savings over loans; the API uses it for the figures and the web for the live preview. A new table holds the links of shared savings only; a single link stays in `loan_id`. When the money comes back, the division is stored.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, React Query, shadcn/ui, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-saving-for-several-loans-design.md`. Every worker reads it first. Rules, texts and example numbers (D1-D17, R1-R6, O1-O4) are there and are not repeated here.

**Questions for the owner:** none.

## Global Constraints

- Branch: `feat/saving-for-several-loans`. Each worker uses its own worktree and branch from its tip, for example `feat/divide-savings`; the coordinator merges back.
- The deposit term dropdown (`feat/more-deposit-terms`, 61d3a207) is already merged into this branch. If its pull request #250 gets more commits before it goes live, merge them before Task 7.
- The migration is hand-written: `0061_deposit_loans.sql`, or the next free number. It only adds. Never run `drizzle-kit generate`.
- Money is whole đồng in safe integers. Sums use `BigInt`.
- Exact texts from section 5 of the spec, always in both `vi.ts` and `en.ts`.
- Components from `libs/web/ui/COMPONENTS.md`; theme colours only; targets at least 44 px, fields 16 px, money in `tabular-nums`.
- Keep the existing test ids: `deposit-loan-row`, `deposit-loan-remove`, `deposit-loan-option-<id>`, `deposit-loan-warning`, `deposit-loan-pill`, `deposit-loan-link`, `loan-returned-<id>`, `loan-save-again-<id>`.
- A worker that finds a gap or a contradiction with the code stops and reports. It makes no design choice.
- Each task ends with a typecheck that passes and one commit.

## Who builds what, and when

| Wave | Tasks that run at the same time | Agent |
|---|---|---|
| 1 | Task 1 (table), Task 2 (division) | Codex Astra medium, Gemini Neon high |
| 2 | Task 3 (returned money), Task 6 (picker and card) | Gemini Neon high, Gemini Neon high |
| 3 | Task 4 (loading and reading), Task 7 (forms), Task 8 (loan page, lists, settle sheet) | Gemini Neon high, Gemini Neon high, Gemini Helium high |
| 4 | Task 5 (writing) | Gemini Neon high |
| 5 | Task 9 (existing tests, seed, end-to-end) | Codex Astra medium |
| 6 | Task 10 (review), 11 (preview), 12 (live) | Coordinator |

Never more than three workers. At most one Codex worker is needed at a time. Tasks 7 and 8 need only the types from Task 2 and the components from Task 6, so they do not wait for Task 4.

## Review Focus

1. Money counted twice: shares must be fixed in the same write that returns the money. (Tasks 3 and 5)
2. Existing figures: a loan without shared savings gives the same numbers as before. (Tasks 3, 4 and 9)
3. An old app or old Worker never removes extra loans. (Tasks 4 and 5)
4. The hourly job stays within 45 statements with a shared saving. (Task 5)
5. The preview in the form equals what the server returns after saving. (Tasks 2 and 7)

## File Map

| File | Responsibility | Task |
|---|---|---|
| `apps/api/migrations/0061_deposit_loans.sql` (new), `libs/api/db/src/schema.ts` | Table `personalDepositLoans` | 1 |
| `apps/api/src/auth/purgeUsers.ts` | Account deletion | 1 |
| `libs/shared/loans/src/divideSavings.ts` (new) | Division, splits, preview | 2 |
| `libs/shared/core/src/api-types.ts`, `loanOverview.ts`, `validation.ts` | Request and response fields | 2 |
| `libs/api/domain/src/loanSavings.ts` | Returned money and new money for a group of loans | 3 |
| `apps/api/src/personal/depositLoans.ts` (new) | Reading rule, parsing, link statements | 4, 5 |
| `apps/api/src/personal/loanSavings.ts`, `loanReadiness.ts`, `loanHistory.ts` | Loading a group; two GET routes | 4 |
| `apps/api/src/personal/termDeposits.ts`, `termDepositJob.ts`, `loanSettings.ts` | Writes | 4 (GET only), 5 |
| `libs/web/loans/src/data/savingsPlan.ts` (new) | Query hook | 6 |
| `libs/web/loans/src/components/DepositLoanRow.tsx`, `DepositLoansCard.tsx` (new), `DepositLoansSheet.tsx` (new), `depositLoans.ts` (new) | Card, picker, form state | 6 |
| `libs/web/screens/src/screens/EntryPage.tsx`, `libs/web/loans/src/components/DepositSheet.tsx` | Forms and the saving's sheet | 7 |
| `LoanReadinessCards.tsx`, `ManualLoanSheets.tsx`, `DepositList.tsx`, `LoanScreen.tsx`, `TransactionDetail.tsx` | Loan page, settle sheet, lists | 8 |

---

### Task 1: The table — Codex Astra

**Files:** create the migration; modify `libs/api/db/src/schema.ts`, `apps/api/src/auth/purgeUsers.ts`; test `apps/api/test/schema-deposit-loans.test.ts` (new).

**Produces:** `personalDepositLoans` with `userId, depositId, loanId, sortOrder, typedAmount, finalAmount, createdAt`, and the unique index `personal_term_deposits_owner_id_uq`.

- [ ] Write the failing tests: the migration works on a filled database and leaves `personal_term_deposits` rows unchanged; another person's loan or saving is refused; `typed_amount` 0 or a fraction, `sort_order` 10, and the same loan twice are refused; deleting the saving removes its rows; deleting one loan removes only that loan's row and clears `loan_id`; deleting the account removes all rows.
- [ ] Add the SQL exactly as in section 1 of the spec, and the same table in the schema, declared after both tables it points to.
- [ ] Add the table to `PERSONAL_TABLES` before `personalContractLoans`.
- [ ] Run the new tests, `migration-0060`, `schema-deposit-loan`, `account-delete` and `typecheck`.

**Done when:** those tests pass and `npx -w @cc/api wrangler d1 migrations apply fsl --local` works on a checkout that already has data.

### Task 2: The division — Gemini Neon

**Files:** create `libs/shared/loans/src/divideSavings.ts` (export it from `index.ts`) and `libs/shared/loans/test/divide-savings.test.ts`; modify `libs/shared/core/src/api-types.ts`, `loanOverview.ts`, `validation.ts`, and `libs/web/i18n/src/{vi,en}.ts` for the new validation reason.

**Produces:** the types and `divideSavings`, `splitByShares` from section 2, the API fields from section 4, and:

```ts
export const MAX_SAVING_LOANS = 10;
export interface SavingDraft {
  amount: number; endDate: string | null; walletId: string; links: SavingLink[];
  ownCashUsed: number;          // taken from this wallet's own cash, as in loanDepositDeadline
  replacesDepositId?: string;   // when editing
}
export interface SavingPreview {
  shares: SavingShare[]; incomplete: boolean;
  late: { loanId: string; date: string }[];   // ticked loans whose first uncovered bill is before endDate
}
/** Shortfall of the loan's next unpaid bill; null when it has none. */
export function loanMissing(plan: LoanSavingsPlan, loanId: string): number | null;
/** The plan without the edited saving, and without the returned money the draft spends. */
export function planWithoutDraft(plan: LoanSavingsPlan, draft: SavingDraft): LoanSavingsPlan;
/** Section 3, "opening a new saving": which returned money is used, oldest first. `limits` = fixed shares per loan, null when automatic. Task 3 uses it too. */
export function spendReturned<T extends { loanId: string; amount: number; returnedOn: string }>(
  lots: readonly T[], amount: number, loanIds: readonly string[], limits: ReadonlyMap<string, number> | null,
): { lots: T[]; used: number };
export function previewSaving(plan: LoanSavingsPlan, draft: SavingDraft): SavingPreview;
export function depositLinks(d: Pick<TermDepositView, 'loanId' | 'loanLinks'>): { loanId: string; typedAmount: number | null; finalAmount: number | null }[];
```

Details:
- `planWithoutDraft` removes the saving `replacesDepositId`, then takes `ownCashUsed` from returned money in that wallet with `spendReturned`.
- `previewSaving` finds `late` on `planWithoutDraft`, then adds the draft and divides. A new saving counts as the newest (`createdAt` after all others); an edited one keeps its id and `createdAt`, so ties fall the same way as on the server. Without an `endDate`, use `plan.today` and return no late loans.
- "First uncovered" is the first bill where the loan's bills up to and including it exceed its money available by that bill's day.
- `loanMissing` needs a plan that already leaves out the edited saving.

- [ ] Write tests D1-D17 with the exact numbers of the spec, times 1,000,000, and the three splits.
- [ ] Add property tests with a fixed random seed (200 cases): shares of a complete saving add up to its amount, no share is negative, the order of the input lists does not matter, and one-loan savings always get their full amount.
- [ ] Add: for one loan, `late` agrees with `loanDepositDeadline` (`endDate > deadline`) in 100 seeded cases.
- [ ] Implement. `outstandingPrincipal` 0 means no bill counts.

**Done when:** the new tests and `deposit-deadline.test.ts` pass, and `typecheck` passes for the whole workspace.

### Task 3: Returned and new money for a group — Gemini Neon

**Files:** modify `libs/api/domain/src/loanSavings.ts`; test `libs/api/domain/test/loan-savings-shared.test.ts` (new).

**Consumes:** `splitByShares`, `spendReturned`, `divideSavings` and the plan types from Task 2.

**Produces:**
```ts
export interface GroupSaving {
  id: string; walletId: string; amount: number; startDate: string; endDate: string; createdAt: string;
  paidFromOther: boolean;
  links: { loanId: string; typedAmount: number | null; finalAmount: number | null }[];
  returned: { date: string; interest: number } | null;   // interest really credited
}
export interface GroupInput {
  loans: readonly (PlanLoan & { payments: readonly { walletId: string; date: string; amount: number }[] })[];
  savings: readonly GroupSaving[]; balances: ReadonlyMap<string, number>; today: string;
}
export interface GroupResult {
  plan: LoanSavingsPlan;
  divided: Map<string, DividedSaving>;       // active savings
  newThisMonth: Map<string, number>;         // key: loan id
}
export function groupSavings(input: GroupInput): GroupResult;
```

- [ ] Keep `loanSavings(input)` with its signature. It becomes a call into the shared code with one loan, so `loan-savings.test.ts` proves nothing changed.
- [ ] Write tests R1-R6 and O4, and: a payment of H never lowers C's returned money; an unclaimed typed part is ready for nobody; a saving opened and closed on the same day; two savings returned on one day to one wallet; a loan outside the group is ignored.
- [ ] Add a comparison test: keep a copy of the old function inside the test file and compare it with the new one for one loan in 300 seeded random cases.
- [ ] Implement in the order of section 3: events, returned money left, balance limit, `divideSavings`, new this month.

**Done when:** `loan-savings.test.ts` is unchanged and passes, and the new tests pass.

### Task 4: Loading and reading — Gemini Neon

**Files:** create `apps/api/src/personal/depositLoans.ts`; modify `loanHistory.ts`, `loanSavings.ts`, `loanReadiness.ts`, and only the GET route and `toDepositView` in `termDeposits.ts`; test `apps/api/test/shared-savings-read.test.ts` (new).

**Consumes:** Tasks 1, 2 and 3.

**Produces:**
```ts
// depositLoans.ts
export interface DepositLink { loanId: string; typedAmount: number | null; finalAmount: number | null }
/** The reading rule. Rows come in sort order; archived loans are left out for an active saving. */
export function savingLinks(loanId: string | null, rows: readonly DepositLink[], archived: ReadonlySet<string>, active: boolean): DepositLink[];
export async function loadDepositLinks(db: Db, userId: string, depositId?: string): Promise<Map<string, DepositLink[]>>; // rows by saving
// loanHistory.ts
export async function loadLoanHistories(db: Db, userId: string, loanIds: readonly string[]): Promise<Map<string, LoadedLoanHistory>>;
// loanSavings.ts
export interface SavingsGroup { version: number; histories: Map<string, LoadedLoanHistory>; savings: GroupSaving[]; result: GroupResult }
export async function loadSavingsGroup(db: Db, userId: string, today: string, loanId: string | null): Promise<SavingsGroup>;
```

- [ ] `loadLoanHistory` calls `loadLoanHistories` with one id. Bills come from the same code as `obligationsAt` (move it so both can use it): yearly, unpaid part above 0, payments dated after today ignored.
- [ ] `loadOverview` uses the group. Its holdings are this loan's shares; `totalReserved` is their sum. Skip shares of 0 in the `planReadiness` holdings but list them in `holdingsByWallet`. Keep the three tries and the 409.
- [ ] Add `GET /me/personal/loan-savings` with the same version check and tries.
- [ ] Add `loanLinks` to `GET /me/personal/deposits` with one extra query for the whole list.
- [ ] Tests: D1, D3 and D4 through the API with rows written by SQL; the sum of `totalReserved` over the loans equals the savings; O3; an archived loan left in the rows is ignored; `loan_id` cleared by SQL keeps the other loans; another person's data never appears; a write between the two version reads causes a new try; the number of statements for a group of 5 loans equals that for 2 loans.

**Done when:** the new tests pass, and `loan-linked-savings`, `loan-readiness` and `deposit-loan-link` pass unchanged.

### Task 5: Writing — Gemini Neon

**Files:** modify `depositLoans.ts`, `termDeposits.ts`, `termDepositJob.ts`, `loanSettings.ts`; test `apps/api/test/shared-savings-write.test.ts` (new).

**Consumes:** Task 4.

**Produces (in `depositLoans.ts`):**
```ts
export function parseDepositLoans(value: unknown): { loanId: string; amount: number | null }[] | undefined;
/** Old apps: what `loanId` alone may change. See the table in section 1. */
export function applyOldLoanId(links: readonly DepositLink[], loanId: string | null): DepositLink[];
export async function requireOwnActiveLoans(db: Db, userId: string, loanIds: readonly string[]): Promise<void>; // one query; 404 or 422
export function linkStmts(db: Db, userId: string, depositId: string, links: readonly DepositLink[], now: string): BatchItem<'sqlite'>[];
/** One statement, amounts in one json_each parameter. */
export function finalShareStmt(db: Db, userId: string, depositId: string, shares: readonly SavingShare[]): BatchItem<'sqlite'>;
export function unlinkSettledStmts(db: Db, userId: string, loanId: string): BatchItem<'sqlite'>[];
```

- [ ] POST and PATCH accept `loans` by the rules of section 4. `linkStmts` deletes the saving's rows and inserts new ones only for two or more loans. PATCH writes rows only when the links change. Only newly added loans are checked for being active.
- [ ] Every path that returns money (close, the job, POST and PATCH with a past end date) loads the group for a shared saving, and adds `finalShareStmt` to the same guarded write. For POST and PATCH, add or replace the saving in the group before dividing. Single savings do no extra work, apart from the job's one links query.
- [ ] The job reads the links of all due savings in one query. Add a constant for the cost of loading a group, set to the counted number of statements, and count it before the work starts, as the job does today.
- [ ] Settling uses `unlinkSettledStmts` in place of the current update.
- [ ] Tests: create, edit and unlink with 2, 3 and 10 loans; 11 loans, repeats, a mix of typed and empty, wrong sum, fraction, unsafe integer, `loanId` that differs from `loans[0]`, another person's loan, an archived loan; O2; the same `requestId` twice makes one saving and one set of rows; a request without `loans` keeps its old fingerprint; close early gives R1, then R2, R3 and R5; the job stores final shares; two shared savings that end on the same day; the job stays within 45 statements; a job run after a failed write does not store twice; settle gives D6, D9 and D10; ended savings keep their links; deleting a saving removes its rows; two edits at once: one succeeds, one gets 409.

**Done when:** the new tests pass, and `deposit-loan-link`, `loan-linked-savings`, `term-deposit-job` and `loan-settings` pass unchanged.

### Task 6: Card and picker — Gemini Neon

**Files:** create `libs/web/loans/src/data/savingsPlan.ts`, `components/depositLoans.ts`, `components/DepositLoansCard.tsx`, `components/DepositLoansSheet.tsx`; modify `components/DepositLoanRow.tsx`, `copy/{vi,en}.ts` (all texts of section 5, for Tasks 7 and 8 too); test `components/__tests__/deposit-loans.test.tsx` (new).

**Consumes:** Task 2. **Must use:** `Sheet`, `GroupedList`, `Button`, `ChoiceGroup`, `Icon`, `ui/checkbox`, `ui/label`, `AmountField`, `Skeleton`.

**Produces:**
```ts
// depositLoans.ts
export interface DepositLoans { mode: 'auto' | 'typed'; loans: { loanId: string; amountText: string }[] }
export const NO_LOANS: DepositLoans;
export function loansFromDeposit(d: TermDepositView): DepositLoans;
export function loansForSaveAgain(d: TermDepositView, activeLoanIds: ReadonlySet<string>, amount: number): DepositLoans;
export function loansAddUp(value: DepositLoans, amount: number): boolean;   // always true for auto or under two loans
export function loansInput(value: DepositLoans): Pick<TermDepositInput, 'loanId' | 'loans'>;
export function sameLoans(a: DepositLoans, b: DepositLoans): boolean;
export function joinNames(names: readonly string[], lang: Lang): string;
// savingsPlan.ts
export function useSavingsPlan(opts?: { enabled?: boolean }): UseQueryResult<LoanSavingsPlan>;   // key [...LOANS_KEY, 'savings-plan']
// DepositLoanRow.tsx: value and onChange now use DepositLoans, plus `amount: number`; the other props stay
```

- [ ] One loan or none looks as today, with the same test ids. `loansInput` for one loan sends `{ loanId, loans: [{ loanId }] }`; for none, `{ loanId: null, loans: [] }`.
- [ ] Two or more: the card and the picker of section 5. The picker keeps its own draft until "Xong".
- [ ] Late warnings come from `previewSaving`: one box per loan, the first with `deposit-loan-warning`, no warnings for a saving that has already ended (`depositAlreadyEnded`).
- [ ] While the plan loads, show skeletons for the shares. When it fails, show `previewError` and let the person save.
- [ ] New test ids: `deposit-loans-card`, `deposit-loans-share-<loanId>`, `deposit-loans-mode-auto`, `deposit-loans-mode-typed`, `deposit-loans-amount-<loanId>`, `deposit-loans-sum`, `deposit-loans-done`, `deposit-loans-mismatch`.
- [ ] Tests: the D1 card; changing the amount changes the shares without a request; typed amounts that are short, over, zero; closing without "Xong"; unticking everything; the limit of 10; D3's warning in both languages; focus returns to the card; checkbox names; keyboard only.
- [ ] Until Task 7, adapt the two callers with the smallest change that passes typecheck.

**Done when:** the new tests pass, and lint and typecheck pass. Report existing tests that fail because an option is now a tick; Task 9 updates them.

### Task 7: Forms and the saving's sheet — Gemini Neon

**Files:** modify `EntryPage.tsx` and `DepositSheet.tsx`; tests `libs/web/screens/src/screens/__tests__/entry-deposit-loans.test.tsx` and `libs/web/loans/src/components/__tests__/deposit-sheet-loans.test.tsx` (new).

**Consumes:** Task 6, and the merged deposit term dropdown.

- [ ] `EntryPage`: `depositLoanId` becomes `depositLoans`. `saveFor=<id>` still ticks one loan. Moving to a wallet that is not a saving wallet clears the loans. Save again uses `loansForSaveAgain` with the filled-in amount.
- [ ] A new saving without a loan still sends neither `loanId` nor `loans`, as today.
- [ ] Both forms: when `loansAddUp` is false, show `mismatch` with "Chia lại", which opens the picker, and disable Save with the text linked by `aria-describedby`.
- [ ] `DepositSheet`: send the loans only when they changed, or when typed amounts exist and the amount changed. View mode lists one linked row per loan. An active saving takes its shares from `useSavingsPlan` and `divideSavings`; an ended one takes `splitByShares(returnAmount, final shares, amount)`. Close and delete name all the loans.
- [ ] Tests: the exact POST and PATCH bodies for automatic, typed, one and none; save again with one loan settled; amount changed after typing; ended saving shows 61.560.000 and 41.040.000; editing only the note sends no loans.

**Done when:** the new tests, lint and typecheck pass.

### Task 8: Loan page, settle sheet, lists — Gemini Helium

**Files:** modify `LoanReadinessCards.tsx`, `ManualLoanSheets.tsx`, `LoanScreen.tsx`, `DepositList.tsx`, `TransactionDetail.tsx`; test `libs/web/loans/src/components/__tests__/loan-shared-savings.test.tsx` (new).

**Consumes:** the response fields from Task 2; texts, `joinNames` and `useSavingsPlan` from Task 6. **Must use:** `Pill`, `Button`, `Amount`, `Snackbar` through `showUndo`.

- [ ] Loan page: shared holdings and returned money use the texts of section 5; single ones keep today's text. "Save again" counts only active loans.
- [ ] Settle sheet: `settleMoves` and `settleDivide`, with amounts from `useSavingsPlan` and `divideSavings`; `settledMoved` after success. `settleUnlinks` only when the loan has a saving of its own.
- [ ] `DepositRow`: a `loanCount` prop. From two loans, `deposit-loan-pill` says "{count} khoản vay". An active saving whose typed amounts do not add up also shows `needsDivision` as a warning pill, worked out from `loanLinks` and the amount.
- [ ] Tests: each text in both languages, one loan unchanged, a share of 0 is listed, three names joined.

**Done when:** the new tests, lint and typecheck pass.

### Task 9: Existing tests, seed, end-to-end — Codex Astra

**Files:** the web tests reported by Tasks 6-8 (likely `deposit-loan-row`, `deposit-sheet-loan`, `entry-deposit-loan`, `entry-save-again`, `loan-savings-card`), `scripts/seed-local.mjs` with its tests, `e2e/loan-savings.spec.ts`, and `depositDeadline.ts` if unused.

- [ ] Update existing web tests only where the picker now ticks and confirms with "Xong", or where the body now also has `loans`. Amounts, texts and API expectations stay. Report any other difference before changing it.
- [ ] Add one shared saving for two loans to the seed.
- [ ] Add an end-to-end test: two loans, one saving, the D1 card, both loan pages, close early, pay the first loan, the second part unchanged, save again with both ticked. Run it at 320 px and with the keyboard for the picker. Build before running.
- [ ] If nothing uses `loanDepositDeadline` any more, move the old rule into the comparison test and delete the function and its own test.
- [ ] Run `npm test`, `npm run lint`, `npm run typecheck -- --skip-nx-cache` and the end-to-end file.

**Done when:** everything passes, with a list of each existing test changed and why.

### Task 10: Review — coordinator

- [ ] Read the whole diff against the spec and the review focus above. Run all tests again.
- [ ] Check with one query on seeded data that, for every active complete saving, the shares add up to the amount.
- [ ] Run the impeccable critique and audit on the form, picker, loan page and settle sheet at 320, 375 and 1280 px in both languages, and fix the findings.

**Done when:** no open finding, and the tests pass on the branch tip.

### Task 11: Preview, and the owner tries it — coordinator

The preview refuses a new migration by design (`docs/setup.md` 3.2, "Schema compatibility").

- [ ] Stop the preview gracefully. The last snapshot was taken at launch and may miss what the owner entered since, so make a fresh one from the stopped state with SQLite's backup API, and check that its row counts for savings, transactions and loans equal those of the stopped state. Use this fresh snapshot below. Note its folder under `%LOCALAPPDATA%\CoinCrew\preview\backups`, and move the stopped `state` folder to a dated name. Keep both.
- [ ] Apply 0061 to a scratch copy of that snapshot. Compare before and after: the number of savings, `sum(amount)`, every `loan_id`, and the readiness of each loan must be the same.
- [ ] Use the scratch copy as this checkout's local database, run `npm run preview -- --init`, then `npm run preview`. Open it in a browser first.
- [ ] Give the owner a short list to try on the phone: one saving for two loans, typed amounts, a saving that ends too late, both loan pages, close early, save again, and one old saving that looks the same as before.

**Rollback:** move the dated `state` folder back and start the previous checkout.
**Done when:** the owner says it is right. Fixes go back through a worker and the review.

### Task 12: Live — coordinator, only after the owner says yes

- [ ] Push, open a pull request to `main`, and wait for green checks.
- [ ] Just before merging, write down the restore point in the pull request and on item 38: the time, the live commit, and the bookmark from `wrangler d1 time-travel info <database>` against the live database. It can be used for 7 days on the free plan, 30 on the paid plan.
- [ ] Merge. This applies the migration and deploys.
- [ ] Check live: `/api/health`, one old saving and its loan page with unchanged figures, and the hourly job's log after its next run.
- [ ] Note that the Zalo Mini App still needs its own redeploy. Until then it behaves as an old app version.

**Rollback:** deploy the previous commit and leave the table (section 1 of the spec). Restore the bookmark only if data is damaged, because it removes everything entered since.
**Done when:** live is checked and item 38 has the restore point.
