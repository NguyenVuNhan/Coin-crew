# CoinCrew User-Journey Audit — Onboarding, Access & Identity (`ON`)

**Scope:** First visit to Landing & first-session core value discovery; Sign-in (web Google/Zalo OAuth and Zalo Mini App via `usePlatform`); `WhoAreYou`; Joining a group from a link/invite (`Join.tsx`, `join-group-link`, `groupLinks`, `claimGrant`, `friendGrant`); Guest & view-only access (`GuestTrip`, `GuestBank`, `ViewOnlyTrip`); Account merge (`mergeUsers`, `mergeOptions`); Settings (profile, themes, sign-out, privacy, consent, account delete/purge); PWA install & push-notification opt-in (`webPush`); Zalo Mini App launch path (`apps/zalo`).

**Method:** Read-only code audit tracing entry points → routes → screens → components → data-access hooks → API handlers → D1 schema, cross-referenced against `PRODUCT.md`, `DESIGN.md`, `docs/superpowers/specs/2026-12-07-join-flows-audit-and-e2e-design.md`, and `e2e/*.spec.ts`.

---

## 1. Journey Map

### 1.1 First Visit to Landing & First-Session Core Value Discovery (Web)
- **Trigger / Entry:** Signed-out visitor opens `/` in Chrome, Safari, or Zalo in-app browser.
- **Happy-path steps:**
  1. **Boot (`apps/web/src/main.tsx:23-32`, `libs/web/screens/src/AppRoot.tsx:18-29`):** Applies cached theme (`Jade`), registers `beforeinstallprompt` listener (`startInstallCapture`), initializes `sessionStore`, detects language (`vi` default).
  2. **Landing (`libs/web/screens/src/screens/Landing.tsx:19-97`):** Sees headline, 3-step "How it works" (Create trip/sport group → Share link → Settle with VietQR), `SignInButtons` (`SignInButtons.tsx:49-127`), Privacy link (`/privacy`), and `LanguageButton`.
  3. **Tap Sign in (Google or Zalo):** Navigates to `/api/auth/google/start?returnTo=%2Ftrips` or `/api/auth/zalo/start?returnTo=%2Ftrips` (`apps/api/src/auth/routes.ts:68-193`).
  4. **OAuth callback (`apps/api/src/auth/routes.ts:94-159, 195-304`):** `upsertIdentity` creates `users` row (`libs/api/auth/src/identity.ts:14-59`), `createSession` writes `sessions` row (`libs/api/auth/src/session.ts:16-22`), sets `sid` cookie, redirects to `/trips`.
  5. **First-time Privacy Consent (`libs/web/screens/src/components/ConsentSheet.tsx:19-121`):** Non-dismissible `ConsentSheet` opens over `/trips`. User ticks checkbox + taps Continue → `POST /api/me/consent` (`apps/api/src/auth/routes.ts:428-438`) sets `users.consentAt` + writes `localStorage['cc.consent.<userId>'] = '1'`.
  6. **Post-sign-in landing (`libs/web/screens/src/App.tsx:64-72`, `Home.tsx:32-200`, `PeopleSummary.tsx:72-212`):** Lands on `/trips` ("Khoản chi nhanh" / Quick expenses) showing `0₫` owed and an empty-state card with no CTA.
  7. **Discover Groups & Create First Group:** User taps the 2nd icon in the bottom floating nav pill (no text labels on phones) → `/groups` (`Groups.tsx:11-37`, `MyTrips.tsx:101-253`) → taps "New group" → `/trips/new` (`CreateTrip.tsx`).
- **Success end state:** User reaches `/trips/new` and creates their first trip/sport group.
- **Happy-path count:** **5 taps / 4 screens** from Landing to Create Group (Sign in → OAuth consent → ConsentSheet checkbox + Continue → Groups nav tab → New group), excluding external OAuth clicks.

### 1.2 Zalo Mini App Launch & Silent/Explicit Sign-In (`apps/zalo`)
- **Trigger / Entry:** User opens CoinCrew Mini App inside Zalo (from chat share card or Mini App launcher).
- **Happy-path steps:**
  1. **Shell init (`apps/zalo/src/main.tsx:16-35`):** Creates `zmp` `PlatformBridge` (`apps/zalo/src/platform/zaloMiniApp.ts:37-183`), hides Zalo action bar, sets `--zmp-safe-top` & `--zmp-capsule-width`, awaits `bootApp(platform)`.
  2. **Silent boot handshake (`AppRoot.tsx:35-54`, `libs/web/data-access/src/zaloSession.ts:15-34`):**
     - If `nativeStorage['sessionToken']` exists, verifies via `GET /api/me`.
     - Else (unless `nativeStorage['signedOut'] === '1'`), calls `sdk.getAccessToken()` → `POST /api/auth/zalo-mini` (`apps/api/src/auth/zaloMiniRoutes.ts:74-146`).
     - Known Zalo user: receives `sessionToken` (`status: 'signed_in'`), stored in `nativeStorage`, `linkZaloSlots` links any pre-tagged slots.
     - Unknown Zalo user: receives deterministic `deviceId` (`status: 'guest'`), stored in `nativeStorage`, `devices.zalo_sub` bound.
  3. **Explicit sign-in (new Zalo user on Landing or `WhoAreYou` / `SignInSheet`):** Taps "Continue with Zalo" (`ZaloSignIn.tsx:10-75`) → `zaloSignIn()` (`zaloSession.ts:37-68`) calls `sdk.authorize(['scope.userInfo'])` + `sdk.getUserInfo()` + `sdk.getAccessToken()` → `POST /api/auth/zalo-mini` with `consent: true, profile` → creates user with `consentAt`, sets `cc.consent.zaloPending = '1'`, invalidates queries.
