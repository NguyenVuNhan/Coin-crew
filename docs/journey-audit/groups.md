# CoinCrew User-Journey Audit — Group / Crew Shared Expenses (`GR`)

**Scope:** Create a group/trip (`CreateTrip`, `Groups`, `MyTrips`, `TripRoute`, `MemberTrip`); trip mode (auto-tagging events linked to groups); add a shared expense (`ExpenseForm`, `EntryPage` quick-share flow, `entryWrite`/`entryInput`, split, multi-currency, FX); edit/delete/disable an expense (`entryDelete`, `expenses/routes.ts`); group shares (`GroupRowSheet`, `groupLinks`); Approvals; group Activity & MyActivity; events within a group; CrewAwards story; group rename, archive and delete; group links.  
**Focus:** Adding a shared expense fast (highest-frequency action).  
**Method:** Read-only code audit tracing routes → screens → components → data-access hooks → API routes → DB writes, cross-referenced against `PRODUCT.md`, `DESIGN.md`, `docs/superpowers/specs/*`, and `e2e/*.spec.ts`.

---

## 1. Journey Map

### GR-J1: Create a Group / Trip
- **Trigger / Entry:** Signed-in user on `/groups` (`Groups.tsx:11-37` → `MyTrips.tsx:188,207`) taps "Tạo nhóm mới" (`/trips/new`).
- **Happy Path (Trip, 3 taps + typing, 2 screens):**
  1. `/groups` (`MyTrips.tsx:188`) — Tap primary CTA button (`href="/trips/new"`).
  2. `/trips/new` (`CreateTrip.tsx:199-243`) — Keep default `trip` preset (or tap `sport` radio at `CreateTrip.tsx:214-228`), type group name (`#fsl-trip-name`, max 60 chars).
  3. `/trips/new` (`CreateTrip.tsx:246-252`) — Optionally add roster names in `PeopleInput` (uncommitted `draft` text is auto-included on submit at `CreateTrip.tsx:96-101`), optionally toggle Multi-currency (`CreateTrip.tsx:254-275`, trip preset only) or expand Bank details (`CreateTrip.tsx:277-302`).
  4. `/trips/new` (`CreateTrip.tsx:173-182`) — Tap "Tạo nhóm" → `POST /api/trips` (`apps/api/src/trips/routes.ts:54-352`) → invalidates `['trips']` (and bank/trip/pay/people queries if `myBank` provided) → `navigate('/t/' + tripId, { replace: true })` (`CreateTrip.tsx:79`).
- **Files:** `libs/web/screens/src/screens/Groups.tsx:11-37`, `MyTrips.tsx:101-253`, `CreateTrip.tsx:21-306`, `apps/api/src/trips/routes.ts:54-352`, `apps/api/src/trips/snapshot.ts:765-800`.
- **Success End State:** Lands on `/t/:tripId` (`TripRoute.tsx` → `MemberTrip.tsx`) showing `InviteCard` (no expenses yet, `MemberTrip.tsx:123`) and `EmptyState` with secondary "Thêm khoản chi".

---

### GR-J2: Add a Shared Expense Fast (In-Group `ExpenseForm`)
- **Trigger / Entry:**
  - Member on `/t/:tripId` (`MemberTrip.tsx:166`) taps floating dark `+` FAB (`AppNav.tsx:125-133`) → `/t/:tripId/expenses/new` (1 tap for trip groups; **2 taps** for sport-group admins because `planHref` opens a 2-item popover at `AppNav.tsx:51-70,108-121`).
  - Guest on `/j/:token` taps add expense → `/j/:token/expenses/new`.
- **Happy Path — Equal VND Split (4 taps + 2 text inputs, 2 screens):**
  1. `/t/:tripId` (`MemberTrip.tsx:166`) — Tap `+` FAB (`AppNav.tsx:125-133`). *(Sport admin: +1 tap on "Thêm khoản chi" in popover.)*
  2. `/t/:tripId/expenses/new` (`ExpenseForm.tsx:1824-1836`) — Tap Title input (`#expense-what-for`) and type description (1–80 chars). *(Optional: tap category icon → `DanhMucSheet`, +2 taps.)*
  3. `/t/:tripId/expenses/new` (`ExpenseForm.tsx:1840-1854`) — Tap Amount input (`#expense-amount`) and type amount (supports `180k`, `1,5tr`, `120000+35000`; `ExpenseForm.tsx:328-334`). *(No auto-focus on mount; native OS keyboard instead of docked keypad.)*
  4. *(Optional fast-path variations)*:
     - **Change payer / date:** `SharedDetailsCard` (`ExpenseForm.tsx:1908-1946`, native `<select>` for Paid by; defaults to `me` and today).
     - **Change split people:** Tap `SplitBetween` row (`ExpenseForm.tsx:1954`) → `SplitPeopleSheet` (`ExpenseForm.tsx:2504-2513`) (+2–3 taps).
     - **Non-equal split:** Tap `SplitModePicker` (`=`, `1.23`, `%`, pie, `+/−`; `ExpenseForm.tsx:1957-1966`) and type per-person values (`ExpenseForm.tsx:2381-2475`).
     - **Multi-currency / FX** (travel groups with `multiCurrency: true`): Starts in `view.fxContext.lastCurrency` (`ExpenseForm.tsx:427`). Tap currency pill (`ExpenseForm.tsx:1851`) or `FxRateStrip` (`ExpenseForm.tsx:1857-1864`) → `CurrencyRateSheet` (`CurrencyRateSheet.tsx:111-350`) → fetches `GET /api/trips/:id/exchange-rate?currency=<code>` (`apps/api/src/trips/exchangeRates.ts:58-77`) or uses group's last rate / bank VND total lock.
  5. `/t/:tripId/expenses/new` (`ExpenseForm.tsx:1800-1809`) — Tap primary submit button → `POST /api/trips/:tripId/expenses` (`apps/api/src/expenses/routes.ts:825-957`) → writes `transactions` + `transaction_shares` + `activity` via `commitTripWrite` → dispatches email/push notifications → invalidates `['trip', tripId]` → `leave()` (`ExpenseForm.tsx:1248-1249`).
