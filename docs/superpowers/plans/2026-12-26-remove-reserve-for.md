# Remove "Reserve for", Link Saving Wallets to Loans: Design and Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule), with superpowers:subagent-driven-development for task order and review. The coordinator reviews every diff and runs every test. Gemini may add new test files but never edits or deletes existing tests; Codex may do both where a task says so. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove reservations everywhere, and let saving wallets be linked to a loan so the loan page still shows what is saved, which bills it covers and when the loan could be paid off.

**Architecture:** One new table links a wallet to a loan. The loan page reads linked wallets' cash and bank deposits directly, and the existing readiness maths (`planReadiness`) stays as it is. Release 1 adds the link. Release 2 stops all reservation checks and removes the feature. Release 3 drops the old tables.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, React Query, shadcn/ui, Vitest, Playwright.

**Spec:** Part 1 of this file. Source findings: `coincrew-reserve-for.md` (option B), checked against `origin/main` at `33b1d1e8`; corrections are in section 1.8.

---

## Decisions for the owner

Building can start on the recommendations; only the marked tasks change if you choose otherwise.

1. **How do wallets and loans pair up?** Recommended: a loan can have several saving wallets, and a wallet saves for one loan at most. Otherwise the same money would count twice. (Tasks 1, 4)
2. **What counts as "saved this month"?** Recommended: money put into the linked wallets minus money taken out. Renewing a deposit and deposit interest do not count, and paying this loan does not cancel your saving. Any other withdrawal does lower it. (Task 3)
3. **Which currencies?** Recommended: only VND saving wallets can be linked. Loans and bank deposits are VND only today, and a changing exchange rate would make "covered" unreliable. (Task 4)
4. **If the live app still has reserved money, may the update release it all?** Recommended: yes. No money moves and no balance changes; only the label and the block go. You see the counts first, and any wallet that matters can be linked before release 2. (Gate before PR 2)
5. **When do we update the Zalo Mini App?** Recommended: right after release 2. Until then the old Mini App still shows a "Reserve cash" button that answers with an error. No money is blocked. (Release 3 waits for this)

---

# Part 1: Design

## 1.1 The link

| Question | Rule |
|---|---|
| Which wallets | Own, `saving`, VND, not archived. Up to 20 per loan. |
| Which loans | Own, not settled, with a `personal_loan_settings` row (every loan that has the new loan page). |
| How many | Several wallets per loan; one loan per wallet, enforced by the primary key. |
| Where to link | Loan page, "Link wallets", a sheet with a checklist. A wallet used by another loan is shown disabled with that loan's name. |
| The wallet's own goal | Unchanged and independent. It still drives payday suggestions and its own progress bar. The loan page ignores the goal amount. |
| Other currencies | Not offered; the server answers 422. Deposits are already VND only. |
| Unlinking | Untick it. Nothing else changes: money, deposits and goal stay. |
| Settling the loan | Links are removed in the same write. The money stays in the wallets. The "keep or release" question goes away in PR 2. |
| Archiving the wallet, or changing its type or currency | The link is removed in the same write, as `fundWalletId` already is. |
| Deleting the wallet or loan | The link is removed by the foreign key. Loans with the new page cannot be deleted today, and that stays so. |

The old `fund_wallet_id` column on loans stays untouched. It holds one wallet per loan, several loans can share a wallet, and it still feeds old payment defaults. It is not copied into the new link, because it may be stale.

## 1.2 What the loan page shows

- **Saved so far** = for each linked wallet, its balance as the wallet screen shows it (never below 0) plus its active deposits' principal.
- **Saved this month** = signed sum of the linked wallets' own transactions dated from the 1st to today, floored at 0, leaving out:
  - a deposit's opening, returned principal and interest rows;
  - payments recorded for this loan.
- **Coverage of coming bills** = the existing calculation over yearly ("annual") bills. Cash counts today. A deposit counts from its end date, principal only.
- **Overdue bills**: today's cash counts toward the oldest unpaid bill first.
- **Payoff estimate** = the existing calculation: current savings, deposit end dates and the monthly target.

**What becomes less exact than with reservations**

- All money in a linked wallet counts, even if part is meant for something else.
- A withdrawal for any other reason lowers "saved this month". So does moving money to a wallet that is not linked.
- The separate "earned interest" figure goes away. Interest is inside "saved so far". Interest typed by hand, not through a deposit, counts as saved this month.
- Linking or unlinking a wallet recalculates the whole current month. A wallet's opening balance never counts as saved this month.
- For an overdue bill we no longer know what was available on its due date, only what is there now.
- Group money assigned to a wallet is in "saved so far" but not in "saved this month".
- A balance correction counts as money in or out. So does borrowed money paid into a linked wallet.

A renewed deposit is **not** counted as new saving, because both sides of the renewal are left out.

## 1.3 The deposit warning

Shown under the deposit fields when opening or editing a deposit in a saving wallet. It never blocks saving.

- **Linked loan:** take the loan's savings, remove the cash this deposit would lock (and the old version of the deposit when editing), and find the first yearly bill that is no longer covered. Warn if the deposit ends after that bill's date.
- **Wallet goal with a date:** warn if the deposit ends after the goal date and that date is today or later. This applies even when the goal is already full, because the money is still needed on that date.
- If both apply, show only the earlier date; on a tie, the loan.
- No warning for a deposit that has already ended, or for monthly interest bills (paid from salary, as today).

## 1.4 Existing data

Migration `0060` runs in release 2. In order it:

1. creates `personal_reservation_archive` and copies every reservation row into it as JSON, including which loan had which purpose;
2. clears `personal_loan_settings.reservation_id`;
3. empties the three reservation tables.

The tables themselves stay until release 3. Emptying them matters: their foreign keys would otherwise stop someone deleting a transaction, deposit or wallet that was once reserved, because the code that detached those rows is gone.

Balances never change: a reservation was never a transaction.

**Way back:** redeploy the previous version. It runs correctly on empty reservation tables, everything shows as free, and loans still open (a loan without a purpose already works today). Labels can be rebuilt from the archive table if someone asks. D1 Time Travel is the last resort, because it also undoes later entries.

## 1.5 Old app versions still open

An old browser tab or the old Mini App keeps working against the new server:

| Old app does | New server answers |
|---|---|
| Reads reservations | An empty list, with real wallet totals and nothing reserved |
| Creates a purpose, reserves, releases, moves | 409 with a plain message. Nothing is reserved, so there is nothing to release |
| Sends reservation fields with an expense, transfer, deposit or loan payment | Saves the entry and ignores those fields |
| Settles a loan with "keep" or "release" | Settles it and ignores the choice |
| Reads a loan | Same field names; `reservationId` is `null`, `earnedInterest` is `0` |

## 1.6 Order that never traps money

1. PR 1 leaves every release button in place.
2. PR 2 removes the server checks and the buttons in one deploy. Its commits remove the server checks first.
3. The migration runs just before the new server starts. In that short gap the old server sees nothing reserved, so nothing is blocked.
4. If someone reserves money inside that gap, the new server never reads it. The count after deploy finds such rows.
5. Tables go only in PR 3.

## 1.7 Checks that stay

**The rule for all server work:** a user with no reservation rows must see exactly today's behaviour, with one exception (first row below).

| Check | Answer | Why it stays |
|---|---|---|
| Deposit larger than the paying wallet's cash | 422 `depositExceedsBalance` | Not enough cash. For another paying wallet, compare with the balance the app shows; today it leaves out group money. This is the exception |
| Selling more of an asset than owned | 422 `OVERSELL` | Unrelated |
| Data changed since it was read (version guard) | 409 | Prevents two edits from corrupting a balance. It lives in `reservations.ts` today and must move, not vanish |
| Loan or loan schedule changed (409); loan already settled (422) | 409 or 422 | Loan history |
| Request ID reused for a different write | 409 | Safe retries |
| Deposit opening or returned principal edited directly | 409 | Must go through the deposit |
| Deposit not active | 409 | Unrelated |
| Wallet has entries, or is the default | 409 | Unrelated |