- **Success end state:** Returning Zalo user lands directly on `/trips` (or target deep link) with 0 taps; new Zalo user signs in + consents in **2 taps / 1 screen** (Continue with Zalo → Zalo permission prompt).

### 1.3 Joining a Group from a Link / Invite (`/j/:token`)
- **Trigger / Entry:** User taps a shared group link `/j/:token` (or bill link `/j/:token/e/:expenseId`) in Zalo chat.
- **Happy-path steps:**
  1. **Link resolution (`libs/web/screens/src/screens/Join.tsx:26-71`):** Calls `GET /api/links/:token` (`apps/api/src/access/routes.ts:12-33`) → returns `{ tripId, tripName, access, theme }`, saves token in `linkTokens`, mounts `GroupThemeScope` + `GuestGate` + `<Outlet />`.
  2. **Route & Actor resolution (`TripRoute.tsx:86-225`, `GuestGate.tsx:28-57`, `libs/api/auth/src/actor.ts:14-139`):** Calls `GET /api/trips/:tripId` with `X-Link-Token`.
     - **Already a member:** Redirects to `/t/:tripId` (`TripRoute.tsx:163-165`). **0 taps.**
     - **Unpicked guest / signed-in non-member:** Redirects to `/j/:token/who?next=...` (`GuestGate.tsx:49-51`, `TripRoute.tsx:117-121`).
  3. **Identity selection (`libs/web/screens/src/screens/WhoAreYou.tsx:133-839`):** Loads `GET /api/trips/:tripId/people/picker` (`apps/api/src/participants/routes.ts:252-362`).
     - **Branch A — Guest picks name:** Selects radio row (or pre-selected match) → taps "Continue as {name}" → `POST /api/trips/:tripId/people/pick` (`participants/routes.ts:365-401`) → redirects via `GuestGate` to `/j/:token/owe` (or directly `/j/:token/pay/:toId` if owing 1 person). **2 taps / 2 screens** (1 tap if pre-selected).
     - **Branch B — Signed-in user joins as new member:** Taps "Not on the list? Join as {name}" → (if sport group & no gender: picks `Nam`/`Nữ`) → `POST /api/trips/:tripId/people/check-name` → if no look-alike, `POST /api/trips/:tripId/join` (`apps/api/src/participants/join.ts:42-182`) → `/t/:tripId`. **1–3 taps / 2 screens.**
     - **Branch C — Signed-in user claims existing guest:** Selects guest row → taps "Continue as {name}" → `POST /api/trips/:tripId/membership` (`participants/routes.ts:926-1010+`; auto-accepts `PROPOSAL_PENDING` if present) → lands on `/j/:token/owe` with pending-claim banner until admin approves. **2 taps / 2 screens.**
     - **Branch D — Zalo in-app browser claiming member row (`claimGrant`):** Taps member row → `ClaimSheet` → Zalo OAuth with `intent=claim&trip=...&pid=...` (`apps/api/src/auth/routes.ts:168-190, 269-301`) → `requestClaim` (`libs/api/auth/src/identity.ts:120-203`) creates `account_merge_requests` (`initiatedBy='merged'`), granting temporary pay access via `getClaimGrant` (`apps/api/src/expenses/claimGrant.ts:6-33`).
     - **Branch E — Single-bill friend pick (`friendGrant`):** On `/j/:token/who?expense=:eid`, picking a member with `slots >= 2` calls `POST /api/trips/:tripId/expenses/:eid/friend` (`participants/routes.ts:404+`), persisted in `device_expense_grants` and read by `getFriendGrant` (`apps/api/src/expenses/friendGrant.ts:5-23`).
- **Success end state:** Guest lands on `/owe` or `/pay/:toId`; new member lands on `/t/:tripId`; claimant lands on `/owe` with pending banner.

### 1.4 Guest & View-Only Access (`GuestTrip`, `GuestBank`, `ViewOnlyTrip`)
- **Trigger / Entry:**
  - **Guest (active group):** `/j/:token` → `GuestGate.tsx:46-55` restricts guests to `/who`, `/owe`, `/pay/:toId`, `/expenses/:eid/pay`, `/bank`, `/e/:eid`.
  - **Guest (archived group):** `GuestGate.tsx:46` exempts `view.trip.archived`, rendering `GuestTrip.tsx:35-283` in read-only mode.
  - **Member editing a guest's bank details (`GuestBank`):** Member opens `/t/:tripId/people` → guest row → `/t/:tripId/people/:pid/bank` (`GuestBank.tsx:23-260`) → enters bank + consent → `PUT /api/trips/:tripId/people/:pid/bank`. **4 taps / 2 screens.**
  - **View-only visitor (`ViewOnlyTrip`):** Opens `/j/:viewToken` → `GET /api/links/:token` (`access: 'view'`) → `TripRoute.tsx:199-200` → `ViewOnlyTrip.tsx:24-133` (shows total, balances, transfers, expenses, payments; no writes). **0 taps / 1 screen.**

