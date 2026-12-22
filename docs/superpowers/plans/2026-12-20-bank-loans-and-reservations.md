# Bank loans and savings reservations implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Bank Loan with manually scheduled loans, expense-linked repayments and reusable reservations across savings wallets.

**Architecture:** Keep existing loan IDs, wallet transactions and term deposits. Add dated obligations, payment allocations, balance anchors and a reservation movement ledger. Shared pure functions calculate balances and projections, while the API commits financial changes together and React renders the resulting state.

**Tech Stack:** Nx, npm workspaces, TypeScript, React, Hono, Drizzle, Cloudflare D1, Vitest and Playwright.

**Spec:** [Approved design](../specs/2026-12-20-bank-loans-and-reservations-design.md) at `04fff163`. Read both documents before execution.

## Global constraints

- Use VND for this release. Use local calendar dates and whole VND. Keep amounts within safe integer bounds.
- Preserve the Book’s + → savings wallet → Deposit path. Reserve for is optional and belongs below the amount.
- Only fresh contributions count. Do not automate payments, bank schedules, rate comparisons or splitting savings across services.
- A single expense debits one wallet once. Keep Event membership independent. Support Vietnamese and English on mobile.
- Owner-scoped reads and writes, atomic reversals and idempotent retries apply to every task. Never run migration rehearsals against live data.
- Ship one replacement. Keep legacy data for audit and rollback. No selectable legacy mode.

## Review focus

1. Two simultaneous reservations of the same cash must leave a nonnegative free balance (T3).
2. A renewed deposit combined with a fresh top-up must credit only the top-up, even across wallets (T2, T4).
3. A same-day maturity and two overlapping deadlines cannot consume the same principal twice (T6).
4. Editing an expense previously funded from another purpose cannot release funds twice (T8).
5. A backdated correction and a payment on its effective date cannot double-reduce principal (T7, T10).

---

## File map and execution order

Paths in tasks use these exact directory prefixes. A leading + denotes a new file. Test paths are relative to their npm workspace. Keep tests alongside the indicated package's existing fixtures.

| Prefix | Directory | Responsibility |
|---|---|---|
| DB | libs/api/db/src | D1 schema and personal write batches |
| C | libs/shared/core/src | Pure rules and shared contracts |
| A | apps/api/src/personal | Owner-authorized endpoints and financial writes |
| D | libs/web/data-access/src | Request hooks and cache refresh |
| W | libs/web/screens/src | Forms, detail screens and navigation |
| I | libs/web/i18n/src | English and Vietnamese text |

Run in order. T1–4 deliver reservations, T5–10 implement loans and migration, T11–15 connect the UI and switch over. Do not deploy intermediate commits. Keep new endpoints under `/me/personal` in the existing router. Export shared types through C/index.ts. Use I/en.ts and I/vi.ts for every new string.

For each test step, create the named Vitest case with the shown assertions. Bind result variables by exercising the listed interface using that test suite's existing fixtures. M means 1,000,000 VND in prose. For each commit stage just the listed files and their tests. Run commands from the repository root.

### Task 1. Store reservation and loan records

**Files** `+apps/api/migrations/0053_loan_reservations.sql`, `DB/schema.ts`, `C/api-types.ts`, `C/index.ts`. Test in `@cc/api/test/loan-schema.test.ts`.

**Interfaces** Existing personal IDs → Reservation, Movement, Obligation, PaymentAllocation, PrincipalAnchor and WriteReceipt row types.

- [ ] Add `reject duplicate assignments and cross-owner holdings` with these checks.

```ts
await expect(duplicate).rejects.toThrow()
await expect(foreignHolding).rejects.toThrow()
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-schema.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Add owner-scoped purposes, cash and deposit holdings, movements with lot origin and reversal reference, and a unique active assignment per deposit. Index owner, purpose and date.
- [ ] Add per-loan target and cutover metadata, dated dues with unique loan/type/date, payment parts with nullable transaction and due IDs, anchors and owner/request receipts. Use composite ownership constraints, nonnegative checks and restrictive deletes. Keep existing rows untouched.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-schema: store reservation and loan records`.

### Task 2. Track contribution origins

