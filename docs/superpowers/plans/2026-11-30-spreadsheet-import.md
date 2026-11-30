# Spreadsheet Import with Review (#119) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Per the owner's CLAUDE.md, each task runs as an Orca worker (gemini-execution skill); the planner reviews every diff and runs the tests.

**Goal:** The owner brings a Gemini-made (or any) spreadsheet of transactions into CoinCrew: read in the browser, checked (new / duplicate / unreadable), sent to the #118 inbox grouped by import, confirmed by the owner, and undoable as a whole.

**Architecture:** Pure parsing and mapping live in `@cc/core` (`libs/shared/core/src/import/`), shared by browser and Worker. The browser reads the file (xlsx via a lazy-loaded library, CSV/TSV by our own parser), maps rows, and sends only mapped fields to new routes under `/api/me/personal/imports`. The server stores rows as #118 capture items (`personal_planned_items`, `kind = 'capture'`, source `sheet`) plus new import tables; the existing inbox, duplicate rule and confirm path are extended, not duplicated.

**Tech Stack:** TypeScript, Hono on Cloudflare Workers + D1 (Drizzle), React + React Query, Tailwind v4/shadcn wrappers, Vitest (`@cloudflare/vitest-plugin` for the API), `read-excel-file` (new dependency, browser build, lazy-loaded).

