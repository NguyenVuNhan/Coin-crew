# Android Notification Capture (MacroDroid) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Forward Android payment notifications through a per-user MacroDroid file into the #118 review inbox. One-time codes are never stored. One account-level consent switches on AI reading of problem items and masked, anonymous samples sent to the owner's Google Sheet.

**Architecture:** Pure rules go in `@cc/core` (`libs/shared/core/src/capture/`): OTP detection, masking, line-body parsing, correction diffing, built-in formats and the macro builder. `POST /api/capture/items` also accepts a line body, drops OTPs, and quietly queues problem items or samples for consenting users. A new `45 * * * *` cron runs the AI batch (Gemini → Groq chain, ported in a slimmed form from Mise) and delivers samples to an Apps Script, following the feedback pattern. The web adds an Android checklist page, a consent sheet, and a "Thử" label in the inbox.

**Tech Stack:** Cloudflare Workers + Hono + D1/drizzle, vitest (`cloudflare:test` in `apps/api/test`), React + Tailwind v4 + shadcn wrappers, Nx.

**Spec:** `docs/superpowers/specs/2026-12-08-android-notification-capture-design.md` (read it alongside this plan; § numbers below refer to it).

## Global Constraints

- The 11 Phase 2 rules in the spec header apply to every task. Migrations are additive only (new tables, never a column on an existing table). Never edit or delete an existing test. ≤ 50 queries per request or cron invocation. Nothing new can be reached with the personal area off. Migrations are hand-written SQL with `libs/api/db/src/schema.ts` kept in step. Money is stored in whole smallest units. Never use the word "ledger".
- Do not edit group-money code or `libs/api/auth/src/device.ts`.
- With consent `no` or no row, nothing is sent to any AI provider (including Workers AI) and nothing goes to `capture_samples`.
- `capture_samples` and `personal_capture_ai_calls` have no user id, key id, device id or item id columns.
- An AI reading never makes an item "looks fine", and a built-in format never makes one trusted (`trusted: false`).
- New Vietnamese copy is marked `// REVIEW` in `libs/web/i18n/src/vi.ts`, with English in `en.ts`. Use only `@cc/web-ui` wrappers and theme colours. Tests select by `fsl-*` / `data-testid`.
- Lint only through Nx (`npm run lint`). Before handing off, run typecheck with `--skip-nx-cache`.
- Branch `feat/android-notification-capture`, PR into `main`.
- **Deviation from the spec (R3):** zod is not a dependency of `apps/api` or `@cc/core`, so the AI output is checked by a hand-written guard (`parseAiCaptureResults`). This avoids adding a dependency for one shape.
- **Placement of the iPhone consent step (C1b, §8.4):** the iPhone setup is the explainer on `CaptureKeysScreen`. The new "Chia sẻ dữ liệu" row on that screen is the iPhone consent step, so no separate iPhone page is added.

## Review Focus

1. **A notification body with Windows line endings, a trailing blank line, an empty title, or quotes and emoji** in a line body still parses, and the full text keeps its inner line breaks. (Task 2 test `line body edge cases`.)
2. **An OTP from a bank whose wording is not on the cue list but which carries a 6-digit code next to "mã"/"code"** is dropped, and a real payment containing "mã giao dịch 123456" is *not* dropped. (Task 1 tests `otp boundary`.)
3. **The same notification re-sent by the MacroDroid retry 10 minutes later** is stored once, because `externalRef` hashes the notification time and not the arrival time. (Task 2 test `retry stores once`.)
4. **Consent turned off while items wait in the AI queue:** the next AI run sends nothing for that user and deletes their queue rows. (Task 6 test `consent revoked mid-queue`.)
5. **A provider answers with fewer items, extra items or wrong indices** in the batch JSON: matched items are applied, the rest count as a failed attempt, and nothing crashes. (Task 6 test `partial batch output`.)

---

## File Structure