- **Files:** `libs/web/screens/src/screens/MemberTrip.tsx:56-84,166`, `components/AppNav.tsx:51-133`, `screens/ExpenseForm.tsx:345-2735`, `components/AmountField.tsx:111-140`, `components/SplitBetween.tsx:35-165`, `components/SplitModePicker.tsx:32-130`, `components/CurrencyRateSheet.tsx:111-350`, `apps/api/src/expenses/routes.ts:209-696,825-957`, `apps/api/src/trips/exchangeRates.ts:58-77`.
- **Success End State:** Returns to `/t/:tripId`; member expenses are immediately `approved` and update balances; guest expenses are `pending` until approved by a member (`apps/api/src/expenses/routes.ts:865`).

---

### GR-J3: Add a Shared Expense from Spending Book (`EntryPage` Quick-Share Flow)
- **Trigger / Entry:** Signed-in user with Spending Book (`personalArea`) ON taps `+` FAB on `/trips`, `/groups`, or `/activity` → `AddMenu` (`AddMenu.tsx:53-61`) → `/entries/new?type=expense`.
- **Happy Path — Split with a Group (6–7 taps + typing, 2 screens + 1 sheet):**
  1. `/trips` or `/groups` — Tap `+` FAB (`AppNav.tsx:122-123`) → Tap "Chi tiêu" (`AddMenu.tsx:53-61`).
  2. `/entries/new` (`EntryPage.tsx:570,620`) — Docked amount keypad opens automatically; tap digits + Done.
  3. `/entries/new` — Pick category tile (or rely on `useCategoryGuess`), enter note (required for group share: `EntryPage.tsx:2694-2695`, becomes group expense `description` sliced to 80 chars at `EntryPage.tsx:2715`).
  4. `/entries/new` (`EntryPage.tsx:4547`) — Tap `SplitWithPeople` → pick group from `myGroups` (`EntryPage.tsx:1234-1246,1309-1321`) → loads `useTripView(activeGroup.id)` (`EntryPage.tsx:1248-1255`) → optionally adjust members / `SplitFold` / `PayerChip`.
  5. `/entries/new` — Tap Save → `quickShare.save()` (`libs/web/data-access/src/quickShare.ts:95-145`) runs **two sequential requests**: `POST /api/trips/:tripId/expenses` then `PUT /api/me/personal/group-links/:rootId` (`apps/api/src/personal/groupLinks.ts:126-338`) → invalidates wallets, summary, list, holdings, tags, categories, `['trip', tripId]`, and triggers `txCopy`/`groupCopy` sync (`quickShare.ts:46-58`).
- **Files:** `libs/web/screens/src/components/AddMenu.tsx:18-74`, `screens/EntryPage.tsx:341-500,1221-1360,2688-2880`, `screens/entry/entryDraft.ts:1-71`, `screens/entry/useEntryFx.ts:1-262`, `libs/web/data-access/src/quickShare.ts:17-187`, `apps/api/src/expenses/routes.ts:825-957`, `apps/api/src/personal/groupLinks.ts:126-338`, `apps/api/src/personal/entryWrite.ts:424-780`.
- **Success End State:** Expense created in group + linked to user's personal wallet/category/tags; returns to previous screen (or fresh form if "Lưu & thêm").

---

### GR-J4: Edit, Rollback, Disable/Enable, or Delete an Expense
- **Trigger / Entry:**
  - **In-group edit:** Tap expense row in `ExpenseList` (`ExpenseList.tsx:59`) → `ExpenseDetails` (`ExpenseDetails.tsx:54`) → tap "Sửa" (`rowActions.ts:71`) → `/t/:tripId/expenses/:expenseId/edit` (2 taps), OR swipe left / hover on row → tap "Sửa" (1 swipe + 1 tap).
  - **In-group disable/enable:** Swipe row or open `ExpenseDetails` → tap "Ẩn" / "Bật lại" (`rowActions.ts:74-81`) → `POST /api/trips/:id/expenses/:eid/disable` or `/enable` (`apps/api/src/expenses/routes.ts:1450-1591`).
  - **In-group rollback:** Open `ExpenseDetails` → `ExpenseHistoryList` (`ExpenseDetails.tsx:563`) → rollback → `POST /api/trips/:id/expenses/:eid/rollback` (`apps/api/src/expenses/routes.ts:1045-1198`).
  - **Direct quick-expense delete (Spending Book):** Open `GroupRowSheet` (`GroupRowSheet.tsx:601-609`) → "Xoá" → confirm modal (`GroupRowSheet.tsx:625-653`) → `quickShare.deleteExpense` (`quickShare.ts:167-178`: tries `DELETE /api/trips/:id/expenses/:eid`, falls back to `/disable`).
  - **Personal entry delete:** `EntryPage` edit mode or `TransactionDetail` → `DELETE /api/me/personal/transactions/:id` → `prepareTransactionDelete` (`apps/api/src/personal/entryDelete.ts:48-174`).
- **Happy Path — Edit In-Group Expense (3–4 taps, 3 screens on phone):**
  1. `/t/:tripId` → Tap expense row → `/t/:tripId/expenses/:id` (`TripRoute.tsx:45-64`).
  2. Tap "Sửa" (`ExpenseDetails.tsx:604-618`) → `/t/:tripId/expenses/:id/edit` (`ExpenseForm.tsx`).
  3. Modify fields → Tap "Lưu" → `PATCH /api/trips/:id/expenses/:eid` (`apps/api/src/expenses/routes.ts:960-1042`) → `writeExpenseEdit` supersedes old row (`isLatest=0, status='superseded'`), inserts new head with same `rootId` and new `id` (`routes.ts:739-819`) → `leave()`.
- **Files:** `libs/web/screens/src/components/ExpenseList.tsx:27-65`, `ExpenseDetails.tsx:54-623`, `lib/rowActions.ts:45-84`, `screens/ExpenseForm.tsx:1076-1261`, `components/GroupRowSheet.tsx:299-318,590-654`, `apps/api/src/expenses/routes.ts:739-819,960-1286,1450-1591`, `apps/api/src/personal/entryDelete.ts:48-184`.
- **Success End State:** Edit creates an immutable version chain preserving `rootId`; disable crosses out the expense without deleting history; direct-expense delete removes rows/shares via `guardedTripWrite`.

