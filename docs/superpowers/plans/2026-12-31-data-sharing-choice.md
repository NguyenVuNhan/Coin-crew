# Data Sharing Choice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One account page with three switches, all off at first, that the server enforces for everything optional that leaves it.

**Architecture:** `@cc/api-util/outgoing` becomes the only place in the API that calls `fetch`. Optional receivers need a permit from `@cc/api-db/sharing`, which reads one row and accepts a yes only when it was given for the current text. The web has one sheet in `@cc/web-shared`, opened from the account menu and both capture screens.

**Tech Stack:** Cloudflare Workers, Hono, D1 with drizzle, vitest (`cloudflare:test` in `apps/api/test`, jsdom in the web libraries), React, TanStack Query, shadcn wrappers, Nx.

**Spec:** `docs/superpowers/specs/2026-12-31-data-sharing-choice-design.md`.

## Global Constraints

- A permission is a stored `yes` whose text version equals the current one. Everything else (no row, null, `no`, older or missing version, database error) means: make no call.
- Purposes, exactly: `messages`, `samples`, `bookingPictures`. Do not add one for bank messages, receipts or statements as pictures; those are never sent.
- Google counts as set up only with `GEMINI_API_KEY` **and** `GEMINI_PLAN` equal to `paid`.
- The email defaults, the masking rules and `otp.ts` stay unchanged.
- The migration only adds columns and an index. Hand-written SQL, next free number at build time, `--> statement-breakpoint` between statements, `libs/api/db/src/schema.ts` in step. Never run it against a remote database.
- At most 50 database calls and requests per scheduled run.
- Copy is taken word for word from the spec's Wording table. New Vietnamese lines end with `// REVIEW`.
- UI: read `DESIGN.md` and `libs/web/ui/COMPONENTS.md` first. Only existing components. Touch targets at least 44px. No raw colours.
- Run lint only through Nx. After a contract change run `npx nx run-many -t typecheck --skip-nx-cache`.
- Only the tasks that say so may change existing tests, and only the ones named.
- No secrets, no real bank messages or names in tests.
- Each commit ends with the attribution line the coordinator gives. No push.

## Order and side-by-side work

```
Task 1  →  Tasks 2, 3, 4, 5 side by side  →  Task 6 (needs 5)
                                              Task 7 (needs 5)
           all merged  →  Task 8
```

Tasks 2 to 5 share no file. Tasks 6 and 7 can also run side by side. Everything ships as **one pull request**: tasks 3 and 4 switch sharing off, and task 5 is the only way to switch it on again.

| Task | Size | Worker |
|---|---|---|
| 1 Contract, migration, permits, one way out | M | Codex Astra, medium (changes an existing test) |
| 2 Move the needed calls | S | Gemini Helium, high |
| 3 Messages, samples, routes, merge | M | Codex Astra, high (changes existing tests) |
| 4 Booking pictures on the server | S | Codex Astra, medium (changes existing tests) |
| 5 Sheet, account row, capture screens, inbox card | M | Gemini Neon, high |
| 6 Booking form asks first | S | Gemini Helium, high |
| 7 Privacy notice and feedback text | S | Gemini Helium, high |
| 8 Lint rule, old sheet out, e2e, docs, whole check | S | Codex Astra, medium (deletes an existing test) |

At most two Codex workers at once: start 3 and 4 with 2 and 5.

## Review Focus

1. An old app sends `yes` to the old route after this ships: it is saved but nothing is shared. (Task 3)
2. Someone taps two switches quickly, or saving fails: each switch ends on what the server stored. (Task 5)
3. A person said "no" on one of two accounts and then merges them, also when the account that stays has no row. (Task 3)
4. The question is closed, or permission is refused by the server, while a booking picture is attached: the picture and typed fields stay. (Task 6)
5. A sample waits, its owner says "no", then yes again: the old sample is gone and is not sent. (Task 3)

---

### Task 1: Contract, migration, permits, one way out