### 1.5 Account Merge (`mergeUsers`) & Cross-Group Person Merge (`mergeOptions`)
- **Trigger / Entry:**
  - **Account merge (Google ↔ Zalo):**
    1. User A opens `AccountMenu` (`AccountMenu.tsx:411`) → `LinkedAccounts` (`LinkedAccounts.tsx:267-276`) → taps Link icon on unlinked provider → OAuth `intent=link` (`apps/api/src/auth/routes.ts:124-143, 242-258`).
    2. `linkIdentity` (`identity.ts:61-118`) detects provider belongs to User B → creates `account_merge_requests` row (7-day expiry) → redirects with `?merge=requested&provider=...` (`AuthNotice.tsx:23`).
    3. User B signs in → navigates to `/groups` (`MyTrips.tsx:172-178`) or opens `AccountMenu` (`AccountMenu.tsx:402`) → sees `MergeRequestBanner` (`MergeRequestBanner.tsx:50-107`) → taps Review → `MergeConfirmSheet` (`MergeConfirmSheet.tsx:17-95`) → taps Confirm → `POST /api/me/merge-requests/:id/accept` (`accountRoutes.ts:96-152`) → `mergeUsers()` (`mergeUsers.ts:116-372`).
    - **Happy-path count:** **5 taps / 2 accounts** (Link → OAuth → Review → Confirm).
  - **Person merge across groups (`mergeOptions`):** Signed-in user opens `/people/:key` → "Merge with…" → `GET /api/me/people/:key/merge-options` (`apps/api/src/me/mergeOptions.ts:243-248`) → picks candidate → `POST /api/me/people/merge` (`mergeOptions.ts:251-261`) executes link/merge/proposal plan.

### 1.6 Settings (Profile, Themes, Notifications, Privacy, Sign-Out, Group Archive/Delete)
- **Trigger / Entry:**
  - **Account settings:** Tap avatar button in header of `/trips` or `/groups` → `AccountMenu.tsx:274-652` (drawer on phone, popover on desktop).
    - **Profile:** Edit display name / gender → Save (`PATCH /api/me`, `routes.ts:329-426`); Change/Remove photo → `AvatarCropModal` → `PATCH /api/me`. **2–3 taps.**
    - **Personal Theme:** Tap Theme row → `ThemePicker` → tap swatch → immediate `PATCH /api/me` + `ThemeController.tsx:40-46` updates `<html data-theme>` and `localStorage['theme']`. **3 taps.**
    - **Notifications:** Tap Notifications row → `NotificationSettingsModal.tsx:43-323` (Web Push + Deposit reminders + Email toggles). **2–3 taps.**
    - **Personal Area (`Sổ chi tiêu`):** Toggle switch (`AccountMenu.tsx:486-503`) → `PUT /api/me/personal` → navigates to `/trips`. **2 taps.**
    - **Privacy:** Tap Privacy row → `/privacy` (`Privacy.tsx:6-14`, `PrivacyNotice.tsx:8-139`). **2 taps.**
    - **Sign out:** Tap Sign out (`AccountMenu.tsx:575-583`) → `signOut()` (`libs/web/data-access/src/signOut.ts:40-71`) → `DELETE /api/push/subscription` + `POST /api/auth/logout` (`routes.ts:306-322`) → clears local storage & query cache → navigates to `/`. **2 taps.**
  - **Group settings (`/t/:tripId/settings`):** `Settings.tsx:32-344` — rename, people, activity, group theme (`ThemePicker`), split toggles, archive/unarchive, leave group, schedule/cancel group deletion (`DeleteGroupSheet` + cron `purgeDeletedGroups` in `apps/api/src/trips/purge.ts:63-161`).

### 1.7 PWA Install & Push Notification Opt-In (`webPush`)
- **Trigger / Entry (Web only):**
  - **PWA Install:** On visit ≥ 2 on mobile web (non-standalone, not installed, not dismissed), `InstallPill` (`InstallPill.tsx:46-79`) appears on `/trips` & `/groups`; also always in `AccountMenu` when `!installed && context !== 'standalone'` (`AccountMenu.tsx:533-549`). Tapping opens `InstallAppSheet` (`InstallAppSheet.tsx:70-230`): native `beforeinstallprompt` on Android Chrome (`promptInstall`), or tailored step-by-step instructions for iOS Safari/Chrome, Android manual, in-app browsers, or desktop. **2 taps** (Chrome prompt).
  - **Push Opt-In:** On visit ≥ 2 on mobile web when `InstallPill` is not visible and `pushState === 'not-asked'` (or granted with no server record), `PushPill` (`PushPill.tsx:12-74`) appears on `/trips` → taps → `PushAskSheet` (`PushAskSheet.tsx:29-148`) → taps Enable → `Notification.requestPermission()` + `subscribeBrowser(publicKey)` (`libs/web/platform/src/push.ts:122-144`) → `PUT /api/push/subscription` (`apps/api/src/notifications/push/routes.ts:78-140`). Also accessible via `AccountMenu` → Notifications → `PushSettingsGroup` (`PushSettingsGroup.tsx:49-291`). **3 taps** (Pill → Enable → browser permission).

---

## 2. Friction & UX Gaps

