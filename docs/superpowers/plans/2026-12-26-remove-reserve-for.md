# Remove "Reserve for", Link Savings to Loans: Design and Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule), with superpowers:subagent-driven-development for task order and review. The coordinator reviews every diff and runs every test. Gemini may add new test files but never edits or deletes existing tests; Codex may do both where a task says so. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove reservations everywhere, and let a saving (term deposit) be linked to a loan so the loan page still shows what is saved, which bills it covers and when the loan could be paid off.

**Architecture:** One new column, `personal_term_deposits.loan_id`. The loan page reads linked savings directly, and the existing readiness maths (`planReadiness`) stays as it is. Release 1 adds the link. Release 2 stops all reservation checks and removes the feature. Release 3 drops the old tables.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, React Query, shadcn/ui, Vitest, Playwright.

**Spec:** Part 1 of this file. The gaps behind it, with examples, are in `2026-12-26-remove-reserve-for-gaps.md`. It replaces the earlier version of this plan, which linked whole wallets (commit `59e80d55`). Checked against `origin/main` at `26143db7`.

---

## Decisions for the owner

**The owner approved all five recommendations on 2026-12-26.** Nothing below is open any more.

1. **A saving ends on 10 June and the loan bill is due on 20 June. What should the loan page say in between?** Recommended: the money no longer counts as saved, but the page says it came back and is ready for that bill, so the bill is not shown as short. This lasts until you pay the loan, save it again or spend it, 31 days at most. The other choice is to stop counting completely; the bill then shows the full amount missing for those 10 days. (Tasks 1, 3, 7)
2. **Should an ended saving have a "Save again" button that keeps the amount, term and loan?** Recommended: yes. Without it you choose the loan again each time, and forgetting it makes the money disappear from the loan page. (Task 8)
3. **When returned money is saved again, does it count as new in "saved this month"?** Recommended: no, only what you add on top. (Task 1)
4. **Is it fine that money sitting in a saving wallet, not in a saving, does not count for a loan?** Recommended: yes. The wallet's own goal already tracks that money. If you want cash to count, that is the wallet link from the earlier plan, added later. (No task; "no" adds about 3 tasks)
5. **If the live app still has reserved money, may the update release it?** Recommended: yes. Savings reserved for a loan become linked savings by themselves. Reserved cash becomes ordinary cash. No balance changes, and you see the counts first. (Task 18, and the count before PR 1)

The Mini App is redeployed right after release 2. That needs the owner's sign-in, but no decision.

---

# Part 1: Design

## 1.1 The flow

1. Add a saving and choose a loan, or leave it at "None".
2. While the saving runs, its principal counts as saved for that loan.
3. When it ends or is closed early, principal and interest return to the wallet as ordinary money and stop counting as saved.

There is no reserved cash, no release step and no blocked spending.

## 1.2 What the "loan as an event" feature gives us

The feature is #200 (`de970231`), the same change that added reservations; #228 and #231 refined it. An expense can be linked to a loan on the entry form (`EntryLoanRow`, `useEntryLoan`). The link is a row in `personal_loan_payment_allocations`. It splits the expense into principal, interest and fee, **lowers the debt** and marks a bill as paid. Real events work differently: an entry belongs to an event through the event's tag.

| Part | Reuse |
|---|---|
| Row look, picker sheet, remove button in `EntryLoanRow` | Copy the pattern into a small new row |
| `useLoans`, `requireLoanHistory`, `requireActiveLoan` | As they are |
| `planReadiness` (bills, warning date, payoff estimate) | As it is |
| `DepositList` row pill, `DepositRow` | Shows the loan's name instead of the purpose |
| `personal_loan_payment_allocations` | **Never for savings.** A 100M saving stored there would lower the debt by 100M |
| Event tags | Not for loans. A tag has no owner check and no settled state |

## 1.3 The link

| Question | Rule |
|---|---|
| Where it is stored | `loan_id` on the saving, empty by default |
| Which loans | Own, not settled, with a `personal_loan_settings` row |
| How many | One loan per saving; any number of savings and wallets per loan |
| Part of a saving | Not offered. Open two savings |
| Currency | Savings and loans are VND only today, so nothing to add |
| Change or remove | While the saving is active. An ended saving keeps its link as history |
| Preselected loan | Only through "Save again" or a link from the loan page. Never guessed |
| Settling the loan | Active savings are unlinked in the same write and keep running. Ended ones keep the link |
| Deleting the saving | The link goes with it |
| Deleting the loan | The foreign key clears the link. Loans with the new page cannot be deleted today, and that stays so |

## 1.4 The life of a saving

| Step | What happens | Today's code | Missing |
|---|---|---|---|
| Open with a link | Counts from the start, principal only | Opening a deposit, paying wallet | Column, row on the form (Tasks 3–6) |
| Link or change later | The new loan shows it, the old one does not. "Saved this month" uses the start date, so linking an October saving in December adds nothing to December | `PATCH` on a deposit | `loanId` in `PATCH` (Task 4) |
| Edit amount or dates | All loan figures follow, because nothing is stored twice | Yes | Nothing |
| Enter a saving that already ended | Never counts as saved. Returned money can still be ready for a bill | Yes, returns at once | Nothing |
| Ends by the hourly job | Money returns, stops counting; decision 1 applies | `termDepositJob.ts` | The "came back" line (Tasks 1, 3, 7) |
| Closed early | Same. The dialog says it stops counting for the loan | Yes | One sentence (Task 6) |
| Deleted, or undone right after opening | Everything goes, the loan figures drop back. Deleting has no undo today, and that stays | Yes | Nothing |
| Saved again | A new saving. Only the added amount is new | No renew action exists once reservations go | Tasks 1, 8 |
| Pay the bill | Record a loan payment from the wallet. Does not lower "saved this month" | Loan payment tab on a saving wallet, partial payments | Nothing |

## 1.5 What the loan page shows

- **Saved so far** = principal of the loan's active savings, listed per wallet with their end dates.
- **Saved this month** = savings started this month, without money that was saved before:
  - Paid from another wallet: the whole amount is new.
  - Paid from the saving wallet's own cash: first subtract money that came back to that wallet from this loan's savings in the last 31 days and has not been saved again or paid to the loan.
  - A saving started and ended in the same month stops counting, unless the money was saved again or paid to the loan.
- **Came back** = that unused returned money, never more than the wallet holds. It is not in "saved so far". It does cover bills (decision 1).
- **Bill coverage** = the existing calculation over yearly bills. A saving counts from its end date, returned money from the day it came back.
- **Payoff estimate** = the existing calculation with the same money.

**Known limits**

- Money moved to another bank and saved there again counts as new, unless it was paid from another wallet in the app anyway. Following it would need the old ledger.
- Coverage uses principal only until the saving ends. A 100M saving with 2.5M interest does not promise 102.5M.
- If two loans have returned money in one wallet and part of it was spent, both may show the same cash as ready.
- There is no separate "earned interest" figure. Interest stays ordinary income in reports.
- The wallet's own goal still counts every saving in that wallet, linked or not. A saving for the house in a wallet with a "Car" goal shows in both places. The loan's name on the saving makes this visible.

## 1.6 The warning

Under the loan row, when a saving would end after the first yearly bill that other money does not cover. It never blocks saving. When editing, the saving's own old version is left out. When own cash pays, returned money it would lock is left out too. No warning for a saving that has already ended, or for monthly interest bills (paid from salary, as today).

## 1.7 Other places

| Area | Effect |
|---|---|
| Reports, budgets, payday plan | None. Opening and returned principal stay out of reports, interest stays income |
| Wallet goal and payday suggestions | None. Still wallet cash plus active savings |
| Reminders | None. They do not depend on the link |
| Group money | Only matters for the paying wallet's balance, see Task 12 |
| Standalone purposes ("Car") | Use the wallet's goal, or a tag on the saving once `feat/deposit-note-tags` is merged |
| Old web tab or Mini App editing a linked saving | It does not send `loanId`, so the link stays |