**Files:**
- Create: `libs/shared/core/src/sharing.ts`; modify `libs/shared/core/src/index.ts` (export it) and `libs/shared/core/src/api-types.ts` (`ApiErrorCode`, `TripView`)
- Create: `apps/api/migrations/<next>_sharing_choices.sql`; modify `libs/api/db/src/schema.ts` (`personalCaptureConsent`, `captureSamples`), `libs/api/db/src/env.ts`
- Create: `libs/api/util/src/outgoing.ts`, `libs/api/db/src/sharing.ts`
- Modify: `apps/api/test/personal-helpers.ts` (add a helper), `apps/api/test/schema-android-capture.test.ts` (only the column lists of the two tables)
- Test: `apps/api/test/sharing-permits.test.ts`, `apps/api/test/outgoing.test.ts`

**Interfaces, produced:**

```ts
// @cc/core
export type SharingPurpose = 'messages' | 'samples' | 'bookingPictures';
export type SharingAnswer = 'yes' | 'no' | null;
export const SHARING_PURPOSES: readonly SharingPurpose[];
/** Raise a number when the text of that switch changes in meaning: everyone is asked again. */
export const SHARING_TEXT_VERSION: Record<SharingPurpose, number>; // all 1
export interface SharingView {
  answers: Record<SharingPurpose, SharingAnswer>;
  /** The server has what it needs to use this purpose. */
  available: Record<SharingPurpose, boolean>;
  /** Purposes with an outdated yes that are available. */
  askAgain: SharingPurpose[];
}
export interface SharingChange { purpose: SharingPurpose; choice: 'yes' | 'no'; textVersion: number }
// ApiErrorCode gains 'SHARING_OFF'; TripView gains `aiBookingAsk?: boolean`

// @cc/api-util/outgoing
export type NeededReceiver = 'zaloToken' | 'zaloProfile' | 'zaloRelay' | 'email' | 'push' | 'feedbackSheet'
  | 'exchangeRates' | 'cloudflareUsage' | 'opsAlert';
export type OptionalReceiver = 'gemini' | 'groq' | 'samplesSheet';
export const OPTIONAL_USES: Record<OptionalReceiver, readonly SharingPurpose[]>;
// gemini: messages, bookingPictures · groq: messages · samplesSheet: samples
export interface SharingPermit { readonly userId: string; readonly purpose: SharingPurpose; readonly issuedAt: number }
export const PERMIT_MS = 60_000;
export function issuePermit(userId: string, purpose: SharingPurpose): SharingPermit; // only @cc/api-db/sharing calls it
export class SharingRefused extends Error {}
export function geminiReady(env: { GEMINI_API_KEY?: string; GEMINI_PLAN?: string }): boolean;
export function sendNeeded(receiver: NeededReceiver, url: string | URL, init?: RequestInit): Promise<Response>;
export function sendShared(
  receiver: OptionalReceiver, permits: readonly SharingPermit[],
  env: { GEMINI_API_KEY?: string; GEMINI_PLAN?: string }, url: string | URL, init?: RequestInit,
): Promise<Response>;

// @cc/api-db/sharing
export function effectiveAnswer(purpose: SharingPurpose, choice: string | null, version: number | null): SharingAnswer;
export interface StoredSharing { answers: Record<SharingPurpose, SharingAnswer>; outdated: SharingPurpose[] }
export function readSharing(db: Db, userId: string): Promise<StoredSharing>;            // 1 query
export function sharingPermit(db: Db, userId: string, purpose: SharingPurpose): Promise<SharingPermit | null>; // 1 query
export function sharingPermits(db: Db, userIds: string[], purpose: SharingPurpose): Promise<Map<string, SharingPermit>>; // 1 query, at most 50 ids

// apps/api/test/personal-helpers.ts
/** Writes current answers straight to the row. */
export function setSharing(userId: string, answers: Partial<Record<SharingPurpose, 'yes' | 'no'>>): Promise<void>;
```

**Columns added** to `personal_capture_consent`, in this order: `booking_pictures_choice` text with a yes/no check like `samples_choice`, `messages_text_version` integer, `samples_text_version` integer, `booking_pictures_text_version` integer, `samples_decided_at` text, `booking_pictures_decided_at` text. `choice` and `decided_at` belong to `messages`. To `capture_samples`: `owner_user_id` text, references `users(id)` on delete cascade, with index `capture_samples_owner_idx`. No `UPDATE` and no `DELETE` in the file.

- [ ] **Step 1: Write `sharing-permits.test.ts`**, inserting rows with SQL:

```ts
it.each([
  ['no row', null, null, null],
  ['no', 'no', null, 'no'],
  ['a yes from before the versions', 'yes', null, null],
  ['a yes for an older text', 'yes', 0, null],
  ['a yes for this text', 'yes', 1, 'yes'],
])('%s', async (_n, choice, version, expected) => {
  expect((await readSharing(db, userId)).answers.messages).toBe(expected);
  expect(await sharingPermit(db, userId, 'messages')).toEqual(
    expected === 'yes' ? expect.objectContaining({ userId, purpose: 'messages' }) : null);
});
it('an outdated yes is listed, a no and an empty answer are not');   // outdated: ['messages'] / []
it('a yes for messages gives no permit for samples or bookingPictures');
it('sharingPermits returns only the people with a current yes');
```

- [ ] **Step 2: Write `outgoing.test.ts`** with `vi.spyOn(globalThis, 'fetch')`. Every refusal asserts `rejects.toBeInstanceOf(SharingRefused)` **and** `expect(fetchSpy).not.toHaveBeenCalled()`:

```ts
it('refuses an empty permit list');
it('refuses a permit for a purpose the receiver may not be used for');   // groq + bookingPictures
it('refuses when one of several permits has the wrong purpose');
it('refuses an object that issuePermit did not make');                   // { ...issuePermit(...) }
it('refuses a permit older than 60 seconds');                            // vi.useFakeTimers, 60_001 ms
it.each([undefined, '', 'free', 'PAID'])('refuses gemini with plan %s, even with a key and a permit');
it('calls once with a valid permit and passes url and init unchanged');
it('sendNeeded calls once without a permit');
```

