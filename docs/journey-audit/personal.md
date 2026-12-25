# CoinCrew User-Journey Audit — Personal Money Management (`PM`)

> **Scope:** Home dashboard; SpendingBook; quick personal expense/income/transfer entry (`EntryPage`, `entry/entryDraft`, `useEntryFx`); `TransactionsScreen` search & `TransactionDetail`; Wallets & `WalletScreen` (multi-currency, visibility, term deposits); Categories & Tags; Budgets & `BudgetDetail` (snackbar); `RecurringScreen` & `RuleDetailScreen`; `ReportsScreen` & `ReportCategoryScreen`; `EventsScreen` & `EventDetailScreen`; `AssetsScreen` & holdings.
>
> **Focus:** Daily logging speed, whether the dashboard answers *"how am I doing this month?"*, Cloudflare D1 read budget, and web vs. Zalo Mini App parity.

---

## Executive Summary

- **Daily logging speed:** Logging a plain personal expense from SpendingBook takes **6 taps / 2 screens** (`+` FAB -> `Chi tiêu` in `AddMenu` -> amount digits -> `Xong`/category -> `Lưu`). The extra popover tap in `AddMenu` (`AddMenu.tsx:52-71`) slows every daily entry despite `EntryPage` already having `Chi / Thu / Chuyển` tabs, and `EntryPage` cannot even render the `+` FAB until an unrelated `useLedger()` call finishes (`Home.tsx:52,107-109`).
- **Does the dashboard answer "how am I doing this month?"** Partially, but buried and fragmented. `BookTotal` (`SpendingBook.tsx:183-204`) displays monthly spent and income as a non-clickable `12px` caption (`text-xs`) beneath the wallet balance and pie—with no net cashflow (`Thu − Chi`) and no month-over-month delta. Meanwhile, `WalletPie` violates `DESIGN.md:341,497` ("The Quiet Overview Rule") by printing every wallet's VND amount on the overview (`SpendingBook.tsx:205`, `WalletPie.tsx:75`).
- **Critical D1 read & Zalo Mini App risks:**
  1. `EntryPage` calls `useDismissedMatch` on **every keypad digit** without debounce (`EntryPage.tsx:1194-1199`, `inbox.ts:241-269`) and polls `useTripView` every 20s unconditionally (`EntryPage.tsx:359-367`).
  2. `EntryPage` builds a custom `<header>` without `<Screen>` (`EntryPage.tsx:3587-3589`), breaking Zalo Mini App safe-area top padding and overlapping Zalo's `··· | ×` capsule (`globals.css:323-330`).
  3. Direct deep-links or page refreshes on `/entries/:id` or `/entries/:id/edit` for any previous-month transaction show **"Not found"** (`TransactionDetail.tsx:939-956`, `EntryPage.tsx:428-442`).
  4. When a capture item is waiting, the dashboard's `"Định kỳ & chờ xác nhận"` row silently redirects to `/inbox`, leaving **no navigation path** to `/recurring` (`SpendingBook.tsx:370`, `PersonalSettingsMenu.tsx:64-114`).

---

## 1. Journey Map

### PM-J1: Home Dashboard -> Enable SpendingBook & First Wallet
- **Trigger / Entry:** Signed-in user at `/trips` with `personalArea = false` (`App.tsx:64-72`, `SpendingBook.tsx:547-574`).
- **Steps:**
  1. `/trips` (`Home.tsx:141`) — Tap Account avatar -> opens `AccountMenu`.
  2. `AccountMenu` — Toggle `"Sổ chi tiêu"` switch (`PATCH /api/me/personal`, `apps/api/src/personal/routes.ts:46-128`). Menu closes; `/trips` swaps in-place to `MainScreen book={true}` (`SpendingBook.tsx:547`).
  3. `SpendingBook.tsx:83-87` — `FirstWalletSheet` auto-opens when `wallets.length === 0`.
  4. `FirstWalletSheet.tsx:149-320` — Keep default `"Tiền mặt"` (or edit name/icon/currency/kind), enter starting balance, tap `"Tạo ví"` (`POST /api/me/personal/wallets` or `/wallets/add`, `FirstWalletSheet.tsx:126-144`).
- **Files involved:** `App.tsx:64-72`, `Home.tsx:32-200`, `SpendingBook.tsx:62-230,547-578`, `FirstWalletSheet.tsx:28-337`, `apps/api/src/personal/routes.ts:46-128`, `apps/api/src/personal/wallets.ts`.
- **Happy-path cost:** **4 taps, 1 screen + 2 sheets** (AccountMenu + FirstWalletSheet).
- **Success end state:** `BookTotal` card renders total VND, monthly spent/income line, `WalletPie`, `BookPeople`, `BookBudgets`, and `BookRecent`.

### PM-J2: Daily Quick Personal Expense / Income / Transfer Entry
- **Trigger / Entry:** Tap `+` FAB in `AppNav` (`AppNav.tsx:122-123` -> `AddMenu.tsx:29-72`) from `/trips`, `/wallets`, `/wallets/:id`, `/personal/categories`, `/personal/tags`, `/personal/assets`; or `+ Chi tiêu`/`+ Thu nhập` on `WalletScreen.tsx:212-231`.
- **Steps (standard VND expense on phone):**
  1. Any main screen (`AppNav.tsx:122-123`) — Tap `+` FAB -> opens `AddMenu` popover.
  2. `AddMenu.tsx:53-61` — Tap `"Chi tiêu"` -> navigates to `/entries/new?type=expense`. (For Transfer: must pick Expense/Income first, then tap `"Chuyển ví"` tab inside `EntryPage` — **+1 extra tap**.)
  3. `EntryPage.tsx:570,1122-1131` — Keypad auto-opens; type amount (e.g. `50k` or digits) -> tap `Xong` on keypad.
  4. `EntryPage.tsx:663-670` — Category grid opens/focuses; tap category tile (e.g. `Ăn uống`). Optional: tap foreign currency chip -> `CurrencyRateSheet` (`useEntryFx.ts:166-262`); tap `EntryEventRow` to tag/untag active event (`EntryPage.tsx:269-339`); expand Details fold for date/wallet/note/tags/repeat.
  5. `EntryPage.tsx:3522-3571` — Tap `"Lưu"` (or `"Lưu & thêm"` to log a batch). Calls `POST /api/me/personal/entries` (`apps/api/src/personal/entries.ts`, `entryWrite.ts`).
