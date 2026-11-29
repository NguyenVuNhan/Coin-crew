# Review inbox, capture keys and message learning — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. In this repo each task runs as an Orca worker per the `gemini-execution` skill (routine → Hydrogen, complex → Neon). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One "Chờ xác nhận" inbox for outside transactions and #117 planned items, fed by capture keys through one endpoint that learns each bank's message format, with duplicate flags and a credit-card check.

**Architecture:** Pure parsing, matching and guessing live in `@cc/core` (`libs/shared/core/src/capture/`), unit-tested against the research samples. The API stores inbox items as `personal_planned_items` rows of `kind = 'capture'` plus new tables (migration 0041), registers a `capture` handler in #117's `plannedKinds`, and mounts `POST /api/capture/items` before the device middleware. The web app adds an inbox screen, reuses the entry form for fix-then-confirm, and adds settings for keys and learned data.

**Tech Stack:** Cloudflare Workers, Hono 4, D1 + Drizzle 0.45, vitest with `@cloudflare/vitest-plugin` (API) and Testing Library (web), React + React Query, Tailwind v4 + shadcn wrappers in `@cc/web-ui`.

**Spec:** `docs/superpowers/specs/2026-11-29-review-inbox-and-capture-keys-design.md` (decision ids I*, D*, K*, C* and §§ below refer to it). Research fixtures: `docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md`.

## Global Constraints

- Additive only: migration `apps/api/migrations/0041_personal_capture.sql` creates tables and indexes only; `libs/api/db/src/schema.ts` kept in step by hand; never run `drizzle-kit generate`.
- Do not edit: `libs/api/db/src/commit.ts`, `computeBalances`/`computeShares`/`suggestTransfers`, `apps/api/src/trips/snapshot.ts`, `apps/api/src/me/{balances,settle,ledger}.ts`, `libs/api/auth/src/device.ts`, expense and payment routes. Importing from them is allowed.
- Never edit or delete an existing test. In particular `recurring-home-row.test.tsx` and `category-icon-and-wallet-form.test.tsx` must pass unchanged.
- ≤ 50 D1 queries per request; each new route carries a `// Query cost: N` comment like `planned.ts`.
- Every new session route uses `requirePersonal`; the capture endpoint uses `isPersonalAreaOn(db, ownerId)`.
- Money: integers in the currency's smallest unit (use `libs/shared/core/src/currency.ts` minor-unit helpers); never floats.
- Vietnamese first, English second in `libs/web/i18n/src/{vi,en}.ts`; every new Vietnamese line ends with `// REVIEW`.
- UI: wrappers first (`Sheet`, `Button`, `Pill`, `Amount`, `Snackbar`, `InlineError`, `Skeleton`, `Icon`), theme colours only, `min-h-11` touch targets, `text-base` fields, money `tabular-nums`, phones first at 375px. Tests select by `fsl-*` classes and `data-testid`.
- No push, SMS or email; no AI service; no market price feed.
- Names: `capture`, `inbox`; never "ledger".
- Commands: `npm test`, `npm run typecheck`, `npm run lint` (through Nx), `npm run e2e -- golden-path`, `npm run e2e -- walkthrough`.
- Implementers may add tests, never run them; the planner runs every verification step.

## Review Focus

1. **Shortcut retries racing** (two identical POSTs in the same second): the second must answer 200 `duplicate: true`, never 500 from the unique index. Test in Task 6.
2. **Amounts written the Vietnamese way in explicit fields** (`"85.000"`, `"85,000"`, `"1.234.567"`, `"12.50"` with `currency: "USD"`): parsed to 85000, 85000, 1234567, 1250. Test in Task 2.
3. **`occurred_at` without an offset** (`2026-11-29T19:40`) is Vietnam time, and day grouping and `due_on` use the Vietnam date (23:30 UTC on the 28th is the 29th). Tests in Task 6 and Task 10.
4. **Batch confirm with one bad item** (already resolved, archived wallet, missing category): the others are still confirmed and the response lists per-item results. Test in Task 7.
5. **The key's owner turns the personal area off, or the key is revoked between two calls:** the next call gets 403 / 401 immediately (no caching). Test in Task 6.

---

### Task 1: Migration 0041 and schema

**Files:**
- Create: `apps/api/migrations/0041_personal_capture.sql`
- Modify: `libs/api/db/src/schema.ts` (append after `personalEventGroups`)
- Test: `apps/api/test/schema-personal-capture.test.ts`

**Interfaces:**
- Produces Drizzle tables: `personalCaptureKeys`, `personalCaptureRaw`, `personalCaptureTemplates`, `personalCaptureAccounts`, `personalMerchantMemory`, `personalCaptureFlags`, `personalCaptureSeen`, `personalCaptureCounters`, `personalWalletCredit`.