- [ ] **Step 3: Run** `cd apps/api && npx vitest run test/sharing-permits.test.ts test/outgoing.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 4: Implement** the files above. `issuePermit` remembers each permit in a module-level `WeakSet`, which `sendShared` checks. Call `globalThis.fetch(...)` at call time so that existing test spies keep working. Add `GEMINI_PLAN?: string` to `Env` with the comment "Set to `paid` only when the Google key belongs to a paid project." List "Google sign-in goes out inside `arctic`" as a comment beside the receivers.
- [ ] **Step 5: Update** the two column lists in `schema-android-capture.test.ts` by adding the new names at the end. Change nothing else there.
- [ ] **Step 6: Run** step 3's command plus `test/schema-android-capture.test.ts`, then typecheck. Expected: PASS.
- [ ] **Step 7: Commit** `feat(sharing): permits and one way out of the API`

### Task 2: Move the needed calls

**Files:**
- Modify: `libs/api/auth/src/zalo.ts:68,201,223`, `apps/api/src/notifications/emailService.ts:33`, `apps/api/src/notifications/push/webPush.ts:153`, `apps/api/src/feedback/deliver.ts:34`, `apps/api/src/ops/usage.ts:30,89`, `apps/api/src/personal/fxRates.ts:24`, `apps/api/src/trips/exchangeRates.ts:55`
- Test: existing ones only; none may change

**Consumes:** `sendNeeded` from Task 1.

- [ ] **Step 1: Run** `cd apps/api && npx vitest run test/email-service.test.ts test/feedback-deliver.test.ts test/personal-fx-rates.test.ts` and `git grep -lE "zalo|webPush|usage|exchange" -- 'apps/api/test/*.test.ts'`, then run the files listed. Note that they pass.
- [ ] **Step 2: Replace** each `fetch(` by `sendNeeded(receiver, …)`, same arguments: `zaloToken`, `zaloRelay`, `zaloProfile`, `email`, `push`, `feedbackSheet`, `cloudflareUsage`, `opsAlert`, `exchangeRates`. In `webPush.ts` keep the injectable parameter and make its default `(url, init) => sendNeeded('push', url as string, init)`. In the two rate files only the default function changes.
- [ ] **Step 3: Check** `git grep -nE "(^|[^.A-Za-z])fetch\(" -- apps/api/src libs/api`. Expected: only `outgoing.ts`, `capture/ai/providers.ts`, `capture/samples.ts`, `expenses/bookingExtract.ts`.
- [ ] **Step 4: Run** the same tests and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(api): send needed requests through one place`

### Task 3: Messages, samples, routes and account merge

**Files:**
- Create: `apps/api/src/me/sharingRoutes.ts`; register in `apps/api/src/app.ts` beside `consentRoutes()`
- Modify: `apps/api/src/capture/consent.ts`, `ingest.ts:211-274,523-547`, `samples.ts`, `ai/providers.ts`, `ai/chain.ts`, `ai/runner.ts`, `apps/api/src/personal/inbox.ts:546,600-627`, `apps/api/src/auth/mergeUsers.ts` (before the delete at `:220`)
- Modify tests: `capture-ai-runner`, `capture-ai-reguess`, `capture-android-queue`, `capture-android-inbox`, `capture-consent`, `capture-consent-split`, `capture-samples-deliver`, `capture-samples-timeout` in `apps/api/test/`
- Test: `apps/api/test/sharing-routes.test.ts`, `sharing-waiting-data.test.ts`, `merge-sharing.test.ts`

**Consumes:** everything from Task 1.
**Produces:** `GET /api/me/sharing` → `SharingView`; `PATCH /api/me/sharing` with `SharingChange` → `SharingView`. Both need sign-in only, not the spending book.

**Rules, decided:**

| Case | Result |
|---|---|
| New route, `yes` | Stores yes, the version and the time. `textVersion` other than the current one → 409 `CONFLICT`, nothing stored |
| New route, `no` | Stores no, version null, the time. Any `textVersion` is accepted |
| `messages` becomes a counting yes, or no | Delete that person's `personal_capture_ai_queue` rows in the same batch. A repeated yes leaves the queue alone |
| `samples` becomes no | Delete that person's undelivered `capture_samples` in the same batch |
| Bad body | 422 `VALIDATION` |
| `available` | `messages`: `geminiReady(env)` or a Groq key. `bookingPictures`: `geminiReady(env)`. `samples`: `CAPTURE_SAMPLES_WEBHOOK_URL` set |
| Old route `PUT …/capture/consent` | Same body as today. A `no` sets the version to null and deletes as above. A `yes` stores yes and **leaves the version as it is**. Set `samples_decided_at` too |
| Old setup view | `consent` and `samples` return `effectiveAnswer` |

- [ ] **Step 1: Write `sharing-routes.test.ts`:**

```ts
it('401 without sign-in, and works with the spending book off');
it('starts with three null answers and an empty askAgain');
it('changes one answer and leaves the other two');
it('refuses a yes for another text version with 409 and stores nothing');
it('available follows the settings: a Gemini key without GEMINI_PLAN=paid is not available');
it('lists an old yes in askAgain only while that purpose is available');
it('old route: yes from an old app does not count');      // PUT {choice:'yes'} → view consent null, GET sharing null
it('old route: yes after a counting yes keeps it');
it('old route: no after a counting yes wins, and a later old yes does not bring it back');
it('one person cannot see or change another person');
```

- [ ] **Step 2: Write `sharing-waiting-data.test.ts`** with a `fetch` spy:

```ts
it('no removes this person\'s AI queue and undelivered samples, and nobody else\'s');
it('a new yes starts with an empty queue');
it('the run sends nothing for an outdated yes, a no, or a spending book that is off, and clears those rows');
it('the run handles at most 3 people');                    // 4 people, 1 item each → 3 calls, 1 row left for next run
it('sends a sample with its owner erased afterwards');     // owner_user_id null, delivered_at set
it('keeps the owner when sending fails');
it('never sends and deletes undelivered samples without an owner or without permission');
it('no, then yes again: the old sample is gone');
it('deleting the account deletes its undelivered samples');
it('gemini without GEMINI_PLAN is skipped and groq is used');
```

- [ ] **Step 3: Write `merge-sharing.test.ts`**, on the pattern of `merge-users-notifications.test.ts`. A stays, B goes:

```ts
it.each([
  ['yes', 'no',  'no'],
  ['no',  'yes', 'no'],
  [null,  'yes', null],
  ['yes', null,  'yes'],
])('A %s + B %s → %s for each purpose');
it('A without a row takes only the no answers of B');
```

- [ ] **Step 4: Run** the three files. Expected: FAIL.
- [ ] **Step 5: Implement.**
  - `providerConfigured('gemini', env)` returns `geminiReady(env)`. `callProvider` and `runChain` take `permit: SharingPermit` after `env` and send with `sendShared(id, [permit], env, url, init)`. A `SharingRefused` returns `{ ok: false, error: 'auth' }`, so nothing throws.
  - Runner: export `USERS_PER_RUN = 3` and stop picking new people there. Read who has the spending book on in one query with the first batch. Call `sharingPermit(db, userId, 'messages')` right before each person's messages; without one, put their rows in `doneIds`. Remove the old consent query.
  - `sampleInsertStmt` gets a required `ownerUserId: string`. `ingest.ts` reads the two version columns beside the two answers and uses `effectiveAnswer`. `inbox.ts` uses `readSharing`. Delete `readConsent` and `readSamplesConsent`; tests that import `readConsent` use `readSharing(...).answers.messages`.
  - `deliverSamples`: load rows, get permits for their owners, delete the undelivered rows without a permit, send the rest with all their permits, then set `delivered_at` and clear `owner_user_id`. With no URL set, do nothing, as today.
  - Merge: one `INSERT … SELECT … WHERE … ON CONFLICT(user_id) DO UPDATE` that copies only B's `no` answers to A and sets that answer's version to null.
- [ ] **Step 6: Change the named existing tests.** Where a test used the old route only to get a yes, call `setSharing(userId, { messages: 'yes', samples: 'yes' })`. Add `GEMINI_PLAN: 'paid'` to environments with a Gemini key. Give inserted samples an owner with permission. In `capture-consent` and `capture-consent-split`, a yes through the old route is now expected to read null. Keep every other assertion.
- [ ] **Step 7: Run** `cd apps/api && npx vitest run test/capture- test/sharing- test/merge-` and typecheck. Expected: PASS.
- [ ] **Step 8: Commit** `feat(sharing): enforce the choice for bank messages and samples`

### Task 4: Booking pictures on the server

**Files:**
- Modify: `apps/api/src/expenses/bookingExtract.ts:106-178`, `apps/api/src/trips/view.ts:19-24,318`
- Modify tests: `apps/api/test/sport-booking-extract.test.ts`, `booking-extract-hardening.test.ts`, `trip-locations.test.ts` (last case only)
- Test: `apps/api/test/booking-sharing.test.ts`

**Consumes:** `sharingPermit`, `readSharing`, `geminiReady`, `sendShared`.
**Produces:** `403 SHARING_OFF`; in `TripView`, `aiBookingExtract` (may send now) and `aiBookingAsk` (may ask).

- [ ] **Step 1: Write `booking-sharing.test.ts`:**

```ts
it.each(['unset', 'no', 'outdated yes'])('%s → 403 SHARING_OFF and no call to Google');
it('yes → one call');
it('yes for messages only → 403');
it('a key without GEMINI_PLAN=paid → 501 and no call, even with a yes');
// group view of a sport group admin, with a usable key:
//   unset or outdated → { aiBookingExtract: false, aiBookingAsk: true }
//   no                → { aiBookingExtract: false, aiBookingAsk: false }
//   yes               → { aiBookingExtract: true,  aiBookingAsk: false }
it('guests, plain members, other group types and a server without a key get false and false');
```

- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.** In the route: role check first, then `geminiReady` (501), then the body checks as today, then the permit. Send with `sendShared('gemini', [permit], …)`; let its failure use the existing 502. In `view.ts` read the answer only when `snapshot.trip.preset === 'sport' && geminiReady(env) && can(actor, 'plan_session') && actor.userId`. Widen the `env` type with `GEMINI_PLAN`.
- [ ] **Step 4: Change the named existing tests:** set `GEMINI_PLAN = 'paid'` wherever they set a key, delete it again in the cleanup, and call `setSharing(U.minh, { bookingPictures: 'yes' })` where the call is expected to succeed. Keep the order of 403, 501 and 422 they assert.
- [ ] **Step 5: Run** the four files and typecheck. Expected: PASS.
- [ ] **Step 6: Commit** `feat(sharing): booking pictures need a yes`

### Task 5: The sheet, the account row, the capture screens, the inbox card

**Files:**
- Create: `libs/web/data-access/src/sharing.ts`, `libs/web/shared/src/components/DataSharingSheet.tsx`
- Modify: `libs/web/shared/src/components/AccountMenu.tsx` (row at `:417`, sheet beside `installSheet`, and its open state in the two places that hide the menu), `libs/web/capture/src/screens/CaptureKeysScreen.tsx:26,580`, `AndroidSetupScreen.tsx:22,1316`, `InboxScreen.tsx:1078`, `libs/web/i18n/src/en.ts`, `vi.ts`
- Test: `libs/web/shared/src/components/__tests__/data-sharing-sheet.test.tsx`, `account-data-sharing.test.tsx`, `libs/web/capture/src/screens/__tests__/inbox-sharing-again.test.tsx`

Modify only the tap-and-update case in `libs/web/capture/src/screens/__tests__/capture-setup-rows.test.tsx` to cover GET/PATCH, automatic save and setup refetch. An explicit null samples answer is off. The old missing-field fallback remains for older servers.

Do not delete the old `ConsentSheet`; Task 8 does.

**Produces:**

```ts
// @cc/web-data-access/sharing
export const SHARING_KEY = ['me', 'sharing'] as const;
export function useSharing(opts?: { enabled?: boolean }): UseQueryResult<SharingView, ApiClientError>;
export function useSetSharing(): UseMutationResult<SharingView, ApiClientError, { purpose: SharingPurpose; choice: 'yes' | 'no' }>;
// adds SHARING_TEXT_VERSION[purpose]; on success stores the answer in SHARING_KEY and
// invalidates ['me','personal','capture','setup'] and ['trip']

// @cc/web-shared/components/DataSharingSheet
export function DataSharingSheet(props: { open: boolean; onClose: () => void }): JSX.Element;
```

**Look, decided:** `Sheet` titled `title`. Then `intro`; one bordered `GroupedList` with three rows in the order messages, booking pictures, samples; then `noTraining`, `never` and `notCovered` as muted `text-sm` paragraphs. A row has the title as `Label` for its `Switch`, the body, and `notInUse` when `available` is false. The switch stays usable then. All three switches are disabled while one saves. An error shows as `InlineError` under the list. Test ids: `data-sharing-sheet`, `sharing-messages`, `sharing-booking-pictures`, `sharing-samples` (on the switches), `account-data-sharing`, `inbox-sharing-again`.

- [ ] **Step 1: Write the sheet test** (Vietnamese through `setLang('vi', false)`):

```ts
it('shows three switches, all off for a new person, and the never and notCovered lines');
it('one tap sends one PATCH with that purpose and its text version');
// { purpose: 'bookingPictures', choice: 'yes', textVersion: 1 }
it('goes back to off and shows an error when saving fails');
it('ignores a second tap while saving');           // one PATCH in api.calls
it('says not in use for a purpose that is not available');
it('while the answers load or fail to load, no switch can be tapped and Retry is offered on failure');
```

- [ ] **Step 2: Write the account test:** the row is directly before the privacy link; reads "Đang tắt" with none on and "Đang bật 2" with two; shows no state when the request fails; opens the sheet; focus returns to the row on closing. `GET /api/me/sharing` is sent only when the menu opens.
- [ ] **Step 3: Write the inbox test:** `askAgain: ['messages']` shows the card above the list and also above the empty state; "Xem lựa chọn" opens the sheet; "Để tắt" sends `no` for each listed purpose, one after the other, and the card goes; an empty `askAgain` shows no card.
- [ ] **Step 4: Run** `npx nx run-many -t test --projects=@cc/web-shared,@cc/web-capture --parallel=2`. Expected: the new files FAIL.
- [ ] **Step 5: Implement.** Row icon `eye-off`, same `row` class and chevron as its neighbours. The two capture screens swap the import and the component and distinguish null from absent samples; their row texts stay. The inbox card is a `bg-card rounded-xl border` block with title, body and two `Button`s (primary, ghost).
- [ ] **Step 6: Run** step 4 again, then `npx nx run @cc/web-screens:test` for the style and reuse guards, then typecheck. Expected: PASS, only the named setup-row test case changed.
- [ ] **Step 7: Look at it** at 375px and 1280px, in both languages: no cut text, switches at least 44px tall, tab order from top to bottom.
- [ ] **Step 8: Commit** `feat(sharing): one page with three switches`

### Task 6: The booking form asks first

**Files:**
- Create: `libs/web/groups/src/components/expenseForm/BookingPictureAsk.tsx`
- Modify: `libs/web/groups/src/screens/ExpenseForm.tsx:1047-1101`, `libs/web/groups/src/components/expenseForm/BookingImageField.tsx:47`
- Test: `libs/web/groups/src/__tests__/booking-picture-ask.test.tsx`

**Consumes:** `useSetSharing` (Task 5), `view.aiBookingExtract` and `view.aiBookingAsk` (Task 1).
**Produces:** `BookingPictureAsk(props: { open: boolean; saving: boolean; error: unknown; onAllow(): void; onAttachOnly(): void; onClose(): void })`, a `Sheet` with `askTitle`, `picturesBody`, `never`, and the two buttons (primary allow, secondary attach).

- [ ] **Step 1: Write the test**, on the pattern of the upload case in `sport-planning-ui.test.tsx:299`:

```ts
it('ask: the picture is attached, the question opens, and nothing is sent to /extract yet');
it('allow: stores yes, then sends the picture once and fills the form');
it('attach only: stores no, keeps the picture, never calls /extract');
it('closing: stores nothing, keeps the picture and the typed fields');
it('storing yes fails: the question stays open with the error and nothing is sent');
it('/extract answers 403 SHARING_OFF: picture and typed fields stay, no error is shown');
it('extract true: no question, sent at once as today');
it('both false: the picture is only attached');
```

- [ ] **Step 2: Run** `npx nx run @cc/web-groups:test`. Expected: the new file FAILS.
- [ ] **Step 3: Implement.** Split the request part of `handleBookingImageSelect` into `readBookingPicture(dataUrl: string): Promise<void>` without changing what it fills in. Keep the chosen picture in state for the answer. A picture removed or replaced while the question is open closes it. The button keeps "✨ Tự điền từ ảnh đặt sân" when `aiBookingExtract` or `aiBookingAsk` is true, otherwise "Gửi kèm ảnh đặt sân".
- [ ] **Step 4: Run** again, plus typecheck. Expected: PASS, no existing test changed.
- [ ] **Step 5: Commit** `feat(sharing): ask before a booking picture is sent`

### Task 7: Privacy notice and feedback text

**Files:**
- Modify: `libs/web/i18n/src/en.ts`, `vi.ts` (only these keys)
- Test: `libs/web/i18n/src/__tests__/privacy-sharing.test.ts`

| Key | Tiếng Việt | English |
|---|---|---|
| `privacy.summary.lead` | CoinCrew lưu tên, khoản chi và thông tin ngân hàng để giúp các nhóm chia tiền và tạo mã VietQR. Nếu bạn dùng Sổ chi tiêu, chúng tôi cũng lưu khoản thu chi và tin ngân hàng bạn cho nhập. Chúng tôi không bán dữ liệu, không chạy quảng cáo, và bạn có thể xóa dữ liệu của mình bất cứ lúc nào. | CoinCrew stores names, expenses and bank details to help groups split costs and create VietQR codes. If you use the spending book, we also store your entries and the bank messages you choose to import. We never sell data and run no ads, and you can delete your data at any time. |
| `privacy.sections.sharing.body` | Thành viên cùng nhóm có thể xem tên và các khoản chi. Thông tin tài khoản ngân hàng của bạn hiện cho người cần chuyển tiền cho bạn. Khi hóa đơn thể thao do bạn trả được gửi vào nhóm chat, ảnh xem trước có mã VietQR với số tài khoản của bạn, ai có link đều thấy. | Members of the same group can see names and expenses. Your bank details are shown to people who owe you money. When a sport bill you paid is shared to a chat, its preview picture holds a VietQR code with your account number, and anyone with the link can see it. |
| `privacy.sections.processors.body` | Dữ liệu được lưu trên hạ tầng của Cloudflare. Đăng nhập do Google và Zalo cung cấp. Thông báo đẩy đi qua dịch vụ của hãng điện thoại hoặc trình duyệt; email, khi có dùng, đi qua Resend. Góp ý bạn gửi được lưu trong Google Sheet của đội CoinCrew. Chỉ khi bạn bật trong Chia sẻ dữ liệu: tin ngân hàng chưa đọc được gửi tới Google hoặc Groq, ảnh đặt sân gửi tới Google, và mẫu tin lưu vào Google Sheet của đội. Máy chủ có thể đặt ngoài Việt Nam. | Data is stored on Cloudflare. Sign-in is provided by Google and Zalo. Push notifications pass through your phone or browser maker's service; email, when in use, passes through Resend. Feedback you send is kept in the CoinCrew team's Google Sheet. Only if you turn it on under Data sharing: bank messages we can't read go to Google or Groq, booking pictures go to Google, and message samples go to the team's Google Sheet. Servers may be outside Vietnam. |
| `feedback.contactMe` | Có thể liên hệ với tôi về việc này (sẽ chia sẻ tên và email của bạn) | You can contact me about this (shares your name and email) |

- [ ] **Step 1: Write the test:** in both languages `processors.body` contains `Google`, `Groq`, `Resend` and `Cloudflare`; `summary.lead` no longer contains "chỉ lưu" or "only stores"; `contactMe` contains "email".
- [ ] **Step 2: Run** `npx nx run @cc/web-i18n:test`. Expected: FAIL.
- [ ] **Step 3: Replace** the four texts; the Vietnamese ones get `// REVIEW`.
- [ ] **Step 4: Run** it with `npx nx run-many -t test --projects=@cc/web-i18n,@cc/web-shared --parallel=2`. If an existing test asserts one of the old texts, stop and report it.
- [ ] **Step 5: Commit** `docs(privacy): name everyone who can receive data`

### Task 8: Close the door, remove the old sheet, check everything

**Files:**
- Modify: `eslint.config.mjs`, `e2e/android-capture.spec.ts:44-50`, `docs/setup.md` §4.5 and §4.11, `libs/web/capture/src/copy/en.ts`, `vi.ts`, `libs/web/capture/src/data/captureSetup.ts`
- Delete: `libs/web/capture/src/components/capture/ConsentSheet.tsx` and `libs/web/capture/src/components/__tests__/capture-consent-sheet.test.tsx`
- Create: `e2e/data-sharing.spec.ts`

- [ ] **Step 1: Add the lint rule** as its own block for `apps/api/src/**/*.ts` and `libs/api/*/src/**/*.ts`, ignoring `libs/api/util/src/outgoing.ts`. Use `no-restricted-globals` for `fetch` and `no-restricted-syntax` for `MemberExpression[object.name='globalThis'][property.name='fetch']`. Message: "Use sendNeeded or sendShared from @cc/api-util/outgoing." `c.env.ASSETS.fetch` stays allowed.
- [ ] **Step 2: Prove it.** Add `void fetch('https://example.com')` to `apps/api/src/app.ts`, run `npx nx run @cc/api:lint`, expect that message; repeat with `globalThis.fetch`. Remove both and expect a clean run. If the type `typeof fetch` in `webPush.ts` is flagged, replace it there by a named function type; do not weaken the rule.
- [ ] **Step 3: Delete** the two old files, `useSetCaptureConsent` and `CaptureConsentAnswer`, and all `captureConsent.*` lines. Check that `git grep -n "captureConsent\.\|useSetCaptureConsent"` finds nothing in `libs` and `apps`.
- [ ] **Step 4: Change step 2 of the Android e2e:** open, tap `sharing-messages` and `sharing-samples`, wait for each PATCH, close the sheet, and expect `android-step-consent-done`.
- [ ] **Step 5: Write `data-sharing.spec.ts`:** sign in, account menu, "Chia sẻ dữ liệu"; all three off; turn samples on; reload; the row says one is on; turn it off; reload; off.
- [ ] **Step 6: Update `docs/setup.md`:** `GEMINI_PLAN` (plain variable, `paid` only for a paid project, otherwise the key is ignored), and that samples carry their owner until sent.
- [ ] **Step 7: Run everything:** `npm run lint`, `npx nx run-many -t typecheck --skip-nx-cache`, `npm test`, `npm run e2e -- e2e/android-capture.spec.ts e2e/data-sharing.spec.ts`. Expected: PASS.
- [ ] **Step 8: Commit** `chore(sharing): one door out of the API, old sheet removed`

---

## Before release

- Final review by another model than the one that wrote each part. Look first at `outgoing.ts`, `sharing.ts` and every changed existing test.
- Other open work also changes `emailService.ts` (Task 2): whichever merges second rebases.
- The Android branch may use the same migration number and changes the same privacy texts. Take the next free number just before merging.
- Applying the migration first is safe: the old release ignores the new columns. A yes that someone saves in the old app during the change has no version and does not count.
- The Mini App keeps working without a new version: its old sheet can only narrow sharing. Redeploy it with the next Mini App release to show the page.