- **Files involved:** `AppNav.tsx:30-203`, `AddMenu.tsx:18-74`, `EntryPage.tsx:341-5017`, `screens/entry/entryDraft.ts:1-71`, `screens/entry/useEntryFx.ts:1-262`, `components/budgets/BudgetWarning.tsx:1-195`, `libs/web/data-access/src/personalMoney.ts`, `apps/api/src/personal/entries.ts`, `apps/api/src/personal/entryWrite.ts`.
- **Happy-path cost:** **5–6 taps (excluding digits), 2 screens + 1 popover** (`+` -> `Chi tiêu` -> `Xong` -> category -> `Lưu`). Transfer adds 1 tap to switch tab.
- **Success end state:** Navigates back (`goBack()`), invalidates personal queries + triggers `txCopy` sync, shows `UndoSnackbarHost` with saved amount + optional budget state line + `Undo` and `Xem` actions (`BudgetWarning.tsx:95-140`).

### PM-J3: Transactions Search & Transaction Detail (Inline Edit / Delete / Undo)
- **Trigger / Entry:** Tap `"Tất cả"` on `BookRecent` (`SpendingBook.tsx:445-453`) or `"Xem tất cả"` on `WalletScreen.tsx:272-279` -> `/transactions`.
- **Steps:**
  1. `/transactions` (`TransactionsScreen.tsx:239-593`) — Browse current month (served from IndexedDB `useCopyList` when ready, else `GET /api/me/personal/list`). Scroll to auto-load older months (`TransactionsScreen.tsx:288-307`), or toggle By Day / By Category (`TransactionsScreen.tsx:422-444`).
  2. Search / Filter — Type in `TransactionSearchBar` (`TransactionsScreen.tsx:395-404`, live all-time search when `copyReady`), tap period bar for `WhenSheet` (`TransactionsScreen.tsx:547-557`), or open `TransactionFilters` sheet (`TransactionsScreen.tsx:535-545`).
  3. Tap a transaction row -> opens `Sheet` with `TransactionDetailContent` (`TransactionsScreen.tsx:559-577`), or navigate directly to `/entries/:id` (`TransactionDetail.tsx:914-992`).
  4. Inline-edit category/wallet/date-time/tags/exclude (`TransactionDetail.tsx:215-318`, `PUT /api/me/personal/entries/:id`), tap `"Lặp lại giao dịch này"` (`TransactionDetail.tsx:369-377`), tap `"Sửa"` -> `/entries/:id/edit`, or tap `"Xóa"` -> confirm `Modal` -> `DELETE /api/me/personal/entries/:id` + `Undo` snackbar (`TransactionDetail.tsx:337-354`).
- **Files involved:** `TransactionsScreen.tsx:1-593`, `TransactionDetail.tsx:1-992`, `libs/web/data-access/src/txCopy/hooks.ts:1-360`, `apps/api/src/personal/list.ts`, `apps/api/src/personal/entries.ts`, `apps/api/src/personal/entryDelete.ts`.
- **Happy-path cost:** **3 taps, 2 screens + 1 sheet** (SpendingBook -> `Tất cả` -> tap row -> inline edit/delete).
- **Success end state:** Entry updated or deleted with 5s Undo restore option; wallet balances and `txCopy` resynced.

### PM-J4: Wallets & Wallet Detail (Multi-Currency, Visibility, Term Deposits)
- **Trigger / Entry:** Tap `"Tất cả ví"` on `BookTotal` (`SpendingBook.tsx:145-152`) or `PersonalSettingsMenu` -> `Ví` (`PersonalSettingsMenu.tsx:66-70`) -> `/wallets`.
- **Steps:**
  1. `/wallets` (`WalletsScreen.tsx:121-381`) — View total VND + per-currency breakdown, wallets grouped by `everyday` / `saving` / `investment` + collapsed `archived`. Tap `"Thêm ví"` (`WalletForm`) or `"Sắp xếp"` to reorder (`WalletsScreen.tsx:163-180`).
  2. Tap a wallet row -> `/wallets/:id` (`WalletScreen.tsx:60-405`).
  3. View `WalletSummary`, `SavingGoalCard`, `DepositList` (if `saving`), `HoldingsPie` (if `investment`), and current-month entries (`GET /api/me/personal/list?walletId=...`).
  4. Tap `⋮` menu (`WalletScreen.tsx:179-189`) -> `ActionSheet` (`Edit`, `Ẩn/hiện danh mục & tài sản` -> `WalletVisibilitySheet`, `Make default`, `Archive`/`Restore`, `Delete` if `entryCount === 0`).
  5. For saving wallets: tap `+ Gửi tiết kiệm` (`WalletScreen.tsx:214-221`) -> `/entries/new?type=expense&wallet=:id` (`EntryPage.tsx:2300-2351`), or tap an existing deposit -> `DepositSheet` (view, edit, close early, delete).
- **Files involved:** `WalletsScreen.tsx:1-381`, `WalletScreen.tsx:1-405`, `WalletVisibilitySheet.tsx:1-416`, `DepositSheet.tsx:1-460`, `libs/web/data-access/src/termDeposits.ts`, `apps/api/src/personal/wallets.ts`, `apps/api/src/personal/visibility.ts`, `apps/api/src/personal/termDeposits.ts`, `apps/api/src/personal/balanceCache.ts`.
- **Happy-path cost:** **2 taps, 2 screens** to inspect a wallet (SpendingBook -> `Tất cả ví` -> wallet); **4 taps** to edit visibility or start a term deposit.
- **Success end state:** Wallet created/edited/reordered/archived/deleted, visibility rules updated (`PUT /api/me/personal/wallets/:id/visibility`), or term deposit recorded/closed.
- **Missed by the audit, since replaced (2026-12-25):** `WalletForm` also showed a "Use for allocation / Is a fund" block on every wallet. It is gone. A saving wallet has one goal (amount, optional date) that the payday suggestion follows. Design: `docs/superpowers/specs/2026-12-25-saving-goal-payday-design.md`.

