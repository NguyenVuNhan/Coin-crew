# CoinCrew User-Journey Audit — Balances, Settling Up & People (`ST`)

> **Scope:** Read-only code audit of balances & who-owes-whom, paying a person (group / single-expense / cross-group), requesting money & sharing requests, payment confirmation & reminders, adding/managing people, balance correctness paths, and payment-date (`requestToday` / `X-Client-Date`) logic.
> **Baseline:** `PRODUCT.md`, `DESIGN.md`, `libs/web/screens`, `libs/web/data-access`, `apps/api/src`, `libs/shared/core/src`, `apps/zalo/src`, and `e2e/*.spec.ts`.

---

## 1. Journey Map

### J1. See Who Owes Whom (Group & Cross-Group)

**J1a. Inside a group (member)**
- **Trigger / Entry:** Open group `/t/:tripId` (`MemberTrip`).
- **Steps:**
  1. `MemberTrip` (`libs/web/screens/src/screens/MemberTrip.tsx:34-208`) loads `GET /api/trips/:id` via `useTripView` → `getSnapshot` (`apps/api/src/trips/snapshot.ts:575-639`) + `settleLedger` (`apps/api/src/trips/snapshot.ts:97-124`).
  2. `BalanceCard` (`libs/web/screens/src/components/BalanceCard.tsx:30-119`) displays net `myBalance.now` (Leaf if owed, Lychee if owing, check if settled) and group total.
  3. `YourTransfers` (`libs/web/screens/src/components/YourTransfers.tsx:224-448`) lists suggested transfers (filtered to "mine" by default; 1 tap on toggle chip switches to "all").
  4. **Branch A (you owe someone):** Tap transfer row → expands inline `TransferDetail` / `TransferPay` (`YourTransfers.tsx:29-165`) fetching `GET /api/trips/:id/pay/:toId` (`apps/api/src/bank/routes.ts:479-565`) to show VietQR + "See history" button.
  5. **Branch B (someone owes you, signed-in member):** Tap transfer row → navigates to `/people/in/:tripId/:pid` (`PersonGroupHistory.tsx:10-30`) → calls `GET /api/me/trips/:tripId/people/:pid/history` (`apps/api/src/me/history.ts:102-107`) → redirects to `/people/:key?open=:tripId` (`PersonScreen.tsx:51-130`) opening the group history sheet.
- **Success end state:** User sees exact/rounded net balance and per-pair transfer breakdown.
- **Happy-path cost:** **0 taps / 1 screen** to view group balance & transfers; **1 tap / 1 screen** to expand inline QR; **1 tap / 2 screens (3 network hops)** to view incoming debtor history.

**J1b. Cross-group balances ("Mọi người nợ bạn" / People)**
- **Trigger / Entry:** Home (`SpendingBook` / `Home`) → tap "Mọi người nợ bạn" row (`/people`, `PeopleOwed.tsx:9-37`) or directly view `PeopleByPerson` (`PeopleSummary.tsx:102-212`).
- **Steps:**
  1. `PeopleOwed` mounts `PeopleByPerson` → `usePeopleSummary()` (`libs/web/data-access/src/people.ts:8-65`) calls `GET /api/me/people/summary` (`apps/api/src/me/balances.ts:227-403, 626-629`).
  2. Server loads `trip_balance_cache` (rebuilding up to `MAX_COLD_REBUILDS = 4` stale trips per request via `loadLedgerSourcesBatch`) and aggregates netted totals across groups + personal ledger.
  3. User taps a person row → navigates to `/people/:key` (`PersonScreen.tsx:132-729`), which renders `PersonTotal` (`PersonTotal.tsx:6-25`) and `PersonPlaces` (`usePersonHistory` → `GET /api/me/people/:key/history`, `apps/api/src/me/history.ts:95-100`).
  4. User taps a group/quick-expenses row in `PersonLedger` → opens breakdown sheet.
- **Success end state:** User sees netted total with one person across all groups and can inspect per-group line items.
- **Happy-path cost:** **2 taps / 3 screens** (Home → `/people` → `/people/:key`), +1 tap to inspect a group sheet.

---

### J2. Pay a Person (VietQR & Mark Paid)

**J2a. Pay from a reminder / group `/owe` link (guest or member)**
- **Trigger / Entry:** Friend taps `/j/:token/owe` (shared via `RequestTotalButton` / `payLink`).
- **Steps:**
  1. `OweScreen` (`libs/web/screens/src/screens/OweScreen.tsx:19-211`) loads `useTripView`. Unidentified guest redirects to `/j/:token/who?next=...` (pick name + confirm = 2 taps).
  2. If owing **exactly 1 person** with no waiting payments (`OweScreen.tsx:98-101`), auto-redirects to `/j/:token/pay/:toId?via=owe`. If owing **2+ people**, shows grouped list → 1 tap on "Pay {name}".
  3. `PayScreen` (`libs/web/screens/src/screens/PayScreen.tsx:82-428`) loads `usePayInfo` → `GET /api/trips/:id/pay/:toId` (`apps/api/src/bank/routes.ts:479-565`) and renders `PayDetails` (`PayDetails.tsx:51-131`) + `PayQr` (`PayQr.tsx:28-204`).
  4. User taps "Open {bank}" (mobile) → `BankPickerSheet` (first time) → `BankHandoffSheet` (`BankHandoffSheet.tsx:65-323`) saves QR PNG (`platform.saveImage`) and opens bank app (`platform.openExternal`; Mini App shows manual open instruction).
  5. User returns and taps "I've paid" (`PayScreen.tsx:148-177`) → `POST /api/trips/:id/payments` (`apps/api/src/payments/routes.ts:210-341`) with `idempotencyKey` and `X-Client-Date` (`libs/web/data-access/src/client.ts:34`).
