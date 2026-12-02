# Travel Group Multi-Currency Expenses (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Do NOT commit changes unless the user explicitly asks.

**Goal:** Enable opt-in multi-currency expense entry, exchange-rate selection (group last rate, cached online rate, or bank VND total / balance subtraction), foreign-currency splits, and paid-currency + VND display for CoinCrew travel groups while keeping all balances, transfers, VietQR, and Sổ chi tiêu settlement in exact whole VND.

**Architecture:** Foreign-currency metadata (`ExpenseMeta.fx`) lives inside `transactions.meta_json` while `transactions.amount` (`currency = 'VND'`) and `transaction_shares.amount` stay exact whole VND integers—so balances, fewest transfers, 1,000₫ rounding, VietQR, `/r/:token`, and Sổ chi tiêu need zero math changes. A new `trips.multi_currency` boolean column gates the feature for `preset = 'trip'` groups, group `fxContext` (last currency + last rate per currency) derives in memory from approved expenses with 0 extra D1 queries, and a 1-row `exchange_rates_cache` D1 table caches a USD-base FX feed for 12 hours. On the web/Mini App, `AmountField` gets an optional currency trigger opening a unified two-step `CurrencyRateSheet` (Currency Picker → Synced Unit Rate & Bank VND Total Editor).

**Tech Stack:** TypeScript 7 (`tsc`), Nx workspaces (`@cc/core`, `@cc/api-db`, `@cc/api`, `@cc/web-i18n`, `@cc/web-util`, `@cc/web-data-access`, `@cc/web-ui`, `@cc/web-screens`), Hono + Drizzle ORM + Cloudflare D1/Workers, React + React Query + Tailwind v4 + shadcn/ui wrappers, Vitest (`@cloudflare/vitest-plugin` for API).

**Spec:** `docs/superpowers/specs/2026-12-01-group-multi-currency-design.md`

## Global Constraints

- **Travel groups only:** Multi-currency switch and currency picker apply exclusively to `preset = 'trip'`. `preset = 'sport'`, group fund incomes, and `preset = 'direct'` stay VND-only.
- **Nx import boundaries:** Lower kinds never import higher (`util → i18n → ui / platform → data-access → screens → app`; `api: util → db → auth → app`; web and API never import each other). Relative imports inside a library; package names (`@cc/...`) across libraries; no `@/` alias. Lint ONLY through `npm run lint` (Nx).
- **Integer money:** `transactions.amount` and `transaction_shares.amount` stay whole VND integers (`1..MAX_AMOUNT`). Foreign amounts in `meta.fx` stay whole minor units (`decimals: 0 | 2` from `CURRENCIES[code]`).
- **Hand-written D1 migrations:** SQL in `apps/api/migrations/0043_group_multi_currency.sql`; update `libs/api/db/src/schema.ts` by hand; never run `drizzle-kit generate`.
- **Cloudflare free plan:** `GET /api/trips/:id`, `POST/PATCH /api/trips`, and `POST/PATCH expenses` add `0` D1 queries; `GET /api/trips/:id/exchange-rate` does `1` PK read (and `1` upsert at most twice/day globally).
- **UI & Design System (`DESIGN.md` / `CLAUDE.md`):** Use `@cc/web-ui` wrappers (`Sheet`, `Button`, `Amount`, `Pill`, `InlineError`, `Icon`) before raw shadcn parts; theme tokens only (no raw hex, no per-component `.css`, must pass `style-guard.test.ts`); `min-h-11` (44px) touch targets; `text-base` (16px) inputs; `tabular-nums` money; Vietnamese first (new lines in `libs/web/i18n/src/vi.ts` marked `// REVIEW`), English second; preserve existing `fsl-*` classes and `data-testid`s; never edit or delete existing tests unless intentionally updating a behavior directly changed by the spec.
- **Web + Zalo Mini App parity:** Same screens in `libs/web/screens`; no browser-only popups; no raw `Drawer`/`Dialog`.

## Review Focus

1. **Zero-share participant in foreign `amounts` / `adjust` split (`[0, 10000, 10000]` CNY):** `distributeWeighted(vndTotal, foreignShares)` must assign `0₫` to zero-share participants and never allocate them a leftover rounding đồng, while VND shares sum to exact `vndTotal` → pinned in Task 1.
2. **Pre-existing cached `trip_views` JSON lacking `multiCurrency` / `fxContext`:** `hasCurrentFields()` in `snapshot.ts` must reject stale cached snapshots so existing travel groups rebuild once cleanly on read → pinned in Task 3.
3. **Upstream FX outage, stale cache, and stablecoin lookup (`USDT`/`USDC`/`DAI`/`EURC`):** Primary feed timeout/error falls back to secondary feed, then stale D1 cache (`stale: true`), then `{ rate: null, source: 'unavailable' }` (`200`, never `5xx`); stablecoins map to `USD`/`EUR` → pinned in Task 4.
4. **Editing an older Day-1 expense + pending guest expense isolation:** Editing Day 1's description/note must not overwrite Day 3's newer CNY rate or `lastCurrency` in `fxContext`, and a guest's pending foreign expense must not affect `fxContext` until approved → pinned in Task 5.
5. **Re-editing foreign amount after locking exact bank VND total + switching currency with typed digits + editing after switch-off:** Editing `185 → 200` CNY recalculates VND using the current unit rate (not shrinking the rate); switching `VND → CNY` keeps typed `120` and hides `AmountSuggestionChips`; turning `multiCurrency` off still permits editing an existing foreign expense in its same currency or switching it back to VND → pinned in Task 5 & Task 8.

---

## File Structure

| Package / App | Create | Modify |
|---|---|---|
| `@cc/core` | `libs/shared/core/src/fx.ts`, `libs/shared/core/test/fx.test.ts` | `libs/shared/core/src/split.ts`, `libs/shared/core/src/api-types.ts`, `libs/shared/core/src/index.ts` |
| `@cc/api-db` | `apps/api/migrations/0043_group_multi_currency.sql` | `libs/api/db/src/schema.ts` |
| `@cc/api` | `apps/api/src/trips/exchangeRates.ts`, `apps/api/test/schema-group-multi-currency.test.ts`, `apps/api/test/trip-multi-currency.test.ts`, `apps/api/test/exchange-rates.test.ts`, `apps/api/test/expense-multi-currency.test.ts` | `apps/api/src/trips/routes.ts`, `apps/api/src/trips/snapshot.ts`, `apps/api/src/trips/view.ts`, `apps/api/src/expenses/routes.ts`, `apps/api/src/expenses/payView.ts`, `apps/api/src/app.ts` |
| `@cc/web-i18n` | — | `libs/web/i18n/src/en.ts`, `libs/web/i18n/src/vi.ts` |
| `@cc/web-util` | `libs/web/util/src/__tests__/split-input-fx.test.ts`, `libs/web/util/src/__tests__/activity-text-fx.test.ts` | `libs/web/util/src/splitInput.ts`, `libs/web/util/src/activityText.ts` |
| `@cc/web-data-access` | `libs/web/data-access/src/exchangeRate.ts` | — |
| `@cc/web-screens` | `libs/web/screens/src/components/MultiCurrencySwitch.tsx`, `libs/web/screens/src/components/CurrencyRateSheet.tsx`, `libs/web/screens/src/components/__tests__/currency-rate-sheet.test.tsx`, `libs/web/screens/src/screens/__tests__/settings-multi-currency.test.tsx`, `libs/web/screens/src/screens/__tests__/expense-form-multi-currency.test.tsx`, `libs/web/screens/src/components/__tests__/expense-fx-display.test.tsx` | `libs/web/screens/src/screens/Settings.tsx`, `libs/web/screens/src/screens/CreateTrip.tsx`, `libs/web/screens/src/components/AmountField.tsx`, `libs/web/screens/src/components/CurrencyPickerSheet.tsx`, `libs/web/screens/src/screens/ExpenseForm.tsx`, `libs/web/screens/src/components/ExpenseRow.tsx`, `libs/web/screens/src/components/ExpenseDetails.tsx`, `libs/web/screens/src/components/ExpenseHistoryList.tsx`, `libs/web/screens/src/components/ApprovalsCard.tsx`, `libs/web/screens/src/screens/ExpensePay.tsx`, `libs/web/screens/src/components/ExpenseBillShare.tsx`, `libs/web/screens/src/lib/remind.ts` |

