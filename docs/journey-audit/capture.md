# CoinCrew User-Journey Audit — Automatic Capture, Import & Planning (CP)

**Scope:** Review Inbox (`InboxScreen`, `ingest`, `transactionDispatcher`, AI reading / `bookingExtract`, `RuleDetailScreen`); capture keys & Android notification capture (`CaptureKeysScreen`, `AndroidSetupScreen`, `captureKeys`, `samples`); iPhone Shortcut guide; spreadsheet import & undo (`ImportScreen`, `imports`, `importWrite`, `importUndo`); payday allocation (`AllocPlansScreen`, `AllocSuggestScreen`, `AllocConfirmScreen`, `allocation*`); loans & loan planner (`LoanScreen`, `LoanFormScreen`, `LoanFundScreen`, `LoanPlannerScreen`, `contractLoan*`, `loanReminders`); `RatingsScreen`; scheduled jobs (`apps/api/src/index.ts`, `recurringJob`, `termDepositJob`, `monthlyNotice`, `loanReminders`, `push/cron`) and how results surface to users.

**Context:** Phone-first (375px), Vietnamese-first web + PWA + Zalo Mini App (`apps/zalo`), Cloudflare Workers + D1 free tier (50 subrequests/invocation, tight daily D1 read budget; `PRODUCT.md:48,73`).

---

## 1. Journey Map

### J1. Review Inbox & Capture Ingestion (`InboxScreen`, `ingest`, AI Reading)
- **Trigger / Entry:**
  - External tool (`POST /api/capture/items` with `Bearer cck_...`, `apps/api/src/capture/routes.ts:133`) OR hourly recurring job (`apps/api/src/personal/recurringJob.ts:26`) OR spreadsheet import (`apps/api/src/personal/imports.ts:1425`) inserts `status = 'waiting'` rows into `personal_planned_items`.
  - User opens Spending Book (`/trips`) and taps the `Định kỳ & chờ xác nhận` row (`SpendingBook.tsx:370` — routes to `/inbox` only when `hasCaptureWaiting` is true, else `/recurring`).
- **Happy-path steps (Phone — Card Review mode, default on `<1024px`, `InboxScreen.tsx:224-244`):**
  1. **Spending Book (`/trips`)** → tap `book-recurring-row` (`SpendingBook.tsx:370`).
  2. **Review Inbox (`/inbox`)** → `useInbox()` loads `GET /api/me/personal/inbox` (`libs/web/data-access/src/inbox.ts:99-114`, `apps/api/src/personal/inbox.ts:719`).
  3. **Card / List review** → tap **Confirm** on a single item (`POST /api/me/personal/planned/:id/confirm`, `InboxScreen.tsx:257-272`) OR switch to List view and tap **Xác nhận K khoản ổn** (`POST /api/me/personal/inbox/confirm-batch`, chunked at 15 IDs, `InboxScreen.tsx:320-351`, `libs/web/data-access/src/inbox.ts:116-136`).
  4. **Cleared state** → `inbox-cleared-state` card with `Về sổ chi tiêu` button (`href="/"`, `InboxScreen.tsx:623-630`).
- **Taps / Screens (happy path):** 2 screens (`/trips` → `/inbox`), 2–3 taps to confirm a batch or single item.
- **Files involved:** `libs/web/screens/src/screens/SpendingBook.tsx:332-396`, `libs/web/screens/src/screens/InboxScreen.tsx:86-1297`, `libs/web/data-access/src/inbox.ts:1-269`, `apps/api/src/personal/inbox.ts:1-800`, `apps/api/src/capture/routes.ts:129-197`, `apps/api/src/capture/ingest.ts:175-800`, `apps/api/src/capture/ai/runner.ts:127-312`, `apps/api/src/capture/ai/chain.ts:18-43`.
- **Success end state:** `personal_transactions` row inserted via `prepareEntryWrite`, wallet balance cache bumped, `personal_capture_templates` / `personal_capture_accounts` / `personal_merchant_memory` updated, `personal_capture_raw` & `personal_capture_flags` deleted, optional masked sample queued (`apps/api/src/personal/inbox.ts:474-640`).

### J2. Recurring Rule Detail (`RuleDetailScreen`)
- **Trigger / Entry:** Tap a recurring rule row on `/recurring` → navigates to `/recurring/:id` (`App.tsx:158`).
- **Happy-path steps:**
  1. **Recurring (`/recurring`)** → tap rule row.
  2. **Rule Detail (`/recurring/:id`)** → loads `useRecurringRules()`, `useWalletDetails()`, `useCategories()`, `useAssets()`, and `usePersonalList({ rule: id })` (`RuleDetailScreen.tsx:62-66`).
  3. User taps **Edit** icon (`href="/recurring/:id/edit"`, line 190), **Pause/Resume** (lines 296-319), or **Delete** → confirmation `Sheet` (lines 336-367).
- **Taps / Screens:** 2 screens (`/recurring` → `/recurring/:id`), 2 taps to pause/resume, 3 taps to delete.
- **Files involved:** `libs/web/screens/src/screens/RuleDetailScreen.tsx:57-374`, `libs/web/data-access/src/recurring.ts`.
- **Success end state:** Rule status updated (`paused`/`active`) or rule deleted while preserving previously recorded transactions (`RuleDetailScreen.tsx:332`).