---

### GR-J5: Group Shares in Spending Book (`GroupRowSheet` & `groupLinks`)
- **Trigger / Entry:** User with Spending Book ON taps a group expense/payment/fund row in `/transactions` or Spending Book overview → opens `GroupRowSheet` (`GroupRowSheet.tsx:138-659`).
- **Happy Path — Recategorize / Change Wallet / Tag / Exclude (2–3 taps, 0 screen changes):**
  1. Tap group row → `GroupRowSheet` opens with outcome banner (`GroupRowSheet.tsx:400-419`).
  2. Tap Category, Wallet (VND-only, `GroupRowSheet.tsx:199-202`), Tags, or toggle "Không tính vào báo cáo" → immediately saves via `PUT /api/me/personal/group-links/:rootId` (`apps/api/src/personal/groupLinks.ts:126-338`).
  3. Optionally tap "Xem trong nhóm" (`GroupRowSheet.tsx:612-621`) → navigates to `/t/:tripId/expenses/:id` (or `/entries/:rootId/edit?group=1` for direct expenses).
- **Files:** `libs/web/screens/src/components/GroupRowSheet.tsx:138-659`, `apps/api/src/personal/groupLinks.ts:112-338`.
- **Success End State:** Personal link metadata updated without mutating shared group data; `personalEventShareMarks` updated if tags changed on an event-covered share (`groupLinks.ts:302-323`).

---

### GR-J6: Approvals (Member Reviewing Guest Additions, Payments, Names, Bank, Membership, Proposals)
- **Trigger / Entry:** Member opens `/t/:tripId` (`MemberTrip.tsx:180,196`) and sees `ApprovalQueue` card at top of feed (or taps "Xem tất cả (N)" → `/t/:tripId/approvals`, `Approvals.tsx:63-74`).
- **Happy Path — Approve 1 Guest Expense (1 tap inline, 1 screen):**
  1. `/t/:tripId` (`ApprovalQueue.tsx:66-111`) — Tap "Duyệt" on top card (`ApprovalsCard.tsx:80-82`) → `POST /api/trips/:id/expenses/:eid/approve` (`apps/api/src/expenses/routes.ts:1305-1376`) → invalidates `['trip', tripId]`, advances queue and hands keyboard focus to next card (`ApprovalQueue.tsx:32-57`).
  - *(Reject: tap "Từ chối" → type required reason (1–140 chars) → tap danger "Từ chối", 3 taps + typing; `ApprovalsCard.tsx:59-85`.)*
- **Files:** `libs/web/screens/src/components/ApprovalQueue.tsx:20-113`, `components/ApprovalsCard.tsx:16-416`, `screens/Approvals.tsx:14-74`, `apps/api/src/expenses/routes.ts:1305-1447`.
- **Success End State:** Expense status becomes `approved` (now affects balances) or `rejected` (with `rejectReason`); when queue empties on `/approvals`, auto-closes back to trip (`Approvals.tsx:20-27`).

---

### GR-J7: Group Activity & Cross-Group MyActivity
- **Trigger / Entry:**
  - **Group Activity:** `/t/:tripId` → tap gear icon (`MemberTrip.tsx:148-155`) → `/t/:tripId/settings` → tap "Lịch sử hoạt động" (`Settings.tsx:163-171`) → `/t/:tripId/activity` (2 taps, 3 screens).
  - **MyActivity:** Tap Activity tab (clock icon) in `AppNav` (`AppNav.tsx:48`) → `/activity` (1 tap, 1 screen).
- **Happy Path:**
  - Group Activity fetches `GET /api/trips/:id/activity` (limit 50, no load-more UI in `Activity.tsx:18-22`) + `useTripView(tripId, 0)` (`Activity.tsx:24`).
  - MyActivity fetches paginated `GET /api/me/activity?before=<createdAt>~<id>` (page size 50, `apps/api/src/me/activity.ts:32-104`) and links expense/payment rows to detail pages (`MyActivity.tsx:68-76,103-109`).
- **Files:** `libs/web/screens/src/screens/Activity.tsx:14-59`, `screens/MyActivity.tsx:20-136`, `apps/api/src/trips/routes.ts:378-434`, `apps/api/src/me/activity.ts:25-107`.
- **Success End State:** Day-grouped chronological audit log with actor name, timestamp, and 6-char `deviceShort`.

---

### GR-J8: Trip Mode / Events Within a Group
- **Trigger / Entry:** Spending Book ON → tap `BookEventRow` on `/trips` → `/events` (`EventsScreen.tsx:150-311`) or `/events/:id` (`EventDetailScreen.tsx:52-657`).
- **Happy Path — Create Trip-Mode Event Linked to a Group (4–5 taps + typing, 2 screens + 1–2 sheets):**
  1. `/events` (`EventsScreen.tsx:241-249,264-272`) — Tap "+ Sự kiện mới" → opens `EventForm` sheet (`EventsScreen.tsx:302`).
  2. Type event name/tag, set dates, pick one or more groups, optional budget limit → Save → `POST /api/me/personal/events` (`libs/web/data-access/src/events.ts:86-101`).
  3. If existing expenses/group shares match the range, `EventExistingSheet` prompts to retroactively tag them (`EventsScreen.tsx:217-218,304-308`; `POST /api/me/personal/events/:id/existing`).
  4. Lands on `/events/:id` (`EventDetailScreen.tsx`) showing own vs group share breakdown (`EventDetailScreen.tsx:477-498`), category bars, by-day rows, and "Xem N giao dịch" link.
  5. While event is active, `useEventShareSync` (`libs/web/data-access/src/events.ts:253-282`) calls `POST /api/me/personal/events/tag-shares` to auto-tag matching group shares; `EntryPage` shows `EntryEventRow` (`EntryPage.tsx:4811`) to auto-tag/untag own expenses in 1 tap.