---

### Task 1: Shared FX Types, Conversion Math, Foreign Split Engine & VND Expression Parser (`@cc/core`)

**Files:**
- Create: `libs/shared/core/src/fx.ts`
- Modify: `libs/shared/core/src/split.ts:34` (export `distributeWeighted`), `libs/shared/core/src/api-types.ts`, `libs/shared/core/src/index.ts`
- Test: `libs/shared/core/test/fx.test.ts`

**Interfaces:**
- Consumes: `CURRENCIES`, `CurrencyCode`, `isCurrencyCode`, `isValidAmount` (`./currency`), `MAX_AMOUNT`, `parseVnd` (`./money`), `computeShares`, `distributeWeighted`, `SplitEntry`, `SplitMode`, `SplitError` (`./split`).
- Produces (exported from `@cc/core`):
  - Types in `api-types.ts`:
    - `ForeignCurrencyCode = Exclude<CurrencyCode, 'VND'>`
    - `FxRateMode = 'rate' | 'total'`
    - `FxRateSource = 'online' | 'group' | 'manual'`
    - `ExpenseFxShare { participantId: string; amount: number; inputValue?: number | null }`
    - `ExpenseFxMeta { currency: ForeignCurrencyCode; amount: number; rate: number; rateMode: FxRateMode; rateSource?: FxRateSource; shares: ExpenseFxShare[] }`
    - `ExpenseFxInput { currency: ForeignCurrencyCode; amount: number; rate: number; rateMode: FxRateMode; rateSource?: FxRateSource }`
    - `TripFxRateEntry { rate: number; updatedAt: string; updatedByName: string }`
    - `TripFxContext { lastCurrency: CurrencyCode; rates: Record<string, TripFxRateEntry> }`
    - `ExchangeRateResponse { currency: ForeignCurrencyCode; rate: number | null; fetchedAt: string | null; source: 'online' | 'unavailable'; stale: boolean }`
    - Additions: `ExpenseMeta.fx?: ExpenseFxMeta`, `ExpenseInput.fx?: ExpenseFxInput | null`, `TripView.trip.multiCurrency?: boolean`, `TripView.fxContext?: TripFxContext`, `CreateTripInput.multiCurrency?: boolean`, `ActivityAction |= 'multi_currency_changed'`, `ExpensePayView.expense.fx?: { currency: ForeignCurrencyCode; amount: number; rate: number; shareAmount: number }`.
  - Functions in `fx.ts`:
    - `MAX_EXCHANGE_RATE = 1_000_000_000`
    - `isForeignCurrencyCode(x: unknown): x is ForeignCurrencyCode`
    - `convertForeignToVnd(foreignMinor: number, currency: ForeignCurrencyCode, rate: number): number | null`
    - `deriveRateFromVndTotal(vndTotal: number, foreignMinor: number, currency: ForeignCurrencyCode): number | null`
    - `isFxTotalConsistent(vndTotal: number, foreignMinor: number, currency: ForeignCurrencyCode, rate: number, rateMode: FxRateMode): boolean`
    - `computeFxShares(totalVnd: number, fxAmount: number, mode: SplitMode, entries: SplitEntry[]): { ok: true; vndShares: { participantId: string; amount: number }[]; fxShares: ExpenseFxShare[] } | { ok: false; error: SplitError }`
    - `evaluateVndExpression(input: string): number | null`
    - `parseExchangeRate(input: string): number | null`
    - `formatExchangeRate(rate: number): string`

- [ ] **Step 1: Write the failing test in `libs/shared/core/test/fx.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  computeFxShares,
  convertForeignToVnd,
  deriveRateFromVndTotal,
  evaluateVndExpression,
  formatExchangeRate,
  isForeignCurrencyCode,
  isFxTotalConsistent,
  parseExchangeRate,
} from '../src/fx';

describe('fx helpers', () => {
  it('validates foreign currency codes (excludes VND)', () => {
    expect(isForeignCurrencyCode('CNY')).toBe(true);
    expect(isForeignCurrencyCode('JPY')).toBe(true);
    expect(isForeignCurrencyCode('VND')).toBe(false);
    expect(isForeignCurrencyCode('XXX')).toBe(false);
  });

  it('converts 2-decimal (CNY/USD) and 0-decimal (JPY/KRW) foreign amounts to whole VND', () => {
    expect(convertForeignToVnd(18500, 'CNY', 3600)).toBe(666_000);
    expect(convertForeignToVnd(5000, 'JPY', 169.5)).toBe(847_500);
    expect(convertForeignToVnd(0, 'USD', 25000)).toBeNull();
    expect(convertForeignToVnd(100, 'USD', -1)).toBeNull();
  });

  it('derives rate rounded to 6 decimals from exact VND total without drift', () => {
    const rate = deriveRateFromVndTotal(668_450, 18500, 'CNY');
    expect(rate).toBe(3613.243243);
    expect(isFxTotalConsistent(668_450, 18500, 'CNY', rate!, 'total')).toBe(true);
    expect(isFxTotalConsistent(666_000, 18500, 'CNY', 3600, 'rate')).toBe(true);
    expect(isFxTotalConsistent(666_001, 18500, 'CNY', 3600, 'rate')).toBe(true);
    expect(isFxTotalConsistent(666_010, 18500, 'CNY', 3600, 'rate')).toBe(false);
  });

  it('evaluates bank balance subtraction and VND shorthands', () => {
    expect(evaluateVndExpression('15000000-14331550')).toBe(668_450);
    expect(evaluateVndExpression('15tr-14,33tr')).toBe(670_000);
    expect(evaluateVndExpression('668.450')).toBe(668_450);
    expect(evaluateVndExpression('500k+168,45k')).toBe(668_450);
    expect(evaluateVndExpression('10000-20000')).toBeNull();
    expect(evaluateVndExpression('10000-10000')).toBeNull();
  });

  it('parses and formats exchange rates for large and small rates', () => {
    expect(parseExchangeRate('3.600')).toBe(3600);
    expect(parseExchangeRate('3613,24')).toBe(3613.24);
    expect(parseExchangeRate('169.5')).toBe(169.5);
    expect(parseExchangeRate('0')).toBeNull();
    expect(formatExchangeRate(3600)).toBe('3.600₫');
    expect(formatExchangeRate(3613.243243)).toBe('3.613,24₫');
    expect(formatExchangeRate(1.58)).toBe('1,58₫');
  });

  it('computes equal/percent/shares splits for both foreign minor units and exact VND', () => {
    const res = computeFxShares(668_450, 18500, 'equal', [
      { participantId: 'a', value: 1 },
      { participantId: 'b', value: 1 },
      { participantId: 'c', value: 1 },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.fxShares.map((s) => s.amount)).toEqual([6167, 6167, 6166]);
    expect(res.vndShares.map((s) => s.amount)).toEqual([222_817, 222_817, 222_816]);
    expect(res.vndShares.reduce((sum, s) => sum + s.amount, 0)).toBe(668_450);
  });

  it('maps foreign amounts/adjust splits (including blanks and zero-share participants) to exact VND without giving 0-share a rounding dong', () => {
    const res = computeFxShares(668_451, 20000, 'amounts', [
      { participantId: 'zero', value: 0 },
      { participantId: 'a', value: 10000 },
      { participantId: 'b', value: null },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.fxShares).toEqual([
      { participantId: 'zero', amount: 0, inputValue: 0 },
      { participantId: 'a', amount: 10000, inputValue: 10000 },
      { participantId: 'b', amount: 10000, inputValue: null },
    ]);
    expect(res.vndShares).toEqual([
      { participantId: 'zero', amount: 0 },
      { participantId: 'a', amount: 334_226 },
      { participantId: 'b', amount: 334_225 },
    ]);
    expect(res.vndShares.reduce((sum, s) => sum + s.amount, 0)).toBe(668_451);
  });

  it('maps foreign adjust splits accurately and rejects negative foreign shares', () => {
    const ok = computeFxShares(360_000, 10000, 'adjust', [
      { participantId: 'a', value: 2000 },
      { participantId: 'b', value: 0 },
    ]);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.fxShares.map((s) => s.amount)).toEqual([6000, 4000]);
      expect(ok.vndShares.map((s) => s.amount)).toEqual([216_000, 144_000]);
    }
    const bad = computeFxShares(360_000, 10000, 'adjust', [
      { participantId: 'a', value: 12000 },
      { participantId: 'b', value: 0 },
    ]);
    expect(bad).toEqual({ ok: false, error: 'NEGATIVE_SHARE' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/core -- test/fx.test.ts`
