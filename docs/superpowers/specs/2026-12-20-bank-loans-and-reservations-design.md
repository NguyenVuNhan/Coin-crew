# Bank loans and savings reservations

> **Changed 2026-12-25:** the schedule builder is gone. The owner enters the start and end dates, rate, interest due day and yearly minimum principal, and the app works out the dues, suggests a minimum monthly saving and estimates the completion month. This replaces “No funding wallet or rate required”, “No … generated interest schedules” and the repeat shortcuts below. Past dues and dues with payments still never change.

20 December 2026 · Proposed for approval

## What changes

Replace the existing Bank Loan experience completely. A loan works like an event when linking expenses, with its own repayment schedule and principal balance. A reservation records what money is for across wallets. Someone who opens four staggered deposits at different services can keep their real wallets and see one house loan.

The owner enters the bank's figures, pays monthly interest from salary and saves toward annual principal plus remaining interest. Extra principal can be paid at any time. The personal monthly target continues after the next bill is covered. Only fresh contributions count. No service rankings, suggested splits, automated payments, generated interest schedules or advanced loan mode.

The choices below about accounting, warnings, projection and migration are proposed defaults for review.

## Create and manage a loan

Enter a name, opening principal outstanding as of a date, monthly savings target and optionally the bank’s scheduled end date. Use VND for this release. Create an associated reservation automatically. No funding wallet or rate required. Let users add or edit dated bank schedule rows, with monthly and annual repeat shortcuts and individual overrides. Each monthly row has interest only. Each yearly row has separate principal and interest. Preview dates and amounts before applying repeats, clamp short months and allow both types on the same day. Preserve paid history on edits. Never change future bank amounts automatically after a prepayment. Flag inconsistent rows for review.

Show outstanding principal, this month’s progress, next annual deadline and coverage, maximum term, next monthly payment, projected readiness, linked expenses and reserved holdings. Show overdue and partly paid amounts. Reuse existing reminder preferences and delivery channels for unpaid schedule rows and deposit maturity. Cancel obsolete reminders when paid or rescheduled. No timetable yet means an incomplete plan, not a zero obligation.

## Reserve a saving

From the Book’s + action, select a VND savings wallet. The first tab becomes Deposit as today. Wallet → Term deposit opens the same form. Add an optional **Reserve for** picker below the amount, before rate and dates. Default to no reservation. Show the chosen purpose, remaining monthly target and latest useful maturity. Warn when the selected end date misses a deadline, allow saving anyway and identify which bill it misses. Show the reservation on the resulting deposit and wallet detail.

A reservation is a reusable, owner-scoped purpose. Support named standalone purposes in the same picker. A dedicated goals dashboard is deferred. A whole deposit can have one purpose. Also allow reserving part of available wallet cash, assigning an existing deposit and releasing a reservation. Multiple purposes can share a wallet without overlapping money. Only the reservation owner can change it.

Keep existing deposit accounting. Opening a deposit already reduces liquid cash. Show liquid balance, reserved cash, freely spendable cash and locked deposits separately. Spendable cash equals liquid balance minus reserved cash. Include locked principal once in assets. Reserving alone never posts an expense or changes total assets. When unrelated spending would use reserved cash, show the affected purposes and require confirmation of the amount released. Block over-allocation. Never silently consume another purpose.

## Contribution history and maturity

Track dated movements by purpose, source holding and amount. Distinguish fresh contributions, earnings, moves, releases and use for payment. Contributions are recorded when newly set aside, using the deposit start date for new deposits and assignment date for existing holdings. Exclude previously reserved money moved, renewed or reassigned. When combining reserved and fresh money, count only the top-up. Reverse corrections in the original month. Subtract releases of fresh contributions from that month’s progress when undone in the same month. Spending on the intended loan does not cancel the saving effort.

At maturity or early close move returned principal and actual credited interest into reserved cash in the same wallet. Keep interest as income. Offer to carry the purpose through transfers or reinvestment, including partial amounts. Keep the remainder reserved. Preserve provenance through these moves. Never count estimated earnings as funds already available. Repeated jobs and retried saves must have the same effect as one successful operation.

## Record a payment

Use an optional loan picker on new and existing eligible personal VND expenses. Keep normal event membership independent. Choose a monthly or annual obligation, or extra principal. Monthly payments are interest only. For annual payments enter the actual split, defaulting to unpaid amounts. Allow partial payments. Require parts to sum to the expense and prevent overpayment of a component or outstanding principal. Record excess principal separately. Match one expense to one loan and at most one schedule row. No loan credit from transfers, planned entries, deposit opening or maturity.

Link an existing expense without posting a second debit. Debit the paying wallet once for a new expense. By default monthly interest uses unreserved money. For annual or early payments show how much reserved cash in that wallet will be used and allow adjustment. Transfer money first if it is elsewhere. Confirm any release needed on unlink. Edits, deletion and relinking must reverse the prior effects atomically, including schedule status and reserved cash. Prevent double consumption if a prior expense already released funds. Preserve existing report defaults, excluding principal and including interest. A mixed payment needs component-level reporting with one wallet debit.

Only paid principal reduces debt. Reaching zero principal with interest still due does not close the loan. Confirm settlement explicitly, resolve any obsolete future schedule and ask where remaining reservations go. Never automatically pay or release surplus funds.

## Secondary loan actions

Keep all four operations available for new and migrated loans under More on the loan detail. Record each in the dated loan history. None counts as a savings contribution.