### J3. AI Sport Booking Extraction (`bookingExtract`) & Transaction Email Dispatch (`transactionDispatcher`)
- **Trigger / Entry:**
  - **Booking extract:** Sport group admin/member with `plan_session` uploads a court booking screenshot in session planning → `POST /api/trips/:id/sport-booking/extract` (`apps/api/src/expenses/bookingExtract.ts:101-205`).
  - **Transaction dispatch:** Expense approved/updated/deleted or payment `says_paid`/`confirmed` calls `dispatchExpenseNotification` / `dispatchPaymentNotification` via `ctx.waitUntil` (`apps/api/src/notifications/transactionDispatcher.ts:304-336`).
- **Files involved:** `apps/api/src/expenses/bookingExtract.ts:1-208`, `apps/api/src/notifications/transactionDispatcher.ts:1-336`.
- **Success end state:** Extracted JSON (`clubName`, `date`, `totalAmount`, `courtSlots`, etc.) returned to prefill form; email notifications sent to opted-in participants and logged in `notification_logs`.

### J4. Capture Keys, Android Notification Capture & iPhone Shortcut Guide
- **Trigger / Entry:** Account menu / Inbox empty state → `/settings/capture` (`CaptureKeysScreen.tsx:170`) → `/settings/capture/android` (`AndroidSetupScreen.tsx:706`).
- **Happy-path steps (Manual Capture Key — `CaptureKeysScreen`):**
  1. **Capture Keys (`/settings/capture`)** → tap `Tạo khóa mới` (`CaptureKeysScreen.tsx:267-273`).
  2. **Create Sheet** → enter key name (1–40 chars) → tap `Tạo khóa` → `POST /api/me/personal/capture/keys` (`apps/api/src/personal/captureKeys.ts:95-149`).
  3. **Secret view** → tap `Sao chép` secret (`cck_...`) → tap `Xong`, then copy `POST /api/capture/items` URL (`CaptureKeysScreen.tsx:239-257, 500-528`).
- **Happy-path steps (Android Notification Capture — `AndroidSetupScreen`):**
  1. **Step 1 (Apps):** Pick bank/wallet/shop apps (auto-saved after 500ms debounce via `useSetCaptureApps`, `AndroidSetupScreen.tsx:393-410`) → tap `Xong` (line 845).
  2. **Step 2 (Consent, optional):** Open `ConsentSheet` for AI reading & masked layout samples (`AndroidSetupScreen.tsx:859-891`).
  3. **Step 3 (Download `.mdr`):** Tap `Tải tệp cài đặt` → creates `MacroDroid · dd/mm HH:mm` capture key, builds `.mdr` via `buildCaptureMdr`, downloads `CoinCrew.mdr` (`AndroidSetupScreen.tsx:499-525`).
  4. **Steps 4–5 (On phone):** Import `.mdr` in MacroDroid ("Select items to import") and grant notification/battery permissions (`AndroidSetupScreen.tsx:1060-1134`).
  5. **Step 6 (Test):** Return to tab (auto-starts 2-min poll at 5s intervals) or tap `Tôi đã gửi thử` → waits for `setup.lastTestAt > newestKey.createdAt` → shows link to `/inbox` (`AndroidSetupScreen.tsx:528-663, 1137-1243`).
- **iPhone Shortcut Guide:** **Missing / unbuilt.** Only mentioned in copy (`libs/web/i18n/src/vi.ts:2430,2436,2439`) with no guide screen, payload docs, or `.shortcut` template.
- **Taps / Screens:** Manual key: 1 screen + 1 sheet, 4 taps. Android setup: 2 screens + external MacroDroid app, ~7–10 taps.
- **Files involved:** `libs/web/screens/src/screens/CaptureKeysScreen.tsx:35-596`, `libs/web/screens/src/screens/AndroidSetupScreen.tsx:333-1391`, `libs/web/data-access/src/captureKeys.ts:1-136`, `apps/api/src/personal/captureKeys.ts:1-179`, `apps/api/src/capture/samples.ts:1-119`.
- **Success end state:** Active capture key stored (SHA-256 hashed), Android MacroDroid forwarding notifications to `/api/capture/items`, masked layout samples queued to `capture_samples` when opted in.

### J5. Spreadsheet Import & Undo (`ImportScreen`, `imports`, `importWrite`, `importUndo`)
- **Trigger / Entry:** Inbox header `Nhập từ bảng tính` (`InboxScreen.tsx:701-707`), Inbox empty state (`InboxScreen.tsx:1075-1082`), or Android Setup limits section (`AndroidSetupScreen.tsx:1300-1303`) → `/inbox/import`.
- **Happy-path steps (Import):**
  1. **Step 1 (`entry`):** Pick `.csv/.tsv/.txt/.xlsx` file via `platform.pickFile` OR paste delimited text (`ImportScreen.tsx:265-297`).
  2. **Step 2 (`mapping`, skipped for Gemini template header):** Review/adjust auto-guessed column mapping (`useImportMapping` loads saved mapping by `headerFingerprint`, `ImportScreen.tsx:190-202, 422-438`) → tap Continue.
  3. **Step 3 (`check`):** `useImportCheck` sends rows in chunks of 200 to `POST /api/me/personal/imports/check` (`libs/web/data-access/src/imports.ts:44, 184-227`). User maps unknown wallets/categories/assets → tap Send.
  4. **Step 4 (`sending`):** `POST /api/me/personal/imports` creates import header, then `useSendImportRows` sends chunks of 50 to `POST /api/me/personal/imports/:id/rows` (`ImportScreen.tsx:339-366`, `libs/web/data-access/src/imports.ts:45, 258-294`) → redirects to `/inbox?import=<id>`.