Expected: FAIL because `../src/fx` does not exist yet.

- [ ] **Step 3: Implement types in `api-types.ts`, export `distributeWeighted` in `split.ts`, implement `libs/shared/core/src/fx.ts`, and re-export in `index.ts`**

- Export `distributeWeighted` in `libs/shared/core/src/split.ts`.
- Add the types and optional fields listed in **Interfaces** to `libs/shared/core/src/api-types.ts`.
- Implement `libs/shared/core/src/fx.ts`:
  - `convertForeignToVnd`: check `isValidAmount(foreignMinor, currency)` and finite `0 < rate <= MAX_EXCHANGE_RATE`; compute `Math.round((foreignMinor / 10 ** CURRENCIES[currency].decimals) * rate)`; return `null` if `< 1` or `> MAX_AMOUNT`.
  - `deriveRateFromVndTotal`: require integer `1 <= vndTotal <= MAX_AMOUNT` and valid `foreignMinor`; compute `Math.round((vndTotal / foreignMajor) * 1_000_000) / 1_000_000`; return `null` if `<= 0` or `> MAX_EXCHANGE_RATE`.
  - `isFxTotalConsistent`: in `'rate'` mode, `Math.abs(vndTotal - Math.round(foreignMajor * rate)) <= 1`; in `'total'` mode, `derivedRate` exists and `Math.abs(rate - derivedRate) <= Math.max(0.01, derivedRate * 0.01)`.
  - `computeFxShares`:
    - Validate `totalVnd` (`1..MAX_AMOUNT`) and `fxAmount` (`1..MAX_AMOUNT`).
    - For `'equal' | 'percent' | 'shares'`: run `computeShares(totalVnd, mode, entries)` and `computeShares(fxAmount, mode, entries)` separately; attach `fxShares` without `inputValue`.
    - For `'amounts' | 'adjust'`: run `computeShares(fxAmount, mode, entries)` first; map `fxRes.shares.map((s) => s.amount)` via `distributeWeighted(totalVnd, weights)` for `vndShares`; attach original `entry.value` as `inputValue` on each `fxShare`.
  - `evaluateVndExpression`: split on `([+\-\u2212])`, parse each term using `parseVnd(term)` (or unsigned digits `0` allowed as right-hand term), apply `+`/`-`, return integer if `1 <= total <= MAX_AMOUNT`, else `null`.
  - `parseExchangeRate`: accept Vietnamese dot-grouped integers (`3.600` -> `3600`), dot-grouped with comma decimals (`3.613,24` -> `3613.24`), or plain decimal with `.` or `,` (`169.5` or `169,5` or `3613,2432`); reject `<= 0` or `> MAX_EXCHANGE_RATE`.
  - `formatExchangeRate`: round to 2 decimals, drop `,00` when whole, dot-separate thousands, suffix `₫`.
- Export `* from './fx'` in `libs/shared/core/src/index.ts`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npm test -w @cc/core -- test/fx.test.ts`
Expected: PASS (all assertions green).

---

### Task 2: Database Migration & Drizzle Schema (`@cc/api-db`)

**Files:**
- Create: `apps/api/migrations/0043_group_multi_currency.sql`
- Modify: `libs/api/db/src/schema.ts:60-88` (add `multiCurrency` to `trips`) and append `exchangeRatesCache` table
- Test: `apps/api/test/schema-group-multi-currency.test.ts`

**Interfaces:**
- Produces:
  - SQL migration `0043_group_multi_currency.sql` adding `trips.multi_currency integer NOT NULL DEFAULT 0` and creating `exchange_rates_cache (base_currency text PRIMARY KEY, rates_json text NOT NULL, fetched_at text NOT NULL)`.
  - Drizzle exports in `libs/api/db/src/schema.ts`: `trips.multiCurrency`, `exchangeRatesCache`.

- [ ] **Step 1: Write the failing schema test in `apps/api/test/schema-group-multi-currency.test.ts`**

Follow existing `apps/api/test/schema-*.test.ts` pattern using `env.DB` (`cloudflare:test`):
- Assert `PRAGMA table_info(trips)` includes column `multi_currency` with `dflt_value === '0'` and `notnull === 1`.
- Assert `PRAGMA table_info(exchange_rates_cache)` has columns `base_currency` (pk=1), `rates_json` (notnull=1), `fetched_at` (notnull=1).
- Assert inserting and reading a row via Drizzle `exchangeRatesCache` succeeds.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/api -- test/schema-group-multi-currency.test.ts`
Expected: FAIL (missing column / missing table / missing `exchangeRatesCache` export).

- [ ] **Step 3: Write `apps/api/migrations/0043_group_multi_currency.sql` and update `libs/api/db/src/schema.ts`**

```sql
ALTER TABLE trips ADD COLUMN multi_currency integer NOT NULL DEFAULT 0;

CREATE TABLE exchange_rates_cache (
  base_currency text PRIMARY KEY,
  rates_json text NOT NULL,
  fetched_at text NOT NULL
);
```