These go away: "confirm how much cash to release", "insufficient reservation funds", "would use reserved cash", "wallet has reservation history", "must stay in VND" for reservation history, "reallocate reservation funding", and the lock on a reserved deposit's interest entry. Ordinary expenses may still take a wallet below zero, as today.

## 1.8 Corrections to the findings

- They missed `fund_wallet_id`, an existing loan-to-wallet column (section 1.1).
- They say a saving wallet cannot tell a renewal from new saving. It can, because deposits store the IDs of their own transactions.
- They missed that `reservations.ts` also holds the version guard and the safe-retry receipts used by ordinary entries, deposits, loans, inbox and imports.
- They missed that leftover rows would block deletes, and that the Mini App keeps running the old version.
- `reservation.projection` is used by the ordinary deposit summary, so that text must be kept under a new key.

---

# Part 2: Implementation

## Global Constraints

- Start PR 1's web tasks only after `fix/deposit-date-fields` and `feat/deposit-note-tags` are merged. Rebase, then find code by name; line numbers here are from `33b1d1e8`.
- Migrations are hand-written SQL using the next free number. This plan says 0059, 0060 and 0061; if another branch takes one, renumber the file, its test and this plan together. Never run `drizzle-kit generate`.
- Copy goes in the library's own `src/copy/en.ts` and `vi.ts`, always both. Use the exact text given here.
- Feature libraries never import each other. Inside a library use relative imports.
- Use wrappers from `libs/web/ui/COMPONENTS.md`. Touch targets at least 44px (`min-h-11`), field text 16px, money in `tabular-nums`, no raw hex, no new `.css` files.
- Keep existing `data-testid` and `fsl-*` names on elements that stay.
- Amounts are whole VND. Loan dates use `vnDate(new Date())` on the server and `todayLocal()` on the web.
- Typecheck, lint (`npm run lint`, through Nx) and the task's tests pass at every commit. Use `--skip-nx-cache` for the last typecheck before a push.
- Each Orca worker gets about 40 minutes and reports instead of looping. At most three workers at once, and at most two of them Codex.
- Never put amounts, names, tokens or database IDs in reports, tests or commits.

**Builders:** Helium = `--agent antigravity --model gemini-helium --effort high`. Neon = `--agent antigravity --model gemini-4-neon --effort high`. Codex = `--agent codex --model gpt-6.3-astra --effort medium`.

## Review Focus

1. A deposit opened from the wallet's own cash ends after a bill that was fully covered: the warning must appear, because the deposit locks that cash. (Task 2)
2. A goal is already full and the new deposit ends after its date: still warn. (Task 2)
3. A deposit is renewed in the middle of the month: "saved this month" does not move. (Task 3)
4. An old app settles a loan or saves a deposit with reservation fields after release 2: it succeeds. (Tasks 11, 12)
5. A transaction, deposit or wallet that was once reserved is deleted after release 2: it succeeds. (Task 17)

## Pull requests

| PR | Branch | Tasks | Live after merging to `main` |
|---|---|---|---|
| 1. Link wallets | `feat/loan-wallet-links` | 1–8 | Wallets can be linked to loans; loan page uses linked wallets when there are any, otherwise reservations as before; deposit warning. "Reserve for" still works. |
| 2. Remove Reserve for | `refactor/remove-reserve-for` | 9–18 | No reservations in the app, no blocked spending, old data archived. Old app versions still work. |
| 3. Drop old tables | `chore/drop-reservation-tables` | 19 | Nothing visible. Old tables and compatibility answers gone. |

PRs 1 and 2 change what people see: both go through the owner's preview before merging. The migration must first be rehearsed on an isolated copy of the preview database (`docs/setup.md`, "Schema compatibility"). PR 2 starts from `main` after PR 1 is merged, or is stacked on it.

## Order and parallel work

| Wave | Run together | Needs |
|---|---|---|
| 1 | Task 1 (Codex), Task 2 (Helium) | Nothing; can start now |
| 2 | Task 3 (Neon), Task 4 (Neon) | Task 1 |
| 3 | Task 5 (Helium) | Task 4; both open branches merged |
| 4 | Task 6 (Neon), Task 7 (Helium) | Tasks 2, 3, 5 |
| 5 | Task 8 (Codex) | Tasks 6, 7. Then preview, merge PR 1, run the live count |
| 6 | Task 9 (Codex) | PR 1 |
| 7 | Task 10 (Codex), Task 11 (Codex) | Task 9 |
| 8 | Task 12 (Codex), Task 13 (Neon), Task 14 (Helium) | Tasks 10, 11 |
| 9 | Task 15 (Neon) | Tasks 12, 13 |
| 10 | Task 16 (Codex) | Tasks 13–15 |
| 11 | Task 17 (Codex), then Task 18 (Codex) | Task 16. Then preview and merge PR 2 |
| Later | Task 19 (Codex) | PR 2 live for 14 days and the Mini App redeployed |

## File Map

| File | Responsibility |
|---|---|
| `apps/api/migrations/0059_loan_wallets.sql` (new) | Link table |
| `apps/api/src/personal/loanSavings.ts` (new) | Saved so far and saved this month from linked wallets |
| `apps/api/src/personal/loanWallets.ts` (new) | Link endpoint and unlink statements |
| `libs/shared/loans/src/depositDeadline.ts` (new) | When a deposit must end |
| `libs/web/loans/src/components/LinkWalletsSheet.tsx` (new) | Checklist of wallets |
| `libs/web/loans/src/components/WalletLoanLine.tsx` (new) | "Saving for" line on a wallet |
| `libs/web/loans/src/components/DepositDeadlineWarning.tsx` (new) | The warning |
| `apps/api/src/personal/writeGuards.ts` (new) | Version guard and receipts, moved out of `reservations.ts` |
| `apps/api/src/personal/retiredReservations.ts` (new) | Answers for old app versions |
| `apps/api/migrations/0060_release_reservations.sql` (new) | Archive and empty |
| `apps/api/migrations/0061_drop_reservations.sql` (new) | Drop |

---

## PR 1: Link wallets to loans

### Task 1: Link table (Codex)

**Files:**
- Create: `apps/api/migrations/0059_loan_wallets.sql`
- Modify: `libs/api/db/src/schema.ts`, `apps/api/src/auth/purgeLoanLedger.ts`, `apps/api/test/setup.ts` (add the table before wallets and loans in the clean-up list)
- Test: `apps/api/test/schema-loan-wallets.test.ts`

**Interfaces:**
- Produces: drizzle table `personalLoanWallets` with `walletId` (primary key), `userId`, `loanId`, `createdAt`.

- [ ] **Step 1: Write the failing test.** Seed two users, a wallet and two loans with SQL as `migration-0057.test.ts` does. Tests:
  - `one wallet links to one loan only`: a second insert with the same `wallet_id` rejects with `/UNIQUE/`.
  - `a link cannot cross owners`: user A's wallet with user B's loan rejects with `/FOREIGN KEY/`.
  - `deleting the wallet or the loan removes the link`: count is `0` after each delete.
- [ ] **Step 2: Run it.** `npx -w @cc/api vitest run test/schema-loan-wallets.test.ts`. Expected: FAIL, "no such table".
- [ ] **Step 3: Write the migration.**