- **Additional disbursement.** Increase outstanding principal and credit the receiving wallet once. Keep borrowed funds out of earned income. Prompt the owner to review the bank schedule.
- **Balance correction.** Show the calculated balance and let the owner confirm the bank’s outstanding principal as of a date. Apply that figure after that day’s movements and replay later changes. Retain the old figure for audit. No wallet transaction or installment credit is created.
- **Bank fee.** Link or record a fee expense using the existing reporting defaults. A fee paid from a wallet debits it once. It does not reduce principal or satisfy an interest obligation.
- **Paid by someone else.** Record the actual principal, interest or fee paid by the third party. Apply the same schedule and principal rules as an owner payment. Identify the payer source in history without posting a personal expense or consuming the owner’s reserves.

Recalculate affected balances, readiness and reminders after a change or reversal. Preserve manually entered future dues until the owner edits them.

### Corrections and transfers

Keep a record of any reservation release caused by a debit. Linking that expense later leaves its original funding unchanged. Show which purpose funded it. Require a separate explicit reallocation to change that. Unlinking alone keeps the debit and its funding intact. Deleting the expense restores the original funding. Never release or restore twice.

On a same-month move between purposes, move the fresh contribution credit with the money. Prior-month principal and earnings carry no new credit. For a release into cash, retain the origin of the released amount until spent. Reuse released funds first when reserving again in that wallet, carrying their origin through transfers. Re-reserving this month’s released fresh money restores the original credit once. Show the breakdown before confirming mixed moves and let the owner correct which funds are moving.

For migrated loans use the existing principal timeline, including disbursements and the latest bank figure. Flag discrepancies. Editing records already reflected in the opening balance requires confirming the correct outstanding balance as of the baseline date. Keep the previous value for audit and replay only later movements.

## Planner rules

Use local calendar dates and whole VND. Show the following independently.

- Remaining monthly target equals max(0, target minus fresh contributions this month). No rollover of missed targets. Interest earned stays reserved but never advances this counter.
- Annual coverage uses reserved cash and locked principal maturing on or before each due date, including same-day maturity. Allocate in date order against outstanding annual components, carrying unused amounts forward once. Exclude salary-funded monthly interest. Show deadline shortfalls separately from personal progress, even when this month’s target is met.
- For new money, use the earliest annual deadline with a remaining shortfall. Show the amount needed by that date, the date itself and the longest whole-month term from the selected start that ends by then. If less than a month remains, show days. If overdue, show cash needed now. Any excess may use a later deadline. With all entered obligations covered show “No further deadline entered” and avoid implying unlimited safety.
- Estimate when accessible reserves could settle outstanding principal plus unpaid annual interest through that date. Simulate actual maturities, annual payments and future contributions at the monthly target. Assume this month’s remainder arrives at month end and later contributions arrive at subsequent month ends and remain liquid. Deduct each simulated annual payment from available savings and its principal portion from debt. Count future monthly interest as salary-funded. Assume no additional earnings, prepayment fees or discretionary prepayments. Label these assumptions and flag gaps in bank data. Stop on an unfunded required bill and explain the gap. With no plausible payoff show the missing input or shortfall. Show the bank end date separately. This is a readiness estimate, never a recorded settlement.

## Replacement and migration

Keep existing loan identifiers, ownership, archived status, transaction links, disbursement history, bank figures, fees, third-party payments and report treatment. Carry forward the reconciled outstanding principal at cutover as a dated baseline. Retain historical records for audit without subtracting past payments again. Require review of pre-baseline corrections. Do not turn rate estimates into confirmed dues. Prompt owners to confirm future rows, monthly target and reservation assignments. Never reserve a whole former fund wallet by assumption.

Retire the fund wallet screen, stress and rate configuration, calculated installment split, allocation-based repayment recommendations and old payoff calculator. Redirect old loan links to the relevant new detail or list. Retire loan-specific allocation suggestions and scheduled reminders without disrupting unrelated allocations, transactions or reminders. Surface affected plans for review. Preserve ordinary Events, personal debts and other wallet types. Keep legacy financial data readable during migration. No parallel user-facing mode.

Use an idempotent migration, reconcile balances and linked payment counts before switching, and retain a rollback path. Reuse existing sync, caching, authorization, translations and accessible mobile controls. Exact storage layout, endpoints, component boundaries and rollout mechanics are builder decisions.

## Acceptance examples

1. With 30M contributed toward 40M, reserve a fresh 10M deposit. Progress reaches 40M. Debt is unchanged. At maturity 600K interest yields 10.6M reserved. Renewing it adds zero progress. Adding 2M fresh counts only 2M.
2. For a 120M June 20 bill with 100M available by then, show 20M needed. Starting December 20, six months fits. A 12-month deposit still advances the personal target but misses June. Another obligation cannot reuse June’s 100M.
3. A 3M salary interest expense leaves principal unchanged. A 120M annual payment split 110M principal and 10M interest reduces debt by 110M with one debit. Deleting it restores the prior state. Linking a historical expense never debits again.
4. Verify fresh and migrated accounts, simultaneous due dates, early closure, partial transfers, warning overrides, duplicate submissions, offline retries, report totals, reminder cancellation, cross-owner isolation and Vietnamese and English mobile layouts.
5. Starting at 580M principal, draw another 20M into a wallet, correct principal to 598M the next day, pay a 1M fee from that wallet and record a third party paying 8M principal. Expect 590M outstanding, a net wallet increase of 19M and no savings credit. Reverse each action in reverse order and verify the original balances return.