- **Happy-path steps (Undo):**
  1. **Inbox (`/inbox`)** → tap Undo on `ImportGroupHeader` (`InboxScreen.tsx:746`) → opens `UndoImportSheet` (`UndoImportSheet.tsx:17-149`).
  2. `useImport(id)` loads undo preview (`GET /api/me/personal/imports/:id`, `apps/api/src/personal/importUndo.ts:132-353`) → tap Confirm → loops `POST /api/me/personal/imports/:id/undo` until `done: true` (max 200 batches of 5 confirmed txs, `libs/web/data-access/src/imports.ts:46, 349-372`).
- **Taps / Screens:** 1 multi-step screen (`?step=mapping|check|sending`) → `/inbox?import=<id>`, 4–6 taps. Undo: 1 sheet, 2 taps.
- **Files involved:** `libs/web/screens/src/screens/ImportScreen.tsx:1-478`, `libs/web/screens/src/components/import/UndoImportSheet.tsx:1-149`, `libs/web/data-access/src/imports.ts:1-386`, `apps/api/src/personal/imports.ts:1-2049`, `apps/api/src/personal/importUndo.ts:1-642`.
- **Success end state:** Rows queued in `personal_planned_items` (`kind = 'capture'`, `source = 'sheet'|'gemini'`), or cleanly removed/restored on undo with `personal_imports.status = 'undone'`.

### J6. Payday Allocation (`AllocPlansScreen`, `AllocSuggestScreen`, `AllocConfirmScreen`)
- **Trigger / Entry:**
  - **Plans:** Reports allocation tab (`/reports?view=alloc`) or Loan Planner → `/allocation/plans`.
  - **Suggest:** Payday trigger (`alloc_suggestion` planned item via `runAllocDayTriggers` cron or income entry) OR manual `/allocation/suggest`.
  - **Confirm:** Accepting a suggestion redirects to `/allocation/confirm/:groupKey` (`AllocSuggestScreen.tsx:724-727`), or tapping a waiting transfer group on `/recurring`.
- **Happy-path steps:**
  1. **Configure plan (`/allocation/plans`):** Add category/asset/wallet/loan lines totalling 100%, set trigger/rounding/lean preset → Save (`POST/PUT /api/me/personal/allocation/plans`, `AllocPlansScreen.tsx:275-800`).
  2. **Review suggestion (`/allocation/suggest`):** `useSuggestion` calls `POST /api/me/personal/allocation/suggest`; user optionally locks line amounts → taps **Accept** (`POST /api/me/personal/allocation/accept`, `AllocSuggestScreen.tsx:708-734`).
  3. **Confirm transfers (`/allocation/confirm/:groupKey`):** Uncheck any skipped transfers → tap **Confirm** → loops `confirmPlanned` / `skipPlanned` sequentially → redirects to `/recurring` (`AllocConfirmScreen.tsx:312-343`).
- **Taps / Screens:** 3 screens (`/allocation/plans` → `/allocation/suggest` → `/allocation/confirm/:groupKey`), 3–5 taps for a payday run once plan is set.
- **Files involved:** `libs/web/screens/src/screens/AllocPlansScreen.tsx:1-2212`, `libs/web/screens/src/screens/AllocSuggestScreen.tsx:1-1312`, `libs/web/screens/src/screens/AllocConfirmScreen.tsx:1-511`, `libs/web/data-access/src/allocation.ts:1-222`, `apps/api/src/personal/allocationRun.ts:1-1857`, `apps/api/src/personal/allocationDayTrigger.ts:1-115`.
- **Success end state:** `alloc_transfer` planned items confirmed into `personal_transactions` transfers (`source = 'allocation'`).

### J7. Loans & Loan Planner (`LoanScreen`, `LoanFormScreen`, `LoanFundScreen`, `LoanPlannerScreen`)
- **Trigger / Entry:** `/allocation/plans` (`LoansSection`) → `/loans/new`, `/loans/:id`, `/loans/plans`, `/loans/funds/:walletId`.
- **Happy-path steps:**
  1. **Create Loan (`/loans/new`):** Enter name, principal, start/end dates, interest schedule, initial rate, optional saving fund wallet → Save (`POST /api/me/personal/loans`) → redirects to `/loans/:id` (`LoanFormScreen.tsx:192-240`).
  2. **Loan Detail (`/loans/:id`):** View principal left, next interest bill progress, fund cover, rate history, bank figure diff; tap **Record payment** sheet (`LoanScreen.tsx:173-185`) or **Edit** (`/loans/:id/edit`), **Fund** (`/loans/funds/:walletId`), or **Planner** (`/loans/plans`).
  3. **Loan Fund (`/loans/funds/:walletId`):** View cover target vs actual; tap months/stress row → edit `Sheet` → Save (`LoanFundScreen.tsx:97-111, 225-284`).
  4. **Loan Planner (`/loans/plans`):** View per-loan repayment forecast, upcoming term-deposit returns (`UpcomingReturns`), "saved before app" sheet (`SavedBeforeSheet`), and quick calc (`LoanQuickCalcSheet`) (`LoanPlannerScreen.tsx:212-350`).
