# Group Link Join Flows, Audit Fixes & E2E Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all broken `Share: Link nhóm` (`/j/:token`) join, identity-claim, guest payment/sign-in, and per-device consent flows, resolve all 16 Impeccable audit findings, and lock down every branch with a Playwright E2E suite for issue #181.

**Architecture:** Extend shared API types and add a `device_consents (device_hash, user_id)` D1 table so per-device privacy consent works consistently across Web and Zalo Mini App without breaking existing E2E helpers. Tighten API participant endpoints (`check-name` guest-only, atomic `POST /membership` pick+claim, link/picker theme payload), then update shared web UI primitives and screens (`ConsentSheet`, `GroupThemeScope`, `InviteSheet`, `GuestGate`, `SignInSheet`, `OweScreen`, `PayScreen`, `PayDetails`, `WhoAreYou`) before adding full 375px Playwright E2E coverage.

**Tech Stack:** TypeScript, Cloudflare Workers + Hono + D1 (Drizzle ORM), React 19 + React Router 8 + TanStack Query, Tailwind v4 + shadcn/ui, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-join-flows-audit-and-e2e-design.md`

## Global Constraints

- **Cloudflare Workers + D1 free tier:** keep extra D1 reads minimal and preserve polling auto-pause.
- **Nx import boundaries:** `util → i18n → ui / platform → data-access → screens → app`; `api: util → db → auth → app`; inside a library use relative imports, across libraries use `@cc/*` (no `@/` alias); run lint through Nx (`npm run lint`).
- **UI styling:** theme tokens only in `libs/web/ui/src/styles/globals.css`, zero raw hex colors, zero per-component `.css` files (`style-guard.test.ts`), `min-h-11` (44px) touch targets, `text-base` (16px) inputs, use `Modal`/`Sheet` wrappers (never native `window.confirm()` or raw Radix `Dialog`/`Drawer`).
- **Test hooks:** keep existing `fsl-*` class names and `data-testid` attributes on the same elements.
- **Languages:** Vietnamese first (`libs/web/i18n/src/vi.ts`), English second (`libs/web/i18n/src/en.ts`); mark new Vietnamese copy lines with `// REVIEW`.
- **Platforms:** works on web browsers (Chrome/Safari), Zalo in-app browser, and Zalo Mini App (`apps/zalo`).
- **Git commits:** do not run `git commit` unless the user explicitly asks.

## Review Focus

1. **Failed claim on a contested name when user already has an earlier pending claim:** `POST /trips/:id/membership` returning `409 ALREADY_CLAIMED` must leave BOTH the user's prior pending claim AND `device_participants` untouched (pinned in Task 3).
2. **Zalo Mini App returning user (`existing`) on a second phone:** silent `zaloHandshake` (`consent: false`) must NOT write `device_consents` (so `ConsentSheet` shows once on the second phone), while explicit *"Continue with Zalo"* (`consent: true`) MUST upsert `device_consents` for `c.get('deviceHash')` (pinned in Task 2).
3. **`ConsentSheet` navigation to `/privacy` and back:** sheet hides on `/privacy` so the user can read the notice, and immediately reappears when navigating back until they agree (pinned in Task 5 & Task 8).
4. **Keyboard navigation on `WhoAreYou` when search filters the list:** arrow keys cycle only across visible guest radios and never throw when 0 guest radios match (pinned in Task 7).
5. **Already-member returning from OAuth on `/j/:token/who?next=...`:** preserves `/t/:tripId/owe` when `?next=/j/:token/owe`, and lands on `/t/:tripId` when `?next=/j/:token` (pinned in Task 7 & Task 8).

---

## File Structure

- **Shared core types (`@cc/core`):**
  - Modify: `libs/shared/core/src/api-types.ts` — add `deviceConsented?: boolean` to `MeResponse`, `tripTheme?: ThemeId | null` to `PickerView`.
- **Database & API (`@cc/api-db`, `@cc/api-auth`, `@cc/api`):**
  - Create: `apps/api/migrations/0047_device_consents.sql` — `device_consents` table.
  - Modify: `libs/api/db/src/schema.ts` — export `deviceConsents`.
  - Modify: `apps/api/test/setup.ts` — include `device_consents` in FK-first cleanup set.
  - Modify: `libs/api/auth/src/me.ts`, `apps/api/src/auth/routes.ts`, `apps/api/src/auth/zaloMiniRoutes.ts` — per-device consent read/write.
  - Modify: `apps/api/src/participants/routes.ts`, `apps/api/src/access/routes.ts` — guest-only `check-name`, atomic `POST /membership` pick+claim, link/picker group theme.
- **Web UI, i18n & Screens (`@cc/web-ui`, `@cc/web-i18n`, `@cc/web-screens`):**
  - Modify: `libs/web/ui/src/components/ui/button.tsx`, `dialog.tsx`, `drawer.tsx` — narrowed transitions and `motion-reduce` guards.
  - Modify: `libs/web/i18n/src/vi.ts`, `en.ts` — updated `who.guestLine` and new keys (`who.hasAccountOnly`, `guest.claimRequested`, `owe.viewingAs`, `owe.switch`, `share.copyFailed`, `share.regenerateTitle`).
  - Modify: `libs/web/screens/src/components/PayDetails.tsx` — Rice Paper contrast fix.
  - Modify: `libs/web/screens/src/components/ConsentSheet.tsx`, `libs/web/screens/src/App.tsx`, `Home.tsx`, `Groups.tsx`, `MyTrips.tsx`, `CreateTrip.tsx` — global per-device consent sheet.
  - Modify: `libs/web/screens/src/lib/groupTheme.tsx`, `libs/web/screens/src/screens/Join.tsx` — theme persistence across `/who` reload/OAuth.
  - Modify: `libs/web/screens/src/components/InviteSheet.tsx` — `Modal` confirm, clipboard failure feedback, timer cleanup.
  - Modify: `libs/web/screens/src/components/GuestGate.tsx`, `SignInSheet.tsx`, `SignInButtons.tsx`, `OweScreen.tsx`, `PayScreen.tsx`, `ExpensePay.tsx` — filtered cache subscription, archived exemption, Option A guest strip, claimed-name banner, `PayScreen` guest `LanguageButton` & footer removal, `ZaloSignIn` `onDone`.
  - Modify: `libs/web/screens/src/screens/WhoAreYou.tsx` — direct claim on guest pick, atomic claim call, non-interactive signed-in member rows, ARIA radiogroup separation + roving tabindex/arrow keys, sign-in/post-join redirects, gender scroll + search placeholder + padding cleanup.
- **E2E (`e2e/`):**
  - Create: `e2e/join-group-link.spec.ts` — comprehensive 375px Playwright test suite.

---

### Task 1: Shared Core Types & `device_consents` D1 Migration

**Files:**
- Modify: `libs/shared/core/src/api-types.ts:208-221,581-590`
- Create: `apps/api/migrations/0047_device_consents.sql`
- Modify: `libs/api/db/src/schema.ts:170-176`
- Modify: `apps/api/test/setup.ts:12`
- Test: `apps/api/test/schema-device-consents.test.ts`

**Interfaces:**
- Produces:
  - `MeResponse.deviceConsented?: boolean` in `@cc/core`
  - `PickerView.tripTheme?: ThemeId | null` in `@cc/core`
  - `deviceConsents` Drizzle table (`deviceHash`, `userId`, `consentedAt`, composite PK `(deviceHash, userId)`) in `@cc/api-db/schema`

- [ ] **Step 1: Write the failing schema test**

Create `apps/api/test/schema-device-consents.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import { deviceConsents } from '@cc/api-db/schema';
import { eq } from 'drizzle-orm';

describe('0047_device_consents migration', () => {
  it('stores per-(device_hash, user_id) consent rows and enforces composite primary key', async () => {
    await env.DB.prepare(
      "INSERT INTO users (id, google_sub, name, created_at) VALUES ('u-1', 'g-1', 'Minh', '2026-12-07T00:00:00.000Z')",
    ).run();
    const db = getDb(env);
    await db.insert(deviceConsents).values({
      deviceHash: 'dev-a',
      userId: 'u-1',
      consentedAt: '2026-12-07T00:00:00.000Z',
    });
    await db
      .insert(deviceConsents)
      .values({ deviceHash: 'dev-a', userId: 'u-1', consentedAt: '2026-12-07T01:00:00.000Z' })
      .onConflictDoUpdate({
        target: [deviceConsents.deviceHash, deviceConsents.userId],
        set: { consentedAt: '2026-12-07T01:00:00.000Z' },
      });
    const rows = await db.select().from(deviceConsents).where(eq(deviceConsents.userId, 'u-1'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.consentedAt).toBe('2026-12-07T01:00:00.000Z');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/schema-device-consents.test.ts` (cwd: `apps/api`)
Expected: FAIL (`deviceConsents` not exported / table `device_consents` missing).

- [ ] **Step 3: Add migration, Drizzle schema, cleanup entry, and core types**

1. Create `apps/api/migrations/0047_device_consents.sql`:
```sql
-- Per-device privacy consent tracking so consent displays once per new account or unconsented device (#181).
CREATE TABLE `device_consents` (
  `device_hash` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `consented_at` text NOT NULL,
  PRIMARY KEY (`device_hash`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `device_consents_user_idx` ON `device_consents` (`user_id`);
```
2. In `libs/api/db/src/schema.ts` (right after `devices`), add `export const deviceConsents = sqliteTable('device_consents', { deviceHash: text('device_hash').notNull(), userId: text('user_id').notNull(), consentedAt: text('consented_at').notNull() }, (t) => [primaryKey({ columns: [t.deviceHash, t.userId] }), index('device_consents_user_idx').on(t.userId)])`.
3. In `apps/api/test/setup.ts:12`, add `'device_consents'` to the `deleteFirst` `Set`.
4. In `libs/shared/core/src/api-types.ts`:
   - Add `deviceConsented?: boolean;` to `MeResponse`.
   - Add `tripTheme?: ThemeId | null;` to `PickerView`.

- [ ] **Step 4: Run test and typecheck to verify pass**

Run: `npx vitest run test/schema-device-consents.test.ts` (cwd: `apps/api`) and `npm run typecheck` (cwd: repo root)
Expected: PASS.

---

### Task 2: API — Per-Device Consent (`GET /api/me`, `POST /api/me/consent`, `POST /api/auth/zalo-mini`)

**Files:**
- Modify: `libs/api/auth/src/me.ts:49-66,367-378`
- Modify: `apps/api/src/auth/routes.ts:324-327,428-438`
- Modify: `apps/api/src/auth/zaloMiniRoutes.ts:108-140`
- Test: `apps/api/test/device-consent.test.ts`, `apps/api/test/zalo-mini.test.ts`

**Interfaces:**
- Consumes: `deviceConsents` (`@cc/api-db/schema`), `MeResponse.deviceConsented` (`@cc/core`).
- Produces:
  - `buildMeResponse(db: Db, env: Env, user: UserRow | null, deviceHash?: string): Promise<MeResponse>` — returns `deviceConsented: boolean` when `user` is signed in and `deviceHash` is provided.
  - `POST /api/me/consent` — sets `users.consentAt` (only when null, or updates to `now`) and upserts `(deviceHash, user.id, now)` into `device_consents` in one batch.
  - `POST /api/auth/zalo-mini` — when `body.consent === true` (for BOTH `existing` and newly created accounts), sets `users.consentAt` if null and upserts `(c.get('deviceHash'), userId, now)` into `device_consents`; when `body.consent === false` (`zaloHandshake`), does NOT upsert `device_consents`.

- [ ] **Step 1: Write failing API tests for per-device consent & Zalo Mini App**

Create `apps/api/test/device-consent.test.ts` asserting:
1. Brand-new user on device A: `GET /api/me` returns `user.consentAt === null` and `deviceConsented === false`.
2. After `POST /api/me/consent` on device A: `GET /api/me` on device A returns `user.consentAt !== null` and `deviceConsented === true`.
3. Same user on device B (different `did` cookie): `GET /api/me` returns `user.consentAt !== null` and `deviceConsented === false`; after `POST /api/me/consent` on device B, returns `deviceConsented === true`.
4. After `POST /api/auth/logout` and logging back in on device A: `deviceConsented` is still `true` for user 1, while a different user 2 signing in on device A sees `deviceConsented === false`.

In `apps/api/test/zalo-mini.test.ts`, add two tests (Review Focus #2):
1. Returning `existing` Zalo user doing silent handshake (`{ accessToken: 'tok' }`, `consent` omitted) on a new phone (`X-Device-Restore: 'phone-new'`): `GET /api/me` with that bearer + `X-Device-Restore: 'phone-new'` returns `deviceConsented === false`.
2. Explicit tap (`{ accessToken: 'tok', consent: true, profile: { name: 'Minh', avatar: null } }`) on BOTH a new user AND an `existing` user with `X-Device-Restore: 'phone-new'`: `GET /api/me` with that bearer + `X-Device-Restore: 'phone-new'` returns `deviceConsented === true`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run test/device-consent.test.ts test/zalo-mini.test.ts` (cwd: `apps/api`)
Expected: FAIL (`deviceConsented` undefined).

- [ ] **Step 3: Implement per-device consent in `me.ts`, `auth/routes.ts`, and `zaloMiniRoutes.ts`**

1. In `libs/api/auth/src/me.ts`: add optional 4th param `deviceHash?: string` to `buildMeResponse`. When `user` is non-null and `deviceHash` is provided, query `deviceConsents` for `(deviceHash, user.id)` in the existing `Promise.all` and include `deviceConsented: Boolean(consentRow)` on the returned `MeResponse`.
2. In `apps/api/src/auth/routes.ts`:
   - Line 326 (`GET /me`): pass `c.get('deviceHash')` to `buildMeResponse(getDb(c.env), c.env, user, c.get('deviceHash'))`.
   - Lines 428-438 (`POST /me/consent`): batch `db.update(users).set({ consentAt: now }).where(and(eq(users.id, user.id), isNull(users.consentAt)))` (or update `consentAt`) and `db.insert(deviceConsents).values({ deviceHash: c.get('deviceHash'), userId: user.id, consentedAt: now }).onConflictDoUpdate({ target: [deviceConsents.deviceHash, deviceConsents.userId], set: { consentedAt: now } })`. Keep `POST /auth/logout` NOT deleting `device_consents`.
3. In `apps/api/src/auth/zaloMiniRoutes.ts`:
   - Inside `if (existing)` (lines 108-112): if `body.consent` is `true`, batch setting `users.consentAt` (where `isNull(users.consentAt)`) and upserting `(c.get('deviceHash'), existing.id, now)` into `deviceConsents` before returning `signed_in`. When `!body.consent`, leave `device_consents` untouched.
   - In the new-user `body.consent === true` path (lines 131-136): alongside setting `users.consentAt`, upsert `(c.get('deviceHash'), userId, now)` into `deviceConsents`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run test/device-consent.test.ts test/zalo-mini.test.ts` (cwd: `apps/api`)
Expected: PASS.

---

### Task 3: API — Guest-Only `check-name`, Atomic `POST /membership` Pick+Claim, and Link/Picker Theme

**Files:**
- Modify: `apps/api/src/participants/routes.ts:280-320,463-486,913-1074`
- Modify: `apps/api/src/access/routes.ts:11-31`
- Test: `apps/api/test/participants.test.ts`, `apps/api/test/membership-dedup.test.ts`, `apps/api/test/themes.test.ts`

**Interfaces:**
- Consumes: `PickerView.tripTheme` (`@cc/core`), `isThemeId` (`@cc/core`).
- Produces:
  - `GET /api/links/:token` response adds `theme: ThemeId | null`.
  - `GET /api/trips/:id/people/picker` response (`PickerView`) adds `tripTheme: ThemeId | null`.
  - `POST /api/trips/:id/people/check-name` returns matches only where `participants.userId IS NULL`.
  - `POST /api/trips/:id/membership` accepts any unlinked `target` when `actor.kind === 'guest'` (no prior `POST /people/pick` required), atomically upserting `device_participants` (and tying `zaloSub` if any) ONLY when claim succeeds (`201` or idempotent `200`), never on `409`.

- [ ] **Step 1: Write failing API tests**

1. In `apps/api/test/participants.test.ts`:
   - `check-name ignores existing members (userId IS NOT NULL)` (1D): `POST /people/check-name` with `{ name: 'Minh' }` returns `{ matches: [] }` while `{ name: 'Binh' }` still returns `PID.B`.
   - `POST /membership atomically sets device_participants without a prior pick` (2A): signed-in guest with fresh unpicked device (`guestHeaders()` with no `pid`) posts `{ participantId: PID.A }` → `201`, and `GET /api/trips/${T.tripId}` for that device returns `me: { kind: 'guest', participantId: PID.A, hasPendingMembershipRequest: true }`.
2. In `apps/api/test/membership-dedup.test.ts` (Review Focus #1):
   - `409 ALREADY_CLAIMED does not overwrite device_participants` (2D): user2 with unpicked device (or picked on `PID.C`) attempts `POST /membership` for `PID.A` already claimed by user1 → `409 ALREADY_CLAIMED`, and `device_participants` for user2 is still `null` (or still `PID.C`), AND any prior pending claim by user2 remains `pending`.
3. In `apps/api/test/themes.test.ts`:
   - `GET /api/links/:token` returns `theme: 'pink'` for a pink-themed group (and `null` when unset).
   - `GET /api/trips/:id/people/picker` returns `tripTheme: 'pink'` for a pink-themed group (and `null` when unset).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run test/participants.test.ts test/membership-dedup.test.ts test/themes.test.ts` (cwd: `apps/api`)
Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement API changes**

1. `apps/api/src/participants/routes.ts`:
   - `GET /trips/:id/people/picker`: add `tripTheme: isThemeId(actor.trip.theme) ? actor.trip.theme : null` to `view`.
   - `POST /trips/:id/people/check-name`: add `isNull(participants.userId)` to the `.where(and(...))` filter.
   - `POST /trips/:id/membership`:
     - Line 942: remove `actor.participantId !== target.id` so the guard is `if (!target || actor.kind !== 'guest' || target.userId !== null) { throw new ApiError('FORBIDDEN', 403); }`.
     - Create helper `bindDevicePick(db, actor.deviceHash, tripId, participantId)` that upserts `deviceParticipants` and conditionally ties `zaloSub` via `deviceZaloSub` (same logic as `/people/pick`).
     - Call `bindDevicePick` ONLY after the claim succeeds: (a) on idempotent `existingOnPerson.userId === user.id` (`200`), (b) on idempotent race `existing?.userId === user.id` (`200`), and (c) after `inserted > 0` (`201`, inside or immediately before `commitTripWrite`, using `actorParticipantId: participantId` on the activity row). Never call `bindDevicePick` when throwing `409 ALREADY_CLAIMED`, `409 PROPOSAL_PENDING`, `409 ALREADY_HAVE_PENDING_CLAIM`, or `409 ALREADY_HANDLED`.
2. `apps/api/src/access/routes.ts`:
   - Include `theme: isThemeId(trip.theme) ? trip.theme : null` in `GET /links/:token` JSON response.

- [ ] **Step 4: Run API test suites to verify pass**

Run: `npx vitest run test/participants.test.ts test/membership-dedup.test.ts test/claim-race.test.ts test/claim-pending.test.ts test/themes.test.ts test/guarded-routes-people.test.ts` (cwd: `apps/api`)
Expected: PASS (all existing + new tests green).

---

### Task 4: UI Primitives (`Button`, `Dialog`, `Drawer`), `PayDetails` Contrast, & i18n Copy

**Files:**
- Modify: `libs/web/ui/src/components/ui/button.tsx:7`
- Modify: `libs/web/ui/src/components/ui/dialog.tsx:40,62`
- Modify: `libs/web/ui/src/components/ui/drawer.tsx:37`
- Modify: `libs/web/screens/src/components/PayDetails.tsx:124`
- Modify: `libs/web/i18n/src/vi.ts`
- Modify: `libs/web/i18n/src/en.ts`
- Test: `libs/web/ui/src/components/__tests__/motion-and-button.test.tsx` (or existing UI test), `libs/web/screens/src/screens/__tests__/pay.test.tsx`

**Interfaces:**
- Produces (new/updated i18n keys in `@cc/web-i18n`):
  - `who.guestLine` (updated vi + en: guest sees/pays what they owe; log in to see the group)
  - `who.hasAccountOnly`: vi `'Đã có tài khoản' // REVIEW`, en `'Has an account'`
  - `guest.claimRequested`: vi `'Bạn đã xin nhận tên {name}. Một thành viên sẽ duyệt yêu cầu này.' // REVIEW`, en `'You asked to claim {name}. A member will approve it.'`
  - `owe.viewingAs`: vi `'Đang xem: {name}' // REVIEW`, en `'Viewing as {name}'`
  - `owe.switch`: vi `'Đổi người' // REVIEW`, en `'Switch'`
  - `share.copyFailed`: vi `'Không sao chép được — hãy chọn link ở trên để sao chép.' // REVIEW`, en `"Couldn't copy — select the link above to copy it."`
  - `share.regenerateTitle`: vi `'Tạo link mới?' // REVIEW`, en `'Make a new link?'`

- [ ] **Step 1: Write failing tests for `PayDetails` contrast and `Button` motion classes**

1. In `libs/web/screens/src/screens/__tests__/pay.test.tsx` (inside existing `'shows the amount, the VietQR code...'` or a dedicated test): assert `.fsl-pay__scan-hint` has class `text-muted-foreground` and does NOT have `text-subtle-foreground`.
2. Create `libs/web/ui/src/components/__tests__/motion-and-button.test.tsx`: assert `buttonVariants()` does NOT contain `transition-all`, contains `motion-reduce:transition-none` and `motion-reduce:active:translate-y-0`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/components/__tests__/motion-and-button.test.tsx` (cwd: `libs/web/ui`) and `npx vitest run src/screens/__tests__/pay.test.tsx` (cwd: `libs/web/screens`)
Expected: FAIL.

- [ ] **Step 3: Apply UI primitive, `PayDetails`, and i18n updates**

1. `libs/web/ui/src/components/ui/button.tsx:7`: replace `transition-all` with `transition-[color,background-color,border-color,transform,opacity] motion-reduce:transition-none motion-reduce:active:translate-y-0`.
2. `libs/web/ui/src/components/ui/dialog.tsx:40,62` and `libs/web/ui/src/components/ui/drawer.tsx:37`: add `motion-reduce:animate-none` on `DialogOverlay`, `DialogContent`, and `DrawerOverlay`.
3. `libs/web/screens/src/components/PayDetails.tsx:124`: change `text-subtle-foreground` to `text-muted-foreground`.
4. `libs/web/i18n/src/vi.ts` & `en.ts`:
   - Update `who.guestLine`:
     - `vi.ts`: `'Bạn đang xem với tư cách khách (chỉ xem và trả khoản nợ của bạn). Đăng nhập để xem cả nhóm.' // REVIEW`
     - `en.ts`: `'Viewing as a guest: you can see and pay what you owe. Log in to see the group.'`
   - Add the 6 new keys listed in Interfaces above (both `vi.ts` with `// REVIEW` and `en.ts`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -w @cc/web-ui`, `npx vitest run src/screens/__tests__/pay.test.tsx src/test/style-guard.test.ts` (cwd: `libs/web/screens`), and `npm run typecheck`
Expected: PASS.

---

### Task 5: Global `ConsentSheet`, Group Theme on `/who` (`Join` & `GroupThemeScope`), & `InviteSheet` Modal/Clipboard

**Files:**
- Modify: `libs/web/screens/src/components/ConsentSheet.tsx`
- Modify: `libs/web/screens/src/App.tsx`
- Modify: `libs/web/screens/src/screens/Home.tsx`, `Groups.tsx`, `MyTrips.tsx`, `CreateTrip.tsx` (remove duplicate `<ConsentSheet />`)
- Modify: `libs/web/screens/src/lib/groupTheme.tsx`
- Modify: `libs/web/screens/src/screens/Join.tsx`
- Modify: `libs/web/screens/src/components/InviteSheet.tsx`
- Test: `libs/web/screens/src/components/__tests__/consent-sheet.test.tsx`, `libs/web/screens/src/components/__tests__/invite-sheet.test.tsx`, `libs/web/screens/src/screens/__tests__/join.test.tsx`

**Interfaces:**
- Consumes: `MeResponse.deviceConsented` (`@cc/core`), `PickerView.tripTheme` (`@cc/core`), `GET /api/links/:token` `theme`, `Modal` (`@cc/web-ui/components/Modal`), i18n keys `share.copyFailed`, `share.regenerateTitle`.
- Produces:
  - `ConsentSheet` mounted globally in `App.tsx`, opening when `Boolean(user && (user.consentAt === null || meQuery.data?.deviceConsented === false))` and hidden when `useLocation().pathname === '/privacy'`.
  - `GroupThemeScope({ fallbackTheme, children }: { fallbackTheme?: ThemeId | null; children: ReactNode })` reading `['trip', tripId]`, falling back to `['picker', tripId]` `tripTheme`, then `fallbackTheme`.

- [ ] **Step 1: Write failing tests**

1. Create `libs/web/screens/src/components/__tests__/consent-sheet.test.tsx` (Review Focus #3):
   - Opens on `/j/tok-1/who` when `user.consentAt === null`.
   - Opens on `/t/t-1` when `user.consentAt !== null` and `deviceConsented === false`.
   - Does NOT open when `user.consentAt !== null` and `deviceConsented` is `true` or omitted.
   - Navigating to `/privacy` hides `ConsentSheet`; navigating back to `/t/t-1` shows it again until accepted.
2. Create `libs/web/screens/src/components/__tests__/invite-sheet.test.tsx`:
   - Clicking `"Make a new link"` opens a `Modal` dialog (`role="dialog"`, `Make a new link?`) instead of calling `window.confirm`; confirming calls `POST /api/trips/:id/links/regenerate`, canceling closes without API call.
   - When `navigator.clipboard.writeText` rejects, displays `share.copyFailed` feedback.
3. In `libs/web/screens/src/screens/__tests__/join.test.tsx`:
   - Direct visit to `/j/gtok-1/who` when `GET /api/links/gtok-1` returns `{ tripId: 't-1', tripName: 'x', access: 'group', theme: 'pink' }` (and `['trip', 't-1']` is NOT in cache) sets `document.documentElement.getAttribute('data-theme') === 'pink'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/components/__tests__/consent-sheet.test.tsx src/components/__tests__/invite-sheet.test.tsx src/screens/__tests__/join.test.tsx` (cwd: `libs/web/screens`)
Expected: FAIL.

- [ ] **Step 3: Implement `ConsentSheet`, `GroupThemeScope`, `Join`, and `InviteSheet`**

1. `libs/web/screens/src/components/ConsentSheet.tsx`: read `useLocation()`; return `null` if `pathname === '/privacy'`; compute `needsConsent = Boolean(user && (user.consentAt === null || meQuery.data?.deviceConsented === false))`.
2. `libs/web/screens/src/App.tsx`: render `<ConsentSheet />` alongside `<AuthNotice />` / `<ThemeController />`; remove `<ConsentSheet />` imports/JSX from `Home.tsx`, `Groups.tsx`, `MyTrips.tsx`, `CreateTrip.tsx`.
3. `libs/web/screens/src/lib/groupTheme.tsx` & `Join.tsx`:
   - Add `theme?: ThemeId | null` to `LinkResponse` in `Join.tsx` and pass `fallbackTheme={isThemeId(data.theme) ? data.theme : null}` to `<GroupThemeScope>`.
   - In `GroupThemeScope`, check `['trip', tripId]` first; if undefined, check cached `['picker', tripId]` (`PickerView.tripTheme`); if still undefined, use `fallbackTheme`.
4. `libs/web/screens/src/components/InviteSheet.tsx`:
   - Track copy timeout in a `useRef<ReturnType<typeof setTimeout> | null>(null)` and clear in a `useEffect` unmount cleanup; set `copyFailed` state on clipboard rejection and render a muted/alert hint (`t('share.copyFailed')`).
   - Replace `window.confirm(t('share.regenerateConfirm'))` with state `confirmOpen` and `<Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title={t('share.regenerateTitle')}>` containing `t('share.regenerateConfirm')`, a `danger` confirm button, and a `secondary`/`ghost` cancel button.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/components/__tests__/consent-sheet.test.tsx src/components/__tests__/invite-sheet.test.tsx src/components/__tests__/bank-first-invite.test.tsx src/screens/__tests__/join.test.tsx` (cwd: `libs/web/screens`)
Expected: PASS.

---

### Task 6: `GuestGate`, `SignInSheet` / `SignInButtons`, `OweScreen`, & `PayScreen` Fixes

**Files:**
- Modify: `libs/web/screens/src/components/GuestGate.tsx`
- Modify: `libs/web/screens/src/components/SignInSheet.tsx`
- Modify: `libs/web/screens/src/components/SignInButtons.tsx`
- Modify: `libs/web/screens/src/screens/OweScreen.tsx`
- Modify: `libs/web/screens/src/screens/PayScreen.tsx`
- Modify: `libs/web/screens/src/screens/ExpensePay.tsx:203,421`
- Test: `libs/web/screens/src/screens/__tests__/guest-pay-pages-only.test.tsx`, `owe-screen.test.tsx`, `pay.test.tsx`, `zmp-signin.test.tsx`, `back-navigation.test.tsx`

**Interfaces:**
- Consumes: i18n keys `guest.claimRequested`, `owe.viewingAs`, `owe.switch`; `Avatar`, `LanguageButton`.
- Produces:
  - `GuestSignIn({ pending, pendingName, className }: { pending?: boolean; pendingName?: string; className?: string })` — renders `t('guest.claimRequested', { name: pendingName })` when `pending && pendingName`, else `t('guest.memberRequested')`; `"Join the group"` `href` and `LogInRow` `returnTo` are `${href('/who')}?next=${encodeURIComponent(href())}`.
  - `SignInButtons` accepts optional `onDone?: () => void`, forwarding it to `<ZaloSignIn onDone={onDone} />`; `SignInSheet` passes `onDone={() => { onClose(); navigate(returnTo); }}`.

- [ ] **Step 1: Write failing tests**

1. In `libs/web/screens/src/screens/__tests__/guest-pay-pages-only.test.tsx`:
   - Signed-in guest `"Join the group"` link has `href="/j/gtok-1/who?next=%2Fj%2Fgtok-1"`.
   - Signed-out guest `"Log in"` sheet Google link has `returnTo` encoded `/j/gtok-1/who?next=%2Fj%2Fgtok-1`.
   - Pending claim banner names the claimed guest (`"You asked to claim Chi. A member will approve it."`).
   - Archived trip does NOT redirect `/j/gtok-1` back to `/j/gtok-1/owe` (no ping-pong loop).
2. In `libs/web/screens/src/screens/__tests__/owe-screen.test.tsx`:
   - Settled (`0₫`), waiting-only, and multi-debt guest views all render the compact guest identity strip with `"Viewing as Chi"` and a `Switch` link (`href="/j/gtok-1/who"`).
3. In `libs/web/screens/src/screens/__tests__/pay.test.tsx` and `back-navigation.test.tsx`:
   - Guest `PayScreen` renders `<LanguageButton />` in the header.
   - Guest `PayScreen` after `"I've paid"` renders `"Payment sent · ..."` and `"Paid by mistake?"`, and does **NOT** render `"Back to trip"` / `"Back to group"`. (Update existing unit tests in `pay.test.tsx:206,225` and `back-navigation.test.tsx:468` to pass a member view where `"Back to trip"` is asserted, plus add a guest test asserting no footer link.)
   - Update `guest-pay-pages-only.test.tsx:135` (`twoDebts` = Chi) to assert `"You asked to claim Chi. A member will approve it."`.
4. In `libs/web/screens/src/screens/__tests__/zmp-signin.test.tsx`:
   - `SignInSheet` in Zalo Mini App calls `onClose` and navigates to `returnTo` after `ZaloSignIn` succeeds.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/screens/__tests__/guest-pay-pages-only.test.tsx src/screens/__tests__/owe-screen.test.tsx src/screens/__tests__/pay.test.tsx src/screens/__tests__/zmp-signin.test.tsx` (cwd: `libs/web/screens`)
Expected: FAIL.

- [ ] **Step 3: Implement `GuestGate`, `SignInSheet`/`SignInButtons`, `OweScreen`, `PayScreen`, & `ExpensePay`**

1. `libs/web/screens/src/components/GuestGate.tsx`:
   - Filter & batch `queryClient.getQueryCache().subscribe` with `notifyManager.batchCalls` and `if (event.query.queryKey[0] === 'trip' && event.query.queryKey[1] === tripId)`.
   - Guard redirect with `if (view?.me.kind === 'guest' && !view.trip.archived && !guestMayOpen(rest))`.
   - Update `GuestSignIn` to accept `pendingName?: string`, render `pendingName ? t('guest.claimRequested', { name: pendingName }) : t('guest.memberRequested')`, and set `whoTarget = `${href('/who')}?next=${encodeURIComponent(href())}`` for both `"Join the group"` `href` and `LogInRow` `returnTo`.
2. `libs/web/screens/src/components/SignInButtons.tsx` & `SignInSheet.tsx`:
   - Add `onDone?: () => void` to `SignInButtonsProps`; pass `<ZaloSignIn onDone={onDone} />`.
   - In `SignInSheet`, use `useNavigate()` and pass `onDone={() => { onClose(); navigate(returnTo); }}` to `<SignInButtons />`.
3. `libs/web/screens/src/screens/OweScreen.tsx`:
   - When `guest && myName`, render a compact top strip in `.fsl-owe`: `div.fsl-owe__identity` (`flex items-center justify-between gap-3 rounded-xl bg-muted px-3.5 py-2`) with `<Avatar name={myName} avatarUrl={myPerson?.avatarUrl} size="sm" />`, `<span>{t('owe.viewingAs', { name: myName })}</span>`, and `<Link to={href('/who')} className="... inline-flex min-h-11 items-center font-semibold text-primary ...">{t('owe.switch')}</Link>`.
   - Pass `pendingName={myName}` to `<GuestSignIn />`.
4. `libs/web/screens/src/screens/PayScreen.tsx`:
   - Import `LanguageButton` and `nameOf`; pass `right={guest || viaLink ? <LanguageButton /> : undefined}` on error, loading, and loaded `<Screen>` renders.
   - In `if (card !== null && !restOpen)`: render the `"Back to trip"` `<Button>` only when `!guest`; still render the `"Paid by mistake?"` `<p>` hint when `card.kind === 'sent'` (and omit `<BottomBar>` when `footer` is empty).
   - Compute `myName = view.me.participantId ? nameOf(view, view.me.participantId) : undefined` and pass `pendingName={myName}` to both `<GuestSignIn />` instances.
5. `libs/web/screens/src/screens/ExpensePay.tsx`: pass `pendingName={name}` / `pendingName={v.row.name}` to `<GuestSignIn />`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/screens/__tests__/guest-pay-pages-only.test.tsx src/screens/__tests__/owe-screen.test.tsx src/screens/__tests__/pay.test.tsx src/screens/__tests__/zmp-signin.test.tsx src/screens/__tests__/expense-pay.test.tsx src/screens/__tests__/back-navigation.test.tsx` (cwd: `libs/web/screens`)
Expected: PASS.

---

### Task 7: `WhoAreYou` — Direct Claim, Blocked Member Rows, Redirects, ARIA Radiogroup, & Responsive Polish

**Files:**
- Modify: `libs/web/screens/src/screens/WhoAreYou.tsx`
- Test: `libs/web/screens/src/screens/__tests__/who-join.test.tsx`, `who-claim-route.test.tsx`, `who-join-route.test.tsx`, `who-bill-link.test.tsx`, `who-expense.test.tsx`, `join.test.tsx`, `sign-in.test.tsx`

**Interfaces:**
- Consumes: atomic `POST /api/trips/:id/membership` (Task 3), updated `who.guestLine` & `who.hasAccountOnly` (Task 4).
- Produces:
  - Direct guest pick while `account !== null && !isExpenseMode` sends `POST /membership` atomically (with `PROPOSAL_PENDING` fallback calling `acceptProposal` then `POST /people/pick`).
  - Member rows sit outside `role="radiogroup"`: interactive sign-in `<a>` when `!signedIn`, non-interactive `<div aria-disabled="true">` showing `who.hasAccountOnly` when `signedIn`.
  - Both radio groups implement roving `tabIndex` and Arrow key navigation.
  - `LogInRow` passes `returnTo={`${href('/who')}?next=${encodeURIComponent(target)}`}`.
  - `join()` navigates to `target` only for `/expenses/:eid/pay`, otherwise `base`.

- [ ] **Step 1: Write failing unit tests for `WhoAreYou`**

Update/add tests across `who-join.test.tsx`, `who-claim-route.test.tsx`, `who-join-route.test.tsx`, `join.test.tsx`:
1. **2A direct claim:** signed-in non-member selects an unlinked guest row (both auto-matched `Bình` and non-matching nickname `Chi`) and clicks `"Continue as ..."` → calls `POST /api/trips/t-1/membership` directly (no pre-pick `POST /people/pick`), lands on `/j/tok-1/owe` showing `"You asked to claim Chi. A member will approve it."`.
2. **2E blocked member rows:** when signed in (`me.user` set), member row `Minh` renders outside `role="radiogroup"` with text `"Has an account"` (NOT a link/button, clicking does NOT open `SignInSheet`). When signed out, `Minh` is an interactive link outside `role="radiogroup"` with `"Has an account · tap to sign in"`.
3. **ARIA arrow-key navigation (Review Focus #4):** pressing `ArrowDown` / `ArrowUp` inside the guest `role="radiogroup"` moves selection and focus across visible radios (including when filtered by search, and does not throw when 0 guest radios match); `ArrowRight` / `ArrowLeft` switches `Nam`/`Nữ` inside `"You play as"`.
4. **4A-ii & `join()` redirect (Review Focus #5):**
   - `LogInRow` Google link `href` encodes `returnTo=/j/gtok-1/who?next=%2Fj%2Fgtok-1` (or preserving `?next=`).
   - `join()` when opened at `/j/gtok-1/who?next=%2Fj%2Fgtok-1%2Fowe` navigates to `/j/gtok-1` (not `/j/gtok-1/owe`); when opened at `/j/gtok-1/who?expense=e-1&next=%2Fj%2Fgtok-1%2Fexpenses%2Fe-1%2Fpay` still navigates to `/j/gtok-1/expenses/e-1/pay`.
   - Already-member auto-redirect at `/j/gtok-1/who?next=%2Fj%2Fgtok-1%2Fowe` navigates to `/j/gtok-1/owe`; at `/j/gtok-1/who?next=%2Fj%2Fgtok-1` navigates to `/j/gtok-1`.
5. **Audit P1/P2/P3:** `who.guestLine` asserts new copy; search `<Input>` has `placeholder="Search names"`; `"Not on the list? Join as ..."` has `aria-expanded="false"` → `"true"` when gender picker opens; `.fsl-who` does not carry `max-lg:pb-24`.
6. Update existing mocks/assertions in `who-join.test.tsx`, `who-claim-route.test.tsx` (`"You asked to claim Bình. A member will approve it."`), `who-join-route.test.tsx`, `who-bill-link.test.tsx`, `join.test.tsx`, and `sign-in.test.tsx` (`109, 123`) where atomic `POST /membership` removes the separate pre-pick `POST /people/pick` call, pending banner names the person, and `who.guestLine` text changed.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/screens/__tests__/who-join.test.tsx src/screens/__tests__/who-claim-route.test.tsx src/screens/__tests__/who-join-route.test.tsx src/screens/__tests__/who-bill-link.test.tsx src/screens/__tests__/join.test.tsx src/screens/__tests__/sign-in.test.tsx` (cwd: `libs/web/screens`)
Expected: FAIL.

- [ ] **Step 3: Implement `WhoAreYou.tsx` updates**

1. **Atomic claim & direct pick (`2A`, `4B-ii`):**
   - In `handlePickPerson(participantId: string, claim = false)`:
     - When `claim` is `true`: call `claimMembership(participantId)` directly (NO prior `POST /people/pick`). Inside `claimMembership`, if `PROPOSAL_PENDING` triggers `const res = await acceptProposal(proposalId, queryClient)`, follow up with `await apiSend('/api/trips/' + tripId + '/people/pick', 'POST', { participantId }, tripId)` ONLY when `res.status === 'waiting'` so the device displays the guest while waiting on admin approval (and never 403s when `'approved'`).
     - When `claim` is `false`: call `POST /people/pick` as before.
   - In the primary bottom-bar button `onClick`: pass `claim = Boolean(account) && !isExpenseMode` to `handlePickPerson(chosen.id, Boolean(account) && !isExpenseMode)`.
2. **Member rows separated from `role="radiogroup"` (`2E` + ARIA):**
   - Split `visible` into `selectablePeople` (guests, plus 2+-slot members in expense mode) and `memberPeople` (`person.isMember && (!isExpenseMode || !hasMultipleSlots)`).
   - Render `rejoin` + `selectablePeople` inside `<div role="radiogroup" aria-label={t('who.title')} ...>`.
   - Render `memberPeople` in a separate sibling grouped container (no `role="radiogroup"`):
     - If `signedIn`: render non-interactive `<div key={person.id} aria-disabled="true" className="fsl-who__row fsl-who__row--member fsl-who__row--disabled flex items-center gap-3 px-4 py-3 min-h-11 w-full text-left text-muted-foreground bg-card opacity-75 cursor-default">` with `t('who.hasAccountOnly')`.
     - If `!signedIn`: render existing interactive `<a>` sign-in / `ClaimSheet` link with `t('who.hasAccount')`.
3. **Roving `tabIndex` + arrow-key navigation:**
   - Maintain a `radioRefs` map/array for the selectable radio IDs (`[...(rejoin ? [REJOIN] : []), ...selectablePeople.map(p => p.id)]`). Active tabbable ID is `selectedId` if present in the visible list, else the first visible radio ID.
   - Handle `ArrowDown`/`ArrowRight` (next, wrapping) and `ArrowUp`/`ArrowLeft` (prev, wrapping) by calling `e.preventDefault()`, `selectRadio(nextId)`, and `radioRefs.current.get(nextId)?.focus()`.
   - Apply the same roving `tabIndex` + `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` handling to the `M`/`F` buttons in the `"You play as"` `role="radiogroup"`.
4. **Redirects (`4A-ii`, `4B-iii`):**
   - `LogInRow` passes `returnTo={`${href('/who')}?next=${encodeURIComponent(target)}`}` (keep signed-out member rows using `returnTo={target}` since signing in as that member opens the group directly).
   - In `join()`: compute `const isBillNext = /\/expenses\/[^/]+\/pay$/.test(target.split('?')[0] ?? ''); navigate(isBillNext ? target : base, { replace: true });`.
   - Keep line 396 (`if (signedIn && account === null && myRow?.isMember) return <Navigate to={target} replace />;`).
5. **Responsive & polish:**
   - Add `placeholder={t('who.search')}` to the search `<Input>`.
   - Add `aria-expanded={account.needsGender ? joinStep === 'gender' : undefined}` to `.fsl-who__join`, attach a ref to `.fsl-who__join-gender`, and call `scrollIntoView({ block: 'nearest' })` in an effect when `joinStep === 'gender'`.
   - Remove `!!actionError && 'fsl-who--bar-error max-lg:pb-24'` from `.fsl-who`.

- [ ] **Step 4: Run all `WhoAreYou` & `Join` tests**

Run: `npx vitest run src/screens/__tests__/who-join.test.tsx src/screens/__tests__/who-claim-route.test.tsx src/screens/__tests__/who-join-route.test.tsx src/screens/__tests__/who-bill-link.test.tsx src/screens/__tests__/who-expense.test.tsx src/screens/__tests__/join.test.tsx src/screens/__tests__/sign-in.test.tsx` (cwd: `libs/web/screens`)
Expected: PASS.

---

### Task 8: Playwright E2E Test Suite (`e2e/join-group-link.spec.ts`) & Full Verification

**Files:**
- Create: `e2e/join-group-link.spec.ts`

**Interfaces:**
- Consumes: all API endpoints and screens from Tasks 1–7, `POST /api/test/login`, `POST /api/me/consent`, `playwright.config.ts` (375×812 Chrome against local `wrangler dev` on port 8788).

- [ ] **Step 1: Write `e2e/join-group-link.spec.ts` covering the full test matrix**

Create `e2e/join-group-link.spec.ts` with helpers (`englishContext`, `loginAndConsent`, `noSidewaysScroll`, `signInViaSheet(page, user)` which verifies `SignInSheet` Google link `href` matches `/api/auth/google/start?returnTo=...`, calls `POST /api/test/login`, and navigates to the decoded `returnTo`) covering:
1. **Share: Link nhóm (`0A–0C`)**: `InviteCard` on brand-new group, `People` → `Invite` → `InviteSheet` on active group, regenerating via custom `Modal` (asserting no `dialog` browser alert/confirm fires), and old link displaying `This link no longer works`.
2. **Signed-in user → Join as new member (`1A–1D`, `2E`)**:
   - Trip unique name (`1A`) → `/t/:tripId`.
   - Sport missing gender (`1B`) → `"You play as"` → `/t/:tripId`.
   - Guest look-alike (`1C`) → `"No, add me"` → `/t/:tripId`.
   - Existing member name match (`1D`) → joins directly without claim prompt or `403` → `/t/:tripId`.
   - Existing member row is non-interactive `"Has an account"` (`2E`).
3. **Signed-in user → Claim identity (`2A–2D`)**:
   - Direct pick of guest row — both auto-matched name AND non-matching nickname (`2A`) → lands on `/owe`/`/pay` with `"You asked to claim {name}. A member will approve it."` (no `"Join the group"`, survives reload).
   - `"Not on the list?"` → similar guest → `"Yes, I'm {name}"` (`2B`).
   - Admin approves claim (`2C`) → claimant reloads and opens `/t/:tripId`.
   - Admin rejects claim (`2C`) → claimant stays guest, pending banner disappears.
   - Contested claim (`2D`): second user claiming same guest sees error on `/who`; reloading `/j/:token` returns to `/who` (no stale device pick).
4. **Guest user → View payments (`3A–3E`)**:
   - Single debt (`3A`, `3B`): picks name → `/pay/:toId` with QR + `LanguageButton` → `"I've paid"` → waiting status card with NO `"Back to group"` / `"Back to trip"` button → reload `/pay/:toId` and revisit `/j/:token` show waiting status.
   - Multi-debt (`3C`): `/owe` with top `"Viewing as {name}"` + `"Switch"` strip and `Pay {name}` links.
   - Settled `0₫` (`3D`): `/owe` with top `"Viewing as {name}"` + `"Switch"` strip and `"You're all set"`.
   - Return visit remembers name; clicking `"Switch"` changes identity (`3E`).
5. **Guest user → Sign in (`4A`, `4B`)**:
   - On `/who` (`4A-i` fresh guest, `4A-ii` returning guest with prior pick): non-member returns to `/who` signed in; existing member lands on `/t/:tripId`.
   - On `/owe` / `/pay/:toId` (`4B-i`–`4B-iv`): existing member lands on `/t/:tripId`; non-member lands on `/who` with guest pre-selected → `"Continue as {name}"` sends claim + shows pending banner (`4B-ii`), OR `"Not on the list? Join as ..."` lands on `/t/:tripId` (`4B-iii`).
6. **Consent (`ConsentSheet`) & Group Theme**:
   - Brand-new user signing in via Link nhóm sees `ConsentSheet`, visits `/privacy` without sheet covering it, returns and accepts, and does not see it again on reload.
   - Same consented user signing in on a second browser context (new device) sees `ConsentSheet` once on that device, accepts, and does not see it again on reload.
   - Pink-themed group keeps `data-theme="pink"` on `/j/:token/who` across a hard reload.

- [ ] **Step 2: Run full verification suite**

Run in order:
1. `npm run lint`
2. `npm run typecheck`
3. `npm test`
4. `npm run build -w @cc/web; if ($LASTEXITCODE -eq 0) { npx playwright test e2e/join-group-link.spec.ts e2e/golden-path.spec.ts e2e/payment-share.spec.ts e2e/themes.spec.ts }`

Expected: All lint, typecheck, unit/API tests, and Playwright E2E tests PASS with zero errors.