### PM-J5: Categories & Tags Management
- **Trigger / Entry:** `PersonalSettingsMenu` gear on SpendingBook header (`SpendingBook.tsx:570`, `PersonalSettingsMenu.tsx:71-88`) -> `/personal/categories` or `/personal/tags`.
- **Steps (Categories):**
  1. Tap gear -> `"Danh mục"` -> `/personal/categories` (`CategoriesScreen.tsx`).
  2. Switch `Chi tiêu` / `Thu nhập` tabs; tap `+` or row -> `CategoryFormSheet` (`CategoriesScreen.tsx:53-400`) to create/edit name, parent, icon, per-wallet visibility, merge, or delete.
- **Steps (Tags):**
  1. Tap gear -> `"Thẻ"` -> `/personal/tags` (`TagsScreen.tsx:19-198`).
  2. Swipe left (phone) or hover (desktop) on a tag row -> Rename (`Sheet`) or Delete (`Modal`).
- **Files involved:** `PersonalSettingsMenu.tsx:64-114`, `CategoriesScreen.tsx:1-1353`, `TagsScreen.tsx:1-198`, `apps/api/src/personal/categories.ts`, `apps/api/src/personal/fixedCategories.ts`.
- **Happy-path cost:** **3 taps, 2 screens + 1 sheet** (Gear -> Categories/Tags -> add/edit).
- **Success end state:** Category or tag created, renamed, merged, hidden, or deleted; list/report caches invalidated.

### PM-J6: Budgets & Budget Detail (with Entry Warning & Snackbar)
- **Trigger / Entry:** `BookBudgets` widget (`SpendingBook.tsx:536`, `BookBudgets.tsx:60-68,107-112`) -> `/budgets` or `/budgets/:id`; or `PersonalSettingsMenu` -> `"Ngân sách"`; or `ReportCategoryScreen` CTA (`ReportCategoryScreen.tsx:311-320`); or `"Xem"` action on post-save snackbar (`BudgetWarning.tsx:111-116`).
- **Steps:**
  1. `/budgets` (`BudgetsScreen.tsx:136-388`) — View budgets grouped by urgency (`Đã vượt mức`, `Đang chi nhanh quá`, `Trong mức`, collapsed `Đã kết thúc`). Tap `+` -> `BudgetForm` sheet (`?new=1`).
  2. Tap a budget row -> `/budgets/:id` (`BudgetDetailScreen.tsx:189-765`).
  3. Inspect `BudgetArc`, daily/monthly pace, `BudgetStillDueSection`, optional 6-period limit suggestion, `BudgetHistoryChart`, and counted transactions. Step periods via `‹` / `›` (`BudgetDetailScreen.tsx:299-316`), edit/delete via header menu.
- **Files involved:** `BookBudgets.tsx:1-136`, `BudgetsScreen.tsx:1-388`, `BudgetDetailScreen.tsx:1-765`, `BudgetWarning.tsx:1-195`, `UndoSnackbarHost.tsx:1-144`, `libs/web/data-access/src/budgets.ts:1-561`, `apps/api/src/personal/budgets.ts`.
- **Happy-path cost:** **1 tap** from SpendingBook top-2 widget to `/budgets/:id`; **2 taps** via `/budgets`.
- **Success end state:** Budget created/updated/deleted; live `BudgetWarning` previews impact during entry and post-save snackbar links directly to `/budgets/:id`.

### PM-J7: Recurring Rules & Rule Detail
- **Trigger / Entry:** `BookRecurringRow` on SpendingBook (`SpendingBook.tsx:332-400`) -> `/recurring` (when no capture item is waiting!).
- **Steps:**
  1. Tap `"Định kỳ & chờ xác nhận"` -> `/recurring` (`RecurringScreen.tsx:96-531`).
  2. Review waiting planned items (confirm -> `/entries/new?planned=:id` or skip), 30-day upcoming timeline, and active/paused rules.
  3. Tap `+` (`RecurringScreen.tsx:197-206`) -> `/entries/new?repeat=1` to create a rule, or tap a rule -> `/recurring/:id` (`RuleDetailScreen.tsx:57-374`) to pause/resume/edit (`/recurring/:id/edit`)/delete or inspect recorded transactions.
- **Files involved:** `SpendingBook.tsx:332-400`, `RecurringScreen.tsx:1-531`, `RuleDetailScreen.tsx:1-374`, `EntryPage.tsx:799-900`, `libs/web/data-access/src/recurring.ts`, `apps/api/src/personal/recurring.ts`, `apps/api/src/personal/recurringApply.ts`.
- **Happy-path cost:** **2 taps, 2 screens** to inspect a rule; **4 taps** to pause/resume.
- **Success end state:** Rule created, paused, resumed, edited, or deleted; planned occurrence confirmed into a real entry.

### PM-J8: Reports & Category Drilldown
- **Trigger / Entry:** Tap `"Báo cáo"` row on SpendingBook (`SpendingBook.tsx:302-322`) -> `/reports`; or `"Xem báo cáo"` on `EventDetailScreen` -> `/reports?tagId=...`.
- **Steps:**
  1. `/reports` (`ReportsScreen.tsx:33-334`) — View `Thu chi` (or switch to `Phân bổ`). Adjust period (`ReportPeriodBar`) and wallet/group filters (`ReportFilterRow`).
  2. Inspect `ReportSummaryCard`, `WalletBalanceCard`, `HealthTrendCard`, `CategoryPiesCard`, `TagBarsCard`.
  3. Tap a category slice/row -> `/reports/category/:categoryId?...` (`ReportCategoryScreen.tsx:51-512`) to view sub-categories, previous-period comparison, 3-month baseline, set/view budget CTA, and matching transactions (tap row -> `TransactionDetailContent` sheet).
- **Files involved:** `ReportsScreen.tsx:1-334`, `ReportCategoryScreen.tsx:1-512`, `libs/web/data-access/src/reports.ts:1-589`, `apps/api/src/personal/reports.ts:1-369`.
- **Happy-path cost:** **2 taps, 2 screens** (SpendingBook -> `Báo cáo` -> category drilldown).
- **Success end state:** User sees period spending/income breakdown, trend, and drills down to individual transactions or creates a budget pre-filled from last month's spend.