| File | Responsibility |
|---|---|
| `libs/shared/core/src/capture/otp.ts` | `isOneTimeCode(text)` |
| `libs/shared/core/src/capture/mask.ts` | `maskCaptureText(text, mode)` |
| `libs/shared/core/src/capture/lineBody.ts` | `parseCaptureLineBody(body)`, `CAPTURE_TEST_SOURCE` |
| `libs/shared/core/src/capture/correction.ts` | `CaptureRead`, `correctedFields()` |
| `libs/shared/core/src/capture/builtins.ts` | `BUILTIN_CAPTURE_TEMPLATES`, `parseWithBuiltins()` |
| `libs/shared/core/src/capture/macro.ts` | `ANDROID_CAPTURE_APPS`, `buildCaptureMacro()` |
| `libs/shared/core/src/capture/aiResult.ts` | `AiCaptureResult`, `parseAiCaptureResults()` |
| `apps/api/migrations/0047_personal_android_capture.sql` + `libs/api/db/src/schema.ts` | four new tables |
| `apps/api/src/capture/routes.ts`, `ingest.ts` | line body, OTP drop, queueing, test arrival |
| `apps/api/src/capture/consent.ts` | consent + apps + test-arrival routes |
| `apps/api/src/capture/samples.ts` | `sampleInsertStmt()`, `deliverSamples()`, `retryUndeliveredSamples()` |
| `apps/api/src/capture/ai/{providers,chain,runner}.ts` | AI chain + hourly runner |
| `apps/api/src/personal/inbox.ts` | test items not confirmable, corrected sample on confirm |
| `apps/api/src/index.ts`, `apps/api/wrangler.jsonc`, `libs/api/db/src/env.ts` | cron + secrets |
| `scripts/capture-samples-apps-script.gs`, `docs/setup.md` §4.11 | Sheet delivery |
| `libs/web/data-access/src/captureSetup.ts` | consent/apps/test hooks |
| `libs/web/platform/src/{index.tsx,browser.ts}`, `apps/zalo/src/platform/zaloMiniApp.ts` | optional `saveFile` |
| `libs/web/screens/src/components/capture/ConsentSheet.tsx` | consent sheet (C3) |
| `libs/web/screens/src/screens/AndroidSetupScreen.tsx` | checklist page (option B) |

---

### Task 1: Core rules: OTP detection and masking

**Files:**
- Create: `libs/shared/core/src/capture/otp.ts`, `libs/shared/core/src/capture/mask.ts`
- Modify: `libs/shared/core/src/capture/index.ts` (export both)
- Test: `libs/shared/core/src/capture/__tests__/otp.test.ts`, `.../mask.test.ts`

**Interfaces:**
- Produces: `isOneTimeCode(text: string): boolean`; `maskCaptureText(text: string, mode: 'ai' | 'sample'): string`.

- [ ] **Step 1: Write failing tests.**
  - `otp.test.ts`: true for `"Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai"`, `"Mã xác thực: 1234"`, `"Your verification code is 99887766"`, `"VCB: Smart OTP 551122 de xac thuc giao dich"`, `"Ma xac thuc 123456"`. **otp boundary:** false for `"TK 1234xxx5678 -500,000VND luc 10:20. SD 2,000,000VND. ND: thanh toan ma giao dich 123456"` and for every `CAPTURE_SAMPLES` entry whose expected kind is not not-payment. True when a 4–8 digit run sits within 20 chars after `mã`/`ma`/`code`/`otp` **and** `không cung cấp`/`khong cung cap`/`do not share` appears.
  - `mask.test.ts`: `'ai'` turns `"TK 0071000123456"` into `"TK ****3456"`, `"SD: 12,500,000VND"` into `"SD: [SỐ DƯ]"`, and `"tu NGUYEN VAN AN chuyen"` into `"tu [TÊN] chuyen"`, and keeps the amounts `-500,000VND` and merchant `GRAB*FOOD`. `'sample'` additionally replaces the memo span after `ND:`/`Noi dung:` with `[NỘI DUNG]` and keeps the date and time. Masking is idempotent.
- [ ] **Step 2: Run** `npx vitest run libs/shared/core/src/capture/__tests__/otp.test.ts libs/shared/core/src/capture/__tests__/mask.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** `isOneTimeCode` works on `foldVi(text)`. It is true if a cue from `['otp','smart otp','ma xac thuc','ma otp','verification code','ma xac nhan']` appears with a `\b\d{4,8}\b` anywhere, or if the "do-not-share + code near mã/code" rule above matches. `maskCaptureText` uses `tokenizeCapture` token spans: account-type tokens → `****` + last 4. A MONEY token preceded by a `BALANCE_CUES` cue → `[SỐ DƯ]`. Names are runs of 2–5 upper-case words whose first folded word is in `VN_SURNAMES` (exported const: NGUYEN, TRAN, LE, PHAM, HOANG, HUYNH, PHAN, VU, VO, DANG, BUI, DO, HO, NGO, DUONG, LY, TRUONG, DINH, LAM, MAI, TO, TA, CAO, LUU, QUACH) → `[TÊN]`. In `'sample'` mode, TEXT tokens after a `MEMO_CUES` cue → `[NỘI DUNG]`. Rebuild by replacing spans in the original string, right to left.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(capture): OTP detection and text masking (#121)`.

### Task 2: Line body, OTP drop, test source on the capture endpoint