**Files** `+C/reservations.ts`, `C/index.ts`. Test in `@cc/core/test/reservation-ledger.test.ts`.

**Interfaces** T1 Movement → replayReservations(rows: Movement[], asOf: string): ReservationState and contributionForMonth(state: ReservationState, purposeId: string, month: string): number.

- [ ] Add `move December credit once and preserve earnings` with these checks.

```ts
expect([originalCredit, destinationCredit, renewalCredit, topUpCredit]).toEqual([0,10000000,0,2000000])
```

- [ ] Run `rtk npm test -w @cc/core -- test/reservation-ledger.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Replay in date and stable sequence order. Keep original date and kind for principal and earnings. Split lots deterministically, consuming released cash first and supporting explicit lot selection. Reject overdrafts and duplicate reversals.
- [ ] Test a 10M contribution, 600K earnings, partial transfer, release and reassignment, renewal and 2M top-up. Same-month undo removes credit, re-reserving restores it once, later moves and intended payments create no new credit.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `reservation-ledger: track contribution origins`.

### Task 3. Protect available cash

**Files** `+A/reservations.ts`, `A/routes.ts`, `A/wallets.ts`, `A/entries.ts`, `A/entryWrite.ts`, `A/entryDelete.ts`, `C/api-types.ts`. Test in `@cc/api/test/reservation-cash.test.ts`.

**Interfaces** T2 → reservationRoutes(): Hono<AppBindings> and prepareReservationWrite(input: ReservationCommand): BatchItem<'sqlite'>[] using the existing D1 batch types.

- [ ] Add `race two 40M claims against 60M` with these checks.

```ts
expect(statuses.sort()).toEqual([200,409])
expect(free).toBe(20000000)
```

- [ ] Run `rtk npm test -w @cc/api -- test/reservation-cash.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Expose GET/POST /reservations and POST /reservations/:id/movements. Validate ownership and currency. Save command ID, payload fingerprint and result atomically with revision checks inside commitPersonalWrite. Return prior result on replay and reject mismatches.
- [ ] Include available, reserved and locked totals separately. Require a confirmed release breakdown for spending reserved money. Carry selected lots on transfers. Reverse at edit/delete, prevent deleting a referenced wallet, and test 403/404 for foreign IDs.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `reservation-cash: protect available cash`.

### Task 4. Carry reservations through maturity

**Files** `A/termDeposits.ts`, `A/termDepositJob.ts`, `C/api-types.ts`, `C/termDeposits.ts`. Test in `@cc/api/test/reservation-deposits.test.ts`.

**Interfaces** T3 → extend TermDepositInput with optional reservationId, fundingLots and requestId. Return reservationId on TermDepositView.

- [ ] Add `mature twice then reinvest across wallets` with these checks.

```ts
expect([reservedCash,interestIncome,newCredit]).toEqual([10600000,600000,2000000])
```