1. **Broken first-session value discovery after sign-in (`Landing.tsx:59`, `Home.tsx:107-109, 134-198`, `PeopleSummary.tsx:170-178`):**
   - `Landing.tsx` promises Step 1: *"Create a trip or sport group"*. Yet `SignInButtons` redirects to `/trips` (`Home.tsx`, "Khoản chi nhanh" / Quick expenses), where a brand-new user sees `0₫` owed, an `EmptyState` with **no button**, and empty quick-expense tabs.
   - The floating `+` button on `/trips` (`Home.tsx:108`) opens `/t/${ledger.tripId}/expenses/new` (a quick expense, NOT creating a group). To create a group, a brand-new user must guess that the unlabeled 2nd icon in the floating bottom nav opens `/groups`, then tap "New group".
   - Additionally, `MergeRequestBanner` and `ProposalBanner` are only rendered on `/groups` (`MyTrips.tsx:172-186`), not on `/trips` (`Home.tsx`), so returning users landing on `/trips` miss pending merge/join notifications until they open the Groups tab or Account Menu.

2. **Zalo Mini App & Zalo in-app browser broken "Link Google" button in Notification Settings (`NotificationSettingsModal.tsx:141, 296-313`):**
   - When a Zalo-only user opens Notifications, `!hasEmail` renders `<Button href="/api/auth/google/start?...&intent=link">`. Unlike `LinkedAccounts.tsx:242, 266`, this does **not** check `platform.kind === 'zmp'` or `isZaloWebView()`.
   - In Zalo Mini App, `/api/auth/google/start` resolves against Zalo's CDN host (`h5.zdn.vn`) and fails; in Zalo's in-app browser, Google blocks OAuth with `403 disallowed_useragent`.

3. **Silent dead-end when `platform.openExternal()` is blocked in Zalo Mini App (`ZaloSignIn.tsx:38-47`, `LinkedAccounts.tsx:289-297`):**
   - `PRODUCT.md:46` notes Zalo refuses `openOutApp` for non-partner URLs. Both `ZaloSignIn.tsx:43` and `LinkedAccounts.tsx:293` call `void platform.openExternal(...)` and discard the `'blocked'` return value — tapping the web URL does nothing, with no snackbar or copy-link fallback.

4. **Non-dismissible `ConsentSheet` fails silently on network/server error (`ConsentSheet.tsx:49-67, 109-117`):**
   - `consentMutation` has no `onError` and `ConsentSheet` renders no `<InlineError>`. If `POST /api/me/consent` fails (offline, 500, or D1 daily limit), the user taps Continue, sees a spinner stop, and remains trapped behind a non-dismissible modal with no feedback.

5. **No self-service account deletion or data export in Settings (`AccountMenu.tsx`, `apps/api/src/auth/accountRoutes.ts`, `PrivacyNotice.tsx:124-133`):**
   - While group deletion has a full UI + 30-day purge (`Settings.tsx:277-303`, `purge.ts`), there is **no in-app account delete/purge flow** — users must manually email `PRIVACY_CONTACT_EMAIL` per `PrivacyNotice.tsx:127`. For an app storing Vietnamese names and bank accounts under Decree 13/2023/ND-CP & PDPL 2026 (`PRODUCT.md:78`), this is a notable gap.

6. **Native `window.confirm()` still used in `Settings.tsx` and `GuestBank.tsx` (`Settings.tsx:94, 110`, `GuestBank.tsx:83`):**
   - Archiving a group, leaving a group, and deleting a guest's bank details all call native `window.confirm()`, violating `DESIGN.md` / `2026-12-07` spec ("zero native `window.confirm()`") and failing/rendering poorly in Zalo Mini App and in-app WebViews.

7. **Missing retry button on `Join.tsx` link error (`Join.tsx:37-43`):**
   - When `GET /api/links/:token` fails (e.g. transient mobile network failure), `<InlineError error={error} />` is rendered without `onRetry={refetch}`, forcing a manual browser reload.

8. **No catch-all 404 route (`libs/web/screens/src/App.tsx:115-189`):**
   - Navigating to any mistyped or obsolete path renders a completely blank white/Rice Paper screen with no navigation or back path.

9. **Google OAuth errors dump raw JSON in browser instead of redirecting with toast (`apps/api/src/auth/routes.ts:100-112`):**
   - If a user cancels Google sign-in or their `oauth_state` cookie expires during `signin`, `routes.ts:109` throws a 400 JSON response directly in the browser tab. Worse, `validateAuthorizationCode` (`routes.ts:112`) has no `try/catch`, so any Google token error shows raw 500 JSON — unlike Zalo callback (`routes.ts:201-237`), which redirects back with `?auth=failed` for `AuthNotice`.

10. **Profile save in `AccountMenu` gives no confirmation and has no dirty check (`AccountMenu.tsx:253-272, 390-399`):**
    - Saving display name or gender stops the loading spinner with no snackbar or visual confirmation, and the Save button stays enabled even when nothing was edited.

11. **Leaving a group bounces through `/` (`Settings.tsx:115-116`):**
    - `handleLeave` calls `queryClient.resetQueries()` then `navigate('/', { replace: true })`. Because `['me']` was wiped, `Landing` flashes until `/api/me` refetches and redirects to `/trips`. It should navigate directly to `/groups` and invalidate `['trips']`.

12. **Silent dismissal when push permission is denied (`PushAskSheet.tsx:100-104`):**
    - When the user taps Deny on the browser notification prompt, `PushAskSheet` immediately calls `onClose()` with no snackbar or hint explaining notifications are off and can be re-enabled in browser settings.