### PM-J9: Events & Event Detail
- **Trigger / Entry:** `BookEventRow` on SpendingBook (`SpendingBook.tsx:323`, `BookEventRow.tsx:61-227`) -> `/events` (idle or multiple running) or `/events/:id` (single running/upcoming).
- **Steps:**
  1. Tap `BookEventRow` -> `/events` (`EventsScreen.tsx:150-311`) -> view sections (`Đang diễn ra`, `Sắp tới`, `Đã xong`). Tap `"+ Tạo sự kiện"` -> `EventForm` sheet -> optional `EventExistingSheet` to bulk-tag matching entries -> navigates to `/events/:id`.
  2. `/events/:id` (`EventDetailScreen.tsx:52-657`) — View state pill, dates, linked groups, lifecycle action (`Dừng` / `Tiếp tục` / `Bắt đầu ngay`), per-currency summary, optional `BudgetBar`, category/day breakdowns, `"Xem báo cáo"` (`/reports?tagId=...`), and `"Xem N giao dịch"` (`/transactions?tagId=...`).
- **Files involved:** `BookEventRow.tsx:1-227`, `EventShareSync.tsx:1-7`, `EventsScreen.tsx:1-311`, `EventDetailScreen.tsx:1-657`, `libs/web/data-access/src/events.ts:1-569`, `apps/api/src/personal/events.ts`.
- **Happy-path cost:** **1 tap** to active event detail from SpendingBook; **3 taps** to create a new event.
- **Success end state:** Event created/edited/started/stopped/resumed; matching entries auto-tagged via `EntryEventRow` and `EventShareSync`.

### PM-J10: Assets & Investment Holdings
- **Trigger / Entry:** `PersonalSettingsMenu` gear -> `"Tài sản"` (`PersonalSettingsMenu.tsx:77-82`) -> `/personal/assets`; holdings viewed inside an investment wallet at `/wallets/:id` (`WalletScreen.tsx:249-265`).
- **Steps:**
  1. Tap gear -> `"Tài sản"` -> `/personal/assets` (`AssetsScreen.tsx:27-447`).
  2. View assets grouped by `groupName` + collapsed hidden section. Tap `"Thêm tài sản"` -> `AssetForm` sheet; tap row to edit; toggle hide/show switch; swipe left to delete (with move-to-another-asset flow if `entryCount > 0`).
  3. Buy/Sell trade: open investment wallet -> `+ Chi tiêu` / `+ Thu nhập` -> `EntryPage` trade mode -> pick asset (`AssetPicker`) + quantity -> save (`POST /api/me/personal/entries` with `buy`/`sell` and oversell validation).
- **Files involved:** `AssetsScreen.tsx:1-447`, `WalletScreen.tsx:249-265`, `EntryPage.tsx:1014-1067,2572-2600`, `apps/api/src/personal/assets.ts`, `apps/api/src/personal/holdings.ts`, `apps/api/src/personal/entryWrite.ts:157-211`.
- **Happy-path cost:** **3 taps, 2 screens + 1 sheet** to manage assets; **5 taps** to log a buy/sell trade.
- **Success end state:** Asset created/edited/hidden/deleted; investment wallet displays updated `HoldingsPie` and total with assets.

---

## 2. Friction & UX Gaps

1. **Zalo Mini App header broken on `EntryPage` (High — Zalo vs. Web inconsistency):**
   `EntryPage.tsx:3578-3589` renders a custom `<header className="sticky top-0 h-14 ...">` instead of `<Screen>`. Consequently it lacks `.fsl-screen--zmp`, `--zmp-safe-top` top padding, and `--zmp-capsule-width` (88px) right padding (`libs/web/ui/src/styles/globals.css:323-330`, `apps/zalo/src/main.tsx:20-23`). Inside Zalo Mini App, the entry header collides with the OS status bar and Zalo's `··· | ×` capsule.
2. **Zalo Mini App header crowding on `SpendingBook` (Medium — Zalo vs. Web):**
   `Home.tsx:136-144` renders 3 × 44px icon buttons (`PersonalSettingsMenu`, `FeedbackButton`, `AccountMenu` = 140px) in `right`. On a 375px phone in Zalo Mini App (plus 88px capsule padding), only ~115px remains for the screen title (`SpendingBook`), causing truncation in English (`"Spending book"`) and cramped tap targets near the capsule.
3. **Dead end to `/recurring` when any capture item is waiting (High — Dead end):**
   `SpendingBook.tsx:369-370` sets `to={hasCaptureWaiting ? '/inbox' : '/recurring'}` on the row titled `"Định kỳ & chờ xác nhận"` (`vi.ts:2182`). Because `/recurring` is **not** listed in `PersonalSettingsMenu.tsx:64-114`, any user with a pending capture item in `/inbox` has **no UI navigation path** to `/recurring` until they clear their inbox.
4. **Daily logging requires an extra popover tap & omits Transfer (High — Daily logging speed):**
   `AddMenu.tsx:52-71` forces 2 taps (`+` -> `Chi tiêu`) for every personal expense even though `EntryPage` already has `Chi / Thu / Chuyển` tabs at the top. Worse, `AddMenu` omits `Chuyển ví` (Transfer), so transfers require 3 taps (`+` -> `Chi tiêu` -> `Chuyển ví` tab). Additionally, `AddMenu.tsx:32-35` wraps the FAB in `<Link to={addHref}>` with `e.preventDefault()`, so middle-click / long-press "Open in new tab" opens the **group** quick-expense route `/t/:ledgerId/expenses/new` instead of `/entries/new`.
5. **Dashboard does not clearly answer *"how am I doing this month?"* & violates Quiet Overview Rule (Medium):**
   - `SpendingBook.tsx:183-204` renders monthly spending & income in `text-xs` (12px) with no net cashflow (`Thu − Chi`), no comparison vs. last month, and no tap target to open `/reports`. If `useCurrentMonthReportTotals` errors or is pending, the line simply disappears with no skeleton or error state.
   - `SpendingBook.tsx:205` renders `<WalletPie slices={pieSlices} />` without `showAmounts={false}`, while `WalletPie.tsx:75` defaults `showAmounts = true`. This directly contradicts `DESIGN.md:341,497` ("The Quiet Overview Rule: Wallet pie — a pie beside a legend of wallet names, no amounts").
