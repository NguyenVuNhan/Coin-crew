# Loan interest due dates · 29 December 2026

Enter **5 March 2027** once. Show the next two payments before saving. Changing the interest date leaves the July start intact.

## Why the form gives July

`LoanPlanFields.tsx:47–69` always asks for a day and 1–12 months. `loanTermsForm.ts:23–29,36–44` only restores monthly rules. `libs/shared/core/src/loanObligations.ts:25–34` has no first date. `libs/shared/loans/src/loanPlan.ts:32–40,77–81` counts months from July. For n > 1 it bills at offsets n, 2n… and at maturity. Day 5 gives 5 July yearly or 5 October then 5 January quarterly. March 2027 is eight months later, so only intervals dividing eight can reach it.

Storage already supports `{kind:"yearly", mmdd:"03-05"}` and explicit dates (`libs/shared/core/src/contractLoan.ts:11–15`). Neither combines a first date with an arbitrary month interval. `apps/api/src/personal/loanTerms.ts:45–49` writes only monthly rules. The legacy calculator starts that 12-month rule on 5 August (`libs/api/domain/src/contractLoan.ts:72–110`). Manual loans use saved bills instead (`contractLoans.ts:1027–1031`).

## Add and edit

Move **Kỳ trả lãi / Interest paid** above the due field. Reuse `FormSelect` and `FormSelectOption`, `Label`, and the same `Input type="date"` as Start date. On **add**, every repeating option takes **Ngày trả lãi tiếp theo / Next interest due date**, including monthly. On **edit** the period determines the field.

| Kỳ trả lãi / Interest paid | Edit field |
|---|---|
| Hằng tháng / Monthly | Ngày trả lãi trong tháng / Interest due day · numeric `Input` from 1 to 31 |
| Mỗi n tháng / Every n months (2–11) | Ngày trả lãi tiếp theo / Next interest due date · full date |
| Hằng năm / Yearly (12) | Same date field. Repeat its day and month each year. |
| Cuối kỳ / At maturity | Both forms hide the field and show Ngày đáo hạn / Maturity date from the bank end date. |

[Monthly edit](assets/2026-12-29-loan-interest-due-date-monthly.png) · [Yearly edit](assets/2026-12-29-loan-interest-due-date-yearly.png) · 375 px

Default to monthly. Suggest the existing planner’s next date using the start day. Edit shows the saved day or next editable date. For legacy yearly rules, use the next `mmdd`. Advance past dates for display only. Keep a chosen date when switching periods. Monthly edit uses its day and finds the next match. Switching back restores the draft unless the day changed. Hide and omit the draft at maturity. Preview full dates because `scheduleWords.ts:125–146` omits the starting month for n months.

Terms stay optional. Once edited, both form and API require complete terms. Check the interval, rate, minimum principal and 50-year limit. A chosen date must exist, fall after start and today in Vietnam, and be no later than maturity. Use `InlineError` and disable Save on errors.

## One calculation for preview and save

Start **15 July 2026**, next due **5 March 2027**. Assume today is 20 February 2027 and earlier cycles are settled. With the recommendations below, the first yearly period is short.

| Period | Interest runs from | Next three interest dates |
|---|---|---|
| Yearly | 15/07/2026 (233 days) | 05/03/2027, 05/03/2028, 05/03/2029 |
| Monthly | 05/02/2027 (28 days) | 05/03/2027, 05/04/2027, 05/05/2027 |
| Every 3 months | 05/12/2026 (90 days) | 05/03/2027, 05/06/2027, 05/09/2027 |

- Start on the chosen date (the anchor). Add multiples of n months to it. Use the original day each time, even after reopening. Short months cap days 29–31 at month end. Charge remaining interest once at maturity, even after another bill that month. Skip zero interest. Keep actual days divided by 365 and monthly rounding. Split accrual at principal changes.
- Keep every bill through today and any with payments, even partial, third-party or future-dated. Protect intervening interest bills through the last such interest date. Resume accrual there. Reject a new anchor on or before it. Preserve IDs, amounts, dates, allocations, transaction links and rate history. Match other future rows by type and date (`loanObligations.ts:185–200` in the API).
- Check all history payments in preview and save. Readiness alone ignores future payments (`loanHistory.ts:164–179`). Flag unlinked interest for review without assigning it. Never generate earlier bills, forgive arrears or mark bills paid.

## Open decisions (approved by owner)

1. **What if there is no earlier bill on file?** **Approved:** start one interval before the chosen date or at loan start, whichever is later. This avoids charging years of prior interest. For end-only interest, use loan start.
2. **Should principal move to March too?** **Approved:** principal stays independent of interest dates — edits keep existing annual dates and new loans use start anniversaries. An empty or 0 yearly minimum principal keeps working with no yearly principal rows and the full remaining principal on the end date.
3. **Should savings cover yearly or end-only interest?** **Approved:** keep all generated interest as separate `monthly` rows, even at maturity. This preserves salary funding. `loanSavings.ts:216` and `loanHistory.ts:181–196` count only `annual` bills toward savings.

## Build and check

1. Extend both core types above and `loanPlan.ts`. In `loan-plan.test.ts` cover the table, leap days, month ends, off-cycle maturity, zero rate, paid rows and unchanged principal.
2. **No migration or backfill.** `interest_json` is text (`0046_personal_contract_loans.sql:10`, `libs/api/db/src/schema.ts:1706`). Leave 0062 for Android. In `loanTerms.ts`, `loanSettings.ts` and API `loanObligations.ts`, accept new `terms.interest` and save it in that JSON as `{kind:"monthly",day,every,anchorDate}` or `{kind:"dates",dates:[end],atEnd:true}`. Keep `dueDay` requests working for creates and old loans. If terms are absent, keep all rules and bills. Preserve legacy calculations until a schedule change. Never convert weekly or custom dates implicitly. Use one revision for terms and bills. Return 409 for stale or incompatible edits and prompt to reload. Test round trips, validation, retries and payment links in `loan-terms.test.ts` and `loan-expense-links.test.ts`.
3. Update `LoanPlanFields.tsx`, `loanTermsForm.ts`, `LoanFormScreen.tsx` and loan `copy/{vi,en}.ts`. Test switches, defaults, reopening and untouched legacy rules in `loan-manual.test.tsx` and `loan-edit-terms.test.tsx`.
4. Check the next unpaid date in `LoanReadinessCards.tsx:56–57,283–289` and payment links in `EntryLoanRow.tsx` and `ManualLoanSheets.tsx`. Verify unchanged coverage (`loan-linked-savings.test.ts`) and one reminder per unpaid bill per enabled channel on the new date (`obligationReminders.ts:68–86`, `obligation-reminders.test.ts`). Use “Khoản vay đến hạn trả lãi” for interest in `obligationMessages.ts:15`.

Run `npx nx run-many -t test typecheck lint -p @cc/core-loans @cc/web-loans @cc/api`.