```sql
-- Saving wallets that save for a loan. A wallet saves for one loan at most.
CREATE TABLE `personal_loan_wallets` (
  `wallet_id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`wallet_id`) REFERENCES `personal_wallets`(`user_id`,`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `personal_loan_wallets_loan_idx` ON `personal_loan_wallets` (`user_id`,`loan_id`);
```

- [ ] **Step 4: Add the drizzle table** next to `personalLoanSettings`, and put it first in `purgeLoanLedgerStatements`.
- [ ] **Step 5: Run** the new test plus `loan-schema`, `migration-guard` and `trip-purge`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(db): link saving wallets to loans`.

**Done when:** the three tests pass and no existing table changed.

### Task 2: Deposit deadline rules (Helium)

**Files:**
- Create: `libs/shared/loans/src/depositDeadline.ts` (export it from `src/index.ts`)
- Test: `libs/shared/loans/test/deposit-deadline.test.ts`

**Interfaces:**
- Consumes: `planReadiness` from `./loanReadiness`, `LoanOverview` from `@cc/core`.
- Produces:

```ts
export interface LoanDepositDeadlineInput {
  overview: Pick<LoanOverview,
    'holdingsByWallet' | 'obligations' | 'outstandingPrincipal' | 'monthlyTarget' | 'freshContributions'>;
  today: string;
  startDate: string;
  walletId: string;
  /** Cash this deposit takes from its own wallet; 0 when another wallet pays. */
  ownCashUsed: number;
  /** When editing, the saved deposit to leave out. */
  replacesDepositId?: string;
}
/** Date of the first yearly bill that would no longer be covered, or null. */
export function loanDepositDeadline(input: LoanDepositDeadlineInput): string | null;

export interface DepositWarning { kind: 'loan' | 'goal'; date: string }
export function depositWarning(input: {
  endDate: string | null;
  today: string;
  loanDeadline: string | null;
  goalDate: string | null;
}): DepositWarning | null;
```

- [ ] **Step 1: Write the failing tests** (`M = 1_000_000`, today `2026-12-26`, one annual bill of 100M principal due `2027-06-20`, outstanding 500M):
  - `locking the cash that covers a bill makes that bill the deadline`: wallet `w` has cash 100M; `ownCashUsed: 100 * M` → `'2027-06-20'`; `ownCashUsed: 0` → `null`.
  - `cash in another linked wallet still covers the bill`: `w` 100M, `x` 100M, `ownCashUsed: 100 * M` → `null`.
  - `an edited deposit does not cover its own bill`: `w` holds deposit `d` of 100M ending `2027-03-01`; `replacesDepositId: 'd'` → `'2027-06-20'`; without it → `null`.
  - `no yearly bills means no deadline` → `null`.
  - `depositWarning` table: end `2027-07-01`, loan `2027-06-20` → `{ kind: 'loan', date: '2027-06-20' }`; end equal to the deadline → `null`; goal `2027-05-01` and loan `2027-06-20` → `{ kind: 'goal', date: '2027-05-01' }`; same date for both → `kind: 'loan'`; goal date before today → `null`; end date today or earlier → `null`; end date `null` → `null`.
- [ ] **Step 2: Coordinator runs** `npx nx run @cc/core-loans:test`. Expected: FAIL, export missing.
- [ ] **Step 3: Implement.** Follow `maturityWindow` in `libs/web/loans/src/components/DepositReservation.tsx`: keep holdings where `availableNow || availableOn`, lower the cash holding of `walletId` by `ownCashUsed` (not below 0), drop `replacesDepositId`, call `planReadiness`, return `latestMaturity`. No fallback to the server value.
- [ ] **Step 4: Coordinator runs the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(core-loans): find when a deposit ends too late`.

**Done when:** all cases pass; no other file changed except `index.ts`.

### Task 3: Loan savings from linked wallets (Neon)

**Files:**
- Create: `apps/api/src/personal/loanSavings.ts`
- Modify: `apps/api/src/personal/loanReadiness.ts`, `apps/api/src/personal/loanSettings.ts` (settle route)
- Test: `apps/api/test/loan-linked-savings.test.ts`

**Interfaces:**
- Consumes: `personalLoanWallets` (Task 1), `loadCachedWalletsSummary` from `./wallets`.
- Produces:

```ts
// loanSavings.ts: null when the loan has no linked wallet
export async function loadLinkedSavings(
  db: Db, userId: string, loanId: string, today: string, pastDeadlines: readonly string[],
): Promise<Awaited<ReturnType<typeof loadReservationOverview>> | null>;

// loanReadiness.ts: linked wallets when there are any, otherwise the reservation
export async function loadLoanSavings(
  db: Db, userId: string, loan: { loanId: string; reservationId: string | null },
  today: string, pastDeadlines: readonly string[],
): ReturnType<typeof loadReservationOverview>;
```

- [ ] **Step 1: Write the failing tests** through the API, with fake time `2026-12-20` as in `loan-readiness.test.ts`. Insert links with SQL. Wallets start with 300M dated `2026-01-01`; monthly target 40M.
  - `counts cash and active deposits of every linked wallet`: two wallets, one with a 100M active deposit → `totalReserved` 600M, two `holdingsByWallet` rows, `earnedInterest` 0.
  - `counts only money put in or taken out this month`: income 10M, expense 3M, plus income 5M dated last month → `freshContributions` 7M.
  - `a renewal and its interest are not new savings`: a deposit matures this month and is opened again with principal plus interest → `freshContributions` 0.
  - `money moved from an everyday wallet to open a deposit counts`: `cashWalletId` set, 20M → 20M.
  - `moving money between two linked wallets counts as nothing` → 0.
  - `paying this loan does not cancel saving`: 10M income, then a 50M linked expense for this loan → 10M.
  - `never shows negative savings`: expense 5M only → 0.
  - `today's cash covers an overdue bill`: annual bill of 100M dated `2026-12-01` → its row has `covered` 100M and `cashNeededNow` 0.
  - `a deposit covers only bills on or after its end date`.
  - `a loan without links still reads its reservation`: same figures as before.
  - `a linked loan can be settled with its shown total`: zero principal, `expectedSurplus` = the response's `totalReserved` → 200.
- [ ] **Step 2: Coordinator runs** the new file. Expected: FAIL on the linked cases.
- [ ] **Step 3: Implement `loadLinkedSavings`.**
  - Cash per wallet: `Math.max(0, walletBalances.get(id) ?? 0)`; leave out a cash holding of 0.
  - Cash readiness holding: `availableOn` is the earliest `pastDeadlines` date, or `null` when there is none.
  - Deposit holding: `availableOn` is `endDate` when `endDate >= today`, otherwise `null` with `availableNow: false`, and then not passed to readiness (as today).
  - Read `personalSyncState.version` last and return it as `version`, so `loadOverview`'s retry catches a write in between.
  - Fresh savings, then `Math.max(0, …)`:

```sql
SELECT coalesce(sum(CASE WHEN t.type IN ('income','transfer_in','sell') THEN t.amount ELSE -t.amount END), 0)
FROM personal_transactions t
JOIN personal_loan_wallets l ON l.user_id = t.user_id AND l.wallet_id = t.wallet_id
WHERE t.user_id = :user AND l.loan_id = :loan AND t.date BETWEEN :monthStart AND :today
  AND NOT EXISTS (SELECT 1 FROM personal_term_deposits d WHERE d.user_id = t.user_id
    AND t.id IN (d.deposit_tx_id, d.principal_tx_id, d.interest_tx_id))
  AND NOT EXISTS (SELECT 1 FROM personal_loan_payment_allocations p WHERE p.user_id = t.user_id
    AND p.loan_id = l.loan_id AND p.transaction_id = t.id)
```

- [ ] **Step 4: Use `loadLoanSavings`** in `loadOverview` and in the settle route's surplus comparison. Releasing or keeping the reservation itself stays as it is. In the settle batch also delete the loan's `personal_loan_wallets` rows.
- [ ] **Step 5: Coordinator runs** the new test plus `loan-readiness` and `loan-settings`, both unmodified. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): work out loan savings from linked wallets`.

**Done when:** new and old loan tests pass, and a loan without links answers exactly as before.

### Task 4: Link endpoint (Neon)

**Files:**
- Create: `apps/api/src/personal/loanWallets.ts`
- Modify: `apps/api/src/personal/contractLoans.ts` (mount the route; add the field to list and detail), `apps/api/src/personal/wallets.ts` (PATCH), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/loan-wallets.test.ts`

