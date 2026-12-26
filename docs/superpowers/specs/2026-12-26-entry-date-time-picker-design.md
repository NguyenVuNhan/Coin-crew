# Entry date and time picker

Date: 2026-12-26. Status: **draft, waiting for the owner's approval**.

- **Decided by the owner:** the time is picked with quick choices plus typing (option A; wheels and an hour/minute grid were the alternatives).
- **Chosen by the designer, not yet confirmed by the owner:** everything else. Three choices change the result and need a clear yes: D1, D2 and D3 below. They were put to the owner on 2026-12-26 and no answer came back before this was written.

Mockup (standalone page, not in the repo): `C:\Users\NvN\AppData\Roaming\orca\chat-scratch\4fea7b5fedae5d56571ac9455b0d4bf7\picker-design-2a.html`. Where it differs from this document, this document wins.

## Why

What is awkward today (`EntryDateRow`, seen at 375 px and 1280 px, plus the code):

- Nothing shows that the date can be tapped: "Hôm nay · 14:38" is plain text, and it is two separate targets.
- "Hôm qua" only appears after the day has already left today, so reaching yesterday means opening the calendar.
- Choosing another day keeps the current clock time. Yesterday's lunch is saved as 14:38, and the held date repeats that time on the next entries.
- The time has no shortcuts.
- The pop-up belongs to the phone or browser, so its clock (AM/PM) and first weekday can differ from the app, which shows 24-hour time in both languages. (Known browser behaviour; not tested on a real phone.)

**Goal:** setting when an entry happened takes one or two taps after opening the picker, looks the same everywhere, and never saves a time nobody chose.

## Decisions that need the owner

**D1. A day other than today has no time until you pick one.** Today the current clock time is saved. With this change the entry is saved with `time: null`, and the row shows only "Hôm qua". This changes what is saved for new entries; existing entries are not touched. The API, the lists and the duplicate check already handle `null`: such an entry sorts last within its day.
*If the answer is no:* keep the clock time when the day changes and leave out the `timeAuto` rule. "Không ghi giờ" can stay as a choice.

**D2. Future days stay allowed,** as today, with a note in the picker: the wallet balance changes on saving, not on that day.
*If the answer is no:* disable days after today in the calendar and drop the note. Existing future entries must still open.

**D3. Where it is used.**

| When | Places |
|---|---|
| Now | Every `EntryDateRow`: adding and editing an entry (`EntryPage`), a transaction's details (`TransactionDetail`), group expenses (`ExpenseEssentials`, `SharedDetailsCard`; date only) |
| Later, separate work | `DepositFields`, `DepositSheet`, the loan forms, `EventDateRow` and `EventForm`, `SavingGoalFields`, `RepeatField`, `IncomeForm`; the start time in `CourtSlotsField` |
| Not planned | From/to ranges (`WhenSheet`, `ReportPeriodBar`, `ImportEntry`, `BudgetForm`): they need a range picker |

`GroupRowSheet` only prints a date, so it does not change.

## The row

- One button across the whole row: label "Ngày", value, chevron, at least 44 px high. It looks like the Category row above it.
- Value: "Hôm nay · 14:38", or "Hôm qua" when there is no time. Day wording stays `formatEntryDayLabel`.
- The chips under the row go away; they live in the picker. This keeps the owner's earlier wish for no chips on the row while the day is today.
- In `TransactionDetail`, tapping `entry-row-field-datetime` opens the picker directly instead of unfolding a second row. An entry with an allocation still goes to the edit page, as now.

## The picker

One popup for date and time, in the shared `Sheet`: a bottom sheet on phones, a centred dialog from 640 px. It replaces the native pickers at both sizes. Title "Ngày và giờ" / "Date and time", or "Ngày" / "Date" when there is no time part. From top to bottom:

1. **Day chips:** Hôm nay, Hôm qua, Hôm kia (Today, Yesterday, 2 days ago).
2. **Month calendar:** previous and next month buttons around the month name; weeks start on Monday in both languages; T2…CN / Mo…Su. The chosen day is filled, today has an outline. Days of other months are left blank.
   - Tapping the month name swaps the days for a year stepper and 12 months, so an old entry doesn't need dozens of taps. Picking a month returns to its days. (Not in the mockup.)