- **Files:** `libs/web/screens/src/screens/EventsScreen.tsx:150-311`, `screens/EventDetailScreen.tsx:52-657`, `screens/EntryPage.tsx:269-339,1714-1808,4811`, `libs/web/data-access/src/events.ts:42-569`, `docs/superpowers/specs/2026-11-27-trip-mode-design.md`.
- **Success End State:** Event tracks personal + linked group shares under one tag with optional budget bar and report parity.

---

### GR-J9: CrewAwards Story (Sport Groups Only)
- **Trigger / Entry:** Sport-group admin on `/t/:tripId` (`MemberTrip.tsx:103-121`, gated by `preset === 'sport' && can(actor, 'plan_session')`) taps `crew-awards-entry` row → `/t/:tripId/awards` (1 tap, 2 screens).
- **Happy Path (1–2 taps):**
  1. `/t/:tripId/awards` (`CrewAwards.tsx:37-262`) — Loads display fonts dynamically (`loadMemeFonts`, lines 22-35), fetches `useTripView(tripId, 0)` and `useAttendance(tripId)` (lines 48-50), builds slides (`awards`, `wanted`, `verse`, `board`), renders fullscreen `AwardsStory` (`CrewAwards.tsx:248-260`).
  2. Tap left/right or swipe to browse 4 poster styles; optionally switch wanted candidate; tap "Lưu" (`renderMemePng` → `platform.saveImage`, lines 155-173) or "Chia sẻ" (`useImageShare` + `awardShareCard`, lines 175-191).
- **Files:** `libs/web/screens/src/screens/MemberTrip.tsx:103-121`, `screens/CrewAwards.tsx:1-262`, `lib/shareCards.ts:31-43`.
- **Success End State:** 1080×1920 PNG saved to gallery/downloaded or shared to group chat; close (`×`) returns to `/t/:tripId`.

---

### GR-J10: Group Rename, Archive, and Scheduled Delete
- **Trigger / Entry:** Member/admin/organiser on `/t/:tripId` taps gear icon (`MemberTrip.tsx:148-155`) → `/t/:tripId/settings` (`Settings.tsx:32-344`).
- **Happy Path:**
  - **Rename** (admin, active group, 3 taps + typing): Settings → tap "Tên nhóm" (`Settings.tsx:136-148`) → `RenameGroupSheet` (`RenameGroupSheet.tsx:26-96`, auto-focuses & selects text) → edit → Save → `PATCH /api/trips/:id` (`apps/api/src/trips/routes.ts:705-720`).
  - **Archive** (organiser, active group, 3 taps): Settings → tap "Lưu trữ nhóm" (`Settings.tsx:312-320`) → native `window.confirm` (`Settings.tsx:94`) → `POST /api/trips/:id/archive` (`apps/api/src/trips/routes.ts:470-495`) → `goBack()`.
  - **Unarchive** (organiser, archived & not pending delete, 2 taps): Settings → tap "Mở lại nhóm" (`Settings.tsx:272-274`) → `POST /api/trips/:id/unarchive` (`routes.ts:498-542`) → `goBack()`.
  - **Schedule Delete** (organiser, archived group, 3 taps): Settings → tap "Xoá nhóm" (`Settings.tsx:282-292`) → `DeleteGroupSheet` (`DeleteGroupSheet.tsx:20-87`) → tap danger confirm → `POST /api/trips/:id/delete` (30-day grace, `routes.ts:545-605`).
  - **Cancel Delete** (organiser, 1–2 taps): `DeletePendingBanner` on `MemberTrip` (`MemberTrip.tsx:91-97`) or "Huỷ xoá" on Settings (`Settings.tsx:245-257`) → `POST /api/trips/:id/cancel-delete` (`routes.ts:608-646`).
- **Files:** `libs/web/screens/src/screens/Settings.tsx:32-344`, `components/RenameGroupSheet.tsx:1-96`, `components/DeleteGroupSheet.tsx:1-87`, `libs/web/data-access/src/groupName.ts:1-26`, `libs/web/data-access/src/tripDelete.ts:1-46`, `apps/api/src/trips/routes.ts:470-646,705-767`, `apps/api/src/trips/purge.ts:63-161`.
- **Success End State:** Name updated immediately via optimistic cache update (`groupName.ts:12-18`); archive freezes writes; delete schedules 30-day purge (`purgeDeletedGroups`).

---

### GR-J11: Group Links (Invite, View-Only, Regenerate)
- **Trigger / Entry:**
  - Brand-new group (0 expenses): `InviteCard` at top of `MemberTrip` (`MemberTrip.tsx:123`, `InviteSheet.tsx:228-264`) — Share or Copy in 1 tap.
  - Existing group: `/t/:tripId` → tap `PeopleEntry` (`MemberTrip.tsx:176,191`) → `/t/:tripId/people` → tap Invite / "Link nhóm" → opens `InviteSheet` (`InviteSheet.tsx:191-225`) with Group link + View-only link + Regenerate.
- **Happy Path — Share Group Link (1 tap on new group; 3 taps on active group):**
  - Tap Share (`navigator.share` on web, `platform.share(inviteCard(...))` on Zalo Mini App; `InviteSheet.tsx:53-77`) or Copy (`navigator.clipboard.writeText`, lines 42-51).
  - Regenerate: Tap "Tạo link mới" → confirm `Modal` (`InviteSheet.tsx:168-185`) → `POST /api/trips/:id/links/regenerate` (`apps/api/src/trips/routes.ts:437-467`).
- **Files:** `libs/web/screens/src/components/InviteSheet.tsx:1-265`, `lib/shareCards.ts:19-29`, `apps/api/src/trips/routes.ts:437-467`.
- **Success End State:** Link shared/copied; regenerating invalidates old token immediately.

---

## 2. Friction & UX Gaps