13. **Accessibility — 44px touch-target violations (`PRODUCT.md:116`):**
    - `AccountMenu.tsx:311-327`: "Change photo" and "Remove photo" buttons use `p-0 text-xs` (~16px height).
    - `LinkedAccounts.tsx:208-216`: Info ("Why link?") button is `size-6` (24×24px).
    - `ConsentSheet.tsx:88-93`: Privacy notice `<Link>` is `inline-block text-base` (~24px height, unlike `Landing.tsx:88` which uses `min-h-11`).
    - `GuestTrip.tsx:147-152`: "Switch" `<Link>` in the archived guest banner is `text-xs` with no `min-h-11`.

---

## 3. Correctness & Robustness Risks

1. **[CRITICAL] Account merge (`mergeUsers`) crashes with FK error if account B has notification settings or logs (`apps/api/src/auth/mergeUsers.ts:195-198`, `libs/api/db/src/schema.ts:457, 783`):**
   - `user_notification_settings.user_id` (`schema.ts:457`) and `notification_logs.user_id` (`schema.ts:783`) reference `users.id` **without `onDelete: 'cascade'`**.
   - `mergeUsers.ts:196` reassigns `push_subscriptions` before deleting user B on line 198, but **never updates or deletes `user_notification_settings` or `notification_logs`**.
   - **Impact:** Any user whose secondary account (B) has ever received an email/push notification or changed notification settings hits a D1 `FOREIGN KEY constraint failed` error on `POST /api/me/merge-requests/:id/accept` and is permanently blocked from merging.

2. **[CRITICAL] Account merge (`mergeUsers`) silently destroys all of account B's Spending Book data (`apps/api/src/auth/mergeUsers.ts:198`, `libs/api/db/src/schema.ts`, `MergeConfirmSheet.tsx:52-54`):**
   - All Phase 2 personal money tables (`personal_wallets`, `personal_transactions`, `personal_budgets`, `personal_categories`, `personal_events`, `personal_assets`, `personal_contract_loans`, `personal_recurring_rules`, etc.) have `user_id REFERENCES users(id) ON DELETE CASCADE`.
   - `mergeUsers.ts:198` deletes user B without migrating any personal money tables, and `MergeConfirmSheet.tsx:52-54` only mentions `{groups} groups` with zero warning about personal money data loss.

3. **[HIGH] Concurrent `DELETE /api/me/identities/:provider` race can lock a user out with zero sign-in methods (`apps/api/src/auth/accountRoutes.ts:68-84`):**
   - Line 68 checks `otherSub == null` in memory, then lines 75–83 unconditionally `SET google_sub = NULL` (or `zalo_sub = NULL`) without a SQL `WHERE zalo_sub IS NOT NULL` (or `google_sub IS NOT NULL`) guard. Two concurrent unlink requests (Google + Zalo) can both succeed, leaving the user with neither provider.

4. **[HIGH] Concurrent `POST /api/trips/:id/join` race can create duplicate member rows (`apps/api/src/participants/join.ts:50, 139-179`, `libs/api/db/src/schema.ts:110-116`):**
   - `participants` has no unique partial index on `(trip_id, user_id) WHERE status = 'active'`. Two concurrent join requests (e.g., double-tap or two tabs) can both pass `actor.kind !== 'member'` and insert two active `participants` rows for the same user in the same group.

5. **[MEDIUM] `signOut()` leaves `localStorage['personalArea']` behind on shared phones (`libs/web/data-access/src/signOut.ts:51-70`, `personalHint.ts:1-23`):**
   - `signOut()` clears `theme`, `deviceId`, `linkTokens`, and `txCopy`, but does **not** call `writePersonalHint(false)`. On a shared phone, signing out of a user with Spending Book enabled leaves `personalArea = '1'`, causing `usePersonalArea()` (`hooks.ts:155`) to flash the Spending Book UI for the next user until `/api/me` resolves.

6. **[MEDIUM] `signOut()` unsubscribes Web Push before `POST /api/auth/logout` succeeds (`libs/web/data-access/src/signOut.ts:41-51`):**
   - Lines 43–45 unsubscribe the browser push subscription and `DELETE /api/push/subscription` *before* calling `POST /api/auth/logout` on line 51. If logout fails (500/network), sign-out aborts and keeps the user signed in — but their push notifications have already been silently destroyed.

7. **[MEDIUM] Permanent `cc.install.installed = '1'` lock-out after PWA uninstall (`libs/web/platform/src/install.ts:64-68, 142-145`, `InstallPill.tsx:42`):**
   - Once `appinstalled` fires, `localStorage['cc.install.installed']` is permanently `'1'`. If a user later uninstalls the PWA and returns in Chrome, `InstallPill` and the Account Menu "Add to home screen" row stay hidden forever (even though `context === 'standalone'` already suppresses them when running installed).

8. **[LOW] Avatar update via `PATCH /api/me` does not bump `trips.version` (`apps/api/src/auth/routes.ts:375-418`):**
   - Updating `name` or `gender` bumps `trips.version` for all affected trips (`routes.ts:389-418`), but updating `avatarUrl` does not. Other members polling `/version` see stale avatars until another write or manual refresh.

9. **[LOW] Unbounded `sessions` table growth (`libs/api/auth/src/session.ts:16-22`, `apps/api/src/auth/zaloMiniRoutes.ts:115, 143`):**
   - Sessions are only deleted on explicit `POST /api/auth/logout` (`apps/api/src/auth/routes.ts:311`). Expired sessions are never pruned by login or cron, and Zalo Mini App re-handshakes append new 30-day session rows indefinitely.