**Interfaces:**
- Produces:
  - `ContractLoanBase.linkedWalletIds?: string[]`, always sent by `GET /me/personal/loans` and `GET /me/personal/loans/:id`, sorted by link time then ID.
  - `export interface LoanWalletsInput { walletIds: string[] }` and `export interface LoanWalletsResponse { walletIds: string[] }`.
  - `PUT /api/me/personal/loans/:id/wallets`, which replaces the whole set.
  - `export function unlinkWalletStmt(db: Db, userId: string, walletId: string): BatchItem<'sqlite'>`.

- [ ] **Step 1: Write the failing tests:**
  - `links several wallets and returns them on the loan`: 200, then both IDs in list and detail.
  - `replaces the whole set`: `[a, b]` then `[b]` leaves `[b]`; `[]` leaves none.
  - `sending the same set twice changes nothing`.
  - `refuses a wallet that saves for another loan`: 409 `CONFLICT`; both loans keep their links.
  - `refuses everyday, archived and non-VND wallets`: 422 each. `someone else's wallet`: 404.
  - `refuses a settled loan and more than 20 wallets`: 422 for both.
  - `archiving the wallet or changing its type unlinks it`; `renaming it keeps the link`; `deleting an empty linked wallet works`.
- [ ] **Step 2: Coordinator runs** the file. Expected: FAIL with 404.
- [ ] **Step 3: Implement.** Check the loan with `requireLoanHistory` and `requireActiveLoan`. Write through `commitPersonalWrite`: delete links outside the set, insert missing ones. Turn a UNIQUE error into the same 409 (`isDbError`). In wallet PATCH, add `unlinkWalletStmt` when the wallet becomes archived, stops being `saving`, or stops being VND; put it beside the existing `fundWalletId` reset.
- [ ] **Step 4: Coordinator runs** the new test plus `personal-contract-loans` and `personal-wallets`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): link saving wallets to a loan`.

**Done when:** all cases pass and the loan list makes one extra query, not one per loan.

### Task 5: Web hook and all PR 1 copy (Helium)

**Files:**
- Modify: `libs/web/data-access/src/contractLoans.ts`, `libs/web/loans/src/copy/en.ts`, `libs/web/loans/src/copy/vi.ts`
- Test: `libs/web/data-access/src/__tests__/loan-wallets-hook.test.tsx`

**Interfaces:**
- Produces: `export function useSaveLoanWallets(id: string): UseMutationResult<LoanWalletsResponse, ApiClientError, LoanWalletsInput>`. It sends `PUT ${loanPath(id)}/wallets` with `apiSend` and on success calls `invalidateFinancialQueries`.

- [ ] **Step 1: Write the failing test** `saves the set and refreshes loans`: the request is `PUT /api/me/personal/loans/l1/wallets` with `{ walletIds: ['a'] }`, and a cached `['me','personal','loans']` query becomes invalid.
- [ ] **Step 2: Implement the hook.**
- [ ] **Step 3: Add this copy exactly.**

| Key | en | vi |
|---|---|---|
| `loanWallets.title` | Saving for this loan | Ví để dành cho khoản vay |
| `loanWallets.link` | Link wallets | Liên kết ví |
| `loanWallets.change` | Change linked wallets | Đổi ví liên kết |
| `loanWallets.hint` | All money in a linked wallet counts toward this loan, including bank deposits. | Toàn bộ tiền trong ví liên kết được tính cho khoản vay này, gồm cả tiền gửi có kỳ hạn. |
| `loanWallets.usedBy` | Saving for {name} | Đang để dành cho {name} |
| `loanWallets.none` | You have no VND saving wallet yet. | Bạn chưa có ví tiết kiệm VND nào. |
| `loanWallets.create` | Add a saving wallet | Thêm ví tiết kiệm |
| `loanWallets.save` | Save | Lưu |
| `loanWallets.savedSoFar` | Saved so far | Đã để dành |
| `loanWallets.empty` | No wallet linked yet. | Chưa có ví nào được liên kết. |
| `loanWallets.monthRule` | Counts money put in minus money taken out. Deposit renewals, deposit interest and payments for this loan are left out. | Tính tiền thêm vào trừ tiền lấy ra. Không tính gửi lại, lãi tiền gửi và các lần trả khoản vay này. |
| `loanWallets.cash` | Cash | Tiền mặt |
| `loanWallets.walletLine` | Saving for | Để dành cho |
| `deposit.endsAfterLoanBill` | This deposit ends after the loan payment due {date}, which needs this money. You can still save it. | Khoản gửi kết thúc sau kỳ trả nợ ngày {date}, kỳ này cần số tiền đó. Bạn vẫn có thể lưu. |
| `deposit.endsAfterGoal` | This deposit ends after this wallet's goal date, {date}. You can still save it. | Khoản gửi kết thúc sau ngày mục tiêu của ví, {date}. Bạn vẫn có thể lưu. |

- [ ] **Step 4: Coordinator runs** `npx nx run-many -t test typecheck -p @cc/web-data-access,@cc/web-loans`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): add the loan wallets hook and copy`.

**Done when:** both languages have the same keys and the hook test passes.

### Task 6: Loan page and wallet screen (Neon)

**Files:**
- Create: `libs/web/loans/src/components/LinkWalletsSheet.tsx`, `libs/web/loans/src/components/WalletLoanLine.tsx`
- Modify: `libs/web/loans/src/components/LoanReadinessCards.tsx`, `libs/web/loans/src/screens/LoanScreen.tsx`, `libs/web/loans/package.json` (export `WalletLoanLine`), `libs/web/screens/src/screens/WalletScreen.tsx`
- Test: `libs/web/loans/src/components/__tests__/link-wallets-sheet.test.tsx`, `libs/web/loans/src/components/__tests__/wallet-loan-line.test.tsx`

Two commits: the loan page, then the wallet line.

**Interfaces:**
- Consumes: `useSaveLoanWallets`, `useLoans`, `useWalletDetails`, copy from Task 5.
- Produces:

```ts
export function LinkWalletsSheet(props: { loanId: string; onClose(): void }): JSX.Element;
export function WalletLoanLine(props: { walletId: string }): JSX.Element | null;
// LoanReadinessCards gains: linked: boolean; onLinkWallets?: () => void
```

- [ ] **Step 1: Write the failing tests:**
  - Sheet: `lists only VND saving wallets that are not archived`; `ticks the wallets already linked`; `disables a wallet that saves for another loan and names the loan`; `saves the full set` (expects `{ walletIds: ['a', 'b'] }`) and closes; `keeps the sheet open and shows the error when saving fails`; `offers to add a saving wallet when there is none` (link to `/wallets`).
  - Line: `shows the loan name and links to it`; `shows nothing for a wallet with no loan or a settled loan`.
- [ ] **Step 2: Build the sheet** with `Sheet`, `Checkbox`, `Label` (rows `min-h-11`), `Amount` (balance on the right), `InlineError` and `Button`. Show `loanWallets.hint` above the list. Test IDs: `link-wallets-sheet`, `link-wallet-<id>`, `link-wallets-save`. Reset the ticks only when the sheet opens.
- [ ] **Step 3: Change `LoanReadinessCards`.** When `linked`:
  - the section title is `loanWallets.title` and the total's label is `loanWallets.savedSoFar`;
  - the cash label is `loanWallets.cash`; the "earnings" line is hidden;
  - `loanWallets.monthRule` appears under "Saved this month" as `text-xs text-muted-foreground`.
  - For an active loan add a secondary button with test ID `loan-link-wallets`: `loanWallets.link`, or `loanWallets.change` when linked.
  - When not linked, everything else stays as it is.
- [ ] **Step 4: Open the sheet from `LoanScreen`.** `linked` is `(loan.linkedWalletIds?.length ?? 0) > 0`.
- [ ] **Step 5: Add `WalletLoanLine`** to `WalletScreen` directly above `SavingGoalCard`, for saving wallets only: one `bg-card rounded-xl min-h-11` row, label left, loan name right, chevron, link to `/loans/:id`.
- [ ] **Step 6: Coordinator runs** the web-loans and web-screens tests and typecheck. Expected: PASS with no existing test changed.
- [ ] **Step 7: Commit** `feat(loans): link saving wallets from the loan page` and `feat(wallets): show which loan a wallet saves for`.