- **Success end state:** Payment recorded (`says_paid` for guest → member; `confirmed` for member or guest → guest). `PayScreen` shows status card ("Sent" / "Paid") and polls every 5s (`PayScreen.tsx:98`).
- **Happy-path cost:**
  - Returning guest owing 1 person: **2 taps / 1 screen** (`Open bank` → `I've paid`).
  - First-time guest owing 1 person: **4–5 taps / 2 screens** (`WhoAreYou` pick + continue → `Open bank` + pick bank → `I've paid`).

**J2b. Pay a single expense from a bill link (`/j/:token/expenses/:expenseId/pay` or `/j/:token/e/:expenseId`)**
- **Trigger / Entry:** Friend taps shared bill link (`ExpenseBillShare` / `OldExpenseLink`).
- **Steps:**
  1. `ExpensePay` (`libs/web/screens/src/screens/ExpensePay.tsx:68-484`) calls `useTripView` + `useExpensePay` (`GET /api/trips/:id/expenses/:eid/pay`, `apps/api/src/expenses/payView.ts:207-215`). Unidentified guest redirects to `/who?expense=...`.
  2. Displays share, optional FX note, `PayQr`, "I've paid" button, and "View the bill" button (opens `Sheet` with `SportBillTable` or share list).
  3. Tapping "I've paid" (`ExpensePay.tsx:242-256`): if `slots >= 2`, opens `WhoPaidSheet`; otherwise calls `POST /api/trips/:id/expenses/:eid/pay-report` (`apps/api/src/expenses/payView.ts:218-343`) using `requestToday(X-Client-Date)`.
- **Success end state:** Payment linked to `expenseId` in `metaJson`, remaining drops to 0 ("All paid").
- **Happy-path cost:** **2 taps / 1 screen** (returning guest, 1 slot); **3 taps** if `slots >= 2`.

**J2c. Settle up cross-group from `PersonScreen` ("Settle up")**
- **Trigger / Entry:** `/people/:key` when `person.total < 0` (`PersonScreen.tsx:532-541`).
- **Steps:**
  1. Tap "Settle up" → opens sheet (`PersonScreen.tsx:684-716`) calling `usePersonPay` (`GET /api/me/people/:key/pay`, `apps/api/src/me/settle.ts:372-410, 450-453`).
  2. User scans/downloads VietQR, then taps "I've paid them" → `settle(key, -total, 'fromOwner')` → `POST /api/me/people/:key/settle` (`apps/api/src/me/settle.ts:96-248, 429-447`).
- **Success end state:** `spreadSettlement` (`libs/shared/core/src/people.ts:62-143`) writes one `confirmed` payment per touched trip in one D1 batch with `spentOn: requestToday(...)`.
- **Happy-path cost:** **2–3 taps / 1 screen + 1 sheet**.

**J2d. Set up bank details (`/me/bank`, `/t/:tripId/bank`, `/t/:tripId/people/:pid/bank`)**
- **Trigger / Entry:** BalanceCard prompt, `BankFirstSheet`, Account menu, or People row action ("Bank details" for a guest).
- **Steps:** Open `BankDetails` (`BankDetails.tsx:22-229`) or `GuestBank` (`GuestBank.tsx:23-260`) → pick bank (`BankPickerSheet`), enter account number + holder name, check privacy consent → Save → `PUT /api/me/bank`, `PUT /api/trips/:id/bank`, or `PUT /api/trips/:id/people/:pid/bank` (`apps/api/src/bank/routes.ts:207-327`).
- **Success end state:** Member bank details are immediately `approved` across all groups; guest self-submitted details are `pending` until admin approves (`POST /api/trips/:id/bank/:bid/approve`).
- **Happy-path cost:** **5 taps / 1 screen** (bank picker + account + holder + consent + Save).

---

### J3. Request Money & Share a Request

**J3a. Request payment for a group (`RequestTotalButton`)**
- **Trigger / Entry:** `BalanceCard` on `MemberTrip` when someone owes the viewer (`BalanceCard.tsx:105`, `RequestTotalButton.tsx:27-105`).
- **Steps:**
  1. Pre-fetches `usePayInfo({ bill: true })` so share stays inside user gesture.
  2. User taps "Request payment" → `useBankFirst` (`BankFirstSheet`) prompts if no bank details (never blocks).
  3. Renders PNG via `renderLedgerPng` + builds `/j/:token/owe` text → shares via `navigator.share` (mobile web), `platform.share(groupRequestCard)` (Zalo Mini App), or copies text + opens image sheet (desktop).
- **Happy-path cost:** **1 tap / 0 extra screens** (when bank details already exist).

**J3b. Share a single expense bill & QR (`ExpenseBillShare`)**
- **Trigger / Entry:** Expense details screen when viewer is the payer (`ExpenseBillShare.tsx:20-133`).
- **Steps:** Tap "Share bill & QR" → `useBankFirst` → renders ledger PNG with VietQR (amount prefilled only if equal shares, via `equalBillShare`; OG preview QR generated by `apps/api/src/og/billQr.ts:13-45` & `apps/api/src/og/qrPng.ts:53-104`) + shares `/j/:token/e/:expenseId`.
- **Happy-path cost:** **1 tap / 0 extra screens** from expense detail.

