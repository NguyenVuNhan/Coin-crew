# Personal Entries in a Foreign Currency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In this repo each task runs as an Orca worker per the `gemini-execution` skill; the planner reviews the diff and runs the tests.

**Goal:** Let a Sổ chi tiêu expense or income be paid in a currency other than its wallet's, with the PR #167 currency → rate experience, storing the foreign amount and rate beside the exact wallet-currency amount.

**Architecture:** Pair-aware FX math in `@cc/core` (VND functions become wrappers). A side table `personal_transaction_fx` (one row per foreign entry) written in the same batch as the entry and returned as `fx` on `EntryView` / `SyncEntryRow`. The group `CurrencyRateSheet` is generalised to any target currency and reused by `EntryPage` through a small `useEntryFx` hook. Rows and detail show the foreign amount the way group expense rows do.

**Tech Stack:** TypeScript 7, React 19, Hono on Cloudflare Workers, D1 + drizzle, Vitest (`cloudflare:test` for API), Nx, Tailwind v4 / shadcn.

**Spec:** `docs/superpowers/specs/2026-12-02-wallet-multi-currency-design.md` (decisions PF1–PF14). Prior art: `docs/superpowers/specs/2026-12-01-group-multi-currency-design.md`, plan `docs/superpowers/plans/2026-12-01-group-multi-currency.md`.

## Global Constraints

- Scope: `expense` and `income` only. Transfers, buy/sell, loan/debt, adjustments, recurring rules never carry `fx` (PF1, PF14).
- One wallet = one currency. `personal_transactions.amount` keeps its meaning: integer minor units of the wallet's currency (the exact converted amount).
- `fx.currency` is any `CurrencyCode` ≠ the wallet's currency, VND included (PF3a). `fx.amount` is integer minor units of `fx.currency` (`CURRENCIES[code].decimals`).
- Stored `rate` = wallet-currency major units per 1 `fx.currency` major unit, rounded to **8 significant digits** (PF3a).
- Rate display: if the wallet currency is VND, always `1 CNY = 3.600₫` exactly as #167. Otherwise show the direction whose number is ≥ 1 (`1 $ = 7,2236 ¥`), up to 4 decimals, trailing zeros trimmed. Typing a unit rate uses the displayed direction.
- `rateSource`: `'online' | 'last' | 'manual'` for personal; group keeps `'group'`.
- Consistency: `|amount − round(fx.amount/10^d × rate × 10^wd)| ≤ 1` wallet minor unit for `rateMode: 'rate'`; for `'total'`, the stored rate must equal `deriveFxRate(amount, fx.amount, …)` to 8 sig digits (relative, never an absolute 0.01).
- Migration `apps/api/migrations/0044_personal_entry_fx.sql`, hand-written; `libs/api/db/src/schema.ts` edited by hand. No column changes on existing tables.
- Online rates reuse `exchange_rates_cache` (USD base, 12 h TTL, stale fallback, `{ rate: null, source: 'unavailable' }`).
- Every existing test passes unedited, #167's group tests included. Workers may add tests, never edit or delete existing ones.
- UI: `DESIGN.md` / `PRODUCT.md`; wrappers from `@cc/web-ui/components/*` first; theme tokens only; `min-h-11`; `text-base` fields; `tabular-nums` money; 375 px first; keep `fsl-*` and `data-testid`s. New `vi.ts` lines carry `// REVIEW`; Vietnamese first, English second.
- Imports: across libraries by package name, relative inside a library; lint only via `npm run lint`.

## Review Focus

1. **Edit → switch to a wallet whose currency equals `fx.currency`** (¥ entry moved to a CNY wallet): must become a plain ¥ entry with amount = the foreign amount, not a 422. Test in Task 8.
2. **USD wallet, ¥ paid, cents rounding**: ¥120 at 0.13843 → 1661 cents; server accepts ±1 cent, rejects 1663. Test in Task 1 + Task 3.
3. **Delete then undo** a foreign entry: the restored entry still shows ¥ and the rate. Test in Task 3.
4. **Edit that removes `fx`** (switch back to wallet currency): sync returns the row with no `fx`, and the client copy drops it (whole-row replace). Test in Task 4 + Task 6.
5. **Remembered rate ordering**: editing an older ¥ entry's rate doesn't replace the newer entry's rate as "last". Test in Task 5.

---

### Task 1: Pair-aware FX math and types (`@cc/core`)

**Files:**
- Modify: `libs/shared/core/src/fx.ts`, `libs/shared/core/src/api-types.ts`
- Test: `libs/shared/core/test/fx-pair.test.ts` (new)