## 1.8 Existing data

Migration `0060` runs in release 2. In order it:

1. links each active saving that is reserved for an unsettled loan to that loan, unless it already has a link;
2. creates `personal_reservation_archive` and copies every reservation row into it as JSON, including which loan had which purpose;
3. clears `personal_loan_settings.reservation_id`;
4. empties the three reservation tables.

The tables themselves stay until release 3. Emptying them matters: their foreign keys would otherwise stop someone deleting a transaction, deposit or wallet that was once reserved, because the code that detached those rows is gone.

Balances never change: a reservation was never a transaction.

**Way back:** redeploy the previous version. It runs correctly on empty reservation tables, everything shows as free, and loans still open (a loan without a purpose already works today). Labels can be rebuilt from the archive table if someone asks. D1 Time Travel is the last resort, because it also undoes later entries.

## 1.9 Old app versions still open

An old browser tab or the old Mini App keeps working against the new server:

| Old app does | New server answers |
|---|---|
| Reads reservations | An empty list, with real wallet totals and nothing reserved |
| Creates a purpose, reserves, releases, moves | 409 with a plain message. Nothing is reserved, so there is nothing to release |
| Sends reservation fields with an expense, transfer, deposit or loan payment | Saves the entry and ignores those fields |
| Settles a loan with "keep" or "release" | Settles it and ignores the choice |
| Reads a loan | Same field names; `reservationId` is `null`, `earnedInterest` is `0` |

## 1.10 Order that never traps money

1. PR 1 leaves every release button in place.
2. PR 2 removes the server checks and the buttons in one deploy. Its commits remove the server checks first.
3. The migration runs just before the new server starts. In that short gap the old server sees nothing reserved, so nothing is blocked.
4. If someone reserves money inside that gap, the new server never reads it. The count after deploy finds such rows.
5. Tables go only in PR 3.

Between PR 1 and PR 2, a loan with at least one linked saving shows only linked savings; other loans still show their reservation. If the live count finds reserved money, release PR 1 and PR 2 together so nobody sees that in-between state.

## 1.11 Checks that stay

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

## 1.12 Saving link or wallet link

| | Saving link (chosen) | Wallet link (earlier plan) |
|---|---|---|
| What the user does | One choice while adding a saving | A separate sheet on the loan page |
| Two purposes in one wallet | Works | All money counts for one loan |
| Reserved savings in live data | Carried over exactly | Would also pull in the wallet's other money |
| A withdrawal for something else | Does not touch the loan | Lowers "saved this month" |
| Saving ended, bill not yet due | Needs the "came back" line | Covered by itself |
| Cash not in a saving | Does not count | Counts |
| Forgetting | Must be chosen each time; "Save again" helps | Once per wallet |

The saving link is simpler and matches how a term deposit works. It is only worse for loose cash, which the wallet's goal already covers.

---

# Part 2: Implementation

## Global Constraints