- **Taps / Screens:** 2–4 screens depending on task; 3 taps to adjust fund cover, 5+ fields to create loan.
- **Files involved:** `libs/web/screens/src/screens/LoanScreen.tsx:1-598`, `libs/web/screens/src/screens/LoanFormScreen.tsx:1-723`, `libs/web/screens/src/screens/LoanFundScreen.tsx:1-289`, `libs/web/screens/src/screens/LoanPlannerScreen.tsx:1-640`, `libs/web/data-access/src/contractLoans.ts`.
- **Success end state:** Contract loan tracked with live interest estimates, fund cover target, and allocation planner integration.

### J8. Player Ratings (`RatingsScreen`)
- **Trigger / Entry:** Sport group (`preset === 'sport'`, `ratingsEnabled === 1`) → Leaderboard widget → `/t/:tripId/ratings` or `/j/:token/ratings` (`App.tsx:95`).
- **Happy-path steps:**
  1. **Group screen** → tap Leaderboard / Ratings entry.
  2. **Ratings (`/t/:tripId/ratings`)** → view Top-3 podium + sticky Star Wallet budget + searchable ranked list.
  3. Tap a player's star button to give `+1` star (`POST /api/trips/:id/ratings`, `RatingsScreen.tsx:344-346`, `apps/api/src/ratings/routes.ts:25-180`); press-and-hold 700ms (or `Backspace`/`Delete`/`0`) to reset stars to `0` (`RatingsScreen.tsx:140-168, 202-217`).
- **Taps / Screens:** 2 screens, 1 tap per star vote.
- **Files involved:** `libs/web/screens/src/screens/RatingsScreen.tsx:1-559`, `apps/api/src/ratings/routes.ts:1-183`.
- **Success end state:** Anonymous star allocation persisted in `player_ratings`, `trips.version` bumped without writing an activity log row.

### J9. Scheduled Jobs (`apps/api/src/index.ts`) & User Surfacing
- **Cron schedules (`apps/api/src/index.ts:21-48`):**
  - `15 * * * *`: `runRecurring` (creates `recurring_occurrence` planned items → surfaced in `SpendingBook` `book-recurring-row` badge & `/recurring` / `/inbox`), `runAllocDayTriggers` (creates `alloc_suggestion` planned items → surfaced on `/recurring` & `/allocation/suggest`), `runTermDeposits` (matures deposits into `personal_transactions` and at 02:00 UTC sends push reminders → surfaced in `WalletScreen`, `LoanPlannerScreen` `UpcomingReturns`, and Web Push).
  - `30 * * * *`: `purgeDeletedGroups`.
  - `45 * * * *`: `runCaptureAi` (updates waiting capture drafts in `personal_planned_items` → surfaced on `/inbox`), `retryUndeliveredSamples` (delivers masked layout samples to Google Apps Script webhook).
  - `*/5 * * * *`: `sendDueReminders` (sport session Web Push reminders).
  - Default cron (hourly/daily): `checkUsage`, `retryUndeliveredFeedback`, `sendWeeklyLoanReminders` (Mondays 02:00 UTC → group debt email), `sendMonthlyNotices` (1st of month 01:00 UTC → monthly group spend email), `purgeSyncDeletions`, `purgeCapture`.

---

## 2. Friction & UX Gaps

1. **No iPhone Shortcut guide or API payload instructions (Dead end for iOS users):**
   - `libs/web/i18n/src/vi.ts:2430,2436,2439` explicitly advertise iPhone Shortcuts ("Phím tắt iPhone"), and `CaptureKeysScreen.tsx:176-225` gives Android users a dedicated 6-step wizard (`/settings/capture/android`), yet iPhone users have **no guide screen, no `.shortcut` link, no `Authorization: Bearer cck_...` header example, and no JSON field schema** anywhere in the UI.
2. **Broken endpoint URL in Zalo Mini App (`CaptureKeysScreen`):**
   - `libs/web/screens/src/screens/CaptureKeysScreen.tsx:57-60` builds `endpointUrl` from `window.location.origin` instead of `platform.apiBase || window.location.origin` (unlike `AndroidSetupScreen.tsx:507-510`). Inside Zalo Mini App, this displays and copies Zalo's local mini-app origin instead of the CoinCrew API origin.
3. **Silent failure when tapping "Install MacroDroid" in Zalo Mini App:**
   - `libs/web/screens/src/screens/AndroidSetupScreen.tsx:907` calls `void platform.openExternal(MACRODROID_PLAY_URL)` and ignores the `'blocked'` return value (`apps/zalo/src/platform/zaloMiniApp.ts:90-97`). Because Zalo blocks `openOutApp` for non-partner apps (`PRODUCT.md:46`), the button silently does nothing in Zalo Mini App with no fallback hint or copyable Play Store link.
4. **`window.confirm()` traps dirty users in Zalo Mini App / violates Design System (`AllocPlansScreen`):**
   - `libs/web/screens/src/screens/AllocPlansScreen.tsx:666, 682` uses native `window.confirm(discardPrompt)` inside a React Router `useBlocker` and plan switcher. This violates `DESIGN.md:470` ("Always use the `Sheet` / `Modal` wrappers") and risks trapping users on `/allocation/plans` in WebViews / Zalo Mini App where `window.confirm` is suppressed or returns `false`.
