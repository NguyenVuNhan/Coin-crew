# One add flow (B9)

Date: 2026-12-19. Status: approved by the owner (2026-12-19). Reviewed by a builder check (2026-12-19); its open questions are answered below as owner decisions or marked "my call".
Source: feature map board (bridge B9, "Adding an entry: twelve ways in, two different forms" and the owner's seven notes under it), brainstormed with the owner.
Mockup (clickable Design canvas, owner comments there): https://claude.ai/artifact/LxaQxntdq8ghSNMoAhCQLe
Builds on: B1 + B5 spec `2026-12-19-connect-home-and-plan-design.md` (on the `connect-home-plan` branch). B1 left the + button as it is and handed its future to this spec.

## Why

Where you tap + decides which form opens:

- the Book's **entry form** (`EntryPage.tsx`, about 5,000 lines): keypad first, then category, wallet, a "details" fold and a "Split with people" fold;
- the group **expense form** (`ExpenseForm.tsx`, about 3,000 lines): title first, then payer and split;
- on Home with the Book off, + opens the expense form in the 1:1 quick-expense ledger.

One purchase, two forms, different fields in a different order. The owner's notes (board comments), which are requirements here:

1. The add page is the heart of the app: as few taps as possible, no needless animation.
2. The Xong (done) key should not be required: once the amount is above 0, show the next step straight away.
3. The entry form is too spacious: group the inputs into sections.
4. "Split with" moves to the end; it is rarely used.
5. Picking a group must change the form to show the group's fields, as when adding inside a group, above all **foreign currency** and the **required note**, which today isn't shown clearly.
6. Writing a note is a hassle: suggest notes while typing.
7. Savings, investment and loan wallets may need their own flow and fixed categories; the bank-loan journey was missing from the audit.

Findings from the code that shape this design:

- The Book form's folds open one after another with view transitions (`runTransition`, `viewTransitionName`, `foldTransition.ts`, `fold.isOpen('amount' | 'category' | 'details')`). That is the animation in note 1.
- `SplitWithPeople` can already split a Book entry into a group, but only for **VND** (`groupSplit` is "Expense, VND, new entry only"), so multi-currency groups can't be reached from the Book.
- The phone already keeps a local copy of Book entries (`useTxCopy`) and of group rows (`useCopyGroupRows`) in IndexedDB. `useCategoryGuess` already reads them. This is a free source for note suggestions.

## Decisions taken with the owner

- **Every + opens one amount-first page**: in the Book, on Home with the Book off, inside a group, and for guests on a group link. **Sport-session costs** (court, shuttlecocks, slots) **keep their own form**, reached from the sport group's + menu as today. (Owner.)
- **The wallet chip stays beside the amount**, as today. "Where it goes" does **not** sit there. (Owner.)
- **"Cho ai" (who it's for) is the last section of the form.** Where + was tapped sets its starting value; you change it there. (Owner.)
  - Book home → "Chỉ mình tôi" (just me).
  - Inside a group → that group.
  - Book off → **the last group or person you used**, remembered on this phone. The first time, it asks. "Chỉ mình tôi" isn't offered. (Owner.)
- **No Xong.** Once the amount is above 0, recent categories appear just above the keypad. **Tapping a category picks it and closes the keypad.** A personal add becomes + → category → Lưu. (Owner.)
- **Three tight lists, no folds, no animation** (owner):
  - the amount with the wallet chip on top;
  - the essentials list: **note first** (always, not only for groups), then category, then date;
  - the extras list: repeat, tags, event, leave out of reports;
  - then the Cho ai list.
- **Picking a group changes the form in place** (owner):
  - the Cho ai list grows to Nhóm / Ai trả / Chia cho;
  - a multi-currency group adds a currency chip beside the amount, with the group's rate under it;
  - the note (already the first row) is relabelled "Cho việc gì" and gets a "bắt buộc" (required) tag;
  - Lưu says what's missing.
- **Note suggestions: a dropdown under the note field** (owner, after the first review; replaces the earlier chips):
  - on focus with the field empty: your most-used notes for this category, or for this group;
  - while typing: matches by word start, ignoring accents ("pho" finds "phở bò");
  - **picking a suggestion while no category is picked fills the category that same note was saved with** (owner);
  - the source is data already on the phone: no database reads.
- **The date you pick is held for the next adds until the app is reloaded** (owner: "I add several of yesterday's transactions in one go"). See "Held date".
- **Savings, investment and loan wallets: the wallet decides, in a later stage.** Same + and same page. A savings, investment or loan wallet on either side switches the details to that kind's fields and fixed categories. This adds the missing "take or repay a bank loan" journey. Designed here, built last. (Owner.)
- **Inside a group with the Book on, the wallet chip is on** (also when + was tapped inside the group). When you paid, saving records the money leaving your wallet. "Không ghi vào ví" skips it. (Owner, after the review.)
- **Four stages**, in the order given under "Stages" below. (Owner.)

## Goals

1. One page for every everyday add, with the same order everywhere: amount, essentials, extras, Cho ai.
2. Fewest taps:
   - personal add: + → category → Lưu (3 taps, was 4–5);
   - group add from inside the group: + → note suggestion (which also fills the category) → Lưu.
3. A group picked from the Book gets everything the group form has: payer, all five split modes, foreign currency, the required note.
4. Most notes are one tap on a suggestion, and that tap usually fills the category too.
5. Back-filling a past day takes one date change for the whole batch, not one per entry.
6. No personal-money wording or fields for people who never turned on the Book, and none for guests.

## Non-goals

- Sport-session costs: they keep `ExpenseForm`'s sport mode, reached from the sport group's + menu.
- Statement import, the capture inbox card (`InboxItemPanel`) and recurring-rule editing: unchanged. (They reuse parts of `EntryPage` and must keep working; see "Stage 1".)
- B7 (split a captured payment into a group) and the payday-plan redesign: separate work.
- Receipt photos, OCR, any AI note writing.

## Anti-goals (a failure even if it works)

- **Personal clutter with the Book off.** With the Book off, or as a guest:
  - no wallet chip, no Thu / Chuyển tabs, no repeat or tags;
  - no "Chỉ mình tôi", no "Sổ chi tiêu" wording.
  - One line at the end of the Cho ai picker may offer turning the Book on. Nothing else.
- **Extra database reads.** No request per keystroke, and no new request to build suggestions. The free-plan D1 read budget is a hard limit.
- **Saving a guess the person didn't see.** A guessed category shows clearly, and Lưu never appears on the keypad.
- **Motion for its own sake** on this page: no fold transitions, no view transitions, no sliding keypad.
- **Losing test hooks** on elements that survive (see "Test hooks").

## The page

Mockup artboard 1 is interactive: type an amount, tap a category, change Cho ai, type in the note.

### Top

- Header: close (✕) on the left, title "Thêm giao dịch" (Book on) or "Thêm khoản chi" (Book off, guest).
- **Chi / Thu / Chuyển** tabs, Book on only (today's `EntryTypeSwitch`, `entry-tab-*`).
- **Amount** with the **wallet chip** beside it (`entry-wallet-row`), as today. Book off and guests have no wallet chip.
- A multi-currency group adds a **currency chip** (see "Group mode").

### Keypad stage

- A new add opens with the keypad (`DockedAmountKeypad`), as today. Editing opens with the keypad closed, as today.
- **No Xong key.** The key in its place hides the keypad (⌄). `personalEntry.done` goes away with it.
- **When the amount goes above 0**, a row "Danh mục gần đây · chạm để chọn" appears directly above the keypad. It holds:
  - the guessed category first, when `useCategoryGuess` has one;
  - then `recentCategories`, up to 4 chips;
  - then "Tất cả" (all), which opens the category sheet.
- **Tapping a chip** picks the category and closes the keypad. The form shows with Lưu in the bottom bar.
- **Tapping anywhere outside the keypad** also closes it.
- **The ⌄ key** closes it with no category. The category row then reads "Chọn danh mục" in Turmeric (warning), and Lưu explains it's missing.
- The row appears and disappears without animation. The keypad doesn't move or resize.
- **With a mouse** (`isMousePointer`), there's no docked keypad, as today. The amount is a field, and the recent categories show as a row under it once the amount is above 0.

### Form stage: three lists, then Cho ai

Each list is one white `rounded-xl` grouped list (no card inside a card). Rows are at least 44px (`min-h-11`), label on the left in `text-muted-foreground`, value on the right at `text-base`. All rows are visible: no folds and no "Thêm chi tiết" row.

1. **Essentials**: Ghi chú (note) **first**, with its suggestion dropdown; Danh mục (category); Ngày (date and time, today's `EntryDateRow`). Note first is the owner's choice for every destination: it reads well in group mode and makes "note → category" the natural order.
2. **Extras** (Book on, personal destination only):
   - Lặp lại (repeat, `RepeatField`);
   - Thẻ (tags);
   - the event row(s) when an event matches;
   - Không tính vào báo cáo (leave out of reports).
   - The budget warning stays where it shows today.
3. **Cho ai**: one row showing the destination. With a group or person picked, it grows (see "Group mode").

- **Bottom bar**: Lưu, plus "Lưu và thêm tiếp" where it exists today (`entry-save-btn`, `entry-save-add-btn`). When Lưu can't save, one line above it says why (`entry-save-disabled-reason`): "Nhập số tiền", "Chọn danh mục", or "Thêm "Cho việc gì" để lưu vào nhóm".
- **Wide screens (lg, layout A)**: today's two columns stay (`entry-form-left` / `entry-form-right`). Left: amount, essentials, extras. Right: Cho ai and the save section.
- **Deposit, trade, transfer, loan-link, planned-confirm and rule-edit modes**, which live inside `EntryPage` today, keep working. In stage 1 they only lose their folds. Stage 4 redesigns deposit, trade and loan.

### The Cho ai picker

A `Sheet` (bottom drawer on phones, dialog from 640px) titled "Cho ai?". The sheet's own open and close is the design-system component's and stays.

- **Chỉ mình tôi**: Book on only, subtitle "Sổ chi tiêu".
- **Nhóm** (groups): your active groups, most recently used first. Each shows its kind, people count and "nhiều tiền tệ" when multi-currency is on.
- **Một người** (one person): people from your quick-expense ledger (the 1:1 ledger), most recent first, plus "Người khác…" to add one, as `SplitWithPeople` does today.
- **Book off**: one muted line at the end, "Muốn ghi chi tiêu riêng? Bật Sổ chi tiêu trong tài khoản." `// REVIEW`
- **On the Thu tab** (Book on), the row reads "Từ ai" and offers only Chỉ mình tôi or one person (a loan from a person), as `singlePerson` does today. No groups.
- **On the Chuyển tab**, there's no Cho ai.
- Picking closes the sheet and updates the form in place. A destination picked here also becomes the "last place used" (see Book off).

### Held date

Mockup artboard 1: tap Ngày, pick Hôm qua, save, and start the next add.

- **Why**: the owner often records several of yesterday's transactions in one sitting.
- **Rule**: when you pick a date (and time) other than now, it is **held** for every new add after this one, in every destination (Book, group, person), until the app is reloaded. Picking "Hôm nay" or tapping ✕ on the pill releases it.
- **Where it lives** (my call): in memory only (a small module-level store in `@cc/web-screens`, or a React context at the app shell). Not `localStorage` or `sessionStorage`, so a reload, a PWA restart or reopening the Mini App always starts on today.
- **What's held**: the date and the time you set. A held date is an absolute day (for example 18/12): it doesn't move at midnight.
- **Always visible**, so nothing lands on the wrong day by surprise:
  - on the keypad stage, an amber pill under the amount: "Ghi cho hôm qua 18/12 ✕" (`warning-soft`, at least 36px tall inside a 44px tap area);
  - on the Ngày row: a soft amber background and a "giữ đến khi mở lại app" tag. `// REVIEW` both strings.
- **Not affected**: editing an existing entry, planned-item confirm, rule edit and the capture inbox card neither read nor change the held date.

## Group mode

Mockup artboards 1 (pick a group in Cho ai) and 2.

When the destination is a group, either picked in Cho ai or preset because + was tapped inside it:

- **Note → "Cho việc gì"**:
  - It's already the first row; only its label changes.
  - It carries a "bắt buộc" pill (`warning-soft`) while empty.
  - Its placeholder is an example from the group's own past titles when there is one.
  - The existing hint (`entry-note-required-hint`) stays for screen readers. The visible reason sits above Lưu.
- **Category**: the group expense's category (today's shared fixed categories, `DanhMucSheet`). The keypad's recent-category row uses the same list in group mode.
- **The Cho ai list grows**:
  - **Nhóm** › (the group; tap to change).
  - **Ai trả** › (payer, today's `PayerSheet` / `PayerChip`; defaults to you, or to the name a guest picked).
  - **Chia cho** › (split): mode plus people, for example "Đều · 5 người". It opens today's split UI with **all five modes** (equally, amounts, %, shares, ± adjust; `SplitModePicker`, `SplitBetween`, `SplitPeopleSheet`).
  - **One outcome line**, for example "Mỗi người 5 USD (≈ 131.000₫). Cả khoản vào nhóm; phần của bạn vào Sổ chi tiêu." The Book wording shows only when the Book is on.
- **Foreign currency** (trip groups with multi-currency on, `view.trip.multiCurrency`):
  - A **currency chip** sits beside the amount (`USD ▾`).
  - **Opened from + inside the group**, the page starts in the group's last currency at its last rate, as `ExpenseForm` does today.
  - **Group picked after typing**: the typed number keeps its currency, and the chip shows "₫ VND ▾". Switching the currency keeps the digits and changes their unit. Digits are never silently converted. (My call: you typed the number you paid, and the chip says which currency it was.)
  - Under the amount: "≈ 655.000₫ · 1 USD = 26.200₫ (tỷ giá nhóm)". Tapping it edits the rate (today's `FxRateStrip`, `CurrencyRateSheet`, `fx-rate-strip`, `fx-over-limit`, `fx-lock-released`).
  - **Book on**: the Book row is recorded in the wallet's currency, converted at the group's rate. This is today's `useEntryFx` path, lifted from the VND-only limit.
- **What gets saved** is today's linked pair, unchanged in shape: the group expense, plus (Book on) the linked Book row for your share or payment. No new data model.
- **Wallet inside a group, Book on** (owner): the wallet chip is **on** in group mode too, also when + was tapped inside the group.
  - When you're the payer, it starts on your last-used wallet, and saving records the money leaving it (the same linked pair as above).
  - The chip's sheet offers "Không ghi vào ví" for payments recorded another way (for example a card capture), so nothing is counted twice. Reuse `entry.notFromWallet` wording where it fits, `// REVIEW`.
  - When someone else paid, the chip shows "Không từ ví" and is disabled, as today.
  - This changes today's behaviour: the group form never wrote a wallet row. Say so in the release note.
- **Category with the Book on** (my call): the group expense carries the shared fixed category. The linked Book row gets the personal category from the **existing** fixed-key → personal-category mapping that group shares already use when they flow into the Book (see `directExpense.categoryKey` and the Book's group-category setting). There is no second category picker. The recent-category row and suggestions show the shared categories in group mode.
- **Group fund** (my call): "Ai trả" keeps every payer option `ExpenseForm` has today, including the group fund (`FUND_PAYER`) with its over-limit check. Fund income (`fund/:incomeId/edit`) isn't an expense and stays where it is.
- **Wallet in another currency** (my call): for a non-VND wallet, convert group currency → VND at the group's rate → wallet currency with the existing `useEntryFx` path. One rate the person can see, nothing new to type.
- **Extras list**: hidden in group mode. Repeat and tags are personal. A repeating group expense is out of scope.
- **Person destination** ("Một người", the 1:1 ledger): same shape as a group, minus currency. The rows are Người / Ai trả / Chia cho, and the note is required as today ("Ghi với Minh").

## Book off

Mockup artboard 3.

- **+ on Home** (Book off) opens the page with Cho ai on the **last place used**. That's the last group or person this person added to, kept in `localStorage` per user id, for example `cc.add.lastDest.<userId>`. (My call: the key name is the builder's.)
- **First time**, with nothing remembered: the Cho ai picker opens straight after the amount, in place of the category row. Once picked, it's remembered.
- **Remembered group deleted, archived or left**: fall back to asking.
- **Not shown**: wallet chip, Thu / Chuyển tabs, extras list, Chỉ mình tôi, any "Sổ chi tiêu" wording.
- **Category**: the group's shared category, as in group mode.

## Guests on a group link

Mockup artboard 4.

- + in the guest view opens the same page, with Cho ai **fixed** to the group: no chevron, and the picker doesn't open.
- **Ai trả** defaults to the name the guest picked. **Lưu** reads "Gửi để duyệt" (send for approval). The approval banner and rules are as today: nothing a guest adds changes a balance until a member approves.
- **Category stays**, as in today's expense form. There's no wallet, tabs or extras.
- Suggestions come from the group's expense titles already loaded with the guest page.

## Note suggestions

Mockup: artboard 1 (tap the note, then type "ph" or "ca"), artboard 4.

- **Source** (no new requests, no reads per keystroke):

  | Who / where | Where suggestions come from |
  |---|---|
  | Book on | `useTxCopy` snapshot (past entries' notes and categories) + `useCopyGroupRows` (group expense titles). Confirmed captures are already entries there, so merchant names come for free. Pending inbox items are **not** fetched for this. |
  | Book off, signed in | The picked group's view already loaded for the page (its expenses' titles and categories), or the 1:1 ledger's rows. |
  | Guest | The guest page's already-loaded group view. |

- **Ranking**: one pure function in `@cc/core`, for example `suggestNotes({ pool, query, categoryId, destinationId, now })`, unit tested. It counts uses, weights recent uses more, and boosts the same category and the same group or person. Identical notes are merged ignoring case and accents. The weights are my call, left to the builder; keep them simple and tested.
- **A dropdown, not chips** (owner). It floats under the note row, over the rows below it (white, `rounded-xl`, border and a soft shadow; it pushes nothing down), and closes on blur, on Escape, or when a suggestion is picked.
  - **On focus, field empty**: up to **5** rows, headed "Hay dùng với <category>" (category picked), "Hay dùng trong <group>" (group mode) or "Hay dùng".
  - **While typing**: up to **5** matches, headed "Khớp với “…”". Matching is word start, ignoring accents; reuse `matchesWordStart` from `@cc/web-util/nameSearch`. The typed part is bold. A note equal to the query isn't suggested.
  - **Each row**: the category icon, the note, and muted "12 lần · Ăn uống" on the right. Rows are at least 44px.
  - **Accessibility**: the field is a `combobox` (`aria-expanded`, `aria-controls`, `aria-autocomplete="list"`); the dropdown is a `listbox` of `option`s; arrow keys move, Enter picks, Escape closes. Options react on pointer-down so picking doesn't lose to the field's blur.
  - **Build it from the design system**: look up a combobox / command / popover pattern with the shadcn MCP and add it with `npx shadcn@latest add`, not by hand. It must not open the iOS keyboard twice or jump the page.
- **Picking** fills the note. **If no category is picked yet, it also fills the category that note was saved with** (owner): the most frequent category for that note in the pool, ties to the most recent. The category row then shows a small muted "theo ghi chú" tag until you change it. A category you picked yourself is never overwritten. Picking never changes the amount, wallet, date or Cho ai.
- **Typing a note without picking** doesn't fill the category (my call: only an explicit pick changes another field; the existing `useCategoryGuess` chip above the keypad still offers its guess).
- **Empty pool** (new user, empty group): nothing shows. No placeholders.

## Stage 4: savings, investment and loan wallets (later)

Mockup artboard 5.

- **The wallet decides.** Loans appear in the wallet picker in their own "Khoản vay" section (they're `ContractLoan`s, not wallets, but they're picked like one). On Chuyển, the "to" side can be a savings wallet, an investment wallet or a loan.
- **Loan as "to"** = a repayment. A fixed "Loại" row offers Trả góp kỳ này / Trả trước gốc / Phí. Principal and interest are split from the loan's schedule, and the line under shows what's left after this payment.
- **Loan as "from"** = taking a loan, or a new disbursement. Money goes into the wallet, and a new loan is created from the same page (name, rate, term, interest day: today's `LoanFormScreen` fields). This is the **missing bank-loan journey**.
- **Savings wallet** as "to" = a deposit (term, rate, end date: today's deposit mode). As "from" = a withdrawal or maturity.
- **Investment wallet** = a trade (asset, units, price) with fixed categories Mua / Bán / Cổ tức / Phí (today's trade mode).
- **Today's separate ways in keep working** and land on the same page with that wallet preset: the savings wallet's "+ Gửi tiết kiệm", the investment wallet's "+ buy or sell", and Loans "+" on the Recurring page after B5.
- **Built after stages 1–3.** It needs its own short plan, since loans touch `LoanScreen`, `LoanPlannerScreen` and the Recurring page from B5.

## Stages

Each stage ships on its own.

1. **Tidy the Book's add page** (Book users only; smallest risk).
   - **Keypad**: no Xong; recent categories above the keypad close it; the ⌄ key hides it.
   - **Folds**: removed, with their view transitions and fold motion. All rows visible in three lists.
   - **Note first**: the note row moves to the top of the essentials list for every add.
   - **"Split with people"** moves to the last list, renamed "Cho ai", with today's behaviour, still VND-only for groups. When a group or person is chosen, the note row is relabelled and shows "bắt buộc". This already fixes the unclear required note.
   - **Held date** (see "Held date").
   - Planned-confirm, rule-edit, deposit, trade and transfer modes keep working.
2. **Note suggestions** (Book on first, since the local copies exist there): `suggestNotes` in `@cc/core`, the dropdown on the add page, and note → category fill.
3. **Group mode and one page everywhere.**
   - **Group section**: built from parts lifted out of `ExpenseForm` into shared components (payer, five split modes, currency and rate, outcome line). VND-only lifted.
   - **Routes**: every + routes to the one page.
     - `/entries/new` (Book).
     - The group route `expenses/new` renders the new page preset to the group.
     - A new route for Book off and guests (the builder's call, for example `/add`), outside `PersonalRoute`.
   - **Book off and guests**: the last-place-used memory, and the guest variant.
   - **What's left of ExpenseForm**: only sport costs (and editing them). Suggestions extend to Book off and guests.
   - **Editing** (my call): after stage 3, every non-sport group expense edits on the new page, including ones the old form made. Sport costs edit in the sport form. Linked pairs keep **today's** edit behaviour (no new two-way sync in this work). Making edits update both sides is a follow-up, noted in the plan.
   - **Drafts** (my call): two draft stores, kept apart by destination. Personal adds use the entry draft (`entry-draft-*`). Group and person adds use the expense draft for that group (`expense-draft-*`, `expenseDraft.ts`). + inside a group never offers a personal draft, and the other way round.
4. **Savings, investment and loan flows** as above, plus the bank-loan journey.

## Platforms

- **Web, PWA and the Zalo Mini App**: the same page. Nothing here needs `usePlatform()`.
  - The docked keypad sits above the safe area, as today.
  - In the Mini App, the header follows its rules (`fsl-screen--zmp`, left-aligned title, capsule clearance).
- **Phones first (375px).** Fields are at `text-base` (16px, no iOS zoom), touch targets are at least 44px, and money uses `tabular-nums`.
- **Colours** only from `globals.css` tokens, through Tailwind classes. No raw hex, and no per-component `.css` (enforced by `style-guard.test.ts`).

## Copy

Vietnamese first. Each new string gets `// REVIEW` in `libs/web/i18n/src/vi.ts`, plus an English entry. New or changed strings:

- "Danh mục gần đây · chạm để chọn"
- "Cho ai" / "Cho ai?"
- "Chỉ mình tôi"
- "Một người"
- "Từ ai"
- "bắt buộc"
- "Thêm "Cho việc gì" để lưu vào nhóm"
- "Gửi để duyệt" (reuse it if a key exists)
- the "N lần" count
- the dropdown headings "Hay dùng", "Hay dùng với …", "Hay dùng trong …", "Khớp với “…”", and the "theo ghi chú" tag
- the held-date pill "Ghi cho … ✕" and tag "giữ đến khi mở lại app"
- the outcome line
- the turn-on-the-Book line
- the "≈ … (tỷ giá nhóm)" line (reuse the FX strip's key if one exists)
- stage 4's "Loại" choices

`personalEntry.done` ("Xong") is removed. Reuse existing keys wherever the words already exist (`entry.whatFor`, `entry.noteRequiredPlaceholder`, `entry.shareWith`…).

## Test hooks

- **Keep** every `data-testid` and `fsl-*` class on elements that survive. For example:
  - `entry-wallet-row`, `entry-note-input`, `entry-note-required-hint`, `entry-recent-categories`;
  - `entry-save-btn`, `entry-save-add-btn`, `entry-save-disabled-reason`, `entry-date-row`, `entry-row-field-tags`, `entry-exclude-switch`;
  - `entry-event-group`, `entry-form-columns` / `-left` / `-right`, `entry-tab-*`, `entry-draft-*`;
  - the `deposit-*`, `trade-*`, `transfer-*` and `planned-*` hooks;
  - `fsl-entry-page`, `fsl-screen`, `fsl-screen--zmp`.
- **Removed with the folds**: `entry-fold-amount`, `entry-fold-category`, `entry-fold-details`. Unit tests that drive the folds must be rewritten in stage 1 for the new flow. Today that's about 23 files under `libs/web/screens/src/screens/__tests__/` (`entry-fold-*.test.tsx`, `entry-critique*`, `entry-group-split`, `entry-share-with`, `entry-layout`…) and `libs/web/screens/src/test/entry.ts`. Under the workspace rules, existing tests are changed by the planner, not by Gemini workers. `entry-fold-motion.test.tsx` becomes a test that the page sets no `viewTransitionName`.
- **Stage 3** carries `ExpenseForm`'s hooks over to the group section wherever the element survives: `fsl-expense-form`, `expense-save-and-add`, `shared-payer-row`, `fx-rate-strip`, `fsl-split-row`, `fsl-split-error`, `expense-draft-*`, `fsl-field-error`. Sport-mode hooks (`fsl-sport-*`, `fsl-shuttle-*`) stay in `ExpenseForm`. E2e specs for adding inside a group and as a guest are updated in that stage.

## Tests (for the plans)

- **Stage 1**:
  - The amount going above 0 shows the recent-category row; tapping a chip sets the category and closes the keypad. Today's 4–5 taps become 3: assert there's no Xong button.
  - ⌄ closes with no category and shows the reason.
  - All three lists render with no fold buttons, and no element has a `viewTransitionName`.
  - The note row is the first row of the essentials list in every mode. Choosing a group or person relabels it with "bắt buộc", and Lưu is blocked with the reason.
  - Held date: pick yesterday, save, start a new add → the date is still yesterday and the amber pill shows on the keypad; ✕ or picking today clears it; a reload (new module instance) starts on today; edit and planned-confirm neither read nor set it.
  - The deposit, trade, transfer, planned-confirm and rule-edit tests still pass.
- **Stage 2**:
  - `suggestNotes` unit tests: accent-insensitive word start; ranking by count and recency; the category and destination boosts; no suggestion equal to the query; merging case and accent variants.
  - Page tests: the dropdown opens on focus with top notes, filters while typing, closes on blur and Escape; picking fills the note's category only when none is picked (and shows "theo ghi chú"); a user-picked category is kept; no network request is made while typing.
- **Stage 3**:
  - From the Book, picking a multi-currency group shows the currency chip and rate, and saving creates the group expense in that currency plus the linked Book row in the wallet currency.
  - All five split modes are reachable.
  - Book on, + inside a group: you as payer → the wallet row is written from the chip's wallet; "Không ghi vào ví" → no wallet row; someone else paid → the chip is disabled. The group fund is still offered as payer, with its over-limit check.
  - Book off: no wallet, tabs, extras or Book wording. Cho ai starts on the last place used, and asks when nothing is remembered or the group is gone.
  - Guest: group fixed, payer = picked name, "Gửi để duyệt", saved as waiting for approval.
  - + inside a sport group still offers sport costs in their own form.
- **Stage 4**: its own plan.

## Left to the builder

- Component split. Recommendation: don't grow `EntryPage.tsx` further. Build the page from extracted sections (amount header, essentials list, extras list, Cho ai section, group section), each in `libs/web/screens/src/screens/entry/` or `components/`.
- The localStorage key, the suggestion weights, and the exact route name for Book off and guests.
- Whether the category sheet ("Tất cả") is today's `CategoryPicker` in a `Sheet` or a grid sheet. Either is fine if it uses the `Sheet` wrapper.
- Empty, loading and error states. Follow today's (`SkeletonList`, `InlineError`).