**Files:**
- Create: `libs/shared/core/src/capture/lineBody.ts`
- Modify: `libs/shared/core/src/api-types.ts` (`CaptureItemResult`, `CaptureMeta`), `apps/api/src/capture/routes.ts`, `apps/api/src/capture/ingest.ts`
- Test: `libs/shared/core/src/capture/__tests__/lineBody.test.ts`, `apps/api/test/capture-android.test.ts` (new)

**Interfaces:**
- Consumes: `isOneTimeCode` (Task 1).
- Produces:
  - `CAPTURE_LINE_MAGIC = 'cc-md1'`, `CAPTURE_TEST_SOURCE = 'cc.test'`.
  - `parseCaptureLineBody(body: string): Promise<CaptureItemInput | null>`: null when line 1 ≠ magic. Fields: `source` = line 2, `occurredAt` = line 3 (the notification time as MacroDroid writes it; accept epoch ms or anything `parseOccurredAt` accepts), `rawText` = title (line 4) + `\n` + lines 5…, `externalRef` = first 32 hex chars of `sha256(package\ntime\ntitle\ntext)`.
  - `CaptureItemResult` becomes `{ id: string | null; duplicate: boolean; ignored?: true }`.
  - `CaptureMeta` gains optional `test?: true`, `read?: CaptureRead` (Task 4), `ai?: true` (Task 6).
- The epoch-ms time format is provisional. Task 8 replaces it with what the owner's export shows.

- [ ] **Step 1: Write failing core tests** (`lineBody.test.ts`). The happy path gives the exact `CaptureItemInput`. **line body edge cases:** CRLF, an empty title line, quotes, emoji and a trailing blank line, with the inner `\n` in the text kept. A non-magic first line returns null. The same body gives the same `externalRef`, and changing only the time changes it.
- [ ] **Step 2: Write failing API tests** (`capture-android.test.ts`, setup copied from `capture-endpoint.test.ts`):
  - **A text/plain line body is stored** as a waiting capture item with source = package.
  - **An OTP is never stored:** response `{ id: null, duplicate: false, ignored: true }`. No row in `personal_planned_items`, `personal_capture_raw` or `personal_capture_templates` for that user.
  - **retry stores once:** the same line body posted twice gives `duplicate: true` the second time.
  - **An unreadable notification arrives as "needs details"** with raw text (`meta.needsAmount === true`, a raw row exists).
  - **The test source** `cc.test` is stored with `meta.test === true`.
  - **JSON bodies still work** (an existing-style body).
- [ ] **Step 3: Run** `npx vitest run libs/shared/core/src/capture/__tests__/lineBody.test.ts` and `npm run test -w apps/api -- capture-android`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - In `routes.ts`: if the body starts with `cc-md1`, use `parseCaptureLineBody` and then `parseAndValidateCaptureBody` on the result. Otherwise use today's JSON path.
  - In `ingest.ts`: right after the rate-limit block (step 2) and before step 3, return `{ id: null, duplicate: false, ignored: true }` if `rawText && isOneTimeCode(rawText)`. Set `meta.test = true` when `source === CAPTURE_TEST_SOURCE`.
  - Update the `// Query cost` comment.