**J3c. Personal cross-group request link (`/r/:token`)**
- **Trigger / Entry:** `PersonScreen` when `person.total > 0` → tap "Request" (`PersonScreen.tsx:356-386, 513-520`).
- **Steps:**
  1. Calls `POST /api/me/people/:key/request-link` (`apps/api/src/me/personRoutes.ts:321-328`) → ensures ledger row & 256-bit `requestToken` → shares/copies `${APP_ORIGIN}/r/${token}`.
  2. Friend opens `/r/:token` (`RequestPage.tsx:51-314`) → `GET /api/r/:token` (`apps/api/src/requests/routes.ts:201-229`) shows netted total, `PayDetails` VietQR, and "What this covers" (`PersonLedger`).
  3. Friend pays and taps "I've paid" → `POST /api/r/:token/paid` (`apps/api/src/requests/routes.ts:233-268`) → `createSettlement(..., recordedBy: 'guest')` creates `says_paid` payments across groups.
- **Happy-path cost:** Requester: **1 tap** on `PersonScreen`; Payer: **2 taps / 1 screen** (`Open bank` → `I've paid`).

---

### J4. Payment Confirmation & Reminders

**J4a. Confirm / reject a payment in a group**
- **Trigger / Entry:** `ApprovalQueue` (`ApprovalQueue.tsx:20-113`), `ExpensePaymentsApproval` (`ExpensePaymentsApproval.tsx:47-572`), `PaymentDetails` (`PaymentDetails.tsx:29-127`), or `YourTransfers` tick (`YourTransfers.tsx:346-363`).
- **Steps:**
  - Single confirm: tap tick / Confirm → `POST /api/trips/:id/payments/:pid/confirm` (`apps/api/src/payments/routes.ts:344-430`) → `guardedTripWrite` + `dispatchPaymentNotification('confirmed')`.
  - Bulk confirm on expense bill: tap "Confirm all" (`ExpensePaymentsApproval.tsx:203-225`) → loops sequential `POST .../confirm`.
  - Quick tick on `YourTransfers`: tap circle → 5s Undo snackbar (`usePendingPayment.ts:53-134`) → `POST /api/trips/:id/payments` with `settles: true, keepalive: true`.
  - Revise / Not arrived / Disable: `POST .../revise`, `POST .../not-arrived`, `POST .../arrived`, `POST .../disable`, `POST .../enable`, `POST .../keep` (`apps/api/src/payments/routes.ts:433-881`).
- **Happy-path cost:** **1 tap / 0 extra screens** from `MemberTrip` (`ApprovalQueue` or `YourTransfers` tick).

**J4b. Confirm / reject a cross-group `/r/:token` settlement**
- **Trigger / Entry:** `PersonScreen` waiting card (`PersonScreen.tsx:426-470`).
- **Steps:** Tap "Confirm" or "Not received" → `POST /api/me/settlements/:sid/confirm` or `/reject` (`apps/api/src/me/settle.ts:292-352, 455-466`).
- **Happy-path cost:** **1 tap** on `PersonScreen`.

**J4c. Reminders & notifications**
- **Manual reminders:** `YourTransfers` / `PayScreen` ("Remind them" to add bank), `ExpensePaymentsApproval` bell button (`ExpensePaymentsApproval.tsx:441-460`).
- **Automated emails:** `dispatchPaymentNotification` (`apps/api/src/notifications/transactionDispatcher.ts:188-302`) renders `paymentEmail.ts` (`says_paid` → payee, `confirmed` → payer); `dispatchExpenseNotification` renders `transactionEmail.ts`.
- **Automated push:** `apps/api/src/notifications/push/dispatch.ts` + `reminders.ts` + `messages.ts` handle expenses and sport session reminders (no payment push exists).

---

### J5. Adding & Managing People / Friends

- **Trigger / Entry:** `MemberTrip` → `PeopleEntry` row → `/t/:tripId/people` (`People.tsx:57-535`).
- **Steps:**
  1. Admin types a name in docked `AddPeopleBar` (`AddPeopleBar.tsx:33-277`) and taps `+ Add` (trip) or `+ Nam` / `+ Nữ` (sport), or pastes multi-line/comma-separated names.
  2. `People.tsx:206-264` posts each name sequentially to `POST /api/trips/:id/people` (`apps/api/src/participants/routes.ts:130-260`) via a serial promise queue, keeps input focused, shows Undo snackbar, and flags diacritic-insensitive look-alikes (`findSimilarNames`) with an inline "Merge" hint.
  3. Inviting friends: tap Invite button → `InviteSheet` (`InviteSheet.tsx:191-225`); in Zalo Mini App, `ZaloInviteButton` (`People.tsx:32-55`) opens Zalo share sheet directly + separate "Group links" button.
  4. Row actions (`ActionRow` / `ActionSheet`): Merge (`POST /people/merge`), Remove (`DELETE /people/:pid` → `takeOutOfTrip`), Restore (`POST /people/:pid/restore`), Bank details (`/people/:pid/bank`), Promote/Demote admin.
- **Happy-path cost:** **1 tap** to enter `People`, then **1 tap / Enter per person** (keyboard stays open).

---

## 2. Friction & UX Gaps

1. **ST-1 (Critical Dead End): Every notification email CTA points to a non-existent `/g/:token` route.**
   - `apps/api/src/notifications/templates/paymentEmail.ts:34`, `apps/api/src/notifications/templates/transactionEmail.ts:35`, `apps/api/src/notifications/templates/loanReminderEmail.ts:82,166`, and `apps/api/src/notifications/templates/monthlyNoticeEmail.ts:52,152` all generate `${appOrigin}/g/${groupToken}`.
   - `libs/web/screens/src/App.tsx:115-189` mounts `/j/:token` and `/t/:tripId`, with **no `/g/:token` route and no catch-all route**. Clicking "Check & Confirm" in a payment confirmation email lands the user on a completely blank page.