**Done when:** a wallet can be linked and unlinked at 375px width, and an unlinked loan looks as before apart from the new button.

### Task 7: Deposit warning (Helium)

**Files:**
- Create: `libs/web/loans/src/components/DepositDeadlineWarning.tsx`
- Modify: `libs/web/loans/package.json` (export it), `libs/web/loans/src/components/DepositSheet.tsx`, `libs/web/screens/src/screens/EntryPage.tsx`
- Test: `libs/web/loans/src/components/__tests__/deposit-deadline-warning.test.tsx`

Do not edit `DepositFields.tsx`. If Task 6 is still open, merge its `package.json` line by hand; the two tasks share no other file.

**Interfaces:**
- Consumes: `loanDepositDeadline`, `depositWarning` (Task 2), `linkedWalletIds` (Task 4), copy (Task 5).
- Produces:

```ts
export function DepositDeadlineWarning(props: {
  wallet: WalletDetailView;
  startDate: string;
  endDate: string | null;
  ownCashUsed: number;
  replacesDepositId?: string;
}): JSX.Element | null;
```

- [ ] **Step 1: Write the failing tests:** `warns when the deposit ends after an uncovered loan bill` (text contains the date as `20/06/2027`); `warns for the wallet goal date when no loan is linked`; `shows only the earlier of the two`; `shows nothing while the loan is loading or fails to load`; `shows nothing for a deposit that already ended`.
- [ ] **Step 2: Implement.** Find the loan in `useLoans()` that is not archived and whose `linkedWalletIds` includes the wallet, then load `useLoanReadiness(loan?.id)`. The element is `<p role="status" data-testid="deposit-deadline-warning">` with the classes of the old warning in `DepositReservation.tsx`. Format dates with `formatDayMonthYear`.
- [ ] **Step 3: Place it** directly after `<DepositFields …/>`:
  - `EntryPage`, deposit mode: `ownCashUsed = depositHasEverydayPayer ? 0 : depositAmount`.
  - `DepositSheet`, edit mode, when `ownWallet` is loaded: `replacesDepositId={deposit.id}`. If another wallet pays, `ownCashUsed = 0`. If own cash pays now and did before, `Math.max(0, amount - deposit.amount)`. If own cash pays now and another wallet paid before, `amount`.
- [ ] **Step 4: Coordinator runs** the web-loans and web-screens tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(deposits): warn when a deposit ends after the money is needed`.

**Done when:** the warning appears in both places and Save stays enabled.

### Task 8: Seed, end-to-end and test note (Codex)

**Files:**
- Modify: `scripts/seed-local.mjs` (link the active manual loan to a VND saving wallet that has an active deposit), `scripts/seed-local-manual-loan.test.mjs`
- Create: `e2e/loan-wallets.spec.ts`, `docs/manual-testing/loan-wallets.md`

- [ ] **Step 1: Seed** one linked wallet and one unlinked saving wallet; assert the link in the seed test.
- [ ] **Step 2: Write the end-to-end test** `link a wallet, see it on the loan, get the deposit warning, unlink`, at 375×812. Create data through the API; assert the saved total, `deposit-deadline-warning`, that saving still works, and that the wallet line disappears after unlinking.
- [ ] **Step 3: Run** `npm run e2e -- e2e/loan-wallets.spec.ts e2e/loans.spec.ts`, `node --test scripts/*.test.mjs`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`. Expected: PASS.
- [ ] **Step 4: Write the test note** (at most 15 checkboxes) in the style of `saving-goal-payday.md`.
- [ ] **Step 5: Commit** `test: cover linked loan wallets`.

**Done when:** all commands pass. Then the coordinator runs the impeccable critique and audit, fixes findings, starts the preview, and waits for the owner's approval before merging.

---

## Gate before PR 2: read-only count on the live database

The owner or coordinator runs this after PR 1 is live and again just before merging PR 2. It returns counts only. It needs `D1_DATABASE_ID` in the shell (`docs/setup.md` 4.3); never paste the ID or the config into a report.

```bash
cd apps/api && node scripts/write-deploy-config.mjs && npx wrangler d1 execute fsl --remote --config wrangler.deploy.jsonc --command "
SELECT
 (SELECT count(*) FROM personal_reservations) AS purposes,
 (SELECT count(*) FROM personal_reservations r WHERE r.archived_at IS NULL AND NOT EXISTS
   (SELECT 1 FROM personal_loan_settings s WHERE s.reservation_id = r.id)) AS standalone_purposes,
 (SELECT count(*) FROM personal_reservation_holdings) AS holdings,
 (SELECT count(*) FROM personal_reservation_movements) AS movements,
 (SELECT count(DISTINCT user_id) FROM personal_reservation_holdings) AS people_with_holdings,
 (SELECT count(*) FROM personal_reservation_holdings WHERE kind = 'deposit' AND reservation_id IS NOT NULL AND released_at IS NULL) AS reserved_deposits,
 (SELECT count(*) FROM personal_loan_wallets) AS wallet_links"
```

- **`holdings` and `movements` are 0:** continue. `purposes` above 0 is normal, because every new loan creates one.
- **Either is above 0:** stop and tell the owner the counts. With decision 4 as recommended, people who hold reserved money for a loan link that wallet first, then PR 2 goes ahead.
- **After PR 2 is live**, run it again: the first six numbers must be 0. If not, someone reserved money during the deploy. Nothing is blocked, but deleting that one entry could fail. The coordinator asks the owner before running the statements of `0060` again, without its `CREATE TABLE`.

---

## PR 2: Remove Reserve for

**Rule for Tasks 9–12:** for a user with no reservation rows, behaviour does not change, except the paying wallet's cash check in Task 11. Where such a user gets a version guard today, keep one; where they do not, add none. Tests that do not mention reservations must pass without edits.

### Task 9: Move the guards out of `reservations.ts` (Codex)

**Files:**
- Create: `apps/api/src/personal/writeGuards.ts`
- Modify (imports and names only, more than three files): `reservations.ts`, `entryReceipt.ts`, `entryWrite.ts`, `entries.ts`, `inbox.ts`, `groupLinks.ts`, `recurringApply.ts`, `importUndo.ts`, `wallets.ts`, `termDeposits.ts`, `termDepositJob.ts`, `loanHistory.ts`, `loanReadiness.ts`, `loanSettings.ts`, `contractLoanPayments.ts`
- Test: `apps/api/test/write-guards.test.ts`

**Interfaces:**
- Produces:

```ts
export function writeConflict(message?: string): ApiError;                                   // was conflict()
export async function commitGuardedWrite(db: Db, userId: string, build: (v: SQL) => WriteItem[]): Promise<void>; // was commitReservationAwareWrite
export async function personalWriteVersion(db: Db, userId: string): Promise<number>;         // was reservationWriteVersion
/** Batch item: rolls the batch back when another write came after `version` was read. */
export function requireWriteVersion(db: Db, userId: string, version: number): WriteItem;     // the version part of requireSnapshot
export async function commitWithWriteReceipt<T>(
  db: Db, userId: string, requestId: string, fingerprint: string, now: string,
  prepare: () => Promise<{ items: WriteItem[]; result: T }>,
): Promise<T>;                                                                               // was commitWithReservationReceipt
```

- [ ] **Step 1: Write the tests:** `a write after the version was read rolls everything back with 409`; `the same request ID returns the saved result once`; `the same request ID with other data is refused with 409`. Default conflict text: `Your data changed. Refresh and try again.`
- [ ] **Step 2: Move the functions** with their bodies unchanged, rename the callers, and leave no old names behind.
- [ ] **Step 3: Run** `npm test -w @cc/api` and typecheck. Expected: PASS with no existing test edited, unless it asserts the old conflict text.
- [ ] **Step 4: Commit** `refactor(api): give version guards their own file`.

**Done when:** `git grep -E "commitReservationAwareWrite|reservationWriteVersion|commitWithReservationReceipt"` finds nothing.

### Task 10: Entries stop checking reservations (Codex)

**Files, one commit per part:**
- **Part a:** `entryWrite.ts`, `entryDelete.ts`, `recurringApply.ts`, `importUndo.ts`
- **Part b:** `entries.ts`, `loanExpense.ts`, `contractLoanPayments.ts`
- **Part c:** `inbox.ts`, `groupLinks.ts`
- Test: create `apps/api/test/entries-without-reservations.test.ts`. Edit `loan-expense-links`, `personal-linked-trades`, `personal-linked-trades-edit`, `personal-inbox-linked`, `personal-sync-guard`. Delete `reservation-cash`, `reservation-indirect-debits` and `reservation-sync` after moving any case that is not about reservations into the new file.

**Interfaces:**
- Consumes: `writeGuards.ts` (Task 9).
- Produces: `prepareEntryWrite` options without `reservations` and `loanReservationPayment`; `WalletInfo` without `hasReservationMovements`; `prepareLoanExpenseChange` without `funding`; `loanExpenseFunding` deleted.

- [ ] **Step 1: Write the failing tests.** Insert a purpose, a cash holding and a 40M contribution with SQL into a wallet holding 50M:
  - `spending past the old reserved amount works`: a 45M expense, a 45M transfer and a 45M buy (each in its own case) → 201.
  - `old reservation fields are ignored`: an expense with `reservationReleases`, a transfer with `reservationTransfers`, and a loan payment with `reservedAmount` → success, and no new movement row.
  - `two edits from the same version`: the second is refused with 409 and the balance matches the first.
  - `a retry sent before the update still matches`: insert a receipt whose fingerprint is `sha256Hex(JSON.stringify(['entry','create',input,{}]))`; the same request returns the stored result.
- [ ] **Step 2: Remove the code.**
  - Creates that use the untracked path today keep `v` as the row version, with no guard.
  - Creates that always prepared cash today (trades with a paying wallet, inbox confirmations that spend VND, balance-check expenses) keep `requireWriteVersion`, with the version read before the rows.
  - Entry edits, inbox wallet moves and entry restores keep `requireWriteVersion`. Keep `prepareLoanExpenseSnapshot` where it runs today.
  - Deletes always use `recordDeletions`.
  - Remove `EntryReservationBatch` from recurring and import undo, with its share of the statement budget.
  - Receipt fingerprints keep the constant `{}` where the parsed reservations were. For every other fingerprint, a request without reservation fields must produce the same string as before.
  - Old undo snapshots that contain `funding` must still load; ignore that part.
- [ ] **Step 3: Run** `npm test -w @cc/api` and typecheck after each part. Expected: PASS.
- [ ] **Step 4: Commit** `refactor(api): stop checking reservations when saving entries` (parts a, b, c).

**Done when:** none of the nine source files contains "reserv", apart from the ignored-field note and the word "preserve".

### Task 11: Deposits stop using reservations (Codex)

**Files:**
- Modify: `apps/api/src/personal/termDeposits.ts`, `apps/api/src/personal/termDepositJob.ts`
- Delete: `apps/api/src/personal/depositReservations.ts`
- Test: create `apps/api/test/deposits-without-reservations.test.ts`; edit `personal-linked-deposits.test.ts`; delete `reservation-deposits.test.ts` after moving its cases that are not about reservations

**Interfaces:**
- Produces: `maturityStmts(db, userId, d, now)` without the `reservations` argument.

- [ ] **Step 1: Write the failing tests:**
  - `an old app can still open a deposit with a purpose and lots`: `reservationId` and `fundingLots` sent → 201, no movement row.
  - `a deposit larger than the paying wallet's balance is refused`: 422 `depositExceedsBalance`, for its own cash and for `cashWalletId`.
  - `money assigned from a group counts as the paying wallet's cash` → 201.
  - `a deposit reserved in the past still matures, closes early and can be edited` → success for each.
  - `two closes at once return the money once`: the second is refused with 409.
  - `interest of an ended deposit can be edited like other income` → 200.
