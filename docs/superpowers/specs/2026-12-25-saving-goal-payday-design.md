# One saving goal, used by payday

Date: 2026-12-25. Status: approved by the owner (2026-12-25). Reviewed by a builder check (2026-12-25); the owner answered its questions the same day.
Builds on: `2026-12-20-bank-loans-and-reservations-design.md` (loans and reservations) and the allocation plan `docs/superpowers/plans/2026-11-29-distribution-and-payday-suggestion.md` (#122).

Marks: **(Owner)** = the owner said it. **(Shown)** = my proposal in chat; the owner answered "looks right". **(My call)** = decided while writing, not yet seen by the owner.

## Why

Wallet edit ends with a block called "Use for allocation / Is a fund". The owner did not recognise it. It appears on every wallet, does not explain itself, saves separately from the form, and does nothing in some combinations.

Saving wallets already have a goal (amount and date) with a progress card, but the payday suggestion never reads it. So one saving wallet can hold two targets, and only the hidden one affects payday.

The owner needs saving wallets for four reasons only (Owner): saving to buy something, an emergency fund, investment (money waiting to buy assets, or bank saving), and saving up to pay a loan.

## Goals

- One goal per saving wallet, and payday uses it.
- The "Use for allocation" block leaves wallet edit (Owner).
- One generic setup covers all four reasons. The person never picks a type (Owner).
- Little configuration, with tips behind a small info icon (Owner).

## Non-goals

- Bringing back loan-specific payday suggestions, which were retired in #200.
- Several goals in one wallet, repeating goals, or a goals dashboard.
- Changing reservations, term deposits, or how the plan's percentages are set.

## Anti-goals

- A purpose picker, or tips that behave like one.
- A goal that silently does nothing.
- Starting to save again for something already bought.

## The rule

**The plan decides the share, and a goal says when to stop. A date is the one thing that asks for a specific amount.** (Shown)

| Goal on the saving wallet | What payday does |
|---|---|
| None | The plan's share, no limit |
| Amount, no date | The plan's share until full; starts again if money is taken out (Owner) |
| Amount + date | The amount needed each payday to get there on time. Once reached, the goal is finished (Owner) |

### Correction: loans

In chat I showed a fourth row: a wallet picked as a loan's fund follows what the loan needs. **That was wrong.** #200 retired both the fund wallet screen and loan lines in the suggestion. Loans now use reservations.

So a wallet used to save for a loan has no special case (Owner: loans are already handled as events and managed in the Recurring settings). Give it a goal like any other wallet: the next payment and its date. Reserving that money for the loan is still done separately, as today.

## The four reasons, with no type

| Reason | Setup |
|---|---|
| Buy something | Amount + date |
| Emergency fund | Amount, no date, and a share in the plan |
| Investment or bank saving | No goal |
| Pay a loan | Amount + date of the next payment |

## Payday calculation

### What counts as saved (My call)

- Saved = the wallet's cash plus the principal of its active term deposits. Opening a deposit lowers the cash balance, so without this an emergency fund placed in a bank deposit would look empty and payday would refill it.
- Reserved cash counts, because it is still in the wallet.
- Transfers accepted but not yet confirmed do not count, as today.
- Missing = goal amount minus saved, never below 0.
- The goal is in the wallet's currency and suggestions are in VND. Convert missing with the rate the wallet summary already uses. With no rate, payday treats the wallet as having no goal, and the goal line says so.
- The progress card uses the same saved figure.

### Goals with a date

- Need = missing divided by the paydays left, rounded up to the plan's rounding step, never more than missing.
- Paydays left come from the plan's trigger: occurrences of its recurring rule, or of its fixed day of the month, from today to the goal date, both included. With neither, estimate monthly. At least 1.
- Order (My call): fixed amounts, then bills, then recurring transfers and buys into plan lines, then dated goals, then the percentages. Bills and transfers that happen on their own must not go short for a goal. Those transfers still count toward their own line's share, as today. If there is not enough for every dated goal, the earliest date goes first.
- There is no cap. The hidden 50% "priority" cap goes away (Shown).
- It works even if the wallet is not in the plan (Shown), but a plan must exist, because suggestions need one.
- The wallet gets no percentage share on top (Shown). Leave it, and the money it holds, out of the percentage split.
- If the date passes before the goal is full, the wallet follows the "amount, no date" rule, so one payday is not emptied to catch up (My call). The goal line says the date has passed.

### When a dated goal is reached

- The goal is finished and **stays finished**, even after the money is spent (Owner). Payday suggests nothing for it, and the wallet stays out of the percentage split.
- It counts as reached as soon as a recorded change brings saved up to the goal amount, even if nobody opens the app before the money is spent. This needs a stored mark, because the balance alone cannot show it.
- A goal already full when it is saved is finished straight away.
- Changing the goal's amount or date, or starting a new goal, clears the mark and checks again. This is also the way out if a mistyped entry finished a goal by accident (My call).
- Removing the date turns it into an undated goal, which refills.

### Goals without a date

- The wallet takes its normal share, limited to what is missing. On the payday that fills it, it takes exactly the missing amount, even if that is not a multiple of the rounding step.
- A full wallet, and the money it holds, are left out of the percentage split.

### Where the unused share goes

1. To the other wallets on the same plan line, in proportion.
2. Then to the other plan lines, in proportion. (Shown)
3. Repeat until no wallet is over its limit.
4. If nothing can take it, the money stays where it is (Shown). The suggestion shows it as staying in the source wallet, and accepting is still allowed.

### Fixed amounts and recurring transfers (My call)

- A fixed amount typed in the plan is limited to what is missing. With a dated goal, that fixed line is dropped and the goal's need is taken at the goal's place in the order. Today a yearly fund's need is paid before bills; now it comes after them.
- Transfers from a recurring rule, including fixed lines linked to one, happen on their own, so a goal never reduces them. They count toward the dated need and toward the undated limit.
- An amount the person locks on the suggestion screen always wins over the goal.
- With locks, unlocked lines absorb the difference up to their limits, and the rest stays in the source wallet. It is an error only when the locked lines and the lines that cannot change add up to more than the payday amount.

### Skipped wallets

Archived wallets, and the wallet the payday money comes from, get no goal line.

### One shared calculation

Saved, missing, paydays left and need live in `@cc/core-allocation`, so the API and the web show the same number. Goal lines get a new reason, `goal`, labelled "Saving goal". Keep the `priority_fund` label so old accepted items still read correctly.

## Screens

### Wallet edit

- `WalletAllocSection` is removed for every wallet type.
- For saving wallets the "Amount goal" switch and amount stay. The date becomes optional, is labelled so, and can be cleared.
- The goal saves with the form's normal Save button.
- One line under the goal says what will happen (see below). In the form it is text only, so a link cannot lose unsaved edits (My call).

### The info icon (Owner)

A small info icon sits beside the goal label, with a touch target of at least 44px. It opens a `Popover` with short tips. The tips cannot be selected and store nothing.

- **Buying something?** Set the amount and the date you need it.
- **Emergency fund?** Set about 6 months of spending, leave the date empty, and give this wallet a share in your plan.
- **Investing or bank saving?** Leave the goal off.
- **Paying a loan?** Set the next payment and its date. The loan itself is managed in Recurring.

When the app knows the person's average spending, the second tip adds the figure: "about 6 months of spending (≈ 60.000.000 ₫)". It uses the same average as the old "6 months of spending" button, loaded only when the tips open (My call).

### Wallet page

A finished goal shows "Goal reached" and a **Start a new goal** button (Owner), instead of a progress bar that drops when the money is spent. The button shows the same goal setup as when creating a wallet (Owner): amount, optional date, info icon and payday line. It opens in a `Sheet` holding only those fields, empty and with the goal switched on, and has its own Save (My call). Wallet create, wallet edit and this sheet share one component. Closing without saving changes nothing. A full undated goal has no button, because it refills by itself.

`SavingGoalCard` also handles a goal without a date: "Reach {amount}". It shows the same payday line as the form. When the wallet or the plan needs setting up, the line links to the plan screen. `SavingGoalCard` is in the loans library and cannot import allocation, so `WalletScreen` passes the line in.

### The payday line

| Case | Text (English) |
|---|---|
| Date set | Each payday will suggest about {amount} until {date} |
| No date, in the plan | Gets its share of your plan until it's full |
| No date, not in the plan | Not in your allocation plan, so payday won't add to it |
| No plan at all | You have no allocation plan yet, so payday won't add to it |
| Date passed, not full | The date has passed. This now follows your plan's share until it's full |
| Dated goal finished | Goal reached, so payday won't add more |
| No date, full | Full for now. Payday adds to it again if you use some |
| No rate to VND | Can't convert this goal to VND, so payday ignores it |

It is based on the current plan. When the date has passed and the wallet is not in the plan, show the "not in the plan" text. The first matching state wins in this order: finished or full, no plan, no rate, then the rest. "≈ {amount}/month" on the card stays only when there is no plan. All text is added in both `en.ts` and `vi.ts`.

## Data and API

- `personal_saving_goals.target_date` becomes nullable, and the table gains the "reached" mark. SQLite needs a table rebuild, hand-written, using the next free migration number.
- `WalletSavingGoal.targetDate` becomes `string | null`, and the view says whether the goal is finished. A goal without a date must not be read as "no goal", which is what `toSavingGoal` does now. The amount must be more than 0; an existing goal of 0 is read as no goal.
- Remove `GET` and `PUT /me/personal/allocation/wallets`, their hooks and types, and `priorityCapPct` from the plan API and form. Leave its column in place, unused.
- Remove the loan API check that refuses a fund wallet with its own goal ("Saving wallet has its own goal"). It is left over from the old design, and would block edits to older loans whose wallet has a goal.

### No old data to move

A read-only check of production on 2026-12-25 found 0 fund settings, 0 saving goals and 0 allocation plans, across 5 wallets. So there is no data move, and the migration drops `personal_alloc_wallets` (My call). Repeat the count just before release. If it is no longer 0, stop and ask the owner. Local and tunnel databases may hold seeded funds; update the seed instead of converting them.

### Release (My call)

- The web app and API go out together. The Zalo Mini App is deployed by hand, and its current goal card would fail on a goal without a date. Redeploy it as part of this release, testing slot first. The owner must sign in to `zmp-cli` for that.
- Repeat the production count before merging, because deploying also applies the migration.

## Examples to test

Rounding step 10.000 ₫ unless stated.

1. **Date set.** Goal 12.000.000, saved 0, 6 paydays left, payday 20.000.000, no bills: the goal gets 2.000.000 and 18.000.000 is split by percentage.
2. **Fills up.** Undated goal missing 505.000, normal share 2.000.000: it gets 505.000, and 1.495.000 goes to the other lines in proportion.
3. **Full, then used.** A full wallet gets 0. After 3.000.000 is taken out it gets its share again, up to 3.000.000.
4. **Shared line.** One line covers wallets A (full) and B: B takes the whole line.
5. **Nothing left to fill.** The only wallet in the plan is full: the whole amount stays in the source wallet, and accepting works.
6. **Deposit.** Goal 50.000.000, cash 10.000.000, active deposit 40.000.000: full.
7. **Short payday.** Two dated goals need 3.000.000 each and 4.000.000 is left after bills: the earlier date gets 3.000.000 and the later one 1.000.000.
8. **Date passed.** Missing 5.000.000 and the date was yesterday: it follows the plan's share, limited to 5.000.000.
9. **Not in the plan.** An undated goal gets nothing and the line says why. The same goal with a date gets its need.
10. **Recurring transfer.** Need 2.000.000 and a rule already sends 1.500.000: the goal line asks for 500.000.
11. **Finished.** A dated goal of 12.000.000 is reached, then all of it is spent before the date: it stays finished, payday suggests 0, and the card shows "Start a new goal".
12. **Start again.** Saving a new amount or date on that wallet makes payday suggest money for it again.
13. **Migration.** It runs on an empty database and on one with existing dated goals, which keep their amount and date.

Also run the existing allocation and wallet tests, the `allocation` e2e spec, and a 375px check in Vietnamese and English. Tests of the removed block and endpoints go away with them.

## Timing

Another branch (`feat/simple-loan-edit`) is changing `WalletForm.tsx`, `wallets.ts` and the loan API. Start this work from `main` after that branch is merged.

## Left to the builder

Component and function boundaries, the exact Vietnamese wording, the migration's SQL, and how the split is recalculated, provided the examples hold.