2. **ST-2 (Dead End / Jarring UX): Settling up on `PersonScreen` immediately flashes "Person not found".**
   - `apps/api/src/me/balances.ts:397` omits anyone with `total === 0 && !person.waiting` from `/api/me/people/summary`.
   - When the user confirms a settlement or records "Paid in cash" / "I've paid them" on `PersonScreen`, `invalidatePersonViews` refetches `/api/me/people/summary`, `person` becomes `undefined`, and `libs/web/screens/src/screens/PersonScreen.tsx:209-215` renders `<EmptyState title={t('person.notFound')} />` instead of a "Settled up!" state or returning to the previous screen.
3. **ST-3 (Web vs. Zalo / WebView breakage): Native `window.confirm` used for destructive actions.**
   - `libs/web/screens/src/screens/People.tsx:115,181,279` (remove person, merge person, merge look-alike) and `libs/web/screens/src/screens/GuestBank.tsx:83` (delete guest bank) call `window.confirm(...)`.
   - Violates `DESIGN.md:469-470` ("Always use the `Sheet` / `Modal` wrappers; focus moves in on open and returns on close") and breaks/looks native-broken in Zalo Mini App, iOS standalone PWA, and embedded WebViews.
4. **ST-4 (Web vs. Zalo WebView breakage): Direct `navigator.clipboard.writeText` without fallback.**
   - `libs/web/screens/src/components/PayDetails.tsx:77-90` (copy account number & transfer note on `PayScreen` and `RequestPage`) and `libs/web/screens/src/components/InviteSheet.tsx:42-51` call `navigator.clipboard.writeText` directly instead of `copyText` (`@cc/web-util/clipboard`). In Zalo's in-app WebView or non-HTTPS/restricted contexts, `navigator.clipboard` is often unavailable or rejects silently (`PayDetails.tsx:89` `.catch(() => {})` gives zero feedback when copy fails).
5. **ST-5 (Inconsistent Pay Layout): `ExpensePay` diverges from `PayDetails` / `DESIGN.md` "One pay layout".**
   - `libs/web/screens/src/screens/ExpensePay.tsx:317-341` renders `<PayQr>` directly instead of `<PayDetails>` (missing copyable account/note rows and desktop 2-column layout), puts "I've paid" inline as `variant="primary"` instead of `variant="secondary"` in `Screen`'s sticky `bottomBar` (`DESIGN.md:427`), and still shows the "I've paid" button on archived trips (failing on submit, unlike `PayScreen.tsx:363`).
6. **ST-6 (Silent failure & missing bank-first): `PersonScreen` "Request" link swallows all errors and skips bank-first check.**
   - `libs/web/screens/src/screens/PersonScreen.tsx:356-386` wraps `requestLink` + share in `catch { // ignore }` with no loading state, no error feedback, and no `useBankFirst` prompt (`DESIGN.md:431`: sharing a "pay me" link without bank details should suggest adding them).
7. **ST-7 (Missing loading & error states): `/me/bank` renders blank form while loading and hides load errors.**
   - `libs/web/screens/src/screens/BankDetails.tsx:116-140` only checks `if (tripId && isLoading)` and `if (tripId && tripError)`. When opened at `/me/bank` (`tripId` undefined), `myBankQuery` loading/error states are ignored; a user who types before prefill resolves overwrites their saved data, and an unauthenticated 401 is only discovered after filling the form and tapping Save.
8. **ST-8 (Missing language switcher on public `/r/:token` page):**
   - `libs/web/screens/src/screens/RequestPage.tsx:288` omits `<LanguageButton />` from the `Screen` header, unlike `OweScreen.tsx:113` and `PayScreen.tsx:199`. Guests opening a request link cannot switch languages.
9. **ST-9 (Inconsistent Zalo Mini App remind & silent copy in `ExpensePaymentsApproval`):**
   - `libs/web/screens/src/components/ExpensePaymentsApproval.tsx:441-460` calls `remind(...)` directly instead of branching on `platform.kind === 'zmp'` (`platform.share(remindCard(...))`, as in `PayScreen.tsx:186` and `YourTransfers.tsx:105`), and displays no "Copied" confirmation feedback.
10. **ST-10 (Input & sheet footer inconsistencies on `PersonScreen` and `ExpensePaymentsApproval`):**
    - `PersonScreen.tsx:662-669` ("Paid in cash" sheet) uses a raw `<Input>` instead of `AmountField` (no thousand separators; typing `50k` strips `k` to `50₫`) and places Save buttons in the sheet body instead of `Sheet` `footer` (`DESIGN.md:477`).
    - `PersonScreen.tsx:684-716` ("Settle up" sheet) only allows paying the full `-person.total` (no partial payment edit, unlike "Paid in cash").
    - `ExpensePaymentsApproval.tsx:536-540` ("Other amount" input): clearing the input yields `parseVnd('') === null`, which is ignored (`if (val !== null) setOtherAmount(val)`), leaving the submit button enabled with the stale previous amount.
11. **ST-11 (Rounded vs. unrounded mismatch in `People` left-members list):**
    - `libs/web/screens/src/screens/People.tsx:462-468` displays raw `view.balances[person.id]` for `leftPeople`, even when `view.trip.roundTransfers === 1`, mismatching the rounded balances shown everywhere else in the group.

---

## 3. Correctness & Robustness Risks

1. **ST-12 (High — Invariant Violation): Cross-group settlements write payments into *archived* groups.**
   - `libs/shared/core/src/people.ts:93,117` (`spreadSettlement`) explicitly redirects items with `writable: false` onto `directTripId` (the personal ledger), and `libs/shared/core/test/people.test.ts:133` tests this behavior.
   - However, `apps/api/src/me/balances.ts:363` and `apps/api/src/me/balances.ts:600` hardcode `writable: true` for every trip, including archived trips (`trip.archivedAt !== null`). Consequently, `POST /api/me/people/:key/settle` and `POST /api/r/:token/paid` insert payment rows and bump `trips.version` on archived trips, bypassing `assertWritable` (`apps/api/src/trips/routes.ts:497`).