- [ ] Run `rtk npm test -w @cc/api -- test/reservation-deposits.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Compose movement statements into creation, existing deposit assignment, edit, deletion and early closure. Count fresh principal on start or assignment date. Never subtract locked funds twice.
- [ ] Use the existing maturity posting batch for returned principal and actual interest. Key the movement by deposit and close event. Check 10.6M cash after concurrent runs, then move it and renew 12.6M. Verify zero duplicate income and early close using actual proceeds.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `reservation-deposits: carry reservations through maturity`.

### Task 5. Enter the bank schedule

**Files** `+C/loanObligations.ts`, `C/index.ts`, `A/contractLoans.ts`, `C/api-types.ts`. Test in `@cc/api/test/loan-obligations.test.ts`.

**Interfaces** T1, T3 → expandDues(input: RepeatInput): Obligation[] and PUT /loans/:id/obligations accepting previewed rows and revision.

- [ ] Add `clamp month end and keep independent dues` with these checks.

```ts
expect(february.map(x=>x.date)).toEqual(['2028-02-29','2028-02-29'])
expect(monthly.principal).toBe(0)
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-obligations.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Add a manual loan creation path with opening date, outstanding principal, target and optional end date. Create its purpose in the same write. Allow standalone purposes without a loan.
- [ ] Expand monthly interest and yearly principal/interest from the original day, with an explicit last occurrence. Support overrides and partial payments. Reject changes below paid components, flag inconsistent future principal and leave entered amounts intact.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-obligations: enter the bank schedule`.

### Task 6. Calculate coverage and payoff readiness

**Files** `+C/loanReadiness.ts`, `C/index.ts`, `C/api-types.ts`. Test in `@cc/core/test/loan-readiness.test.ts`.

**Interfaces** T2, T5 → planReadiness(input: ReadinessInput): ReadinessResult with monthlyRemaining, annualGaps, latestMaturity, maxMonths, maxDays, readyOn and reason.

- [ ] Add `cover June once and cap the next term` with these checks.

```ts
expect([remaining, juneGap, maxMonths, nextCoverage]).toEqual([10000000,20000000,6,0])
```

- [ ] Run `rtk npm test -w @cc/core -- test/loan-readiness.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Fixture on Dec 20 has 30M fresh against 40M and 100M available including June 20 maturities against 120M due. Sort annual rows and availability by date. Consume each lot once. Test late deposits, overdue dates, sub-month windows, missing schedules and “No further deadline entered”.
- [ ] Simulate maturity, month-end contributions and annual obligations in date order. Test 580M debt, 100M reserves, 10M December remainder, 40M monthly and June 110M + 10M gives Dec 31 2027 readiness. Exclude salary interest and unearned returns. Stop at gaps or impossible progress. Use arithmetic jumps between events when necessary.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-readiness: calculate coverage and payoff readiness`.

### Task 7. Reconcile principal and preserve secondary actions

**Files** `+C/loanHistory.ts`, `C/index.ts`, `A/contractLoanPayments.ts`, `A/contractLoans.ts`. Test in `@cc/api/test/loan-history.test.ts`.

**Interfaces** T5 → principalAt(history: LoanHistory, date: string): number. Reuse disbursement, figure and payment endpoints under /loans/:id.

- [ ] Add `reverse draw correction fee and third-party payment` with these checks.

```ts
expect([balance,walletDelta,credit]).toEqual([590000000,19000000,0])
expect(restored).toBe(580000000)
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-history.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Replay later principal movements from the latest end-of-day anchor. Preserve superseded figures. Test an earlier correction with same-day payment and a later draw. Require explicit reconfirmation of pre-baseline edits.
- [ ] Exercise 580M + 20M draw, next-day correction to 598M, 1M fee and 8M third-party principal. Exclude borrowed income, record third-party parts without wallet entries, allow reversal in reverse order and preserve future dues.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-history: reconcile principal and preserve secondary actions`.

### Task 8. Link payments atomically

**Files** `A/contractLoanPayments.ts`, `A/entries.ts`, `A/entryDelete.ts`, `A/entryInput.ts`, `A/entryWrite.ts`, `C/api-types.ts`. Test in `@cc/api/test/loan-expense-links.test.ts`.

**Interfaces** T3, T5, T7 → saveLoanExpense(input: LoanExpenseCommand): Promise<LoanExpenseResult> via the existing entry write path with optional loan allocation, revision and requestId.

- [ ] Add `link and undo an expense funded elsewhere` with these checks.

```ts
expect([extraDebits,secondRelease,restoredA]).toEqual([0,0,5000000])
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-expense-links.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Validate actual owner VND expenses, principal + interest + fee equals amount, one loan and at most one due. Reject unsupported planned, transfer and deposit entries. Preserve event links. Default salary payments to free cash and allow matching reserved cash for annual or extra payments.
- [ ] Test new, linked, partial, reassigned, unlinked and deleted expenses. Retain the original 5M release from A when linking B. Reject overpayments. Restore a debit only on deletion. Assert a failed part rolls back everything and identical retries debit once.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-expense-links: link payments atomically`.

### Task 9. Report payment components

**Files** `A/reports.ts`, `A/budgets.ts`, `C/reports.ts`, `A/balanceCache.ts`. Test in `@cc/api/test/loan-reporting.test.ts`.

**Interfaces** T8 → reportableAmount(entry: EntryView, parts: PaymentAllocation[]): number shared by report projections.

- [ ] Add `include only interest in spending totals` with these checks.

```ts
expect([walletDelta,reportedSpend,principalReduction]).toEqual([-120000000,10000000,110000000])
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-reporting.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Keep the full transaction amount for wallet reconciliation. Aggregate reportable components by transaction before category, date and budget aggregation. Preserve part defaults and ordinary expense behavior.
- [ ] Check 3M salary interest, mixed annual payment, excluded principal, fee, an unrelated event and undo across month boundaries. Compare cached and recomputed wallet totals.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-reporting: report payment components`.

### Task 10. Rehearse migration and rollback

**Files** `+A/loanMigration.ts`, `A/contractLoans.ts`, `A/contractLoanPayments.ts`, `+scripts/rehearse-loan-migration.mjs`. Test in `@cc/api/test/loan-migration.test.ts`.

**Interfaces** T1–9 → migrateLoan(db: Db, loanId: string, asOf: string, dryRun: boolean): Promise<Reconciliation>. Internal use only.

- [ ] Add `repeat cutover without replaying historical payments` with these checks.

```ts
expect(afterSecondRun).toEqual(afterFirstRun)
expect(afterRollback).toEqual(before)
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-migration.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Seed owner and other-paid loans, archived loans, fees, partial payments, legacy split transactions, draws, bank figures, shared fund wallets and allocation links. Snapshot IDs, paid parts, principal, wallet balances and reports using existing loanState.
- [ ] Create one baseline per loan and preserve historical references. Do not infer confirmed dues, reservations or targets. Flag figure conflicts and missing inputs. Rehearse twice on isolated local D1. Compare every snapshot field and restore the pre-write copy on mismatch.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-migration: rehearse migration and rollback`.

### Task 11. Refresh the Book after financial writes

**Files** `+D/reservations.ts`, `A/contractLoans.ts`, `D/termDeposits.ts`, `D/contractLoans.ts`, `D/reports.ts`, `A/sync.ts`, `apps/api/src/auth/purgeUsers.ts`. Test in `@cc/web-data-access/src/__tests__/reservation-sync.test.tsx`.

**Interfaces** T3–10 → useReservations(), useReservationMove(), useLoanReadiness(loanId: string) and useSaveLoanExpense() using existing query and mutation types.

- [ ] Add `retry a lost response and refresh both wallets` with these checks.

```ts
expect(requestIds[1]).toBe(requestIds[0])
expect(staleKeys).toEqual([])
```

- [ ] Run `rtk npm test -w @cc/web-data-access -- src/__tests__/reservation-sync.test.tsx`. Expect the new case to fail on the missing behavior.
- [ ] Expose T6 via GET /loans/:id/readiness in A/contractLoans.ts. Invalidate source and destination wallets, deposits, purposes, loans, linked transactions, budgets and reports after success or sync revision change.
- [ ] Persist a pending command ID through offline retry. Restore on conflict and require confirmation against refreshed data. Test owner switch, tombstones and purge ordering with apps/api/test/reservation-sync.test.ts. Run the API suite for that file too.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `reservation-sync: refresh the book after financial writes`.

### Task 12. Reserve directly in the wallet

**Files** `W/screens/EntryPage.tsx`, `W/screens/WalletScreen.tsx`, `W/components/deposits/DepositFields.tsx`, `W/components/deposits/DepositSheet.tsx`, `W/components/deposits/DepositList.tsx`, `+W/components/ReservationPicker.tsx`, `I/en.ts`, `I/vi.ts`. Test in `@cc/web-screens/src/screens/__tests__/wallet-reservation.test.tsx`.

**Interfaces** T11 → ReservationPicker({value,onChange}: ReservationPickerProps): JSX.Element using nullable purpose ID.

- [ ] Add `select House loan below amount and shorten term` with these checks.

```ts
expect(screen.getByRole('button',{name:/Reserve for/})).toBeVisible()
expect(payload.reservationId).toBe(houseId)
```

- [ ] Run `rtk npm test -w @cc/web-screens -- src/screens/__tests__/wallet-reservation.test.tsx`. Expect the new case to fail on the missing behavior.
- [ ] Preserve both entry routes. Add optional selection, standalone creation, progress, maturity cutoff, late warning and projected principal plus interest. Check 12 months warns and 6 months clears it. Show liquid, reserved, free and locked totals with deposit badges.
- [ ] Support assigning existing deposits, reserving partial cash, confirmed releases, transfer and renewal breakdowns including editable lot choice. Verify cancel leaves state unchanged and no selection preserves ordinary deposits.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `wallet-reservation: reserve directly in the wallet`.

### Task 13. Manage manual loans and readiness

**Files** `W/screens/LoanFormScreen.tsx`, `W/screens/LoanScreen.tsx`, `W/components/loans/LoansSection.tsx`, `+W/components/loans/ScheduleEditor.tsx`, `W/components/loans/BankFigureSheet.tsx`, `W/components/loans/LoanDisbursementSheet.tsx`, `I/en.ts`, `I/vi.ts`. Test in `@cc/web-screens/src/screens/__tests__/loan-manual.test.tsx`.

**Interfaces** T5–7, T10–11 → ScheduleEditor({rows,onChange}: ScheduleEditorProps): JSX.Element with Obligation[] preview.

- [ ] Add `preview annual and monthly rows and correct a balance` with these checks.

```ts
expect(previewRows).toHaveLength(13)
expect(screen.queryByText(/fund wallet/i)).toBeNull()
```

- [ ] Run `rtk npm test -w @cc/web-screens -- src/screens/__tests__/loan-manual.test.tsx`. Expect the new case to fail on the missing behavior.
- [ ] Build name, opening date, outstanding amount, monthly target and optional end date form. Preview twelve monthly rows plus one annual row. Enable overrides, review migrated figures and show incomplete schedule and overdue states.
- [ ] Render the T6 results, projection assumptions, holdings, payment history and all four More actions. Require explicit closure with interest resolved and a surplus decision. Check archived history stays readable.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-manual: manage manual loans and readiness`.

