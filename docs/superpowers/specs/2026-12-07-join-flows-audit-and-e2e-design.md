# Group Link Join Flows, Audit Fixes, and E2E Coverage (issue #181)

## Why

After restricting guests to their pay pages (`GuestGate`, #110) and patching the look-alike claim path (#174), an `/impeccable audit` of the **`Share: Link nhóm` (`/j/:token`)** flows surfaced **16 findings (2 P0, 7 P1, 6 P2, 1 P3)**, including broken core join, identity-claim, guest sign-in, and privacy-consent journeys.

Issue #181 fixes all broken flows under `Share: Link nhóm`, resolves every audit finding in those flows, and adds an end-to-end Playwright test suite locking down every branch so regressions cannot slip back in.

## Goals

- Every `Share: Link nhóm` flow works end-to-end for both **signed-in users** (join as new member, claim an existing guest identity) and **guest users** (view payments, mark paid & revisit, sign in from `/who` or from `/owe`/`/pay`).
- First-time privacy consent (`ConsentSheet`) works on group-link sign-ins and shows once per new account **or** once per device that has not yet consented for that account.
- All 16 findings from the Impeccable audit (accessibility, performance, theming, responsive design, implementation integrity) are resolved.
- A Playwright E2E suite exercises every branch at 375px phone viewport without horizontal overflow.

## Non-goals

- No redesign of `Link chỉ xem` (view-only link), `RequestPage` (`/r/:token`), or personal money (`Sổ chi tiêu`).
- No change to single-bill `?expense=` link semantics: picking a guest row in `?expense=` mode stays pick-only and does **not** auto-send a group membership claim *(planner's call)*.
- No visual rebrand; preserve CoinCrew's "The Friendly Ledger" design system (`DESIGN.md`).
- Leave `GuestTrip.tsx` intact in this ticket to avoid unrelated unit-test churn (`guest-trip.test.tsx`, `guest-trip-membership.test.tsx`) *(planner's call)*.

## Anti-goals

- A signed-in user must never loop between `/who` and `/owe` after picking a guest name.
- `POST /people/check-name` must never suggest claiming an already-linked member or trigger a `403`.
- Already-signed-in users must never be able to tap an existing member row to sign in.
- `ConsentSheet` must never block `/privacy`, must never re-prompt repeatedly on the same device after acceptance, and must never break existing E2E tests that call `POST /api/me/consent`.
- Zero raw hex colors, zero native `window.confirm()`, zero WCAG AA contrast failures.

## Constraints

- **Cloudflare Workers + D1 free tier:** keep extra D1 reads minimal and preserve polling auto-pause.
- **Nx boundaries:** `util → i18n → ui / platform → data-access → screens → app`; `api: util → db → auth → app`.
- **Tests:** keep existing `fsl-*` classes and `data-testid` hooks where existing tests rely on them.
- **Languages:** Vietnamese first (`libs/web/i18n/src/vi.ts`), English second (`libs/web/i18n/src/en.ts`); mark new Vietnamese copy with `// REVIEW`.
- **Platforms:** works on web browsers (Chrome/Safari), Zalo in-app browser, and Zalo Mini App (`apps/zalo`).

---

## Part 1: Flow Fixes (Decided with Owner)

### 1.1 Share: Link nhóm (`0A–0C`)
- **0A / 0B (`InviteCard` & `InviteSheet`):** Replace `window.confirm(t('share.regenerateConfirm'))` in `libs/web/screens/src/components/InviteSheet.tsx` with CoinCrew's `Modal` / `Sheet` confirmation dialog (destructive confirm button, cancel button, focus restored to trigger on close).
- Add clipboard-failure feedback (or selectable fallback hint) when `navigator.clipboard.writeText` rejects in restricted WebViews, and clean up copy-feedback `setTimeout` refs on unmount.
- **0C:** Dead/regenerated link continues to display the `LINK_DEAD` inline error.

### 1.2 Signed-in user → Join group as new member (`1A–1D`)
- **1A / 1B / 1C:** Keep immediate join (`POST /api/trips/:id/join`) for trip groups, sport groups (asking `"You play as"` gender first when `account.needsGender`), and `"No, add me"` after a look-alike guest match — landing on `/t/:tripId`.
- **1D (P0 fix — no member suggestions on `check-name`):** Update `POST /api/trips/:id/people/check-name` (`apps/api/src/participants/routes.ts`) to query only unlinked participants (`isNull(participants.userId)`). A signed-in user whose name matches an existing member joins directly without a false *"Yes, I'm {name}"* prompt or `403`. *(Builder: verify `apps/api/test/participants.test.ts` and add a regression test ensuring members are excluded.)*

### 1.3 Signed-in user → Claim identity & member-row behavior (`2A–2E`)
- **2A & 4B-ii (P0 fix — picking a guest row while signed in sends a claim):**
  - On `WhoAreYou` (`libs/web/screens/src/screens/WhoAreYou.tsx`), when `account !== null` (signed-in non-member) and `!isExpenseMode`, tapping the primary `"Continue as {name}"` button for any selected unlinked guest row sends the membership claim (and auto-accepts an existing `PROPOSAL_PENDING` merge proposal, matching `2B`).
  - The user keeps the **guest pay-page behavior** (lands on `/j/:token/owe` or `/j/:token/pay/:toId`, not `/t/:tripId`, while waiting for approval) **plus** sees the approval-status banner naming who they asked to claim instead of `"Join the group"`.
- **Atomic claim + pick (audit P2 fix):**
  - Update `POST /api/trips/:id/membership` (`apps/api/src/participants/routes.ts`) so that when `actor.kind === 'guest'` and the target participant is an active/pending unlinked guest in the trip, the endpoint validates claimability first and atomically inserts/updates `device_participants` alongside creating `membership_requests` *(planner's call: still supports callers that already picked first, and ensures `409 ALREADY_CLAIMED` never mutates `device_participants` before failing)*.
  - `WhoAreYou` calls `claimMembership(participantId)` directly (without a separate pre-pick mutation that leaks state on `409`).
- **2B / 2C / 2D:** Look-alike *"Yes, I'm {name}"* uses the same atomic claim path; admin approval in `ApprovalQueue` upgrades the user to `/t/:tripId` on next load/reload; admin rejection returns them to guest state; contested `409 ALREADY_CLAIMED` stays on `/who` with the translated inline error and no stale device pick.
- **2E (Owner-decided — block tapping existing member rows while signed in):**
  - When `signedIn` (`Boolean(me?.user)`), existing member rows (`person.isMember && (!isExpenseMode || !hasMultipleSlots)`) render as non-interactive rows (not `<a>`, not `<button>`, not selectable, outside `role="radiogroup"`) showing only `"Đã có tài khoản"` / `"Has an account"` (new i18n key e.g. `who.hasAccountOnly`) with muted styling, blocking any click or sign-in sheet.
  - When **signed out** (`!signedIn`), member rows remain interactive sign-in links (`who.hasAccount`, `"Has an account · tap to sign in"`), placed outside `role="radiogroup"` so ARIA semantics stay valid.

### 1.4 Guest user → View payments & revisit (`3A–3E`)
- **3B (Owner-decided — `"I've paid"` status & footer button removal):**
  - Keep `PayScreen` and its payment-under-review status card (`fsl-pay__card--sent`, Turmeric clock, transfer note, `"Paid by mistake?"` hint) as-is.
  - Remove the footer `"Back to group"` / `"Back to trip"` button (`details.backToTrip`) when `guest === true` *(planner's call: keep `"Back to trip"` for signed-in members who have a group page and existing unit tests in `pay.test.tsx`; keep the `"Paid by mistake?"` hint visible for guests)*.
  - Revisiting `/j/:token/pay/:toId` while `says_paid` displays the same waiting card; revisiting `/j/:token` (→ `/j/:token/owe`) displays the waiting payment row with the guest identity strip on top.
- **3D (Owner-chosen Option A — guest identity strip on `OweScreen` + name in pending-claim banner):**
  - On `OweScreen` (`libs/web/screens/src/screens/OweScreen.tsx`), when `guest === true` and `myName` is resolved, render a compact guest identity strip at the top of `.fsl-owe` (above the list / `EmptyState`): small `Avatar` + `"Đang xem: {name}"` / `"Viewing as {name}"` + 44px-tall `"Đổi người"` / `"Switch"` link to `href('/who')`. Show on all guest `OweScreen` states (settled, waiting-only, and multi-debt) while keeping the existing header `title` logic (`"{name}, you owe"` when `transfers.length > 0`, `view.trip.name` otherwise) so existing `owe-screen.test.tsx` header expectations stay intact *(planner's call)*.
  - Pass `pendingName={myName}` to `GuestSignIn` on both `OweScreen` and `PayScreen` (and `ExpensePay` where available) so the pending-approval banner names the claimed person: `"Bạn đã xin nhận tên {name}. Một thành viên sẽ duyệt yêu cầu này."` / `"You asked to claim {name}. A member will approve it."` (falling back to existing `guest.memberRequested` if `pendingName` is omitted).
- **3E (Archived-group redirect loop fix):**
  - Exempt `view.trip.archived` in `GuestGate.tsx` so an archived group's redirect from `OweScreen` to `href()` (`/j/:token`) does not ping-pong back to `/j/:token/owe` *(matches `owe-screen.test.tsx:167`)*.

### 1.5 Guest user → Sign in (`4A`, `4B`)
- **4A-i & 4A-ii (Sign in on `/j/:token/who`):**
  - `WhoAreYou`'s `LogInRow` (`WhoAreYou.tsx:743`) passes `returnTo={`${href('/who')}?next=${encodeURIComponent(target)}`}` instead of bare `target`.
  - After OAuth returns to `/j/:token/who?next=...`:
    - If the signed-in user is **already a member**, `WhoAreYou` auto-redirects to `target` → `/t/:tripId`.
    - If the signed-in user is **not a member yet** — even if the device already remembered a guest pick (`4A-ii`) — they stay on `/who` signed in, ready to claim or join as new.
- **4B-i, 4B-ii, 4B-iii, 4B-iv (Sign in / Join from `/owe` or `/pay/:toId`):**
  - In `GuestGate.tsx`, both `GuestSignIn`'s `"Join the group"` link (`href`) and `LogInRow`'s `returnTo` pass `${href('/who')}?next=${encodeURIComponent(href())}`.
  - Signing in as an existing member lands on `/t/:tripId`.
  - Signing in as a non-member lands on `/who` with the previously selected guest pre-selected: tapping `"Continue as {name}"` claims it (`4B-ii` → `2A`), and tapping `"Not on the list? Join as …"` joins and navigates to `target` → `/t/:tripId` (`4B-iii`).
  - In `WhoAreYou.tsx` `join()`, navigate to `target` when `next` is a single-bill page (`/expenses/:eid/pay`), otherwise navigate to `base` (`/j/:token` → `/t/:tripId`), never calling `goBack()` back to `/owe` *(planner's call: preserves bill-link join tests while ensuring a brand-new member joining from `/j/:token/owe` lands in the group instead of an empty "You're all set" screen)*.
  - Keep `WhoAreYou.tsx`'s already-member auto-redirect (`signedIn && account === null && myRow?.isMember`) navigating to `target` so an existing member who explicitly opened a `/j/:token/owe` pay link reaches `/t/:tripId/owe`, while anyone arriving from `/j/:token` or `GuestSignIn` (`?next=/j/:token`) lands directly on `/t/:tripId` *(planner's call)*.
- **Zalo Mini App `SignInSheet` completion:**
  - Wire an optional `onDone?: () => void` callback from `SignInSheet` → `SignInButtons` → `ZaloSignIn` so completing Zalo sign-in inside `SignInSheet` closes the sheet and navigates to `returnTo`.

### 1.6 Privacy Consent (`ConsentSheet`) — First Account or First Time on Device
- Mount `ConsentSheet` globally in `libs/web/screens/src/App.tsx` (remove duplicates in `Home.tsx`, `Groups.tsx`, `MyTrips.tsx`, `CreateTrip.tsx`). Suppress the sheet while `location.pathname === '/privacy'` so users can read the privacy notice before agreeing.
- **Server + per-device tracking** *(planner's call — works on web cookies and Zalo Mini App `X-Device-Restore`, and keeps all existing E2E `POST /api/me/consent` calls green)*:
  - Add D1 migration `apps/api/migrations/0047_device_consents.sql` and Drizzle table `deviceConsents` (`device_hash`, `user_id`, `consented_at`, composite primary key `(device_hash, user_id)`).
  - `POST /api/me/consent` sets `users.consentAt = now` (when null) and upserts `(deviceHash, user.id, now)` into `device_consents` in one batch.
  - `GET /api/me` (`buildMeResponse`) accepts `deviceHash` and returns `deviceConsented: boolean` on `MeResponse` (true if a `device_consents` row exists for `(deviceHash, user.id)`).
  - `ConsentSheet` opens when `Boolean(user && (user.consentAt === null || meQuery.data?.deviceConsented === false))` — treating omitted `deviceConsented` as consented so legacy unit test mocks don't unexpectedly pop the sheet.
  - `POST /api/auth/logout` does **not** clear `device_consents`, so the same user signing back in on the same device is not prompted again, while a different user on the same device (or the same user on a new device) sees consent once.
  - **Zalo Mini App (`apps/api/src/auth/zaloMiniRoutes.ts`):** When `POST /api/auth/zalo-mini` receives `consent: true` (explicit tap on *"Tiếp tục với tài khoản Zalo"* — for both new accounts and returning `existing` accounts), also set `users.consentAt` if null and upsert `(c.get('deviceHash'), userId, now)` into `device_consents` so sign-in remains one tap without a second `ConsentSheet` popup. Silent `zaloHandshake` (`consent: false`) on an `existing` account does **not** write `device_consents`: on a brand-new phone (which keeps its own random `deviceHash` because `existing` returns early without `zaloDeviceId`), `GET /api/me` returns `deviceConsented: false` and `ConsentSheet` displays once on that phone.

---

## Part 2: Remaining Impeccable Audit Fixes

| Audit Item | File(s) | Exact Fix |
|---|---|---|
| **[P1] Contrast fail (4.46:1) on Rice Paper** | `libs/web/screens/src/components/PayDetails.tsx:124` | Change `text-subtle-foreground` → `text-muted-foreground`. |
| **[P1] Invalid ARIA `radiogroup` & missing arrow-key nav** | `libs/web/screens/src/screens/WhoAreYou.tsx` | Keep member rows (both interactive signed-out links and non-interactive signed-in rows) outside `role="radiogroup"`; add roving `tabIndex` + ArrowUp/Down/Left/Right keyboard navigation to both the name radio group and `"You play as"` gender radio group. |
| **[P1] Stale `who.guestLine` copy** | `libs/web/i18n/src/vi.ts`, `en.ts` | Update copy to match actual guest scope (view/pay what you owe; log in to see the full group). Update tests asserting the old wording (`join.test.tsx`, `who-join.test.tsx`, `who-bill-link.test.tsx`). |
| **[P1] Group theme drops on `/who` reload / OAuth return** | `apps/api/src/access/routes.ts`, `apps/api/src/participants/routes.ts`, `libs/web/screens/src/screens/Join.tsx`, `libs/web/screens/src/lib/groupTheme.tsx` | Include `theme: ThemeId \| null` on `GET /api/links/:token` (and `PickerView` for `/t/:tripId/who`) and pass/read it in `GroupThemeScope` so custom themes hold across reloads and OAuth returns with zero extra D1 queries. |
| **[P2] Gender picker below fold & search placeholder** | `libs/web/screens/src/screens/WhoAreYou.tsx` | Add `aria-expanded={joinStep === 'gender'}` on the join row, scroll `"You play as"` into view when opened, and add `placeholder={t('who.search')}` on the search input. |
| **[P2] Missing `LanguageButton` on `PayScreen`** | `libs/web/screens/src/screens/PayScreen.tsx` | Pass `right={guest ? <LanguageButton /> : undefined}` (including loading/error states when `viaLink` or guest) so single-debt guests can switch language. |
| **[P2] Broad `transition-all` & `motion-reduce` guards** | `libs/web/ui/src/components/ui/button.tsx`, `dialog.tsx`, `drawer.tsx` | Replace `transition-all` with `transition-[color,background-color,border-color,transform,opacity]`, add `motion-reduce:transition-none motion-reduce:active:translate-y-0` on `Button`, and add `motion-reduce:animate-none` on `DialogOverlay`, `DialogContent`, and `DrawerOverlay`. |
| **[P2] Unfiltered query-cache subscription** | `libs/web/screens/src/components/GuestGate.tsx` | Filter subscription to `event.query.queryKey[0] === 'trip' && event.query.queryKey[1] === tripId` and wrap with `notifyManager.batchCalls`. |
| **[P3] Redundant `max-lg:pb-24`** | `libs/web/screens/src/screens/WhoAreYou.tsx:480` | Remove `max-lg:pb-24` (already handled dynamically by `Screen`'s `BottomBar` `ResizeObserver`). |

---

## Part 3: Playwright E2E Test Suite (`e2e/join-group-link.spec.ts`)

All tests run at **375×812** phone viewport (asserting `document.documentElement.scrollWidth <= 375` on key steps) against local `wrangler dev` + fresh D1 (`npm run e2e`).

**Simulating OAuth `SignInSheet` in E2E** *(planner's call)*: Rather than adding a new OAuth redirect endpoint, tests open `SignInSheet`, assert the Google sign-in link `href` starts with `/api/auth/google/start?returnTo=...` with the expected `returnTo`, call `POST /api/test/login` as the target user, and navigate to the decoded `returnTo` path — exercising the exact frontend `returnTo` wiring.

### Test Matrix
1. **Share: Link nhóm (`0A–0C`)**:
   - Brand-new group `InviteCard` exposes Link nhóm; active group `People` → `Invite` → `InviteSheet` exposes Link nhóm; regenerating uses custom `Modal` (not native `confirm`) and invalidates the old link (`LINK_DEAD`).
2. **Signed-in user → Join as new member (`1A–1D`, `2E`)**:
   - Trip group unique name (`1A`) → `/t/:tripId`.
   - Sport group needing gender (`1B`) → `"You play as"` → `/t/:tripId`.
   - Name matches existing guest (`1C`) → `"No, add me"` → `/t/:tripId`.
   - Name matches existing member (`1D`) → joins directly without claim prompt or `403` → `/t/:tripId`.
   - Existing member rows render as non-interactive `"Has an account"` (`2E`).
3. **Signed-in user → Claim identity (`2A–2D`)**:
   - Direct guest selection (auto-matched name AND non-matching nickname, `2A`) → lands on `/owe`/`/pay` with pending-approval banner naming the claimed person (no `"Join the group"` button, survives reload).
   - `"Not on the list?"` → similar guest → `"Yes, I'm {name}"` (`2B`).
   - Admin approves claim (`2C`) → claimant reloads and opens `/t/:tripId`.
   - Admin rejects claim (`2C`) → claimant stays guest, pending banner disappears.
   - Contested claim (`2D`): second signed-in user claiming same guest sees `ALREADY_CLAIMED` error, stays on `/who`, and reloading `/j/:token` still goes to `/who` (device not stuck on contested guest).
4. **Guest user → View payments (`3A–3E`)**:
   - Single debt (`3A`, `3B`): picks name → lands on `/pay/:toId` with QR + `LanguageButton` → taps `"I've paid"` → waiting card shown with no `"Back to group"` footer button → reload `/pay/:toId` and revisit `/j/:token` show waiting status.
   - Multi-debt (`3C`): lands on `/owe` with top guest identity strip (`Viewing as {name}` + `Switch`) and `Pay {name}` rows.
   - Settled `0₫` (`3D`): lands on `/owe` with top guest identity strip (`Viewing as {name}` + `Switch`) and `"You're all set"`.
   - Return visit remembers name; `Switch` switches identity (`3E`).
5. **Guest user → Sign in (`4A`, `4B`)**:
   - In `/who` (`4A-i` fresh guest, `4A-ii` returning guest with prior pick): non-member returns to `/who` signed in; existing member lands on `/t/:tripId`.
   - In `/owe` / `/pay/:toId` (`4B-i`–`4B-iv`): existing member lands on `/t/:tripId`; non-member lands on `/who` pre-selected → `"Continue as {name}"` claims it with pending banner (`4B-ii`), OR `"Not on the list? Join as ..."` lands on `/t/:tripId` (`4B-iii`).
6. **Consent (`ConsentSheet`) & Group Theme**:
   - Brand-new user signing in via Link nhóm sees `ConsentSheet` once, can visit `/privacy` unobstructed, accepts, and is not prompted again on reload.
   - Same consented user signing in on a second browser context (new device) sees `ConsentSheet` once on that device, accepts, and is not prompted again on that device.
   - Group with a custom theme (e.g. Pink) keeps `data-theme="pink"` on `/j/:token/who` across a hard reload.

---

## What's Left to the Builder

- Exact Vietnamese/English phrasing of new i18n keys (`who.hasAccountOnly`, `guest.claimRequested`, updated `who.guestLine`, `owe.viewingAs` / `owe.switch`) following `PRODUCT.md` plain-language rules and marking new Vietnamese lines `// REVIEW`.
- Exact implementation of roving `tabIndex` + arrow-key handlers in `WhoAreYou.tsx` (or wrapping with a small helper hook).
- Whether `e2e/join-group-link.spec.ts` is one spec file or split into two focused specs if runtime approaches Playwright's timeout.
- Exact `Modal` wording/button layout for the `InviteSheet` link-regeneration confirmation dialog.