Update `libs/api/db/src/schema.ts`:
- Add `multiCurrency: integer('multi_currency').notNull().default(0)` to `trips`.
- Add `export const exchangeRatesCache = sqliteTable('exchange_rates_cache', { baseCurrency: text('base_currency').primaryKey(), ratesJson: text('rates_json').notNull(), fetchedAt: text('fetched_at').notNull() });`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @cc/api -- test/schema-group-multi-currency.test.ts`
Expected: PASS.

---

### Task 3: Travel Group Multi-Currency Switch & Snapshot `fxContext` (`apps/api`)

**Files:**
- Modify: `apps/api/src/trips/routes.ts:60-200, 641-720` (`POST /trips`, `PATCH /trips/:id`)
- Modify: `apps/api/src/trips/snapshot.ts:141-150, 359-506` (`hasCurrentFields`, `buildSnapshot` with `trip.multiCurrency` and `fxContext`)
- Modify: `apps/api/src/trips/view.ts:305-321` (include `fxContext` in `TripView`)
- Test: `apps/api/test/trip-multi-currency.test.ts`

**Interfaces:**
- Consumes: `trips.multiCurrency` (Task 2), `TripFxContext`, `ActivityAction` (Task 1).
- Produces:
  - `POST /api/trips`: accepts optional boolean `multiCurrency` (`422` if non-boolean or if `multiCurrency === true && preset !== 'trip'`).
  - `PATCH /api/trips/:id`: accepts optional boolean `multiCurrency` (`403` if `preset !== 'trip'`, requires `ensure(actor, 'set_fewest')`, logs `'multi_currency_changed'`).
  - `TripView.trip.multiCurrency: boolean` and `TripView.fxContext?: TripFxContext` (populated when `trip.preset === 'trip'` and (`trip.multiCurrency` or any foreign expense exists); computed in memory with 0 extra DB queries).

- [ ] **Step 1: Write the failing tests in `apps/api/test/trip-multi-currency.test.ts`**

Cover:
1. Creating a `trip` with `multiCurrency: true` persists and returns `view.trip.multiCurrency === true` and `view.fxContext = { lastCurrency: 'VND', rates: {} }`; default without flag is `false`.
2. Creating a `sport` group with `multiCurrency: true` returns `422`.
3. Admin toggling `PATCH /api/trips/:id` `{ multiCurrency: true }` and `{ multiCurrency: false }` succeeds (`204`), updates `TripView.trip.multiCurrency`, and writes `'multi_currency_changed'` activity row; non-admin member receives `403`; sport group receives `403`; `theme` + `multiCurrency` combined returns `422`.
4. **Review Focus #2 (stale `trip_views` cache):** Manually inserting a legacy `trip_views` row at the trip's current `version` missing `multiCurrency` / `fxContext` triggers a rebuild on `GET /api/trips/:id` and returns `multiCurrency` accurately.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/api -- test/trip-multi-currency.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `routes.ts`, `snapshot.ts`, and `view.ts`**

- In `apps/api/src/trips/routes.ts`:
  - `POST /trips`: validate optional boolean `body.multiCurrency`; reject `multiCurrency === true && preset !== 'trip'` with `422`; include `multiCurrency: body.multiCurrency ? 1 : 0` in `trips` insert.
  - `PATCH /trips/:id`: accept `hasMultiCurrency = body?.multiCurrency !== undefined`; validate boolean and reject combining with `hasTheme`; enforce `actor.trip.preset === 'trip'` (`403`) and `ensure(actor, 'set_fewest')`; set `patchSet.multiCurrency = body.multiCurrency ? 1 : 0`; emit `action: 'multi_currency_changed'` when patching `multiCurrency` alone (and include `details.multiCurrency`).
- In `apps/api/src/trips/snapshot.ts`:
  - Update `hasCurrentFields(view)` to also require `'multiCurrency' in view.trip`.
  - In `buildSnapshot`: set `trip.multiCurrency = trip.multiCurrency === 1`.
  - Derive `fxContext` in memory (0 extra DB queries) when `trip.preset === 'trip'` and (`trip.multiCurrency === 1` || any expense has `meta?.fx`):
    - Build `personNameMap = new Map(people.map((p) => [p.id, p.name]))`.
    - For each `e` in `expenseViews` with `e.status === 'approved'`: compute its original creation time `originCreatedAt` = earliest `createdAt` across `[e, ...(e.history ?? [])]`, so editing an old expense's typo doesn't jump it ahead of newer expenses.
    - Sort approved expenses descending by `originCreatedAt` (tie-break by `e.createdAt` desc, `e.id` desc).
    - `lastCurrency` = newest approved expense's `meta?.fx?.currency ?? 'VND'` (or `'VND'` if none).
    - `rates`: for each approved expense with `e.meta?.fx`, record the first (newest) entry per currency code `{ rate: fx.rate, updatedAt: e.createdAt ?? originCreatedAt, updatedByName: personNameMap.get(e.createdById) ?? '' }`.
- In `apps/api/src/trips/view.ts`: include `...(snapshot.fxContext ? { fxContext: snapshot.fxContext } : {})` in the returned `TripView`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @cc/api -- test/trip-multi-currency.test.ts`
Expected: PASS.

---

### Task 4: Cached Online Exchange Rate Endpoint (`apps/api`)

**Files:**
- Create: `apps/api/src/trips/exchangeRates.ts`
- Modify: `apps/api/src/app.ts:11, 59` (mount `exchangeRateRoutes()`)
- Test: `apps/api/test/exchange-rates.test.ts`

**Interfaces:**
- Consumes: `exchangeRatesCache` (Task 2), `CURRENCIES`, `isForeignCurrencyCode`, `ForeignCurrencyCode`, `ExchangeRateResponse` (Task 1), `resolveActor`, `assertWritable` (`@cc/api-auth/actor`).
- Produces:
  - `export type FxFetchFn = (url: string, init?: RequestInit) => Promise<Response>`
  - `export function exchangeRateRoutes(fetchFn?: FxFetchFn): Hono<AppBindings>`
  - Endpoint `GET /api/trips/:id/exchange-rate?currency=<code>` returning `ExchangeRateResponse` (`200`).

- [ ] **Step 1: Write the failing tests in `apps/api/test/exchange-rates.test.ts`**

Using a mockable `fetchFn` injected into `exchangeRateRoutes(mockFetch)` (mounted in a Hono test app or `createApp`), test:
1. Guards: rejects `viewer` (`403`), sport group (`403`), travel group with `multiCurrency = 0` (`403`), archived group (`403`), `currency=VND` or `currency=XXX` (`422`); allows both member and guest on active multi-currency travel group (`200`).
2. Cache miss → fetches `https://open.er-api.com/v6/latest/USD`, computes `vndPerUnit = rates.VND / rates[code]` (e.g. `VND=25450, CNY=7.1 -> 3584.507042`), stores 1 row (`base_currency='USD'`) in `exchange_rates_cache`, returns `{ currency: 'CNY', rate: 3584.507042, source: 'online', stale: false }`.
3. Cache hit within 12h → makes `0` external fetches and returns cached rate with `stale: false`.
4. **Review Focus #3 (fallbacks & stablecoins):**
   - Primary feed throws / returns 500 → falls back to `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json` and caches result.
   - Both feeds fail with expired cache row (>12h) → returns cached rate with `stale: true` (`200`).
   - Both feeds fail with empty cache → returns `{ currency: 'CNY', rate: null, fetchedAt: null, source: 'unavailable', stale: false }` (`200`, never `5xx`).
   - Stablecoin mapping: `USDT`/`USDC`/`DAI` fall back to `USD` rate and `EURC` falls back to `EUR` rate when absent from the fiat feed.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/api -- test/exchange-rates.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `apps/api/src/trips/exchangeRates.ts` and mount in `apps/api/src/app.ts`**

- TTL constant: `CACHE_TTL_MS = 12 * 60 * 60 * 1000` (12 hours); upstream timeout: `5_000` ms via `AbortSignal.timeout(5_000)` (guarded if `AbortSignal.timeout` unavailable).
- Primary parser: `open.er-api.com/v6/latest/USD` → `json.rates` (`Record<string, number>`).
- Secondary parser: `cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json` → uppercase keys from `json.usd` (`Record<string, number>`).
- Keep only keys needed for `CURRENCY_CODES` + `VND` when storing `rates_json` (~1.5 KB).
- Stablecoin alias map when direct key missing: `{ USDT: 'USD', USDC: 'USD', DAI: 'USD', EURC: 'EUR' }`.
- Compute `rate = Math.round((vndPerUsd / curPerUsd) * 1_000_000) / 1_000_000`.
- Mount `app.route('/api', exchangeRateRoutes())` right after `tripRoutes()` in `apps/api/src/app.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @cc/api -- test/exchange-rates.test.ts`
Expected: PASS.

---

### Task 5: Foreign-Currency Group Expenses API, Validation, Rollback & PayView (`apps/api`)

