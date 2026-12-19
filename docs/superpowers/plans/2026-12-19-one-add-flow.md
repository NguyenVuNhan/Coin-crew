# One add flow (B9) Implementation Plan

> **For agentic workers:** this plan is executed by the B9 coordinator (Claude, planner and QA). Each task runs as an Orca worker on Antigravity (Gemini) in the `feat/one-add-flow` worktree. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one amount-first add page for every +, built in four shippable stages.

**Architecture:** Stage 1 reshapes `EntryPage` in place: no folds, no Xong, note first, three lists, Cho ai last, and a held date. Stage 2 adds a pure `suggestNotes` in `@cc/core` and a combobox note field fed by the on-device copies. Stage 3 lifts the group parts out of `ExpenseForm` into shared components, adds group mode to the add page, and routes every non-sport + there. Stage 4 lets the chosen wallet or loan switch the details list.

**Tech Stack:** React 19, TypeScript 7 (`tsc`), Tailwind v4 + shadcn/ui (`libs/web/ui`), React Query (`@cc/web-data-access`), Vitest + Testing Library, Playwright e2e, Nx.

**Spec:** `docs/superpowers/specs/2026-12-19-one-add-flow-design.md` (approved 2026-12-19). Mockup: https://claude.ai/artifact/LxaQxntdq8ghSNMoAhCQLe

## Global Constraints

- **Copy:** flat keys in `libs/web/i18n/src/en.ts` and `vi.ts`. Every new `vi.ts` line ends with `// REVIEW`. No jargon.
- **Styling:** colours only via `globals.css` tokens (Tailwind classes such as `bg-card`, `text-muted-foreground`, `bg-warning-soft`). No raw hex and no `.css` files (`style-guard.test.ts`). Fields at `text-base`, touch targets `min-h-11`, money in `tabular-nums`, grouped lists `rounded-xl bg-card`, no card inside a card.
- **Components:** use the app wrappers first (`@cc/web-ui/components/{Button,Sheet,Modal,Pill,Icon,…}`); never shadcn `Drawer` / `Dialog` directly for a sheet. New shadcn parts only via `npx shadcn@latest add` in `libs/web/ui`, then make their imports relative.
- **Imports:** across libraries by package name (`@cc/web-ui/...`), inside a library relative. No `@/`.
- **Book-off clutter:** with the Book off, and for guests, no wallet chip, no Thu / Chuyển tabs, no extras list, no "Chỉ mình tôi", no "Sổ chi tiêu" wording.
- **D1 budget:** no request per keystroke and no new endpoint for suggestions.
- **Motion:** no `viewTransitionName`, `runFoldTransition` or fold motion on the add page.
- **Test hooks:** keep every `data-testid` / `fsl-*` on elements that survive (spec "Test hooks").
- **Workers:** never edit or delete existing tests, never run tests. They may add new test files. The coordinator rewrites the existing tests and runs everything.

## Review Focus

1. **Transfer and trade modes after unfolding.** A transfer with two currencies still needs the second amount before saving. A trade still needs asset and quantity. The keypad must not close onto a half-filled transfer. Pinned in Task 2 (the existing transfer and trade tests must stay green, and one new test is added).
2. **Edit, planned-confirm and rule-edit.** They open with the keypad closed, and the held date must neither be read nor written there. Pinned in Task 3.
3. **Category picked by hand versus by suggestion.** A suggestion must never overwrite a category the user tapped. Pinned in Task 5.
4. **The held date across midnight.** It's an absolute day: 18/12 stays 18/12. Pinned in Task 3's store test.
5. **Mouse layout (desktop).** There's no docked keypad, the amount is a field, and the recent row shows under it. Unfolding mustn't break the two-column `lg` layout (`entry-form-left` / `-right`). Pinned in Task 2.

---

## Stage 1: Tidy the Book add page

All three tasks edit `libs/web/screens/src/screens/EntryPage.tsx`, so they run one after another.

### Task 1: Keypad without Xong, with a recent-category row (Gemini neon)

