# Term Deposits in Saving Wallets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record term deposits (amount, rate, start, end) inside saving wallets, take them out of the balance while locked, return principal + interest automatically on the end date, remind before and on the day, and let the loan planner count a deposit only for bills on or after its end date.

**Architecture:** A `personal_term_deposits` table links each deposit to ordinary `personal_transactions` rows (`expense`/`income` with `exclude_from_reports = 1` for principal movements, normal `income` for interest), so balances update through the existing triggers. Pure rules (interest, availability, validation) live in `@cc/core`; writes, routes and the hourly job live in `apps/api`; the web gets a deposit mode on the entry page's first tab for saving wallets, a deposits section on the wallet screen, planner notes and a reminder setting.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers + D1 (drizzle), React + TanStack Query, shadcn/Tailwind v4, Vitest (workers pool for the API, jsdom for web).

**Spec:** `docs/superpowers/specs/2026-12-11-term-deposit-end-date-design.md` (read it first; this plan argues from it). Mockups: https://claude.ai/artifact/4zHGhTsNDf85LpdbzNbcYV

## Global Constraints

- Entry page keeps exactly three tabs: **Chi / Thu / Chuyển**. In a saving wallet tab 1 is labelled **Gửi tiết kiệm**. No fourth tab.
- In a saving wallet the only `expense` is a deposit (manual entry page + `POST/PATCH /me/personal/transactions`); capture, import, recurring, allocation writers are untouched; existing rows stay.
- Interest = `Math.round(amount * rateBps * days / (10000 * 365))`, `days` = calendar days `end_date − start_date`.
- Dates are VN local `YYYY-MM-DD` (`vnDate` from `@cc/core`), never UTC days (issue #180).
- Reminder lead default **5** days, allowed **1–30**; push at **09:00 VN** (02:00 UTC hour).
- Deposits only in **VND** saving wallets.
- Migration is hand-written SQL `apps/api/migrations/0049_personal_term_deposits.sql`; apply with `--local` for the tunnel; do not commit migrations/code unless the owner says so (commit steps below run only once the owner has asked to commit).
- Nx import rules from `CLAUDE.md`; UI per `DESIGN.md` (wrappers `Sheet`/`Modal`/`Pill`/`Amount`, `tabular-nums`, ≥44px targets, Leaf only for interest, keep `fsl-*`/`data-testid`).
- Copy in `@cc/web-i18n` `vi.ts` + `en.ts`; Vietnamese strings from the spec/mockups verbatim.

## Review Focus

1. **Back-dated deposit already ended** (start 2026-03-01, end 2026-09-01, today 2026-12-11): one request writes deposit + principal + interest rows dated start/end/end, status `matured`, balance unchanged net of interest, no reminders. Test in Task 3.
2. **Job runs twice / late**: a deposit returned by the job is never returned again, and a run on 12-22 for an end date of 12-20 dates the rows 12-20. Test in Task 4.
3. **Deposit bigger than today's balance** → 422 `Deposit exceeds wallet balance`; equal to the balance is allowed. Test in Task 3.
4. **Editing/deleting a linked row through the generic transaction routes** (`PATCH/DELETE /me/personal/transactions/:id` on a deposit or principal row) → 409 `Edit this through the deposit`; the interest row stays editable. Test in Task 3.
5. **Late-night VN time** (2026-12-19T18:30Z = 01:30 VN on 12-20): the job treats 12-20 as today and returns a deposit ending 12-20. Test in Task 4.

---

### Task 1: Core rules, types and fixed categories

**Files:**
- Create: `libs/shared/core/src/termDeposits.ts`
- Modify: `libs/shared/core/src/index.ts` (export it), `libs/shared/core/src/api-types.ts` (types below; add `depositReminders`, `depositReminderDays` to `UserNotificationSettings`), `libs/shared/core/src/fixedCategories.ts` (two keys)
- Test: `libs/shared/core/test/term-deposits.test.ts`

**Interfaces:**
- Produces:
  - `depositInterest(amount: number, rateBps: number, startDate: string, endDate: string): number`
  - `depositDays(startDate: string, endDate: string): number`
  - `addMonthsClamped(date: string, months: number): string` (term chips; 2026-01-31 + 1 → 2026-02-28)
  - `depositReturnsBy(deposits: Pick<TermDepositView,'endDate'|'returnAmount'|'status'>[], date: string): number` (sum of `returnAmount` for `active` deposits with `endDate <= date`)
  - `validateDepositInput(i: TermDepositInput, today: string): string | null` (error message or null: `Invalid amount` (≤0 or not safe int), `Invalid rate` (<0 or >10000 bps), `End date must be after start date`, `Start date cannot be in the future`)
  - `TERM_DEPOSIT_CATEGORY_KEY = 'term-deposit'` (fixed, type `expense`, name `Gửi tiết kiệm`, icon `piggy-bank`), `TERM_DEPOSIT_RETURN_CATEGORY_KEY = 'term-deposit-return'` (fixed, type `income`, name `Tiết kiệm về ví`, icon `piggy-bank`), `HIDDEN_PICKER_CATEGORY_KEYS: ReadonlySet<string>` containing both (the interest row uses the existing `interest` key)
  - Types in `api-types.ts`:
    ```ts
    export type TermDepositStatus = 'active' | 'matured' | 'closed_early';
    export interface TermDepositInput { walletId: string; amount: number; rateBps: number; startDate: string; endDate: string; note?: string | null }
    export interface TermDepositView extends TermDepositInput { id: string; status: TermDepositStatus; interest: number; returnAmount: number; depositTxId: string; principalTxId: string | null; interestTxId: string | null; closedAt: string | null }
    export interface TermDepositsResponse { deposits: TermDepositView[] }
    export interface DepositReturnView { depositId: string; walletId: string; endDate: string; returnAmount: number; termMonths: number | null }
    ```
    `ContractLoanPlannerResponse` gains `upcomingReturns: DepositReturnView[]`; `ContractLoanPlannerLoanView` gains `lockedAfterNextBill: { amount: number; endDate: string } | null`.

- [ ] **Step 1: Write the failing tests** in `term-deposits.test.ts`:
  - `depositInterest(50_000_000, 520, '2026-12-11', '2027-06-11')` → `1_296_438`; `(50_000_000, 500, '2026-06-20', '2026-12-20')` → `1_253_425`; rate 0 → 0.
  - `depositDays('2026-12-11','2027-06-11')` → 182.
  - `addMonthsClamped('2026-12-11', 6)` → `'2027-06-11'`; `('2026-01-31', 1)` → `'2026-02-28'`.
  - `depositReturnsBy([{endDate:'2026-12-20',returnAmount:51_253_425,status:'active'},{endDate:'2027-03-15',returnAmount:1,status:'active'},{endDate:'2026-12-01',returnAmount:9,status:'matured'}], '2026-12-20')` → `51_253_425`; with date `'2026-12-15'` → 0.
  - `validateDepositInput` returns each message above for the matching bad input and `null` for a valid one; start = today is valid.
  - `FIXED_CATEGORIES` contains both new keys with the types above.
- [ ] **Step 2: Run** `npx nx run @cc/core:test -- test/term-deposits.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `termDeposits.ts` and the type/category additions. Day math in UTC on the date strings (`Date.UTC`) to avoid DST/timezone drift.
- [ ] **Step 4: Run** the same command → PASS; `npm run typecheck` → no new errors.
- [ ] **Step 5: Commit** `feat(core): term deposit rules, types and categories`.

### Task 2: Schema and migration

**Files:**
- Create: `apps/api/migrations/0049_personal_term_deposits.sql`
- Modify: `libs/api/db/src/schema.ts` (table `personalTermDeposits`; two columns on `userNotificationSettings`)
- Test: `apps/api/test/schema-term-deposits.test.ts`

**Interfaces:**
- Produces: `personalTermDeposits` with columns `id, userId, walletId (→ personal_wallets, cascade), amount int, rateBps int, startDate text, endDate text, status text CHECK IN ('active','matured','closed_early'), depositTxId text, principalTxId text null, interestTxId text null, remindedBeforeFor text null, remindedDayFor text null, note text null, closedAt text null, createdAt, updatedAt`; CHECKs `amount > 0`, `rate_bps BETWEEN 0 AND 10000`, `end_date > start_date`; indexes `(user_id, status, end_date)` and `(status, end_date)`. `userNotificationSettings.depositReminders int default 1`, `depositReminderDays int default 5`.
  - `remindedBeforeFor` / `remindedDayFor` hold the `end_date` a reminder was sent for; a different `end_date` re-arms it (spec: editing the end date re-arms).

- [ ] **Step 1: Write the failing test**: inserting a row with `end_date <= start_date` fails; with `status='x'` fails; a valid row reads back; a new `user_notification_settings` row has `deposit_reminders = 1`, `deposit_reminder_days = 5`.
- [ ] **Step 2: Run** `npx nx run @cc/api:test -- test/schema-term-deposits.test.ts` → FAIL.
- [ ] **Step 3: Write the SQL** (CREATE TABLE + indexes + two `ALTER TABLE user_notification_settings ADD COLUMN`) and the matching drizzle definitions.
- [ ] **Step 4: Run** → PASS. Then `npx wrangler d1 migrations apply fsl --local` in `apps/api` succeeds.
- [ ] **Step 5: Commit** `feat(db): personal_term_deposits table and reminder settings` (only when the owner has said to commit migrations).

### Task 3: Deposit API (create, list, edit, close early, delete) and the saving-wallet guard

**Files:**
- Create: `apps/api/src/personal/termDeposits.ts` (routes + write helpers)
- Modify: `apps/api/src/personal/routes.ts` (mount `termDepositRoutes()`), `apps/api/src/personal/entryWrite.ts` (guard in `prepareEntryWrite`), `apps/api/src/personal/entries.ts` (linked-row guard in PATCH and DELETE `/me/personal/transactions/:id`)
- Test: `apps/api/test/personal-term-deposits.test.ts`

**Interfaces:**
- Consumes: Task 1 (`depositInterest`, `validateDepositInput`, category keys, types), Task 2 table, `fixedCategoryId(userId, key)`, `ensureFixedCategories`, `commitPersonalWrite`, `vnDate`.
- Produces:
  - `GET /me/personal/deposits?walletId=&status=active|all` → `TermDepositsResponse` (sorted by `endDate`, default `status=active`)
  - `POST /me/personal/deposits` body `TermDepositInput` → 201 `{ deposit: TermDepositView }`
  - `PATCH /me/personal/deposits/:id` (active only; any `TermDepositInput` field except `walletId`) → `{ deposit }`
  - `POST /me/personal/deposits/:id/close` → `{ deposit }` (status `closed_early`, principal row dated today VN, no interest row)
  - `DELETE /me/personal/deposits/:id` (active only) → 204, removes deposit + its deposit row
  - `export function maturityStmts(db: Db, userId: string, d: DepositRow, now: string): { stmts: BatchItem<'sqlite'>[]; principalTxId: string; interestTxId: string }` (shared with Task 4)
- Rules:
  - Wallet must be the user's, `kind = 'saving'`, currency `VND`, not archived → else 422 `Deposits need a VND saving wallet`.
  - `amount` ≤ wallet balance **today** (cached `personal_wallet_balances.personal_net` + start amount, same source the wallet screen shows) → else 422 `Deposit exceeds wallet balance`. On PATCH compare against balance + the deposit's current amount.
  - Deposit row: `expense`, category `term-deposit`, dated `startDate`, `exclude_from_reports = 1`, `source 'manual'`, note `Gửi tiết kiệm`.
  - Return rows (maturity): principal `income`, category `term-deposit-return`, dated `endDate`, `exclude_from_reports = 1`, `external_ref = 'deposit:<id>:principal'`, `source 'manual'` (the `EntryView.source` set is fixed; idempotency comes from the `(user_id, source, external_ref)` unique index); interest `income`, category `interest`, dated `endDate`, `exclude_from_reports = 0`, `external_ref = 'deposit:<id>:interest'`, omitted when interest is 0.
  - If `endDate <= today` at create: write deposit + maturity rows in the same batch, status `matured`, `remindedBeforeFor = remindedDayFor = endDate` (no reminders).
  - PATCH changes the deposit row's amount/date in place; changing `endDate` leaves `reminded*For` untouched (they compare against the new date, so they re-arm).
  - Guard in `prepareEntryWrite`: `type: 'expense'` into a `kind = 'saving'` wallet from `source 'manual'` → 422 `Saving wallets only take deposits`.
  - Guard in entries PATCH/DELETE: a transaction id that is some deposit's `depositTxId` or `principalTxId` → 409 `Edit this through the deposit`.

- [ ] **Step 1: Write failing tests** in `personal-term-deposits.test.ts` (use `memberSid`, `switchOn`, `addWallet`, `postJson`):
  - creates a deposit of 50_000_000 at 520 bps, 2026-12-11 → 2027-06-11 in a saving wallet with 62_400_000: 201, `interest` 1_296_438, `returnAmount` 51_296_438, wallet balance afterwards 12_400_000, deposit row has `excludeFromReports: true` and does not appear in `GET /me/personal/reports` spending for 2026-12.
  - Review Focus 1: back-dated 2026-03-01 → 2026-09-01 returns immediately: status `matured`, three rows dated 03-01 / 09-01 / 09-01, balance = start + interest.
  - Review Focus 3: amount = balance + 1 → 422 `Deposit exceeds wallet balance`; amount = balance → 201.
  - everyday wallet → 422 `Deposits need a VND saving wallet`; USD saving wallet → same.
  - `POST /me/personal/transactions` expense into saving wallet → 422 `Saving wallets only take deposits`; income and transfer still 201.
  - Review Focus 4: PATCH and DELETE `/me/personal/transactions/<depositTxId>` → 409; same for `principalTxId`; PATCH on `interestTxId` → 200.
  - close early: status `closed_early`, one principal row dated today, no interest row, balance back to pre-deposit.
  - DELETE active deposit → 204, deposit row gone, balance restored; DELETE a matured one → 409.
  - PATCH endDate on active deposit → interest recomputed in the view.
- [ ] **Step 2: Run** `npx nx run @cc/api:test -- test/personal-term-deposits.test.ts` → FAIL.
- [ ] **Step 3: Implement** `termDeposits.ts`, the two guards, and mount the routes.
- [ ] **Step 4: Run** the new file and `test/personal-entries.test.ts`, `test/personal-saving-wallets.test.ts` → PASS (existing tests unchanged; if one writes an expense into a saving wallet, report it rather than editing it).
- [ ] **Step 5: Commit** `feat(api): term deposit routes and saving-wallet guard`.

### Task 4: Hourly maturity job and reminders

**Files:**
- Create: `apps/api/src/personal/termDepositJob.ts`, `apps/api/src/notifications/push/depositMessages.ts`
- Modify: `apps/api/src/index.ts` (call `runTermDeposits(env, now)` in the `'15 * * * *'` branch), `apps/api/src/notifications/push/store.ts` (`allSubscriptionsForUser(db, userId)`)
- Test: `apps/api/test/term-deposit-job.test.ts`

**Interfaces:**
- Consumes: `maturityStmts` (Task 3), `sendToSubscriptions`, `vnDate`, settings columns (Task 2).
- Produces: `runTermDeposits(env: Env, now: Date, deps?: { send?: typeof sendToSubscriptions }): Promise<{ matured: number; reminded: number }>` with `TERM_DEPOSIT_STATEMENT_BUDGET = 45`.
  - Maturity: active deposits with `end_date <= vnDate(now)` for users with the personal area on, oldest first, up to the budget; each one's rows + `status='matured'` in one `commitPersonalWrite`; skip if already not active (re-read in the batch's WHERE). Runs every hour.
  - Reminders only when `now.getUTCHours() === 2`: for users with `deposit_reminders = 1`:
    - before: status `active`, `today < end_date`, `depositDays(today, end_date) <= days`, `reminded_before_for IS NOT end_date`, and `vnDate(created_at) <= end_date − days` (a deposit created inside the window gets no "before" reminder). `{n}` in the title = `depositDays(today, end_date)`.
    - on the day: matured deposits with `end_date = today` and `reminded_day_for IS NOT end_date`.
    - set `reminded_*_for = end_date` after sending (even with no devices, so it isn't retried).
  - Messages (`depositMessages.ts`, clip with `MAX_TITLE`/`MAX_BODY`):
    - before: title `Còn {n} ngày: tiết kiệm đáo hạn`, body `{dd/mm} về ví {wallet} {returnAmount}. Lên kế hoạch dùng khoản này nhé.`
    - day: title `Hôm nay tiết kiệm đáo hạn`, body `Đã ghi {amount} gốc + {interest} lãi vào ví {wallet}. Chạm để xem hoặc sửa tiền lãi.`
    - `url: /wallets/<walletId>`, `tag: deposit-<id>-before|day`. Amounts formatted like `1.246.575₫`.

- [ ] **Step 1: Write failing tests** (inject a fake `send` that records payloads):
  - Review Focus 2: an active deposit ending 2026-12-20; `runTermDeposits(env, new Date('2026-12-22T03:00:00Z'))` matures it with rows dated 2026-12-20; a second run changes nothing (row count same).
  - Review Focus 5: `new Date('2026-12-19T18:30:00Z')` matures a deposit ending 2026-12-20.
  - Before-reminder: end 2026-12-20, days 5, `now = 2026-12-15T02:10:00Z` → one payload with title `Còn 5 ngày: tiết kiệm đáo hạn`; rerun → none; `now` at 03:10Z → none; `deposit_reminders = 0` → none.
  - Re-arm: after the before-reminder, PATCH endDate to 2026-12-22, run at 2026-12-17T02:10Z → one more before-reminder.
  - Created inside the window (created 12-18, end 12-20) → no before-reminder, gets the day reminder at 2026-12-20T02:10Z.
  - Back-dated matured-at-create deposit → no reminders.
- [ ] **Step 2: Run** `npx nx run @cc/api:test -- test/term-deposit-job.test.ts` → FAIL.
- [ ] **Step 3: Implement** the job, messages, store helper and the cron call.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): term deposit maturity job and reminders`.

### Task 5: Loan planner and notification settings API

**Files:**
- Modify: `apps/api/src/personal/contractLoanPlanner.ts` (`loadPlannerContext` + planner response), `apps/api/src/notifications/settingsRoutes.ts`
- Test: `apps/api/test/personal-contract-loan-planner-deposits.test.ts`, extend nothing existing (new file `apps/api/test/notification-settings-deposits.test.ts`)

**Interfaces:**
- Consumes: `depositReturnsBy`, `DepositReturnView`, new planner fields (Task 1).
- Produces:
  - In the `savedByLoanId` loop, a fund wallet's pot for a loan's next bill = free balance + `depositReturnsBy(activeDepositsOfWallet, nextInterestDate)`; deposits are consumed by the earliest bill they can reach (same earliest-first order).
  - `lockedAfterNextBill` on each loan view = the earliest active deposit of its fund wallet with `endDate > nextInterestDate` (amount = `returnAmount`), else null.
  - `upcomingReturns` = all active deposits of the user, by `endDate`, `termMonths` = whole months between start and end when exact, else null.
  - Settings GET returns `depositReminders` (default true) and `depositReminderDays` (default 5); PATCH validates boolean and integer 1–30 (`depositReminderDays must be 1-30`).
  - The allocation suggestion that calls `loadPlannerContext` gets this for free; no other change there.

- [ ] **Step 1: Write failing tests**:
  - loan with next interest bill 2026-12-15 of 13_000_000, fund wallet free 12_400_000, deposit ending 2026-12-20 returning 51_253_425 → `saved` 12_400_000 and `lockedAfterNextBill = { amount: 51_253_425, endDate: '2026-12-20' }`.
  - same with deposit ending 2026-12-10 → `saved` 13_000_000 (the bill), `lockedAfterNextBill` null.
  - `upcomingReturns` lists active deposits only, sorted.
  - settings: GET defaults; PATCH `{ depositReminderDays: 7 }` persists; `0` and `31` → 422.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both files plus `test/personal-contract-loan-planner.test.ts`, `test/personal-allocation-loan-summary.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(api): planner counts deposits from their end date; deposit reminder settings`.

### Task 6: Web data hooks and copy

**Files:**
- Create: `libs/web/data-access/src/termDeposits.ts`
- Modify: `libs/web/data-access/src/push.ts` or the file that owns `useNotificationSettings` (new fields pass through), `libs/web/i18n/src/vi.ts`, `libs/web/i18n/src/en.ts`
- Test: `libs/web/data-access/src/__tests__/term-deposits-hooks.test.tsx`

**Interfaces:**
- Produces: `useDeposits(walletId?: string, opts?: { enabled?: boolean })`, `useCreateDeposit()`, `useUpdateDeposit()`, `useCloseDeposit()`, `useDeleteDeposit()`. Every mutation invalidates the deposits, wallets/wallet-details, personal list/summary and loan planner query keys (reuse the keys `useCreateEntry` invalidates plus the planner's).
- i18n keys (vi first, en second):
  - `personalEntry.depositTab` Gửi tiết kiệm / Deposit
  - `personalEntry.depositOnlyHint` Ví tiết kiệm chỉ ghi chi là khoản gửi có kỳ hạn. / A saving wallet only records term deposits as spending.
  - `deposit.rate` Lãi suất / Interest rate · `deposit.ratePerYear` {rate} %/năm / {rate}%/year · `deposit.startDate` Ngày gửi / Start date · `deposit.endDate` Ngày đáo hạn / End date · `deposit.term` Kỳ hạn / Term · `deposit.months` {n} tháng / {n} mo · `deposit.pickDate` hoặc chọn ngày / or pick a date
  - `deposit.summaryTitle` Ngày {date} tiền tự về lại ví: / On {date} the money comes back: · `deposit.principal` Tiền gốc / Principal · `deposit.interestEstimate` Lãi (ước tính) / Interest (estimate) · `deposit.notCounted` Đến lúc đó, khoản này không tính vào số dư ví. / Until then it isn't counted in the wallet balance.
  - `deposit.save` Lưu khoản tiết kiệm / Save deposit · `deposit.exceeds` Số tiền gửi lớn hơn số dư ví. / The deposit is more than the wallet balance.
  - `wallet.lockedLine` Đang gửi tiết kiệm {amount}, chưa tính / {amount} in deposits, not counted · `wallet.depositsTitle` Đang gửi · {n} khoản / In deposits · {n} · `wallet.depositEnds` Đáo hạn {date} / Ends {date} · `wallet.depositMeta` {term} · {rate}%/năm · gửi {start} · `wallet.daysLeft` còn {n} ngày / {n} days left · `wallet.interestLine` +{amount} lãi / +{amount} interest
  - `deposit.closeEarly` Tất toán trước hạn / Close early · `deposit.closeEarlyBody` Tiền gốc về ví hôm nay, không tính lãi. / The principal comes back today, with no interest. · `deposit.delete` Xóa khoản gửi / Delete deposit · `deposit.edit` Sửa / Edit
  - `overview.lockedLine` + {amount} đang gửi tiết kiệm / + {amount} in term deposits
  - `loans.planner.lockedNote` Khoản {amount} đáo hạn {date}, sau kỳ này nên chưa tính. / {amount} ends {date}, after this bill, so it isn't counted. · `loans.planner.upcomingTitle` Tiền tiết kiệm sắp về / Deposits coming back · `loans.planner.upcomingFoot` Gốc + lãi ước tính, về lại ví vào ngày đáo hạn. / Principal + estimated interest, back in the wallet on the end date.
  - `notifications.depositReminders` Tiết kiệm đáo hạn / Deposit end dates · `notifications.depositRemindersDesc` Nhắc trước và đúng ngày đáo hạn / Before and on the end date · `notifications.depositLead` Nhắc trước / Remind me · `notifications.depositLeadDays` {n} ngày / {n} days · `notifications.depositLeadHint` Mặc định 5 ngày. Đúng ngày đáo hạn luôn có một lời nhắc. / 5 days by default. You always get one on the day.
- [ ] **Step 1: Write failing test**: `useCreateDeposit` posts to `/api/me/personal/deposits` with the input and invalidates the wallet details key (mock fetch as the neighbouring hook tests do).
- [ ] **Step 2: Run** `npx nx run @cc/web-data-access:test -- src/__tests__/term-deposits-hooks.test.tsx` → FAIL.
- [ ] **Step 3: Implement** hooks and copy (the i18n key-parity test must stay green).
- [ ] **Step 4: Run** the new test and `npx nx run @cc/web-i18n:test` → PASS.
- [ ] **Step 5: Commit** `feat(web): term deposit hooks and copy`.

### Task 7: Entry page deposit mode

**Files:**
- Create: `libs/web/screens/src/components/deposits/DepositFields.tsx`
- Modify: `libs/web/screens/src/screens/EntryPage.tsx` (tab label, body switch, save branch, hide category grid/tags/event/budget warning/split in deposit mode; filter `HIDDEN_PICKER_CATEGORY_KEYS` out of every category grid)
- Test: `libs/web/screens/src/screens/__tests__/entry-deposit-mode.test.tsx`

**Interfaces:**
- Consumes: Task 1 helpers, Task 6 hooks/copy.
- Produces: `DepositFields(props: { amount: number; walletBalance: number; startDate: string; onStartDate(d: string): void; endDate: string | null; onEndDate(d: string): void; rateText: string; onRateText(t: string): void; error: string | null })` rendering rate field (`text-base`, `inputMode="decimal"`, accepts `5,2` and `5.2` → 520 bps), start date row (existing `EntryDateRow` style), term chips 1/3/6/12 (`aria-pressed`, `min-h-11`, set `endDate = addMonthsClamped(startDate, n)`), end date picker, and the Jade Mist summary (`bg-secondary text-secondary-foreground`, principal + interest in `tabular-nums`). `data-testid`s: `deposit-rate`, `deposit-term-<n>`, `deposit-end-date`, `deposit-summary`.
- Behaviour: deposit mode = selected wallet `kind === 'saving'` && tab `expense` && not editing an existing entry. Tab trigger `entry-tab-expense` keeps its testid and shows `t('personalEntry.depositTab')`. The hint `personalEntry.depositOnlyHint` shows under the tabs in deposit mode. Switching wallet to a non-saving one returns to the normal Chi body keeping the amount. Save calls `useCreateDeposit` with `{ walletId, amount, rateBps, startDate, endDate }`; a 422 `Deposit exceeds wallet balance` shows `deposit.exceeds` via `InlineError` and also blocks client-side when `amount > walletBalance`. Non-VND saving wallet: deposit mode shows only the hint plus a muted line and a disabled save (my call from the spec).

- [ ] **Step 1: Write failing tests** (render with the existing EntryPage test harness and a saving wallet fixture):
  - saving wallet selected → tab label `Gửi tiết kiệm`, no category grid (`fsl-category-grid` absent), three tabs only.
  - tapping `deposit-term-6` with start 2026-12-11 sets end date text `11/06/2027`; summary shows `1.296.438₫` for 50.000.000 at `5,2`.
  - save posts `{ amount: 50000000, rateBps: 520, startDate: '2026-12-11', endDate: '2027-06-11' }`.
  - amount above balance → `deposit.exceeds` shown, no request.
  - switching to an everyday wallet → tab label `Chi`, category grid back, amount kept.
  - everyday wallet's category grid has no `term-deposit`/`term-deposit-return` tiles.
- [ ] **Step 2: Run** `npx nx run @cc/web-screens:test -- src/screens/__tests__/entry-deposit-mode.test.tsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test and all `src/screens/__tests__/entry-*.test.tsx` → PASS.
- [ ] **Step 5: Commit** `feat(web): deposit mode on the entry page for saving wallets`.

### Task 8: Wallet screen, overview line and linked rows

**Files:**
- Create: `libs/web/screens/src/components/deposits/DepositList.tsx`, `libs/web/screens/src/components/deposits/DepositSheet.tsx`
- Modify: `libs/web/screens/src/screens/WalletScreen.tsx`, the overview summary card component (the one rendering "Tổng tiền"), `libs/web/screens/src/screens/TransactionDetail.tsx`
- Test: `libs/web/screens/src/screens/__tests__/wallet-deposits.test.tsx`

**Interfaces:**
- Consumes: `useDeposits`, `useUpdateDeposit`, `useCloseDeposit`, `useDeleteDeposit`, copy (Task 6).
- Produces:
  - Saving wallet screen: under the balance hero a lock-icon line `wallet.lockedLine` when active deposits exist; section `wallet.depositsTitle` with a white `rounded-xl` list (rows per mockup board 2: end date title, meta line, amount, Leaf interest, `Pill` `còn {n} ngày`, accent tone when `n <= depositReminderDays`, neutral otherwise); rows open `DepositSheet`.
  - `DepositSheet` (`Sheet` wrapper): details, **Sửa** (reuses `DepositFields` inside the sheet, saves with `useUpdateDeposit`), **Tất toán trước hạn** (confirm `Modal` with `deposit.closeEarlyBody`), **Xóa khoản gửi** (Lychee-text ghost, confirm).
  - Overview summary card: muted line `overview.lockedLine` when the user has active deposits.
  - `TransactionDetail`: when the transaction is a deposit's `depositTxId`/`principalTxId`, show the deposit summary and a button opening `DepositSheet` instead of edit/delete.
- [ ] **Step 1: Write failing tests**: wallet with two active deposits shows `Đang gửi · 2 khoản`, rows sorted by end date, `còn 9 ngày` pill; close-early confirm calls the close endpoint; detail of a deposit row has no delete button and opens the sheet; overview shows the locked line.
- [ ] **Step 2: Run** `npx nx run @cc/web-screens:test -- src/screens/__tests__/wallet-deposits.test.tsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `saving-wallet.test.tsx` → PASS; `libs/web/screens/src/test/style-guard.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(web): deposits on the saving wallet screen`.

### Task 9: Planner screen notes and reminder setting

**Files:**
- Modify: `libs/web/screens/src/screens/LoanPlannerScreen.tsx`, `libs/web/screens/src/components/NotificationSettingsModal.tsx`
- Test: `libs/web/screens/src/screens/__tests__/loan-planner-deposits.test.tsx`, `libs/web/screens/src/components/__tests__/notification-deposit-setting.test.tsx`

**Interfaces:**
- Consumes: `lockedAfterNextBill`, `upcomingReturns`, settings fields (Task 5), copy (Task 6).
- Produces:
  - Planner: on a loan whose `lockedAfterNextBill` is set, a muted note with a lock icon `loans.planner.lockedNote`; section `loans.planner.upcomingTitle` listing `upcomingReturns` (day + month block, wallet · term, `returnAmount`), footer `loans.planner.upcomingFoot`; hidden when empty.
  - Settings modal: row `notifications.depositReminders` with a switch; row `notifications.depositLead` with −/+ 44px buttons (`aria-label`s), range 1–30, saves on tap like the other switches; hint line.
- [ ] **Step 1: Write failing tests**: planner renders the locked note text with `51.253.425₫` and `20/12`; upcoming section lists returns; settings − from 5 sends `{ depositReminderDays: 4 }`, − at 1 is disabled, switch off sends `{ depositReminders: false }`.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them plus `loan-planner.test.tsx` → PASS. Then `npm run typecheck -- --skip-nx-cache`, `npm run lint`, `npm test` → all green.
- [ ] **Step 5: Commit** `feat(web): planner deposit notes and reminder setting`.