---

## 4. Performance

1. **[HIGH] Blocking Zalo Mini App cold-start waterfall before React mounts (`apps/zalo/src/main.tsx:25`, `AppRoot.tsx:18-54`):**
   - `bootApp(platform)` awaits `zaloBoot()` (`GET /api/me` + potentially `sdk.getAccessToken()` + `POST /api/auth/zalo-mini` → Vietnam relay → Zalo Graph API) **before** `createRoot().render(...)`. Users stare at a blank screen for 1–3+ seconds with no skeleton.
   - Worse, `zaloBoot` (`AppRoot.tsx:39`) calls `apiFetch('/api/me')` outside React Query, so mounting `<AppRoot>` immediately fires a **duplicate** `GET /api/me` via `useMe()`.

2. **[HIGH] 3-step sequential waterfall on every guest link open (`/j/:token`) (`Join.tsx:30-70`, `TripRoute.tsx:105-121`, `WhoAreYou.tsx:169-184`):**
   - Opening `/j/:token` executes: (1) `GET /api/links/:token` → mounts `<Outlet>` → (2) `GET /api/trips/:tripId` → redirects to `/who` → (3) `GET /api/trips/:tripId/people/picker`. That is 3 sequential RTTs (plus `GET /api/me` and `GET /api/me/ledger`) before a brand-new guest can pick their name. Returning initial picker/guest status from `/api/links/:token` (or resolving link+trip in one endpoint) would eliminate 1–2 RTTs.

3. **[HIGH] Excessive D1 reads on Cloudflare Free Tier (`PRODUCT.md:73`) across auth, `/api/me`, and `/version`:**
   - **`getSessionUser` (`libs/api/auth/src/session.ts:46-59`):** Runs **2 sequential D1 queries** (`sessions` then `users`) on every authenticated request; a single `INNER JOIN` cuts this in half.
   - **`buildMeResponse` (`libs/api/auth/src/me.ts:66-158`):** Runs **5 D1 queries** (4 separate `account_merge_requests` queries + `isPersonalAreaOn`) on every `GET /api/me`. Because `useMe()` (`hooks.ts:129-149`) has default `staleTime: 0` and `refetchOnWindowFocus: true` (`AppRoot.tsx:62`), every return from a bank app or Zalo chat triggers **7 D1 reads** (2 session + 5 `buildMeResponse`).
   - **`GET /api/trips/:id/version` (`apps/api/src/trips/routes.ts:371-375`):** Polled every 20 seconds, yet calls full `resolveActor(c, tripId)` (`actor.ts:14-139`), burning **4–5 D1 reads per poll** (including `claimZaloSlot` + `deviceParticipants` + `participants` for guests) just to return an integer `version`.

4. **[MEDIUM] Unauthenticated over-fetching on guest/viewer and ZMP screens:**
   - **`useLedger()` (`libs/web/data-access/src/people.ts:67-81`):** Defaults `enabled: true` without checking `me.data?.user`. Called unconditionally in `ViewOnlyTrip.tsx:31`, `TripRoute.tsx:95`, `Groups.tsx:15`, and `Home.tsx:52`, firing a guaranteed `401` `GET /api/me/ledger` on every signed-out guest/viewer visit.
   - **`usePushKey()` (`libs/web/data-access/src/push.ts:27-33`, `PushPill.tsx:19`, `PushAskSheet.tsx:35`):** Called unconditionally on `/trips` even in Zalo Mini App (`platform.kind === 'zmp'`), on desktop/unsupported browsers, or on visit #1 — firing unnecessary `GET /api/push/key` requests.

5. **[MEDIUM] Heavy eager main bundle for guest/onboarding paths (`libs/web/screens/src/App.tsx:5-42`):**
   - Only 18 screens are `lazy()`-loaded; 30+ screens—including `CrewAwards` (meme cards), `AssetsScreen`, `LoanScreen`, `LoanFundScreen`, `RecurringScreen`, `CaptureKeysScreen`, `WalletsScreen`, `TransactionsScreen`, `EventsScreen`, `TagsScreen`—are eagerly imported in `App.tsx`, bloating initial JS download/parse for a guest tapping a `/j/:token` link in Zalo on mobile data.

---

## 5. Test Coverage Gaps

The repo has strong E2E coverage for `join-group-link` (`e2e/join-group-link.spec.ts`), themes (`e2e/themes.spec.ts`), PWA manifest (`e2e/pwa-manifest.spec.ts`), and sign-out (`e2e/adding-people.spec.ts:120`), plus broad API unit tests (`auth.test.ts`, `zalo-mini.test.ts`, `merge-users.test.ts`, `push-routes.test.ts`). However, the following journeys and failure modes have **no E2E or missing unit coverage**:

1. **Account Merge (`mergeUsers` / `LinkedAccounts` / `MergeConfirmSheet`) — zero E2E coverage & missing FK/personal-money unit tests:**
   - No Playwright spec tests linking a second provider, creating an `account_merge_requests` row, reviewing in `MergeConfirmSheet`, or accepting/declining.
   - `merge-users.test.ts` does not test merging a user B that has rows in `user_notification_settings`, `notification_logs`, or Phase 2 personal money tables (which would have caught the FK crash and cascade data loss).