5. **Clipboard copy ignores `platform.copyText` in `ImportScreen`:**
   - `libs/web/screens/src/screens/ImportScreen.tsx:74-104` only uses `navigator.clipboard.writeText` and `document.execCommand('copy')`, omitting `platform.copyText` (used in `CaptureKeysScreen.tsx:105-109` and `AndroidSetupScreen.tsx:465-469`). Copying the Gemini prompt or unreadable rows degrades in Zalo Mini App.
6. **Guest sign-in on `RatingsScreen` links directly to Google OAuth (broken in Zalo in-app browser):**
   - `libs/web/screens/src/screens/RatingsScreen.tsx:462-475` only checks `platform.kind === 'zmp'`. On web inside Zalo's in-app browser (`platform.kind === 'web'`), it renders `<a href="/api/auth/google/start?...">`, which Google blocks with `403 disallowed_useragent` (`PRODUCT.md:45`), without offering Zalo sign-in or the "⋯ → Open in browser" guidance.
7. **Sticky search bar covered by sticky Star Wallet bar (`RatingsScreen`):**
   - `libs/web/screens/src/screens/RatingsScreen.tsx:383` (`.fsl-ratings__budget`, `sticky top-14 z-[6]`) and `RatingsScreen.tsx:483` (`.fsl-ratings__search-wrap`, `sticky top-14 z-[5]`) share the exact same `top-14` sticky offset. In large sport groups, scrolling causes the budget banner to cover the search box.
8. **Hardcoded / mismatched back navigation paths:**
   - `InboxScreen.tsx:626, 1047` and `CaptureKeysScreen.tsx:170` link `back="/"` / `href="/"`, routing signed-in users through `Landing.tsx:27-35` (blank `null` frame + `useEffect` redirect to `/trips`).
   - `AllocSuggestScreen.tsx:798` hardcodes `back="/reports?view=alloc"` even when entered from `/recurring` or `/inbox`.
   - `LoanScreen.tsx:161` hardcodes `back="/allocation/plans"` even when entered from `/loans/plans`, `/wallets/:id`, or `AllocSuggestScreen`.
   - `LoanPlannerScreen.tsx:223-224` sets `backHref` to `firstLoan ? /loans/${firstLoan.id} : '/allocation/plans'`, sending a user who came from Loan #2 back to Loan #1.
9. **Inconsistent SpendingBook row target & discoverability of `/inbox`:**
   - `libs/web/screens/src/screens/SpendingBook.tsx:370` dynamically switches `book-recurring-row` between `/inbox` (when `hasCaptureWaiting`) and `/recurring` (when not). Users cannot predict where the row goes, and when 0 capture items are waiting there is no direct link to `/inbox` from Home.
10. **Missing error state on `LoanFormScreen` edit mode & dead-end empty state on `LoanPlannerScreen`:**
    - `LoanFormScreen.tsx:251-257` checks `loanQuery.isPending` but **never handles `loanQuery.error`**, rendering a blank form on fetch failure instead of `InlineError`.
    - `LoanPlannerScreen.tsx:248` renders `<EmptyState title={t('loans.planner.noActiveLoans')} />` with no CTA button (e.g., `/loans/new`).
11. **Accessibility gaps in `StarVote` (`RatingsScreen`):**
    - `RatingsScreen.tsx:235`: `aria-label` is always `t('ratings.giveStar', { name })` even when `isMe` is true, when max stars per player is reached, or when remaining budget is 0.
    - `RatingsScreen.tsx:140-168, 202-217`: Resetting stars requires a 700ms pointer hold (undiscoverable and inaccessible for switch/voice/screen-reader touch users), while the keyboard shortcut (`Backspace`/`Delete`/`0`) is unannounced.

---

## 3. Correctness & Robustness Risks

1. **Import Undo silently stops half-done on large imports (>1,000 confirmed transactions):**
   - `apps/api/src/personal/importUndo.ts:48` deletes `UNDO_TX_BATCH = 5` transactions per request, and `libs/web/data-access/src/imports.ts:46, 356-371` caps the client loop at `MAX_UNDO_BATCHES = 200` (1,000 transactions max, whereas imports support up to 2,000 rows). `UndoImportSheet.tsx:44-46` never checks `res.done`, so after 200 calls it closes the sheet and displays a "done" toast while leaving the import stuck in `status = 'undoing'` with hundreds of transactions still active.
2. **AI-enriched capture items skip duplicate detection and wallet/category guessing:**
   - `apps/api/src/capture/ai/runner.ts:258-271` updates `draft` (`amount`, `type`, `merchant`, `occurredAt`, `accountLast4`) and `dueOn` in `personal_planned_items`, but never re-runs `personalCaptureAccounts` / `personalMerchantMemory` guessing or duplicate flagging (`personalCaptureFlags`). Items whose amount was only recovered by AI arrive in `/inbox` without duplicate warnings or wallet/category prefill.
3. **Cron subrequest overflow risk on Cloudflare Workers free tier (`apps/api/src/index.ts`):**
   - At `15 * * * *` (`apps/api/src/index.ts:23-28`), `runRecurring` (budget 45 statements), `runAllocDayTriggers` (up to 41 statements), and `runTermDeposits` (budget 45 statements) run concurrently in one Worker invocation — up to ~131 D1 statements against Workers' 50-subrequest limit.
   - In the default cron branch (`apps/api/src/index.ts:42-47`), `sendWeeklyLoanReminders`, `sendMonthlyNotices`, `checkUsage`, `retryUndeliveredFeedback`, `purgeSyncDeletions`, and `purgeCapture` all share one invocation with **zero statement budgets** in `monthlyNotice.ts` and `loanReminders.ts`.