2. **ST-13 (High — Missing Idempotency & Race): `POST /trips/:id/expenses/:eid/pay-report` has no idempotency key and no atomic remaining guard.**
   - Unlike `POST /trips/:id/payments` (`apps/api/src/payments/routes.ts:249`) and `POST /r/:token/paid` (`apps/api/src/requests/routes.ts:241`), `apps/api/src/expenses/payView.ts:218-343` accepts no `idempotencyKey` and performs a non-atomic check-then-write on `view.row.remaining`.
   - Compounded on the client: `ExpensePay.tsx:242-256` does not guard `if (reportMutation.isPending) return;`. A double-tap or network retry can record duplicate payments and overpay the bill.
3. **ST-14 (High — Missing Notifications): Guests paying via `/r/:token/paid` or `/expenses/:eid/pay-report` never notify the payee.**
   - `dispatchPaymentNotification` is only called in `apps/api/src/payments/routes.ts:334,424`. It is completely absent from:
     - `apps/api/src/expenses/payView.ts:326-342` (`POST /pay-report`, when `status === 'says_paid'`)
     - `apps/api/src/requests/routes.ts:255-267` (`POST /r/:token/paid`)
     - `apps/api/src/me/settle.ts:292-352` (`confirmSettlement` / `rejectSettlement`)
   - Additionally, there are **no web push notifications for payments at all** (`apps/api/src/notifications/push/messages.ts` only has expense and sport session messages).
4. **ST-15 (Medium — Race Condition & Missing Metadata): `confirmSettlement` and `rejectSettlement` lack guarded writes and `disabledByUserId`.**
   - `apps/api/src/me/settle.ts:292-365` (`commitParts`) runs `db.batch` without a `changes() > 0` guard (`guardedTripWrite`). Concurrent confirm/reject requests both pass `waitingPartsToAnswer`, writing duplicate `payment_confirmed` / `payment_disabled` activity rows and double-bumping `trips.version`.
   - `rejectSettlement` (`apps/api/src/me/settle.ts:337`) sets `status: 'disabled'` without setting `disabledByUserId: userId`, unlike `apps/api/src/payments/routes.ts:669`.
5. **ST-16 (Medium — Stale Retry Failure): `GET /api/r/:token` does not retry `409 TRY_AGAIN` on cold trips.**
   - `apps/api/src/requests/routes.ts:204` calls `loadPersonItems`, which throws `409 TRY_AGAIN` when >3 shared trips are cold (`apps/api/src/me/balances.ts:562-568`).
   - `libs/web/screens/src/AppRoot.tsx:60-61` disables TanStack Query retries for all 4xx responses, and `RequestPage.tsx:63` does not wrap `apiFetch` in `withTryAgain` (unlike `usePersonPay` / `usePersonHistory` in `libs/web/data-access/src/people.ts:173,183`). Friends opening a request link with >3 cold shared groups immediately hit an error state.
6. **ST-17 (Medium — Stale Idempotency Key on `RequestPage`):**
   - `libs/web/screens/src/screens/RequestPage.tsx:69` generates `idempotencyKey` once on component mount (`useState(newIdempotencyKey)`). If the owner rejects the payment or adds a new expense while the page stays open, a second "I've paid" tap reuses the old key and silently replays the old `settlementId` (HTTP 200) without recording the new payment.
7. **ST-18 (Medium — Partial Failure & Broken Undo): `ExpensePaymentsApproval` "Confirm all" has partial-commit and wrong-undo bugs.**
   - `libs/web/screens/src/components/ExpensePaymentsApproval.tsx:203-225` confirms payments sequentially in a `for` loop; if item #k fails, items #1..k-1 remain confirmed while `invalidateQueries` is skipped, and on success the Undo snackbar only reverts the **last** payment (`waitingPayments[waitingPayments.length - 1]`).
   - Also, the per-row tick button (`ExpensePaymentsApproval.tsx:417-425`) omits `disabled={busy}`, allowing duplicate clicks.
8. **ST-19 (Low — Inconsistent Left-Member Check): `receiverIsMember` in `payments/routes.ts` ignores `status = 'active'`.**
   - `apps/api/src/payments/routes.ts:54-66` checks `p?.userId !== null` without `p.status === 'active'`, unlike `payments/routes.ts:284` (`toP.userId !== null && toP.status === 'active'`). While `takeOutOfTrip` (`apps/api/src/participants/remove.ts:152-167`) auto-confirms existing `says_paid` payments when a member leaves, the helper remains inconsistent with the rest of the payment permission model.
9. **ST-20 (Low — Narrow Race on `settles: true` Tick & `/r/:token/paid`):**
   - `apps/api/src/payments/routes.ts:301-307` checks `snapshot.suggestions` in a separate read before `insertPayment` (commented in code as a known ms-window race); similarly `apps/api/src/requests/routes.ts:247-255` checks `settlementWaiting` before `createSettlement`.
10. **Payment-date day logic (`requestToday` & `X-Client-Date`) — Audit Result:**
    - **Verified clean on all payment write paths:** `libs/web/data-access/src/client.ts:34` attaches `X-Client-Date: todayLocal()` to every API request; `libs/api/auth/src/cors.ts:25` allows `X-Client-Date` in CORS; `libs/api/util/src/today.ts:15-28` validates real calendar dates within ±1 day of UTC and falls back to `vietnamToday` (UTC+7, never UTC). All 4 payment creation routes (`payments/routes.ts:322`, `expenses/payView.ts:339`, `me/settle.ts:444`, `requests/routes.ts:265`) pass `requestToday(c.req.header(CLIENT_DATE_HEADER))`.
    - *Minor note:* `RequestTotalButton.tsx:18-21` defines a local `todayYmd()` instead of reusing `todayLocal()` from `@cc/web-util/localDate` (behaviorally identical).