1. **Slow fast-path for adding a group expense (`ExpenseForm.tsx` vs `EntryPage.tsx`):**
   - **No auto-focus on mount:** `ExpenseForm.tsx:1824-1854` does not focus Title or Amount on open, adding an extra tap before typing.
   - **No docked numeric keypad:** Unlike `EntryPage.tsx:570,620` (which opens `DockedAmountKeypad` immediately), `ExpenseForm.tsx:1840` passes no `tap` prop to `AmountField`, forcing the native OS keyboard.
   - **No "Save & add another" action:** On a trip after paying for several items, `ExpenseForm.tsx:1249` always calls `leave()`, forcing a full round-trip to `MemberTrip` and re-tapping `+` per expense (whereas `EntryPage.tsx:358` supports "Lưu & thêm").
   - **No draft persistence:** `ExpenseForm.tsx` has no localStorage draft recovery (unlike `entryDraft.ts` in `EntryPage`). Switching apps or an accidental back-swipe in Zalo's in-app browser discards a complex multi-person split or sport bill.
   - **No `SmallAmountModal` guard:** `ExpenseForm.tsx:1895-1902` shows `AmountSuggestionChips` for `1..999`, but if a user types `50` meaning `50.000₫` and taps Add, it submits `50₫` silently without `SmallAmountModal` confirmation (unlike `EntryPage.tsx:579`).
   - **Sport admin extra tap:** In sport groups, tapping `+` FAB opens a 2-option popover (`Plan session` / `Add expense`, `AppNav.tsx:51-70,108-121`), adding 1 tap to the most frequent action.
2. **Silently disabled Submit button on `ExpenseForm.tsx:1806`:**
   - The submit button sets `disabled={!canSubmit || isSubmitting}` (`ExpenseForm.tsx:1806`). Because it is disabled, tapping it when title is blank, amount is empty, FX rate is unset, or split doesn't add up gives **zero feedback** — even though `submitExpense()` has inline validation & focus logic (`setTitleError` + `titleInputRef.current?.focus()` at `ExpenseForm.tsx:1077-1081`) that is unreachable by tapping the button!
3. **Infinite skeleton on initial load error in `ExpenseForm.tsx:2585-2639`:**
   - Line 2585 checks `if (isLoading || !view)` **before** line 2631 checks `if (tripError)`. When `useTripView` fails on initial load (`isLoading === false`, `view === undefined`, `tripError !== null`), the user is trapped on a permanent skeleton with no `InlineError` and no Retry button.
4. **Native `window.confirm()` used for Archive and Leave in `Settings.tsx:94,110`:**
   - Violates `DESIGN.md:470` ("Always use the `Sheet` / `Modal` wrappers; focus moves in on open and returns on close") and behaves inconsistently in Zalo's WebView / iOS standalone PWA (whereas Delete uses `DeleteGroupSheet` and Regenerate Link uses `Modal`).
5. **Group Activity (`/t/:tripId/activity`) has no pagination and non-clickable rows (`Activity.tsx:18-55`):**
   - The API supports cursor pagination (`?before=`, `apps/api/src/trips/routes.ts:385-412`, limit 50), but `Activity.tsx:18-22` only fetches the first 50 items with no "Load more" button (unlike `MyActivity.tsx:120-130`).
   - Rows in `Activity.tsx:45-52` are plain `<li>` text — users cannot tap an expense/payment log entry to open its details (unlike `MyActivity.tsx:103-109`).
6. **`MyActivity` error & loading UX bugs (`MyActivity.tsx:53,59,122`):**
   - On initial load failure, `InlineError`'s `onRetry` calls `fetchNextPage()` instead of `refetch()` (`MyActivity.tsx:53`).
   - If a later "Load more" request fails, `!error` at `MyActivity.tsx:59` hides the entire already-loaded activity list and replaces it with `InlineError`.
   - The "Load more" `Button` (`MyActivity.tsx:122-128`) lacks `loading={isFetchingNextPage}`, so tapping it shows no spinner and allows duplicate clicks.
7. **Inconsistent multi-currency & category support between `ExpenseForm` and `EntryPage` group splits:**
   - When adding a group expense from Spending Book (`EntryPage.tsx:1350-1351`), `showCurrencyButton = canUseFx && !isActiveSplit` disables foreign currency even if the picked group has `multiCurrency: true`.
   - `EntryPage.tsx:2733-2740` omits `categoryKey` when saving to `activeGroup` (unlike direct split at `EntryPage.tsx:2858`), so other group members never see the fixed category picked on `EntryPage`.
8. **Accessibility & touch-target / label nits:**
   - `ExpenseForm.tsx:2228,2250,2278,2300`: Sport guest stepper buttons have **hardcoded English `aria-label`** (`Decrease female guest for ${person.name}`) regardless of Vietnamese UI language.
   - `ExpenseForm.tsx:1648-1677`: Sport shuttlecock qty/unit-price inputs use `placeholder="26.67k"` and `type="number"` for qty (`min=0 max=100`), while `ExpenseForm.tsx:1624` court input uses `type="text" inputMode="decimal"` without `AmountField`'s expression evaluation (`120k+30k` won't evaluate in `parseVnd`).
   - `ExpenseDetails.tsx:605-617`: All action buttons share one `loading={busy}` flag, so tapping "Ẩn" shows a spinner on "Sửa" too.

---

## 3. Correctness & Robustness Risks

1. **SECURITY / PERMISSION BUG — Sharing View-Only Link in Zalo Mini App shares the Editable Group Link (`InviteSheet.tsx:55-60`, `shareCards.ts:19-29`):**
   - In `InviteSheet.tsx:97-120`, `LinkBlock` passes `view` and `url` to `useLinkActions(view, url)` for both `which="group"` and `which="view"`.
   - Inside `useLinkActions.share()` (`InviteSheet.tsx:55-60`), when `platform.kind === 'zmp'`, it ignores `url` and calls `platform.share(inviteCard(view, platform.apiBase))`.
   - `inviteCard()` (`shareCards.ts:19-29`) ALWAYS uses `groupToken(view)` (`view.links?.group`). Thus, tapping **Share** on the **View-only link** in the Zalo Mini App leaks the **editable group link** instead of the read-only link.