3. **Time:** a box showing `HH:MM`, or `––:––` when there is none, with chips under it:
   - today: Bây giờ, 1 giờ trước, 2 giờ trước (Now, 1 hour ago, 2 hours ago)
   - any other day: Không ghi giờ, Sáng 08:00, Trưa 12:00, Chiều 16:00, Tối 19:00 (No time, Morning, Noon, Afternoon, Evening)
   - "Không ghi giờ" also appears for today when the entry being edited has no time.
4. **Future note**, only for a day after today: "Ngày này chưa tới. Số dư ví sẽ đổi ngay khi bạn lưu." / "This day is still to come. The wallet balance changes as soon as you save." Neutral `bg-muted`, not amber: it is information, not a warning. Leave it out in date-only mode, where there may be no wallet.
5. **Done button**, pinned in the sheet's footer, repeating the choice: "Xong · Hôm qua · 12:00".

### Behaviour

- Choices are a draft. **Done** applies them with one `onChange`. ✕, Escape, tapping outside or swiping down discards them. Done with nothing changed closes without calling `onChange`, so `TransactionDetail` saves at most once and only on a real change.
- Picking a day never closes the picker, because the time often comes next.
- "1 giờ trước" and "2 giờ trước" count from the current moment and move the day too: at 00:20, "1 giờ trước" is yesterday 23:20.
- A chip is shown as selected when the draft equals its value, however that value was entered.
- If midnight passes while the picker is open, "today" stays as it was on opening.

### Time that nobody chose (`timeAuto`)

The picker must know whether the time was filled in by the app or chosen by the person. The caller passes `timeAuto`; `onChange` returns it.

| Situation | Result |
|---|---|
| New entry, today | current time, `timeAuto: true` |
| `timeAuto` and the day changes away from today | time becomes `null`, still `timeAuto` |
| `timeAuto` and the day returns to today | current time |
| A chip or typed time is used | that time, `timeAuto: false`; kept through every later day change |
| "Không ghi giờ" on another day | `null`, `timeAuto: true` |
| "Bây giờ" | today and the current time, `timeAuto: true` |
| Editing an existing entry that has a time | `timeAuto: false`: changing the day keeps its time |
| Editing an existing entry without a time | stays without one, also when moved to today, until a time is picked. The caller passes `timeAuto: false` with `time: null` |

### Typing the time

- The box is a text field with `inputMode="numeric"`; digits fill `HH:MM` from the left. `1230` gives 12:30. A first digit of 3–9 is read as `0x`, so `930` gives 09:30.
- A digit that would make an hour above 23 or a minute above 59 is ignored.
- `:`, `.` or `h` after one digit completes the hour (`9h30` gives 09:30). Pasted `9:30`, `09:30` and `9h30` work.
- On leaving the box or pressing Done, missing digits count as zero: `1` is 01:00, `13` is 13:00. Emptying it and leaving restores the previous value.
- Focus selects the content, so typing replaces it. Enter confirms the box; it does not submit the entry form.
- On a phone, `Sheet` already lifts itself above the keyboard and scrolls the focused field to the top, which keeps the chips in view.

## In the entry page

- `dateTime` holds `YYYY-MM-DD` with no `T` part when there is no time. Saving and the row already read that as `null`; the `next.time ?? '00:00'` fallback goes.
- **Held date** (see `2026-12-19-one-add-flow-design.md`): still held only for a day other than today. It now holds the day, plus a time only when the person chose one. Everything else about it stays.
- **Starting on a given day** (`?date=` or a carried entry): when that day isn't today, start without a time.
- **Editing an entry without a time:** today the page turns `null` into `00:00` and saves that. It must keep `null`.
- **Confirming a planned item:** today it starts at `00:00`. It starts without a time instead. This is part of D1.
- **Unfinished drafts** also store `timeAuto`. An older draft without it counts as `false`, so its time is kept.
- Captured bank entries keep the time from the message, `timeAuto: false`.
- The rule-edit row (read-only date) and deposit mode do not change.
- `TransactionDetail` passes `localTime` as it is, without the `?? '00:00'` fallback.

Dates and times stay the device's local calendar day and clock, sent as `YYYY-MM-DD` and `HH:MM`. No API, database or time zone change.

## Accessibility

