# Term deposits in saving wallets (end date, interest, reminders, planner)

Date: 2026-12-11 · Branch: `Tracking-Saving-End-date` · Mockups: https://claude.ai/artifact/4zHGhTsNDf85LpdbzNbcYV (canvas "Term deposit end dates")

## Intent

The owner keeps money in bank term deposits ("gửi tiết kiệm có kỳ hạn"): a fixed amount, a fixed rate, locked until a maturity date. They want CoinCrew to know **when each deposit's money comes back**, so they can plan two things:

1. **Loan payments**: the loan planner must not count money that is still locked, and must count it from the day it comes back.
2. **The next investment**: see what comes back and when, and be reminded before it does.

Today a saving wallet (`personal_wallet_settings.kind = 'saving'`) only knows its balance (plus an optional saving goal, `personal_saving_goals`). The loan planner (`loadPlannerContext` in `apps/api/src/personal/contractLoanPlanner.ts`) treats the whole balance as available for the next interest bill.

## Goals

- Record a **term deposit** inside a saving wallet: amount, interest rate (%/year), start date, end date.
- While locked, the deposit's money is **not part of the wallet's balance** (nor any total built on it).
- On the end date the money **comes back automatically** as two transactions in the same wallet: principal returned, and interest earned.
- The deposit can be **closed early**: principal comes back, no interest is recorded.
- **Reminders**: a push notification N days before the end date (setting, default 5) and one on the end date.
- The **loan planner** counts a deposit only from its end date on, and shows what's still locked.
- A view of **what comes back and when** (upcoming end dates) for planning.

## Non-goals

- No renewing or rolling over. To renew, the owner adds a new deposit after the money comes back.
- No compound interest, tiered rates, early-withdrawal ("không kỳ hạn") interest, or tax.
- No bank integration; deposits are entered by hand.
- Deposits are not added to everyday wallets or any wallet kind other than `saving`.

## Anti-goals (failure even if it "works")

- A fourth tab in the entry page. The owner explicitly rejected it: the entry page keeps **Chi / Thu / Chuyển**.
- Locked money silently counted as available (in the balance or in the planner).
- A deposit showing up as spending in reports or budgets; its returned principal showing up as income.
- The planner going wrong because the owner didn't tap anything on the end date. The return is automatic.

## Decisions made by the owner

1. **Instrument:** a bank term deposit with a maturity date.
2. **Where it lives:** inside a **saving wallet**, and one saving wallet holds **several deposits** with different end dates.
3. **Entry UI:** no new tab. When the chosen wallet is a saving wallet, the **Chi** tab becomes **Gửi tiết kiệm**, and in a saving wallet the **only expense is a deposit** (no category grid, no ordinary expenses, not even bank fees). Thu and Chuyển stay as they are.
4. **Fields:** amount, interest rate, end date (start date defaults to the entry date).
5. **Balance:** a deposit works like an expense: it leaves the wallet's balance while locked.
6. **End date:** money returns **automatically** to the same wallet as **two transactions**: principal + interest.
7. **Early close:** principal returns to the wallet; **no interest**.
8. **Planner:** a deposit counts only from its end date (a bill on the 15th does not get a deposit ending on the 20th; that bill may show as short).
9. **Reminders:** both N days before and on the day; N is a setting, **default 5**.

## The design

### Data

A new table `personal_term_deposits` (hand-written migration `0049_...sql`, see the hand-written-migrations practice):