6. **Bottom nav disappears while unrelated `useLedger()` loads (Medium):**
   `Home.tsx:107-109`, `WalletsScreen.tsx:197-201`, `WalletScreen.tsx:191-195`, `TagsScreen.tsx:70`, `AssetsScreen.tsx:240` all gate `nav={ledger ? ... : undefined}` on `useLedger()`. While `useLedger()` is pending (or if it fails), the entire floating bottom nav and `+` FAB vanish on personal screens, blocking quick logging.
7. **Wrong back path on `EventsScreen` (Low):**
   `EventsScreen.tsx:238` sets `back="/"` (unauthenticated Landing page) instead of `back="/trips"`, causing a redirect flash on deep-link back navigation.
8. **Tab switch wipes all report filters (Medium):**
   `ReportsScreen.tsx:43-49` navigates to bare `/reports` or `/reports?view=alloc`, discarding active `mode`, `month`, `walletId`, and `tagId` query params whenever the user toggles between `Thu chi` and `Phân bổ`.
9. **Tags rows have no tap action (Low):**
   `TagsScreen.tsx:105-118` renders `<ActionRow>` without `href` or `onOpen`. Tapping a tag does nothing—even though `/transactions?tagId=...` and `/reports?tagId=...` both support tag filtering—and mobile users have no visual cue to swipe left for Rename/Delete.
10. **Touch-target & design-system violations (Medium — Accessibility & `DESIGN.md`):**
    - `WalletsScreen.tsx:90,100`: Reorder up/down buttons are `size-9` (**36px × 36px**), below the 44px minimum (`PRODUCT.md:116`, `DESIGN.md:536`).
    - `FirstWalletSheet.tsx:149,309-318` and `CategoryFormSheet` (`CategoriesScreen.tsx:169-174,302-315`): Submit buttons sit inside the scrolling form body instead of `<Sheet footer={...}>`, violating `DESIGN.md:477` so the phone keyboard covers the Save button.
    - `ReportsScreen.tsx:10,267-270` and `ReportCategoryScreen.tsx:27`: Import raw shadcn `Button` (`variant="outline"`) instead of `@cc/web-ui/components/Button` (`DESIGN.md:538`).
    - `FirstWalletSheet.tsx:223`: Only offers `everyday` and `investment` wallet kinds, omitting `saving`.
11. **Inconsistent snackbar timing & local snackbars (Low):**
    - `TransactionDetail.tsx:350` passes `5000ms` to `showUndo` (though `snackbarDuration` floors at 6s when `actionLabel` is present, the call site is misleading).
    - `RecurringScreen.tsx:110-114` and `RuleDetailScreen.tsx:76-80` mount local `<Snackbar>` components with a hardcoded `3500ms` timer instead of `UndoSnackbarHost`, violating `DESIGN.md:525` and creating duplicate `role="status"` regions.
12. **Loading flash & hidden errors in modals (Medium):**
    - `RecurringScreen.tsx:166`: `isLoading = rulesQuery.isPending && plannedQuery.isPending`. If `rulesQuery` resolves empty while `plannedQuery` is still pending, `EmptyState` flashes briefly before waiting items appear.
    - `WalletScreen.tsx:233,336-369`: `deleteWallet.error` renders behind the open delete confirmation `<Modal>`, leaving the user with no visible error if deletion fails.
    - `PersonalRoute` (`App.tsx:78`) returns `null` (blank white screen) while `me.isPending` on cold deep-link without a cached setting.

---

## 3. Correctness & Robustness Risks

1. **Deep-link / refresh on `/entries/:id` or `/entries/:id/edit` fails for any prior month (High):**
   `TransactionDetail.tsx:939-956` and `EntryPage.tsx:428-442` default `targetMonth` / `monthParam` to `currentMonthLocal()` when `stateEntry` and React Query's `PERSONAL_LIST_KEY` cache are empty (e.g., page reload or shared deep link). Because there is no `GET /api/me/personal/entries/:id` endpoint and neither screen checks IndexedDB `txCopy`, any entry dated in a previous month returns **"Not found"**.
2. **`hydrateEntryView` hardcodes `source: 'manual'`, corrupting recurring entries opened from Reports (High):**
   `libs/web/data-access/src/reports.ts:142` sets `source: 'manual'` for every entry hydrated from `txCopy`. Opening a recurring transaction from `ReportCategoryScreen` therefore hides its `"Tự ghi bởi ..."` rule link (`TransactionDetail.tsx:102,790`) and displays `"Lặp lại giao dịch này"` (`canRepeat = true`, `TransactionDetail.tsx:103-109`), allowing duplicate recurring rules to be created from an already-recurring entry.
3. **Timezone mismatch on SpendingBook between local clock and Vietnam time (Medium):**
   `SpendingBook.tsx:67` uses `currentMonthLocal()` (browser local timezone) for `usePersonalSummary`, `BookEventRow.tsx:63` uses `todayLocal()`, and `SpendingBook.tsx:336` uses `vnDate(new Date())` (UTC+7) for `BookRecurringRow`. For a user travelling outside UTC+7 near midnight on a month boundary, the summary card, events row, and recurring row disagree on "today" and the current month.
4. **Incomplete draft persistence & stale wallet restoration in `EntryPage` (Medium):**
   - `screens/entry/entryDraft.ts:3-13` omits `tags`, `fx` (foreign currency + rate/mode), `excludeFromReports`, `otherWalletId`/`secondaryExpr` (transfers), and `repeatValue`. Restoring a draft after an app switch silently drops FX rates, tags, and transfer details.
   - `EntryPage.tsx:3131` restores `pendingDraft.walletId` without verifying it still exists in `activeWallets`, risking selection of an archived or deleted wallet.
   - `entryDraft.ts:24,59,67` and `personalMoney.ts:163-184` (`readLastWallet`) use `window.localStorage` directly rather than `platform.storage`, which may not persist reliably across Zalo Mini App sessions (`unverified` on real Zalo iOS/Android runtime).