- `fix/deposit-date-fields` is merged (#243). Tasks 4, 6 and 8 wait for `feat/deposit-note-tags`, which edits the same files. Rebase, then find code by name; line numbers may have moved.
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

1. Linking a saving never changes the loan's outstanding principal and never creates a payment. (Tasks 3, 4)
2. A saving ends 10 days before the bill: the bill stays covered, and stops being covered once the wallet's money is spent. (Tasks 1, 3)
3. A saving is saved again in the middle of the month: only the top-up is new. (Task 1)
4. An old app edits a linked saving, or settles a loan with the old fields: it succeeds and the link stays correct. (Tasks 4, 12, 13)
5. A transaction, deposit or wallet that was once reserved is deleted after release 2: it succeeds. (Task 18)

## Pull requests

| PR | Branch | Tasks | Live after merging to `main` |
|---|---|---|---|
| 1. Link savings | `feat/loan-savings-link` | 1–9 | The new-saving form offers a loan instead of "Reserve for". The loan page uses linked savings when there are any, otherwise reservations as before. Wallet reservation buttons still work. |
| 2. Remove Reserve for | `refactor/remove-reserve-for` | 10–19 | No reservations in the app, no blocked spending, old data archived. Old app versions still work. |
| 3. Drop old tables | `chore/drop-reservation-tables` | 20 | Nothing visible. Old tables and compatibility answers gone. |

PRs 1 and 2 are stacked and checked together in the owner's preview before either is merged. The migrations must first be rehearsed on an isolated copy of the preview database (`docs/setup.md`, "Schema compatibility").

## Order and parallel work

| Wave | Run together | Needs |
|---|---|---|
| 1 | Task 1 (Helium), Task 2 (Helium) | Nothing; can start now |
| 2 | Task 3 (Codex) | Task 1. Its first commit, the column, can start now |
| 3 | Task 4 (Neon), Task 5 (Helium) | Tasks 2, 3; Task 4 also `feat/deposit-note-tags` |
| 4 | Task 6 (Neon), Task 7 (Neon) | Tasks 4, 5 |
| 5 | Task 8 (Helium) | Tasks 6, 7 |
| 6 | Task 9 (Codex) | Task 8 |
| 7 | Task 10 (Codex) | PR 1 finished |
| 8 | Task 11 (Codex), Task 12 (Codex) | Task 10 |
| 9 | Task 13 (Codex), Task 14 (Neon), Task 15 (Helium) | Tasks 11, 12 |
| 10 | Task 16 (Neon) | Tasks 13, 14 |
| 11 | Task 17 (Codex) | Tasks 14–16 |
| 12 | Task 18 (Codex), then Task 19 (Codex) | Task 17. Then preview, live count, merge |
| Later | Task 20 (Codex) | PR 2 live for 14 days and the Mini App redeployed |

**Depends on an open decision:** Task 1 (1 and 3), Task 3 (1), Task 7 (1), Task 8 (2), Task 18 (5). Task 1 can still start: the two answers are separate outputs, so another choice changes a few lines.

## File Map

| File | Responsibility |
|---|---|
| `libs/api/domain/src/loanSavings.ts` (new) | New this month, and money that came back |
| `libs/shared/loans/src/depositDeadline.ts` (new) | When a saving must end |
| `apps/api/migrations/0059_deposit_loan.sql` (new) | The column |
| `apps/api/src/personal/loanSavings.ts` (new) | Loads a loan's savings for the loan page |
| `libs/web/loans/src/components/DepositLoanRow.tsx` (new) | Loan row, picker and warning for a saving |
| `apps/api/src/personal/writeGuards.ts` (new) | Version guard and receipts, moved out of `reservations.ts` |
| `apps/api/src/personal/retiredReservations.ts` (new) | Answers for old app versions |
| `apps/api/migrations/0060_release_reservations.sql` (new) | Link reserved savings, archive and empty |
| `apps/api/migrations/0061_drop_reservations.sql` (new) | Drop |

---

## PR 1: Link savings to loans

### Task 1: Saved this month and money that came back (Helium)

**Depends on decisions 1 and 3.**

**Files:**
- Create: `libs/api/domain/src/loanSavings.ts` (export it from `src/index.ts`)
- Test: `libs/api/domain/test/loan-savings.test.ts`

**Interfaces:**

```ts
export interface LinkedSaving {
  id: string;
  walletId: string;
  amount: number;
  startDate: string;
  /** Another wallet paid for it. */
  paidFromOther: boolean;
  /** Principal plus the interest really credited; null while active. */
  returned: { amount: number; date: string } | null;
}
export interface LoanSavingsInput {
  /** Every saving linked to this loan, active and ended. */
  savings: readonly LinkedSaving[];
  /** This loan's payments from a wallet. */
  payments: readonly { walletId: string; date: string; amount: number }[];
  /** Today's balance per wallet. A wallet not listed counts as 0. */
  balances: ReadonlyMap<string, number>;
  today: string;
}
export interface ReturnedSaving { depositId: string; walletId: string; amount: number; returnedOn: string }
export const RETURNED_DAYS = 31;
export function loanSavings(input: LoanSavingsInput): { newThisMonth: number; returned: ReturnedSaving[] };
```

**Rule.** Walk all events dated up to today in date order. On one date: returns, then payments, then openings; ties by ID.
- A return adds a lot (wallet, amount, date).
- A payment uses lots of its wallet, oldest first.
- An opening paid from own cash uses lots of its wallet in the same way. What it could not take from lots is its new part. An opening paid from another wallet is all new and uses no lots.
- An opening never uses the lot of its own saving, which exists when a saving is closed on the day it started.
- Only lots returned 0 to 31 days before the event can be used.
- `newThisMonth` = new parts of savings started this month, minus what is left in lots of savings that also started this month (at most their own new part), never below 0.
- `returned` = lots at most 31 days old, newest first, together never more than the wallet's balance (never below 0). Leave out empty ones.

- [x] **Step 1: Write the failing tests** (`M = 1_000_000`, today `2026-12-20`, one wallet unless stated). Saving `a` runs from June unless stated:

| Test name | Input | `newThisMonth` | `returned` |
|---|---|---|---|
| `only the top-up of a renewal is new` | `a` 100M returned 103M on 10 Dec; `b` 123M from own cash on 12 Dec; balance 0 | 20M | none |
| `money from another wallet is new while returned money waits` | `a` as above; `b` 40M paid from other on 12 Dec; balance 103M | 40M | 103M |
| `a saving closed in its first month stops counting` | `a` 40M started 3 Dec, returned 40M on 15 Dec; balance 40M | 0 | 40M |
| `closing and saving again still counts once` | the same, then `b` 40M from own cash on 15 Dec; balance 0 | 40M | none |
| `paying the loan keeps the month's saving` | `a` 40M started 3 Dec, returned 15 Dec; payment 40M on 16 Dec; balance 0 | 40M | none |
| `a saving after the bill was paid is new` | `a` 120M returned 10 Dec; payment 120M on 15 Dec; `b` 40M own cash on 18 Dec | 40M | none |
| `never shows more than the wallet holds` | `a` 120M returned 10 Dec; balance 30M | 0 | 30M |
| `forgets returned money after 31 days` | `a` 120M returned 18 Nov; `b` 120M own cash on 20 Dec; balance 120M | 120M | none |
| `saving in another wallet does not use it` | `a` in wallet `v` returned 100M on 10 Dec; `b` in wallet `w` 100M own cash on 12 Dec; `v` holds 100M | 100M | 100M |
| `linking an older saving adds nothing to this month` | active `a` 100M started in October | 0 | none |

- [x] **Step 2: Coordinator runs** `npx nx run @cc/api-domain:test`. Expected: FAIL, export missing.
- [x] **Step 3: Implement**, using the date helpers in `@cc/core`.
- [x] **Step 4: Coordinator runs the tests.** Expected: PASS.
- [x] **Step 5: Commit** `feat(api-domain): work out new and returned loan savings`.

**Done when:** all rows pass; no other file changed except `index.ts`.

### Task 2: When a saving must end (Helium)

**Files:**
- Create: `libs/shared/loans/src/depositDeadline.ts` (export it from `src/index.ts`)
- Modify: `libs/shared/core/src/loanOverview.ts` (two types, below)
- Test: `libs/shared/loans/test/deposit-deadline.test.ts`

**Interfaces:**

```ts
// loanOverview.ts
export interface LoanReturnedSaving {
  depositId: string; walletId: string; walletName: string; amount: number; returnedOn: string;
}
// added to LoanOverview; old cached answers do not have it
returnedSavings?: LoanReturnedSaving[];

// depositDeadline.ts
export interface LoanDepositDeadlineInput {
  overview: Pick<LoanOverview, 'holdingsByWallet' | 'returnedSavings' | 'obligations'
    | 'outstandingPrincipal' | 'monthlyTarget' | 'freshContributions'>;
  today: string;
  startDate: string;
  walletId: string;
  /** Cash this saving takes from its own wallet; 0 when another wallet pays. */
  ownCashUsed: number;
  /** When editing, the saved version to leave out. */
  replacesDepositId?: string;
}
/** Date of the first yearly bill that needs this saving, or null when all are covered. */
export function loanDepositDeadline(input: LoanDepositDeadlineInput): string | null;
```

- [x] **Step 1: Write the failing tests** (today `2026-12-26`, one annual bill of 100M principal due `2027-06-20`, outstanding 500M):
  - `an uncovered bill is the deadline`: nothing saved → `'2027-06-20'`.
  - `another saving already covers the bill`: 100M ending `2027-03-01` → `null`.
  - `an edited saving does not cover its own bill`: the same with `replacesDepositId` set to it → `'2027-06-20'`.
  - `returned money covers the bill`: 100M returned → `null` with `ownCashUsed: 0`; `'2027-06-20'` with `ownCashUsed: 100M` in the same wallet; `null` with `ownCashUsed: 100M` in another wallet.
  - `no yearly bills means no deadline` → `null`.
- [x] **Step 2: Coordinator runs** `npx nx run @cc/core-loans:test`. Expected: FAIL, export missing.
- [x] **Step 3: Implement.** Follow `maturityWindow` in `libs/web/loans/src/components/DepositReservation.tsx`. Holdings are those with `availableNow` or `availableOn`, without `replacesDepositId`, plus returned savings with `availableOn: returnedOn`. Take `ownCashUsed` out of the wallet's returned savings first. Call `planReadiness` and return `latestMaturity`.
- [x] **Step 4: Coordinator runs the tests.** Expected: PASS.
- [x] **Step 5: Commit** `feat(core-loans): find when a saving ends too late`.

**Done when:** all cases pass and only the three source files changed.

### Task 3: The column and the loan's savings (Codex)

**Depends on decision 1.** Three commits: the column, the loan figures, settling.

**Files:**
- Create: `apps/api/migrations/0059_deposit_loan.sql`, `apps/api/src/personal/loanSavings.ts`
- Modify: `libs/api/db/src/schema.ts`, `apps/api/src/personal/loanReadiness.ts`, `apps/api/src/personal/loanSettings.ts`
- Test: `apps/api/test/schema-deposit-loan.test.ts`, `apps/api/test/loan-linked-savings.test.ts`

**Interfaces:**
- Consumes: `loanSavings` (Task 1), `LoanReturnedSaving` (Task 2), `loadCachedWalletsSummary` from `./wallets`.
- Produces:

```ts
// schema.ts: personalTermDeposits.loanId (nullable)

// loanSavings.ts: null when no saving, active or ended, is linked to the loan
export async function loadLinkedSavings(db: Db, userId: string, loanId: string, today: string):
  Promise<(Awaited<ReturnType<typeof loadReservationOverview>> & { returnedSavings: LoanReturnedSaving[] }) | null>;

// loanReadiness.ts: linked savings when there are any, otherwise the reservation with returnedSavings: []
export async function loadLoanSavings(db: Db, userId: string,
  loan: { loanId: string; reservationId: string | null }, today: string, pastDeadlines: readonly string[]):
  Promise<Awaited<ReturnType<typeof loadReservationOverview>> & { returnedSavings: LoanReturnedSaving[] }>;
```

- [x] **Step 1: Write the schema test:** `old savings have no loan`; `deleting the loan keeps the saving and clears the link`; `an unknown loan is refused` (`/FOREIGN KEY/`).
- [x] **Step 2: Write the migration** and add the column to the drizzle table. The owner check is in the server, because SQLite cannot add a two-column foreign key to an existing table.

```sql
-- The loan a term deposit saves for.
ALTER TABLE `personal_term_deposits` ADD COLUMN `loan_id` text REFERENCES `personal_contract_loans`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX `personal_term_deposits_loan_idx` ON `personal_term_deposits` (`user_id`,`loan_id`) WHERE `loan_id` IS NOT NULL;
```

- [x] **Step 3: Run** the schema test, `migration-guard`, `schema-term-deposits` and the purge tests; commit `feat(db): let a term deposit save for a loan`.
- [x] **Step 4: Write the failing loan tests** through the API with fake time `2026-12-20`, as in `loan-readiness.test.ts`. Set `loan_id` with SQL. Monthly target 40M.
  - `counts active savings in every wallet`: 60M and 40M in two wallets → `totalReserved` 100M, two `holdingsByWallet` rows, `earnedInterest` 0. Cash in those wallets is not counted.
  - `linking changes no debt`: `outstandingPrincipal` and the payment count stay the same.
  - `a saving that ends before the bill keeps it covered`: 120M ends 10 June, bill of 120M on 20 June, time set to 11 June after running the job → `totalReserved` 0, `returnedSavings` has one row, the bill's `covered` is 120M.
  - `spending the returned money uncovers the bill`: the wallet holds nothing else; transfer 100M out → `covered` 20M plus the interest still there.
  - `paying the bill clears the returned money`: a linked 120M payment → what is left is only the interest.
  - `a saving waiting for the job still covers today's bill`: end date yesterday, still active → covered.
  - `counts only new savings this month`: one case through the API, with the renewal from Task 1 → 20M.
  - `a loan without linked savings still reads its reservation`: same figures as before, `returnedSavings` empty.
  - `settling unlinks active savings only`: the active saving loses `loan_id`, the ended one keeps it, both keep amount, dates and status.
- [x] **Step 5: Implement `loadLinkedSavings`.**
  - Read the loan's savings with the interest actually credited (`interest_tx_id`) and whether a linked move paid for it (`parent_tx_id = deposit_tx_id AND type = 'transfer_out'`, as `GET /deposits` does). `returned.date` is the principal transaction's date.
  - Payments are `personal_loan_payment_allocations` of this loan joined to their transaction for wallet and amount.
  - Load wallet balances only when some saving ended in the last 31 days.
  - Active saving: readiness holding `{ amount, availableOn: endDate }`, also when the end date has passed. Display rows keep today's shape.
  - Returned saving: readiness holding `{ amount, availableOn: returnedOn }`, not in `holdingsByWallet` or `totalReserved`.
  - Read `personalSyncState.version` last and return it as `version`, so the retry in `loadOverview` catches a write in between.
- [x] **Step 6: Use `loadLoanSavings`** in `loadOverview` and in the settle route's surplus comparison. Add the unlink statement to the settle batch. Releasing or keeping the reservation stays as it is.
- [x] **Step 7: Run** the new tests plus `loan-readiness`, `loan-settings` and `term-deposit-job`, all unmodified. Expected: PASS.
- [x] **Step 8: Commit** `feat(api): work out loan savings from linked deposits` and `feat(api): unlink savings when a loan is settled`.

**Done when:** new and old loan tests pass, and a loan without linked savings answers as before.

### Task 4: Choose the loan through the API (Neon)

**Needs `feat/deposit-note-tags` merged.**

**Files:**
- Modify: `apps/api/src/personal/termDeposits.ts`, `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/deposit-loan-link.test.ts`

**Interfaces:**
- Produces: `TermDepositInput.loanId?: string | null` (in a patch, `null` unlinks and leaving it out keeps the link) and `TermDepositView.loanId?: string | null`, always sent by the server.

- [x] **Step 1: Write the failing tests:** `opens a saving for a loan and returns it`; `links, changes and unlinks an active saving`; `an edit without loanId keeps the link`; `refuses a settled loan` 422 and `refuses someone else's loan` 404, both leaving no saving behind; `an ended saving cannot change its loan` 409; `a saving entered after it ended keeps its loan`; `closing early keeps the link as history`; `the same request sent twice opens one saving`; `a request without loanId keeps its old fingerprint` (insert a receipt made without the field, as `personal-deposit-tags.test.ts` treats tags).
- [x] **Step 2: Coordinator runs** the file. Expected: FAIL.
- [x] **Step 3: Implement.** Parse `loanId` with the existing `optionalId` rules, before the reservation fields, and keep it `undefined` when not sent. When a non-null loan is new or changed, check it with `requireActiveLoan(requireLoanHistory(await loadLoanHistory(…)))` inside `prepare`. Store it in the row and in the `PATCH` update, and return it from every `toDepositView` call. Do not touch loan revisions, payments or activity text.
- [x] **Step 4: Coordinator runs** the new test plus `personal-term-deposits`, `personal-linked-deposits`, `personal-deposit-tags`, `reservation-deposits`. Expected: PASS.
- [x] **Step 5: Commit** `feat(api): link a term deposit to a loan`.

**Done when:** all cases pass and no loan payment row is ever written.

### Task 5: Loan row for a saving, and all PR 1 copy (Helium)

**Files:**
- Create: `libs/web/loans/src/components/DepositLoanRow.tsx` (export it in `package.json`)
- Modify: `libs/web/loans/src/copy/en.ts`, `libs/web/loans/src/copy/vi.ts`
- Test: `libs/web/loans/src/components/__tests__/deposit-loan-row.test.tsx`

**Interfaces:**
- Consumes: `loanDepositDeadline` (Task 2), `useLoans`, `useLoanReadiness`.
- Produces:

```ts
export function DepositLoanRow(props: {
  value: string | null;
  onChange(loanId: string | null): void;
  walletId: string;
  startDate: string;
  endDate: string | null;
  ownCashUsed: number;
  replacesDepositId?: string;
}): JSX.Element | null;
```

- [x] **Step 1: Write the failing tests:** `shows nothing when there is no active loan and no value`; `one loan is chosen with one tap`; `several loans open a picker without settled ones`; `the remove button clears it`; `warns when the saving ends after an uncovered bill` (text contains `20/06/2027`); `no warning for an ended saving, or while the loan is loading or fails to load`.
- [x] **Step 2: Build it** in a `rounded-xl bg-card` block. Follow the closed and chosen rows of `EntryLoanRow` (house icon, name, remove button), without its payment fields. The picker is `Sheet` with `ChoiceGroup`. Test IDs: `deposit-loan-row`, `deposit-loan-option-<id>`, `deposit-loan-remove`, `deposit-loan-warning`. The warning is `<p role="status">` with the classes of the one in `DepositReservation.tsx`; dates use `formatDayMonthYear`. Show `depositLoan.hint` under a chosen loan.
- [x] **Step 3: Add this copy exactly.**

| Key | en | vi |
|---|---|---|
| `depositLoan.label` | Save for a loan | Để dành cho khoản vay |
| `depositLoan.none` | None | Không |
| `depositLoan.pick` | Which loan is this saving for? | Tiết kiệm cho khoản vay nào? |
| `depositLoan.remove` | Stop saving for {name} | Bỏ liên kết với {name} |
| `depositLoan.hint` | Counts toward this loan until the saving ends. Then the money goes back to the wallet. | Được tính cho khoản vay này đến khi đáo hạn. Sau đó tiền về ví. |
| `depositLoan.endsAfterBill` | This saving ends after the loan payment due {date}, which needs this money. You can still save it. | Khoản gửi kết thúc sau kỳ trả nợ ngày {date}, kỳ này cần số tiền đó. Bạn vẫn có thể lưu. |
| `depositLoan.stopsCounting` | It will no longer count as saved for {name}. | Khoản này sẽ không còn tính là tiền để dành cho {name}. |
| `loanSavings.title` | Savings for this loan | Tiết kiệm cho khoản vay này |
| `loanSavings.savedSoFar` | Saved so far | Đã để dành |
| `loanSavings.empty` | No savings yet. Choose this loan when you add a saving. | Chưa có khoản nào. Hãy chọn khoản vay này khi gửi tiết kiệm. |
| `loanSavings.monthRule` | Counts savings started this month. Money saved again after an earlier saving ended is left out. | Tính các khoản gửi mới trong tháng. Không tính tiền gửi lại từ khoản đã đáo hạn. |
| `loanSavings.returned` | {amount} came back to {wallet} on {date}. It is ready for the next payment. | {amount} đã về ví {wallet} ngày {date}, sẵn sàng cho kỳ trả tới. |
| `loanSavings.saveAgain` | Save again | Gửi lại |

- [x] **Step 4: Coordinator runs** the web-loans tests and typecheck. Expected: PASS.
- [x] **Step 5: Commit** `feat(loans): choose a loan for a term deposit`.

**Done when:** the row works alone at 375px width and both languages have the same keys.

### Task 6: Put the row on the saving form, sheet and list (Neon)

**Needs `feat/deposit-note-tags` merged.** Two commits: the form, then the sheet and list.

**Files:**
- Modify: `libs/web/screens/src/screens/EntryPage.tsx`, `libs/web/loans/src/components/DepositSheet.tsx`, `libs/web/loans/src/components/DepositList.tsx`, `libs/web/screens/src/screens/WalletScreen.tsx`
- Test: `libs/web/screens/src/screens/__tests__/entry-deposit-loan.test.tsx`, `libs/web/loans/src/components/__tests__/deposit-sheet-loan.test.tsx`

- [x] **Step 1: Write the failing tests:**
  - Form: `sends the chosen loan`; `sends no loanId when none is chosen`; `shows the loan row instead of Reserve for`; `keeps the old card when the address has a reservation` (the wallet's Reinvest shortcut); `changing to a wallet that is not a saving wallet drops the loan`; `the loan payment tab is unchanged`.
  - Sheet: `shows the loan's name and links to it`; `edits the loan and sends it only when changed`; `sends null when removed`; `an ended saving shows the loan but cannot change it`; `closing early or deleting says it stops counting`; `the old reserve button shows only for a saving that still has a purpose`.
  - List: `shows the loan's name as a pill`.
- [x] **Step 2: Form.** Keep the choice in its own state, separate from `payingLoan` and `useEntryLoan`, which mean "pay a loan". Read a starting value from the `saveFor` address parameter, never from `loanId`. Render `DepositLoanRow` where `DepositReservation` is; keep `DepositReservation` only when the address has `reservation`. `ownCashUsed = depositHasEverydayPayer ? 0 : depositAmount`.
- [x] **Step 3: Sheet and list.** Loan row in edit mode with `replacesDepositId={deposit.id}`. `ownCashUsed` is 0 when another wallet pays, `Math.max(0, amount - deposit.amount)` when own cash paid before and still does, and `amount` when own cash takes over. Find names in `useLoans()`; show nothing when the loan is not in the list. Add `depositLoan.stopsCounting` to the close and delete dialogs of an active linked saving.
- [x] **Step 4: Coordinator runs** the web-loans and web-screens tests. Expected: new tests pass. Old tests that look for the "Reserve for" picker on a new deposit may fail; list them for Task 9.
- [x] **Step 5: Commit** `feat(entries): save for a loan` and `feat(deposits): show and change a saving's loan`.

**Done when:** a saving can be opened, linked, changed and unlinked at 375px width.

### Task 7: Loan page (Neon)

**Depends on decision 1** (the "came back" line).

**Files:**
- Modify: `libs/web/loans/src/components/LoanReadinessCards.tsx`, `libs/web/loans/src/screens/LoanScreen.tsx`
- Test: `libs/web/loans/src/components/__tests__/loan-savings-card.test.tsx`

**Interfaces:** `LoanReadinessCards` gains `linked: boolean`. In PR 1 it is true when `reservationId` is `null`, or when a deposit in `useDeposits(undefined, { status: 'all' })` has this loan's ID.

- [x] **Step 1: Write the failing tests:** `lists linked savings per wallet with end dates`; `says money came back and is ready`, once per returned saving; `shows no such line when nothing came back or the field is missing`; `explains saved this month`; `shows loanSavings.empty when nothing is linked`; `a loan that still uses its reservation looks as before`.
- [x] **Step 2: Implement.** When `linked`: section title `loanSavings.title`, total `loanSavings.savedSoFar`, no "earnings" line, `loanSavings.monthRule` under "Saved this month" as `text-xs text-muted-foreground`, and the returned lines (test ID `loan-returned-<depositId>`) directly under the yearly bill's coverage.
- [x] **Step 3: Coordinator runs** the web-loans tests. Expected: PASS with no existing test changed.
- [x] **Step 4: Commit** `feat(loans): show linked savings on the loan page`.

**Done when:** the page reads correctly at 375px in both languages.

### Task 8: Save again (Helium)

**Depends on decision 2.** Leave the task out if the answer is no; nothing else needs it.

**Files:**
- Modify: `libs/web/loans/src/components/DepositSheet.tsx`, `libs/web/loans/src/components/LoanReadinessCards.tsx`, `libs/web/screens/src/screens/EntryPage.tsx`
- Test: `libs/web/screens/src/screens/__tests__/entry-save-again.test.tsx`

- [x] **Step 1: Write the failing tests:** `an ended saving offers Save again` and an active one does not; `fills in amount, rate, term and loan`; `never fills in more than the wallet holds`; `starts today with the same number of months, or days`; `leaves out a settled loan`; `an unknown saving opens an empty form`; `changes nothing until Save is tapped`.
- [x] **Step 2: Implement.** A secondary `Button` in the sheet of an ended saving, and beside each returned line on the loan page. It opens `/entries/new?type=expense&wallet=<walletId>&saveAgain=<depositId>`. The form loads that saving once through `useDeposits(walletId, { status: 'all' })` and fills the fields, using `returnAmount`; do not overwrite anything the user has already changed.
- [x] **Step 3: Coordinator runs** the web-loans and web-screens tests. Expected: PASS.
- [x] **Step 4: Commit** `feat(deposits): save an ended deposit again`.

**Done when:** a renewal takes two taps and keeps its loan.

### Task 9: Seed, old tests, end-to-end and test note (Codex)

**Known after Task 6:** three old tests fail as expected: `wallet-reservation.test.tsx` (`selects House loan below the amount…`, `assigns an existing locked deposit…`) and `entry-deposit-cash-wallet.test.tsx` (`2,000,000 free plus 10,000,000 reserved…`).

**Files:**
- Modify: `scripts/seed-local.mjs` (one active and one recently ended saving linked to the active manual loan), `scripts/seed-local-manual-loan.test.mjs`, the old web tests listed by Task 6
- Create: `e2e/loan-savings.spec.ts`, `docs/manual-testing/loan-savings.md`

- [x] **Step 1: Seed** the two savings and assert the links in the seed test.
- [x] **Step 2: Update the old tests** listed by Task 6 to the loan row. List each changed case in the report.
- [x] **Step 3: Write the end-to-end test** `save for a loan, get the warning, close early, save again`, at 375×812. Assert the saved total, that the debt did not change, `deposit-loan-warning`, that saving still works, the returned line after closing, and the loan being filled in again.
- [x] **Step 4: Run** `npm run e2e -- e2e/loan-savings.spec.ts e2e/loans.spec.ts`, `node --test scripts/*.test.mjs`, `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`. Expected: PASS.
- [x] **Step 5: Write the test note** (at most 15 checkboxes) in the style of `saving-goal-payday.md`.
- [x] **Step 6: Commit** `test: cover savings linked to a loan`.

**Done when:** all commands pass. Then the coordinator runs the impeccable critique and audit and fixes findings before PR 2 is stacked on top.

---

## Gate before PR 1 and PR 2: read-only count on the live database

The owner or coordinator runs this before merging PR 1 and again just before merging PR 2. It returns counts only. It needs `D1_DATABASE_ID` in the shell (`docs/setup.md` 4.3); never paste the ID or the config into a report.

```bash
cd apps/api && node scripts/write-deploy-config.mjs && npx wrangler d1 execute fsl --remote --config wrangler.deploy.jsonc --command "
SELECT
 (SELECT count(*) FROM personal_reservations) AS purposes,
 (SELECT count(*) FROM personal_reservations r WHERE r.archived_at IS NULL AND NOT EXISTS
   (SELECT 1 FROM personal_loan_settings s WHERE s.reservation_id = r.id)) AS standalone_purposes,
 (SELECT count(*) FROM personal_reservation_holdings) AS holdings,
 (SELECT count(*) FROM personal_reservation_movements) AS movements,
 (SELECT count(DISTINCT user_id) FROM personal_reservation_holdings) AS people_with_holdings,
 (SELECT count(*) FROM personal_reservation_holdings WHERE kind = 'deposit' AND reservation_id IS NOT NULL AND released_at IS NULL) AS reserved_deposits"
```

- **`holdings` and `movements` are 0:** continue. `purposes` above 0 is normal, because every new loan creates one.
- **Either is above 0:** stop and tell the owner the counts. With decision 5 as recommended, release PR 1 and PR 2 together. Reserved savings for a loan are linked by the migration; reserved cash becomes free.
- **After PR 2 is live**, run it again: the first six numbers must be 0. If not, someone reserved money during the deploy. Nothing is blocked, but deleting that one entry could fail. The coordinator asks the owner before running the statements of `0060` again, without its `CREATE TABLE`.

---

## PR 2: Remove Reserve for

**Rule for Tasks 10–13:** for a user with no reservation rows, behaviour does not change, except the paying wallet's cash check in Task 12. Where such a user gets a version guard today, keep one; where they do not, add none. Tests that do not mention reservations must pass without edits.

### Task 10: Move the guards out of `reservations.ts` (Codex)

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

- [x] **Step 1: Write the tests:** `a write after the version was read rolls everything back with 409`; `the same request ID returns the saved result once`; `the same request ID with other data is refused with 409`. Default conflict text: `Your data changed. Refresh and try again.`
- [x] **Step 2: Move the functions** with their bodies unchanged, rename the callers, and leave no old names behind.
- [x] **Step 3: Run** `npm test -w @cc/api` and typecheck. Expected: PASS with no existing test edited, unless it asserts the old conflict text.
- [x] **Step 4: Commit** `refactor(api): give version guards their own file`.

**Done when:** `git grep -E "commitReservationAwareWrite|reservationWriteVersion|commitWithReservationReceipt"` finds nothing.

### Task 11: Entries stop checking reservations (Codex)

**Files, one commit per part:**
- **Part a:** `entryWrite.ts`, `entryDelete.ts`, `recurringApply.ts`, `importUndo.ts`
- **Part b:** `entries.ts`, `loanExpense.ts`, `contractLoanPayments.ts`
- **Part c:** `inbox.ts`, `groupLinks.ts`
- Test: create `apps/api/test/entries-without-reservations.test.ts`. Edit `loan-expense-links`, `personal-linked-trades`, `personal-linked-trades-edit`, `personal-inbox-linked`, `personal-sync-guard`. Delete `reservation-cash`, `reservation-indirect-debits` and `reservation-sync` after moving any case that is not about reservations into the new file.

**Interfaces:**
- Consumes: `writeGuards.ts` (Task 10).
- Produces: `prepareEntryWrite` options without `reservations` and `loanReservationPayment`; `WalletInfo` without `hasReservationMovements`; `prepareLoanExpenseChange` without `funding`; `loanExpenseFunding` deleted.

- [x] **Step 1: Write the failing tests.** Insert a purpose, a cash holding and a 40M contribution with SQL into a wallet holding 50M:
  - `spending past the old reserved amount works`: a 45M expense, a 45M transfer and a 45M buy (each in its own case) → 201.
  - `old reservation fields are ignored`: an expense with `reservationReleases`, a transfer with `reservationTransfers`, and a loan payment with `reservedAmount` → success, and no new movement row.
  - `two edits from the same version`: the second is refused with 409 and the balance matches the first.
  - `a retry sent before the update still matches`: insert a receipt whose fingerprint is `sha256Hex(JSON.stringify(['entry','create',input,{}]))`; the same request returns the stored result.
- [x] **Step 2: Remove the code.**
  - Creates that use the untracked path today keep `v` as the row version, with no guard.
  - Creates that always prepared cash today (trades with a paying wallet, inbox confirmations that spend VND, balance-check expenses) keep `requireWriteVersion`, with the version read before the rows.
  - Entry edits, inbox wallet moves and entry restores keep `requireWriteVersion`. Keep `prepareLoanExpenseSnapshot` where it runs today.
  - Deletes always use `recordDeletions`.
  - Remove `EntryReservationBatch` from recurring and import undo, with its share of the statement budget.
  - Receipt fingerprints keep the constant `{}` where the parsed reservations were. For every other fingerprint, a request without reservation fields must produce the same string as before.
  - Old undo snapshots that contain `funding` must still load; ignore that part.
- [x] **Step 3: Run** `npm test -w @cc/api` and typecheck after each part. Expected: PASS.
- [x] **Step 4: Commit** `refactor(api): stop checking reservations when saving entries` (parts a, b, c).

**Done when:** none of the nine source files contains "reserv", apart from the ignored-field note and the word "preserve".

### Task 12: Deposits stop using reservations (Codex)

**Files:**
- Modify: `apps/api/src/personal/termDeposits.ts`, `apps/api/src/personal/termDepositJob.ts`
- Delete: `apps/api/src/personal/depositReservations.ts`
- Test: create `apps/api/test/deposits-without-reservations.test.ts`; edit `personal-linked-deposits.test.ts`; delete `reservation-deposits.test.ts` after moving its cases that are not about reservations

**Interfaces:**
- Produces: `maturityStmts(db, userId, d, now)` without the `reservations` argument.

- [x] **Step 1: Write the failing tests:**
  - `an old app can still open a deposit with a purpose and lots`: `reservationId` and `fundingLots` sent → 201, no movement row.
  - `a deposit larger than the paying wallet's balance is refused`: 422 `depositExceedsBalance`, for its own cash and for `cashWalletId`.
  - `money assigned from a group counts as the paying wallet's cash` → 201.
  - `a deposit reserved in the past still matures, closes early and can be edited` → success for each.
  - `two closes at once return the money once`: the second is refused with 409.
  - `interest of an ended deposit can be edited like other income` → 200.
- [x] **Step 2: Remove the code.** Read `personalWriteVersion` before loading the deposit in open, edit, close, delete and the job, and put `requireWriteVersion` where `reservations.guard` was. Replace `availableCash(id)` with `walletBalanceToday(db, userId, id)` and keep the add-back of the current amount for an unchanged payer. Drop `checkCash`. Keep the note, tags and dates from the two merged branches untouched. In fingerprints, `requestId` stays the last key.
- [x] **Step 3: Lower `MATURITY_READ_COST`** to the real number of reads and state the count in its comment.
- [x] **Step 4: Run** the deposit, linked-deposit and job tests, then the whole API suite. Expected: PASS.
- [x] **Step 5: Commit** `refactor(api): run bank deposits without reservations`.

**Done when:** `depositReservations.ts` is gone and all deposit tests pass.

### Task 13: Loans, wallets and answers for old apps (Codex)

**Files, two commits:**
- **Part a:** `loanReadiness.ts`, `loanSettings.ts`, `loanObligations.ts`, `contractLoans.ts` (`reservationId: null`), `loanMigration.ts`, and `libs/shared/core/src/loanObligations.ts` (type `reservationId: string | null`)
- **Part b:** create `retiredReservations.ts`; modify `routes.ts`, `wallets.ts`; delete `reservations.ts`, `libs/api/domain/src/reservations.ts` (and its export) and `libs/api/domain/test/reservation-ledger.test.ts`
- Test: create `apps/api/test/retired-reservations.test.ts`; edit `loan-settings`, `loan-readiness`, `loan-obligations`, `loan-migration`

**Interfaces:**
- Produces:
  - `loadLinkedSavings` (Task 3) always returns a result (zeros when nothing is linked); `loadLoanSavings` and `loadReservationOverview` are deleted.
  - Settle input: `requestId`, `revision`, `confirmSettlement`, `cancelFutureDues`. `surplus`, `expectedSurplus` and `surplusSnapshotVersion` are optional and ignored.
  - `retiredReservationRoutes(): Hono<AppBindings>`.

- [x] **Step 1: Write the failing tests:**
  - `an old app sees nothing reserved`: `GET /me/personal/reservations` → `{ reservations: [], lots: [], wallets: [...] }`, each wallet with `reservedMinor` 0, `availableMinor` equal to `liquidMinor` (the wallet's balance) and its real `lockedMinor`.
  - `an old app gets a clear answer when it reserves`: `POST /reservations` and `POST /reservations/:id/movements` → 409 `CONFLICT`, message `Reserving money was removed. Refresh the app.`
  - `settles without a surplus choice`, `settles with the old fields and a wrong total`, and `settling unlinks active savings and leaves balances alone`.
  - `a new loan creates no purpose`: `personal_reservations` is empty and `loan.reservationId` is `null`.
  - `a loan with no linked saving shows zero saved` and still lists its bills.
  - `the readiness answer keeps the old field names`: contains `totalReserved`, `freshContributions`, `earnedInterest: 0`, `reservationId: null`, `holdingsByWallet` and a safe-integer `surplusSnapshotVersion`.
- [x] **Step 2: Remove the code.** Delete `depositReservations.ts` too: Task 12 kept it because `loanSettings.ts` still used it. Settle keeps its fingerprint array, with `?? null` for missing old fields. Drop the version snapshot there; the loan revision check stays. Stop sending the review reason `confirm-reservations`, but keep its type until PR 3. In `wallets.ts` remove `reservationTotals`, the holdings check on delete and `prepareWalletReservationUpdate`; keep `commitGuardedWrite` with a version guard when the starting amount or currency changes.
- [x] **Step 3: Remove `reservationId`** from `personalLoanSettings` in `schema.ts`, so PR 3 can drop the column while this version is still running. Keep the three reservation tables in the schema for the purge.
- [x] **Step 4: Run** the whole API suite and typecheck. Expected: PASS.
- [x] **Step 5: Commit** `refactor(api): settle and show loans without reservations` and `refactor(api): retire the reservation routes`.

**Done when:** in `apps/api/src`, only `retiredReservations.ts`, `purgeLoanLedger.ts`, ignored-field notes and the old wire names mention reservations.

### Task 14: Entry form without reservations (Neon)

**Files:**
- Modify: `libs/web/screens/src/screens/EntryPage.tsx`, `libs/web/loans/src/components/EntryLoanRow.tsx`
- Test: `libs/web/screens/src/screens/__tests__/entry-no-reservation.test.tsx`

Two commits: the deposit and cash part, then the save and loan part.

**Interfaces:**
- Produces: `useEntryLoan` without `reservationLots`, `funding`, `fundingReturns`, `unlinkReleases` and `reservedAmount`; `EntryLoanRow` without `reservationNames`.

- [x] **Step 1: Write the failing tests:** `a new deposit has no purpose picker and sends no reservation fields`; `an expense or transfer saves in one tap` and never requests `/reservations`; `a deposit larger than the balance shows deposit.onlyHave`; `a buy larger than the payer's cash shows the shortfall and can still be saved`; `a yearly loan payment has no reserved cash field`; `undoing a loan expense sends no reservation fields`.
- [x] **Step 2: Remove from `EntryPage`:** `useReservations`; the `reservation` URL parameter; purpose, lots, funding, carry and review state; the 409 funding branch in `handleSave`; `EntryReservationReview`; `DepositReservation`; the renewal card; `tradeCashBlocked`. Cash is always `wallet.balance`. Keep the shortfall hint, the paying-wallet picker, `DepositLoanRow`, "Save again", request IDs and safe retries.
- [x] **Step 3: Remove from `EntryLoanRow`** the reserved-cash input and prior funding lines. Keep the principal, interest and fee split and the loan re-check steps.
- [x] **Step 4: Coordinator runs** the web-screens tests. New tests pass; failures only in tests listed in Task 17.
- [x] **Step 5: Commit** `refactor(entries): remove reserved money from the entry form`.

**Done when:** a search for "reserv" in both files finds only "preserve".

### Task 15: Wallet and deposit screens without reservations (Helium)

**Files:**
- Modify: `libs/web/screens/src/screens/WalletScreen.tsx`, `libs/web/loans/src/components/DepositSheet.tsx`, `libs/web/loans/src/components/DepositList.tsx`
- Test: `libs/web/screens/src/screens/__tests__/wallet-no-reservation.test.tsx`

- [x] **Step 1: Write the failing tests:** `a VND saving wallet with a deposit shows the locked line` and no reserve button; `an everyday wallet shows neither`; `the deposit sheet has no purpose row or assign button`; `the deposit list has no purpose pill`; `editing a deposit limits the amount by the wallet balance`.
- [x] **Step 2: Remove** `useReservations`, `WalletReservations`, the `purposes` prop, `reservationName`, the "assign" modal and its mutation. Always render `<DepositLockedLine total={lockedTotal} />`. In `DepositSheet`, available cash is `wallet.balance` for any payer and `walletBalance` for its own cash.
- [x] **Step 3: Coordinator runs** the tests as in Task 14.
- [x] **Step 4: Commit** `refactor(wallets): remove reserved money from wallets and deposits`.

**Done when:** the three files no longer mention reservations.

### Task 16: Loan page without reservations (Neon)

**Files:**
- Modify: `libs/web/loans/src/components/LoanReadinessCards.tsx`, `libs/web/loans/src/components/ManualLoanSheets.tsx`, `libs/web/loans/src/screens/LoanScreen.tsx`, `libs/web/loans/src/components/LoanMigrationReview.tsx`, `libs/web/loans/src/copy/en.ts`, `libs/web/loans/src/copy/vi.ts`
- Modify (type only): `SettleManualLoanInput` in `libs/web/data-access/src/contractLoans.ts`
- Test: `libs/web/loans/src/screens/__tests__/loan-settle-simple.test.tsx`

- [x] **Step 1: Write the failing tests:** `settling asks only for confirmation` and sends no surplus fields; `says running savings will be unlinked` only when there are active linked savings; `a loan with no linked saving shows loanSavings.empty`; `a settled loan hides the savings card`; `an old review reason is skipped` (`confirm-reservations` draws nothing).
- [x] **Step 2: Implement.** `LoanReadinessCards` always uses the linked wording from Task 7; remove its `linked` prop and the "earnings" line. `LoanSettlementSheet` loses `reserved` and `surplusSnapshotVersion`, and uses `String(revision)` as its snapshot.
- [x] **Step 3: Set this copy.**

| Key | en | vi |
|---|---|---|
| `loanSavings.settleUnlinks` | Savings still running will be unlinked from this loan. They keep running as usual. | Các khoản đang gửi sẽ được gỡ khỏi khoản vay này và vẫn gửi như bình thường. |
| `loanManual.review` | Review the opening balance, monthly target and future dues. | Kiểm tra dư nợ ban đầu, mục tiêu tháng và các kỳ trả sắp tới. |

- [x] **Step 4: Coordinator runs** the web-loans tests as in Task 14.
- [x] **Step 5: Commit** `refactor(loans): settle and show loans with linked savings only`.

**Done when:** no reservation wording is visible on the loan page, in settlement or in review.

### Task 17: Delete leftovers and update web tests (Codex)

**Files (plain deletions, more than three files):**
- Delete from `libs/web/loans/src`: `components/DepositReservation.tsx` and its test, `components/ReservationPicker.tsx`, `components/ReservationFunding.tsx`, `components/WalletReservations.tsx`, `components/EntryReservationReview.tsx`, `data/reservations.ts`, `data/__tests__/reservation-sync.test.tsx`
- Delete from `libs/web/screens/src/screens/__tests__`: `wallet-reservation.test.tsx`, `entry-funding-recovery.test.tsx`
- Delete: `reservationCommands.ts`, `reservationTypes.ts` and their exports in `libs/shared/loans/src`; `reservations.ts`, `reservationCommands.ts`, `reservationTypes.ts` and their exports in `libs/shared/core/src`
- Modify: `libs/web/loans/package.json`, `libs/web/loans/src/data/termDeposits.ts` (drop `renewalFunding`), `DepositFields.tsx` (one copy key), `libs/web/data-access/src/{financialKeys,financialQueries,personalMoney,contractLoans}.ts`, `libs/shared/core/src/{api-types,loanExpense}.ts`, copy in `web-loans`, `web-screens`, `web-i18n`
- Edit tests: `entry-cash-wallet`, `entry-deposit-cash-wallet`, `entry-deposit-loan`, `entry-saving-loan-payment`, `loan-disburse`, `loan-expense-picker`, `loan-form-v4`, `loan-opening-money`, `loanRegressionFixtures`, `tx-detail-linked`, `wallet-add-button`, `deposit-sheet-cash-wallet`, `deposit-sheet-loan`, `term-deposits-hooks`, `loan-edit-terms`, `loan-manual`, `personal-money-invalidation`, `txCopy-hooks`, `copy-rows-fx`

- [x] **Step 1: Before deleting a test file, move** each case that is not about reservations (safe retry of a deposit, refresh after reconnecting, paying wallet choice) to the nearest remaining test. List every deleted case in the report in one line each.
- [x] **Step 2: Rename** `reservation.projection` to `deposit.projection`, with the same text in both languages. Then delete every `reservation.*` key, `personalEntry.cashWalletReservedBlocked`, and the unused `loanManual.*` and `loanExpense.*` reservation keys, after a search shows no use.
- [x] **Step 3: Delete the files and types.** Keep the wire fields on `LoanOverview` that the server still sends. Move any type `retiredReservations.ts` needs into that file.
- [x] **Step 4: Run** `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint` and `npm run build -w @cc/web`. Expected: PASS.
- [x] **Step 5: Commit** `refactor: delete reservation components, types and copy`.

**Done when:** `git grep -il reservation -- libs/web` finds nothing, and `libs/shared` keeps only the wire fields and the `confirm-reservations` type.

### Task 18: Link, release and archive old reservations (Codex)

**Depends on decision 5.**

**Files:**
- Create: `apps/api/migrations/0060_release_reservations.sql`
- Modify: `libs/api/db/src/schema.ts` (add `personalReservationArchive`), `apps/api/src/auth/purgeLoanLedger.ts`, `apps/api/test/setup.ts`
- Test: `apps/api/test/migration-0060.test.ts`

- [x] **Step 1: Write the failing test** in the style of `migration-0057.test.ts`. Drop the archive table, seed a purpose linked to a loan, a cash holding, a deposit holding, a contribution, a move from it (`origin_movement_id`) and a reversal, then run the file. Tests:
  - `links a saving reserved for a loan to that loan`; one that already has a loan keeps it; one reserved for a standalone purpose or a settled loan stays unlinked; an ended one is not touched.
  - `keeps a copy of every row`: archive count per `kind` equals the seeded counts, and `loan_link` holds the loan and purpose IDs.
  - `empties the old tables and frees the loan`: three counts are 0 and `reservation_id` is null.
  - `leaves balances, transactions and deposits alone`: the same rows before and after, apart from `loan_id`.
  - `an entry, deposit and wallet that were reserved can be deleted` through the API.
  - `works on empty tables`.
  - `deleting the account deletes the archive`.
- [x] **Step 2: Write the migration.**

```sql
-- A deposit reserved for a loan now saves for that loan.
UPDATE `personal_term_deposits` SET `loan_id` = (
  SELECT s.`loan_id` FROM `personal_reservation_holdings` h
  JOIN `personal_loan_settings` s ON s.`user_id` = h.`user_id` AND s.`reservation_id` = h.`reservation_id`
  JOIN `personal_contract_loans` l ON l.`user_id` = s.`user_id` AND l.`id` = s.`loan_id` AND l.`archived_at` IS NULL
  WHERE h.`user_id` = `personal_term_deposits`.`user_id` AND h.`deposit_id` = `personal_term_deposits`.`id`
    AND h.`released_at` IS NULL
) WHERE `status` = 'active' AND `loan_id` IS NULL;
--> statement-breakpoint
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

- [x] **Step 3: Run** the migration test, `loan-schema`, `migration-guard` and the purge tests. Expected: PASS.
- [x] **Step 4: Rehearse the way back.** On a scratch local database, apply `0060`, then run PR 1's server against it. Create a loan, an expense and a deposit, and settle a loan. Expected: all succeed. Record the result in the PR.
- [x] **Step 5: Commit** `feat(db): release and archive old reservations`.

**Done when:** all tests pass and the way back was tried, not assumed.

### Task 19: Seed, end-to-end, docs (Codex)

**Files:**
- Modify: `scripts/seed-local.mjs` (no reservation rows), `scripts/seed-local-manual-loan.test.mjs`, `e2e/loans.spec.ts`, `e2e/wallet-decides.spec.ts`, `e2e/wallets.spec.ts`, `docs/manual-testing/loan-savings.md`, and any mention found by `git grep -il "reservation" -- README.md DESIGN.md PRODUCT.md docs/navigation-map.md docs/manual-testing libs/web/ui/COMPONENTS.md`

- [ ] **Step 1: Replace** `reserve from Book plus and pay once` with `save for a loan and pay a yearly bill`: open a saving for the loan, let it end, save it again with a top-up, close it, pay the bill, check that "saved this month" counted only the top-up and did not drop, settle, and check that a running saving is unlinked. Keep every check in that test that is not about reservations. In `wallets.spec.ts` assert the locked deposits line. In `wallet-decides.spec.ts` drop the reserved amounts and keep the paying-wallet checks.
- [ ] **Step 2: Add an old-app case** to `e2e/loans.spec.ts`: post an expense with `reservationReleases` and a settlement with `surplus: 'keep'`; both succeed.
- [ ] **Step 3: Run** `npm test`, the full `npm run e2e`, `npm run typecheck -- --skip-nx-cache` and `npm run lint`. Expected: PASS.
- [ ] **Step 4: Commit** `test: cover loans and wallets without reservations`.

**Done when:** everything passes. Then the coordinator runs critique and audit, previews with the owner, runs the live count, merges, and runs the count again. Then redeploy the Mini App, to its testing slot first; the owner signs in for this.

---

## PR 3: Drop the old tables (later release)

### Task 20: Drop tables and old answers (Codex)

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

- **A lost version guard** would let two edits corrupt a balance. Task 10 moves the guards before anything is removed, and Tasks 11 and 12 test simultaneous edits.
- **A changed receipt fingerprint** could turn a safe retry into an error during the deploy. Task 11 pins it.
- **`EntryPage.tsx` is very large** and `feat/deposit-note-tags` changes it. Tasks 6 and 8 wait for that branch, and only one task at a time edits it.
- **Two loan choices on one form.** `loanId` in the address means paying a loan, `saveFor` means saving for one. Mixing them would record a payment that lowers the debt. Task 6 tests both.
- **The 31-day rule is derived, not stored.** Changing an old deposit or payment can change this month's figure. That is intended, and no money depends on it.
- **The old Mini App** keeps running until it is redeployed, so its answers stay until PR 3.
- **Hidden data loss in tests:** Task 17 lists every deleted test case for the coordinator to check.