2. **First-session brand-new user onboarding (`Landing` → sign-in → `ConsentSheet` → create first group):**
   - `e2e/golden-path.spec.ts` logs in via `/api/test/login` and navigates directly to `/trips/new`, bypassing `Landing` → `/trips` discovery. No E2E tests `ConsentSheet` error handling or retry.
3. **Zalo Mini App launch & sign-in (`apps/zalo`) — zero E2E / browser-level tests:**
   - Only Vitest unit tests exist (`zaloMiniApp.test.ts`, `zaloSession.test.ts`, `zmp-signin.test.tsx`). No test covers `zaloBoot` cold-start duplicate `/api/me`, `NotificationSettingsModal` Google link button in `zmp`/Zalo WebView, or `openExternal` returning `'blocked'`.
4. **Push notification opt-in & `PushPill` / `PushAskSheet` — zero E2E coverage:**
   - `e2e/pwa-manifest.spec.ts` only checks manifest JSON and iOS `<meta>` tags. No E2E tests `InstallPill` (visit ≥ 2), `InstallAppSheet`, `PushPill`, `PushAskSheet` permission-denied flow, or `NotificationSettingsModal` toggles.
5. **View-only link (`ViewOnlyTrip`) & `GuestBank` — zero E2E coverage:**
   - No Playwright spec exercises `/j/:viewToken` (as signed-out viewer or signed-in non-member) or `/t/:tripId/people/:pid/bank` (`GuestBank`, including delete confirmation).
6. **Account profile editing (`AccountMenu`) & Group Leave (`Settings.tsx`) — zero E2E coverage:**
   - No Playwright spec tests editing display name/gender/avatar in `AccountMenu` or leaving a group from `Settings.tsx`.
7. **Concurrency races (`DELETE /me/identities/:provider`, `POST /trips/:id/join`) — missing API unit tests:**
   - Neither concurrent last-identity unlink nor concurrent duplicate group join has a regression test.

---

## 6. Optimization Recommendations