- [ ] **Step 5: Run the tests again plus the existing `capture-endpoint` tests.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(capture): line body, OTP drop and test source (#121)`.

### Task 3: Migration 0047, consent and apps routes

**Files:**
- Create: `apps/api/migrations/0047_personal_android_capture.sql`, `apps/api/src/capture/consent.ts`, `libs/web/data-access/src/captureSetup.ts`
- Modify: `libs/api/db/src/schema.ts`, `apps/api/src/app.ts` (route `consentRoutes()` under `/api`), `libs/shared/core/src/api-types.ts`, `libs/web/data-access/src/index.ts` (if it barrels)
- Test: `apps/api/test/capture-consent.test.ts`, `apps/api/test/schema-android-capture.test.ts`

**Interfaces:**
- Tables (SQL and drizzle names):
  - `personal_capture_consent(user_id text pk → users cascade, choice text null CHECK in ('yes','no'), decided_at text null, apps_json text null, last_test_at text null)` → `personalCaptureConsent`.
  - `personal_capture_ai_queue(item_id text pk → personal_planned_items cascade, user_id text not null → users cascade, attempts integer not null default 0, last_error text null, next_run_at text not null, created_at text not null)` + index `(next_run_at)` → `personalCaptureAiQueue`.
  - `personal_capture_ai_calls(id text pk, provider text not null, ok integer not null, error_code text null, latency_ms integer not null, items integer not null, created_at text not null)` + index `(created_at)` → `personalCaptureAiCalls`.
  - `capture_samples(id text pk, source text not null, fingerprint text not null, masked_text text not null, reason text not null CHECK in ('unknown','corrected'), corrected_fields text null, created_at text not null, delivered_at text null)` + unique `(source, fingerprint, reason)` + index `(delivered_at, created_at)` → `captureSamples`.
- Routes (all `requirePersonal`, session user only):
  - `GET /api/me/personal/capture/setup` → `CaptureSetupView { consent: 'yes' | 'no' | null; apps: string[]; lastTestAt: string | null }` (1 query).
  - `PUT /api/me/personal/capture/consent` body `{ choice: 'yes' | 'no' }` → `CaptureSetupView`. Upsert. On `no`, it also deletes the user's `personal_capture_ai_queue` rows in the same batch.
  - `PUT /api/me/personal/capture/apps` body `{ apps: string[] }` (each must be in `ANDROID_CAPTURE_APPS` packages; until Task 8, validate with `/^[a-z][a-z0-9_.]{2,100}$/`, max 40) → `CaptureSetupView`.
- Exported helper `readConsent(db, userId): Promise<'yes' | 'no' | null>`.
- Hooks: `useCaptureSetup()`, `useSetCaptureConsent()`, `useSetCaptureApps()`; key `['me','personal','capture','setup']`.

- [ ] **Step 1: Write failing tests.**
  - The schema test asserts the four tables and their columns via `PRAGMA table_info`, and that `capture_samples` and `personal_capture_ai_calls` have no `user_id`.
  - The consent tests: GET with no row → `{consent:null, apps:[], lastTestAt:null}`. PUT yes → GET yes. PUT no deletes the queue rows. Invalid choice → 400.
  - **Personal off:** all three routes return 403.
  - **A second account** sees its own null state and cannot change the first user's state (there is no id parameter, so assert user B's PUT leaves A's row alone).
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** the migration (with `--> statement-breakpoint` between statements, as in 0041), the schema, the routes and the hooks. Apply locally with `npx wrangler d1 migrations apply DB --local` from `apps/api`.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(capture): consent, app list and android capture tables (#121)`.

### Task 4: Ingest: read snapshot, built-in formats, queueing, test arrival

**Files:**
- Create: `libs/shared/core/src/capture/correction.ts`, `libs/shared/core/src/capture/builtins.ts`, `apps/api/src/capture/samples.ts` (insert part only)
- Modify: `apps/api/src/capture/ingest.ts`
- Test: `libs/shared/core/src/capture/__tests__/builtins.test.ts`, `.../correction.test.ts`, `apps/api/test/capture-android.test.ts` (add cases)

**Interfaces:**
- Consumes: `maskCaptureText` (Task 1), `readConsent` and the tables (Task 3).
- Produces:
  - `interface CaptureRead { amount: number | null; direction: 'out' | 'in' | null; merchant: string | null; occurredAt: string | null }`.
  - `correctedFields(read: CaptureRead, final: CaptureRead): Array<keyof CaptureRead>`: a field counts only when `read[f] !== null && read[f] !== final[f]`. Merchant is compared after trim and case-fold, and `occurredAt` by its first 10 chars (the date).
  - `BUILTIN_CAPTURE_TEMPLATES: CaptureTemplate[]` (starts `[]`; ids `builtin:<source>:<n>`).
  - `parseWithBuiltins(source, text, userTemplates, builtins = BUILTIN_CAPTURE_TEMPLATES): ParsedCapture`: user templates first. If that gives `templateId === null`, it tries `builtins` for that source and returns the result with `trusted: false`.
  - `sampleInsertStmt(db, args: { source: string; text: string; reason: 'unknown' | 'corrected'; correctedFields?: string[]; now: string }): BatchItem<'sqlite'>`: masks with `'sample'`, computes `fingerprintOf(source, skeletonOf(tokenizeCapture(normaliseCaptureText(null, text))))`, and does `ON CONFLICT DO NOTHING`.
  - `isProblemItem(meta: CaptureMeta): boolean` = `!meta.test && !meta.notPayment && (meta.needsAmount || meta.templateId === null) && !meta.explicitFields`.

- [ ] **Step 1: Write failing core tests.**
  - `builtins.test.ts`: with one injected built-in template built by `learnCapture` from a `CAPTURE_SAMPLES` entry, a user with no templates reads that sample correctly with `trusted: false`. A user template for the same fingerprint wins.
  - `correction.test.ts`: filling a null is not a correction, changing the amount is, and a merchant differing only by case is not.
- [ ] **Step 2: Write failing API tests.**
  - Consent yes + an unreadable body → one queue row (`next_run_at` = now) and one `capture_samples` row (`reason='unknown'`, masked, no digits beyond the last 4).
  - The same layout from another consenting user → still one sample row.
  - Consent no / no row → zero queue rows and zero samples.
  - Test source → zero queue or sample rows, and `personal_capture_consent.last_test_at` is set (an upsert creates the row with `choice` null).
  - Every new item's `meta.read` equals the parsed fields.
- [ ] **Step 3: Run the tests.** Expected: FAIL.
- [ ] **Step 4: Implement in `ingest.ts`.**
  - Read the consent inside the existing step-4 `Promise.all`.
  - Replace `parseCapture` with `parseWithBuiltins`.
  - Set `meta.read`.
  - In the step-10 side-effect batch, push the queue insert and `sampleInsertStmt(... 'unknown')` when consent is `yes` and `isProblemItem(meta)`, plus the `last_test_at` upsert for test items. No new round trips.
- [ ] **Step 5: Run the tests again plus the existing capture tests.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(capture): built-in formats, AI queue and unknown-layout samples (#121)`.

### Task 5: Inbox: test items dismiss-only, corrected samples on confirm

**Files:**
- Modify: `apps/api/src/personal/inbox.ts` (`captureKindHandler.confirm`, the `fine` computation near line 1426)
- Test: `apps/api/test/capture-android-inbox.test.ts` (new)

**Interfaces:**
- Consumes: `correctedFields`, `sampleInsertStmt`, `readConsent`.
- Produces: confirming a test item throws `ApiError('TEST_ITEM', 409, 'Khoản thử chỉ có thể bỏ qua.')`. A test item's `looksFine` is always false, so confirm-batch never takes it.

- [ ] **Step 1: Write failing tests.**
  - Confirming a test item → 409 and no transaction. Dismissing it works, and it is never in the confirm-batch result.
  - With consent yes, confirming with an amount changed from `meta.read` inserts a `corrected` sample whose `corrected_fields` is `["amount"]`, and the raw text is still deleted.
  - With consent no, the same confirm inserts no sample.
  - Filling an empty amount inserts no sample.
  - An item read by AI (`meta.ai`, Task 6 fields set by hand in the test) is still `looksFine: false` while not trusted.
- [ ] **Step 2: Run** `npm run test -w apps/api -- capture-android-inbox`. Expected: FAIL.
- [ ] **Step 3: Implement.** Guard at the top of `confirm`. Add `!cap.meta.test &&` to `fine`. In `confirm`, add `readConsent` to the existing `Promise.all`. Build `final: CaptureRead` from `confirmed` + `entryInput` date. When consent is yes, `rawRow` exists and `correctedFields(meta.read, final).length > 0`, push `sampleInsertStmt(... 'corrected')` into `extra` (it lands in the same batch that deletes the raw text).
- [ ] **Step 4: Run the new and existing inbox tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(inbox): test items dismiss-only and corrected-layout samples (#121)`.

### Task 6: AI chain and hourly runner

**Files:**
- Create: `libs/shared/core/src/capture/aiResult.ts`, `apps/api/src/capture/ai/providers.ts`, `apps/api/src/capture/ai/chain.ts`, `apps/api/src/capture/ai/runner.ts`
- Modify: `libs/api/db/src/env.ts` (`GROQ_API_KEY?`, `GROQ_MODEL?`), `apps/api/wrangler.jsonc` (add cron `"45 * * * *"`), `apps/api/src/index.ts` (new branch)
- Test: `libs/shared/core/src/capture/__tests__/aiResult.test.ts`, `apps/api/test/capture-ai-runner.test.ts`

**Interfaces:**
- `interface AiCaptureResult { i: number; amount: string | null; currency: string | null; direction: 'out' | 'in' | null; merchant: string | null; occurred_at: string | null; account_last4: string | null; not_payment: boolean }`.
- `parseAiCaptureResults(text: string, count: number): Map<number, AiCaptureResult>`: accepts `{items:[...]}` or a bare array, drops entries with an out-of-range or duplicate `i`, and nulls any field of the wrong type.
- `type AiProviderId = 'gemini' | 'groq'`. `callProvider(id, env, system, prompt, signal): Promise<{ ok: true; text: string } | { ok: false; error: 'quota' | 'rate_limit' | 'auth' | 'timeout' | 'bad_output' | 'network' | 'other' }>`. Gemini REST `generateContent` with `responseMimeType: 'application/json'`, model `env.GEMINI_MODEL || 'gemini-2.5-flash-lite'`. Groq is `https://api.groq.com/openai/v1/chat/completions` with `response_format: { type: 'json_object' }` and model `env.GROQ_MODEL || 'llama-3.3-70b-versatile'`. Timeout 20 s. 429 → `rate_limit` (`quota` if the body mentions quota), 401/403 → `auth`. An unconfigured provider is skipped.
- `runChain(env, system, prompt, count): Promise<{ results: Map<number, AiCaptureResult> | null; attempts: { provider; ok; error; latencyMs }[] }>`: tries Gemini then Groq. An empty or failed parse counts as `bad_output` and moves to the next provider.
- `runCaptureAi(env: Env, now: Date): Promise<void>`: limits are `ITEMS_PER_CALL = 10`, `ITEMS_PER_USER = 10`, `ITEMS_PER_RUN = 30`, `MAX_ATTEMPTS = 3`. It never throws.
  1. Select queue rows with `next_run_at <= now`, ordered by `created_at`, limit 60, and cap them per user and per run.
  2. Load the consent, planned-item and raw rows with three `inArray` selects.
  3. Delete the queue rows whose item is not `waiting`, has no raw text, or whose user's consent is not `yes`.
  4. Mask with `'ai'` and send in chunks of 10, never mixing users in one prompt.
  5. On success, apply each result: fill draft fields that are null, or all parsed fields when `meta.templateId === null`. The amount goes through `parseAmountField`. Set `meta.ai = true` and refresh `meta.read`. `not_payment: true` with no amount sets `meta.notPayment = true, needsAmount = false`. Keep `meta.trusted` false. Delete the queue row. An item missing from the results is treated like a failure.
  6. On failure, `attempts + 1`, `last_error`, `next_run_at = now + 1h`, and the row is deleted at `attempts >= 3`.
  7. Insert one `personal_capture_ai_calls` row per attempt and delete calls older than 90 days.
  8. Do all writes in one or two `db.batch` calls. The whole run is ≤ 45 queries.
- `index.ts` branch: `if (controller.cron === '45 * * * *') { ctx.waitUntil(runCaptureAi(env, now)); ctx.waitUntil(retryUndeliveredSamples(env, now)); return; }` (`retryUndeliveredSamples` comes from Task 7; until Task 7 lands, add only `runCaptureAi`).

- [ ] **Step 1: Write failing core tests** for `parseAiCaptureResults`: a bare array, the `{items}` wrapper, an out-of-range `i`, a duplicate `i`, `amount: 50000` (a number) → null, and non-JSON → empty map.
- [ ] **Step 2: Write failing runner tests** (mock `fetch` with `vi.stubGlobal`, set the keys on a copy of `env`):
  - A consent-yes item with an unknown layout gets its draft filled, `meta.ai` set, `looksFine` false in `GET /me/personal/inbox`, and the queue row deleted.
  - **The prompt is masked:** the captured fetch body has no account digits beyond the last 4, no balance value, and no `NGUYEN`.
  - **Fallback:** Gemini 429 → Groq is called and its result applied, with two `personal_capture_ai_calls` rows (`ok` 0 and 1) and no user id column.
  - **All fail:** `attempts = 1`, the item is untouched, and after a third failing run the queue row is gone.
  - **consent revoked mid-queue:** the row is queued, consent is set to `no` through the DB only (bypassing the route's delete), and the run makes no fetch and deletes the row.
  - **partial batch output:** 3 items queued, the provider returns only `i: 0` and `i: 7`, so item 0 is applied and items 1 and 2 get `attempts = 1`.
  - Confirmed or dismissed items are skipped and their rows deleted.
  - A run over 40 queued items for one user processes 10 of them.
- [ ] **Step 3: Run the tests.** Expected: FAIL.
- [ ] **Step 4: Implement** the files above and the cron entry. Add `GROQ_API_KEY` and `GROQ_MODEL` to `docs/setup.md` §4.5 and `.dev.vars.example` if present.
- [ ] **Step 5: Run the tests again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(capture): hourly AI reading of problem items (#121)`.

### Task 7: Sample delivery to the Google Sheet

**Files:**
- Modify: `apps/api/src/capture/samples.ts` (add delivery), `libs/api/db/src/env.ts` (`CAPTURE_SAMPLES_WEBHOOK_URL?`, `CAPTURE_SAMPLES_TOKEN?`), `apps/api/src/index.ts`, `docs/setup.md` (new §4.11, modelled on §4.8)
- Create: `scripts/capture-samples-apps-script.gs` (modelled on `scripts/feedback-apps-script.gs`; columns: id, createdAt, source, fingerprint, reason, correctedFields, maskedText)
- Test: `apps/api/test/capture-samples-deliver.test.ts`

**Interfaces:**
- `deliverSamples(env: Env, ids: string[]): Promise<void>` and `retryUndeliveredSamples(env: Env, now: Date): Promise<void>`. These mirror `apps/api/src/feedback/deliver.ts`: POST `{ token, rows }`, set `delivered_at` on a 2xx, never throw, batch 50. Retry also deletes delivered rows older than 30 days.

- [ ] **Step 1: Write failing tests.** With the URL unset, nothing is fetched and the rows stay. A 2xx marks the rows delivered, and the posted rows have exactly the seven columns above (no user id). A 500 leaves them undelivered. Delivered rows older than 30 days are purged.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement** the code, the script and the docs, and add `retryUndeliveredSamples` to the `45 * * * *` branch.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(capture): deliver shared samples to Google Sheet (#121)`.

### Task 8: MacroDroid file builder (BLOCKED until the owner's phone export arrives)

**Files:**
- Create: `libs/shared/core/src/capture/macro.ts`, `.../__fixtures__/golden.mdr` (owner export already committed: `__fixtures__/owner-export.macro`). **Spec §3 "Phone findings" overrides this task where they differ: the download is a minimal `.mdr`, the If is inverted, `m_ignoreOngoing: true`, and the endpoint rejects unfilled `{…}` package lines.**
- Modify: `libs/shared/core/src/capture/lineBody.ts` (time format per the export), `apps/api/src/capture/consent.ts` (validate apps against the list), spec §3 (record the answers)
- Test: `libs/shared/core/src/capture/__tests__/macro.test.ts`

**Interfaces:**
- `interface AndroidCaptureApp { pkg: string; name: string; kind: 'bank' | 'wallet' | 'shop' }`. `ANDROID_CAPTURE_APPS: AndroidCaptureApp[]`: the research list from the issue comment, plus `com.shopee.vn`, `com.beeasy.toppay`, `com.grabtaxi.passenger` and `com.samsung.android.spay`, with packages corrected from the export. No investment apps.
- `buildCaptureMacro(args: { endpoint: string; secret: string; apps: AndroidCaptureApp[]; name: string }): string`: returns the JSON text of the `.macro` file, built from the owner's export shape: a notification trigger (chosen packages, ignore ongoing, suppress multiples), an HTTP POST with `text/plain` and the line body `cc-md1\n{pkg}\n{time}\n{title}\n{text}` using the export's magic-text syntax, the retry the export shows (3 tries over ~30 min), and a manual test trigger that posts `cc.test`.

- [ ] **Step 0: Gate.** Do not start until the owner has supplied the export. Record in spec §3: the magic-text syntax, the time variable and its format, whether opening the file imports directly, whether the free tier is enough, and the real package names.
- [ ] **Step 1: Write failing tests.** `buildCaptureMacro` for 2 apps deep-equals `golden.macro` (the endpoint and secret are placeholders). The output parses as JSON and contains the secret exactly once. The test trigger's body has line 2 = `cc.test`. Feeding the body template (with sample values substituted) through `parseCaptureLineBody` round-trips.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement**, and update `parseCaptureLineBody` to parse the real time format (Task 2 tests must still pass. If the format differs from epoch ms, *add* a new case rather than editing the old test).
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(capture): MacroDroid file builder from owner export (#121)`.

### Task 9: Screens: consent sheet, settings rows, Android checklist, inbox "Thử"

Before building, run `/impeccable` per the issue. Read `DESIGN.md` and `PRODUCT.md`.

**Files:**
- Modify: `libs/web/platform/src/index.tsx` (add **optional** `saveFile?(blob: Blob, fileName: string): Promise<'saved' | 'cancelled' | 'failed'>`. It is optional so the existing `device-consent.test.ts` platform literal still typechecks), `libs/web/platform/src/browser.ts` (anchor + object-URL download), `apps/zalo/src/platform/zaloMiniApp.ts` (returns `'failed'`), `libs/web/screens/src/test/fakePlatform.ts` (records `saveFile`; helper, not a test)
- Create: `libs/web/screens/src/components/capture/ConsentSheet.tsx`, `libs/web/screens/src/screens/AndroidSetupScreen.tsx`
- Modify: `libs/web/screens/src/App.tsx` (route `/settings/capture/android` inside `PersonalRoute`), `CaptureKeysScreen.tsx` (rows "Cài cho Android (MacroDroid)" `data-testid="capture-android-row"` and "Chia sẻ dữ liệu" `data-testid="capture-consent-row"`), `InboxScreen.tsx` (empty-state link `data-testid="inbox-android-setup-link"`), `components/inbox/InboxRow.tsx` ("Thử" `Pill` `data-testid="inbox-test-pill"`, no confirm action for `meta.test`), `libs/web/i18n/src/vi.ts` + `en.ts`
- Test: `libs/web/screens/src/screens/__tests__/android-setup-screen.test.tsx`, `.../components/__tests__/consent-sheet.test.tsx`, `.../components/__tests__/inbox-test-item.test.tsx`

**Interfaces:**
- Consumes: the hooks from Task 3, the `useCreateCaptureKey`/`useRevokeCaptureKey` hooks from `captureKeys.ts`, and `buildCaptureMacro` + `ANDROID_CAPTURE_APPS` from Task 8.
- The checklist steps and done-state follow spec §8.2:
  - Step 1: checkboxes `data-testid="android-app-<pkg>"`, none ticked, saved through `useSetCaptureApps`, and a collapsed summary.
  - Step 2: opens `ConsentSheet`.
  - Step 3: `data-testid="android-download"`. Creates a key named `MacroDroid · DD/MM`, builds the file with `window.location.origin + '/api/capture/items'`, calls `platform.saveFile`, and on `'failed'` or a missing `saveFile` shows the "open CoinCrew in Chrome on your phone" note. Afterwards it offers to revoke older keys whose name starts with `MacroDroid ·`.
  - Steps 4–5: text + screenshot placeholders. The Samsung tip comes first.
  - Step 6: polls `useCaptureSetup` every 5 s for up to 2 min after the user taps "Tôi đã gửi thử". It shows success when `lastTestAt` is after the tap, and the troubleshooting note after 60 s.
  - Footer: the limits line.
- `ConsentSheet` (uses the `Sheet` wrapper) shows every C3 item, including the masked example and the server note. The buttons are `data-testid="consent-yes"` / `consent-no`.

- [ ] **Step 1: Write failing tests.**
  - Consent sheet: lists Gemini, Groq, training, Sheet and the server note, and Yes/No call the mutation with `yes`/`no`.
  - Checklist: no app ticked at first. The download is disabled until an app is chosen. Clicking download creates a key and calls `saveFile` with a `.macro` file whose text contains the chosen package. On the Zalo fake (`saveFile` → `'failed'`), the Chrome note shows. The test step shows success when `lastTestAt` changes.
  - Inbox: a `meta.test` item shows the "Thử" pill and no confirm button.
  - Settings: both rows render, and the consent row shows the current state.
- [ ] **Step 2: Run** `npx vitest run libs/web/screens/src/screens/__tests__/android-setup-screen.test.tsx` (and the other two). Expected: FAIL.
- [ ] **Step 3: Implement** at phone width 375px first, with `min-h-11` targets and `text-base` fields.
- [ ] **Step 4: Run the tests again,** then `npm test`, `npm run typecheck -- --skip-nx-cache` and `npm run lint`. Expected: PASS.
- [ ] **Step 5: Run impeccable critique, then audit, and fix the findings** (per the owner's standing rule).
- [ ] **Step 6: Commit** `feat(web): Android capture checklist, consent sheet and test items (#121)`.

### Task 10: End-to-end, real-phone check, real fixtures

**Files:**
- Create: `e2e/android-capture.spec.ts`, `libs/shared/core/src/capture/__fixtures__/owner-phone.ts` (real samples with personal details replaced), and entries in `BUILTIN_CAPTURE_TEMPLATES` for each owner-confirmed layout, each with a fixture test
- Modify: spec §3 and §8 (screenshots recorded), `scripts/seed-local.mjs` (seed consent + a test item if useful for the tunnel)

- [ ] **Step 1: Write the e2e test** (`npm run build` first, then `npm run e2e -- e2e/android-capture.spec.ts`). It goes from settings → Android row → tick 2 apps → consent yes → download (assert the file is saved) → POST a `cc.test` line body with the new key → the success state is shown → the inbox shows the "Thử" item with only dismiss.
- [ ] **Step 2: Run it.** Expected: PASS. Then run the `golden-path` and `walkthrough` specs and expect them to PASS.
- [ ] **Step 3: Owner's phone check over the tunnel** (per the memory rule: Orca worker launches the tunnel from the main worktree). Install the downloaded file, make a real bank transfer and a real wallet tap, and check that each lands in the inbox with the right amount and direction. Capture screenshots into the guide and replace the placeholders.
- [ ] **Step 4: Add real-sample fixtures and built-in formats** from the owner's confirmed notifications, each read correctly for a user with no templates, with `trusted: false`.
- [ ] **Step 5: Full verification:** `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`, e2e. All must PASS.
- [ ] **Step 6: Commit** `test(capture): e2e, real-phone fixtures and built-in formats (#121)`, then push and open a PR into `main`.

## Order and parallelism

Tasks 1 → 2 → 3 → 4 → 5 → 6 → 7 are sequential (shared files: `ingest.ts`, `api-types.ts`). Task 8 waits for the owner's export and can run any time after Task 2. Task 9 needs Tasks 3 and 8 (parts of 9 not involving the download can start after Task 3). Task 10 is last.
