# Link a saving to a loan: gaps in the new flow

26 December 2026. Plan: `2026-12-26-remove-reserve-for.md`. Checked by reading the code at `origin/main` `26143db7`. The app and its tests were not run, and live data was not read. Gaps 1 to 5 are decisions 1 to 5 in the plan.

## Result

**Use the saving link.** The owner's flow is simply better than the wallet link: one choice while adding a saving, no extra sheet, and two purposes can share one wallet. It needs two small additions: the loan page must recognise money that has just come back, and renewing must keep the loan. Nothing extra is needed for loose cash.

**The recent feature** is #200 (`de970231`). An expense can be linked to a loan on the entry form. That link means "I paid the loan": it lowers the debt and marks a bill as paid. We can reuse its row, its picker and its check that the loan is still open. We cannot reuse its storage, because a saving is not a payment. A saving gets its own loan field instead.

**One change to the reading "stops counting when it ends".** Taken literally, it makes the loan page look wrong just before every yearly bill (gap 1). The money still becomes free with no lock and no release step.

## Gaps that need the owner

1. **The days between the saving ending and the bill.**
   - Example: 120M ends on 10 June, the bill of 120M is due on 20 June. From 10 June the page would say 120M is missing, although the money is in the wallet.
   - Surprise: a false alarm before every yearly bill, because the app itself advises ending a saving before the bill.
   - Recommended: it no longer counts as saved, but the page says "120M came back, ready for the next payment" and the bill stays covered. This lasts until it is paid, saved again or spent, 31 days at most.
2. **Renewing loses the loan.**
   - Example: 100M ends and you open a new saving with it. If you forget to choose the loan, the loan page drops from 100M to 0.
   - There is no renew button once "Reserve for" goes.
   - Recommended: a "Save again" button that fills in the amount, rate, term and loan.
3. **Renewed money looks like new saving.**
   - Example: 100M comes back as 103M and you save 123M. A simple count says "saved this month: 123M" against a target of 40M. Really it is 20M.
   - Recommended: count only the added 20M.
4. **Cash that is not in a saving does not count.**
   - Example: you move 40M a month into the saving wallet and open a 120M saving in month three. The loan page shows 0 for two months.
   - Recommended: accept it. The wallet's own goal already shows this money. To count it earlier, open the saving earlier.
5. **Money already reserved in the live app.**
   - Example: a 50M saving and 20M cash reserved for the house loan.
   - Recommended: the update links the 50M saving by itself, and the 20M becomes ordinary cash. No balance changes. We count first, without reading names or amounts.

## Gaps settled in the plan

6. **The debt must not change.** Saving 100M for a 580M loan must leave 580M owed. Stored like a payment, it would show 480M. The link is separate, and a test checks this.
7. **Two loan choices in one saving wallet.** The form has a "loan payment" tab and will have "Save for a loan". Mixing them would record a payment. They stay separate in code and wording.
8. **A saving that ends after the bill.** 120M ending 1 July misses the 20 June bill. The warning stays and never blocks. When editing, the saving does not count itself as cover.
9. **The wallet's goal counts the same money.** 100M for the house in a wallet with a "Car 100M" goal shows in both, and payday stops suggesting money for the car. We keep the goal as it is and show the loan's name on the saving. Use a separate wallet if both matter.
10. **Early close.** Closing a 40M saving after two weeks takes it off the loan and off this month's figure, unless you save it again or pay the loan. The dialog says so.
11. **Linking later.** Linking in December a saving from October raises "saved so far" by 100M, but not "saved this month".
12. **Moving to another bank.** 100M ends at bank A, is transferred to bank B and saved there. It counts as 100M new. Following it would bring back the old ledger, so we accept this.
13. **One saving for two loans.** 200M for two loans is not offered. Open two savings.
14. **Interest.** A 100M saving with 2.5M interest covers 100M of a bill until it ends. The interest is counted once it is really in the wallet.
15. **Returned money in several wallets.** A 120M bill with 60M in each of two wallets is paid as two partial payments, which already works, or after one transfer.
16. **Loan settled.** Running savings are unlinked and keep running. The "keep or release" question goes away. Loans with the new page cannot be deleted, and archiving happens only by settling.
17. **Old app versions and the Mini App.** They do not know the link, so editing a saving there keeps it. Their "Reserve" buttons get a clear message after release 2. The Mini App needs a redeploy then, with the owner's sign-in.
18. **Purposes that are not loans.** "Car" becomes a wallet goal, or a tag on the saving once the tags branch is merged.

## Checked, no gap

- **Already work:** opening with money from another wallet, editing amount or dates, entering a saving that already ended, the hourly job, deleting, undo right after opening.
- **Several savings in several wallets** for one loan add up.
- **Currencies:** savings and loans are both VND only.
- **Not affected:** reports, reminders, payday plan. Group money only matters for the paying wallet's cash check, already in the plan.

## Compared with the wallet-link plan

| | Saving link | Wallet link |
|---|---|---|
| Release 1 | 9 tasks, 5 new source files, one new column | 8 tasks, 7 new source files, one new table, a new endpoint and a sheet |
| Release 2 and 3 | Same 11 tasks, slightly less on the loan page, plus one step that links reserved savings | 11 tasks |
| Better at | Two purposes in one wallet, carrying over reserved savings, ordinary withdrawals | Loose cash, the days before a bill, never forgetting |

Overall the size is about the same: one more task, but smaller ones. Most of the work is still the safe removal.

## What can start now

- **Now:** Task 1 (saved this month and returned money), Task 2 (the warning date), and the first commit of Task 3 (the column).
- **After `feat/deposit-note-tags` is merged:** Tasks 4, 6 and 8, which edit the same files.
- **Depends on an answer:** Task 1 (gaps 1, 3), Tasks 3 and 7 (gap 1), Task 8 (gap 2), Task 18 (gap 5). Another answer to gap 4 adds about 3 tasks.