**Files:**
- Modify: `apps/api/src/expenses/routes.ts:58-68, 193-584, 621-920`
- Modify: `apps/api/src/expenses/payView.ts:162-186`
- Test: `apps/api/test/expense-multi-currency.test.ts`

**Interfaces:**
- Consumes: `computeFxShares`, `deriveRateFromVndTotal`, `isForeignCurrencyCode`, `isFxTotalConsistent`, `isValidAmount`, `MAX_EXCHANGE_RATE`, `ExpenseFxInput`, `ExpenseFxMeta` (Task 1), `trips.multiCurrency` (Task 2).
- Produces:
  - `POST /api/trips/:id/expenses` and `PATCH /api/trips/:id/expenses/:eid` accepting optional `fx?: ExpenseFxInput | null`.
  - Activity `details` on `expense_added` / `expense_edited` carrying optional `fxCurrency`, `fxAmount`, `fxRate`.
  - `GET /api/trips/:id/expenses/:eid/pay` returning optional `expense.fx: { currency, amount, rate, shareAmount }`.

- [ ] **Step 1: Write the failing tests in `apps/api/test/expense-multi-currency.test.ts`**

Cover:
1. Adding a foreign expense (`CNY`, `amount: 668450`, `fx: { currency: 'CNY', amount: 18500, rate: 3613.243243, rateMode: 'total', rateSource: 'manual' }`, `mode: 'equal'`) stores `transactions.amount = 668450`, `transactions.currency = 'VND'`, exact VND `transaction_shares` summing to `668450`, and `meta.fx.shares` summing to `18500`; updates `TripView.fxContext` (`lastCurrency: 'CNY'`, `rates.CNY.rate = 3613.243243`).
2. Foreign `amounts` (with blank/auto box) and `adjust` splits compute exact foreign shares and proportional whole-VND shares summing to `amount`, preserving foreign `inputValue` (`null` for blank) in `meta.fx.shares`.
3. Validation & guards:
   - Rejects `fx` on `sport` or `direct` group (`403`).
   - Rejects `POST` with `fx` when `trip.multiCurrency === 0` (`403`).
   - Rejects `fx` combined with `paidFromFund` or `sport` (`422`).
   - Rejects mismatched `amount` vs `fx.amount * fx.rate` (`422`).
   - **Review Focus #5 (switch turned off after foreign expenses exist):** `PATCH` on an existing `CNY` expense after `multiCurrency` is switched `false` succeeds when keeping `CNY` (updating amount/rate) OR switching back to `VND` (`fx: null`), and rejects (`403`) switching to a different foreign currency (`USD`).
4. **Review Focus #4 (Day-1 edit ordering + pending guest isolation):**
   - Member adds Day 1 CNY expense (rate `3550`), then Day 3 CNY expense (rate `3620`), then edits Day 1's description (rate still `3550`) → `fxContext.rates.CNY.rate` remains `3620`!
   - Guest submits a pending USD expense (`rate: 25900`) → while `pending`, `fxContext.lastCurrency` stays `'CNY'` and `fxContext.rates.USD` is absent; once a member approves it, `fxContext.rates.USD.rate` becomes `25900`!
5. Rollback of a foreign expense preserves the target version's `meta.fx` and VND shares.
6. `GET /api/trips/:id/expenses/:eid/pay` includes `expense.fx = { currency: 'CNY', amount: 18500, rate: 3613.243243, shareAmount: 6167 }` alongside exact VND `row.share` and VietQR `pay.payload`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/api -- test/expense-multi-currency.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `apps/api/src/expenses/routes.ts` and `apps/api/src/expenses/payView.ts`**

- Update `validateExpenseInput` signature to accept `opts: { trip: TripRow; existingFxCurrency?: ForeignCurrencyCode | null }`.
- When `input.fx !== undefined && input.fx !== null`:
  - Check `trip.preset === 'trip'` (`403`), reject if `paidFromFund` or `rawSport` (`422`).
  - Check `trip.multiCurrency === 1 || opts.existingFxCurrency === fx.currency` (`403` otherwise).
  - Validate `isForeignCurrencyCode(fx.currency)`, `isValidAmount(fx.amount, fx.currency)`, finite `0 < fx.rate <= MAX_EXCHANGE_RATE`, `fx.rateMode === 'rate' || fx.rateMode === 'total'`, optional `fx.rateSource` in `['online', 'group', 'manual']`, and `isFxTotalConsistent(amount, fx.amount, fx.currency, fx.rate, fx.rateMode)`.
  - If `fx.rateMode === 'total'`, canonicalize stored `rate = deriveRateFromVndTotal(amount, fx.amount, fx.currency)!`.
  - Compute shares via `computeFxShares(amount, fx.amount, mode, sortedEntries)` (422 on `!res.ok`).
  - Build `transaction_shares` rows from `res.vndShares` (for `amounts`/`adjust`, store `sh.amount` in `inputValue` and `inputAuto: 0` for legacy VND readers; for `equal`/`percent`/`shares`, keep existing `inputValue`/`inputAuto` logic); store `meta = { fx: { currency, amount: fx.amount, rate: storedRate, rateMode: fx.rateMode, ...(fx.rateSource ? { rateSource: fx.rateSource } : {}), shares: res.fxShares } }`.
- Include `...(validated.meta?.fx ? { fxCurrency: validated.meta.fx.currency, fxAmount: validated.meta.fx.amount, fxRate: validated.meta.fx.rate } : {})` in `details` on both `expense_added` and `expense_edited` (`writeExpenseEdit`).
- In `apps/api/src/expenses/payView.ts`: if `expense.meta?.fx`, find `fxShare = expense.meta.fx.shares.find((s) => s.participantId === rowId)?.amount ?? 0` and attach `fx: { currency: expense.meta.fx.currency, amount: expense.meta.fx.amount, rate: expense.meta.fx.rate, shareAmount: fxShare }` on `expense`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @cc/api -- test/expense-multi-currency.test.ts`
Expected: PASS.

---

### Task 6: i18n Copy, Currency-Aware `splitInput`, `activityText` & `exchangeRate` Data-Access Hook (`@cc/web-i18n`, `@cc/web-util`, `@cc/web-data-access`)

**Files:**
- Create: `libs/web/data-access/src/exchangeRate.ts`
- Modify: `libs/web/i18n/src/en.ts`, `libs/web/i18n/src/vi.ts`
- Modify: `libs/web/util/src/splitInput.ts:1-84`
- Modify: `libs/web/util/src/activityText.ts:1-147`
- Test: `libs/web/util/src/__tests__/split-input-fx.test.ts`, `libs/web/util/src/__tests__/activity-text-fx.test.ts`

**Interfaces:**
- Consumes: `CURRENCIES`, `CurrencyCode`, `ForeignCurrencyCode`, `ExchangeRateResponse`, `formatMoney`, `parseMoney`, `formatExchangeRate` (`@cc/core`), `apiGet` (`@cc/web-data-access/client`).
- Produces:
  - `fetchExchangeRate(tripId: string, currency: ForeignCurrencyCode): Promise<ExchangeRateResponse>` in `@cc/web-data-access/exchangeRate`.
  - Currency-aware `toEntryValue(mode, display, currency?: CurrencyCode)`, `readSplitInput(mode, text, currency?: CurrencyCode)`, `fromEntryValue(mode, value, currency?: CurrencyCode)` (default `'VND'`, 100% backward compatible).
  - Updated `activityLine()` handling `'multi_currency_changed'` and foreign `fxAmount`/`fxCurrency` on `expense_added`/`expense_edited`.
  - New i18n keys in `en.ts` & `vi.ts` (all new `vi.ts` strings suffixed `// REVIEW`):
    - `multiCurrency.title`, `multiCurrency.explain`, `multiCurrency.createExplain`, `multiCurrency.turnedOffHint`
    - `fx.pickCurrency`, `fx.usedInGroup`, `fx.lastRateMeta`, `fx.onlineOnSelect`, `fx.rateTitle`, `fx.enteringAmount`, `fx.noAmountYet`, `fx.unitRateLabel`, `fx.originGroup`, `fx.originOnline`, `fx.originOnlineStale`, `fx.originManual`, `fx.originBankTotal`, `fx.fetchOnline`, `fx.onlineUnavailable`, `fx.vndTotalLabel`, `fx.vndTotalPlaceholder`, `fx.vndTotalHint`, `fx.vndTotalNeedsAmount`, `fx.vndTotalInvalid`, `fx.insertMinus`, `fx.apply`, `fx.editRate`, `fx.setRate`, `fx.switchToVnd`, `fx.rateFactLabel`, `fx.rateSummary`, `fx.rateApproxSummary`, `fx.originalReceipt`, `fx.billForeignMeta`, `fx.splitCurrencyHint`
    - `activity.multiCurrencyEnabled`, `activity.multiCurrencyDisabled`, `activity.action.multi_currency_changed`.