**Interfaces:**
- Produces (in `fx.ts`):
  - `roundSig8(x: number): number`
  - `convertFx(paidMinor: number, from: CurrencyCode, to: CurrencyCode, rate: number): number | null` → target minor units (`Math.round`), null when invalid / out of `MAX_AMOUNT`.
  - `deriveFxRate(targetMinor: number, paidMinor: number, from: CurrencyCode, to: CurrencyCode): number | null` → `roundSig8(targetMajor / paidMajor)`.
  - `isFxConsistent(targetMinor, paidMinor, from, to, rate, rateMode: FxRateMode): boolean` (Global Constraints rule).
  - `fxRateDisplay(rate: number, from: CurrencyCode, to: CurrencyCode): { left: CurrencyCode; right: CurrencyCode; value: number; text: string }`; `to === 'VND'` → `left = from`, `text` from `formatExchangeRate` (unchanged #167 look); else ≥1 direction, `text` like `7,2236` (value only; callers add codes via copy).
  - `rateFromDisplay(value: number, left: CurrencyCode, from: CurrencyCode, to: CurrencyCode): number` → stored rate (inverts when `left !== from`, then `roundSig8`).
  - Existing `convertForeignToVnd`, `deriveRateFromVndTotal`, `isFxTotalConsistent` reimplemented as wrappers with **identical** results (existing `fx.test.ts` must stay green; note `deriveRateFromVndTotal` keeps its 6-decimal rounding).
- Produces (in `api-types.ts`):
  - `FxRateSource = 'online' | 'group' | 'manual' | 'last'`
  - `interface EntryFx { currency: CurrencyCode; amount: number; rate: number; rateMode: FxRateMode; rateSource: FxRateSource }`
  - `EntryView.fx?: EntryFx`, `SyncEntryRow.fx?: EntryFx`, expense/income branch of `EntryInput` gains `fx?: EntryFx | null`
  - `interface FxLastRatesResponse { to: CurrencyCode; used: CurrencyCode[]; rates: Record<string, { rate: number; at: string }> }`
  - `interface PairRateResponse { from: CurrencyCode; to: CurrencyCode; rate: number | null; fetchedAt: string | null; source: 'online' | 'unavailable'; stale: boolean }`

- [ ] **Step 1: Write failing tests** in `fx-pair.test.ts`:
  - `convertFx(12000, 'CNY', 'VND', 3600)` → `432000`; `convertFx(12000, 'CNY', 'USD', 0.13843)` → `1661`; `convertFx(400000, 'VND', 'USD', 0.00003937)` → `1575`.
  - `deriveFxRate(1661, 12000, 'CNY', 'USD')` → `0.13841667`; `deriveFxRate(668450, 18500, 'CNY', 'VND')` → `3613.2432` (8 sig).
  - `isFxConsistent(1662, 12000, 'CNY', 'USD', 0.13843, 'rate')` true; `1663` false.
  - `isFxConsistent(1661, 12000, 'CNY', 'USD', 0.13841667, 'total')` true; with rate `0.1385` false.
  - `fxRateDisplay(0.13843, 'CNY', 'USD')` → `{ left: 'USD', right: 'CNY', value: 7.2239 }`; `fxRateDisplay(3600, 'CNY', 'VND').text` === `formatExchangeRate(3600)`; `fxRateDisplay(0.00003937, 'VND', 'USD').left` === `'USD'` and `value` ≈ `25400.05` (4 dp).
  - `rateFromDisplay(7.2239, 'USD', 'CNY', 'USD')` → `0.13842938` (8 sig, = 1/7.2239); same-direction passthrough.
  - `convertFx` with `from === to` → `null`.
- [ ] **Step 2:** `npx nx test core -- fx-pair` → FAIL (not exported).
- [ ] **Step 3:** Implement the functions and types above.
- [ ] **Step 4:** `npx nx test core` → all PASS (incl. existing `fx.test.ts`, `currency-code.test.ts`); `npm run typecheck` PASS.
- [ ] **Step 5:** Commit `feat(core): pair-aware fx math for personal entries`.

---

### Task 2: Migration 0044 and schema

**Files:**
- Create: `apps/api/migrations/0044_personal_entry_fx.sql`
- Modify: `libs/api/db/src/schema.ts` (add `personalTransactionFx` after `personalTransactionTags`)
- Test: `apps/api/test/schema-personal-entry-fx.test.ts` (new)

**Interfaces:**
- Produces table `personal_transaction_fx`: `transaction_id TEXT PRIMARY KEY REFERENCES personal_transactions(id) ON DELETE CASCADE`, `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `currency TEXT NOT NULL`, `amount INTEGER NOT NULL`, `rate REAL NOT NULL`, `rate_mode TEXT NOT NULL CHECK (rate_mode IN ('rate','total'))`, `rate_source TEXT NOT NULL CHECK (rate_source IN ('online','last','manual'))`, `created_at TEXT NOT NULL`; index `personal_tx_fx_user_cur_idx (user_id, currency, created_at)`.
- Drizzle export `personalTransactionFx` with camelCase fields `transactionId, userId, currency, amount, rate, rateMode, rateSource, createdAt`.

- [ ] **Step 1:** Failing test (pattern: `schema-group-multi-currency.test.ts`): `PRAGMA table_info(personal_transaction_fx)` has the 8 columns with NOT NULLs above; `pk` on `transaction_id`; index exists; deleting the parent `personal_transactions` row removes the fx row; inserting `rate_mode = 'x'` throws.
- [ ] **Step 2:** Run `npx nx test api -- schema-personal-entry-fx` → FAIL.
- [ ] **Step 3:** Write the SQL and the drizzle table.
- [ ] **Step 4:** Run the new test + `npx nx test api -- schema` → PASS (existing column-count tests unchanged).
- [ ] **Step 5:** Commit `feat(api-db): personal_transaction_fx table (0044)`.

---

### Task 3: Write path — create, update, delete, restore

**Files:**
- Modify: `apps/api/src/personal/entryInput.ts` (parse `fx`), `apps/api/src/personal/entryWrite.ts` (`buildEntryView` takes `fx?`, `prepareEntryWrite` inserts the row for expense/income), `apps/api/src/personal/entries.ts` (PATCH, DELETE response, restore)
- Create: `apps/api/src/personal/entryFx.ts` — `parseEntryFx(v: unknown): EntryFx | null`, `assertEntryFx(fx: EntryFx, amount: number, walletCurrency: CurrencyCode): void`, `fxInsertStmt(db, userId, txId, fx, now)`, `loadEntryFxMap(db, txIds: string[]): Promise<Map<string, EntryFx>>` (chunked `inArray`, chunk 90 like `TAG_CHUNK`)
- Test: `apps/api/test/personal-entry-fx.test.ts` (new; helpers from `./helpers`, `./personal-helpers`)

**Interfaces:**
- Consumes: Task 1 `EntryFx`, `isFxConsistent`; Task 2 `personalTransactionFx`.
- Produces: `loadEntryFxMap` (used by Task 4, 5, 7); entry responses include `fx` when present, omit the key when absent.

Rules: `fx` on transfer/buy/sell → 422 `Invalid fx`. `fx.currency === wallet.currency` → 422. Inconsistent amount/rate → 422 `Invalid fx`. PATCH is a full replace: the existing fx row is deleted and re-inserted only when input has `fx` (absent or `null` → no row). PATCH keeps the original `created_at` of the fx row when currency is unchanged (so rate-memory ordering follows the entry's creation, PF8) — use the entry's `createdAt`. DELETE deletes fx rows explicitly in the same batch (don't rely on cascade) and the response's entries carry `fx`; restore accepts `fx` per item, re-validated with `assertEntryFx`.

- [ ] **Step 1: Failing tests:**
  - create VND wallet expense `{ amount: 432000, fx: { currency: 'CNY', amount: 12000, rate: 3600, rateMode: 'rate', rateSource: 'manual' } }` → 201, response entry `fx` equals input; wallet balance −432000.
  - create in USD wallet `{ amount: 1661, fx: { currency:'CNY', amount:12000, rate:0.13843, rateMode:'rate', rateSource:'online' } }` → 201; same with `amount: 1663` → 422.
  - `rateMode:'total'`, `amount: 668450, fx.amount: 18500, rate: 3613.2432` → 201; rate `3600` → 422.
  - `fx.currency` equal to wallet currency → 422; `fx` on a transfer → 422.
  - PATCH without `fx` on a foreign entry → entry has no `fx`, no row left (query table).
  - DELETE foreign entry → response entry has `fx`; then restore with that entry → GET shows `fx` (Review Focus 3).
  - plain entry create/patch → no `fx` key (regression).
- [ ] **Step 2:** `npx nx test api -- personal-entry-fx` → FAIL.
- [ ] **Step 3:** Implement per rules above.
- [ ] **Step 4:** `npx nx test api -- personal` → PASS (all existing personal tests green).
- [ ] **Step 5:** Commit `feat(api): store foreign currency on personal entries`.

---

### Task 4: Read path — list, sync, single entry

**Files:**
- Modify: `apps/api/src/personal/list.ts` (`GET /me/personal/transactions`), `apps/api/src/personal/sync.ts` (`GET /me/personal/sync`, attach next to tag load), any `GET` returning `EntryView` in `entries.ts`
- Test: `apps/api/test/personal-entry-fx-read.test.ts` (new)

**Interfaces:**
- Consumes: Task 3 `loadEntryFxMap`.
- Produces: `fx` on every `EntryView` / `SyncEntryRow` that has a row. One extra query per page at most.

- [ ] **Step 1: Failing tests:** list and sync return `fx` for a foreign entry and no `fx` key for a plain one; after PATCH removing `fx`, the next sync page (cursor after) returns the row without `fx` (Review Focus 4); 600 entries (> chunk) all get their fx.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx nx test api -- personal` → PASS.
- [ ] **Step 5:** Commit `feat(api): return entry fx from list and sync`.

---

### Task 5: Rate endpoints — remembered rates and online pair rate

**Files:**
- Create: `apps/api/src/fx/onlineRates.ts` — move `fetchLatestRates`, `parseCachedRates`, cache read/write, `STABLECOIN_ALIASES` out of `apps/api/src/trips/exchangeRates.ts`; export `loadUsdRates(db: Db, fetchFn: FxFetchFn): Promise<{ rates: Record<string, number> | null; fetchedAt: string | null; stale: boolean }>` and `crossRate(rates, from: CurrencyCode, to: CurrencyCode): number | null` (= `rates[to]/rates[from]` with stablecoin aliases, `roundSig8`).
- Modify: `apps/api/src/trips/exchangeRates.ts` (uses the shared module; response unchanged), `apps/api/src/app.ts` (mount personal routes)
- Create: `apps/api/src/personal/fxRates.ts` — `GET /me/personal/fx/last-rates?to=<code>` → `FxLastRatesResponse`; `GET /me/personal/exchange-rate?from=<code>&to=<code>` → `PairRateResponse`. Both `requirePersonal`.
- Test: `apps/api/test/personal-fx-rates.test.ts` (new; inject `fxFetch` like `exchange-rates.test.ts`)

**Interfaces:**
- Consumes: Task 2 table, Task 1 types.
- Produces: the two endpoints above (consumed by Task 6).

last-rates: join `personal_transaction_fx` → `personal_transactions` → `personal_wallets` where `user_id = me` and wallet `currency = to`; per `fx.currency` take the row with the greatest `personal_transaction_fx.created_at` (= entry creation). `used` = distinct currencies across **all** your fx rows, most recent first.

- [ ] **Step 1: Failing tests:** two ¥ entries (older 3500, newer 3600) → `rates.CNY.rate === 3600`; then PATCH the older one to 3400 → still 3600 (Review Focus 5); USD-wallet rates don't leak into `to=VND`; `used` order; exchange-rate `from=CNY&to=USD` with mocked feed `{USD:1, CNY:7.2239, VND:25400}` → `0.13842938`; feed down + no cache → `{ rate: null, source: 'unavailable' }`; `from === to` → 422; signed-out → 401. Existing `exchange-rates.test.ts` stays green.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx nx test api -- exchange-rates personal-fx-rates` → PASS.
- [ ] **Step 5:** Commit `feat(api): personal remembered and online fx rates`.

---

### Task 6: Captures — duplicate detection by foreign amount

**Files:**
- Modify: `apps/api/src/capture/ingest.ts` (dup check ~L524–560), `apps/api/src/personal/inbox.ts` (dup checks around ~L715 and ~L990)
- Test: `apps/api/test/capture-fx-duplicate.test.ts` (new)

**Interfaces:**
- Consumes: Task 2 table.

When the capture's currency ≠ the candidate wallet's currency, add a second candidate query: `personal_transaction_fx` join `personal_transactions` with same type, `fx.currency = draft.currency`, `fx.amount = draft.amount`, date in the same ±2-day window; treat hits like today's amount matches. Only runs on the foreign path. Inbox one-tap confirm keeps throwing `NEEDS_AMOUNT` for a foreign draft without `body.entry` (PF10a); with `body.entry` carrying `fx` it confirms and stores fx.

- [ ] **Step 1: Failing tests:** log ¥120 expense in VND wallet; ingest a "CNY 120" capture for that wallet within 2 days → flagged duplicate of that entry; ¥121 → not duplicate; one-tap confirm of a CNY draft without entry → 422 `NEEDS_AMOUNT`; confirm with entry + `fx` → entry has `fx`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx nx test api -- capture inbox` → PASS.
- [ ] **Step 5:** Commit `feat(api): capture duplicates match foreign amounts`.

---

### Task 7: Web data access

**Files:**
- Modify: `libs/web/data-access/src/reports.ts` (`hydrateEntryView` copies `r.fx` when present), `libs/web/data-access/src/exchangeRate.ts` (add `fetchPairRate(from, to): Promise<PairRateResponse>`), add hook `useFxLastRates(to: CurrencyCode)` (React Query, key `['personal','fx','last-rates',to]`, invalidated by entry create/update/delete mutations)
- Test: `libs/web/data-access/src/__tests__/entry-fx.test.ts` (new)

**Interfaces:**
- Consumes: Task 1 types, Task 5 endpoints.
- Produces: `fetchPairRate`, `useFxLastRates`; hydrated `EntryView.fx`.

The tx copy store keeps whole `SyncEntryRow` values, so `fx` persists with no store change; the test proves it.

- [ ] **Step 1: Failing tests:** `hydrateEntryView` keeps `fx`; store `apply` with a row carrying `fx` then a replacement without → read back has no `fx`; `useFxLastRates` hits `/api/me/personal/fx/last-rates?to=VND`; create-entry mutation invalidates it.
- [ ] **Step 2–4:** run FAIL → implement → `npx nx test web-data-access` PASS.
- [ ] **Step 5:** Commit `feat(web-data-access): entry fx and personal rate hooks`.

---

### Task 8: Generalise `CurrencyRateSheet` to any target currency

Architect-level (shared with the group form; planner or Neon worker).

**Files:**
- Modify: `libs/web/screens/src/components/CurrencyRateSheet.tsx`, `libs/web/screens/src/components/FxRateStrip.tsx`, `libs/web/screens/src/screens/ExpenseForm.tsx` (pass the new props), `libs/web/i18n/src/{vi,en}.ts`
- Test: `libs/web/screens/src/components/__tests__/currency-rate-sheet-pair.test.tsx` (new)

**Interfaces:**
- Consumes: Task 1 math.
- Produces (props replacing `tripId` / `fxContext`):
  - `targetCurrency: CurrencyCode` (group passes `'VND'`)
  - `rateSource: { remembered: Record<string, { rate: number; label?: string }>; pinned: CurrencyCode[]; rememberedSource: 'group' | 'last'; fetchOnline: (from: CurrencyCode) => Promise<{ rate: number | null; stale: boolean }> }`
  - `CurrencyRateResult` gains `lockedTargetTotal: number | null` (`lockedVndTotal` kept as the same value for the group caller).
  - `FxRateStrip` gains `targetCurrency` (default `'VND'`) and shows `fxRateDisplay` text with codes.
  - The picker's "foreign" filter becomes `code !== targetCurrency` (VND selectable when target isn't VND).

Rate field label/input follows `fxRateDisplay(...).left/right`; the total field parses with `evaluateAmountExpression(text, targetCurrency)` (VND keeps `k`/`tr` and `old - new`; others allow `+`/`-` and decimals).

- [ ] **Step 1: Failing tests:** target USD, pick CNY, amount `120`, online rate 0.13843 → rate field shows `7,2239` with `1 USD = … CNY` labels, total shows `16,61`; typing total `16,61` → apply returns `rateMode:'total'`, `lockedTargetTotal: 1661`; target USD lists VND in the picker; remembered rate with `rememberedSource:'last'` → result `rateSource:'last'`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; ExpenseForm passes `targetCurrency='VND'` and a `rateSource` built from `view.fxContext` + `fetchExchangeRate(tripId, …)`.
- [ ] **Step 4:** `npx nx test web-screens -- currency-rate-sheet fx-` → PASS, existing #167 tests unedited and green.
- [ ] **Step 5:** Commit `refactor(web-screens): rate sheet works for any target currency`.

---

### Task 9: Entry page integration

**Files:**
- Create: `libs/web/screens/src/screens/entry/useEntryFx.ts` — state `{ currency, rate, rateMode, rateSource, lockedTotal }`, `sheet` open state, `toInput(walletAmount): EntryFx | null`, `reset()`, `fromEntry(e: EntryView)`, `fromCapture(draft, wallet)`
- Modify: `libs/web/screens/src/screens/EntryPage.tsx` (wire the hook: tappable currency on the amount for expense/income; `FxRateStrip` under the amount when foreign; submit sends `amount` = converted/locked wallet amount + `fx`; edit prefill; capture branch around L846–885 replaces the note-append with `fromCapture`; Repeat lock)
- Test: `libs/web/screens/src/screens/__tests__/entry-fx.test.tsx` (new)

**Interfaces:**
- Consumes: Task 7 hooks, Task 8 sheet props (`targetCurrency` = selected wallet's currency; `rememberedSource:'last'`; `fetchOnline` = `fetchPairRate(from, walletCurrency)`).
- Produces: `EntryInput` with `fx` on submit.

Behaviour: new entry starts in wallet currency (PF8). First foreign use with no remembered rate fetches online. Changing wallet: if new wallet currency === fx currency → drop fx, amount box becomes the foreign amount as a plain entry (Review Focus 1); else keep foreign amount, clear rate, reopen rate step. Repeat on → currency not tappable and any fx cleared (PF14). Transfer/trade/loan modes → currency not tappable.

- [ ] **Step 1: Failing tests:** tap currency → pick CNY → type 120 → apply rate 3600 → save sends `{ amount: 432000, fx: {currency:'CNY', amount:12000, rate:3600, rateMode:'rate', rateSource:…} }`; edit a foreign entry shows ¥120 + strip; edit and switch wallet to a CNY wallet → saves `{ amount: 12000 }` with no `fx`; capture draft `CNY 120` into VND wallet → amount box ¥120, rate step open, note unchanged; Repeat on → currency button absent; transfer mode → no currency button.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx nx test web-screens -- entry` → PASS (existing entry tests green).
- [ ] **Step 5:** Commit `feat(web-screens): pay in another currency from the entry page`.

---

### Task 10: List and detail display

**Files:**
- Modify: `libs/web/screens/src/components/TransactionRow.tsx` (entry branch), `libs/web/screens/src/screens/TransactionDetail.tsx`, i18n if a label is missing
- Test: `libs/web/screens/src/components/__tests__/entry-fx-display.test.tsx` (new)

**Interfaces:**
- Consumes: `EntryView.fx`, `fxRateDisplay`, `FxRateStrip`'s `fxRateText`.

Row (PF11): main figure `Amount value={fx.amount} currency={fx.currency} currencyDisplay="code"` with the wallet amount beneath, `approximate` unless `rateMode === 'total'`, same classes pattern as `ExpenseRow` (`fsl-tx-row__fx`). Detail: big foreign amount, wallet amount below, plus an "Exchange rate" fact row (`t('fx.rateFactLabel')`) with `fxRateDisplay` text. Wallet screen uses `TransactionRow`, so it follows. Reports/budgets untouched.

- [ ] **Step 1: Failing tests:** row shows `CNY 120` and `≈ 432.000₫`; `rateMode:'total'` shows no `≈`; USD-wallet row shows `$16.61`; detail shows the rate row `1 CNY = 3.600₫`; plain entry row unchanged (snapshot of classes).
- [ ] **Step 2–4:** FAIL → implement → `npx nx test web-screens` PASS; `npm run lint` and `npm run typecheck` PASS.
- [ ] **Step 5:** Commit `feat(web-screens): show foreign amounts on personal rows`.

---

### Task 11: Seed, manual test note, impeccable pass

**Files:**
- Modify: `scripts/seed-local.mjs`, `scripts/seed-local.test.mjs`, `docs/manual-testing/seed-cheat-sheet.md`
- Create: `docs/manual-testing/wallet-multi-currency.md`

- [ ] **Step 1:** Seed the personal seed user with: ¥120 dinner from the VND wallet (`rate`), ¥560 from the VND wallet (`total`, bank total 2.017.000₫), ¥85 from a USD wallet; extend `seed-local.test.mjs` to assert the three fx rows.
- [ ] **Step 2:** `node --test scripts/seed-local.test.mjs` PASS.
- [ ] **Step 3:** Write the manual note: create/edit/undo, USD wallet, capture SMS `CNY 120`, offline (feed blocked) manual rate, Repeat lock.
- [ ] **Step 4:** `npm run build`, then impeccable critique + audit on the entry page, rate sheet (USD target) and rows at 375 px; fix findings.
- [ ] **Step 5:** `npm test`, `npm run typecheck`, `npm run lint` all PASS. Commit `chore: seed and manual test for wallet multi-currency`.