**Files:**
- Modify: `libs/web/ui/src/components/AmountKeypad.tsx`. Add the props `doneVariant?: 'label' | 'hide'` (default `'label'`) and `onHide?(): void`. With `'hide'`, the `key-done` button keeps `data-testid="key-done"` and shows the lucide `ChevronDown` icon (no text), with `aria-label={doneLabel}`. It is never disabled. Click: `evaluated !== null ? onDone(evaluated) : onHide?.()`. Enter keeps calling `handleDone`.
- Modify: `libs/web/screens/src/components/AmountKeypadDock.tsx`: pass `doneVariant` and `onHide` through.
- Modify: `EntryPage.tsx`:
  - The keypad gets `doneVariant="hide"`, `doneLabel={t('personalEntry.hideKeypad')}` and `onHide={handleKeypadEscape}`.
  - The `entry-recent-categories` row (around line 4118) shows whenever `effectiveKeypadOpen` holds and the other existing conditions hold, so drop `!primaryExpr`.
  - Its heading uses `personalEntry.recentCategoriesTap`.
  - Order: `activeGuessedId` first when set and not already in `recentCategories`, then `recentCategories`; 5 tiles at most, in one horizontally scrollable row of pill chips (`min-h-11`, icon plus label).
  - A last chip, "Tất cả" (`data-testid="entry-recent-all"`), closes the keypad and opens the category sheet. Before Task 2 lands, it closes the keypad and opens the category fold.
  - Tapping a chip keeps calling `handleSelectCategory(id)`. That already closes the keypad when the amount is valid.
- Modify: `libs/web/i18n/src/en.ts`, `vi.ts`:
  - `personalEntry.hideKeypad` ("Hide keypad" / "Ẩn bàn phím" `// REVIEW`);
  - `personalEntry.recentCategoriesTap` ("Recent categories · tap to pick" / "Danh mục gần đây · chạm để chọn" `// REVIEW`);
  - `personalEntry.allCategories` ("All" / "Tất cả" `// REVIEW`).
  - Delete `personalEntry.done` from both files.
- Test (new): `libs/web/screens/src/screens/__tests__/entry-b9-keypad.test.tsx`.

**Interfaces:**
- Produces: `AmountKeypadProps.doneVariant`, `AmountKeypadProps.onHide`, the same on `DockedAmountKeypadProps`; the i18n keys above; the `entry-recent-all` testid.

- [ ] Write tests (copy `renderEntry` / fixtures from `src/test/entry.ts`):
  - `shows recent categories above the keypad after typing an amount`: type `1`,`2`,`0` keys → `entry-recent-categories` visible.
  - `tapping a recent category picks it and closes the keypad`: after the amount, click `entry-recent-category-<id>` → `amount-keypad` absent, category chosen.
  - `the done key is an icon that hides the keypad`: `key-done` has `aria-label` "Ẩn bàn phím" and no text "Xong"; clicking it with an empty amount hides the keypad.
- [ ] Implement as above.
- [ ] Report the changed files. Don't run tests.

### Task 2: Unfold the form into three lists, note first, Cho ai last (Gemini neon)