- [ ] **Step 1: Write the failing unit tests in `libs/web/util/src/__tests__/split-input-fx.test.ts` and `activity-text-fx.test.ts`**

- `split-input-fx.test.ts`:
  - `readSplitInput('amounts', '61,50', 'CNY')` → `{ ok: true, value: 6150 }`
  - `readSplitInput('amounts', '61.5', 'USD')` → `{ ok: true, value: 6150 }`
  - `readSplitInput('amounts', '50k', 'CNY')` → `{ ok: false }` (`k` shorthand stays VND-only)
  - `readSplitInput('amounts', '1500', 'JPY')` → `{ ok: true, value: 1500 }`
  - `readSplitInput('adjust', '+25,50', 'CNY')` → `{ ok: true, value: 2550 }`, `readSplitInput('adjust', '-10', 'CNY')` → `{ ok: true, value: -1000 }`
  - `fromEntryValue('amounts', 6150, 'CNY')` → `'61,50'`; `fromEntryValue('amounts', 6100, 'CNY')` → `'61'`; `fromEntryValue('amounts', 1500, 'JPY')` → `'1.500'`
  - Existing VND defaults unchanged: `readSplitInput('amounts', '50k')` → `{ ok: true, value: 50000 }`.
- `activity-text-fx.test.ts`:
  - `expense_added` with `fxCurrency: 'CNY', fxAmount: 18500, amount: 668450` includes both `185,00 ¥` and `668.450₫`.
  - `multi_currency_changed` with `multiCurrency: true` / `false` renders localized enabled/disabled sentence.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w @cc/web-util -- src/__tests__/split-input-fx.test.ts src/__tests__/activity-text-fx.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement i18n keys, `splitInput.ts`, `activityText.ts`, and `libs/web/data-access/src/exchangeRate.ts`**

- Add matching keys to `libs/web/i18n/src/en.ts` and `libs/web/i18n/src/vi.ts` (every new Vietnamese string marked `// REVIEW`).
- Update `libs/web/util/src/splitInput.ts`: when `currency === 'VND'` (default), preserve exact existing behavior; when `currency !== 'VND'`, parse `amounts` and `adjust` magnitudes via `parseMoney(s, currency)`, and format via `CURRENCIES[currency].decimals === 0` (dot-grouped integer) or `decimals === 2` (`whole` when `frac === 0`, else `whole,frac` with `,`).
- Update `libs/web/util/src/activityText.ts`: add `multi_currency_changed` case; on `expense_added`/`expense_edited`, when `isForeignCurrencyCode(d.fxCurrency)` and valid `d.fxAmount`, format `amount` as `${formatMoney(d.fxAmount, d.fxCurrency)} (≈ ${formatVnd(d.amount)})`.
- Create `libs/web/data-access/src/exchangeRate.ts` calling `apiGet<ExchangeRateResponse>(`/api/trips/${tripId}/exchange-rate?currency=${encodeURIComponent(currency)}`, tripId)`.

- [ ] **Step 4: Run tests and verify**

Run: `npm test -w @cc/web-util -- src/__tests__/split-input-fx.test.ts src/__tests__/activity-text-fx.test.ts`
Expected: PASS.

---

### Task 7: Group Multi-Currency Switch UI, `AmountField` Trigger & Two-Step `CurrencyRateSheet` (`@cc/web-screens`)

**Files:**
- Create: `libs/web/screens/src/components/MultiCurrencySwitch.tsx`
- Create: `libs/web/screens/src/components/CurrencyRateSheet.tsx`
- Modify: `libs/web/screens/src/screens/Settings.tsx:188-200` (render `MultiCurrencySwitch` for admins on `preset === 'trip' && !archived`)
- Modify: `libs/web/screens/src/screens/CreateTrip.tsx` (optional `multiCurrency` switch card when `preset === 'trip'`, sent in `CreateTripInput`)
- Modify: `libs/web/screens/src/components/AmountField.tsx:62-183` (optional `onCurrencyClick` & `currencyDisabled` props)
- Modify: `libs/web/screens/src/components/CurrencyPickerSheet.tsx:22-134` (optional `pinnedCodes`, `codeMeta`, `closeOnSelect` props so `CurrencyRateSheet` can reuse its list cleanly!)
- Test: `libs/web/screens/src/components/__tests__/currency-rate-sheet.test.tsx`, `libs/web/screens/src/screens/__tests__/settings-multi-currency.test.tsx`

**Interfaces:**
- Consumes: `CURRENCIES`, `CurrencyCode`, `ForeignCurrencyCode`, `FxRateMode`, `FxRateSource`, `TripFxContext`, `evaluateVndExpression`, `convertForeignToVnd`, `deriveRateFromVndTotal`, `parseExchangeRate`, `formatExchangeRate` (`@cc/core`), `fetchExchangeRate` (Task 6), `Sheet`, `Button`, `Pill`, `InlineError`, `Switch`, `Input`, `Label`, `Icon` (`@cc/web-ui`).
- Produces:
  - `MultiCurrencySwitch({ view }: { view: TripView })`
  - `AmountFieldProps.onCurrencyClick?: () => void` (when omitted, `AmountField` renders identically to today; when provided, trailing symbol becomes a `min-h-11` pill button with `data-testid="amount-currency-trigger"`, `${code} ${symbol}` + `chevronDown`).
  - `CurrencyRateSheetProps`:
    ```ts
    export interface CurrencyRateResult {
      currency: CurrencyCode;
      rate: number;
      rateMode: FxRateMode;
      rateSource: FxRateSource;
      lockedVndTotal: number | null;
    }
    export interface CurrencyRateSheetProps {
      open: boolean;
      initialStep: 'currency' | 'rate';
      onClose: () => void;
      tripId: string;
      currency: CurrencyCode;
      foreignMinor: number | null;
      rate: number | null;
      rateMode: FxRateMode;
      rateSource: FxRateSource;
      lockedVndTotal: number | null;
      fxContext?: TripFxContext;
      /** True when editing an existing foreign expense after the group's switch was turned off: allows editing rate or switching to VND, hides picking other foreign currencies. */
      lockedToExistingCurrency?: boolean;
      onApply: (next: CurrencyRateResult) => void;
    }
    ```

- [ ] **Step 1: Write the failing component tests**