5. **Unhandled promise rejections & missing error handling on destructive mutations (Medium):**
   - `TagsScreen.tsx:60-64,172-195`: `deleteTag.mutateAsync` has no `try/catch` and `deleteTag.error` is never rendered.
   - `TransactionDetail.tsx:346-348`: Undo delete (`restoreEntries.mutate(deleted)`) has no `onError` callback—if restore fails (offline or D1 quota), the entry stays deleted with no warning.
   - `CategoriesScreen.tsx:131-166`: `handleSubmit` awaits `mutateAsync` without `try/catch`, producing unhandled rejections on 409/422 errors.
6. **Concurrent-mutation race conditions (Medium):**
   - `TransactionDetail.tsx:215-282`: Rapid consecutive inline edits (e.g., change category, then immediately change date) run overlapping `PUT` requests; if the first fails, its `onError` rolls back all 6 local fields to `prev`, clobbering the second edit.
   - `WalletsScreen.tsx:163-180`: Rapid Up/Down reorder clicks fire concurrent `reorder.mutate(nextIds)` calls computed from stale list order with no pending lock.
   - `AssetsScreen.tsx:170-180`: Hide/show `<Switch>` is not disabled while `updateAsset.isPending`, allowing overlapping `PATCH` requests.
   - `WalletVisibilitySheet.tsx:105-140`: Overlapping toggles can roll back `optimisticCats` to an outdated `prevSnapshot` on partial failure.
7. **Error masking in `BookEventRow` (Low):**
   `BookEventRow.tsx:64-65` silently treats `eventsQuery.error` as `events = []`, displaying the idle `"Sự kiện"` state instead of indicating a load failure.

---

## 4. Performance

1. **Un-debounced API call on every keypad digit in `EntryPage` (Critical — D1 read budget):**
   `EntryPage.tsx:1194-1199` calls `useDismissedMatch({ amount: primaryMinor, ... })` directly on `primaryExpr` state, and `libs/web/data-access/src/inbox.ts:241-269` has no debounce. Typing a 6-digit VND expense (`150000`) fires **6 consecutive HTTP requests and D1 queries** to `/api/me/personal/inbox/dismissed-match`!
2. **Unconditional 20-second polling of group ledger on every `EntryPage` open (Critical — D1 read budget):**
   `EntryPage.tsx:359-367` calls `useLedger()` and `useTripView(ledger?.tripId ?? '', 20_000, { stopAfterMs: 15 * 60_000 })` unconditionally—even for plain personal expenses with no split! Combined with `useMyGroups({ enabled: canPickGroup })` (`EntryPage.tsx:1234`), every personal coffee entry fetches and polls group data.
3. **Unnecessary `useLedger()` + `useTripView()` on `SpendingBook` and 4 personal screens (High — D1 read budget):**
   `Home.tsx:52-53` calls `useLedger()` and `useTripView(ledger?.tripId ?? '', 0)` even when `book = true` (`groupLists = null`). `WalletsScreen.tsx:126`, `WalletScreen.tsx:66`, `TagsScreen.tsx:21`, and `AssetsScreen.tsx:29` also call `useLedger()` solely to pass an unused `addHref` to `AppNav`.
4. **Serial request waterfall on `SpendingBook` cold load (High):**
   In `SpendingBook.tsx:64-71,404-418`, `useWalletDetails()` must resolve before `hasWallet` flips to `true`, which only then enables `usePersonalSummary`, `useCurrentMonthReportTotals`, `useDeposits`, `useCategories`, `useAssets`, `useGroupSettings`, and `usePersonalList({ recent: 5 })`. Meanwhile, `BookBudgets.tsx:41` calls `useBudgetsProgress()` unconditionally even when `show === false` (`hasWallet === false`), and `budgets.ts:173` calls `useTxCopySafe()` even when `enabled === false`.
5. **Unbounded full-history table scans in D1 fallback paths (High — D1 read budget):**
   - `apps/api/src/personal/reports.ts:56-100` (`loadReportInput`, shared by `/reports`, `/budgets/progress`, and `/events/:id/rows`) selects **all** `personal_transactions` rows for the user with no date bound whenever IndexedDB `txCopy` is unavailable (first visit, private browsing, or Zalo WebView).
   - `apps/api/src/personal/wallets.ts:132-148` (`loadCalc`) selects **all** `personal_transactions` across all wallets whenever any non-VND or investment wallet has `needsReplay = 1` (set on every write via `balanceCache.ts:86-109`).
6. **Over-invalidation on every entry write (Medium — D1 read budget):**
   `libs/web/data-access/src/personalMoney.ts:133-144` (`invalidateEntry`) invalidates 12 query keys (including `PERSONAL_HOLDINGS_KEY` twice, plus `CATEGORIES`, `ASSETS`, `RECURRING`, `PLANNED`, `FX_LAST_RATES`) on every simple VND expense save, triggering a cascade of refetches across mounted dashboard components.
7. **Bundle bloat & eager loading of personal screens (Medium):**
   - `App.tsx:7-19` eagerly imports 12 personal-money screens (`SpendingBook`, `PeopleOwed`, `WalletsScreen`, `WalletScreen`, `TransactionsScreen`, `AssetsScreen`, `TagsScreen`, `EventsScreen`, `RecurringScreen`, `CaptureKeysScreen`, `LoanScreen`, `LoanFundScreen`) into the main bundle—forcing guests and group-only users to download them.
   - `EntryPage.tsx` is a **5,017-line monolith** importing deposit, loan, capture, quick-share, investment, FX, and recurring UI modules into a single lazy chunk, slowing first-open of the daily logging screen.
8. **Redundant / ungated queries on secondary screens (Low–Medium):**
   - `WalletScreen.tsx:81-84` calls `usePersonalList` directly instead of using local IndexedDB `useCopyList`, and fetches `groups: true` + `useGroupSettings` even on `saving` and `investment` wallets.
   - `TransactionsScreen.tsx:311`, `RecurringScreen.tsx:103`, `RuleDetailScreen.tsx:65`, and `WalletVisibilitySheet.tsx:37` call `useAssets()` unconditionally even when the user has no investment wallets.

