# One saving counts for several loans

Date: 2026-12-28. Status: design approved by the owner (2026-12-28, item 38); this document adds the details.
Builds on: "link savings to a loan" (#246), "remove Reserve for" (#247).
Plan: `docs/superpowers/plans/2026-12-28-saving-for-several-loans.md`.

![Approved design; the numbers are made up](assets/2026-12-28-saving-for-several-loans.png)

Marks: **(Owner)** = approved by the owner. **(My call)** = decided while writing; the reason follows it.

**Questions for the owner: none.** Three of my calls can be noticed in use, so they are listed here:

- Automatic shares can move between loans later (a bill is paid, a saving is added). "New this month" of a loan moves with them. This follows from "it keeps this up to date".
- Money left after every known bill goes first to a ticked loan with no planned payment, then to the others in the order they were ticked.
- When the money is back in the wallet, the division is fixed. Settling one of the loans after that frees its part and does not move it.

## Goals

- A saving can count for up to 10 loans, and every đồng counts for one loan only (Owner).
- Shares are divided automatically, the loan whose payment comes first is filled first; the person can type amounts instead (Owner).
- Every existing link keeps today's figures (Owner). An older app version cannot drop the extra loans (Owner).

## Non-goals

- Monthly interest payments. Readiness covers yearly bills only today (`planReadiness` filters `annual`), and that stays.
- Moving money, reserving money, or changing payday allocation.
- Changing a saving that has ended. It is read-only today.

## Words used here

- **Saving**: a row in `personal_term_deposits`. **Bill**: the unpaid part (principal + interest) of a yearly obligation dated in the schedule, with payments up to today taken off.
- **Share**: the part of a saving's principal that counts for one loan.
- **First loan**: the loan ticked first. It is the one kept in `loan_id`.
- **Shared saving**: a saving with two or more loans.

## 1. Storage

### Table (migration `0061_deposit_loans.sql`, hand-written, adds only)

```sql
CREATE UNIQUE INDEX `personal_term_deposits_owner_id_uq` ON `personal_term_deposits` (`user_id`,`id`);
--> statement-breakpoint
CREATE TABLE `personal_deposit_loans` (
  `user_id` text NOT NULL,
  `deposit_id` text NOT NULL,
  `loan_id` text NOT NULL,
  `sort_order` integer NOT NULL,
  `typed_amount` integer,
  `final_amount` integer,
  `created_at` text NOT NULL,
  PRIMARY KEY (`deposit_id`,`loan_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`deposit_id`) REFERENCES `personal_term_deposits`(`user_id`,`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`,`loan_id`) REFERENCES `personal_contract_loans`(`user_id`,`id`) ON DELETE cascade,
  CONSTRAINT `personal_deposit_loans_order_check` CHECK (`sort_order` BETWEEN 0 AND 9),
  CONSTRAINT `personal_deposit_loans_typed_check` CHECK (`typed_amount` IS NULL OR (typeof(`typed_amount`) = 'integer' AND `typed_amount` BETWEEN 1 AND 9007199254740991)),
  CONSTRAINT `personal_deposit_loans_final_check` CHECK (`final_amount` IS NULL OR (typeof(`final_amount`) = 'integer' AND `final_amount` BETWEEN 0 AND 9007199254740991))
);
--> statement-breakpoint
CREATE INDEX `personal_deposit_loans_loan_idx` ON `personal_deposit_loans` (`user_id`,`loan_id`);
```

`final_amount` is the share of the principal, fixed when the money comes back (section 3).

### Who holds the truth

| The saving has | `loan_id` | Rows in `personal_deposit_loans` |
|---|---|---|
| no loan | NULL | none |
| one loan | that loan | none |
| two or more | the first loan | one per loan, the first one included |

**Reading rule (one function, used everywhere):** the loans of a saving are `loan_id`, then the rows in `sort_order`, without repeats. For an active saving, archived loans are left out.

- **Old links do not move (My call):** a single link stays only in `loan_id`, so there is nothing to backfill, today's rows give today's figures, and a write by the old Worker while the new one deploys cannot disagree with the table.
- **Rows never lose to `loan_id` (My call):** if an old Worker clears or changes `loan_id`, the rows still list the extra loans.
- Only settling, editing the loans, or deleting the saving or the account removes rows. The migration removes nothing.

### An old app version still open on a phone

What it reads: `loanId` is the first loan, as before. It shows one name, and each loan's page shows the right share, because the server divides.

What its PATCH may change (it sends `loanId`, never `loans`):

| Old app sends | Result on a shared saving |
|---|---|
| no `loanId` | loans unchanged |
| `loanId: null` | only the first loan is removed; the next one becomes first |
| the current first loan | loans unchanged |
| another loan already linked | that loan becomes first; the old first loan is removed; the rest stay |
| a loan not linked yet | it replaces the first loan in place and takes over its typed amount; the rest stay |
| a new `amount` on typed shares | saved; the saving is marked as needing a new division (section 3) |

With fewer than two loans, `loanId` works exactly as today.

### Rolling back

Put the old Worker back; leave the table. It reads `loan_id`, so a shared saving counts in full for its first loan and not for the others. Nothing is lost or counted twice, and the rows work again when the new version returns. D1 Time Travel is only for damaged data, because it also undoes everything people entered since.

## 2. The automatic division

One pure function, `divideSavings(plan)` in `@cc/core-loans`. The API uses it for the figures and the web uses it for the live preview, so both always agree.

```ts
export interface PlanBill { id: string; date: string; amount: number }             // unpaid yearly bill, > 0
export interface PlanLoan { id: string; name: string; outstandingPrincipal: number; bills: PlanBill[] }
export interface SavingLink { loanId: string; typedAmount: number | null }
export interface PlanSaving { id: string; walletId: string; amount: number; endDate: string; createdAt: string; links: SavingLink[] }
export interface PlanReturned { depositId: string; loanId: string; walletId: string; amount: number; returnedOn: string }
export interface LoanSavingsPlan { today: string; loans: PlanLoan[]; savings: PlanSaving[]; returned: PlanReturned[] }
export interface SavingShare { loanId: string; amount: number; billDate: string | null }
export interface DividedSaving { shares: SavingShare[]; incomplete: boolean }
export function divideSavings(plan: LoanSavingsPlan): Map<string, DividedSaving>;  // key: saving id
```

### The rule

A bill's **day** is its date, or today when it is overdue, because money available today can still pay it.
Money is **on time** for a bill when it is available on or before that day.

**First, everything that has no choice** is given to its loan: returned money, savings with one loan (the full amount), and typed shares.

**Then each automatic shared saving**, one at a time. Order: earliest end date, then fewer loans, then `createdAt`, then id. For each one:

1. **Bills it is on time for**, over all its loans, by day, then date, then ticked order, then bill id. Each takes what it still lacks: all bills of that loan up to and including this one, minus the loan's money that is available by that day.
2. **Bills it is too late for**, in the same order. Each takes what is still unpaid after all the loan's money.
3. **What is left:** loans with no bill first, then the others, in ticked order, each up to its outstanding principal minus the money it already has.
4. Anything still left goes to the first loan.

Reasons, one line each:

- **Which bills count:** unpaid yearly bills, because only those are covered by savings today.
- **Arrears inside step 1:** `planReadiness` pays a loan's old shortfall before its next bill, so a share has to include it or the two would disagree.
- **Late money goes last (step 2):** the money never counts for a payment it misses (Owner), but the debt is still owed. Readiness keeps showing the shortfall for that bill.
- **No-choice money first:** a saving for one loan only cannot help another, so the flexible savings fill the gaps around it.
- **Loan with no schedule or nothing due:** it gets nothing before step 3, because there is no date to be ready for.
- **Principal already paid (0 left) but not settled:** its remaining bills are ignored and it gets nothing, unless all the loans are like that.
- **Settled or archived:** it is no longer a loan of an active saving, so its share goes to the others by itself.
- **Rounding:** steps only take the smaller of two whole numbers and subtract, so there are no fractions and shares always add up to the saving.
- **Sums:** use `BigInt` inside, as `loanReadiness.ts` does, and throw `RangeError` when a result is not a safe integer.

A saving with one loan always gets its full amount, whatever is typed or due. That is today's behaviour.

**Known limit:** the order above is simple to explain but not always the best possible one with three or more savings that share different sets of loans. The person can type amounts in that case.

### The payment a share is shown with (`billDate`)

- Share of 0: null.
- Automatic: the first bill this share gave money to, step 1 before step 2; null when it only got money in step 3 or 4.
- Typed, or one loan: the loan's earliest unpaid bill that is not covered on time by its returned money and its one-loan and typed savings that come earlier in the saving order; null when there is none.

### Typed amounts

Typed shares are used in ticked order until the saving's amount is used up, so they can never add up to more than the saving. `incomplete` is true when the typed amounts do not add up to the saving. The part that nobody has claimed counts for no loan until the person divides again.

A saving is typed when at least one link has a typed amount. When only one loan is left, it gets everything and nothing is incomplete.

### Interest and other splits

```ts
export function splitByShares(total: number, shares: readonly number[], whole: number): number[];
```

Part `i` = `floor(total × sum(shares[0..i]) / whole) − floor(total × sum(shares[0..i−1]) / whole)`, in `BigInt`. When the shares add up to `whole`, the parts add up to `total` exactly.

### Loading, speed and consistency

Shares of one loan depend on every loan it is connected to through shared savings. `loadSavingsGroup(db, userId, today, loanId | null)` in `apps/api/src/personal/loanSavings.ts`:

1. Reads all of the person's linked savings and link rows in one batch of two queries, both by `user_id` index.
2. Finds the connected loans in memory: follow savings that are active, or came back within 31 days (`RETURNED_DAYS`). The requested loan is always in the group. Other archived loans are left out. `null` means all active loans.
3. Loads those loans in one batch with a fixed number of statements, however many loans there are. `loadLoanHistories(db, userId, ids)` runs the same 8 queries as `loadLoanHistory`, with `loan_id IN (SELECT value FROM json_each(?))`, so ids use one bound parameter. Payments with their wallets are one more query.
4. Reads wallet balances only when money came back within 31 days, as today.

A loan with no shared saving is a group of one: it loads what it loads today plus one small query.

**Simultaneous writes:** keep the existing pattern. Read the write version, load everything, read the version again, and retry up to 3 times, then 409. Every write that stores shares runs under `requireWriteVersion`, so it never stores a division based on old data.

## 3. Returned money, interest, payments, "new this month"

### The division is fixed when the money comes back

At the end date (the hourly job, or a saving entered or edited to end in the past) and on closing early, the write that returns the money also stores `final_amount` for each loan. It is the division at that moment. Reason: if shares kept moving, paying loan A would shrink A's need, move its share to B, and use A's money twice.

- Each loan's returned money = `splitByShares(amount + credited interest, final shares, amount)`. The interest is read from its entry, so correcting that entry corrects the parts.
- An ended shared saving without `final_amount` (closed by an old Worker) counts in full for its first loan. That is what the old version showed, and it cannot count twice.
- Between the end date and the job, the saving is still active and divided as usual.

### `loanSavings` works on a group of loans

`libs/api/domain/src/loanSavings.ts` keeps its events (returns, payments, openings; same order and 31-day rule) and gets loans:

- **Return:** adds one amount per loan, in ticked order.
- **Payment of a loan:** uses only that loan's returned money. It never touches another loan's part (Owner).
- **Opening a new saving from the wallet's own cash:** the returned money of its loans is used first. When its shares are fixed (one loan, typed, or ended), each loan's own money goes first, up to its share, then the rest in ticked order. When it is automatic, ticked order is used. Within one loan, the oldest returned money goes first. What is not covered by returned money is **new money**. This uses the saving's total and not its automatic shares, because those shares depend on how much returned money is left.
- **New this month, per loan:** `splitByShares(new money of the saving, its shares, amount)`. Unused returned money of the same saving is taken off per loan, as today.
- **Wallet balance limit:** one balance is shared by the whole group. Newest return first; within the same return, the loan whose first unpaid bill is earliest comes first. So two parts of one saving can never count more than the wallet holds.

A group of one loan gives exactly today's result for every input. Known limit, unchanged: two loans that share no saving are still checked against the same wallet balance separately.

Order of calculation: returned money left → `divideSavings` → new this month.

### Changes

| Event | Automatic | Typed |
|---|---|---|
| Amount edited | shares follow | the form does not save until the amounts add up (Owner); the server refuses `loans` that do not add up |
| Amount edited by an old app | shares follow | saved, `incomplete`, "Needs dividing" is shown |
| Closed early, or ended | shares fixed, then as returned money | the same; an unclaimed part stays unclaimed |
| A loan is settled, two or more left | shares follow | `incomplete`: divide again (Owner) |
| A loan is settled, one left | the last loan gets everything | the same |
| A loan is settled after the money came back | its part is free money in the wallet; the other parts do not change | the same |

**Settling** works in SQL inside the existing guarded write, for active savings only: (1) where `loan_id` is this loan, set it to the first other row whose loan is not archived, or NULL; (2) delete this loan's rows; (3) delete the last row of savings that have only one row left.

**Save again** ticks every loan that is still active (Owner). An automatic saving stays automatic. A typed one is filled with `splitByShares(new amount, final shares of the loans still active, sum of those shares)`.

## 4. API

`TermDepositInput` gets `loans?: { loanId: string; amount?: number | null }[]`, in ticked order.

- Omitted: `loanId` works as in section 1. Present: it replaces all the loans. `[]` unlinks.
- The new web also sends `loanId` = the first loan or null, so an old Worker still saves one link. When both are sent and differ, 422.
- All amounts absent or null = automatic. All present = typed; whole numbers ≥ 1 that add up to `amount`, else 422 with reason `depositSharesDontAddUp`. A mix = 422. With one loan, the amount is ignored.

`TermDepositView` gets `loanLinks?: { loanId: string; typedAmount: number | null; finalAmount: number | null }[]`, by the reading rule. `loanId` = `loanLinks[0]?.loanId ?? null`. The web reads old cached data with `depositLinks(d) = d.loanLinks ?? (d.loanId ? [that one] : [])`.

`GET /me/personal/loan-savings` returns `LoanSavingsPlan` for all active loans. One request feeds the picker and the live preview; typing an amount needs no request.

`GET /me/personal/loans/:id/readiness` keeps every field; amounts are this loan's share. New optional fields:

- on a holding: `savingAmount`, `sharedWith: { id, name }[]`, `needsDivision`
- on a returned saving: `savingAmount`, `sharedWith`

They are present only for shared savings. A share of 0 is listed, so a link is never invisible.

### Security and limits

- Every query filters by `user_id`; the composite foreign keys also make it impossible to link a loan or saving of someone else. Another person's loan = 404, an archived loan = 422, as today. Loans already on the saving are not checked again.
- At most 10 loans per saving, no repeats, ids up to 128 characters.
- Whole safe integers only. Sums are checked before the write.
- `requestId` works as today. `loans` is part of the fingerprint and stays `undefined` when not sent, so an older client's fingerprint does not change.

### Other readers of the link, checked

| Reader | Change |
|---|---|
| `termDepositJob.ts` | stores final shares; statement budget (45) must still hold |
| `loanSettings.ts` settle | section 3 |
| `purgeUsers.ts` | the new table goes in `PERSONAL_TABLES` before `personalContractLoans` |
| `contractLoans.ts` delete | none: it refuses loans with settings, and only those can be linked |
| Reminders, payday allocation, import, sync, inbox, wallets, group merges | none: they never read a saving's loan |
| Exports | none exist for savings |
| Web caches | none: `DEPOSITS_KEY` and `LOANS_KEY` are already refreshed after each write; the new query sits under `LOANS_KEY` |
| Zalo Mini App | same screens; an old bundle behaves as "an old app version" |
| `scripts/seed-local.mjs` | one shared saving is added |

## 5. Screens and texts

Copy lives in `libs/web/loans/src/copy/{vi,en}.ts`. Amounts use `formatMoney`, dates `dd/MM/yyyy`. Names are joined with commas and a final "và" / "and".

### Saving form (new, and edit in `DepositSheet`)

`DepositLoanRow` stays the entry point. No loan, one loan, and the "tap once when there is only one loan" shortcut look and work as today, with the same texts and test ids.

With two or more loans the card shows a title, a divided bar, one row per loan (dot, name, bill date, share) and a hint. The whole title row opens the picker and carries the edit icon, not the word "Sửa" from the picture, because the owner prefers icons for editing. The ✕ removes all loans.

| Key | Vietnamese | English |
|---|---|---|
| `depositLoans.title` | Để dành cho {count} khoản vay | Saving for {count} loans |
| `depositLoans.edit` (screen reader) | Đổi khoản vay | Change loans |
| `depositLoans.removeAll` (screen reader) | Bỏ tất cả khoản vay | Remove all loans |
| `depositLoans.bill` | kỳ {date} | payment due {date} |
| `depositLoans.rest` | chưa cần cho kỳ nào | not needed for a payment yet |
| `depositLoans.autoHint` | Tự chia: kỳ nào đến trước được đủ trước. Mỗi đồng chỉ tính một lần. | Divided automatically: the payment that comes first is filled first. Every đồng counts once. |
| `depositLoans.typedHint` | Chia theo số tiền bạn nhập. Mỗi đồng chỉ tính một lần. | Divided by the amounts you typed. Every đồng counts once. |
| `depositLoans.mismatch` | Đã chia {shared}, khoản gửi là {amount}. Hãy chia lại trước khi lưu. | You divided {shared}, but the saving is {amount}. Divide it again before saving. |
| `depositLoans.divideAgain` | Chia lại | Divide again |
| `depositLoans.previewError` | Chưa tải được cách chia. Bạn vẫn có thể lưu, app sẽ tự chia sau. | Couldn't load the division. You can still save, and it will be divided later. |

Before an amount is typed, the rows show names and no shares.

### Picker

A `Sheet` with one row per active loan: `Label` around `ui/checkbox`, the name, and what the loan still needs. From two ticks on, "Cách chia" appears: a `ChoiceGroup` with two choices. "Tự nhập số tiền" shows an `AmountField` per ticked loan, filled with the automatic shares. "Xong" applies the change; closing the sheet any other way changes nothing. Unticking everything and tapping "Xong" removes the link.

What a loan still needs = the shortfall of its next unpaid bill, without the saving being edited. It is 0 when that bill is covered on time, even if a later one is not.

| Key | Vietnamese | English |
|---|---|---|
| `depositLoans.pick` | Để dành cho khoản nào? | Which loans is this for? |
| `depositLoans.missing` | còn thiếu {amount} | {amount} short |
| `depositLoans.enough` | đã đủ | covered |
| `depositLoans.noBill` | chưa có kỳ trả | no payment planned |
| `depositLoans.how` | Cách chia | How to divide |
| `depositLoans.auto` | Tự chia | Automatic |
| `depositLoans.typed` | Tự nhập số tiền | Type amounts |
| `depositLoans.amountFor` | Số tiền cho {name} | Amount for {name} |
| `depositLoans.left` | Còn {amount} chưa chia. | {amount} left to divide. |
| `depositLoans.over` | Vượt {amount} so với khoản gửi. | {amount} more than the saving. |
| `depositLoans.zero` | Nhập số tiền cho {name}, hoặc bỏ chọn khoản này. | Type an amount for {name}, or untick it. |
| `depositLoans.amountFirst` | Nhập số tiền gửi trước, rồi chia. | Enter the saving amount first, then divide it. |
| `depositLoans.limit` | Chọn tối đa {count} khoản vay. | Choose up to {count} loans. |
| `depositLoans.done` | Xong | Done |

The server's refusal needs one more text, in `libs/web/i18n/src/{vi,en}.ts`: `validation.depositSharesDontAddUp` = "Số tiền chia cho các khoản vay chưa bằng khoản gửi." / "The amounts for the loans don't add up to the saving."

"Xong" is disabled while typed amounts do not add up, and the reason is the text above it. Without a saving amount, "Tự nhập số tiền" is disabled and `amountFirst` is shown. At 10 ticks the other boxes are disabled and `limit` is shown.

### Warnings that name the loan

For each ticked loan: the first bill that is not covered when this saving is left out. If the saving ends after it, the loan is late. With one loan this is exactly when today's warning appears, and the old text stays. With several loans, one box per late loan:

| Key | Vietnamese | English |
|---|---|---|
| `depositLoans.late` | Đáo hạn sau kỳ của {name} ({date}). Khoản gửi không kịp trả kỳ đó. | Ends after the payment for {name} ({date}). It will be too late for that payment. |
| `depositLoans.lateOthers` (added to the last box, if any loan is on time) | {names} vẫn kịp. | {names}: still on time. |

A warning never blocks saving.

### Loan page (`LoanReadinessCards`)

A shared saving shows the share as its amount. Single savings look as today.

| Key | Vietnamese | English |
|---|---|---|
| `loanSavings.part` | Khoản gửi {amount} | Saving of {amount} |
| `loanSavings.partMeta` | đáo hạn {date} · dùng chung với {names} | ends {date} · shared with {names} |
| `loanSavings.needsDivision` | Khoản gửi này chưa chia hết. Mở ví để chia lại. | This saving is not fully divided. Open the wallet to divide it. |
| `loanSavings.returnedPart` | {amount} trong {total} đã về ví {wallet} ngày {date}, sẵn sàng cho kỳ trả tới. Dùng chung với {names}. | {amount} of {total} came back to {wallet} on {date}. It is ready for the next payment. Shared with {names}. |
| `loanSavings.saveAgainAll` | Gửi lại cho cả {count} khoản vay | Save again for {count} loans |

`count` = loans of that saving still active. With one left, the button says "Gửi lại" / "Save again".

### Settling a loan

In the settle sheet, for shared active savings. `amount` = this loan's shares, `names` = the loans that stay. The existing `settleUnlinks` line is shown only when the loan also has savings of its own.

| Key | Vietnamese | English |
|---|---|---|
| `loanSavings.settleMoves` | Phần {amount} trong khoản gửi dùng chung sẽ chuyển sang {names}. | Its {amount} share of shared savings will move to {names}. |
| `loanSavings.settleDivide` (typed, two or more left) | Bạn đã tự nhập số tiền, nên cần chia lại khoản gửi dùng chung sau khi tất toán. | You typed the amounts, so you need to divide the shared saving again after settling. |
| `loanSavings.settledMoved` (message afterwards) | {name} đã trả xong. Phần {amount} chuyển sang {names}. | {name} is paid off. Its {amount} share moved to {names}. |

### Lists and the saving's own sheet

| Where | Key | Vietnamese | English |
|---|---|---|---|
| Saving row, wallet page and entry details | `depositLoans.pill` | {count} khoản vay | {count} loans |
| The same row, when incomplete | `depositLoans.needsDivision` | Cần chia lại | Needs dividing |
| Close early and delete | `depositLoans.stopsCounting` | Khoản này sẽ không còn tính là tiền để dành cho {names}. | It will no longer count as saved for {names}. |

The sheet lists one row per loan, a link to the loan with its share. An ended saving shows the fixed parts with interest and "Gửi lại cho cả {count} khoản vay".

### Narrow screens, keyboard, screen readers

- 320 px: names wrap and never cut off; the amount goes under the name when it does not fit; no sideways scrolling. The two "Cách chia" choices stack below 360 px. Touch targets are at least 44 px, fields 16 px.
- Keyboard: Tab goes ticks → choice → amounts → "Xong". Space ticks. Escape closes without changes, and focus returns to the card.
- Each checkbox is named "{loan}, còn thiếu …". The bar and dots are hidden from screen readers, because the rows say the same in text. Colour is never the only sign.
- Sums and warnings use `role="status"`. The live shares are not announced on every key press.
- Bar colours: `bg-primary`, `bg-warning`, `bg-avatar-2`, `bg-avatar-3`, `bg-avatar-4`, then `bg-chart-other`. No raw hex.

## 6. Worked examples (these become tests)

Today is 2026-12-28. Amounts are in millions of đồng. H = house loan, C = car loan, ticked H then C unless noted. Principal left: H 500, C 300. The division examples were run through a draft of the rule on 2026-12-28.

### Division

| # | Loans and savings | Shares |
|---|---|---|
| D1 | H 60 on 15/07/2027, C 85 on 01/09/2027; saving 100 ends 28/06/2027 | H 60, C 40 (C is 45 short). Same shares when C is ticked first |
| D2 | Two years: H 60 on 15/07/2027 and 15/07/2028, C 85 on 01/09/2027 and 01/09/2028; saving 220 ends 28/06/2027 | H 120, C 100 (60, 85, 60, then 15 for C's second bill) |
| D3 | Ends between two bills: C 85 on 01/06/2027, H 60 on 15/07/2027; saving 100 ends 28/06/2027 | H 60, C 40; warning names C and 01/06/2027, H is on time; C's bill still shows 85 short |
| D4 | Three savings, bills as D1: S1 50 ends 01/06/2027 for H+C; S2 30 ends 20/08/2027 for H+C; S3 40 ends 01/05/2027 for H only | S3: H 40. S1: H 20, C 30. S2: H 0, C 30. H full, C 25 short |
| D5 | D1, but H has 0 principal left and its 60 bill is still in the schedule | H 0, C 100 |
| D6 | D1, and H is settled | C 100 |
| D7 | D1 typed H 30, C 70 | H 30, C 70 |
| D8 | D7, then an old app lowers the amount to 80 | H 30, C 50, incomplete |
| D9 | Typed H 50, X 30, C 20; X is settled | H 50, C 20, 30 unclaimed, incomplete |
| D10 | Typed H 50, X 50; X is settled | H 100 |
| D11 | C 85 on 01/09/2027, N has no schedule and 400 principal; saving 100, ticked C, N | C 85, N 15 |
| D12 | Principal left H 70, C 90; bills as D1; saving 200 | H 110, C 90 (60 + 85, then 10 + 5, then 40 to the first loan) |
| D13 | Bills as D1, H already has 25 returned money; saving 50 ends 28/06/2027 | H 35, C 15 |
| D14 | Both bills on 15/07/2027, saving 100 ends that day, ticked C, H | C 85, H 15 |
| D15 | H 60 overdue since 01/12/2026, C as D1; saving 100 ends 28/06/2027 | C 85, H 15 |
| D16 | D1 after H's 2027 bill is paid from salary; H's next bill is 60 on 15/07/2028 | C 85, H 15 |
| D17 | One saving of 100 for H only | H 100, whatever the bills are |

### Splits

| Total | Shares of whole | Parts |
|---|---|---|
| 102,600,000 | 60,000,000 and 40,000,000 of 100,000,000 | 61,560,000 and 41,040,000 |
| 100 | 1, 1, 1 of 3 | 33, 33, 34 |
| 10 | 3, 3, 3 of 9 | 3, 3, 4 |

### Returned money (D1, closed on 27/06/2027 with 2,600,000 interest, wallet otherwise empty)

| # | What happens | Result |
|---|---|---|
| R1 | Nothing yet | H 61,560,000; C 41,040,000 ready |
| R2 | H's bill of 60,000,000 is paid from this wallet on 15/07/2027 | H 1,560,000; C still 41,040,000; the wallet holds 42,600,000 |
| R3 | Instead, 50,000,000 is spent on something else | H 52,600,000; C 0 (H's bill is first; the wallet holds 52,600,000) |
| R4 | Instead, 7,400,000 is added and 110,000,000 is saved again on 01/07/2027 for both, ending 14/07/2027 | Shares H 60,000,000, C 50,000,000; new this month H 4,036,363, C 3,363,637; no returned money left |
| R5 | Instead, C is settled | H still 61,560,000 |
| R6 | A new saving as D1 opened this month with new money | new this month H 60,000,000, C 40,000,000 |

### Old links

| # | Check |
|---|---|
| O1 | Every existing test in `loan-savings.test.ts`, `loan-linked-savings.test.ts` and `loan-readiness.test.ts` passes with unchanged expected figures |
| O2 | Shared saving H, C, N. Old PATCH `{loanId: H}` → H, C, N (unchanged). `{loanId: null}` → C, N. `{loanId: N}` → N, C. `{loanId: X}` → X, C, N. `{note}` → H, C, N |
| O3 | A row with only `loan_id`, written after the migration, is read as one loan with the full amount |
| O4 | An ended shared saving without `final_amount` counts in full for the first loan and 0 for the others |