4. **Permanent missed reminders & cron jitter bugs in scheduled jobs:**
   - `apps/api/src/personal/termDepositJob.ts:94, 148-156, 178-181`: If `TERM_DEPOSIT_STATEMENT_BUDGET` is hit during the 02:00 UTC hour, leftover `kind === 'day'` (`endDate = today`) reminders are never retried because the job only sends reminders at 02:00 UTC and tomorrow `endDate !== today`.
   - `apps/api/src/notifications/cron/loanReminders.ts:120, 128-140`: Uses `sevenDaysAgo = now - 7d` with `gte(notificationLogs.sentAt, sevenDaysAgo)`. If Cloudflare cron fires 1 second earlier than the previous Monday, `sentAt >= sevenDaysAgo` matches last week's log and skips the reminder for an entire week.
   - `apps/api/src/notifications/cron/monthlyNotice.ts:36` & `loanReminders.ts:37`: Exact UTC hour checks (`1` / `2`) mean any transient failure or subrequest abort permanently drops notifications for that month/week.
   - `apps/api/src/notifications/cron/monthlyNotice.ts:82, 179`: Sums `tx.amount` across all approved expenses regardless of `tx.currency` (corrupting totals in multi-currency groups) and hardcodes `lang: 'vi'`.
   - `apps/api/src/notifications/transactionDispatcher.ts:168-185`, `monthlyNotice.ts:182-198`, `loanReminders.ts:164-182`: No per-recipient `try/catch` around `emailService.send` or `notificationLogs` insert; one failure aborts the loop for all remaining recipients.
   - **Opt-in vs opt-out mismatch (unverified against DB defaults):** `transactionDispatcher.ts:147, 268`, `monthlyNotice.ts:117`, and `loanReminders.ts:88` all send emails when `userNotificationSettings` has no row (`if (settings && settings.X === 0) continue`), whereas `PRODUCT.md:75` states "Notifications are opt-in only".
5. **Race condition on player rating budget (`apps/api/src/ratings/routes.ts`):**
   - `apps/api/src/ratings/routes.ts:87-177` reads `player_ratings`, validates `spentStars + diff <= maxStars` in JS, and then upserts in a separate `db.batch` without optimistic locking. Concurrent taps can exceed `maxStars` or `RATING_MAX_STARS_PER_TARGET`.
6. **Unthrottled, untimed Gemini call & raw error leak in `bookingExtract.ts`:**
   - `apps/api/src/expenses/bookingExtract.ts:101-178`: No rate limit on `POST /trips/:id/sport-booking/extract`; no `AbortSignal.timeout` on `fetch(geminiUrl)` (line 147); API key passed in URL query string `?key=...` (line 130) instead of `x-goog-api-key` header; raw upstream error text returned in 502 response (line 177); malformed Gemini JSON silently returns HTTP 200 with all-null fields (lines 196-204).
   - Similarly, `apps/api/src/capture/samples.ts:80` calls `fetch(CAPTURE_SAMPLES_WEBHOOK_URL)` with no timeout.
7. **Non-atomic partial failure in `AllocConfirmScreen`:**
   - `libs/web/screens/src/screens/AllocConfirmScreen.tsx:320-325` confirms and skips planned transfers one-by-one in a `for` loop. If item #3 fails, items #1–#2 are already committed while the UI only shows a generic error with no count of already-confirmed transfers.

---

## 4. Performance

1. **Sequential N+1 HTTP + cache-invalidation storm on "Skip import duplicates" (`InboxScreen`):**
   - `libs/web/screens/src/screens/InboxScreen.tsx:415-434` loops `for (const id of duplicateIds) { await dismissItem.mutateAsync(...); }`. Each iteration triggers `invalidateInbox(queryClient)` (`libs/web/data-access/src/inbox.ts:148-153`), firing 2 GET refetches per dismissed item. Skipping 30 duplicates fires **30 sequential POSTs + 60 GETs**.
2. **Sequential per-item confirm/skip + repeated invalidations (`AllocConfirmScreen`):**
   - `libs/web/screens/src/screens/AllocConfirmScreen.tsx:320-325` fires N sequential `confirmPlanned` / `skipPlanned` mutations, each invalidating wallets, summary, list, and planned queries on every step.
3. **Catastrophic N+1 D1 queries in email dispatch & cron jobs (burns D1 free-tier read budget):**
   - `apps/api/src/notifications/transactionDispatcher.ts:109-185`: Inside `for (const p of candidateParticipants)`, executes 2 sequential D1 queries (`users`, `userNotificationSettings`) + 1 `INSERT notificationLogs` per participant instead of batching with `inArray`.
   - `apps/api/src/notifications/cron/monthlyNotice.ts:62-199` and `apps/api/src/notifications/cron/loanReminders.ts:60-183`: Nested `trips × participants` loops running per-participant `users` + `userNotificationSettings` queries (even duplicating lookups for the same user across multiple trips!) and per-user/per-group `notificationLogs` lookups.
4. **Eager bundle imports & redundant `<Suspense>` in `App.tsx`:**
   - `libs/web/screens/src/App.tsx:16-19`: `RecurringScreen`, `CaptureKeysScreen`, `LoanScreen`, and `LoanFundScreen` are eagerly imported into the main bundle (unlike `InboxScreen`, `AndroidSetupScreen`, `LoanFormScreen`, `LoanPlannerScreen`, `Alloc*Screen`, `RuleDetailScreen`, `ImportScreen` which are `lazy()`).
   - `libs/web/screens/src/App.tsx:140-154`: Redundant nested `<Suspense>` around `ImportScreen` inside the outer `<Suspense>` at line 114.