- `currency-rate-sheet.test.tsx`:
  1. Opening on `initialStep="currency"` shows **"Đã dùng trong nhóm"** section pinning group currencies with their last rate; clicking `VND` calls `onApply({ currency: 'VND', ... })` and closes immediately; clicking `CNY` advances inside the same `Sheet` to Step 2 (`Tỷ giá · …`) with a `←` back button.
  2. Selecting a first-time currency (`JPY`, not in `fxContext.rates`) triggers `fetchExchangeRate(tripId, 'JPY')`, shows a skeleton while pending, then fills the fetched online rate; if fetch returns `{ rate: null, source: 'unavailable' }`, shows manual fallback text without blocking manual entry.
  3. Two-way sync in Step 2:
     - Editing unit rate (`3600`) updates VND total (`666.000₫`) and sets `rateMode: 'rate'`.
     - Typing bank balance subtraction (`15000000-14331550`) in VND total (and clicking the `−` quick-insert button) evaluates `= 668.450₫`, updates implied unit rate (`3.613,24`), sets `rateMode: 'total'`, and `onApply` returns exact `lockedVndTotal: 668450`.
     - When `foreignMinor === null`, VND total field is disabled with hint while unit rate field stays editable.
  4. When `lockedToExistingCurrency === true`, Step 2 hides the `←` back-to-picker button and renders a `"Chuyển về VND"` action that calls `onApply` with `currency: 'VND'`.
- `settings-multi-currency.test.tsx`:
  1. Renders `MultiCurrencySwitch` for an admin on a `trip` group and patches `PATCH /api/trips/:id` `{ multiCurrency: true }` on toggle.
  2. Hides `MultiCurrencySwitch` for a non-admin member, for a `sport` group, and for an archived group.
  3. `CreateTrip` shows the multi-currency switch only when `preset === 'trip'` (hidden on `sport`), and sends `multiCurrency: true` in `POST /api/trips` when toggled on.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w @cc/web-screens -- src/components/__tests__/currency-rate-sheet.test.tsx src/screens/__tests__/settings-multi-currency.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `MultiCurrencySwitch`, `Settings`, `CreateTrip`, `AmountField`, `CurrencyPickerSheet`, and `CurrencyRateSheet`**

- `MultiCurrencySwitch.tsx`: mirror `RoundTransfersSwitch.tsx` (`fsl-multi-currency` class, `Switch`, `useTripAction`, `PATCH '' { multiCurrency: !on }`).
- `Settings.tsx`: render `<MultiCurrencySwitch view={view} />` when `view.trip.preset === 'trip' && !view.trip.archived && can(actorOf(view), 'set_fewest')`.
- `CreateTrip.tsx`: add `multiCurrency` boolean state (reset to `false` if user switches preset to `'sport'`); render a white `rounded-xl` switch row when `preset === 'trip'`; include `multiCurrency: true` in `CreateTripInput` when enabled.
- `AmountField.tsx`: add optional `onCurrencyClick?: () => void`; when set, render trailing `<button type="button" data-testid="amount-currency-trigger" ...>` (`min-h-11`, `rounded-full`, `${currency} ${symbol}` + `<Icon name="chevronDown" size={14} />`, `bg-secondary text-secondary-foreground` when `currency !== 'VND'`, `bg-muted text-foreground` when `'VND'`). Keep existing `<span>{symbol}</span>` untouched when `onCurrencyClick` is omitted!
- `CurrencyPickerSheet.tsx`: extract reusable `CurrencyPickerList` (supporting optional `pinnedCodes?: CurrencyCode[]` and `codeMeta?: Partial<Record<CurrencyCode, string>>`) so both `CurrencyPickerSheet` and `CurrencyRateSheet` Step 1 share the exact same 55-currency search/list without duplicating code.
- `CurrencyRateSheet.tsx`: single `Sheet` managing `'currency' | 'rate'` step with focus management on step switch, two synced fields (unit rate + bank VND total with inline `−` quick-insert button), online rate fetch + skeleton + stale neutral caption (never Turmeric!) + offline manual fallback + `↻ Lấy tỷ giá online` button + `Áp dụng` primary pill button.

- [ ] **Step 4: Run tests to verify it passes**

Run: `npm test -w @cc/web-screens -- src/components/__tests__/currency-rate-sheet.test.tsx src/screens/__tests__/settings-multi-currency.test.tsx`
Expected: PASS.

---

### Task 8: `ExpenseForm` Multi-Currency Add & Edit Integration (`@cc/web-screens`)

**Files:**
- Modify: `libs/web/screens/src/screens/ExpenseForm.tsx`
- Test: `libs/web/screens/src/screens/__tests__/expense-form-multi-currency.test.tsx`

**Interfaces:**
- Consumes: `CurrencyRateSheet`, `CurrencyRateResult`, `AmountField.onCurrencyClick` (Task 7), `computeFxShares`, `convertForeignToVnd`, `deriveRateFromVndTotal`, `formatExchangeRate`, `formatMoney`, `parseMoney` (`@cc/core`), `fetchExchangeRate` (Task 6), currency-aware `readSplitInput` / `fromEntryValue` (Task 6).
- Produces: Complete multi-currency add & edit experience in `ExpenseForm` submitting `ExpenseInput` with `amount` (exact VND) + `fx` + foreign-currency `entries` (for `amounts`/`adjust`).

- [ ] **Step 1: Write the failing tests in `libs/web/screens/src/screens/__tests__/expense-form-multi-currency.test.tsx`**

Cover:
1. VND-only travel group (`multiCurrency: false`) and sport group render NO `amount-currency-trigger` and behave identically to today.
2. Multi-currency travel group with `fxContext: { lastCurrency: 'CNY', rates: { CNY: { rate: 3600, updatedAt: '...', updatedByName: 'An' } } }` opens a new expense defaulted to `CNY` with rate `3600`; typing `100` shows `≈ 360.000₫` and `1 CNY = 3.600₫` in the tappable rate strip (`data-testid="fx-rate-strip"`), hides `AmountSuggestionChips`, and submits `POST /api/trips/:id/expenses` with `{ amount: 360000, fx: { currency: 'CNY', amount: 10000, rate: 3600, rateMode: 'rate', rateSource: 'group' }, ... }`.
3. **Review Focus #5 (keep typed digits & exact-total release):**
   - Starting on `VND`, typing `120`, then clicking currency trigger → picking `CNY` → applying rate `3600` keeps `120` in the amount box and computes `432.000₫` (hiding `AmountSuggestionChips`).
   - Locking exact VND `668.450₫` for `185` CNY in Step 2 shows `668.450₫`; subsequently editing `185` → `200` on the main form recalculates VND using the active rate (`Math.round(200 * 3613.243243) = 722.649₫`) instead of holding `668.450₫`.
4. Foreign `amounts` and `adjust` splits: typing `85` and `100` in CNY (with blank box auto-filling remainder) displays each person's foreign share + `≈ VND` share and sends foreign minor `entries` (`8500`, `10000`) with `fx` on submit.
5. Edit mode on an existing foreign expense (`meta.fx`) initializes `AmountField` to the paid foreign amount (`185` CNY), shows converted VND below (`≈ 668.450₫`), pre-fills foreign `amounts`/`adjust` inputs from `meta.fx.shares[].inputValue`, and patches cleanly; when `trip.multiCurrency` is later `false`, tapping the rate strip still opens Step 2 with `"Chuyển về VND"` and allows editing the existing foreign expense.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/web-screens -- src/screens/__tests__/expense-form-multi-currency.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement multi-currency state & rendering in `libs/web/screens/src/screens/ExpenseForm.tsx`**