- [ ] **Step 2: Remove the code.** Read `personalWriteVersion` before loading the deposit in open, edit, close, delete and the job, and put `requireWriteVersion` where `reservations.guard` was. Replace `availableCash(id)` with `walletBalanceToday(db, userId, id)` and keep the add-back of the current amount for an unchanged payer. Drop `checkCash`. Keep the note, tags and dates from the two merged branches untouched. In fingerprints, `requestId` stays the last key.
- [ ] **Step 3: Lower `MATURITY_READ_COST`** to the real number of reads and state the count in its comment.
- [ ] **Step 4: Run** the deposit, linked-deposit and job tests, then the whole API suite. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(api): run bank deposits without reservations`.

**Done when:** `depositReservations.ts` is gone and all deposit tests pass.

### Task 12: Loans, wallets and answers for old apps (Codex)

**Files, two commits:**
- **Part a:** `loanReadiness.ts`, `loanSettings.ts`, `loanObligations.ts`, `contractLoans.ts` (`reservationId: null`), `loanMigration.ts`, and `libs/shared/core/src/loanObligations.ts` (type `reservationId: string | null`)
- **Part b:** create `retiredReservations.ts`; modify `routes.ts`, `wallets.ts`; delete `reservations.ts`, `libs/api/domain/src/reservations.ts` (and its export) and `libs/api/domain/test/reservation-ledger.test.ts`
- Test: create `apps/api/test/retired-reservations.test.ts`; edit `loan-settings`, `loan-readiness`, `loan-obligations`, `loan-migration`

**Interfaces:**
- Produces:
  - `loadLinkedSavings` always returns a result (zeros when nothing is linked); `loadLoanSavings` and `loadReservationOverview` are deleted.
  - Settle input: `requestId`, `revision`, `confirmSettlement`, `cancelFutureDues`. `surplus`, `expectedSurplus` and `surplusSnapshotVersion` are optional and ignored.
  - `retiredReservationRoutes(): Hono<AppBindings>`.

- [ ] **Step 1: Write the failing tests:**
  - `an old app sees nothing reserved`: `GET /me/personal/reservations` → `{ reservations: [], lots: [], wallets: [...] }`, each wallet with `reservedMinor` 0, `availableMinor` equal to `liquidMinor` (the wallet's balance) and its real `lockedMinor`.
  - `an old app gets a clear answer when it reserves`: `POST /reservations` and `POST /reservations/:id/movements` → 409 `CONFLICT`, message `Reserving money was removed. Refresh the app.`
  - `settles without a surplus choice`, `settles with the old fields and a wrong total`, and `settling unlinks the wallets and leaves balances alone`.
  - `a new loan creates no purpose`: `personal_reservations` is empty and `loan.reservationId` is `null`.
  - `a loan with no linked wallet shows zero saved` and still lists its bills.
  - `the readiness answer keeps the old field names`: contains `totalReserved`, `freshContributions`, `earnedInterest: 0`, `reservationId: null`, `holdingsByWallet` and a safe-integer `surplusSnapshotVersion`.
- [ ] **Step 2: Remove the code.** Settle keeps its fingerprint array, with `?? null` for missing old fields. Drop the version snapshot there; the loan revision check stays. Stop sending the review reason `confirm-reservations`, but keep its type until PR 3. In `wallets.ts` remove `reservationTotals`, the holdings check on delete and `prepareWalletReservationUpdate`; keep `commitGuardedWrite` with a version guard when the starting amount or currency changes.
- [ ] **Step 3: Remove `reservationId`** from `personalLoanSettings` in `schema.ts`, so PR 3 can drop the column while this version is still running. Keep the three reservation tables in the schema for the purge.
- [ ] **Step 4: Run** the whole API suite and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(api): settle and show loans without reservations` and `refactor(api): retire the reservation routes`.