---

## 4. Performance

1. **ST-21 (High — D1 50-Statement Limit Crash): `saveMemberBank` runs N+1 sequential `commitTripWrite` batches per group.**
   - `apps/api/src/bank/routes.ts:129-147` loops `for (let i = 1; i < tripsList.length; i++) await commitTripWrite(...)` — 2 D1 statements per trip (version bump + activity insert), plus initial queries, and includes archived trips!
   - On Cloudflare Workers D1's hard 50-statement-per-request limit, a member in **≥23 groups** will **crash on `PUT /me/bank` or `PUT /trips/:id/bank`**, leaving the first ~22 trips committed and the rest un-bumped. Consolidating into a single `inArray` version update + chunked activity insert (as `apps/api/src/me/settle.ts:234-235` already does) cuts this to ~3 statements total.
2. **ST-22 (High — N+1 Queries in Email Dispatcher): `runExpenseDispatch` runs 2 sequential D1 queries per recipient.**
   - `apps/api/src/notifications/transactionDispatcher.ts:127-149` queries `users` and `userNotificationSettings` inside a `for (const p of candidateParticipants)` loop (plus `notificationLogs` insert per recipient). For a 20-member sport group, this adds 40–60 D1 queries in `waitUntil`, risking D1's 50-statement limit and burning free-tier read quota (`PRODUCT.md:73`). Should be 2 `inArray` queries before the loop.
3. **ST-23 (High — Stale Cache Invalidation Gaps across Group ↔ People Views):**
   - `libs/web/data-access/src/people.ts:115-121` (`invalidatePersonViews`) invalidates `['me', 'trips']`, **not** `['trip']`, `['trips']`, or `['pay']`. Settling up or confirming on `PersonScreen` leaves group views and `/groups` stale.
   - Conversely, `PayScreen.tsx:164-167`, `usePendingPayment.ts:81`, `useTripAction.ts:21`, `ExpensePaymentsApproval.tsx:194`, `useReportExpensePayment` (`expensePay.ts:37-40`), and `GuestBank.tsx:90,121` invalidate `['trip', tripId]` but **not** `['me', 'people']` or `['trips']`. Navigating back to `/people` or `/trips` after paying/confirming in a group shows stale cross-group totals.
4. **ST-24 (Medium — Guaranteed Duplicate Request on `ExpensePay` Mount):**
   - `libs/web/screens/src/screens/ExpensePay.tsx:100-105` calls `useExpensePay(tripId, expenseId, view?.trip.version ?? 0)` unconditionally (`expensePay.ts:22` checks `Boolean(tripId && expenseId)` without waiting for `view`). It fetches once with `version = 0`, then immediately fetches a second time once `useTripView` resolves with the real `version` (doubling D1 reads on every bill link open). `PayScreen.tsx:108` correctly passes `enabled: !!view`.
5. **ST-25 (Medium — 3-Step Serial Waterfall on `PersonGroupHistory`):**
   - Tapping a debtor on `YourTransfers` opens `/people/in/:tripId/:pid` (`PersonGroupHistory.tsx:17-23`), which calls `GET /api/me/trips/:tripId/people/:pid/history` (`loadPeopleIndex` + `loadPersonItems`) solely to read `data.key`, then redirects to `/people/:key?open=:tripId`, triggering `GET /api/me/people/summary` + `GET /api/me/people/:key/history` (`loadPersonItems` a second time!).
6. **ST-26 (Medium — Unnecessary Cold-Rebuild Cap & Heavy `loadPersonItems`):**
   - `apps/api/src/me/balances.ts:49,257-264` still caps `loadPeopleSummary` at `MAX_COLD_REBUILDS = 4` (from the old per-trip `getSnapshot` era) even though it now uses `loadLedgerSourcesBatch` (2 fixed queries for all stale trips + 1 chunked upsert). Users with >4 cold trips do unnecessary 500ms polling round-trips (`people.ts:31-36`).
   - Meanwhile, `loadPersonItems` (`apps/api/src/me/balances.ts:549-583`) still loads full `trip_views.json` and rebuilds full `getSnapshot` per cold trip (9 queries each, capping at 3 and throwing `409 TRY_AGAIN`).
7. **ST-27 (Low — Sequential Multi-Add & Duplicate Participant Lookup):**
   - `People.tsx:206-229` posts pasted multi-line names one-by-one sequentially (N round-trips + N full snapshot invalidations).
   - `apps/api/src/bank/routes.ts:485-496` queries `toParticipant` from `participants`, then `buildPayInfo` (`bank/routes.ts:589-599`) queries the exact same `toParticipant` row again.

---

## 5. Test Coverage Gaps

Existing coverage is strong for core unit math (`libs/shared/core/test/balances.test.ts`, `transfers.test.ts`, `people.test.ts`, `expensePay.test.ts`), API route contracts (`payments.test.ts`, `payments-idempotency.test.ts`, `people-summary.test.ts`, `person-history.test.ts`, `expense-pay-view.test.ts`, `expense-pay-report.test.ts`, `bank.test.ts`), and happy-path e2e (`golden-path.spec.ts`, `payment-share.spec.ts`, `request-share.spec.ts`, `person-history.spec.ts`, `adding-people.spec.ts`, `quick-expense.spec.ts`).