---

## 5. Test Coverage Gaps

Evidence checked across `e2e/*.spec.ts`, `libs/web/screens/src/screens/__tests__/*`, and `libs/web/data-access/src/__tests__/*`.

| Journey / Area | Unit / Integration Tests | E2E (`e2e/*.spec.ts`) | Specific Gaps |
|---|---|---|---|
| **SpendingBook & Home** | `spending-book.test.tsx`, `recurring-home-row.test.tsx` | `spending-book.spec.ts` | No e2e for monthly totals line, `WalletPie` legend, `PersonalSettingsMenu`, or `BookRecurringRow` routing when capture items are waiting. |
| **Quick Entry (`EntryPage`, `entryDraft`, `useEntryFx`)** | `entry-fx.test.ts`, `quick-expense.test.tsx`, `tx-detail-fx-keep.test.tsx` | `entry-with-person.spec.ts`, `budgets.spec.ts` | No e2e for personal-only expense/income/transfer happy path, `"Lưu & thêm"` batch flow, FX currency entry (`useEntryFx`), or draft recovery after reload (`entryDraft`). |
| **Transactions & TransactionDetail** | `transactions.test.tsx`, `transactions-search-flow.test.tsx`, `transactions-tag-param.test.tsx`, `tx-detail-*.test.tsx` | `group-shares-list.spec.ts` (partial) | No e2e for full search flow (`q`, `#tag`, `WhenSheet`, `TransactionFilters`, By-Category toggle, Load Older), inline edits, delete + Undo restore, or deep-link refresh `/entries/:id` for a prior month. |
| **Wallets & WalletScreen (multi-currency, visibility, deposits)** | `wallets.test.tsx`, `wallet-deposits.test.tsx`, `saving-wallet.test.tsx`, `personal-visibility-hooks.test.ts` | **None** | Zero e2e coverage for adding/reordering/archiving/deleting wallets, multi-currency balances, `WalletVisibilitySheet`, or term deposit create/edit/close-early. |
| **Categories & Tags** | `personal-money.test.tsx` (hooks) | **None** | Zero e2e coverage for `/personal/categories` (create, parent change, merge, delete) and `/personal/tags` (rename, delete). |
| **Budgets & BudgetDetail** | `budgets-hooks.test.tsx`, `budgets-final-fixes.test.tsx`, `settings-budgets-row.test.tsx` | `budgets.spec.ts`, `budgets-discovery.spec.ts`, `snackbar-placement.spec.ts` | Good coverage; missing e2e for 6-period limit suggestion acceptance and parent-over child inheritance on `BudgetDetailScreen`. |
| **Recurring & RuleDetail** | `recurring-screen.test.tsx`, `rule-detail.test.tsx`, `recurring.test.ts` | **None** | Zero e2e coverage for creating a recurring rule, confirming a waiting occurrence, pausing/resuming, or deleting a rule. |
| **Reports & ReportCategoryScreen** | `reports.test.tsx`, `reports-theme-and-layout.test.tsx`, `report-category-budget-action.test.tsx` | `budgets-discovery.spec.ts` (CTA only) | No e2e for `/reports` period navigation, wallet/tag filters, tab switching (`Thu chi` <-> `Phân bổ`), or opening a recurring entry from drilldown. |
| **Events & EventDetail** | `events-hooks.test.tsx`, `events-lifecycle-hooks.test.tsx`, `event-final-fixes.test.tsx` | `events.spec.ts` | Good coverage; missing e2e for `EventsScreen` back button on deep-link. |
| **Assets & Holdings** | `personal-assets-hooks.test.tsx` | **None** | Zero e2e coverage for `/personal/assets`, buy/sell trades, oversell guard, and `HoldingsPie` on `WalletScreen`. |
| **Zalo Mini App shell** | `zaloMiniApp.test.ts`, `zmp-header.test.tsx` | **None** | Zero e2e or visual tests for personal money screens (especially `EntryPage` and `SpendingBook`) inside the Zalo Mini App viewport/insets. |

---

## 6. Optimization Recommendations