- Determine `isMultiCurrencyTrip = view.trip.preset === 'trip' && Boolean(view.trip.multiCurrency) && !fromFund && !sportShown` and `hasEditableExistingFx = isEdit && Boolean(expense?.meta?.fx) && !fromFund && !sportShown`.
- Initialize `currency`: on edit → `expense?.meta?.fx?.currency ?? 'VND'`; on new → `isMultiCurrencyTrip ? (view.fxContext?.lastCurrency ?? 'VND') : 'VND'`.
- Initialize `fxRate`, `fxRateMode`, `fxRateSource`, `lockedVndTotal` from `expense.meta.fx` (on edit) or `view.fxContext?.rates[initialCurrency]` (on new).
- Initialize `amountText` on edit: if `expense.meta?.fx`, `fromEntryValue('amounts', expense.meta.fx.amount, expense.meta.fx.currency)`; else existing `fromEntryValue('amounts', expense.amount)`.
- Initialize `amountsInputs` / `adjustInputs` on edit: if `expense.meta?.fx`, pre-fill from `expense.meta.fx.shares` using `fromEntryValue(mode, s.inputValue ?? null, expense.meta.fx.currency)`.
- Currency-aware parsing in `AmountField`:
  - `currency === 'VND'`: keep existing `parseGroupAmount` / `sanitizeGroupAmount` + `AmountSuggestionChips`.
  - `currency !== 'VND'`: `parseMoney(text, currency) ?? evaluateAmountExpression(text, currency)` with decimal-appropriate sanitizer; hide `AmountSuggestionChips`.
  - When user edits `amountText` while `fxRateMode === 'total'`, switch `fxRateMode` to `'rate'` and clear `lockedVndTotal` so VND recalculates naturally from the active unit rate.
- Pass `onCurrencyClick={isMultiCurrencyTrip ? () => openFxSheet('currency') : undefined}` to `AmountField`.
- Render tappable conversion/rate strip (`data-testid="fx-rate-strip"`) directly below `AmountField` whenever `currency !== 'VND'` (opening `CurrencyRateSheet` directly on `initialStep="rate"`, passing `lockedToExistingCurrency={!isMultiCurrencyTrip && hasEditableExistingFx}`).
- Compute `vndTotal` (from `lockedVndTotal` in `'total'` mode or `convertForeignToVnd(parsedForeignAmount, currency, fxRate)` in `'rate'` mode).
- Compute splits via `computeFxShares(vndTotal, parsedForeignAmount, mode, entries)` when `currency !== 'VND'`, displaying stacked foreign + `≈ VND` share per row (applying `roundToThousand` only to VND display when `view.trip.roundTransfers` is on) and foreign-formatted `splitCaption`.
- Disable submit when `currency !== 'VND'` and (`fxRate === null` || `vndTotal === null`).
- On submit (`POST`/`PATCH`): send `amount: vndTotal` and `fx: currency !== 'VND' ? { currency, amount: parsedForeignAmount, rate: fxRate, rateMode: fxRateMode, rateSource: fxRateSource } : null`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @cc/web-screens -- src/screens/__tests__/expense-form-multi-currency.test.tsx`
Expected: PASS.

---

### Task 9: Read, Approval, History & Share Surfaces + Full Suite Verification (`@cc/web-screens`)

**Files:**
- Modify: `libs/web/screens/src/components/ExpenseRow.tsx`
- Modify: `libs/web/screens/src/components/ExpenseDetails.tsx`
- Modify: `libs/web/screens/src/components/ExpenseHistoryList.tsx`
- Modify: `libs/web/screens/src/components/ApprovalsCard.tsx`
- Modify: `libs/web/screens/src/screens/ExpensePay.tsx`
- Modify: `libs/web/screens/src/components/ExpenseBillShare.tsx`
- Modify: `libs/web/screens/src/lib/remind.ts`
- Test: `libs/web/screens/src/components/__tests__/expense-fx-display.test.tsx`

**Interfaces:**
- Consumes: `ExpenseView.meta.fx`, `ExpensePayView.expense.fx`, `formatMoney`, `formatExchangeRate`, `formatVnd`, `roundToThousand` (`@cc/core`), `<Amount currency={...} approximate />` (`@cc/web-ui/components/Amount`).
- Produces: Consistent paid-currency + calculated-VND display across all read, approval, history, and share surfaces.

- [ ] **Step 1: Write the failing display tests in `libs/web/screens/src/components/__tests__/expense-fx-display.test.tsx`**

Cover:
1. `ExpenseRow`: foreign expense renders viewer's foreign share primary (`61,67 ¥`) and `≈ 222.817₫` underneath (or `≈ 223.000₫` when `roundTransfers: true`, while `61,67 ¥` stays unrounded!), with payer subline naming the foreign total (`185,00 ¥`); normal VND expense renders unchanged.
2. `ExpenseDetails`: renders foreign total primary (`185,00 ¥`), `≈ 668.450₫` underneath, `Tỷ giá` fact row (`1 CNY ≈ 3.613,24₫` or `1 CNY = 3.600₫`), and per-person stacked foreign + `≈ VND` share rows.
3. `ExpenseHistoryList`: treats two versions with identical VND `amount` but different `meta.fx` (e.g. different currency/rate) as distinct (shows rollback button!) and displays foreign + `≈ VND` on foreign history items.
4. `ApprovalsCard` (`ExpenseApproval`): renders foreign total, `≈ VND`, and exchange rate on pending guest foreign expense.
5. `ExpensePay` & `expenseBillText`: `ExpensePay` keeps VietQR payable VND primary and displays original foreign receipt context (`185,00 ¥`, share `61,67 ¥`, rate); `expenseBillText` includes foreign bill total & rate note when `fx` is passed.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @cc/web-screens -- src/components/__tests__/expense-fx-display.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement display updates across the 7 files**

- `ExpenseRow.tsx`: when `expense.meta?.fx` is present (and not planning/fund), compute viewer's foreign share (or `fx.amount` for viewers), render `<Amount value={fxVal} currency={fx.currency} ... />` primary and `<Amount value={finalAmount} approximate size="sm" className="text-xs font-normal text-subtle-foreground" />` directly underneath; format payer total in `payerText` with `${formatMoney(fx.amount, fx.currency)} (≈ ${formatVnd(expense.amount)})`.
- `ExpenseDetails.tsx`: when `e.meta?.fx` is present, render foreign hero `<Amount value={fx.amount} currency={fx.currency} size="xl" ... />` with `<Amount value={e.amount} approximate size="sm" className="text-muted-foreground" />` directly below; add `Tỷ giá` row inside `<dl className="fsl-details__facts">`; in share rows, show each participant's foreign share (`fx.shares`) primary with `<Amount value={shareVal} approximate size="sm" ... />` underneath.
- `ExpenseHistoryList.tsx`: include `JSON.stringify(item.meta?.fx ?? null) !== JSON.stringify(current.meta?.fx ?? null)` in `isSameState`; display foreign amount + `≈ VND` when `item.meta?.fx` exists.
- `ApprovalsCard.tsx`: in `ExpenseApproval`, when `e.meta?.fx` is present, include foreign amount, `≈ VND`, and rate in the approval subtitle.
- `ExpensePay.tsx`: when `v.expense.fx` is present, render a muted receipt context line under the header (`Hóa đơn gốc: 185,00 ¥ · Phần của bạn: 61,67 ¥ · 1 CNY ≈ 3.613,24₫`) while keeping the payable VND amount & VietQR primary.
- `ExpenseBillShare.tsx` & `remind.ts`: pass optional `fx` context to `expenseBillText` and `renderLedgerPng` `meta` line so shared bills and chat text note the original paid currency and rate alongside VND.

- [ ] **Step 4: Run new tests + full repo verification suite**

Run:
1. `npm test -w @cc/web-screens -- src/components/__tests__/expense-fx-display.test.tsx`
2. `npm test -w @cc/web-screens -- src/test/style-guard.test.ts` (verify zero raw hex / zero component CSS)
3. `npm test` (full Nx workspace unit + API + web test suite)
4. `npm run typecheck`
5. `npm run lint`

Expected: ALL commands exit 0 with zero errors and zero modified/broken existing tests.