**Done when:** in `apps/api/src`, only `retiredReservations.ts`, `purgeLoanLedger.ts`, ignored-field notes and the old wire names mention reservations.

### Task 13: Entry form without reservations (Neon)

**Files:**
- Modify: `libs/web/screens/src/screens/EntryPage.tsx`, `libs/web/loans/src/components/EntryLoanRow.tsx`
- Test: `libs/web/screens/src/screens/__tests__/entry-no-reservation.test.tsx`

Two commits: the deposit and cash part, then the save and loan part.

**Interfaces:**
- Produces: `useEntryLoan` without `reservationLots`, `funding`, `fundingReturns`, `unlinkReleases` and `reservedAmount`; `EntryLoanRow` without `reservationNames`.

- [ ] **Step 1: Write the failing tests:** `a new deposit has no purpose picker and sends no reservation fields`; `an expense or transfer saves in one tap` and never requests `/reservations`; `a deposit larger than the balance shows deposit.onlyHave`; `a buy larger than the payer's cash shows the shortfall and can still be saved`; `a yearly loan payment has no reserved cash field`; `undoing a loan expense sends no reservation fields`.
- [ ] **Step 2: Remove from `EntryPage`:** `useReservations`; the `reservation` URL parameter; purpose, lots, funding, carry and review state; the 409 funding branch in `handleSave`; `EntryReservationReview`; `DepositReservation`; the renewal card; `tradeCashBlocked`. Cash is always `wallet.balance`. Keep the shortfall hint, the paying-wallet picker, `DepositDeadlineWarning`, request IDs and safe retries.
- [ ] **Step 3: Remove from `EntryLoanRow`** the reserved-cash input and prior funding lines. Keep the principal, interest and fee split and the loan re-check steps.
- [ ] **Step 4: Coordinator runs** the web-screens tests. New tests pass; failures only in tests listed in Task 16.
- [ ] **Step 5: Commit** `refactor(entries): remove reserved money from the entry form`.

**Done when:** a search for "reserv" in both files finds only "preserve".

### Task 14: Wallet and deposit screens without reservations (Helium)

**Files:**
- Modify: `libs/web/screens/src/screens/WalletScreen.tsx`, `libs/web/loans/src/components/DepositSheet.tsx`, `libs/web/loans/src/components/DepositList.tsx`
- Test: `libs/web/screens/src/screens/__tests__/wallet-no-reservation.test.tsx`

- [ ] **Step 1: Write the failing tests:** `a VND saving wallet with a deposit shows the locked line` and no reserve button; `an everyday wallet shows neither`; `the deposit sheet has no purpose row or assign button`; `the deposit list has no purpose pill`; `editing a deposit limits the amount by the wallet balance`.
- [ ] **Step 2: Remove** `useReservations`, `WalletReservations`, the `purposes` prop, `reservationName`, the "assign" modal and its mutation. Always render `<DepositLockedLine total={lockedTotal} />`. In `DepositSheet`, available cash is `wallet.balance` for any payer and `walletBalance` for its own cash.
- [ ] **Step 3: Coordinator runs** the tests as in Task 13.
- [ ] **Step 4: Commit** `refactor(wallets): remove reserved money from wallets and deposits`.

**Done when:** the three files no longer mention reservations.

### Task 15: Loan page without reservations (Neon)

**Files:**
- Modify: `libs/web/loans/src/components/LoanReadinessCards.tsx`, `libs/web/loans/src/components/ManualLoanSheets.tsx`, `libs/web/loans/src/screens/LoanScreen.tsx`, `libs/web/loans/src/components/LoanMigrationReview.tsx`, `libs/web/loans/src/copy/en.ts`, `libs/web/loans/src/copy/vi.ts`
- Modify (type only): `SettleManualLoanInput` in `libs/web/data-access/src/contractLoans.ts`
- Test: `libs/web/loans/src/screens/__tests__/loan-settle-simple.test.tsx`

- [ ] **Step 1: Write the failing tests:** `settling asks only for confirmation` and sends no surplus fields; `says linked wallets will be unlinked` only when there are linked wallets; `a loan with no linked wallet shows loanWallets.empty and the link button`; `a settled loan hides the savings card`; `an old review reason is skipped` (`confirm-reservations` draws nothing).
- [ ] **Step 2: Implement.** `LoanReadinessCards` always uses the linked wording from Task 6; remove its `linked` prop and the "earnings" line. `LoanSettlementSheet` loses `reserved` and `surplusSnapshotVersion`, and uses `String(revision)` as its snapshot.
- [ ] **Step 3: Set this copy.**

| Key | en | vi |
|---|---|---|
| `loanWallets.settleUnlinks` | Linked wallets will be unlinked. The money stays in them. | Các ví liên kết sẽ được gỡ. Tiền vẫn ở trong ví. |
| `loanManual.review` | Review the opening balance, monthly target and future dues. | Kiểm tra dư nợ ban đầu, mục tiêu tháng và các kỳ trả sắp tới. |

- [ ] **Step 4: Coordinator runs** the web-loans tests as in Task 13.
- [ ] **Step 5: Commit** `refactor(loans): settle and show loans with linked wallets only`.

**Done when:** no reservation wording is visible on the loan page, in settlement or in review.

### Task 16: Delete leftovers and update web tests (Codex)

**Files (plain deletions, more than three files):**
- Delete from `libs/web/loans/src`: `components/DepositReservation.tsx` and its test, `components/ReservationPicker.tsx`, `components/ReservationFunding.tsx`, `components/WalletReservations.tsx`, `components/EntryReservationReview.tsx`, `data/reservations.ts`, `data/__tests__/reservation-sync.test.tsx`
- Delete from `libs/web/screens/src/screens/__tests__`: `wallet-reservation.test.tsx`, `entry-funding-recovery.test.tsx`
- Delete: `reservationCommands.ts`, `reservationTypes.ts` and their exports in `libs/shared/loans/src`; `reservations.ts`, `reservationCommands.ts`, `reservationTypes.ts` and their exports in `libs/shared/core/src`
- Modify: `libs/web/loans/package.json`, `libs/web/loans/src/data/termDeposits.ts` (drop `renewalFunding`), `DepositFields.tsx` (one copy key), `libs/web/data-access/src/{financialKeys,financialQueries,personalMoney,contractLoans}.ts`, `libs/shared/core/src/{api-types,loanExpense}.ts`, copy in `web-loans`, `web-screens`, `web-i18n`
- Edit tests: `entry-cash-wallet`, `entry-deposit-cash-wallet`, `entry-saving-loan-payment`, `loan-disburse`, `loan-expense-picker`, `loan-form-v4`, `loan-opening-money`, `loanRegressionFixtures`, `tx-detail-linked`, `wallet-add-button`, `deposit-sheet-cash-wallet`, `term-deposits-hooks`, `loan-edit-terms`, `loan-manual`, `personal-money-invalidation`, `txCopy-hooks`, `copy-rows-fx`

- [ ] **Step 1: Before deleting a test file, move** each case that is not about reservations (safe retry of a deposit, refresh after reconnecting, paying wallet choice) to the nearest remaining test. List every deleted case in the report in one line each.
- [ ] **Step 2: Rename** `reservation.projection` to `deposit.projection`, with the same text in both languages. Then delete every `reservation.*` key, `personalEntry.cashWalletReservedBlocked`, and the unused `loanManual.*` and `loanExpense.*` reservation keys, after a search shows no use.
- [ ] **Step 3: Delete the files and types.** Keep the wire fields on `LoanOverview` that the server still sends. Move any type `retiredReservations.ts` needs into that file.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint` and `npm run build -w @cc/web`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor: delete reservation components, types and copy`.

**Done when:** `git grep -il reservation -- libs/web` finds nothing, and `libs/shared` keeps only the wire fields and the `confirm-reservations` type.

### Task 17: Release and archive old reservations (Codex)