5. **Query waterfall on `LoanScreen` and 7–8 query fan-out on Allocation screens:**
   - `libs/web/screens/src/screens/LoanScreen.tsx:42-52`: `useLoan(id)` blocks 4 downstream queries (`useLoanFund`, `useLoanPlanner`, `useLoans`, `useWalletDetails`) + `useLoanPartDefaults` until the first response resolves.
   - `libs/web/screens/src/screens/AllocPlansScreen.tsx:278-285, 337` fires 7–8 parallel API requests on mount; `AllocSuggestScreen.tsx:434-441, 566` fires 7 parallel requests before firing `POST /allocation/suggest`.

---

## 5. Test Coverage Gaps

Existing E2E specs in `e2e/` for this lane cover only **3** areas: `e2e/allocation.spec.ts`, `e2e/android-capture.spec.ts`, and `e2e/spreadsheet-import.spec.ts`. Unit/integration tests are strong in `apps/api/test/` and `libs/web/screens/src/screens/__tests__/`, but the following end-to-end and edge-case journeys lack coverage:

| Journey / Flow | E2E Coverage | Unit / API Test Gaps |
|---|---|---|
| **Review Inbox (`InboxScreen`)** | **None** (no `inbox.spec.ts`) | No test for `handleSkipImportDuplicates` batching/error recovery; no E2E for phone card-review mode, duplicate resolution sheet, or `not_payment` / `dismissed` restore flows. |
| **Capture Keys & iPhone Shortcut** | **None** (only `android-capture.spec.ts`) | No test for Zalo Mini App `endpointUrl` (`CaptureKeysScreen.tsx:57-60`); iPhone Shortcut guide does not exist. |
| **Android Setup in Zalo Mini App** | **None** (`android-capture.spec.ts` runs web only) | No test for `openExternal` returning `'blocked'` (`AndroidSetupScreen.tsx:907`). |
| **Spreadsheet Import Undo (>1,000 rows)** | `spreadsheet-import.spec.ts` (small fixtures) | No test for `UndoImportSheet` when `res.done === false` (`UndoImportSheet.tsx:44-46`) or `copyTextWithFallback` in Zalo Mini App. |
| **Loans & Loan Planner** | **None** (no `loans.spec.ts`) | No test for `LoanFormScreen` edit error state (`LoanFormScreen.tsx:251-257`); no E2E covering create loan → fund cover → planner → record payment. |
| **Recurring & `RuleDetailScreen`** | **None** (no `recurring.spec.ts`) | Unit tests exist (`rule-detail.test.tsx`, `recurring-screen.test.tsx`), but no E2E for create → cron/due → confirm/skip → pause/delete. |
| **Player Ratings (`RatingsScreen`)** | **None** (no `ratings.spec.ts`) | No API concurrency test for rating budget race (`apps/api/src/ratings/routes.ts:87-177`); no test for Zalo in-app browser guest sign-in (`RatingsScreen.tsx:462-475`). |
| **AI Reading (`runCaptureAi`, `bookingExtract`)** | **None** | `capture-ai-runner.test.ts` does not cover post-AI duplicate/wallet/category re-guessing; `sport-booking-extract.test.ts` does not cover upstream timeouts or rate limiting. |
| **Cron jobs (`index.ts`, `monthlyNotice`, `loanReminders`, `termDepositJob`)** | **None** | `cron-notifications.test.ts` and `term-deposit-job.test.ts` do not test multi-currency `monthlyNotice` totals, 7-day cron jitter in `loanReminders`, or combined `:15` subrequest budgets. |

---

## 6. Optimization Recommendations