2. **BROKEN WRITE — Creating a new tag in `GroupRowSheet` always fails with `404 Tag not found` (`GroupRowSheet.tsx:288-293` vs `apps/api/src/personal/groupLinks.ts:201-211`):**
   - `GroupRowSheet` renders `TagInput` (which lets users type new tag names) and maps `nextNames` via `tagIdByLowerName.get(name.toLowerCase()) ?? name`, sending raw new tag names inside `tagIds` to `PUT /api/me/personal/group-links/:rootId`.
   - `groupLinks.ts:201-211` queries `personalTags.id IN tagIdsInput` and throws `404 Tag not found` for any name that isn't an existing tag ID (unlike `entryWrite.ts:213-281` which creates missing tags via `planTags`).
3. **RUNTIME CRASH — Live poll adding a participant while `ExpenseForm` is open in Sport mode (`ExpenseForm.tsx:572-599,2231-2310`):**
   - `ExpenseForm` polls `useTripView(tripId, 20000)` (`ExpenseForm.tsx:2567`), but `sportGuests` is initialized once in `useState` (`ExpenseForm.tsx:572`). If a new person is added to the sport group while the form is open and gets included, `prev[person.id]!` in the stepper/fixed-amount `onClick`/`onChange` handlers (`ExpenseForm.tsx:2234,2256,2284,2306,2336,2350`) dereferences `undefined` and throws a `TypeError`.
4. **STALE CACHE — Group mutations do not invalidate `['trips']`, `['me', 'activity']`, or personal Spending Book caches:**
   - `ExpenseForm.tsx:1111,1174,1178,1218,1222,1248` invalidates only `['trip', tripId]`.
   - `useTripAction.ts:21` (used by `ApprovalQueue`, `ApprovalsCard`, `ExpenseDetails`, `ExpenseList`) invalidates only `['trip', tripId]`.
   - `Settings.tsx:99` (archive/unarchive) invalidates only `['trip', tripId]`, NOT `['trips']`.
   - Result: Navigating back to `/groups` (`MyTrips`) shows stale group balances and stale active/archived lists; `/activity` (`MyActivity`) misses the new action; Spending Book group shares wait for background sync instead of invalidating immediately.
5. **NON-ATOMIC CONVERT — Converting a personal entry to a quick-share in `EntryPage.tsx:2848-2875` can duplicate data:**
   - `quickShare.save(...)` writes the group expense + group link, and *then* `await deleteEntry.mutateAsync(id)` deletes the original personal entry (`EntryPage.tsx:2873-2875`). If the second call fails (network drop / 500), the user ends up with **both** the personal entry and the new shared expense counting toward wallet balance and reports.
6. **ORPHANED DB ROWS on 30-day permanent group purge (`apps/api/src/trips/purge.ts:38-56`):**
   - `purgeDeletedGroups` deletes 17 `TRIP_SCOPED_TABLES` plus transactions/shares/links, but omits `trip_balance_cache` (`libs/api/db/src/schema.ts:981-990`), `personal_event_groups` (`schema.ts:1155-1164`), and `personal_event_share_marks` (`schema.ts:1167-1177`), none of which have `ON DELETE CASCADE` to `trips.id`. Purged groups leave permanent orphaned rows; events referencing a purged group silently render a blank group name (`EventDetailScreen.tsx:126-129`).
7. **Client-side missing archived guard on `ExpenseForm.tsx:2561-2735`:**
   - Direct navigation to `/t/:tripId/expenses/new` or `/edit` on an archived group renders the full editable form and only fails on submit with a server error (unlike `MemberTrip.tsx:56-72` which hides add/edit controls).
8. **Silent fallback on `Activity.tsx:24` when `useTripView` fails:**
   - `Activity.tsx:24` destructures `{ view, isLoading: viewLoading }` and ignores `error`. If `GET /api/trips/:id` fails while `/activity` succeeds, `activityLine(item, undefined, t)` renders with missing participant names instead of showing an error or retry.
9. **Cache nuke & wrong redirect on Leave Group (`Settings.tsx:115-116`):**
   - `handleLeave` calls `queryClient.resetQueries()` (clearing `['me']` and every cached screen) and navigates to `/` (Landing) instead of `/groups`, causing an unnecessary `/` → `/trips` redirect bounce and full refetch.

---

## 4. Performance

> Context from `PRODUCT.md:73`: Cloudflare Workers + D1 free plan — **D1 reads are a hard daily budget**; once exceeded, queries fail for the rest of the day.

1. **`useTripView` fires `GET /api/trips/:id/version` even when `pollMs === 0` AND immediately at `t = 0ms` on every mount (`libs/web/data-access/src/hooks.ts:87-94`):**
   - `isPollingEnabled = isViewLoaded && isDocumentVisible && !stopped` omits `pollMs > 0`.
   - Callers that pass `pollMs = 0` (`Settings.tsx:40`, `Activity.tsx:24`, `CrewAwards.tsx:48`) still trigger `GET /api/trips/:id/version` immediately after `GET /api/trips/:id` resolves (and on every focus/remount).
   - Callers with `pollMs = 20000` (`TripRoute.tsx:105`, `ExpenseForm.tsx:2567`, `EntryPage.tsx:365,1253`) also fire an immediate `t = 0ms` `/version` check right after `GET /api/trips/:id` just returned the latest version!
2. **Unconditional `useLedger()` call on every `TripRoute` mount (`TripRoute.tsx:95`, `people.ts:67-81`):**
   - `TripRoute.tsx:95` calls `useLedger()` unconditionally (default `enabled: true`) solely to build `forbiddenNav` if `error?.code === 'FORBIDDEN'`.
   - Every single group page view (including guests and viewers, who get a 401!) fires a wasted `GET /api/me/ledger` request. Should be `useLedger({ enabled: Boolean(user) && error?.code === 'FORBIDDEN' })`.
3. **Unconditional `useGroupPeople()` call on every `ExpenseForm` open (`ExpenseForm.tsx:359`, `people.ts:267-274`):**
   - `useGroupPeople()` has no `enabled` option and always fetches `GET /api/me/people/candidates`, even when `!isDirect` (every normal trip/sport group expense form, including guests!). `splitCandidates` at `ExpenseForm.tsx:379` immediately discards it when `!isDirect`.