**Files:**
- Modify: `libs/web/screens/src/components/entryFold.ts`. `useEntryFold` keeps only the `'amount'` part (the keypad stage on phones). `isOpen('category')` and `isOpen('details')` always return `true`; `open`/`finish` on them are no-ops. The `FoldPart` type stays so callers compile. Better still: remove the callers' uses (below) and narrow the type to `'amount'`.
- Modify: `EntryPage.tsx`:
  - **Category**: replace the inline `CategoryPicker` / `entry-fold-category` block (around lines 4315–4402) with a **category row** inside the essentials list:
    - `data-testid="entry-category-row"`, `min-h-11`, label `personalEntry.categoryLine` on the left; icon, name and chevron on the right.
    - With none picked, the value reads `personalEntry.pickCategory` in `text-warning`.
    - It opens a `Sheet` (`@cc/web-ui/components/Sheet`, title `personalEntry.categoryLine`) that holds today's `CategoryPicker` with all its current props.
    - Picking calls `handleSelectCategory` / `handleSelectTrade` and closes the sheet.
    - `categoryError` / `categoryRingActive` now open the sheet (and keep the existing error text inside it).
    - The trade label ("Mua/Bán tài sản") shows in the row in trade mode. The loan row (`entry-loan-category-row`) stays as it is.
  - **Essentials list** (one `rounded-xl bg-card divide-y divide-border` block, `data-testid="entry-essentials"`), in order:
    1. the note row (today's `entry-note-input` field, label `personalEntry.note` or `entry.whatFor` when `isActiveSplit`; while `isActiveSplit` and empty, a `Pill` tone warning with `entry.required`, plus today's `entry-note-required-hint`);
    2. the category row (hidden in transfer, deposit and contract-loan-other-payer mode, as today);
    3. the date row (today's `EntryDateRow`, or the rule-edit read-only row).
  - **Extras list** (`data-testid="entry-extras"`): `RepeatField` (when `canRepeat`), the tags row (`entry-row-field-tags`, unless `isDirectEdit`), the event rows (today's `entry-event-group` content), and `excludeRow` (unless trade). Hidden when `isActiveSplit` (spec: no extras in group or person mode). The rule-edit hint stays under it.
  - **Cho ai** (`data-testid="entry-cho-ai"`): today's `SplitWithPeople` + `SplitFold` block moves **after** the extras list and the budget warning, before the save section. Its label is `entry.choAi` (expense) or `entry.fromWho` (income). Not shown in transfer, trade or deposit mode, as today.
  - **Remove** the details `FoldLine` (`entry-fold-details`) and the amount `FoldLine` (`entry-fold-amount`). With the keypad closed on a phone, the amount shows as today's tap `AmountField` (the same element as the keypad-open state; it reopens the keypad). Drop `formatDetailsFoldSummary` and its export only if nothing else imports it.
  - **Remove motion**: `runTransition(x)` → `x()`, delete the `runFoldTransition` import, every `viewTransitionName` style on this page, and `transitionEnabled={!isMousePointer}` → `false`.
  - **Phone keypad stage**: while `fold.isOpen('amount') && effectiveKeypadOpen` holds, only the tabs, the amount (+ wallet chip, FX strip) and the recent row render above the keypad, as today. Everything above becomes visible once the keypad closes.
  - **Wide (`lg`)**: the left column holds amount, essentials and extras; the right column holds Cho ai and the save section.
- Modify: `en.ts` / `vi.ts`:
  - `personalEntry.pickCategory` ("Pick a category" / "Chọn danh mục" `// REVIEW`);
  - `entry.choAi` ("Who it's for" / "Cho ai" `// REVIEW`);
  - `entry.fromWho` ("From whom" / "Từ ai" `// REVIEW`);
  - `entry.required` ("required" / "bắt buộc" `// REVIEW`). Reuse existing keys when the same words exist; grep first.
- Test (new): `libs/web/screens/src/screens/__tests__/entry-b9-lists.test.tsx`.

**Interfaces:**
- Consumes: Task 1's `entry-recent-all` (now opens the category sheet).
- Produces: the testids `entry-essentials`, `entry-category-row`, `entry-extras`, `entry-cho-ai`; the category sheet; no `entry-fold-*`.

- [ ] Write tests:
  - `renders essentials, extras and Cho ai in that order with no fold buttons`: after the amount plus a recent category, the DOM order is essentials → extras → cho-ai; `queryByTestId('entry-fold-details')` and `queryByTestId('entry-fold-category')` are null.
  - `note is the first row of the essentials list`.
  - `category row opens a sheet and picking closes it`.
  - `choosing a group relabels the note as required`.
  - `no element sets view-transition-name`: `container.querySelectorAll('[style*="view-transition-name"]').length === 0`.
  - `transfer with two currencies still asks for the second amount` (Review Focus 1).
- [ ] Implement. Report the files. Don't run tests.

### Task 3: Held date (Gemini hydrogen)

**Files:**
- Create: `libs/web/screens/src/screens/entry/heldDate.ts`. It holds a module-level value (not storage) and exports:
  - `getHeldDateTime(): string | null` (a `YYYY-MM-DDTHH:mm` string);
  - `holdDateTime(value: string): void`;
  - `releaseHeldDateTime(): void`;
  - `isTodayLocal(value: string, today: string): boolean`.
- Modify: `EntryPage.tsx`:
  - **Plain new entry** (`!isEdit && !isPlannedConfirm && !isRuleEdit && !isCaptureConfirm`): initialise `dateTime` from `getHeldDateTime() ?? nowDatetimeLocal()`.
  - **Changing the date** on the date row: a date that isn't today → `holdDateTime(next)`; today → `releaseHeldDateTime()`. Only on a plain new entry.
  - **On save** keep the held value. "Lưu và thêm tiếp" re-initialises from it.
  - **Keypad pill**: while held and the keypad is open, an amber pill under the amount, `data-testid="entry-held-date-pill"`, `bg-warning-soft text-warning-foreground`, text `entry.heldDatePill` with `{date}` = `formatEntryDayLabel`. Its ✕ (`aria-label` `entry.heldDateClear`) calls `releaseHeldDateTime()` and resets `dateTime` to now.
  - **Date row while held**: `bg-warning-soft/40` and a small tag `entry.heldDateTag`.
- Modify: `en.ts` / `vi.ts`:
  - `entry.heldDatePill` ("Recording for {date}" / "Ghi cho {date}" `// REVIEW`);
  - `entry.heldDateClear` ("Back to today" / "Về hôm nay" `// REVIEW`);
  - `entry.heldDateTag` ("kept until you reopen the app" / "giữ đến khi mở lại app" `// REVIEW`).
- Test (new): `libs/web/screens/src/screens/entry/__tests__/heldDate.test.ts` and `libs/web/screens/src/screens/__tests__/entry-b9-held-date.test.tsx`.

- [ ] Write tests:
  - Store: hold → get returns it; release → null; a value from yesterday stays the same string (no midnight shift).
  - Page: pick yesterday, save, a new entry starts on yesterday with `entry-held-date-pill`; clicking ✕ returns to today; edit mode ignores a held value (Review Focus 2).
- [ ] Implement. Report the files. Don't run tests.

### Task 4: Rewrite fold-based tests and close stage 1 (coordinator)

- [ ] Rewrite the existing unit tests that drive `entry-fold-*`, Xong or `key-done` text (`grep -rlE "entry-fold-|personalEntry.done|'Xong'" libs/web/screens/src`) to the new flow. `entry-fold-motion.test.tsx` becomes the "no view-transition-name" test. Update the helpers in `libs/web/screens/src/test/entry.ts`.
- [ ] `npx nx run-many -t typecheck lint --skip-nx-cache` and `npm test`: all green.
- [ ] Build `@cc/web`, then run the affected e2e specs (`grep -lE "entry-fold|key-done|Xong" e2e/*.ts`).
- [ ] Impeccable critique, then audit, against DESIGN.md and the mockup; fix the findings.
- [ ] Commit "B9 stage 1: tidy the Book add page", push, send status.

## Stage 2: Note dropdown

### Task 5: `suggestNotes` in core (Gemini hydrogen; runs in parallel with Task 6)

**Files:**
- Create: `libs/shared/core/src/noteSuggest.ts`. Export it from `libs/shared/core/src/index.ts`.
- Test (new): `libs/shared/core/src/__tests__/note-suggest.test.ts`.

**Interfaces (produces):**

```ts
export interface NoteUse { note: string; categoryId: string | null; destinationId: string | null; date: string /* YYYY-MM-DD */ }
export interface NoteSuggestion { note: string; uses: number; categoryId: string | null }
export function suggestNotes(args: {
  pool: readonly NoteUse[];
  query: string;
  categoryId: string | null;
  destinationId: string | null;
  today: string;   // YYYY-MM-DD
  limit?: number;  // default 5
}): NoteSuggestion[];
export function foldNote(s: string): string; // lower case, accents and đ/Đ stripped, spaces collapsed
```

**Rules:**
- **Merge** uses whose `foldNote` is equal. The display note is the most recent spelling.
- **Category** = the most frequent `categoryId` among the merged uses; ties go to the most recent.
- **Score** = Σ over uses of (`1 + (age ≤ 90 days ? 1 : 0)`) × (`categoryId` matches the argument ? 2 : 1) × (`destinationId` matches ? 2 : 1).
- **Empty `query`**: keep only uses with the same category when `categoryId` is set, or the same destination when `destinationId` is set (when both are set, either).
- **Non-empty `query`**: keep notes where `foldNote(query)` is a prefix of `foldNote(note)` or of any word in it, and drop notes equal to the query.
- Sort by score descending, then the note alphabetically. Empty or whitespace notes are ignored.

- [ ] Tests: accent-insensitive word start ("pho" → "phở bò"; "bo" → "phở bò"); ranking by count and recency; category boost; destination boost; equal-to-query excluded; "Phở Bò" + "phở bò" merged; the category of a merged note follows the majority. Then implement. Report.

### Task 6: Note combobox and sources (Gemini neon)

**Files:**
- Shadcn: look up a combobox pattern (`popover` + `command`). If one isn't already in `libs/web/ui/src/components/ui/`, add it with `npx shadcn@latest add popover command` run in `libs/web/ui`, then make the imports relative.
- Create: `libs/web/screens/src/components/entry/NoteCombobox.tsx`:

```ts
export interface NoteComboboxProps {
  id: string; value: string; onChange(next: string): void;
  label: string; placeholder: string; required?: boolean;
  suggestions: readonly NoteSuggestion[];        // already ranked
  heading: string;                               // "Hay dùng…" / "Khớp với “…”"
  categoryName(id: string | null): { name: string; icon: string } | null;
  onPick(s: NoteSuggestion): void;
  testId?: string;                               // default 'entry-note-input' on the <input>
  describedBy?: string;
}
```

  - **The field**: an `<input role="combobox" aria-expanded aria-controls aria-autocomplete="list">` at `text-base`.
  - **The list**: a `role="listbox"` floating under the field (absolute, `z-20`, `rounded-xl bg-card border shadow-lg`). It pushes nothing down. It opens on focus or input when it has suggestions, and closes on blur, Escape or a pick.
  - **Options**: pick on `onPointerDown` (preventDefault) or Enter. Arrow keys move `aria-activedescendant`.
  - **Rows**: `min-h-11`, category icon, the note with the matched prefix in `font-semibold`, and muted "`{uses} lần · {category}`" on the right (`entry.noteUses`).
- Create: `libs/web/screens/src/screens/entry/useNoteSuggestions.ts`:
  - Signature: `useNoteSuggestions({ query, categoryId, destinationId, enabled }): { suggestions: NoteSuggestion[]; heading: string }`.
  - Pool: `useTxCopy().snapshot.entries` (note, categoryId, `destinationId: null`, date) plus `useCopyGroupRows(ALL, { enabled })` rows (title or note, `link?.categoryId`, `destinationId: row.tripId`, `activityAt.slice(0,10)`), memoised on the snapshot and rows, never refetched per keystroke.
  - Heading keys: `entry.noteSuggestUsual` ("Often used" / "Hay dùng" `// REVIEW`), `entry.noteSuggestUsualCategory` ("Often used with {name}" / "Hay dùng với {name}" `// REVIEW`), `entry.noteSuggestUsualGroup` ("Often used in {name}" / "Hay dùng trong {name}" `// REVIEW`), `entry.noteSuggestMatch` ("Matching “{q}”" / "Khớp với “{q}”" `// REVIEW`).
  - Copy key: `entry.noteUses` ("{n} times · {category}" / "{n} lần · {category}" `// REVIEW`).
  - Tag key: `entry.categoryFromNote` ("from the note" / "theo ghi chú" `// REVIEW`).
- Modify: `EntryPage.tsx`:
  - The essentials note row uses `NoteCombobox`.
  - `onPick` sets the note. If `!categoryPicked`, it sets `categoryId` to the suggestion's category, `categoryPicked` true, and a new `categoryFromNote` state true.
  - The category row shows the `entry.categoryFromNote` tag while `categoryFromNote` holds. Picking a category by hand clears it.
  - Typing doesn't change the category.
- Test (new): `components/entry/__tests__/NoteCombobox.test.tsx` and `screens/__tests__/entry-b9-note-suggest.test.tsx`:
  - opens on focus with suggestions;
  - filters on typing;
  - Escape closes;
  - picking fills the category only when none is picked, and shows "theo ghi chú";
  - a hand-picked category stays (Review Focus 3);
  - typing makes no `fetch` call.

### Task 7: Close stage 2 (coordinator)

- [ ] Review the diffs, full checks, `npm test`, affected e2e, commit "B9 stage 2: note dropdown", push, status.

## Stage 3: Group mode and one page everywhere

Stage 3 builds on the code stage 1 leaves. The coordinator writes each task's exact file list and interfaces into this section **before dispatching it**, after reading the stage 1 result.

**Architecture decision (coordinator, after reading both forms; recorded 2026-12-19):** the spec's line "ExpenseForm keeps only sport costs" is about the result: one page, same order, same behaviour. Getting there by moving ExpenseForm's split, FX, fund, guest, approval and draft logic into the 5,000-line `EntryPage` would mean rewriting thousands of lines and carries real regression risk. So:

- Both pages share the same B9 building blocks: amount header, essentials list with `NoteCombobox`, and the Cho ai section.
- **Personal adds** stay on `EntryPage` (`/entries/new`).
- **Group adds** are `ExpenseForm` restyled into the identical B9 layout and order: keypad first, note first, Cho ai last with Nhóm / Ai trả / Chia cho.
- **Picking a group in Cho ai on the Book page** hands over in place: the same layout re-renders as the group form, carrying the amount, note, date and currency. There's no animation and nothing to retype.
- **The Book row from a group add:** with the Book on, `ExpenseForm` gains the wallet chip and, after its normal POST, `PUT /api/me/personal/group-links/:id`. This is the same call `useSaveQuickShare` makes today.
- **Sport costs** keep `ExpenseForm`'s sport mode.

What the person sees matches the spec. Only the internal file split differs, and it's reported to the coordinator.

**Refinement:** the Book page's in-page group split already covers payer, split modes and the linked Book row for VND groups. It stays, restyled as Nhóm / Ai trả / Chia cho. Only a **multi-currency** group hands over to the group form, since currency lives there.

The tasks as revised:

- **Task 8 (done):** the group form in the B9 layout, with the title dropdown fed by the group's own expenses.
- **Task 9a:** in the group form, the wallet chip and group-link (Book on), the Nhóm row opening the Cho ai picker, and carried values (`screens/entry/addCarry.ts`).
- **Task 9b:** on the Book page, the Cho ai section as rows (Nhóm / Ai trả / Chia cho) with `ChoAiPicker`; a multi-currency group hands over with the carry; reading the carry when arriving from the group form.
- **Task 10:** `/add` for Book off (last place used), the Home + route, the guest variant ("Gửi để duyệt", fixed Nhóm), and a docked keypad on the group form for phones.
- **Task 11 (done):** `ChoAiPicker`.

The original boundaries, for reference:

- **Task 8 (neon): lift the group parts out of `ExpenseForm`.** They go into `libs/web/screens/src/components/groupExpense/`: payer row and sheet (incl. `FUND_PAYER` and the fund check), split section (five modes, `SplitModePicker`, `SplitBetween`, `SplitPeopleSheet`), currency chip with `FxRateStrip` and `CurrencyRateSheet`, and the outcome line. `ExpenseForm` uses them, with no behaviour change and every `fsl-*` / testid kept.
- **Task 9 (neon): group mode on the add page.** Cho ai = a group or person shows Nhóm / Ai trả / Chia cho with the lifted parts; multi-currency groups get the currency chip; the VND-only limit is lifted with the wallet row converted through VND; the wallet chip stays on inside groups with "Không ghi vào ví"; the group category maps to the personal category via the existing mapping.
- **Task 10 (neon): one page everywhere.**
  - Routes: `/t/:tripId/expenses/new` renders the add page preset to the group (sport groups: + menu keeps "Buổi chơi" → sport `ExpenseForm`); a new `/add` route outside `PersonalRoute` for Book off; the guest variant (group fixed, payer = picked name, "Gửi để duyệt").
  - Book off: last place used in `localStorage` (`cc.add.lastDest.<userId>`).
  - Drafts kept apart by destination; non-sport edits on the add page.
  - Note suggestions for Book off and guests from the loaded group view.
- **Task 11 (hydrogen): Cho ai picker sheet** (Chỉ mình tôi / Nhóm / Một người / turn-on-Book line).
- **Task 12 (coordinator):** test rewrites, e2e for adding inside a group and as a guest, impeccable critique + audit, commit, push, status.

## Stage 4: Savings, investment and loan flows

As in stage 3, the exact specs are written here before dispatch. The boundaries:

- **Task 13 (neon): loans in the wallet picker** ("Khoản vay" section). Chuyển to a loan = a repayment with Loại (Trả góp kỳ này / Trả trước gốc / Phí), principal and interest from the schedule, and the remaining balance line. It reuses `recordLoanPayment` and `contractLoan*`.
- **Task 14 (neon): loan as "from".** A new bank loan from the add page (name, rate, term, interest day, as `LoanFormScreen`), with the disbursement into the wallet.
- **Task 15 (hydrogen): the existing ways in land on the add page with the wallet preset.** These are the savings wallet's "+ Gửi tiết kiệm", the investment wallet's "+ buy or sell", and Recurring's Loans "+". Deposit and trade fields follow the chosen wallet.
- **Task 16 (coordinator):** tests, e2e, critique + audit, commit, push.

## Finish (coordinator)

- `docs/manual-testing/one-add-flow.md`: scenarios per stage plus the 12 add-entry journeys from the feature map. Extend the local seed so each scenario can be tried.
- Check out `feat/one-add-flow` in `C:\repo\experience\coin-crew`, build, restart the tunnel, browser-check it, and report. No PR.

## Stage 4: savings, investment and loan wallets

**Findings.** Savings deposit mode and investment trade mode already live on the one page, and their ways in (`DepositList` "+ Gửi tiết kiệm", WalletScreen +, LoanScreen `?loan=`) already preset the wallet, so nothing to build there. The gaps are the loan journeys. No D1 migration: a new loan is `POST /me/personal/loans`, and its money arriving is an ordinary income entry in the fixed `borrow` ("Đi vay") category.

- **T13 (Neon).** Loans appear in the wallet picker's "Khoản vay" section on the Chuyển "to" side. Picking one turns the page into the existing contract-loan payment mode, keeping the "from" wallet. The "Loại" chips are Trả góp kỳ này / Trả trước gốc / Trả lãi / Phí:
  - an instalment splits into interest (up to the estimate) plus principal, saved as two payments;
  - a line shows what's left to pay after this one.

  The "from" side offers "Khoản vay mới…", which hands over to `/loans/new` with the amount, date and wallet.
- **T14 (Hydrogen).** `LoanFormScreen` takes that handover and adds a "Ghi tiền vay vào ví" switch. After the loan saves, it records the principal as an "Đi vay" income into the repayment wallet on the start date.
- **Follow-up (not in this work).** A second disbursement on an existing loan (the loan's principal is fixed at creation today).