| ID | Title | Impact | Effort | Evidence | Proposed Change |
|---|---|---|---|---|---|
| **CP-1** | Fix N+1 D1 queries & add statement budgets to email crons & `transactionDispatcher` | **H** | **M** | `apps/api/src/notifications/cron/monthlyNotice.ts:62-199`, `apps/api/src/notifications/cron/loanReminders.ts:60-183`, `apps/api/src/notifications/transactionDispatcher.ts:109-185`, `apps/api/src/index.ts:23-47` | Batch `users`, `userNotificationSettings`, and `notificationLogs` via `inArray`; add per-recipient `try/catch`; enforce D1 statement budgets and stagger `:15` cron jobs so combined runs stay under 50 subrequests. Fix `loanReminders` 7-day window to `6d 23h` and `monthlyNotice` multi-currency summing + `lang`. |
| **CP-2** | Handle `res.done === false` in `UndoImportSheet` & raise/continue undo batching | **H** | **S** | `libs/web/screens/src/components/import/UndoImportSheet.tsx:44-46`, `libs/web/data-access/src/imports.ts:46,356-371`, `apps/api/src/personal/importUndo.ts:48` | Increase `MAX_UNDO_BATCHES` (or loop until `done` with progress indicator in `UndoImportSheet`), and if `res.done === false`, keep the sheet open with a "Continue undoing" button instead of closing with a false success toast. |
| **CP-3** | Replace `window.confirm()` in `AllocPlansScreen` with `Modal` / `Sheet` | **H** | **S** | `libs/web/screens/src/screens/AllocPlansScreen.tsx:661-668,682` | Replace both `window.confirm(discardPrompt)` calls with a CoinCrew `Modal` (matching `DESIGN.md:470`) so dirty-state blocking works reliably in Zalo Mini App and WebViews. |
| **CP-4** | Fix Zalo Mini App regressions in `CaptureKeysScreen`, `AndroidSetupScreen`, `ImportScreen`, `RatingsScreen` | **H** | **S** | `libs/web/screens/src/screens/CaptureKeysScreen.tsx:57-60`, `AndroidSetupScreen.tsx:907`, `ImportScreen.tsx:74-104`, `RatingsScreen.tsx:462-475` | Use `platform.apiBase \|\| window.location.origin` in `CaptureKeysScreen`; handle `openExternal() === 'blocked'` in `AndroidSetupScreen` with a fallback copyable Play Store link; use `platform.copyText` in `ImportScreen`; replace raw Google OAuth link in `RatingsScreen` with `SignInButtons` / Zalo webview notice. |
| **CP-5** | Add batch dismiss endpoint for `handleSkipImportDuplicates` & batch confirm for `AllocConfirmScreen` | **H** | **M** | `libs/web/screens/src/screens/InboxScreen.tsx:415-434`, `libs/web/data-access/src/inbox.ts:148-153`, `libs/web/screens/src/screens/AllocConfirmScreen.tsx:320-325` | Add `POST /api/me/personal/inbox/dismiss-batch` (or suppress per-item invalidation and invalidate once) and a batch confirm/skip endpoint for `AllocConfirmScreen` with partial-failure reporting. |
| **CP-6** | Re-run wallet/category guessing & duplicate checks after `runCaptureAi` enriches a draft | **M** | **M** | `apps/api/src/capture/ai/runner.ts:258-271`, `apps/api/src/capture/ingest.ts:457-721` | Extract shared guessing + duplicate-flagging helpers from `ingest.ts` and invoke them in `runCaptureAi` when AI populates `amount`/`merchant`/`accountLast4`. |
| **CP-7** | Ship an iPhone Shortcut setup guide (or remove misleading copy) | **M** | **M** | `libs/web/screens/src/screens/CaptureKeysScreen.tsx:176-259`, `libs/web/i18n/src/vi.ts:2430,2436,2439` | Add a `/settings/capture/iphone` guide (or collapsible section in `CaptureKeysScreen`) documenting the `Authorization: Bearer cck_...` header, JSON body fields (`source`, `amount`, `merchant`, `raw_text`), and Apple Pay automation steps. |
| **CP-8** | Harden `bookingExtract` & `samples` upstream calls | **M** | **S** | `apps/api/src/expenses/bookingExtract.ts:101-205`, `apps/api/src/capture/samples.ts:80` | Move `GEMINI_API_KEY` to `x-goog-api-key` header, add `AbortSignal.timeout(15_000)`, add per-user rate limiting, sanitize 502 error messages, and return 422/502 when Gemini returns unparseable JSON. Add timeout to `deliverSamples`. |
| **CP-9** | Fix `RatingsScreen` sticky overlap, race guard, and `StarVote` accessibility | **M** | **S** | `libs/web/screens/src/screens/RatingsScreen.tsx:140-235,383,483`, `apps/api/src/ratings/routes.ts:87-177` | Stack sticky search below budget bar (or make only one sticky); add visible/accessible Reset control + context-accurate `aria-label` in `StarVote`; add conditional/atomic check or version guard in `POST /trips/:id/ratings`. |
| **CP-10** | Fix hardcoded back links, `LoanFormScreen` error state, and `LoanPlannerScreen` empty CTA | **M** | **S** | `InboxScreen.tsx:626,1047`, `CaptureKeysScreen.tsx:170`, `AllocSuggestScreen.tsx:798`, `LoanScreen.tsx:161`, `LoanPlannerScreen.tsx:223-224,248`, `LoanFormScreen.tsx:251-257` | Use `back="/trips"` instead of `"/"`; use `useBack(fallback)` on `AllocSuggestScreen`, `LoanScreen`, and `LoanPlannerScreen`; render `InlineError` on `LoanFormScreen` edit load failure; add a `/loans/new` button to `LoanPlannerScreen` empty state. |
| **CP-11** | Prevent missed on-the-day term-deposit reminders | **M** | **S** | `apps/api/src/personal/termDepositJob.ts:94,148-156,178-181` | Allow `sendReminders` to run in any hour `>= 02:00 UTC` (idempotent via `remindedDayFor`/`remindedBeforeFor`) so budget overflow at 02:15 UTC is caught at 03:15 UTC instead of dropped. |
| **CP-12** | Lazy-load `RecurringScreen`, `CaptureKeysScreen`, `LoanScreen`, `LoanFundScreen` & remove nested `<Suspense>` | **L** | **S** | `libs/web/screens/src/App.tsx:16-19,140-154` | Convert those 4 screens to `lazy()` to slim the initial phone bundle, and remove the redundant `<Suspense>` around `ImportScreen`. |
| **CP-13** | Add E2E specs for Review Inbox, Loans, Recurring, and Ratings | **M** | **L** | `e2e/` | Add Playwright E2E specs covering `/inbox` (card + list + duplicate resolve), `/loans/*` (create, fund, planner), `/recurring` + `/recurring/:id`, and `/t/:id/ratings`. |