| ID | Title | Impact | Effort | Evidence | Proposed Change |
|---|---|---|---|---|---|
| **PM-1** | Debounce `useDismissedMatch` and gate `useLedger`/`useTripView`/`useMyGroups` in `EntryPage` | **H** | **S** | `EntryPage.tsx:359-367,1194-1199,1234`, `inbox.ts:241-269` | Debounce `dismissedMatch` by 400–500ms (or run on keypad `Xong`/blur). Gate `useLedger`, `useTripView` (with `pollMs = 0` unless split sheet is open), and `useMyGroups` so they only run when the user opens the Split/Share fold or is in `isDirectEdit` mode. |
| **PM-2** | Fix `EntryPage` header for Zalo Mini App safe-area & capsule insets | **H** | **S** | `EntryPage.tsx:3578-3589`, `globals.css:323-330`, `apps/zalo/src/main.tsx:20-23` | Reuse `<Screen>` (or apply `.fsl-screen--zmp` / `--zmp-safe-top` and `--zmp-capsule-width` header classes) on `EntryPage` so the header clears Zalo's status bar and `··· | ×` capsule. |
| **PM-3** | Stop calling `useLedger()` / `useTripView()` on `SpendingBook` and personal screens | **H** | **S** | `Home.tsx:52-53,107-109`, `WalletsScreen.tsx:126,197`, `WalletScreen.tsx:66,191`, `TagsScreen.tsx:21,70`, `AssetsScreen.tsx:29,240` | When `book = true` or on personal routes, pass `nav={{ section: 'home', addHref: '/entries/new?type=expense' }}` without waiting on `useLedger()`, and skip `useLedger`/`useTripView` in `Home` when `book = true`. Fixes disappearing bottom nav and saves 2 D1 queries per load. |
| **PM-4** | Add `GET /api/me/personal/entries/:id` (and check `txCopy`) for `/entries/:id` deep-links | **H** | **S** | `TransactionDetail.tsx:939-956`, `EntryPage.tsx:428-442` | Add a single-entry GET endpoint and fall back to IndexedDB `txCopy` before server fetch so refreshing or deep-linking to any past-month transaction never shows "Not found". |
| **PM-5** | Preserve `source` and `ruleId` in `hydrateEntryView` | **H** | **S** | `libs/web/data-access/src/reports.ts:142`, `TransactionDetail.tsx:102-109` | Include `source` and `ruleId` in `SyncEntryRow` and map them in `hydrateEntryView` instead of hardcoding `source: 'manual'`, so recurring entries opened from Reports display their rule link and don't offer duplicate "Repeat this". |
| **PM-6** | Fix dead end to `/recurring` when capture items are waiting | **H** | **S** | `SpendingBook.tsx:369-370`, `PersonalSettingsMenu.tsx:64-114` | Either render a dedicated `"Chờ xem lại"` (`/inbox`) row when capture items exist (matching `DESIGN.md:495`) while keeping `"Định kỳ"` linked to `/recurring`, and add `/recurring` to `PersonalSettingsMenu`. |
| **PM-7** | Make `+` FAB open `/entries/new?type=expense` directly (1-tap daily logging) | **H** | **S** | `AppNav.tsx:122-123`, `AddMenu.tsx:28-72` | Navigate directly to `/entries/new?type=expense` on `+` tap (removing the 2-item `AddMenu` popover) since `EntryPage` already has `Chi / Thu / Chuyển` tabs at the top—cutting daily logging by 1 tap and making Transfer 2 taps instead of 3. |
| **PM-8** | Elevate monthly health summary on `BookTotal` & enforce Quiet Overview on `WalletPie` | **M** | **S** | `SpendingBook.tsx:183-205`, `WalletPie.tsx:75`, `DESIGN.md:341,497` | Pass `showAmounts={false}` to `<WalletPie>` on `SpendingBook` to restore Quiet Overview; make `book-month-totals` a clickable link to `/reports` showing Spent, Income, and Net (`Thu − Chi`) in `text-sm` with a loading skeleton/error fallback. |
| **PM-9** | Lazy-load remaining 12 personal screens in `App.tsx` and split `EntryPage` modes | **M** | **M** | `App.tsx:7-19`, `EntryPage.tsx:1-5017` | Convert the 12 eagerly imported personal screens in `App.tsx` to `lazy()`, and split `EntryPage` into dedicated sub-views (plain expense/income/transfer vs. investment trade, deposit, loan, quick-share) so daily logging loads a lean chunk. |
| **PM-10** | Narrow `invalidateEntry` & bound D1 fallback queries in `loadReportInput` / `loadCalc` | **M** | **M** | `personalMoney.ts:133-144`, `apps/api/src/personal/reports.ts:56-100`, `wallets.ts:132-148` | Remove duplicate `PERSONAL_HOLDINGS_KEY` invalidation and only invalidate `ASSETS`/`HOLDINGS`/`FX_LAST_RATES`/`TAGS` when the saved entry touches them. Bound `loadReportInput` by the requested period + comparison window, and scope `loadCalc` replay to dirty wallet IDs. |
| **PM-11** | Fix `SpendingBook` cold-load waterfall & gate `BookBudgets` / `useAssets` | **M** | **S** | `SpendingBook.tsx:64-71`, `BookBudgets.tsx:41`, `TransactionsScreen.tsx:311`, `RecurringScreen.tsx:103` | Pass `{ enabled: show }` to `useBudgetsProgress` in `BookBudgets`, gate `useTxCopySafe` on `enabled` in `budgets.ts`, start `usePersonalSummary` / `usePersonalList({ recent: 5 })` in parallel with `useWalletDetails`, and gate `useAssets()` on `hasInvestmentWallet` in `TransactionsScreen`, `RecurringScreen`, `RuleDetailScreen`, and `WalletVisibilitySheet`. |
| **PM-12** | Fix destructive-action error UI, race conditions, and `TagsScreen` UX | **M** | **S** | `WalletScreen.tsx:233,336-369`, `TagsScreen.tsx:60-64,105-118`, `TransactionDetail.tsx:215-282,346-348`, `WalletsScreen.tsx:163-180` | Render `deleteWallet.error` inside the delete `Modal`; add `try/catch` + `InlineError` to `TagsScreen` delete and link tag rows to `/transactions?tagId=...`; add `onError` toast to `TransactionDetail` Undo restore and serialize/guard inline edits; disable reorder/hide buttons while mutations are pending. |
| **PM-13** | Fix accessibility, `DESIGN.md` compliance, and `EventsScreen` / `ReportsScreen` nav bugs | **M** | **S** | `WalletsScreen.tsx:90,100`, `FirstWalletSheet.tsx:309`, `CategoriesScreen.tsx:302`, `EventsScreen.tsx:238`, `ReportsScreen.tsx:43-49`, `RecurringScreen.tsx:110,166` | Increase wallet reorder buttons from `size-9` to `size-11` (44px); move sheet Save buttons into `<Sheet footer={...}>`; change `EventsScreen` `back="/"` to `back="/trips"`; preserve URL filters on `ReportsScreen` tab switch; migrate `RecurringScreen`/`RuleDetailScreen` to `UndoSnackbarHost` and fix `isLoading` (`||` instead of `&&`). |
| **PM-14** | Unify date/timezone helpers and complete `EntryDraft` persistence | **L** | **S** | `SpendingBook.tsx:67,336`, `entryDraft.ts:3-13`, `EntryPage.tsx:3131` | Standardize dashboard date helpers (all `todayLocal()`/`currentMonthLocal()` or all `vnDate`); persist `tags`, `fx`, `excludeFromReports`, and transfer counterpart in `EntryDraft` via `platform.storage`, and validate restored `walletId` against `activeWallets`. |
| **PM-15** | Add E2E coverage for core personal money flows | **M** | **M** | `e2e/*.spec.ts` | Add Playwright specs for: (1) plain personal expense/income/transfer + FX + draft restore, (2) Wallets multi-currency/visibility/term deposits, (3) Transactions search + inline edit + undo delete, (4) Recurring rules + Assets/holdings. |