4. **Over-fetching on `EntryPage` when creating a plain personal expense (`EntryPage.tsx:359-367,1234`):**
   - Opening `/entries/new` unconditionally calls `useLedger()`, polls `useTripView(ledger.tripId, 20_000)` every 20s, and calls `useMyGroups()` — even if the user never taps "Chia với ai?".
5. **Over-fetching on `Activity.tsx:24`:**
   - `Activity.tsx:24` fetches the entire `TripView` (`GET /api/trips/:id`, including all expenses, history, shares, payments, locations, ratings) just to resolve participant names for `activityLine` — whereas `GET /api/me/activity` (`apps/api/src/me/activity.ts:69-83`) already embeds `names` per item in the response!
6. **Sequential N+1 DB writes when creating a group with bank details (`apps/api/src/trips/routes.ts:340-348`):**
   - `POST /api/trips` with `myBank` loops over every other active trip the user belongs to and executes `await commitTripWrite(db, otherTripId, ...)` sequentially in a `for` loop (2+ D1 queries per trip).
7. **Monolithic lazy screen bundles (`ExpenseForm.tsx` = 2,735 lines; `EntryPage.tsx` = 5,017 lines):**
   - `ExpenseForm.tsx` bundles travel FX, fund-paid logic, sport planning, AI booking image compression (`compressBookingImage`), and turnout reliability into one chunk, so opening a simple travel group expense downloads and parses all sport-planning code.
   - `EntryPage.tsx` (5,017 lines) bundles personal entries, transfers, investment trades, term deposits, loan payments, recurring rules, capture inbox, events, budgets, and quick-share group splits into one component with dozens of hooks/effects.

---

## 5. Test Coverage Gaps

Evidence checked across all `e2e/*.spec.ts` files and `libs/web/screens/src/**/*.test.*`:

| Journey / Area | Current Coverage | Verified Gap |
|---|---|---|
| **Multi-currency group expenses & FX** | Unit tests (`currency-rate-sheet*.test.tsx`, `settings-multi-currency.test.tsx`, `entry-fx.test.ts`) | **Zero E2E coverage** (`Select-String` across `e2e/*.spec.ts` returned 0 matches). No E2E for enabling multi-currency, picking a foreign currency, fetching/overriding rate, locking/releasing bank VND total, or splitting in foreign currency. |
| **Group Archive, Unarchive, 30-day Scheduled Delete & Cancel** | Unit tests (`settings-delete.test.tsx`, `trip-delete-banners.test.tsx`, `trip-delete.test.tsx`) | **Zero E2E coverage.** No E2E for archiving a group, toggling "Show hidden" on `/groups`, scheduling deletion, seeing `DeletePendingBanner`, or cancelling deletion. |
| **Expense Edit Rollback (Version History)** | Unit test (`expense-history-and-updates.test.tsx`) | **Zero E2E coverage** for rolling back an edited expense via `ExpenseHistoryList` → `POST /rollback`. |
| **Adding a Group Expense from Spending Book (`EntryPage` → pick group)** | `e2e/entry-with-person.spec.ts` covers direct person splits only | **No E2E** for picking a multi-person group inside `EntryPage` (`SplitWithPeople` → `pickedGroupId` → `quickShare.save` → verifying it appears in the group and Spending Book). |
| **Group Activity & MyActivity** | No dedicated E2E spec | **Zero E2E coverage** for `/t/:tripId/activity` or `/activity` pagination (`activity-load-more`) and row navigation. |
| **Zalo Mini App View-Only Link Share** | `apps/zalo/src/platform/__tests__/zaloMiniApp.test.ts` tests bridge only | **No unit or E2E test** asserting `InviteSheet` shares the `view` token (rather than `group` token) when `which="view"` on `platform.kind === 'zmp'` — which is why bug #1 in Section 3 slipped through. |
| **New Tag Creation in `GroupRowSheet`** | `e2e/group-shares-extras.spec.ts` (G-16) uses an existing/pre-created tag or unverified flow | **No test** for creating a brand-new tag inside `GroupRowSheet` — which is why the 404 bug in Section 3 (#2) slipped through. |
| **ExpenseForm Error State (`tripError` with `!view`)** | `ExpenseForm` unit tests mock happy views | **No unit/E2E test** verifying `ExpenseForm` renders `InlineError` when initial `useTripView` fails. |

---

## 6. Optimization Recommendations

| ID | Title | Impact | Effort | Evidence | Proposed Change |
|---|---|---|---|---|---|
| **GR-1** | Fix Zalo Mini App sharing editable group link instead of view-only link | **H** | **S** | `libs/web/screens/src/components/InviteSheet.tsx:55-60`, `libs/web/screens/src/lib/shareCards.ts:19-29` | Pass `which` into `useLinkActions` and `inviteCard` (or add `viewOnlyCard(view, origin)`) so `which === 'view'` builds `path: 'j/' + encodeURIComponent(view.links.view)` instead of `groupToken(view)`. |
| **GR-2** | Fix `useTripView` firing `/version` when `pollMs === 0` and at `t = 0ms` | **H** | **S** | `libs/web/data-access/src/hooks.ts:87-94`, `Settings.tsx:40`, `Activity.tsx:24`, `CrewAwards.tsx:48` | Gate `isPollingEnabled` on `pollMs > 0 && isViewLoaded && isDocumentVisible && !stopped`, and set `initialDataUpdatedAt` / `staleTime: pollMs` on `versionQuery` (using `view.trip.version`) so it waits `pollMs` before the first `/version` poll instead of firing at `t = 0ms`. |
| **GR-3** | Stop unconditional `useLedger()` on `TripRoute` and `useGroupPeople()` on `ExpenseForm` | **H** | **S** | `libs/web/screens/src/screens/TripRoute.tsx:95`, `screens/ExpenseForm.tsx:359`, `libs/web/data-access/src/people.ts:67-81,267-274` | Pass `{ enabled: Boolean(user) && error?.code === 'FORBIDDEN' }` to `useLedger()` in `TripRoute`; add `{ enabled?: boolean }` to `useGroupPeople()` and pass `{ enabled: isDirect }` in `ExpenseForm`. Saves 1–2 Worker/D1 requests on every group & expense view. |
| **GR-4** | Speed up `ExpenseForm` for fast expense entry (auto-focus, Save & add another, draft save, SmallAmount guard) | **H** | **M** | `libs/web/screens/src/screens/ExpenseForm.tsx:412-448,1248-1249,1800-1903`, `screens/entry/entryDraft.ts` | 1) Auto-focus Title (or Amount) on new expense open; 2) Add "Lưu & thêm" secondary button on new group expenses; 3) Persist in-progress form state to `localStorage` (debounced, cleared on submit); 4) Add `SmallAmountModal` confirmation when `1 <= VND <= 999`; 5) Keep Submit enabled and scroll/focus the first invalid field with inline error instead of silently disabling the button. |
| **GR-5** | Fix `ExpenseForm` infinite skeleton when initial `useTripView` fails | **H** | **S** | `libs/web/screens/src/screens/ExpenseForm.tsx:2585-2639` | Check `if (tripError)` **before** `if (isLoading || !view)` so network/permission errors render `InlineError` with Retry instead of an eternal skeleton. |
| **GR-6** | Fix 404 when creating a new tag in `GroupRowSheet` | **H** | **S** | `libs/web/screens/src/components/GroupRowSheet.tsx:288-293`, `apps/api/src/personal/groupLinks.ts:201-211` | Accept `tagNames?: string[]` (or resolve/create missing tags via `planTags` from `entryWrite.ts`) in `PUT /api/me/personal/group-links/:rootId`, and send tag names from `GroupRowSheet`. |
| **GR-7** | Invalidate `['trips']`, `['me', 'activity']`, and group-copy sync after group mutations | **M** | **S** | `libs/web/screens/src/screens/ExpenseForm.tsx:1248`, `lib/useTripAction.ts:21`, `screens/Settings.tsx:99` | Create a shared `invalidateTripMutation(queryClient, tripId)` helper that invalidates `['trip', tripId]`, `['trips']`, and `['me', 'activity']`, and calls `requestGroupCopySync()` when `personalArea` is ON. |
| **GR-8** | Guard `sportGuests[person.id]` against live-poll participant additions | **M** | **S** | `libs/web/screens/src/screens/ExpenseForm.tsx:572-599,2231-2356` | Replace `prev[person.id]!` with `const curr = prev[person.id] ?? { guestFemaleSlots: 0, guestMaleSlots: 0, fixedText: '' }` in all `setSportGuests` updaters so newly polled participants never crash the form. |
| **GR-9** | Clean up orphaned rows in `purgeDeletedGroups` | **M** | **S** | `apps/api/src/trips/purge.ts:38-56`, `libs/api/db/src/schema.ts:981-990,1155-1177` | Add `tripBalanceCache` and `personalEventGroups` to `TRIP_SCOPED_TABLES` (and delete `personalEventShareMarks` for deleted `transactions.rootId`) inside `purgeDeletedGroups`. |
| **GR-10** | Replace `window.confirm` in `Settings` with `Modal`/`Sheet` and fix Leave redirect | **M** | **S** | `libs/web/screens/src/screens/Settings.tsx:93-121` | Use `Modal` (matching `InviteSheet` / `DeleteGroupSheet`) for Archive and Leave confirmations; on Leave, invalidate `['trips']` and `['me', 'activity']` (not `resetQueries()`) and navigate to `/groups`. |
| **GR-11** | Fix `MyActivity` retry/error hiding and add pagination + links to group `Activity` | **M** | **S** | `libs/web/screens/src/screens/MyActivity.tsx:53-59,122-128`, `screens/Activity.tsx:18-55`, `apps/api/src/trips/routes.ts:378-434` | In `MyActivity`: call `refetch()` when `items.length === 0`, keep loaded items visible when `fetchNextPage` errors, and pass `loading={isFetchingNextPage}`. In `Activity`: return `names` from `GET /trips/:id/activity` (removing the full `useTripView` fetch), add `useInfiniteQuery` load-more, and link expense/payment rows to detail pages. |
| **GR-12** | Lazy-load `useLedger` / `useTripView` / `useMyGroups` in `EntryPage` only when Split is opened | **M** | **M** | `libs/web/screens/src/screens/EntryPage.tsx:359-367,1234` | Gate `useLedger()`, `useTripView(ledger.tripId)`, and `useMyGroups()` on `isDirectEdit || splitSheetOpen || isActiveSplit` so plain personal expenses do not poll the direct ledger every 20s or fetch groups. |
| **GR-13** | Parity for `EntryPage` group splits (send `categoryKey`, support multi-currency groups) | **M** | **M** | `libs/web/screens/src/screens/EntryPage.tsx:1350-1351,2733-2740` | Map fixed `categoryId` → `categoryKey` in `activeGroup` saves (matching direct split at line 2858); allow FX when `pickedGroupView?.trip.multiCurrency` is true. |
| **GR-14** | Add missing E2E specs for Multi-currency FX, Archive/Delete, Expense Rollback, and `EntryPage` Group Split | **M** | **M** | `e2e/*.spec.ts` (0 matches for FX/archive/delete/rollback) | Add Playwright specs covering: 1) travel multi-currency create + FX rate + bank total lock/release; 2) archive → show hidden → schedule delete → cancel delete; 3) expense edit + rollback; 4) `EntryPage` picking a multi-person group; 5) `InviteSheet` ZMP view-only share unit test. |
| **GR-15** | Split `ExpenseForm.tsx` (2,735 LOC) into travel/core vs lazy sport-planning chunks | **L** | **L** | `libs/web/screens/src/screens/ExpenseForm.tsx:1-2735` | Extract sport planning/location/AI-extraction UI into a lazy-loaded sub-component so travel and quick-expense users don't download sport-only code; localize hardcoded English `aria-label` strings at lines 2228–2300. |