| column | notes |
|---|---|
| `id`, `user_id`, `wallet_id` | wallet must be `kind = 'saving'` |
| `amount` | integer, VND (the wallet's currency; see Open to builder) |
| `rate_bps` | integer basis points (5,2% → 520) |
| `start_date`, `end_date` | `YYYY-MM-DD`, VN local date; `end_date > start_date` |
| `status` | `active` / `matured` / `closed_early` |
| `deposit_tx_id` | the outgoing transaction |
| `principal_tx_id`, `interest_tx_id` | set when it returns (interest null on early close) |
| `closed_at`, `created_at`, `updated_at` | |

Transactions: the deposit is an outgoing transaction on the saving wallet, and the return is an incoming principal transaction plus an incoming interest transaction. **My call:** prefer ordinary `expense` / `income` rows with `exclude_from_reports = 1` for the deposit and the returned principal (linked to the deposit row), because new `type` values would mean rebuilding `personal_transactions` (its type CHECK can't be altered in SQLite) and touching every `transfer_*`/`buy` branch. The builder must first confirm the flag keeps them out of reports, budgets, the overview's monthly spending/income and the planner's income average; if it doesn't cover all of them, fall back to new types. The interest is an ordinary `income` row (category "Lãi tiết kiệm", seeded like other system categories), counted in reports, because it *is* income. Whatever the representation: the balance drops by the amount while locked, reports/budgets ignore principal movements, and interest counts as income.

**Linked transactions (my call):** the outgoing deposit row and the returned principal row are not edited from the transaction list or detail; tapping them opens the deposit sheet, and changes go through the deposit (which updates its rows). Undo after saving a deposit removes the deposit with its row. The interest row is an ordinary income row and stays freely editable.

### Interest

**My call:** simple interest on actual days, `round(amount × rate × days / 365)`, where `days = end_date − start_date`. This is the estimate shown when adding and the amount recorded on return. The owner can **edit the interest transaction** afterwards if the bank paid differently (it's a normal income row).

### Entry page (`EntryPage`)

- If the selected wallet is a saving wallet: tab 1 is labelled **Gửi tiết kiệm** (instead of Chi). Its body: the amount, a wallet row, rate (%/year), start date (defaults to today), term chips **1 / 3 / 6 / 12 tháng** that fill the end date, and a date picker for any other end date. A Jade Mist summary shows "Ngày {end} tiền tự về lại ví: gốc … · lãi (ước tính) …" and that the money isn't counted in the balance until then.
- No category grid, no tags/event rows, no budget warning in this mode (**my call**: nothing there applies to a deposit).
- Switching the wallet to a non-saving wallet turns the tab back into **Chi** with today's form (and the reverse). Keep what was typed in the amount.
- Thu and Chuyển are unchanged in a saving wallet.
- **Scope of "only deposits" (my call):** it is enforced in the entry page and in the API's create/update for manual entries (an `expense` into a saving wallet must be a deposit). Other writers (Android capture, import, recurring rules, allocation runs, **loan payments**, which pay interest from the loan's saving wallet) are untouched, and existing expenses already in saving wallets stay as they are and can still be edited in place; PATCH refuses only turning a row into an expense in a saving wallet it wasn't already in.
- **Past deposits (owner's decision):** the start date may be in the past (to record deposits already at the bank). The outgoing transaction is dated on the **real start date**, so past balances change as if it had been recorded then. If the end date is today or earlier, saving it **returns the money straight away**: the principal and interest rows are written in the same request, dated on the end date, and the deposit is `matured` (no reminders are sent for it).
- Validation: amount > 0, rate ≥ 0, end date after start date, start date not in the future (**my call**). The amount must not exceed the wallet's balance **today** (**my call**: block with an inline error); the balance on the start date isn't checked, since back-dating is expected when catching up.

### Wallet screen (`WalletScreen`) for a saving wallet

- The balance hero shows the free balance. Under it: a lock icon line "Đang gửi tiết kiệm {total}, chưa tính" when any deposit is active.
- A section **Đang gửi · {n} khoản** lists active deposits sorted by end date: "Đáo hạn {date}", meta "{term} · {rate}%/năm · gửi {start}", on the right the amount, the estimated interest (Leaf), and a pill "còn {n} ngày" (Jade Mist when within the reminder window, neutral otherwise).
- Tapping a deposit opens its detail (a `Sheet` is enough), with **Edit**, **Close early** (confirm modal: "Tiền gốc về ví hôm nay, không tính lãi") and **Delete** (only while active; removes the deposit and its outgoing transaction).
- Returned and early-closed deposits drop out of the section; their transactions stay in the wallet's history ("Tiết kiệm đáo hạn · tiền gốc", "Lãi tiết kiệm", "Tất toán trước hạn").

### Totals elsewhere

**My call:** the wallet list, the wallet pie and the overview "Tổng tiền" use balances, so locked money is out of them automatically. The overview summary card adds a muted line "+ {total} đang gửi tiết kiệm" when any deposit is active, so total wealth isn't hidden.

### Automatic return (server job)

- Runs in the hourly cron next to `runRecurring` (e.g. inside the `15 * * * *` branch or its own branch), with a statement budget like `RECURRING_STATEMENT_BUDGET`.
- Picks active deposits with `end_date <= vnDate(now)` (VN local date, **never UTC**: see the payment-date UTC bug, issue #180) for users with the personal area on; for each, in one batch, writes the principal and interest transactions dated `end_date`, sets status `matured`, and bumps sync/balance caches the same way other personal writes do.
- Idempotent: a deposit already `matured`/`closed_early` is skipped; transactions use an `external_ref` (or equivalent unique key) so a retried run can't double-insert.
- A late run (job missed for a day) still dates the transactions on `end_date`.

### Loan planner

- The fund-wallet balance used in `loadPlannerContext` is the free balance (already true once deposits leave the balance).
- Add **upcoming returns**: for each fund wallet, the active deposits with their end date and principal + estimated interest. When assigning money to interest bills (`savedByLoanId` loop), a deposit's money is available only to bills **dated on or after its end date**.
- The planner screen (`LoanPlannerScreen`) shows, on a bill that's short while a deposit is still locked, a muted note "Khoản {amount} đáo hạn {date}, sau kỳ này nên chưa tính", and on a later bill covered by a deposit, "Tiết kiệm về {date}: +{amount}".
- A section **Tiền tiết kiệm sắp về** lists upcoming returns (date, wallet · term, principal + interest). This doubles as the "plan my next investment" view.
- The allocation/distribution suggestion that reuses `loadPlannerContext` gets the same rule.

### Reminders

- New columns on `user_notification_settings`: `deposit_reminders` (default 1) and `deposit_reminder_days` (default 5, allowed 1–30).
- The notifications settings sheet gets a row **Tiết kiệm đáo hạn** (switch) and **Nhắc trước** with a −/+ stepper ("5 ngày"), and a hint "Mặc định 5 ngày. Đúng ngày đáo hạn luôn có một lời nhắc."
- Push, via the existing web-push dispatch: at **09:00 VN** (**my call**, matching the existing 02:00 UTC loan reminder),
  - N days before: "Còn {n} ngày: tiết kiệm đáo hạn" / "{date} về ví {wallet} {principal+interest}. Lên kế hoạch dùng khoản này nhé."
  - On the day (after the return is written): "Hôm nay tiết kiệm đáo hạn" / "Đã ghi {principal} gốc + {interest} lãi vào ví {wallet}. Chạm để xem hoặc sửa tiền lãi." Tapping opens the wallet.
- Each reminder is sent once per deposit **and end date** (log it, like `notification_logs`): editing the end date of an active deposit re-arms its reminders for the new date (**my call**). A deposit created inside the N-day window gets only the on-the-day reminder. Early-closed or deleted deposits get none.
- Zalo Mini App: no web push there; **my call**: out of scope for now (note it in the Mini App backlog).

### Copy

All new strings in `@cc/web-i18n` (vi + en). Vietnamese is primary; the mockup wording is the starting point.

## Constraints

- Nx import rules (`CLAUDE.md`): table + write helpers in `@cc/api-db`, routes/job in `apps/api`, the interest formula and "available from end date" logic in `@cc/core` (both sides use it), hooks in `@cc/web-data-access`, screens in `@cc/web-screens`.
- UI follows `DESIGN.md`: real components and wrappers (`Sheet`, `Modal`, `Pill`, `Amount`), money in `tabular-nums`, no new tab, touch targets ≥ 44px, Leaf only for interest (money in).
- Dates are VN local dates everywhere (`vnDate`).
- Migration is hand-written SQL; the job respects D1 statement budgets.

## Open to the builder

- Exact transaction representation (see Data), as long as the three rules there hold.
- Whether deposit detail is a `Sheet` or its own page.
- Non-VND saving wallets: **my call** is to allow deposits only in VND wallets for now (the planner works in VND); hide the Gửi tiết kiệm mode with a short note otherwise.
- Editing an active deposit: amount/rate/dates editable; changing the amount re-checks the wallet balance and updates the outgoing transaction.
- How the existing saving goal (`personal_saving_goals`) treats locked money. **My call:** the goal's progress counts balance **plus** active deposits (the money is still saved).