Columns (SQL names; all `user_id` columns `REFERENCES users(id) ON DELETE CASCADE`, wallet and item references cascade):
- `personal_capture_keys`: id PK, user_id, name, key_hash UNIQUE, last4, created_at, last_used_at NULL, revoked_at NULL; index (user_id).
- `personal_capture_raw`: item_id PK → personal_planned_items(id), user_id, raw_text, expires_at; index (expires_at).
- `personal_capture_templates`: id PK, user_id, source, fingerprint, slots (JSON text), kind CHECK IN ('payment','incoming','not_payment'), uses INT DEFAULT 0, corrections INT DEFAULT 0, streak INT DEFAULT 0, last_used_at; UNIQUE (user_id, source, fingerprint); index (user_id, source).
- `personal_capture_accounts`: user_id, source, last4, wallet_id → personal_wallets(id), updated_at; PK (user_id, source, last4).
- `personal_merchant_memory`: user_id, merchant_key, bucket CHECK IN ('morning','midday','evening','night'), category_id NULL, wallet_id NULL, count INT, updated_at; PK (user_id, merchant_key, bucket, category_id, wallet_id) — use '' for null in the key columns.
- `personal_capture_flags`: item_id → planned item, match_kind CHECK IN ('transaction','item','group_expense','group_payment'), match_id, created_at; PK (item_id, match_kind, match_id).
- `personal_capture_seen`: user_id, ref_key, seen_at; PK (user_id, ref_key).
- `personal_capture_counters`: scope (`key:<id>` or `user:<id>`), window (`m:YYYY-MM-DDTHH:MM` or `d:YYYY-MM-DD`), count INT; PK (scope, window).
- `personal_wallet_credit`: wallet_id PK → personal_wallets(id), user_id, credit_limit INT NULL, reported_value INT NULL, reported_at NULL, updated_at.

- [ ] **Step 1: Write the failing test** `schema-personal-capture.test.ts` — "creates the capture tables": for each of the 9 table names, `SELECT name FROM sqlite_master WHERE type='table' AND name=?` returns a row; "key_hash is unique": inserting two keys with the same hash throws; "template kind is checked": kind `'x'` throws. Follow `schema-personal-recurring.test.ts`.
- [ ] **Step 2: Run** `npm test -w @cc/api -- schema-personal-capture` → FAIL (no such table).
- [ ] **Step 3: Write the SQL** in the style of `0038_personal_recurring.sql` (`--> statement-breakpoint` between statements) and the matching Drizzle tables.
- [ ] **Step 4: Run** the same command → PASS; `npm run typecheck` → no errors.
- [ ] **Step 5: Apply locally** `npx wrangler d1 migrations apply fsl --local` (in `apps/api`) → "0041_personal_capture.sql ✅". Do not commit the migration until the owner says (memory: hand-written migrations).
- [ ] **Step 6: Commit** `feat(api): capture tables (0041) for the review inbox (#118)`.

### Task 2: Core — normalise and tokenise

**Files:**
- Create: `libs/shared/core/src/capture/tokens.ts`, `libs/shared/core/src/capture/index.ts`, `libs/shared/core/src/capture/__fixtures__/samples.ts`
- Modify: `libs/shared/core/src/index.ts` (`export * from './capture';`)
- Test: `libs/shared/core/test/capture-tokens.test.ts`