### Task 14. Record an expense from either direction

**Files** `W/components/loans/EntryLoanRow.tsx`, `W/screens/EntryPage.tsx`, `W/screens/TransactionDetail.tsx`, `W/screens/LoanScreen.tsx`, `I/en.ts`, `I/vi.ts`. Test in `@cc/web-screens/src/screens/__tests__/loan-expense-picker.test.tsx`.

**Interfaces** T8–13 → EntryLoanRow(props: EntryLoanRowProps): JSX.Element | null editing one LoanExpenseCommand allocation.

- [ ] Add `edit an event expense into a mixed annual payment` with these checks.

```ts
expect(submissions).toHaveLength(1)
expect(submissions[0]).toMatchObject({eventId,principal:110000000,interest:10000000})
```

- [ ] Run `rtk npm test -w @cc/web-screens -- src/screens/__tests__/loan-expense-picker.test.tsx`. Expect the new case to fail on the missing behavior.
- [ ] Reuse the event picker interaction for eligible new and edited expenses. Replace estimated split and sequential mutations with explicit components, outstanding preview and a single submission. Prefill from a due row or More action.
- [ ] Expose partial payments, extra principal, fee and paid-by-other paths. Show funding before relink or release. Test no wallet field for third-party payments, disabled overpayment and no impact on an unrelated Event.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-expense-picker: record an expense from either direction`.

### Task 15. Switch reminders and retire old entry points

**Files** `+A/obligationReminders.ts`, `apps/api/src/index.ts`, `A/routes.ts`, `A/contractLoanPlanner.ts`, `A/allocationRun.ts`, `A/allocationPlans.ts`, `W/App.tsx`, `W/screens/RecurringScreen.tsx`, `W/screens/LoanPlannerScreen.tsx`, `W/screens/LoanFundScreen.tsx`, `W/screens/AllocPlansScreen.tsx`, `W/screens/AllocSuggestScreen.tsx`, `W/components/allocation/AllocPlanLoanRow.tsx`, `D/contractLoans.ts`, `I/en.ts`, `I/vi.ts`. Test in `@cc/api/test/loan-cutover.test.ts`.

**Interfaces** T5–14 → dueRemindersFor(userId: string, today: string, db: Db): Promise<Obligation[]> and replacement routes.

- [ ] Add `skip paid or rescheduled bills and keep unrelated allocations` with these checks.

```ts
expect(sentDueIds).toEqual([partialDueId])
expect(unrelatedPlanAfter).toEqual(unrelatedPlanBefore)
```

- [ ] Run `rtk npm test -w @cc/api -- test/loan-cutover.test.ts`. Expect the new case to fail on the missing behavior.
- [ ] Use the existing scheduled worker and notification preferences for unpaid confirmed rows. Deduplicate per due/date/channel, recheck state at dispatch, and keep deposit and unrelated group reminders intact. Test a disabled preference and cron retry.
- [ ] Redirect /loans/plans and /loans/funds/:walletId to the loan list or a single unambiguous loan. Remove obsolete UI, rate and stress options, planner endpoints, allocations and client calls. Flag affected plans and prevent stale clients writing retired payloads. Preserve unrelated recurring entries and audit reads.
- [ ] Repeat the focused command. Expect all cases green.
- [ ] Commit as `loan-cutover: switch reminders and retire old entry points`.

### Task 16. Verify the replacement and rehearse release

**Files** `e2e/loans.spec.ts`, `e2e/wallets.spec.ts`, `e2e/allocation.spec.ts`, `scripts/rehearse-loan-migration.mjs`. Update existing legacy assertions in the suites for the retired screens, planner, allocation rows and hooks. Preserve financial regression coverage.

**Interfaces** T1–15 through the running application and local D1.

- [ ] Add a Playwright case called `reserve from Book plus and pay once`. Use the existing signed-in fixtures with two wallets and three deposits. Assert `await expect(page.getByTestId('entry-tab-expense')).toHaveText('Deposit')` after selecting the savings wallet in English. Check the equivalent Vietnamese label from I/vi.ts. Exercise an ordinary expense, 10M deposit, maturity, renewal, partial transfer and mixed annual payment.
- [ ] Run `rtk npm run e2e -- --grep "reserve from Book plus"` using the repository’s isolated test server. Confirm the new checks run and capture any failure before fixing it.
- [ ] Verify both languages at 375 × 812, keyboard navigation, focus return, long wallet names, screen-reader labels and no clipped amounts. Exercise a migrated account, reminders, all four secondary actions and reversals. Fix regressions in the owning task’s files.
- [ ] Run `rtk npm run typecheck`, `rtk npm run lint`, `rtk npm test` and `rtk npm run e2e`. Require exit code zero from each. Run `rtk git diff --check` and expect no diagnostics.
- [ ] Run `rtk node scripts/rehearse-loan-migration.mjs --local`. Require zero unexplained differences on both runs and a matching restored snapshot. Fail closed on a missing backup, unresolved drift or any remote target. Commit as `test: verify loan replacement and reversible cutover`.

## Self-review against the design

| Design requirement | Implementation and evidence |
|---|---|
| Wallet setup, reserve existing or new savings, monthly contribution history | T1–4, T11–12, T16 |
| Bank-entered schedules, surplus, overdue and projected readiness | T5–6, T13 |
| Payment linking, report defaults, corrections and four retained actions | T7–9, T13–14 |
| Carry forward real balances and historical payments without guessing future obligations | T10, T13, T16 |
| Reminders, removal of fund assumptions, obsolete routes and allocation suggestions | T15–16 |

For T6, resolve a tie by crediting available holdings and modeled contributions first, then meeting due payments, then checking readiness. Add a second test with exactly 100M available and two annual 70M bills a year apart with no intervening inflows. Assert 30M covers the second and 40M remains due. For T10, key migration by owner, loan and version. Include an interrupted retry between owners. For T15, keep the group reminder job independent and use the existing recurring screen as the fallback destination.

## Release boundary

This plan ends with verified local code. Deployment is separate. Before a later cutover, pause loan writes and scheduled jobs, snapshot data, run reconciliation, migrate and compare the T10 totals before enabling the new UI. Roll back code and data together while writes remain paused if validation fails. After writes resume, preserve new movements and reconcile them before any restoration. Never restore an old snapshot over new activity.