| ID | Title | Impact | Effort | Evidence | Proposed Change |
|---|---|---|---|---|---|
| **ON-1** | Fix `mergeUsers` FK crash on notification tables & protect/warn on personal money data | **H** | **M** | `apps/api/src/auth/mergeUsers.ts:195-198`, `libs/api/db/src/schema.ts:457,783`, `MergeConfirmSheet.tsx:52-54` | In `mergeUsers` Phase 1 (before deleting user B), migrate or delete `user_notification_settings` and `notification_logs` for `bId`. Decide whether Phase 2 personal money tables should be migrated to `aId` or explicitly warned about in `MergeConfirmSheet`, and add tests in `merge-users.test.ts`. |
| **ON-2** | Fix first-session core value discovery on `/trips` (post-sign-in) | **H** | **S** | `Landing.tsx:59`, `Home.tsx:107-198`, `PeopleSummary.tsx:170-178`, `MyTrips.tsx:172-186` | Either redirect new users with 0 groups & 0 quick expenses to `/groups` (or show a primary "Create a group" CTA inside `Home`'s empty state matching `Landing`'s Step 1). Also surface `MergeRequestBanner` / `ProposalBanner` on `/trips` so users don't miss pending merges. |
| **ON-3** | Fix broken "Link Google" button in `NotificationSettingsModal` on Zalo Mini App & Zalo WebView | **H** | **S** | `libs/web/screens/src/components/NotificationSettingsModal.tsx:141,296-313` | Gate the Google link button with `!isZmp && !isZaloWebView()` (matching `LinkedAccounts.tsx:266`), and show the plain-language "open in browser" / `manageOnWeb` guidance instead. |
| **ON-4** | Cut D1 reads on session lookup, `/api/me`, and `/version` polling | **H** | **M** | `libs/api/auth/src/session.ts:46-59`, `libs/api/auth/src/me.ts:66-158`, `apps/api/src/trips/routes.ts:371-375`, `libs/web/data-access/src/hooks.ts:129-149` | (a) Join `sessions` + `users` into 1 query in `getSessionUser`. (b) Collapse the 4 `account_merge_requests` queries in `buildMeResponse` into 1 query and give `useMe()` a `staleTime` (e.g. 60s). (c) Make `GET /trips/:id/version` check token/membership directly without `claimZaloSlot`/`deviceParticipants`. |
| **ON-5** | Unblock Zalo Mini App cold start & remove duplicate `/api/me` | **H** | **M** | `apps/zalo/src/main.tsx:25`, `libs/web/screens/src/AppRoot.tsx:18-54` | Mount React immediately with a skeleton while `zaloBoot()` runs in the background (or gate routes on a `bootReady` state), and seed `queryClient.setQueryData(['me'], me)` from `zaloBoot` so `useMe()` doesn't refetch immediately on mount. |
| **ON-6** | Guard `DELETE /me/identities/:provider` and `POST /trips/:id/join` against concurrency races | **H** | **S** | `apps/api/src/auth/accountRoutes.ts:68-84`, `apps/api/src/participants/join.ts:139-179`, `libs/api/db/src/schema.ts:110-116` | Add `WHERE other_sub IS NOT NULL` + `.returning()` in `DELETE /me/identities/:provider` (returning `409 LAST_IDENTITY` if 0 rows updated). Add a partial unique index `participants(trip_id, user_id) WHERE status = 'active' AND user_id IS NOT NULL` and handle constraint violation as `409 ALREADY_HANDLED`. |
| **ON-7** | Collapse `/j/:token` guest link waterfall (3 RTTs → 1–2 RTTs) | **H** | **M** | `libs/web/screens/src/screens/Join.tsx:30-70`, `TripRoute.tsx:105-121`, `WhoAreYou.tsx:169-184` | Return guest/member actor status (or seed picker/view data) alongside `GET /api/links/:token` so `Join` can route straight to `/who`, `/owe`, or `/t/:tripId` without waiting for a separate `/api/trips/:id` round-trip first. Also pass `onRetry={refetch}` to `Join.tsx:40` `InlineError`. |
| **ON-8** | Fix `ConsentSheet` silent error state & privacy link touch target | **M** | **S** | `libs/web/screens/src/components/ConsentSheet.tsx:49-67,88-93,109-117` | Render `<InlineError error={consentMutation.error} />` inside `ConsentSheet` so users are never trapped silently on network/API errors, and add `min-h-11 inline-flex items-center` to the `/privacy` link. |
| **ON-9** | Stop unauthenticated `useLedger()` and unnecessary `usePushKey()` fetches | **M** | **S** | `libs/web/data-access/src/people.ts:72`, `ViewOnlyTrip.tsx:31`, `TripRoute.tsx:95`, `PushPill.tsx:19`, `libs/web/data-access/src/push.ts:27-33` | Pass `{ enabled: Boolean(user) }` to `useLedger()` in `TripRoute`, `ViewOnlyTrip`, `Groups`, and `Home`. Add an `enabled` param to `usePushKey()` and disable it when `platform.kind !== 'web'` or `pushState === 'hidden' | 'unsupported'`. |
| **ON-10** | Lazy-load non-guest screens in `App.tsx` & add a 404 fallback route | **M** | **S** | `libs/web/screens/src/App.tsx:5-42,115-189` | Convert Phase 2 personal-money screens (`WalletsScreen`, `TransactionsScreen`, `AssetsScreen`, `LoanScreen`, `LoanFundScreen`, `RecurringScreen`, `CaptureKeysScreen`, `EventsScreen`, `TagsScreen`) and `CrewAwards` to `React.lazy()`, and add `<Route path="*" element={<NotFound />} />`. |
| **ON-11** | Fix `signOut()` state leaks (`personalHint` & premature push unsubscribe) | **M** | **S** | `libs/web/data-access/src/signOut.ts:40-71`, `personalHint.ts:12-23` | Call `writePersonalHint(false)` during `signOut()` so Spending Book doesn't flash for the next user on a shared phone. Move `unsubscribeBrowser()` *after* `POST /api/auth/logout` succeeds (or re-subscribe on logout failure) so a failed logout doesn't break push. |
| **ON-12** | Replace native `window.confirm()` in `Settings.tsx` & `GuestBank.tsx` and fix Leave redirect | **M** | **S** | `libs/web/screens/src/screens/Settings.tsx:94,110,115-116`, `GuestBank.tsx:83` | Replace `window.confirm()` with CoinCrew `Modal`/`Sheet` dialogs (matching `DeleteGroupSheet` & `InviteSheet`). On `handleLeave`, invalidate `['trips']` and navigate directly to `/groups` instead of wiping `['me']` and bouncing through `/`. |
| **ON-13** | Handle Google OAuth errors gracefully & handle blocked `openExternal` in Zalo Mini App | **M** | **S** | `apps/api/src/auth/routes.ts:100-112`, `ZaloSignIn.tsx:38-47`, `LinkedAccounts.tsx:289-297` | Wrap Google `validateAuthorizationCode` and state-mismatch in a redirect to `withQuery(returnTo, 'auth', 'failed')` (matching Zalo callback). In `ZaloSignIn` & `LinkedAccounts`, check `const res = await platform.openExternal(...)` and if `'blocked'`, copy the URL and show a snackbar. |
| **ON-14** | Fix PWA `cc.install.installed` permanent lock-out & `PushAskSheet` silent denial | **L** | **S** | `libs/web/platform/src/install.ts:64-68,142-145`, `PushAskSheet.tsx:100-104` | Rely on `context === 'standalone'` (not a permanent `localStorage` flag) to hide install UI—or clear `cc.install.installed` whenever `beforeinstallprompt` fires again—so users who uninstall can reinstall. Show a brief snackbar when push permission is denied in `PushAskSheet`. |
| **ON-15** | Fix remaining 44px touch targets, profile save feedback, avatar version bump & session cleanup | **L** | **S** | `AccountMenu.tsx:253-272,311-327`, `LinkedAccounts.tsx:208-216`, `GuestTrip.tsx:147-152`, `apps/api/src/auth/routes.ts:389-418`, `libs/api/auth/src/session.ts:16-22` | Give photo buttons, `why-btn`, and `GuestTrip` Switch link `min-h-11` hit areas; add dirty check + "Saved" snackbar to `AccountMenu` profile save; bump `trips.version` on `avatarUrl` change; prune expired `sessions` in the existing daily cron. |
| **ON-16** | Add self-service account deletion/purge flow (Decree 13 / PDPL compliance) | **M** | **L** | `AccountMenu.tsx`, `apps/api/src/auth/accountRoutes.ts`, `PrivacyNotice.tsx:124-133` | Add an in-app "Delete account" flow with confirmation + grace period (mirroring `DeleteGroupSheet` / `purgeDeletedGroups`), anonymizing shared group participant rows while purging personal data, sessions, bank details, and identities. |