**Files:**
- Create: `apps/api/migrations/0060_release_reservations.sql`
- Modify: `libs/api/db/src/schema.ts` (add `personalReservationArchive`), `apps/api/src/auth/purgeLoanLedger.ts`, `apps/api/test/setup.ts`
- Test: `apps/api/test/migration-0060.test.ts`

- [ ] **Step 1: Write the failing test** in the style of `migration-0057.test.ts`. Drop the archive table, seed a purpose linked to a loan, a cash holding, a deposit holding, a contribution, a move from it (`origin_movement_id`) and a reversal, then run the file. Tests:
  - `keeps a copy of every row`: archive count per `kind` equals the seeded counts, and `loan_link` holds the loan and purpose IDs.
  - `empties the old tables and frees the loan`: three counts are 0 and `reservation_id` is null.
  - `leaves balances, transactions and deposits alone`: the same rows before and after.
  - `an entry, deposit and wallet that were reserved can be deleted` through the API.
  - `works on empty tables`.
  - `deleting the account deletes the archive`.
- [ ] **Step 2: Write the migration.**

```sql
-- Reservations are gone. Keep a copy, then empty the tables so old links cannot block a delete. No money moves.
CREATE TABLE `personal_reservation_archive` (
  `kind` text NOT NULL,
  `id` text NOT NULL,
  `user_id` text NOT NULL,
  `row_json` text NOT NULL,
  PRIMARY KEY (`kind`,`id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'purpose', `id`, `user_id`,
  json_object('name', `name`, 'revision', `revision`, 'archived_at', `archived_at`, 'created_at', `created_at`, 'updated_at', `updated_at`)
FROM `personal_reservations`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'holding', `id`, `user_id`,
  json_object('reservation_id', `reservation_id`, 'wallet_id', `wallet_id`, 'kind', `kind`, 'deposit_id', `deposit_id`, 'released_at', `released_at`, 'created_at', `created_at`)
FROM `personal_reservation_holdings`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'movement', `id`, `user_id`,
  json_object('sequence', `sequence`, 'reservation_id', `reservation_id`, 'from_holding_id', `from_holding_id`, 'to_holding_id', `to_holding_id`,
    'kind', `kind`, 'amount', `amount`, 'date', `date`, 'origin_movement_id', `origin_movement_id`,
    'reverses_movement_id', `reverses_movement_id`, 'transaction_id', `transaction_id`, 'created_at', `created_at`)
FROM `personal_reservation_movements`;
--> statement-breakpoint
INSERT INTO `personal_reservation_archive` SELECT 'loan_link', `loan_id`, `user_id`, json_object('reservation_id', `reservation_id`)
FROM `personal_loan_settings` WHERE `reservation_id` IS NOT NULL;
--> statement-breakpoint
UPDATE `personal_loan_settings` SET `reservation_id` = NULL WHERE `reservation_id` IS NOT NULL;
--> statement-breakpoint
DELETE FROM `personal_reservation_movements`;
--> statement-breakpoint
DELETE FROM `personal_reservation_holdings`;
--> statement-breakpoint
DELETE FROM `personal_reservations`;
```

- [ ] **Step 3: Run** the migration test, `loan-schema`, `migration-guard` and the purge tests. Expected: PASS.
- [ ] **Step 4: Rehearse the way back.** On a scratch local database, apply `0060`, then run PR 1's server against it. Create a loan, an expense and a deposit, and settle a loan. Expected: all succeed. Record the result in the PR.
- [ ] **Step 5: Commit** `feat(db): release and archive old reservations`.

**Done when:** all tests pass and the way back was tried, not assumed.

### Task 18: Seed, end-to-end, docs (Codex)

**Files:**
- Modify: `scripts/seed-local.mjs` (no reservation rows), `scripts/seed-local-manual-loan.test.mjs`, `e2e/loans.spec.ts`, `e2e/wallet-decides.spec.ts`, `e2e/wallets.spec.ts`, `docs/manual-testing/loan-wallets.md`, and any mention found by `git grep -il "reservation" -- README.md DESIGN.md PRODUCT.md docs/navigation-map.md docs/manual-testing libs/web/ui/COMPONENTS.md`

- [ ] **Step 1: Replace** `reserve from Book plus and pay once` with `save in a linked wallet and pay a yearly bill`: link the wallet, open and renew a deposit, pay the bill, check that "saved this month" did not drop, settle, and check that the wallet is unlinked. Keep every check in that test that is not about reservations. In `wallets.spec.ts` assert the locked deposits line. In `wallet-decides.spec.ts` drop the reserved amounts and keep the paying-wallet checks.
- [ ] **Step 2: Add an old-app case** to `e2e/loans.spec.ts`: post an expense with `reservationReleases` and a settlement with `surplus: 'keep'`; both succeed.
- [ ] **Step 3: Run** `npm test`, the full `npm run e2e`, `npm run typecheck -- --skip-nx-cache` and `npm run lint`. Expected: PASS.
- [ ] **Step 4: Commit** `test: cover loans and wallets without reservations`.

**Done when:** everything passes. Then the coordinator runs critique and audit, previews with the owner, runs the live count, merges, and runs the count again. After decision 5, redeploy the Mini App to its testing slot first.

---

## PR 3: Drop the old tables (later release)

### Task 19: Drop tables and old answers (Codex)

**Start only when all are true:** PR 2 has been live for 14 days, the Mini App runs a version built after PR 2, the live count shows 0 for the six reservation numbers, and the owner agrees to delete the archive.

**Files:**
- Create: `apps/api/migrations/0061_drop_reservations.sql`
- Modify: `libs/api/db/src/schema.ts`, `apps/api/src/auth/purgeLoanLedger.ts`, `apps/api/src/personal/routes.ts`, `loanSettings.ts`, `loanReadiness.ts`, `loanSavings.ts`, `libs/shared/core/src/loanOverview.ts`, `libs/shared/core/src/loanHistory.ts`, `libs/web/loans/src/components/LoanMigrationReview.tsx`, `apps/api/test/setup.ts`, `apps/api/test/loan-schema.test.ts`
- Delete: `apps/api/src/personal/retiredReservations.ts` and its test, `apps/api/test/migration-0060.test.ts`
- Test: `apps/api/test/migration-0061.test.ts`

- [ ] **Step 1: Write the failing test:** loan settings survive with every other column unchanged; the indexes and checks (target, revision, review, cutover) still work; the four reservation tables are gone; inserting a new loan setting works.
- [ ] **Step 2: Write the migration** in this order: drop `personal_reservation_movements`; drop `personal_reservation_holdings`; create `personal_loan_settings_new` as in `0053` without `reservation_id`, its foreign key and `personal_loan_settings_reservation_uq`; copy the rows by named columns; drop the old table; rename; recreate `personal_loan_settings_owner_idx`; drop `personal_reservations`; drop `personal_reservation_archive`.
- [ ] **Step 3: Remove** the retired routes and the ignored settle fields. In `LoanOverview` rename `totalReserved` to `totalSaved` and remove `earnedInterest`, `reservationId` and `surplusSnapshotVersion`; update server, web and tests together. Entry and deposit requests keep ignoring unknown fields.
- [ ] **Step 4: Run** all tests, typecheck, lint, build and `npm run e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `chore(db): drop reservation tables`.

**Done when:** `git grep -i personal_reservation -- apps libs` finds only old migrations and `0061`. After this release the way back is PR 2's version, not PR 1's. During the deploy, the account clean-up job may fail once and will retry.

---

## Main risks

- **A lost version guard** would let two edits corrupt a balance. Task 9 moves the guards before anything is removed, and Tasks 10 and 11 test simultaneous edits.
- **A changed receipt fingerprint** could turn a safe retry into an error during the deploy. Task 10 pins it.
- **`EntryPage.tsx` is very large** and both open branches are near it. Web work waits for them, and only one task at a time edits it.
- **The old Mini App** keeps running until it is redeployed, so its answers stay until PR 3.
- **Hidden data loss in tests:** Task 16 lists every deleted test case for the coordinator to check.