**Spec:** `docs/superpowers/specs/2026-11-30-spreadsheet-import-design.md` (read it in full; section numbers below refer to it). Also read `docs/superpowers/specs/2026-11-29-review-inbox-and-capture-keys-design.md` (#118).

## Global Constraints

- Branch `feat/spreadsheet-import` off `main`; PR into `main`; never merge without the owner's test.
- Migration `apps/api/migrations/0042_personal_imports.sql`, hand-written SQL, **only CREATE TABLE / CREATE INDEX**; `libs/api/db/src/schema.ts` kept in step by hand. Never run `drizzle-kit generate`.
- Never edit or delete an existing test. Never edit: `libs/api/db/src/commit.ts`, `computeBalances`, `computeShares`, `suggestTransfers`, `apps/api/src/trips/snapshot.ts`, `apps/api/src/me/balances.ts`, `apps/api/src/me/settle.ts`, `apps/api/src/me/ledger.ts`, `libs/api/auth/src/device.ts`, expense and payment routes.
- ≤ 50 database queries per request. Part sizes: check ≤ 200 rows, send ≤ 50 rows, undo ≤ 15 transactions, confirm via existing batch (≤ 15).
- Allowance: **2,500 rows per user per day, 6,000 per day app-wide**, counted at send in `personal_capture_counters` with scopes `import:user:<userId>` and `import:all`, window `d:<yyyy-mm-dd UTC>`.
- Money: integers in the currency's smallest unit (`CURRENCY_DECIMALS` / existing currency helpers in `@cc/core`); asset quantity integer per `personal_assets.decimals`.
- Every new route uses `requirePersonal`; every query filters by the session user's id.
- Tags on every imported row: `import`, plus `gemini` for template files (stored without `#`).
- Copy: Vietnamese first in `libs/web/i18n/src/vi.ts`, every new line ends `// REVIEW`; English in `en.ts`. Exact strings: spec §4 and §4a.
- UI: wrappers from `@cc/web-ui/components/*` (Button, Sheet, Pill, Amount, Snackbar, InlineError, Skeleton, Icon); theme colours only; fields `text-base`; touch ≥ `min-h-11`; money `tabular-nums`; phones first 375px. File picking through `usePlatform()`.
- Tests select by `fsl-*` classes and `data-testid`.
- Done means: `npm test`, `npm run typecheck`, `npm run lint`, `npm run e2e -- golden-path` and `npm run e2e -- walkthrough` pass.

## Review Focus

1. **A 2,000-row import sitting in the inbox.** `GET /me/personal/inbox` loads every waiting item and recomputes D3 flags; with 2,000 waiting sheet items it must stay ≤ 50 queries and finish within Worker CPU. Task 7 adds a test with 2,000 waiting sheet items asserting the response succeeds and the query count stays ≤ 50 (use the existing query-count helper pattern from `balance-caching-budget.test.ts`).
2. **Excel turning text into numbers/dates.** A template `.xlsx` whose `amount` cell is a number (1245000), whose `date` is a date cell, or whose `reference` became `1.70762E+10` must still read right (number → amount; date cell → yyyy-mm-dd in Vietnam time; scientific-notation reference → kept as given but reported as "Mã tham chiếu bị Excel đổi" warning, row still imported with hash key). Task 3 tests all three.
3. **Re-import after resume or partial send.** Sending the same file after a dropped connection must resume the same import (rows_hash) and never create a second import header. Task 6 tests send-part-1 → re-create with same hash → same import id, remaining rows only.
4. **Wallet name variants.** `VCB 1111`, `vcb 1111`, `VCB  1111` and `Vietcombank 1111` are one name key (foldVi, upper-case, collapse spaces, bank alias → code via `@cc/core` banks list). Task 3 tests it.
5. **Undo after the owner edited or deleted a row.** Undo must skip transactions the owner already deleted, delete edited ones, and never touch transactions that are not in the import. Task 9 tests: one imported row deleted by hand, one edited, one unrelated hand-typed row → undo succeeds, unrelated row stays.

---

## File Structure

**Core (`libs/shared/core/src/import/`, exported from `libs/shared/core/src/index.ts`)**
- `numbers.ts` — amount parsing (VI/EN styles, signs, currency marks).
- `dates.ts` — date/time parsing (dd/mm/yyyy, yyyy-mm-dd, Excel serials, Date objects).
- `table.ts` — CSV/TSV text → string grid.
- `template.ts` — template headers, `GEMINI_INSTRUCTION`, template detection.
- `mapping.ts` — header fingerprint, mapping guess, `readRows` (grid + mapping → rows + unreadable).
- `names.ts` — wallet/category/asset name keys.
- `refKey.ts` — exact-repeat key seed.
- `__fixtures__/gemini-sheet.csv` (already committed: the owner's sheet, anonymised, 68 rows), `__fixtures__/messy.csv` (Task 3).
- Types appended to `libs/shared/core/src/api-types.ts`.
- `libs/shared/core/src/capture/match.ts` — group payment direction (Task 4).

**API**
- `apps/api/migrations/0042_personal_imports.sql`, `libs/api/db/src/schema.ts`.
- `apps/api/src/personal/imports.ts` — routes (check, create, rows, list, get, undo).
- `apps/api/src/personal/importWrite.ts` — item/link/flag statement builders, allowance.
- `apps/api/src/personal/importUndo.ts` — undo parts and restore.
- `apps/api/src/personal/entryDelete.ts` — delete statements extracted from `entries.ts` DELETE route (route calls it; behaviour unchanged).
- Modify `apps/api/src/personal/inbox.ts` (draft types, looks-fine for sheet, import groups, conflict flag, replace resolve, payments made), `apps/api/src/capture/ingest.ts` (payments made candidates), `apps/api/src/personal/routes.ts` (mount).
- Tests in `apps/api/test/personal-import-*.test.ts`, `schema-personal-imports.test.ts`.

**Web**
- `libs/web/platform/src/index.tsx` (+ web impl in `browser.ts`, Zalo impl in `apps/zalo/src/platform/`) — `pickFile`.
- `libs/web/util/src/readSheetFile.ts` — File → grid (lazy `read-excel-file`).
- `libs/web/data-access/src/imports.ts` — hooks.
- `libs/web/i18n/src/vi.ts`, `en.ts` — `import.*` keys.
- `libs/web/screens/src/screens/ImportScreen.tsx`, `libs/web/screens/src/components/import/{ImportEntry,ImportMapping,ImportCheck,ImportSending,UndoImportSheet}.tsx`.
- Modify `libs/web/screens/src/App.tsx` (route `/inbox/import`), `InboxScreen.tsx`, `components/inbox/InboxCardReview.tsx`, `components/inbox/DuplicateSheet.tsx`, `components/inbox/InboxRow.tsx`.

---

### Task 1: Migration and schema

**Files:**
- Create: `apps/api/migrations/0042_personal_imports.sql`
- Modify: `libs/api/db/src/schema.ts` (append after `personalWalletCredit`)
- Test: `apps/api/test/schema-personal-imports.test.ts`

**Interfaces:**
- Produces Drizzle tables: `personalImports`, `personalImportItems`, `personalImportReplaced`, `personalImportMappings`, `personalImportNames`.

Tables (SQL names snake_case, follow `0041_personal_capture.sql` style with `--> statement-breakpoint`):
- `personal_imports`: `id` text PK, `user_id` → users ON DELETE CASCADE, `provider` text NOT NULL CHECK IN ('gemini','sheet'), `header_fingerprint` text NOT NULL, `rows_hash` text NOT NULL, `row_count` int NOT NULL, `sent_count` int NOT NULL DEFAULT 0, `unreadable_count` int NOT NULL DEFAULT 0, `first_date` text, `last_date` text, `status` text NOT NULL DEFAULT 'sending' CHECK IN ('sending','done','undoing','undone'), `created_at`, `updated_at`, `undone_at` text. Indexes: (user_id, created_at), unique (user_id, rows_hash) WHERE status IN ('sending','done').
- `personal_import_items`: `import_id` → personal_imports ON DELETE CASCADE, `item_id` text NOT NULL (no FK), `ref_key` text NOT NULL, `user_id` NOT NULL; PK (import_id, item_id); index (user_id, item_id).
- `personal_import_replaced`: `import_id` → personal_imports CASCADE, `item_id` text, `user_id`, `snapshot` text NOT NULL (JSON EntryInput + original `source`/`external_ref`), `created_at`; PK (import_id, item_id).
- `personal_import_mappings`: `user_id` CASCADE, `header_fingerprint`, `mapping` text NOT NULL, `updated_at`; PK (user_id, header_fingerprint).
- `personal_import_names`: `user_id` CASCADE, `kind` CHECK IN ('wallet','category','to_wallet_default'), `name_key`, `target_id` text NOT NULL, `updated_at`; PK (user_id, kind, name_key).

- [ ] **Step 1: Write the failing test** `schema-personal-imports.test.ts`, modelled on `schema-personal-capture.test.ts`: each table exists; `provider = 'other'` insert fails the CHECK; two `sending` imports with the same (user, rows_hash) fail; an `undone` one plus a new `sending` one with the same hash succeed; deleting the user cascades.
- [ ] **Step 2:** `npm test -w apps/api -- schema-personal-imports` → FAIL (no such table).
- [ ] **Step 3:** Write the SQL and the Drizzle tables.
- [ ] **Step 4:** same command → PASS; `npm run typecheck` passes.
- [ ] **Step 5: Commit** `feat(api): personal import tables (0042)`.

### Task 2: Amount and date parsing (core)

**Files:**
- Create: `libs/shared/core/src/import/numbers.ts`, `libs/shared/core/src/import/dates.ts`
- Test: `libs/shared/core/src/import/__tests__/numbers.test.ts`, `dates.test.ts`

**Interfaces:**
- Produces:
  - `type NumberStyle = 'vi' | 'en' | 'auto'`
  - `parseAmount(raw: string | number, currency: string, style?: NumberStyle): { ok: true; minor: number; negative: boolean } | { ok: false; reason: 'empty' | 'not_number' | 'too_many_decimals' }` — returns the absolute value in the currency's smallest unit and the sign separately.
  - `detectNumberStyle(samples: string[]): 'vi' | 'en'`
  - `type DateOrder = 'dmy' | 'ymd' | 'mdy'`
  - `parseDateCell(raw: string | number | Date, order: DateOrder): string | null` → `yyyy-mm-dd` or null for invalid (31/11).
  - `parseTimeCell(raw: string | number | Date | null): string | null` → `HH:mm`.
  - `detectDateOrder(samples: string[]): DateOrder`

- [ ] **Step 1: Write failing tests** with these exact cases:
  - `parseAmount('1.245.000', 'VND', 'vi')` → `{ok:true, minor:1245000, negative:false}`; `'1,245,000.50'` USD en → `minor:124500050`; `'1,245,000.50'` VND en → `{ok:false, reason:'too_many_decimals'}`; `'-120.000 ₫'` → `minor:120000, negative:true`; `'(85.000)'` → negative; `'85.000đ'`, `'85.000 VND'`, `'$5.99'` USD → 599; `5` (number) USD → 500; `1245000` (number) VND → 1245000; `''` → empty; `'abc'` → not_number.
  - `detectNumberStyle(['1.245.000','28.000'])` → `'vi'`; `(['1,245,000.50','5.99'])` → `'en'`; `(['120000'])` → `'vi'` (default).
  - `parseDateCell('16/11/2026','dmy')` → `'2026-11-16'`; `('2026-11-16','dmy')` → `'2026-11-16'` (ISO always wins); `('31/11/2026','dmy')` → null; Excel serial `46342` → `'2026-11-16'`; `new Date('2026-11-16T17:30:00Z')` → `'2026-11-17'` (Vietnam time, use `vnDate`).
  - `parseTimeCell('19:24')` → `'19:24'`; `('7:05:09')` → `'07:05'`; serial fraction `0.5` → `'12:00'`; `''` → null.
- [ ] **Step 2:** `npm test -w libs/shared/core -- import` → FAIL.
- [ ] **Step 3:** Implement. Currency decimals from the existing currency table in `libs/shared/core/src/currency.ts`. Excel serial epoch 1899-12-30.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(core): import amount and date parsing`.

### Task 3: Table reading, template, mapping and names (core)

**Files:**
- Create: `libs/shared/core/src/import/{table,template,mapping,names,refKey}.ts`, `libs/shared/core/src/import/__fixtures__/messy.csv`
- Modify: `libs/shared/core/src/index.ts` (export `./import/*`), `libs/shared/core/src/api-types.ts`
- Test: `libs/shared/core/src/import/__tests__/{table,template,mapping,names,gemini-fixture}.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces (types in `api-types.ts`):
  - `type ImportRowType = 'expense' | 'income' | 'transfer' | 'buy' | 'sell'`
  - `interface ImportRow { line: number; date: string; time: string | null; type: ImportRowType; amount: number; currency: string; wallet: string | null; toWallet: string | null; category: string | null; description: string | null; asset: string | null; quantity: string | null; reference: string | null; warnings: ImportWarning[] }` (`amount` minor units, positive; `quantity` decimal string, converted server-side with the asset's decimals)
  - `type ImportWarning = 'reference_mangled'`
  - `interface ImportUnreadable { line: number; reason: 'bad_date' | 'no_amount' | 'bad_amount' | 'unknown_type' | 'no_asset' | 'no_quantity' | 'bad_currency'; value: string | null; text: string }` (`text` = the row's cells joined by " · ", ≤ 120 chars)
  - `interface ImportMapping { columns: Partial<Record<ImportField, number>>; amountStyle: 'signed' | 'in_out'; inColumn?: number; outColumn?: number; numberStyle: 'vi' | 'en'; dateOrder: DateOrder; walletForAll: string | null }`, `type ImportField = 'date'|'time'|'type'|'amount'|'currency'|'wallet'|'to_wallet'|'category'|'description'|'asset'|'quantity'|'reference'`
- Produces (functions):
  - `parseDelimited(text: string): string[][]` — CSV or TSV (tab if the first line has a tab), RFC-4180 quotes, CRLF, BOM stripped, trailing empty lines dropped.
  - `TEMPLATE_HEADERS: readonly ImportField[]` = the 12 names in spec §3.1 order; `GEMINI_INSTRUCTION: string` = spec §3.2 text verbatim; `isTemplateHeader(row: string[]): boolean` (trimmed, case-insensitive, exact order, extra empty trailing cells allowed).
  - `headerFingerprint(row: string[]): string` — normalised (foldVi, lower, trim) cells joined by `|`.
  - `guessMapping(header: string[], sample: string[][]): ImportMapping` — VI and EN header words (e.g. "Ngày", "Ngày giao dịch", "Date"; "Số tiền", "Amount"; "Ghi nợ"/"Debit" + "Ghi có"/"Credit" → in_out; "Nội dung"/"Mô tả"/"Description"; "Số tham chiếu"/"Mã GD"/"Reference"); falls back on value shapes for date and amount.
  - `templateMapping(): ImportMapping`.
  - `readRows(grid: (string | number | Date)[][], mapping: ImportMapping, opts: { headerRow: number }): { rows: ImportRow[]; unreadable: ImportUnreadable[] }` — for `in_out`, money-in → income, money-out → expense; for signed without a type column, negative → expense; template `type` column validated against `ImportRowType`.
  - `nameKey(name: string): string` — foldVi, upper-case, collapse whitespace, replace a leading bank alias with its code using the bank list in `libs/shared/core/src/banks.ts` ("Vietcombank 1111" → "VCB 1111").
  - `importRefSeed(row: ImportRow): { refKey: string } | { hashSeed: string }` — with reference: `sheet:<nameKey(wallet ?? '')>:<reference>`; else seed = `[date, time ?? '', type, amount, currency, nameKey(wallet ?? ''), foldVi(description ?? '').toLowerCase()].join('\n')` (server hashes it as `sheet:h:<sha256 first 32 hex>`).

- [ ] **Step 1: Write failing tests**:
  - `gemini-fixture.test.ts`: `parseDelimited` of `__fixtures__/gemini-sheet.csv` → 69 lines; `isTemplateHeader(grid[0])` true; `readRows(grid, templateMapping(), {headerRow:0})` → 68 rows, 0 unreadable; row with reference `40309535656` = `{date:'2026-11-16', time:'19:24', type:'expense', amount:120000, currency:'VND', wallet:'VCB 1111'}`; USD row amount 500; the SSISCA row `{type:'buy', asset:'SSISCA', quantity:'25.3', amount:1000000}`; 7 rows with `wallet:'Infina'` and `toWallet:null`; 6 rows with `wallet:null`.
  - `messy.csv` (create it: a non-template bank export with header `Ngày giao dịch,Nội dung,Ghi nợ,Ghi có,Số tham chiếu`, rows covering: `31/11/2026`, empty amounts in both columns, `abc` amount, a good debit `1.245.000`, a good credit `126.547`, a quoted description containing a comma, a reference `1.70762E+10`): `guessMapping` picks in_out with the right columns and `dmy`/`vi`; `readRows` returns the 2 good rows + the mangled-reference row (warning `reference_mangled`) and 3 unreadable with reasons `bad_date`, `no_amount`, `bad_amount`, each with its `line` number (1-based sheet row).
  - `names.test.ts`: `nameKey('vcb  1111') === nameKey('VCB 1111') === nameKey('Vietcombank 1111') === 'VCB 1111'`; `nameKey('Tikop') === 'TIKOP'`.
  - `template.test.ts`: `GEMINI_INSTRUCTION` starts with "Search my Gmail for every email about money moving" and contains the header line exactly; `isTemplateHeader` true for upper-case headers, false for a missing column.
  - `.xlsx` cell types: `readRows` with a grid whose amount is `1245000` (number), date is a `Date`, reference is `17076202323` (number) → amount 1245000, correct date, reference `'17076202323'` (no `.0`, no exponent).
- [ ] **Step 2:** `npm test -w libs/shared/core -- import` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(core): sheet reading, template and column mapping`.

### Task 4: Draft types and group payments made (core)

**Files:**
- Modify: `libs/shared/core/src/api-types.ts` (`CaptureDraft`, `CaptureMeta`, `InboxFlagView`, `InboxResponse`), `libs/shared/core/src/capture/match.ts`, the core `looksFine` (find with `rg -n "export function looksFine" libs/shared/core`)
- Test: `libs/shared/core/src/capture/__tests__/match-payments-made.test.ts`, `looks-fine-sheet.test.ts`

**Interfaces:**
- Produces:
  - `CaptureDraft.type: 'expense' | 'income' | 'transfer' | 'buy' | 'sell' | null`; new optional `toWalletId?: string | null`, `assetId?: string | null`, `quantity?: number | null` (smallest unit), `time?: string | null`; `tags: string[]` (was `[]`).
  - `CaptureMeta.importId?: string`, `CaptureMeta.warnings?: ImportWarning[]`.
  - `InboxFlagView.conflict?: boolean` (true when the item is transfer/buy/sell and the matched transaction is expense/income).
  - `InboxResponse.imports: InboxImportGroup[]` with `interface InboxImportGroup { id: string; provider: 'gemini' | 'sheet'; firstDate: string | null; lastDate: string | null; waiting: number; fineCount: number; duplicateCount: number; tags: string[] }`.
  - `isLikelyDuplicate`: for `c.kind === 'group_payment'`, match when `item.direction === c.direction` (candidate built with `direction: 'in'` for payments received, `'out'` for payments made). Rules for other kinds unchanged.
  - `looksFine` accepts source `sheet` as explicit-field trusted; requires `toWalletId` for transfer, `assetId` and `quantity` for buy/sell, `categoryId` only for expense/income; never fine when a flag exists or `warnings` non-empty.
- [ ] **Step 1: Write failing tests**: an `out` item vs `group_payment` candidate with `direction:'out'`, same amount, ±1 day → true; `in` item vs that candidate → false; `in` item vs `direction:'in'` candidate → true (today's behaviour). Looks-fine: sheet transfer with both wallets and no flags → true; sheet buy without `assetId` → false; sheet expense with warning `reference_mangled` → false.
- [ ] **Step 2:** `npm test -w libs/shared/core -- capture` → new tests FAIL, existing pass.
- [ ] **Step 3:** Implement. Keep existing tests untouched and green.
- [ ] **Step 4:** `npm test -w libs/shared/core` → all PASS.
- [ ] **Step 5: Commit** `feat(core): transfer and trade drafts, payments made match`.

### Task 5: Check route (read only)

**Files:**
- Create: `apps/api/src/personal/imports.ts` (`importRoutes(): Hono<AppBindings>`), `apps/api/src/personal/importWrite.ts` (allowance helpers)
- Modify: `apps/api/src/personal/routes.ts` (mount `importRoutes()`), `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-import-check.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 3, 4.
- Produces:
  - `POST /api/me/personal/imports/check` body `ImportCheckInput { provider: 'gemini' | 'sheet'; headerFingerprint: string; rows: ImportRow[] }` (≤ 200 rows, else 413 `TOO_LARGE`) → `ImportCheckResult { rows: { line: number; status: 'new' | 'seen' | 'duplicate' | 'in_file_repeat'; refKey: string; duplicateOf?: { kind: DupCandidate['kind']; id: string; conflict: boolean } }[]; unknown: { wallets: { name: string; nameKey: string; count: number; suggestedWalletId: string | null }[]; noWalletCount: number; transferNoDestination: { fromNameKey: string; count: number; suggestedWalletId: string | null }[]; categories: { name: string; nameKey: string; type: 'expense' | 'income'; count: number; suggestedCategoryId: string | null }[]; assets: { name: string; count: number; suggestedAssetId: string | null }[] }; allowance: { userLeft: number; appLeft: number } }`
  - `GET /api/me/personal/imports/mapping/:fingerprint` → `{ mapping: ImportMapping | null }` (the remembered mapping for that header row; Task 11 uses it to skip or pre-fill the mapping screen). Test: after Task 6 saves a mapping, this returns it; another user gets null.
  - `allowanceLeft(db, userId, now): Promise<{ userLeft: number; appLeft: number }>` and `allowanceStmts(db, userId, count, now): BatchItem<'sqlite'>[]` in `importWrite.ts`.
  - `hashRefSeed(seed: string): Promise<string>` (`sheet:h:` + sha256 first 32 hex; reuse `sha256Hex` used in `capture/ingest.ts`).
- Query budget: switch check, names, mappings, planned items by ref_key (`IN`), `personal_capture_seen` by ref_key (`IN`), transactions in date range, waiting capture items in range, group rows in range (reuse the loader `inbox.ts` uses for `groupRows`), assets, wallets, categories, counters → ≤ 15.
- Suggestions: wallet name already in `personal_import_names` → that wallet; else bank code of the name key matches exactly one wallet's `linkedBankCode` (or a `personal_capture_accounts` row with matching last 4) → that wallet; category name in names table → it; else a category whose folded name equals the folded name; assets by case-insensitive name.
- [ ] **Step 1: Write failing tests**: (a) the 68 fixture rows on a fresh account → 68 `new`, wallets list contains `VCB 1111` with count 44, `noWalletCount` 6, `transferNoDestination` [{fromNameKey:'INFINA', count:7}], asset `SSISCA`; (b) seed a confirmed expense 120000 on the wallet linked to VCB on 2026-11-16 19:24 → that row `duplicate` with `kind:'transaction'`; (c) seed a group payment the owner made of 42000 on 2026-11-19 → the badminton row `duplicate` `kind:'group_payment'`; (d) a confirmed expense 2000000 on VCB 2026-11-19 → the VCB→ACB transfer row `duplicate` with `conflict:true`; (e) two identical rows → second `in_file_repeat`; (f) 201 rows → 413; (g) the endpoint writes nothing (row counts of every personal table unchanged).
- [ ] **Step 2:** `npm test -w apps/api -- personal-import-check` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(api): import check route`.

### Task 6: Create an import and send rows

**Files:**
- Modify: `apps/api/src/personal/imports.ts`, `apps/api/src/personal/importWrite.ts`, `libs/shared/core/src/api-types.ts`
- Test: `apps/api/test/personal-import-send.test.ts`

**Interfaces:**
- Consumes: Task 5.
- Produces:
  - `POST /api/me/personal/imports` body `ImportCreateInput { provider; headerFingerprint; rowsHash: string; rowCount: number; unreadableCount: number; firstDate: string | null; lastDate: string | null; mapping: ImportMapping | null }` → `ImportView`. An existing `sending` import with the same rows_hash is returned instead of creating one (resume). `done` with same hash → 409 `ALREADY_IMPORTED` with its id. Saves `mapping` to `personal_import_mappings` when not null.
  - `POST /api/me/personal/imports/:id/rows` body `ImportRowsInput { rows: ImportRow[]; answers?: ImportAnswers; last: boolean }` (≤ 50 rows) → `{ sent: number; skippedSeen: number; import: ImportView }`. `interface ImportAnswers { wallets: Record<string /*nameKey*/, string /*walletId*/>; noWallet: string | null; transferDestinations: Record<string, string>; categories: Record<string, string>; assets: Record<string, string | { create: { name: string; unit: string; decimals: number; groupName: string } }> }` — written to `personal_import_names` / `personal_assets` once (first part carries them; later parts may omit).
  - `ImportView { id; provider; firstDate; lastDate; rowCount; sentCount; unreadableCount; status; createdAt; waiting: number; confirmed: number }`
  - Each row becomes a planned item: `kind 'capture'`, `ref_key` from `importRefSeed`, `due_on` = row date, `draft` = `CaptureDraft` (wallet/toWallet/category/asset resolved from answers + names; merchant memory guess as #118 when no category; `tags` = ['import'] + ['gemini'] for provider gemini), `meta` = `{ source: 'sheet', explicitFields: true, trusted: true, importId, warnings }`; plus a `personal_import_items` row and `personal_capture_flags` rows from the same duplicate logic as Task 5. Rows whose ref_key exists (planned item or seen tombstone) are skipped and counted `skippedSeen`. Allowance checked first: over → 429 `IMPORT_LIMIT` with `{ userLeft, appLeft }`, nothing written. `last: true` sets status `done`.
  - All writes for a part in one `db.batch`, multi-row inserts (≤ 100 bound params per statement).
- [ ] **Step 1: Write failing tests**: create + send fixture in 2 parts → 68 items waiting, all with tags `import`,`gemini`, one import `done`; send the same file again (create with same hash) → 409 `ALREADY_IMPORTED`; create (sending) → send part 1 → create again with same hash returns same id → send all rows → `skippedSeen` equals part-1 size and only one import exists (Review Focus 3); answers create asset SSISCA and the buy item carries its `assetId` and `quantity` 2530 for decimals 2; allowance: set the user counter to 2,490 → sending 50 rows → 429 and no items written; app-wide counter at 5,990 → 429; part with 51 rows → 413; query count per part ≤ 50.
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(api): create imports and send rows to the inbox`.

### Task 7: Inbox integration

**Files:**
- Modify: `apps/api/src/personal/inbox.ts`, `apps/api/src/capture/ingest.ts`
- Create: `apps/api/src/personal/entryDelete.ts`; modify `apps/api/src/personal/entries.ts` DELETE route to call it
- Test: `apps/api/test/personal-import-inbox.test.ts`

**Interfaces:**
- Consumes: Tasks 4, 6.
- Produces:
  - `buildEntryInputFromCaptureDraft` returns any `EntryInput` variant: transfer → `{type:'transfer', fromWalletId: walletId, toWalletId, amountSent: amount, date, time, note, tags}`; buy/sell → `{type, walletId, assetId, quantity, amount, ...}`. Missing fields → existing `VALIDATION` errors naming the field.
  - Confirmed sheet rows: `prepareEntryWrite(..., { source: 'import_sheet', externalRef: item.refKey, now })`.
  - `GET /me/personal/inbox?import=<id>` limits items to that import; response always includes `imports` (Task 4 type) for imports with waiting items.
  - Payments the owner made: in both `inbox.ts` D3 and `ingest.ts`, add `g.source === 'payment' && g.iPaid` as a `group_payment` candidate with `direction: 'out'` (no table change; `match_kind` stays `group_payment`).
  - Conflict: flags of kind `transaction` where the item draft type is transfer/buy/sell and the transaction type is expense/income get `conflict: true` in `InboxFlagView`.
  - `POST /me/personal/inbox/:id/resolve` accepts `{ same: true, replace: true, matchId }` (only for conflict flags): snapshot the existing transaction (as `EntryInput` + tags + source/external_ref) into `personal_import_replaced`, delete it with `deleteTransactionStmts`, then confirm the item (note and tags of the old transaction merged into the new). Existing `{ same: boolean }` behaviour unchanged.
  - `deleteTransactionStmts(db: Db, userId: string, id: string): Promise<{ stmts: BatchItem<'sqlite'>[]; deletedIds: string[] }>` in `entryDelete.ts` — the exact logic now inline in the DELETE route (oversell check, tags, sync deletions, balance cache). The route becomes a thin caller; `personal-entries*.test.ts` stay green.
- [ ] **Step 1: Write failing tests**: confirm a sheet transfer item → two transactions with a shared `transfer_id`, tags `import`,`gemini`, source `import_sheet`; confirm a sheet buy → holding increases by the quantity; `confirm-batch` over the import's fine items works; `?import=<id>` returns only that import's items and `imports[0]` has the right `fineCount`/`duplicateCount`; a captured bank expense (via `/api/capture/items`) matching a group payment the owner made is flagged `group_payment` and "same" changes nothing (wallet balance unchanged); a received-payment case still flags as before; conflict resolve with `replace:true` → old expense gone, transfer exists, `personal_import_replaced` has the snapshot; 2,000 waiting sheet items → inbox GET succeeds with ≤ 50 queries (Review Focus 1).
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** `npm test -w apps/api` → all PASS (existing inbox and entries tests included).
- [ ] **Step 5: Commit** `feat(api): sheet rows in the inbox, payments made, type conflicts`.

### Task 8: List, detail and undo

**Files:**
- Create: `apps/api/src/personal/importUndo.ts`
- Modify: `apps/api/src/personal/imports.ts`, `apps/api/src/capture/purge.ts` (only to keep `personal_import_items` rows, which have no FK, untouched — verify; change nothing if already so)
- Test: `apps/api/test/personal-import-undo.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 7.
- Produces:
  - `GET /api/me/personal/imports` → `{ imports: ImportView[] }` newest first (≤ 50).
  - `GET /api/me/personal/imports/:id` → `ImportView & { undoPreview: { confirmed: number; waiting: number; replaced: number; oversellWarnings: { assetName: string; date: string }[] } }`.
  - `POST /api/me/personal/imports/:id/undo` (body `{}`) → `{ done: boolean; removed: number; import: ImportView }`. Each call: status `undoing`; processes ≤ 15 transactions (from `personal_import_items` → planned item `transaction_id`, skipping ones already deleted) with `deleteTransactionStmts` but **without** the oversell refusal (warning was shown); deletes waiting/dismissed items of the import, their flags, and `personal_capture_seen` rows for the import's ref_keys; restores each `personal_import_replaced` snapshot through `prepareEntryWrite` with its original source/external_ref. When nothing remains: status `undone`, `undone_at`. Client calls until `done`.
- [ ] **Step 1: Write failing tests** (done-when 4 and Review Focus 5): import fixture, confirm 60 incl. a transfer and the buy, edit one, delete one by hand, add an unrelated hand-typed expense, resolve one conflict with replace → undo until done → every imported transaction gone, both transfer legs gone, holding back to before, wallet balances equal the pre-import snapshot, the unrelated expense and the restored original remain; re-import of the same file afterwards sends 68 again (tombstones cleared); a dismissed item purged by `purgeCapture` 31 days later is still removed by undo and re-importable; second account → 404 on get/undo.
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat(api): list and undo imports`.

### Task 9: Access and privacy

**Files:**
- Test: `apps/api/test/personal-import-access.test.ts`

- [ ] **Step 1: Write tests**: with the personal switch off, every `/api/me/personal/imports*` route returns 403 `PERSONAL_OFF` (same code `requirePersonal` gives today); a second account gets 404 for another user's import id on `get`, `rows`, `undo`, and its `check` never reports the first user's transactions as duplicates; the rows route ignores unknown body fields and stores no field other than those in `ImportRow` (assert the stored draft/meta keys).
- [ ] **Step 2:** `npm test -w apps/api -- personal-import-access` → PASS (routes from Tasks 5–8 already guarded; fix any failure in the owning route).
- [ ] **Step 3: Commit** `test(api): import access and privacy`.

### Task 10: Web plumbing: file picking, file reading, data hooks, copy

**Files:**
- Modify: `libs/web/platform/src/index.tsx` (`PlatformBridge.pickFile`), `libs/web/platform/src/browser.ts`, `apps/zalo/src/platform/*` (same impl: a hidden `<input type="file">`; Zalo's webview supports it)
- Create: `libs/web/util/src/readSheetFile.ts`, `libs/web/data-access/src/imports.ts`
- Modify: `libs/web/i18n/src/vi.ts`, `en.ts`; root/web `package.json` add `read-excel-file`
- Test: `libs/web/util/src/__tests__/readSheetFile.test.ts`, `libs/web/data-access/src/__tests__/imports.test.ts`

**Interfaces:**
- Produces:
  - `pickFile(accept: string): Promise<File | null>` on `PlatformBridge` (null when cancelled).
  - `readSheetFile(file: File): Promise<{ grid: (string | number | Date)[][]; sheetName: string | null }>` — `.csv`/`.tsv`/`.txt` → `parseDelimited(await file.text())`; `.xlsx` → `await import('read-excel-file')`, tab named `transactions` (case-insensitive) else the first; throws `SheetReadError('unreadable' | 'empty')`.
  - `rowsHash(rows: ImportRow[]): Promise<string>` (sha256 hex of JSON of rows via `crypto.subtle`).
  - Hooks: `useImportMapping(fingerprint)`, `useImportCheck()` (mutation, splits rows into parts of 200 and merges results), `useCreateImport()`, `useSendImportRows()` (mutation running parts of 50, exposes `progress: { sent: number; total: number }`), `useImports()`, `useImport(id)`, `useUndoImport()` (loops until `done`); all invalidate `PERSONAL_INBOX_KEY` on success.
  - i18n keys `import.*` for every string in spec §4a (Vietnamese `// REVIEW`, English counterpart), including reasons `import.reason.bad_date` "Ngày không đọc được: {value}", `no_amount` "Thiếu số tiền", `bad_amount` "Số tiền không đọc được: {value}", `unknown_type` "Loại không rõ: {value}", `no_asset` "Thiếu mã tài sản", `no_quantity` "Thiếu số lượng", `bad_currency` "Tiền tệ không rõ: {value}".
- [ ] **Step 1: Write failing tests**: `readSheetFile` on a CSV `File` of the fixture → 69 rows; on a generated small `.xlsx` (build it in the test with `write-excel-file` as a devDependency, or commit a 2-row `.xlsx` fixture) with tabs `unsure` and `transactions` → reads `transactions`; empty file → `SheetReadError('empty')`. `useSendImportRows` sends 120 rows as 3 requests (50/50/20) with `last:true` only on the third (mock fetch).
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** → PASS; `npm run lint` (import rules: util must not import data-access).
- [ ] **Step 5: Commit** `feat(web): sheet file reading, import hooks and copy`.

### Task 11: Import screen (entry, mapping, check, sending)

**Files:**
- Create: `libs/web/screens/src/screens/ImportScreen.tsx`, `libs/web/screens/src/components/import/{ImportEntry,ImportMapping,ImportCheck,ImportSending}.tsx`
- Modify: `libs/web/screens/src/App.tsx` (`<Route path="/inbox/import" element={<PersonalRoute><ImportScreen /></PersonalRoute>} />`), `InboxScreen.tsx` header (entry action "Nhập từ bảng tính", `data-testid="inbox-import-link"`)
- Test: `libs/web/screens/src/screens/__tests__/import-screen.test.tsx`

**Interfaces:**
- Consumes: Task 10 hooks and core functions.
- Behaviour and copy: spec §4 steps 1–5 and §4a bullets 1–4 exactly. Mockup: `.superpowers/brainstorm/335-1795994239/content/import-screens-v1.html` (in the planner's worktree; layout reference only, use real components).
- Test ids: `import-pick-file`, `import-paste`, `import-read-paste`, `import-copy-instruction`, `import-map-field-<field>`, `import-map-continue`, `import-count-new`, `import-count-duplicate`, `import-count-unreadable`, `import-question-wallet-<nameKey>`, `import-unreadable-row`, `import-send`, `import-progress`.
- [ ] **Step 1: Write failing tests** (mock hooks): pasting the fixture text skips mapping (template) and shows counts 68/0/0 from a mocked check; pasting `messy.csv` text shows the mapping screen with Ghi nợ/Ghi có pre-picked and a 5-row preview; the check page lists each unreadable row with its reason text; the send button stays enabled while questions are left at "Để sau" (those rows just need a look later); with `allowance.userLeft` 10 and 66 rows, the page shows the limit message and a "Gửi 10 dòng đầu" button; the copy button calls `navigator.clipboard.writeText(GEMINI_INSTRUCTION)`; the personal-switch-off user cannot reach `/inbox/import` (existing `PersonalRoute` behaviour, assert redirect).
- [ ] **Step 2:** `npm test -w libs/web/screens -- import-screen` → FAIL. **Step 3:** implement. **Step 4:** → PASS; `style-guard.test.ts` passes.
- [ ] **Step 5: Commit** `feat(web): import screen`.

### Task 12: Inbox import group, conflict card, undo sheet

**Files:**
- Create: `libs/web/screens/src/components/import/UndoImportSheet.tsx`, `libs/web/screens/src/components/inbox/ImportGroupHeader.tsx`
- Modify: `InboxScreen.tsx` (read `?import=` search param → `useInbox({ importId })`; render `ImportGroupHeader` per `imports` entry), `InboxCardReview.tsx` (filtered queue, banner "K khoản ổn · Xác nhận hết", header "<provider> · <range> · i/N"), `DuplicateSheet.tsx` (conflict layout with three choices), `InboxRow.tsx` (source label "Sheet"/"Gemini", transfer ⇄ icon), `libs/web/data-access/src/inbox.ts` (`useInbox` gains `importId?: string`; `useResolveDuplicate` accepts `replace`)
- Test: `libs/web/screens/src/screens/__tests__/inbox-import.test.tsx`

**Interfaces:**
- Consumes: Tasks 7, 8, 10.
- Behaviour and copy: spec §4 steps 6–7 and §4a bullets 5–8. "Bỏ qua D khoản trùng" dismisses each duplicate item with reason "Trùng" via the existing dismiss mutation. Undo sheet uses the `Sheet` wrapper and `useImport(id).undoPreview`; destructive button style per DESIGN.md (Lychee-text ghost); Snackbar after.
- Test ids: `inbox-import-header`, `inbox-import-confirm-fine`, `inbox-import-skip-dupes`, `inbox-import-undo`, `undo-import-confirm`, `dup-use-sheet`, `dup-keep-old`, `dup-keep-both`.
- [ ] **Step 1: Write failing tests**: inbox with one import shows the header with "Xác nhận 48 khoản ổn" and "Bỏ qua 7 khoản trùng"; tapping "Xác nhận 48 khoản ổn" calls confirm-batch with exactly the 48 fine ids of that import; card mode with `?import=` shows only that import's items; a conflict flag renders "Khác loại · cần xem" and the three buttons, and "Dùng bản trong sheet" calls resolve with `{ same: true, replace: true, matchId }`; the undo sheet shows "Xoá 60 giao dịch đã xác nhận" and "6 khoản đang chờ" from the preview and calls undo until done; existing inbox tests (`inbox-screen.test.tsx`, `inbox-home-row.test.tsx`) unchanged and green.
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** `npm test -w libs/web/screens` → all PASS.
- [ ] **Step 5: Commit** `feat(web): import groups, type conflicts and undo in the inbox`.

### Task 13: Full verification and owner hand-off

- [ ] **Step 1:** `npm test`, `npm run typecheck`, `npm run lint` → all pass.
- [ ] **Step 2:** `npm run e2e -- golden-path` and `npm run e2e -- walkthrough` → pass.
- [ ] **Step 3:** Apply `0042` locally (`--local`), build, start the tunnel per the owner's routine, and walk through at 375px: import `gemini-sheet.csv`, answer the questions, confirm all fine, resolve one conflict, undo, re-import. Screenshots for the PR.
- [ ] **Step 4:** Owner imports their real Gemini sheet (done-when 1) and approves.
- [ ] **Step 5:** Push `feat/spreadsheet-import`, open the PR into `main` (closes #119; mention follow-up #163).