- **Row:** a button with `aria-haspopup="dialog"` and the name "Ngày: Hôm qua, 12:00".
- **Sheet:** focus starts on the chosen day and returns to the row on closing. On desktop, focus is trapped by the dialog.
- **Calendar:** `role="grid"` with one tab stop. Arrows move by day and week, Home/End to the start and end of the week, Page Up/Down by month, Enter or Space selects. Moving past the edge changes the month. Each day has its full date as its name, `aria-selected` for the chosen day and `aria-current="date"` for today. The month name is a polite live region.
- **Chips:** `ui/toggle-group`, single choice, one group for the day and one for the time, each labelled.
- **Time box:** labelled "Giờ" / "Time", described by a hidden "24-hour, for example 1430" hint. The future note is `role="status"`.
- **Targets:** at least 44 × 44 px, including day cells. At 320 px wide the seven columns are about 41 px, so cells there are 41 × 44 px.
- **Reduced motion:** only the sheet's own animation; the months swap without sliding.
- **Colour:** theme tokens only, so all five light themes work. The app has no dark mode; the mockup's dark view is a preview, not work to do.

## Components and files

No new dependency. shadcn's `calendar` was considered: it brings `react-day-picker` and `date-fns` for one month grid, and the date arithmetic is already in `@cc/core`. This is why a new component is justified (say so in the PR).

| File | Change |
|---|---|
| `libs/web/ui/src/components/MonthCalendar.tsx` | New. Month grid and month chooser; value, today, labels and language passed in; no knowledge of entries |
| `libs/web/util/src/timeInput.ts` | New. Pure functions for typing and pasting a time |
| `libs/web/shared/src/components/DateTimePickerSheet.tsx` | New. Sheet, chips, time box, note, Done, draft state and the `timeAuto` rule |
| `libs/web/shared/src/components/EntryDateRow.tsx` | One button that opens the sheet; new `timeAuto` prop. `openPicker` and `PickerOverlay` stay for `DepositFields` |
| `libs/web/screens/src/screens/EntryPage.tsx`, `screens/entry/heldDate.ts` | The rules under "In the entry page" |
| `libs/web/screens/src/screens/TransactionDetail.tsx` | Open the picker directly; no `00:00` fallback |
| `libs/web/i18n/src/{vi,en}.ts` | New `entryDate.*` lines; Vietnamese marked `// REVIEW` |
| `libs/web/ui/COMPONENTS.md`, `DESIGN.md` | List the calendar and the picker |

`ExpenseEssentials` and `SharedDetailsCard` need no change: they pass `showTime={false}`.

Keep the test ids `entry-date-row`, `entry-date-value` (now the row button) and `entry-row-field-datetime`. The ids for the native inputs, overlays, chips and `entry-time-value` go. Besides the row's own tests, 11 test files use these ids and need checking; those that drive the picker must be rewritten. `sport-planning-ui.test.tsx` uses a different time field and stays.

## Tests

- **Time typing:** 1230, 930, 9h30, 2 then 5 (ignored), partial values, paste, empty.
- **Calendar:** Monday start, months of 4 to 6 weeks, leap February, year change, every key, one tab stop.
- **Picker:** each row of the `timeAuto` table; "1 giờ trước" across midnight; discard; Done without changes; date-only mode; future note.
- **Entry page:** yesterday saves `time: null`; a chosen time survives a day change and is held; editing an entry without a time keeps `null`; planned item; `?date=`; draft with and without `timeAuto`.
- **Transaction details:** one save per Done; picker closes back to the details when those are themselves in a sheet.
- **End to end** at 375 px and desktop: record yesterday at noon. Check once by hand on an iPhone and an Android phone: keyboard over the time box, swipe to close, and the sheet opened from the details sheet.

## Out of scope

Everything under "Later" and "Not planned" in D3, seconds, time zones, date ranges, repeating entries, changing times on entries already saved, and dark mode.

## Rough size

Medium: three new files and about six changed, roughly 500–700 lines of code plus tests. Three steps that can be reviewed separately:

1. calendar, time typing and the picker, with their tests
2. the row and `TransactionDetail`
3. `EntryPage` and the held date, the riskiest part, plus the end-to-end test

`feat/deposit-note-tags` also changes `EntryPage`, so start step 3 after it has merged.