**Interfaces:**
- Produces:
  - `type CaptureTokenType = 'WORD' | 'SEP' | 'MONEY' | 'INT' | 'ACCOUNT' | 'DATE' | 'TIME' | 'TEXT'`
  - `interface CaptureMoney { value: number; currency: string | null; sign: -1 | 0 | 1; decimals: boolean }`
  - `interface CaptureToken { type: CaptureTokenType; text: string; folded: string; money?: CaptureMoney; date?: string /* YYYY-MM-DD */; time?: string /* HH:MM */ }`
  - `normaliseCaptureText(title: string | null, body: string): string`
  - `foldVi(s: string): string` (lower-case, strip diacritics, đ→d)
  - `tokenizeCapture(text: string, opts?: { dateOrder?: 'dmy' | 'mdy' }): CaptureToken[]`
  - `parseAmountField(v: string | number, currency: string): number | null` (explicit endpoint field → smallest unit)
  - `CAPTURE_SAMPLES: { id: string; bank: string; source: string; text: string; expect: { amount: number | null; currency: string | null; direction: 'out' | 'in' | null; balance?: number; merchant?: string; notPayment?: boolean } }[]` — one entry per sample in research §1 (keep the research's verbatim/reconstructed mark in `id`, e.g. `vcb-debit-verbatim`).

Rules are spec §6.1–6.2; specifics: NBSP U+00A0, U+202F, U+2007 → space; NFC; `;` between date and time splits; footer drop for lines starting `LH ` or containing `║`; MONEY needs a currency (`VND|VNĐ|đ|₫|USD|EUR|…` before or after, also glued like `023901788VND` only when the digits are grouped), or a sign with grouped thousands, or an amount cue in the previous two tokens; 3-digit groups with `,` or `.` are thousands; a final 2-digit group is a fraction.

- [ ] **Step 1: Write failing tests** in `tokens.test.ts`:
  - `normaliseCaptureText('Nhận tiền', 'Số tiền 10.000 đ')` === `'Nhận tiền
Số tiền 10.000 đ'`; NFD input `'Số dư'.normalize('NFD')` comes out NFC.
  - `tokenizeCapture('TK 0011****1234 -85,000VND luc 19:40 29/11/2026')` types === `['WORD','ACCOUNT','MONEY','WORD','TIME','DATE']`, money `{ value: 85000, currency: 'VND', sign: -1 }`, date `'2026-11-29'`, time `'19:40'`.
  - `'-50 000 VND'` → MONEY 50000 sign -1 (VPBank).
  - `'7.30 USD'` → MONEY 730 USD decimals true; `'1,234,567.00 VND'` → 1234567.
  - `'LH 18008180'` produces no MONEY; `'260213001785313'` is INT.
  - `'16/09/26;20:30'` → DATE `2026-09-16`, TIME `20:30`; with `dateOrder: 'mdy'`, `'09/16/2026'` → `2026-09-16`.
  - `parseAmountField('85.000','VND')` 85000; `('85,000','VND')` 85000; `('1.234.567','VND')` 1234567; `('12.50','USD')` 1250; `(85000,'VND')` 85000; `('0','VND')` 0; `('abc','VND')` null. (Review Focus 2)
  - Every `CAPTURE_SAMPLES` text tokenises without throwing and, when `expect.amount` is set, contains a MONEY token with that value.
- [ ] **Step 2: Run** `npm test -w @cc/core -- capture-tokens` → FAIL.
- [ ] **Step 3: Implement** the functions above; build the fixture file from the research document.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): capture text normaliser and tokeniser (#118)`.

### Task 3: Core — templates: guess, read, align, learn

**Files:**
- Create: `libs/shared/core/src/capture/cues.ts`, `libs/shared/core/src/capture/templates.ts`
- Test: `libs/shared/core/test/capture-templates.test.ts`

**Interfaces:**
- Consumes: Task 2 tokens.
- Produces:
  - `type CaptureRole = 'amount' | 'balance' | 'available_credit' | 'account' | 'merchant' | 'date' | 'time'`
  - `interface CaptureSlot { type: CaptureTokenType; fixed?: string /* folded text, WORD/SEP only */; role?: CaptureRole }`
  - `type CaptureKind = 'payment' | 'incoming' | 'not_payment'`
  - `interface CaptureTemplate { id: string; source: string; fingerprint: string; slots: CaptureSlot[]; kind: CaptureKind; uses: number; corrections: number; streak: number; dateOrder?: 'dmy' | 'mdy' }`
  - `interface ParsedCapture { amount: number | null; currency: string | null; direction: 'out' | 'in' | null; merchant: string | null; accountLast4: string | null; balance: number | null; date: string | null; time: string | null; notPayment: boolean; templateId: string | null; trusted: boolean }`
  - `skeletonOf(tokens: CaptureToken[]): CaptureSlot[]`, `fingerprintOf(source: string, slots: CaptureSlot[]): string` (FNV-1a 64-bit hex over `source + '' + slots` serialised; pure, no crypto)
  - `guessCapture(tokens: CaptureToken[]): ParsedCapture` (spec §6.4; `templateId: null, trusted: false`)
  - `parseCapture(source: string, text: string, templates: CaptureTemplate[]): ParsedCapture` (exact fingerprint → read; else best `alignScore` ≥ 0.8 → read; else guess)
  - `alignScore(slots: CaptureSlot[], tokens: CaptureToken[]): number` (fixed tokens matched in order / fixed tokens in template; never aligns across a `SEP` mismatch)
  - `learnCapture(args: { source: string; text: string; existing: CaptureTemplate | null; confirmed: { amount: number; currency: string; direction: 'out' | 'in'; merchant: string | null }; walletHasLimit: boolean }): { template: Omit<CaptureTemplate, 'id'>; corrected: boolean }`
  - `learnNotPayment(source: string, text: string, existing: CaptureTemplate | null): Omit<CaptureTemplate, 'id'>`
  - `TRUST_STREAK = 3`, `ALIGN_THRESHOLD = 0.8`, `MAX_TEMPLATES_PER_SOURCE = 20`
- Cue and blocklist word lists in `cues.ts`, copied from research §3.3 (folded forms).

Learning rules (spec §6.5): bind `amount` to the MONEY whose value equals `confirmed.amount` (or equals the original foreign amount when currencies differ); another MONEY after a balance cue → `available_credit` if `walletHasLimit` else `balance`; ACCOUNT → `account`; TEXT → `merchant`. `corrected` is true when the parse from `existing` differed from `confirmed` in amount, direction or merchant; then `streak = 0`, `corrections + 1`, else `streak + 1`. `uses + 1` always. Widening: when `existing` matched by alignment, the differing stretch becomes one TEXT slot.

- [ ] **Step 1: Write failing tests:**
  - "guess reads a VCB debit": `guessCapture(tokenizeCapture(<vcb sample>))` → amount 85000, direction 'out', balance 23400000, accountLast4 '1234', merchant 'GRAB*FOOD 8821 HCM'.
  - "VIB: signed balance is not the amount": VIB sample → amount 71000, balance 2429000.
  - "OTP is not a payment": VCB OTP sample → `notPayment: true`.
  - "MoMo sentence direction": `'Bạn đã thanh toán 75.000đ cho Highlands Coffee'` → amount 75000, out, merchant 'Highlands Coffee'; `'Nhận tiền chuyển khoản từ NGUYEN VAN B
Số tiền 10.000 đ'` → in.
  - "ACB learns that GD is the memo": guess may be wrong; after `learnCapture` with the true values, `parseCapture` on a second ACB message with a different amount and memo returns the true values and `templateId` set.
  - "trust after 3 clean confirms": three `learnCapture` calls with matching parses → `streak 3`, and `parseCapture(...).trusted === true`; a fourth with a different merchant → `corrected: true, streak 0`.
  - "a reworded message aligns and widens": template from VCB sample; same message with an extra word in the memo → `alignScore ≥ 0.8`, parsed by the template.
  - "different shapes do not align": VCB template vs MoMo sentence → `alignScore < 0.8`.
  - "every fixture": for each `CAPTURE_SAMPLES` entry, learn once from its `expect` then parse the same text → equals `expect` (amount, currency, direction, balance and merchant when given, notPayment).
- [ ] **Step 2: Run** `npm test -w @cc/core -- capture-templates` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): capture template learning (#118)`.

### Task 4: Core — merchant memory, duplicates, "looks fine"

**Files:**
- Create: `libs/shared/core/src/capture/match.ts`
- Test: `libs/shared/core/test/capture-match.test.ts`

**Interfaces:**
- Produces:
  - `merchantKey(s: string): string` (spec §5)
  - `type TimeBucket = 'morning' | 'midday' | 'evening' | 'night'`; `timeBucket(time: string | null): TimeBucket | null` (05–10:59 morning, 11–13:59 midday, 14–20:59 evening, else night)
  - `interface MemoryRow { bucket: TimeBucket; categoryId: string | null; walletId: string | null; count: number }`
  - `guessFromMemory(rows: MemoryRow[], bucket: TimeBucket | null): { categoryId: string | null; walletId: string | null; clue: { total: number; categoryId: string; byBucket: boolean } | null }`
  - `interface DupCandidate { kind: 'transaction' | 'item' | 'group_expense' | 'group_payment'; id: string; amount: number; currency: string; walletId: string | null; at: string /* ISO */; hasTime: boolean; direction: 'out' | 'in' }`
  - `isLikelyDuplicate(item: Omit<DupCandidate, 'kind' | 'id'>, c: DupCandidate): boolean` (spec D2, D6; `group_payment` only matches `in` items, `group_expense` only `out`)
  - `DUP_DAY_WINDOW_MS = 86_400_000`, `DUP_TIME_WINDOW_MS = 600_000`
  - `looksFine(i: { trusted: boolean; explicitFields: boolean; walletId: string | null; categoryId: string | null; flagged: boolean; currency: string; walletCurrency: string | null; amount: number | null }): boolean` (spec I4)
- [ ] **Step 1: Write failing tests:** `merchantKey('GRAB*FOOD 8821 HCM') === 'GRAB FOOD'`; `merchantKey('Highlands Coffee - Lê Lợi')` → `'HIGHLANDS COFFEE'`; memory picks the bucket's top choice and falls back to overall; D2 matches at 23h apart and not at 25h; 10-minute rule when both `hasTime` and both from capture; different currency never matches; `group_expense` ignores an incoming item; `looksFine` false for each failing condition in I4, true when all hold.
- [ ] **Step 2: Run** `npm test -w @cc/core -- capture-match` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): merchant memory, duplicate rule, looks-fine (#118)`.

### Task 5: API — capture keys (management and auth)

**Files:**
- Create: `apps/api/src/personal/captureKeys.ts`
- Modify: `apps/api/src/personal/routes.ts` (mount `captureKeyRoutes()`), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-capture-keys.test.ts`

**Interfaces:**
- Produces (core types): `CaptureKeyView { id: string; name: string; last4: string; createdAt: string; lastUsedAt: string | null }`, `CaptureKeysResponse { keys: CaptureKeyView[] }`, `CaptureKeyCreated { key: CaptureKeyView; secret: string }`.
- Routes (all `requirePersonal`): `GET /me/personal/capture/keys` (active only), `POST /me/personal/capture/keys { name }` → 201 `CaptureKeyCreated` (name 1–40 chars; 422 `TOO_MANY_KEYS` at 10 active), `POST /me/personal/capture/keys/:id/revoke` → 204.
- `export async function authenticateCaptureKey(db: Db, header: string | undefined): Promise<{ keyId: string; userId: string }>` — throws `ApiError('BAD_KEY', 401)`; SHA-256 via `crypto.subtle`; no cache.
- Secret: `'cck_' + base64url(32 random bytes)`.
- [ ] **Step 1: Write failing tests:** create returns a secret starting `cck_` and the stored row holds only its hash (`SELECT key_hash` ≠ secret; no column contains the secret); list shows name, last4, createdAt, no secret; revoke hides it and `authenticateCaptureKey` then throws 401; 11th key → 422; a second account cannot list or revoke the first's keys (404); switch off → 403 on all three.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-capture-keys` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): capture keys (#118)`.

### Task 6: API — the capture endpoint

**Files:**
- Create: `apps/api/src/capture/routes.ts`, `apps/api/src/capture/ingest.ts`
- Modify: `apps/api/src/app.ts` (add `app.route('/api', captureRoutes());` **between** `app.get('/api/health', …)` and `app.use('/api/*', deviceMiddleware)`), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/capture-endpoint.test.ts`, `apps/api/test/capture-key-forbidden.test.ts`

**Interfaces:**
- Consumes: `authenticateCaptureKey` (Task 5), `parseCapture`, `parseAmountField`, `normaliseCaptureText`, `merchantKey`, `guessFromMemory`, `isLikelyDuplicate`, `looksFine` (Tasks 2–4).
- Produces (core types): `CaptureItemInput` (spec K3 fields, camel-cased in TS: `source, rawText?, externalRef?, amount?, currency?, occurredAt?, merchant?, walletHint?, direction?`), `CaptureItemResult { id: string; duplicate: boolean }`; `CaptureDraft` (stored in `personal_planned_items.draft` for `kind = 'capture'`): `{ type: 'expense' | 'income' | null; amount: number | null; currency: string | null; walletId: string | null; categoryId: string | null; merchant: string | null; occurredAt: string; note: null; tags: [] }`; `CaptureMeta` (in `meta`): `{ source: string; templateId: string | null; trusted: boolean; explicitFields: boolean; notPayment: boolean; accountLast4: string | null; balance: number | null; merchantKey: string | null; clue: … | null; needsAmount: boolean }`.
- `export async function ingestCapture(db: Db, owner: { userId: string; keyId: string }, input: CaptureItemInput, now: Date): Promise<CaptureItemResult>` in `ingest.ts` (route only parses, authenticates and calls it; Task 7 and #119 reuse it).

Flow (spec K3–K7, D1–D2, I2, I11, I12): validate body (≤ 8 KB → 413; `rawText` ≤ 2000; either `rawText` or `amount`; explicit amount ≤ 0 → 400 naming `amount`) → `authenticateCaptureKey` → `isPersonalAreaOn` (403 `PERSONAL_OFF`) → counters upsert for `key:min`, `key:day`, `user:day` (limits 30 / 300 / 1000 → 429 with `retry_after` seconds) → `ref_key = source + ':' + externalRef`, else `'h:' + fingerprint-hash(normalised text + occurredAt minute)` → if in `personal_capture_seen` or an existing planned row → `{ id, duplicate: true }` → load the source's templates, account hints, memory for the merchant key → parse, guess wallet (`walletHint` name match → account hint → linked bank (`personal_wallet_options.linked_bank_code` matched to the source's bank) → memory) and category (memory) → duplicate candidates (confirmed transactions, waiting capture items, group expenses the owner paid via `groupShares` helpers imported read-only, group payments received) → one `db.batch`: insert planned row (`INSERT … ON CONFLICT DO NOTHING`; if no row inserted, return the existing id with `duplicate: true`), raw row (`expires_at = now + 60 days`), flags, `last_used_at`. `occurredAt` without offset is read as UTC+7; `due_on = vnDate(occurredAt)`. Errors use `{ error: { code, message } }` with Vietnamese `message`.

- [ ] **Step 1: Write failing tests** (`capture-endpoint.test.ts`):
  - "adds an item": POST with a VCB raw text → 200 `{ id, duplicate: false }`; `GET /me/personal/planned` (owner session) includes one `kind 'capture'` item with draft amount 85000.
  - "same item twice is stored once": two POSTs with the same `externalRef` → second `duplicate: true`, same id; `Promise.all` of two identical POSTs → both 200, one row. (Review Focus 1)
  - "no devices row": `SELECT COUNT(*) FROM devices` unchanged after a POST.
  - "bad input": missing both rawText and amount → 400 `BAD_INPUT`; `amount: 0` → 400; 9 KB body → 413; unknown field ignored → 200.
  - "limits": 31st call in one minute → 429 with `retry_after`.
  - "revoked or personal off": revoke, next call 401; switch off, next call 403. (Review Focus 5)
  - "Vietnam date": `occurredAt '2026-11-28T23:30:00Z'` → `due_on '2026-11-29'`; `'2026-11-29T19:40'` → `due_on '2026-11-29'`. (Review Focus 3)
  - "waiting item moves nothing": wallet balance, `/reports`, `/budgets/progress` unchanged after a POST.
  - "flags a duplicate": a confirmed 85000 expense at 19:30 on the same wallet, then a POST at 19:40 → item has a flag `transaction`; a group expense the owner paid 300000 yesterday, POST 300000 → flag `group_expense`.
  - "raw text stored": `personal_capture_raw` row exists with `expires_at` 60 days later.
- [ ] **Step 2: Write failing tests** (`capture-key-forbidden.test.ts`): with `Authorization: Bearer <key>` and no cookie, each of these is 401/403/404 and changes nothing: `GET /api/me`, `GET /api/me/personal/planned`, `POST /api/me/personal/planned/:id/confirm`, `GET /api/me/personal/capture/keys`, `POST /api/me/personal/capture/keys`, `GET /api/trips`, `POST /api/me/personal/transactions`, `GET /api/me/personal/inbox` (one `it` each).
- [ ] **Step 3: Run** `npm test -w @cc/api -- capture-` → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; count queries in the happy path (log D1 calls in the test) ≤ 15.
- [ ] **Step 6: Commit** `feat(api): capture endpoint (#118)`.

### Task 7: API — inbox list, confirm, batch confirm, learning

**Files:**
- Create: `apps/api/src/personal/inbox.ts`
- Modify: `apps/api/src/personal/planned.ts` (register `capture` in `plannedKinds` by importing `captureKindHandler` from `inbox.ts`; no other change), `apps/api/src/personal/entryWrite.ts` (widen `EntryWriteOptions.source` to `'manual' | 'recurring' | 'capture'`), `apps/api/src/personal/routes.ts`, `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-inbox.test.ts`

**Interfaces:**
- Produces (core types): `InboxItemView = PlannedItemView & { capture: { draft: CaptureDraft; meta: CaptureMeta; hasRaw: boolean; flags: { kind: DupCandidate['kind']; id: string }[]; looksFine: boolean } | null; waitingDays: number }`, `InboxResponse { days: { date: string; items: InboxItemView[]; fineCount: number }[]; dismissed: InboxItemView[]; notPayment: InboxItemView[]; oldestWaitingDays: number }`, `BatchConfirmInput { ids: string[] }` (max 15), `BatchConfirmResult { results: { id: string; ok: boolean; code?: string }[] }`.
- Routes (`requirePersonal`): `GET /me/personal/inbox` (waiting items of all kinds grouped by Vietnam date, newest day first, newest first within a day; capture items with flags recomputed for D3 against transactions created since the item; dismissed of the last 30 days; `notPayment` section), `GET /me/personal/inbox/:id/raw` → `{ text }` or 404, `POST /me/personal/inbox/confirm-batch`.
- `captureKindHandler: PlannedKindHandler` — confirm builds the entry from `body.entry` or the draft (422 `NEEDS_AMOUNT` when amount is null), writes with `source: 'capture'`, `externalRef: item.refKey`, and adds statements: template upsert from `learnCapture` (when raw text exists), account hint upsert, merchant memory upsert, raw row delete.
- [ ] **Step 1: Write failing tests:**
  - "groups by day": items on 11-29 and 11-28 → `days[0].date === '2026-11-29'`; a #117 occurrence appears in its day too.
  - "confirm one moves money once": confirm a capture item → balance down 85000; item `confirmed`; raw row gone; `GET /planned` no longer lists it.
  - "fix then confirm": confirm with `entry` changing category and amount → transaction has them; memory row for the merchant key has the new category; template `corrections` 1.
  - "learns": after confirming three VCB items, the fourth POST's item has `meta.trusted true` and `looksFine true`.
  - "batch confirm": 3 fine + 1 already confirmed → results `ok` ×3, one `ALREADY_RESOLVED`; 16 ids → 422. (Review Focus 4)
  - "#117 list still works": `GET /me/personal/planned` still returns recurring items as before.
  - "private": second account → inbox empty, raw 404, batch on another's ids → each `NOT_FOUND`; switch off → 403.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-inbox` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; also `npm test -w @cc/api -- personal-planned personal-recurring` → PASS unchanged.
- [ ] **Step 5: Commit** `feat(api): inbox list, confirm and learning (#118)`.

### Task 8: API — dismiss, restore, duplicates, learned data

**Files:**
- Modify: `apps/api/src/personal/inbox.ts`, `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-inbox-resolve.test.ts`

**Interfaces:**
- Routes: `POST /me/personal/inbox/:id/dismiss { reason?: 'not_payment' | 'duplicate' }` (capture only; `not_payment` → `learnNotPayment`; raw deleted), `POST /me/personal/inbox/:id/restore` (dismissed within 30 days → waiting), `POST /me/personal/inbox/:id/resolve { matchKind, matchId, same: boolean }`, `GET /me/personal/inbox/learned` → `LearnedResponse { templates: { id; source; kind; uses; trusted: boolean; lastUsedAt }[]; accounts: { source; last4; walletId }[]; merchants: { merchantKey; categoryId; walletId; count }[] }`, `DELETE /me/personal/inbox/learned/templates/:id`, `…/accounts/:source/:last4`, `…/merchants/:merchantKey`, `GET /me/personal/inbox/dismissed-match?amount=&currency=&at=` → `{ item: InboxItemView | null }` (I7).
- Resolve "same" (D4/D5): `transaction` → copy exact time into the transaction when its date has no time, merchant into the note when empty, wallet when the transaction sits on the default wallet; `item` → keep the older, dismiss the newer; `group_expense` → item dismissed with `meta.alreadyInGroup = true` and, if the item has a wallet, move the group row via the existing per-user link write used by the row sheet (#114 §4.6; import, do not change group code). "Different" → delete that flag only.
- [ ] **Step 1: Write failing tests:** dismiss → in `dismissed`, raw gone, no balance change; restore → back in its day; dismiss with `not_payment` then POST the same shape → item lands in `notPayment`; resolve same for each match kind (balance changes exactly once; group expense unchanged, group row on the item's wallet); resolve different keeps both and clears the flag; learned list shows and deletes each kind; dismissed-match finds a dismissed 85000 within ±1 day and not at 2 days; second account gets 404 on every route.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-inbox-resolve` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): dismiss, restore and duplicate resolution (#118)`.

### Task 9: API — credit check, bank link, cleanup job

**Files:**
- Create: `apps/api/src/personal/walletCredit.ts`, `apps/api/src/capture/purge.ts`
- Modify: `apps/api/src/personal/wallets.ts` (accept `linkedBankCode?: string | null` on create/edit, writing `personal_wallet_options.linked_bank_code`; return it on the wallet view), `apps/api/src/capture/ingest.ts` (store `reported_value` when a parse has a balance and the wallet is known), `apps/api/src/index.ts` (call `purgeCapture(env, now)` in the default daily branch), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-wallet-credit.test.ts`, `apps/api/test/capture-purge.test.ts`

**Interfaces:**
- Routes: `PUT /me/personal/wallets/:id/credit { creditLimit: number | null }`, `GET /me/personal/wallets/:id/credit-check` → `CreditCheckView { show: boolean; reported: number | null; computed: number | null; reportedAt: string | null }` (C2/C3: `show` only when no waiting items on that wallet and `|reported − computed| > 1000`; computed = `creditLimit + balance` with a limit, else `balance`), `POST /me/personal/wallets/:id/credit-check/fix` (one adjustment entry as #114 §4.5) and `/dismiss` (clears `reported_value`).
- `purgeCapture(env: Env, now: Date): Promise<void>`: delete raw rows past `expires_at`; dismissed capture items older than 30 days → insert `ref_key` into `personal_capture_seen` then delete; seen rows older than 365 days; templates unused for 180 days; counter rows older than 2 days. Statement budget 45 per run, like `RECURRING_STATEMENT_BUDGET`.
- [ ] **Step 1: Write failing tests:** credit check hidden while an item waits, shown after confirm with a 250000 gap, hidden at 800 gap; fix writes one `source 'adjustment'` entry with `exclude_from_reports 1`; wallet create with `linkedBankCode 'VCB'` stored and returned; purge removes each class and a re-sent message whose dismissed row was purged still gets `duplicate: true`; second account 404.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-wallet-credit capture-purge` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): credit check, bank link, capture cleanup (#118)`.

### Task 10: Web — data access, copy, inbox screen, home row

**Files:**
- Create: `libs/web/data-access/src/inbox.ts`, `libs/web/screens/src/screens/InboxScreen.tsx`, `libs/web/screens/src/components/inbox/InboxRow.tsx`, `libs/web/screens/src/components/inbox/DuplicateSheet.tsx`
- Modify: `libs/web/screens/src/App.tsx` (`<Route path="/inbox" element={<PersonalRoute><InboxScreen /></PersonalRoute>} />`), `libs/web/screens/src/screens/SpendingBook.tsx` (recurring row), `libs/web/screens/src/screens/RecurringScreen.tsx` (an "Mở hộp chờ" row at the top of its waiting section when capture items wait), `libs/web/i18n/src/{vi,en}.ts` (an `inbox.*` namespace)
- Test: `libs/web/screens/src/screens/__tests__/inbox-screen.test.tsx`, `libs/web/screens/src/screens/__tests__/inbox-home-row.test.tsx`

**Interfaces:**
- Consumes: Task 7–8 routes and types.
- Produces hooks: `useInbox()`, `useConfirmBatch()`, `useDismissInboxItem()`, `useRestoreInboxItem()`, `useResolveDuplicate()`, `useInboxRaw(id)`, `useLearned()`, `useDeleteLearned()`, `useDismissedMatch(params)`; each mutation invalidates `PERSONAL_PLANNED_KEY` and the inbox key.

Home row (I1/I8, `recurring-home-row.test.tsx` unchanged): keep `book-recurring-row` and `book-recurring-count` as they are (the pill already counts every waiting item from `GET /planned`). The pill turns to the stronger `bg-warning-soft` style when any item waits more than 3 days. The row's `href` is `/inbox` when any `kind 'capture'` item waits, else `/recurring` (a pill cannot be its own link inside the row link: nested links are invalid HTML); the inbox header links to `/recurring`.

Inbox screen (spec §4.2 and §4a — follow §4a's layout exactly; computer ≥1024px is list + side panel with ↑/↓ and Enter; row actions use the existing swipe/hover row-actions component the other lists use; the side panel renders `<InboxItemPanel>` from Task 11, so in this task render a placeholder panel component file `components/inbox/InboxItemPanel.tsx` exporting `InboxItemPanel({ item }: { item: InboxItemView })` that shows the amount and a confirm button; Task 11 fills it in): `fsl-inbox` root; per day `data-testid="inbox-day-<date>"` with `inbox-day-confirm-<date>` ("Xác nhận K khoản ổn", hidden at K = 0); rows `inbox-row-<id>` with source, merchant, time, guess, `Pill` flags, "chờ N ngày" after 3 days; select mode (`inbox-select-toggle`, `inbox-select-confirm`, chunked by 15); swipe or menu dismiss with reason; folded `inbox-not-payment` and `inbox-dismissed` sections with restore; tapping a row opens `InboxItemSheet` (a `Sheet` wrapping `InboxItemPanel`) on phones, and selects the row into the side panel on computers; tapping a flag opens `DuplicateSheet` (side by side, "Cùng một khoản" / "Khác"). Group by `days` from the API (Vietnam dates computed server side).

- [ ] **Step 1: Write failing tests** (mock API like `recurring-home-row.test.tsx`): two days render newest first; "Xác nhận 3 khoản ổn" posts `confirm-batch` with only the fine ids; a flagged row has no tick; select 16 items → two requests (15 + 1); dismiss → item moves to dismissed; restore → back; DuplicateSheet "Cùng một khoản" posts `resolve` with `same: true`; home row href is `/inbox` with a capture item and `/recurring` without; with the personal switch off, `/inbox` shows nothing new (same as other personal routes).
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- inbox` → FAIL. **Step 3: Implement** (run `/impeccable` shaping first, per issue; real wrappers only). **Step 4: Run** → PASS, and `npm test -w @cc/web-screens -- recurring-home-row recurring-screen` → PASS unchanged.
- [ ] **Step 5: Commit** `feat(web): review inbox screen (#118)`.

### Task 11: Web — quick sheet / panel for an item, and the entry form for "Sửa thêm"

(Spec §4a quick sheet: implement `InboxItemPanel` fully — big editable amount, clue line, wallet and category chips reusing the entry form's pickers, "Xác nhận" posting `/planned/:id/confirm` with `entry`, links "Sửa thêm" → `/entries/new?planned=<id>`, "Xem tin gốc", "Bỏ qua"; duplicate variant with two stacked cards and "Cùng một khoản" / "Khác, giữ cả hai"; foreign-currency estimate note. Then the entry-form behaviour below for "Sửa thêm".)

**Files:**
- Modify: `libs/web/screens/src/screens/EntryPage.tsx` (the `?planned=` path), `libs/web/screens/src/components/PlannedItemCard.tsx` (only if a shared helper needs exporting), i18n files
- Create: `libs/web/screens/src/components/inbox/CaptureClue.tsx`, `libs/web/screens/src/components/inbox/InboxItemSheet.tsx`
- Modify: `libs/web/screens/src/components/inbox/InboxItemPanel.tsx` (from Task 10)
- Test: `libs/web/screens/src/screens/__tests__/entry-capture-confirm.test.tsx`

**Interfaces:**
- Consumes: `InboxItemView` from `useInbox()`; `useInboxRaw`, `useDismissedMatch`.
- Behaviour: for `kind 'capture'`, initialise type, amount, wallet, category, date and time (`occurredAt` in Vietnam time), note from the capture draft; save button "Xác nhận" posts `/planned/:id/confirm` with `entry`; `CaptureClue` (`data-testid="capture-clue"`) shows "5 lần gần nhất ở GRAB FOOD: Ăn uống"; "Xem tin gốc" (`capture-raw-link`) opens the raw text in a `Sheet`; foreign currency onto a VND wallet shows `capture-fx-estimate` with the amount pre-filled from the last rate used (from the wallet's most recent foreign-currency entry) and the original "12.50 USD" added to the note; `needsAmount` opens the keypad. On a plain new entry, after the amount is typed, `useDismissedMatch` shows `entry-dismissed-match` with "khôi phục" (I7).
- [ ] **Step 1: Write failing tests:** form pre-fills all fields for a capture item; confirm posts `entry` with the edited category; clue line text; raw sheet shows the text; USD item on VND wallet shows the estimate and note; a new 85000 entry with a dismissed match shows the restore line and tapping it posts `restore`; existing `planned-confirm-edit.test.tsx` passes unchanged.
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- entry-capture-confirm planned-confirm-edit` → FAIL (new only). **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(web): confirm captured items in the entry form (#118)`.

### Task 12: Web — settings (keys, learned), wallet form, credit prompt

**Files:**
- Create: `libs/web/screens/src/screens/CaptureKeysScreen.tsx` (route `/settings/capture` inside `PersonalRoute`), `libs/web/screens/src/components/inbox/CreditCheckPrompt.tsx`, `libs/web/data-access/src/captureKeys.ts` (`useCaptureKeys`, `useCreateCaptureKey`, `useRevokeCaptureKey`, `useWalletCredit`, `useSetWalletCredit`, `useCreditCheck`, `useFixCreditCheck`, `useDismissCreditCheck`)
- Modify: `libs/web/screens/src/components/PersonalSettingsMenu.tsx` (entry "Khoá nhập tự động"), `libs/web/screens/src/components/WalletForm.tsx`, `libs/web/screens/src/screens/WalletScreen.tsx` (render the prompt), `libs/web/screens/src/App.tsx`, i18n files
- Test: `libs/web/screens/src/screens/__tests__/capture-keys-screen.test.tsx`, `libs/web/screens/src/components/__tests__/wallet-form-bank-credit.test.tsx`, `libs/web/screens/src/components/__tests__/credit-check-prompt.test.tsx`

Wallet form (spec §4.6, owner): **create** mode never renders the text "Liên kết ngân hàng"/"Link to a bank"; choosing an icon `bank:<code>` sends `linkedBankCode: <CODE>` (upper-case, matching `BANKS[].code`) on submit. **Edit** mode shows a "Liên kết ngân hàng" row (`wallet-form-bank-link`) opening the existing `BankPickerSheet`, with clear. Both modes show "Hạn mức tín dụng" (`wallet-form-credit-limit`, optional, `text-base`, money keypad), saved through `PUT …/credit`.

- [ ] **Step 1: Write failing tests:** create key shows the secret once with a copy button and the list afterwards shows only name and last4; revoke asks for confirmation then removes the row; learned section lists and deletes a template; create wallet with VCB icon posts `linkedBankCode 'VCB'` and no "Liên kết ngân hàng" text is present; edit wallet shows `wallet-form-bank-link`; credit limit saves; prompt renders "VCB báo … CoinCrew tính …" with fix and skip when `show` and nothing when not; existing `category-icon-and-wallet-form.test.tsx` passes unchanged.
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- capture-keys-screen wallet-form-bank-credit credit-check-prompt category-icon-and-wallet-form` → FAIL (new only). **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(web): capture key settings, bank link and credit check (#118)`.

### Task 13: Whole-branch verification (planner)

- [ ] **Step 1:** `npm test` → all projects pass. `npm run typecheck` → 0 errors. `npm run lint` → 0 errors (Nx, not bare eslint).
- [ ] **Step 2:** `npm run e2e -- golden-path` and `npm run e2e -- walkthrough` → pass (builds first).
- [ ] **Step 3:** Manual check at 375px on the tunnel: post 10 items with `curl` and a fresh key, clear them in under a minute; check the Zalo shell renders `/inbox` the same.
- [ ] **Step 4:** Review the full diff against the spec's anti-goals (§2) and the Global Constraints; then the owner tests before any PR.