**Specific uncovered gaps found:**
1. **Email link destination validity:** `apps/api/test/email-templates.test.ts:31,92,147,220` explicitly asserts `/g/<token>` instead of `/j/<token>`, locking in the broken route! No e2e test clicks an email CTA URL to verify it opens the group.
2. **Cross-group settlement with an archived group:** No API test verifies `createSettlement` / `loadPersonItems` behavior when one of the shared groups is archived (which let `writable: true` in `me/balances.ts:600` slip through despite `libs/shared/core/test/people.test.ts:133`).
3. **`POST /trips/:id/expenses/:eid/pay-report` double-submit & notifications:** No API or e2e test covers concurrent/duplicate `pay-report` submits or verifies notification dispatch on `pay-report` / `/r/:token/paid`.
4. **Cross-group `confirmSettlement` / `rejectSettlement` concurrency:** `apps/api/test/guarded-routes-payments.test.ts` tests single-trip payment races, but no test covers concurrent `/me/settlements/:sid/confirm` or `/reject`.
5. **High group-count D1 budget for `PUT /me/bank`:** `apps/api/test/me-bank.test.ts` does not test a member in ≥25 groups (would immediately catch `saveMemberBank`'s N+1 D1 limit crash).
6. **`RequestPage` cold-cache `TRY_AGAIN` & post-reject re-pay:** `e2e/quick-expense.spec.ts` covers the happy path of `/r/:token`, but neither unit nor e2e tests cover `GET /api/r/:token` returning `409 TRY_AGAIN` or paying again after the owner rejects without a full page reload.
7. **`ExpensePay` on an archived trip & `BankDetails` `/me/bank` error/loading states:** No screen or e2e tests cover these states.
8. **Cross-screen cache freshness (e2e):** No e2e test settles on `PersonScreen` and navigates back to `/t/:tripId` or `/groups` (or pays on `PayScreen` and navigates to `/people`) without reloading to verify query invalidation.

---

## 6. Optimization Recommendations

| ID | Title | Impact | Effort | Evidence | Proposed Change |
|---|---|---|---|---|---|
| **ST-1** | Fix broken `/g/:token` links in all notification emails | **H** | **S** | `apps/api/src/notifications/templates/paymentEmail.ts:34`, `transactionEmail.ts:35`, `loanReminderEmail.ts:82`, `monthlyNoticeEmail.ts:52`, `libs/web/screens/src/App.tsx:185` | Change email URLs to `/j/${groupToken}` (or `/t/${tripId}` for signed-in members) and add a `<Route path="/g/:token/*" />` redirect to `/j/:token` in `App.tsx` for already-sent emails. Update `email-templates.test.ts`. |
| **ST-12** | Set `writable: trip.archivedAt === null` in `loadPersonItems` & `loadPeopleSummary` | **H** | **S** | `apps/api/src/me/balances.ts:363,600`, `libs/shared/core/src/people.ts:93,117` | Pass `writable: trip.archivedAt === null` so `spreadSettlement` redirects archived-group amounts to the personal ledger instead of mutating archived trips. Add an API test. |
| **ST-21** | Batch `saveMemberBank` trip version bumps & activity inserts | **H** | **S** | `apps/api/src/bank/routes.ts:129-147` | Replace the per-trip `commitTripWrite` loop with one `db.batch`: update `bankDetails`, one `inArray(trips.id, activeTripIds)` version bump (excluding archived trips), and chunked `activity` inserts (as in `settle.ts:234-235`). |
| **ST-13** | Add `idempotencyKey` and atomic guard to `POST /expenses/:eid/pay-report` | **H** | **M** | `apps/api/src/expenses/payView.ts:218-343`, `libs/web/screens/src/screens/ExpensePay.tsx:242-256` | Support `idempotencyKey` via `payment_keys` (reusing `paymentForKey` from `payments/routes.ts`), guard `onPaid` with `reportMutation.isPending`, and re-check remaining safely. |
| **ST-14** | Dispatch payment notifications on `pay-report`, `/r/:token/paid`, and settlement confirm | **H** | **M** | `apps/api/src/expenses/payView.ts:326-342`, `apps/api/src/requests/routes.ts:255-267`, `apps/api/src/me/settle.ts:292-321` | Call `dispatchPaymentNotification` when `pay-report` or `/r/:token/paid` creates `says_paid` payments and when `confirmSettlement` confirms them. Consider adding payment web-push templates in `notifications/push/messages.ts`. |
| **ST-22** | Eliminate N+1 queries in `runExpenseDispatch` | **H** | **S** | `apps/api/src/notifications/transactionDispatcher.ts:127-149` | Batch-load `users` and `userNotificationSettings` with two `inArray` queries before the recipient loop, and batch-insert `notificationLogs`. |
| **ST-23** | Fix cross-view TanStack Query invalidation (`['trip']` ↔ `['me', 'people']`) | **H** | **S** | `libs/web/data-access/src/people.ts:115-121`, `PayScreen.tsx:164-167`, `usePendingPayment.ts:81`, `useTripAction.ts:21`, `ExpensePaymentsApproval.tsx:194` | Add `['trip']`, `['trips']`, `['pay']` to `invalidatePersonViews`; add `PEOPLE_SUMMARY_QUERY_KEY` and `['trips']` to payment/trip mutation invalidations. |
| **ST-2** | Show "Settled up" state instead of "Person not found" after settling on `PersonScreen` | **M** | **S** | `libs/web/screens/src/screens/PersonScreen.tsx:209-215`, `apps/api/src/me/balances.ts:397` | Track a `settledHere` state (or keep the last loaded person's name/key) so settling to 0 shows a friendly "All settled with {name}" card with a Back button instead of "Person not found". |
| **ST-4** | Use `copyText` helper in `PayDetails` and `InviteSheet` | **M** | **S** | `libs/web/screens/src/components/PayDetails.tsx:77-90`, `libs/web/screens/src/components/InviteSheet.tsx:42-51` | Replace direct `navigator.clipboard.writeText` with `copyText` from `@cc/web-util/clipboard` and surface failure feedback if both clipboard API and fallback fail. |
| **ST-16** | Wrap `RequestPage` `GET /api/r/:token` in `withTryAgain` and reset `idempotencyKey` after settlement | **M** | **S** | `libs/web/screens/src/screens/RequestPage.tsx:63,69,140`, `libs/web/screens/src/AppRoot.tsx:60-61` | Use `withTryAgain(() => apiFetch(...))` in `RequestPage`'s `queryFn` so `409 TRY_AGAIN` auto-retries, and rotate `idempotencyKey` when `view.total` changes or after a confirmed/rejected cycle. |
| **ST-24** | Gate `useExpensePay` on `Boolean(view)` to eliminate duplicate fetch | **M** | **S** | `libs/web/screens/src/screens/ExpensePay.tsx:100-105`, `libs/web/data-access/src/expensePay.ts:17-24` | Pass `enabled: Boolean(view && tripId && expenseId)` to `useExpensePay`, matching `PayScreen.tsx:108`. |
| **ST-3** | Replace `window.confirm` with `Modal` in `People` and `GuestBank` | **M** | **S** | `libs/web/screens/src/screens/People.tsx:115,181,279`, `libs/web/screens/src/screens/GuestBank.tsx:83` | Use the app's `Modal` component so confirmations work reliably in Zalo Mini App / iOS PWA and preserve focus management. |
| **ST-15** | Guard `confirmSettlement` / `rejectSettlement` and record `disabledByUserId` | **M** | **S** | `apps/api/src/me/settle.ts:292-365` | Add a `changes() > 0` guard (or `WHERE status = 'says_paid'` check rolling back via `trips.version`) and set `disabledByUserId: userId` in `rejectSettlement`. |
| **ST-5** | Align `ExpensePay` with `PayDetails` + sticky `bottomBar` + archived guard | **M** | **M** | `libs/web/screens/src/screens/ExpensePay.tsx:315-347` | Render `PayDetails` when `bankState === 'ok'`, move "I've paid" into `Screen`'s `bottomBar` (`variant="secondary"`), and hide it when `view.trip.archived` is true. |
| **ST-26** | Raise `MAX_COLD_REBUILDS` in `loadPeopleSummary` and use `tripBalanceCache` in `personPayInfo` | **M** | **M** | `apps/api/src/me/balances.ts:49,257-264,549-583`, `apps/api/src/me/settle.ts:372-410` | Raise `MAX_COLD_REBUILDS` (batch load uses 2 fixed queries regardless of count, up to D1 parameter/row limits) so `/me/people/summary` converges in 1 request; avoid full `trip_views` rebuilds when only balances/suggestions are needed. |
| **ST-18** | Fix `ExpensePaymentsApproval` confirm-all atomicity, undo, busy guard, Zalo remind, and empty input | **M** | **M** | `libs/web/screens/src/components/ExpensePaymentsApproval.tsx:203-225,417-460,536-540` | Add `disabled={busy}` on tick buttons, invalidate queries in `finally` of `handleConfirmAll`, undo all confirmed IDs (or add a batch confirm endpoint), support `platform.kind === 'zmp'` + copy toast on the remind bell, and reset `otherAmount` to `0` when `e.target.value` is cleared. |
| **ST-6** | Add error handling, loading state, and `useBankFirst` to `PersonScreen` "Request" button | **L** | **S** | `libs/web/screens/src/screens/PersonScreen.tsx:356-386,513-520` | Show loading spinner while fetching `/request-link`, surface errors via `InlineError`/snackbar instead of silent `catch`, and prompt bank-first when the user has no bank details. |
| **ST-7** | Add loading skeleton & error state to `/me/bank` in `BankDetails` | **L** | **S** | `libs/web/screens/src/screens/BankDetails.tsx:34-38,116-140` | Render the skeleton while `isMemberForm && myBankQuery.isLoading` and `InlineError` on `myBankQuery.error`; disable form on archived trips. |
| **ST-25** | Remove extra hop in `PersonGroupHistory` or resolve key from cached summary | **L** | **S** | `libs/web/screens/src/screens/PersonGroupHistory.tsx:10-30`, `libs/web/screens/src/components/YourTransfers.tsx:327-330` | Resolve canonical key from cached `PEOPLE_SUMMARY_QUERY_KEY` when available (or pass `userId` in `PersonView` for members so `YourTransfers` can link straight to `/people/u:${userId}?open=${tripId}`). |
| **ST-8** | Add `<LanguageButton />` to `RequestPage` header | **L** | **S** | `libs/web/screens/src/screens/RequestPage.tsx:288` | Pass `right={<LanguageButton />}` to `Screen` on `RequestPage`, matching `OweScreen` and `PayScreen`. |
| **ST-10** | Use `AmountField` and `Sheet` `footer` in `PersonScreen` cash/edit sheets | **L** | **S** | `libs/web/screens/src/screens/PersonScreen.tsx:588-681` | Swap raw `<Input>` for `AmountField` (supporting `50k`/`1,5tr` and formatting) and move Save buttons into `Sheet` `footer` per `DESIGN.md:477`. |
| **ST-11** | Show rounded balance for `leftPeople` when `roundTransfers` is on | **L** | **S** | `libs/web/screens/src/screens/People.tsx:462-468` | Derive left-member balance from `view.suggestions` (like `myBalanceIn`) when `view.trip.roundTransfers` is enabled. |
| **ST-19** | Check `status = 'active'` in `receiverIsMember` and avoid duplicate `toParticipant` query | **L** | **S** | `apps/api/src/payments/routes.ts:54-66`, `apps/api/src/bank/routes.ts:485-496,589-599` | Add `eq(participants.status, 'active')` to `receiverIsMember` and pass the already-loaded `toParticipant` into `buildPayInfo`. |
