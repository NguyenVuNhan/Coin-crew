# Travel group multi-currency expenses (v1)

Date: 2026-12-01 · Scope: Travel groups (`preset = 'trip'`) · Follow-up: Impeccable UX/UI flow shaping (`shape`) before implementation planning.

Brainstormed with the owner on 2026-12-01. Each decision is marked **owner** (explicitly stated or confirmed by the owner) or **my call** (proposed/settled in design; the owner may overrule).

---

## 1. Intent and Why

Friends on an overseas trip routinely pay in more than one currency—for example, USD at the airport and CNY (Yuan) throughout a China trip—and then split and settle up in VND back home via VietQR like any normal CoinCrew group.

Today, CoinCrew travel groups accept only VND. That creates two recurring pain points during a trip:

1. **Manual conversion on every entry and every share:** Every time someone enters a foreign expense—or splits a restaurant bill by exact amounts / adjustments—they have to pull out a calculator and convert both the total and each person's share back to VND by hand.
2. **Different banks, different rates:** Friends pay with different Vietnamese bank cards or cash exchange rates, so one fixed trip rate doesn't match what each person actually paid. In practice, a payer either knows a unit exchange rate (`1 CNY = 3.600₫`) or looks at the foreign receipt alongside their bank notification's VND charge—or subtracts two consecutive remaining bank balances (`prevBalance - currentBalance`) to find the exact VND spent.

This v1 lets a travel group opt into multiple currencies so expenses and splits can be entered in the paid currency, converted accurately to VND with each payer's actual rate, and settled in VND without changing how CoinCrew balances, fewest transfers, rounding, VietQR, or Sổ chi tiêu work.

---

## 2. Goals, Non-Goals, Anti-Goals

### Goals
- Add an opt-in **"Multiple currencies"** switch for travel groups (`preset = 'trip'`), off by default.
- On a multi-currency travel group's expense form, let the user tap the currency to open CoinCrew's searchable 55-currency picker, then view, select, or update the exchange rate.
- Default each foreign currency's rate to the **group's last used rate** (from whoever last added/updated an approved expense in that currency), and fetch an **online rate** automatically the first time that currency is used in the group.
- Let users update a rate either by typing a **unit exchange rate** (`1 CNY = … ₫`) *or* by typing the **actual VND paid** from their bank notification (supporting quick `old - new` balance subtraction), keeping both figures synchronized with zero rounding drift.
- Allow per-person inputs in `amounts` and `± adjust` split modes to be entered in the paid foreign currency while computing deterministic whole-VND shares that sum exactly to the converted VND total.
- Show the paid foreign amount alongside the calculated VND amount across expense rows, expense detail (with the exchange rate), guest approval cards, and shared expense bills; preserve the foreign currency, amount, rate, and per-person foreign inputs when editing or rolling back an expense.
- Keep all settlement math, balances, fewest transfers, 1,000₫ rounding, VietQR settle-up, `/r/:token`, and personal Sổ chi tiêu group shares working in whole VND unchanged.

### Non-Goals
- Multi-currency group balances, settling debts in foreign currencies, or non-VND VietQR payloads.
- Multi-currency support for sport groups (`preset = 'sport'`), sport group fund incomes, or personal quick expenses (`preset = 'direct'`).
- Per-user saved bank-rate presets (v1 remembers the group's latest rate per currency; anyone with a different bank rate taps to update on their expense).
- Revaluing historical expenses when online exchange rates change.
- Changing how Sổ chi tiêu personal wallets or personal multi-currency transfers work.

### Anti-Goals (a failure even if it works)
- Breaking any existing VND-only travel group, sport group, quick expense, VietQR flow, Sổ chi tiêu share projection, or existing test.
- Rounding drift where per-person VND shares fail to sum to the expense's converted VND total, or where entering an exact VND bank charge gets altered by floating-point rate round-tripping.
- Unapproved guest expenses overwriting the group's shared last-used currency or last-used exchange rate.
- Exceeding Cloudflare Workers / D1 free-plan limits through uncached per-request external FX fetches or extra queries on `GET /api/trips/:id`.
- Blocking expense entry when the user is offline or the external exchange-rate API fails.
- Exposing the multi-currency switch or currency picker on sport groups or quick expenses.

---

## 3. Constraints

- **UI & Design System:** Follow `DESIGN.md`, `PRODUCT.md`, and `CLAUDE.md` (app wrappers in `@cc/web-ui/components/*` first, theme tokens only—no raw hex or per-component CSS, `min-h-11` touch targets, `text-base` inputs, `tabular-nums` money, phones-first at 375px, Vietnamese first with `// REVIEW` on new `vi.ts` lines, English second). Screens run identically on both web (`apps/web`) and the Zalo Mini App (`apps/zalo`).
- **Nx Workspace Boundaries:** Shared currency/FX math & types live in `@cc/core` (`libs/shared/core`); DB schema in `@cc/api-db`; API routes in `apps/api`; API hooks in `@cc/web-data-access`; UI in `@cc/web-screens` / `@cc/web-ui`. Respect `eslint.config.mjs` tag rules and use relative imports inside a library.
- **Database Migrations:** Hand-written SQL in `apps/api/migrations/0043_group_multi_currency.sql` with `libs/api/db/src/schema.ts` updated by hand (do not run `drizzle-kit generate`).
- **Cloudflare Free Plan:** At most 50 DB queries per request; minimize daily D1 reads and writes. `GET /api/trips/:id` adds **0** queries; online FX rates use a single-row global D1 cache (12-hour TTL → at most 2 external fetches and 2 D1 writes per day across the whole app).
- **Integer Money:** `transactions.amount` and `transaction_shares.amount` remain whole VND integers. Foreign amounts stored in metadata remain integers in the currency's minor units (`decimals: 0 | 2` per `CURRENCIES[code]`).
- **Test Selectors:** Preserve existing `fsl-*` classes and `data-testid` attributes on surviving elements; do not break existing tests.

---

## 4. Decisions

| # | Decision | By |
|---|---|---|
| MC1 | **Travel groups (`preset = 'trip'`) only.** Sport groups (`sport`), group fund incomes, and quick expenses (`direct`) stay VND-only and never show the multi-currency switch or currency picker. | owner (travel group); my call (explicitly exclude `sport` & `direct`) |
| MC2 | **Opt-in switch in Group Settings (+ Create Group).** `trips.multi_currency` defaults to `0` (off). Group admins toggle it in Group Settings (`Settings.tsx`, visible only when `preset === 'trip' && !archived && can(actor, 'set_fewest')`, matching `RatingsSwitch`'s admin-only visibility), and creators can also toggle it on `CreateTrip.tsx` when `preset === 'trip'`. Turning it off later keeps existing foreign expenses readable and editable in their original currency while blocking new foreign expenses. | owner (switch, turn-off behavior); my call (admin-only visibility & CreateTrip option) |
| MC3 | **Settle in VND like normal.** Every foreign expense converts to an exact whole-VND integer stored in `transactions.amount` (with `transactions.currency = 'VND'`) and whole-VND per-person shares in `transaction_shares.amount`. Balances, fewest transfers, 1,000₫ rounding, VietQR, `/r/:token`, and Sổ chi tiêu shares run unchanged. | owner |
| MC4 | **Currency → Rate interaction on the expense form.** On a multi-currency travel group, tapping the currency on the amount field opens the existing searchable 55-currency `CurrencyPickerSheet` (reused from #134, extended to pin currencies already used in this group at the top when any exist). Selecting a foreign currency (`!== 'VND'`) immediately brings up the exchange-rate step showing the rate to use and letting the user accept or update it. | owner (click currency → currency selection → rate selection); my call (reuse 55-currency picker + pin group-used currencies) |
| MC5 | **Group's last-used rate and default currency.** For any foreign currency, the default rate is the rate from the **most recent approved, non-disabled expense** in that group using that currency ("the last person adding the rate", ordered by expense creation timestamp so editing an old expense's typo doesn't revert a newer rate). Opening a new expense defaults to the **currency of the group's most recent approved, non-disabled expense** (falling back to `VND`). Unapproved (`pending`), `rejected`, and `disabled` expenses never alter the group's shared last rate or last currency. | owner (last person adding the rate; confirmed default currency); my call (approved-only guard & ordering rule) |
| MC6 | **First-time online rate fetch & caching.** The first time a group uses a foreign currency (no approved group rate yet), the client fetches an online rate via `GET /api/trips/:id/exchange-rate?currency=<code>` (open to any writable actor—member or guest—on an active multi-currency `trip` group). The server fetches a free no-key USD-base FX feed (`https://open.er-api.com/v6/latest/USD`, fallback `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json`), computes `vndPerUnit = rates.VND / rates[code]` for high precision across all 55 currencies (mapping `USDT`/`USDC`/`DAI` → `USD` and `EURC` → `EUR` when absent from fiat feeds), and caches the full rate map in a 1-row D1 table `exchange_rates_cache` with a 12-hour TTL (serving stale cache if upstream fails, or returning `{ rate: null, source: 'unavailable' }` so manual entry still works offline). The rate editor also offers a one-tap "Use online rate" refresh action even when a group rate already exists. | owner (fetch online rate first time); my call (USD-base feed, 1-row 12h D1 cache, stablecoin fallback, refresh button, offline fallback) |
| MC7 | **Two-way exchange-rate editing (unit rate OR exact VND paid).** When editing the exchange rate, the user can enter **either**: (a) the **unit rate** (`1 <CODE> = ___ ₫`, positive decimal up to 4 fractional digits), which calculates `vndTotal = Math.round(foreignMajor * rate)`; **or** (b) the **exact VND total paid** from their bank notification—accepting simple `+`/`-` expressions (e.g. `15000000-14331550` for consecutive bank balance notifications) and `k`/`tr` shorthand—which locks that exact integer `vndTotal` and auto-derives `rate = roundTo6Decimals(vndTotal / foreignMajor)` with zero rounding drift. If no foreign amount has been typed yet, unit-rate entry works immediately while the VND-total input stays disabled with a short hint until a foreign amount is entered. | owner (receipt + bank notification + balance subtraction); my call (exact-total lock, arithmetic support, pre-amount disabled hint) |
| MC8 | **Switching currency keeps typed input.** Switching currency after already typing a number (e.g. typing `120` before tapping `CNY`) preserves the typed text and re-parses it under the new currency's decimal rules (`VND` keeps `k`/`tr` shorthand and `AmountSuggestionChips`; foreign currencies support decimal `,`/`.` and `+`/`-` sums, and hide `AmountSuggestionChips`). | my call (confirmed by owner) |
| MC9 | **Foreign-currency splits & exact VND share mapping.** In `equal`, `percent`, and `shares` modes, both foreign minor shares (summing to `fx.amount`) and whole-VND shares (summing to `amount`) are computed deterministically via `computeShares`. In `amounts` and `adjust` modes, per-person boxes accept inputs in the **selected foreign currency** (with blank/auto boxes filling the leftover foreign amount in `amounts` and signed foreign offsets in `adjust`). The server validates `computeShares(fx.amount, mode, sortedForeignEntries)` in foreign minor units, then maps those foreign shares to exact whole-VND shares via `distributeWeighted(vndAmount, foreignShareAmounts)`—guaranteeing `sum(vndShares) === vndAmount` and keeping `0` foreign shares at `0₫`. | owner (enter shares in foreign currency without manual VND conversion); my call (`distributeWeighted` exact VND mapping) |
| MC10 | **Metadata storage (`meta_json.fx`) & validation.** Foreign-currency details live in `transactions.meta_json` under `ExpenseMeta.fx` (`currency`, `amount` in minor units, `rate`, `rateMode: 'rate' | 'total'`, optional `rateSource: 'online' | 'group' | 'manual'`, and server-computed `shares: { participantId, amount, inputValue? }[]`). Existing `transactions.amount` (whole VND), `transactions.currency` (`'VND'`), `transaction_shares`, `ExpenseHistoryItem`, and `rollback` stay intact. Server validates `fx` consistency against `amount` (within `±1₫` when `rateMode === 'rate'`, and verifying `rate ≈ amount / foreignMajor` when `rateMode === 'total'`), rejects `fx` on non-`trip` groups, and rejects *new* foreign expenses when `multiCurrency` is off (while permitting edits to an existing foreign expense in its same currency or switching it back to VND). | my call |
| MC11 | **Display across surfaces & edit mode.** Everywhere a foreign expense appears, show the paid foreign amount alongside the calculated VND amount: `ExpenseRow` (viewer's foreign share + calculated VND share, and foreign total + VND total in the payer subtitle), `ExpenseDetails` (foreign total + calculated VND below, an Exchange rate fact row, and per-person foreign + VND shares), `ExpenseForm` edit mode (same form layout as today, showing amount in the paid foreign currency with converted VND directly below, tappable currency/rate, and pre-filled foreign `amounts`/`adjust` inputs), `ExpenseApproval` (foreign total, rate, and VND total), `ExpensePay` & `ExpenseBillShare` (VND amount for VietQR plus original foreign amount and rate for receipt recognition), and `activityLine()` (foreign amount + VND when present in activity details). | owner (paid currency + calculated VND; edit shows foreign amount with VND below); my call (exact per-surface details) |
| MC12 | **Guests and approvals.** Guests on a multi-currency travel group link (`/j/:token`) can add and edit their own pending foreign-currency expenses and fetch the online rate via the trip-scoped rate endpoint. Their expenses stay `pending` until a member approves them and do not update the group's shared last rate or default currency while pending. | my call (confirmed by owner) |
| MC13 | **1,000₫ rounding (`roundTransfers`) applies only to VND.** When `roundTransfers` is on, `roundToThousand` continues to round displayed VND shares and transfers as today, while original foreign amounts and foreign shares always display exact unrounded figures. | my call |
| MC14 | **Personal Sổ chi tiêu compatibility.** Because `transactions.amount` and `transaction_shares.amount` stay exact whole VND, `loadGroupRows`, `personal_trip_cache`, reports, budgets, and events continue working with zero changes to personal money math. | my call (confirmed by owner) |

---

## 5. Data Model, API Contract, and Cloudflare Free-Plan Cost

### 5.1 Migration (`apps/api/migrations/0043_group_multi_currency.sql`)

```sql
ALTER TABLE trips ADD COLUMN multi_currency integer NOT NULL DEFAULT 0;

CREATE TABLE exchange_rates_cache (
  base_currency text PRIMARY KEY,
  rates_json text NOT NULL,
  fetched_at text NOT NULL
);
```

Keep `libs/api/db/src/schema.ts` in step by hand:
- Add `multiCurrency: integer('multi_currency').notNull().default(0)` to `trips`.
- Add `exchangeRatesCache` table definition.

### 5.2 Shared Types (`libs/shared/core/src/api-types.ts` & FX helper in `@cc/core`)

- **`ExpenseFxMeta` & `ExpenseFxShare`:**
  ```ts
  export type ForeignCurrencyCode = Exclude<CurrencyCode, 'VND'>;

  export interface ExpenseFxShare {
    participantId: string;
    /** Computed share in foreign currency minor units (sums to `fx.amount`). */
    amount: number;
    /** Saved per-person input in foreign minor units for `amounts` / `adjust` (`null` = auto/blank). */
    inputValue?: number | null;
  }

  export interface ExpenseFxMeta {
    currency: ForeignCurrencyCode;
    /** Paid total in foreign currency minor units. */
    amount: number;
    /** VND per 1 major unit of `currency` (positive finite number, up to 6 decimals). */
    rate: number;
    /** `'rate'` = unit rate drives VND total; `'total'` = exact VND total drives implied rate. */
    rateMode: 'rate' | 'total';
    rateSource?: 'online' | 'group' | 'manual';
    shares: ExpenseFxShare[];
  }
  ```
- Add `fx?: ExpenseFxMeta` to `ExpenseMeta`.
- **`ExpenseFxInput`** (on `ExpenseInput`):
  ```ts
  export interface ExpenseFxInput {
    currency: ForeignCurrencyCode;
    amount: number;
    rate: number;
    rateMode: 'rate' | 'total';
    rateSource?: 'online' | 'group' | 'manual';
  }
  ```
- **`TripView` additions:**
  - `trip.multiCurrency?: boolean`
  - `fxContext?: { lastCurrency: CurrencyCode; rates: Record<string, { rate: number; updatedAt: string; updatedByName: string }> }` (populated when `trip.preset === 'trip'` and (`trip.multiCurrency` or any foreign expense exists)).
- **`CreateTripInput`:** optional `multiCurrency?: boolean` (valid only when `preset === 'trip'`, default `false`).
- **`ActivityAction`:** add `'multi_currency_changed'`.
- **`ExpensePayView.expense`:** optional `fx?: { currency: ForeignCurrencyCode; amount: number; rate: number; shareAmount: number }` so `/j/:token/e/:id` shows original currency context above/beside the VND VietQR amount.

### 5.3 API Endpoints

1. **`POST /api/trips`** (`apps/api/src/trips/routes.ts`):
   - Accept optional boolean `multiCurrency` (reject with `422` if non-boolean or if `multiCurrency === true && preset !== 'trip'`).
   - Store `multiCurrency: body.multiCurrency ? 1 : 0`.
2. **`PATCH /api/trips/:id`** (`apps/api/src/trips/routes.ts`):
   - Accept optional boolean `multiCurrency`.
   - Enforce `actor.trip.preset === 'trip'` (`403` otherwise) and `ensure(actor, 'set_fewest')` (admin/organiser check, same as `fewestTransfers` & `roundTransfers`).
   - Log activity `'multi_currency_changed'` with `{ multiCurrency }`.
3. **`GET /api/trips/:id/exchange-rate?currency=<code>`** (new route mounted under trip routes):
   - Requires `resolveActor(c, tripId)` with `actor.kind !== 'viewer'`, `assertWritable(actor.trip)`, `actor.trip.preset === 'trip'`, and `actor.trip.multiCurrency === 1` (`403` otherwise).
   - Validates `currency` is a valid `ForeignCurrencyCode` (`422` otherwise).
   - Checks `exchange_rates_cache` (`base_currency = 'USD'`). If present and `< 12 hours` old, computes and returns `{ currency, rate, fetchedAt, source: 'online', stale: false }`.
   - Otherwise fetches primary feed (`open.er-api.com/v6/latest/USD`, short timeout e.g. 5s) with fallback feed (`cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json`), upserts the single `USD` row in `exchange_rates_cache`, and returns the computed `vndPerUnit`.
   - If upstream fetch fails: returns cached value with `stale: true` if any row exists, else `{ currency, rate: null, fetchedAt: null, source: 'unavailable', stale: false }` (`200`, never a blocking 5xx).
4. **`POST /api/trips/:id/expenses` & `PATCH /api/trips/:id/expenses/:eid`** (`apps/api/src/expenses/routes.ts`):
   - When `body.fx` is omitted/null: behaves identically to today (VND-only).
   - When `body.fx` is provided:
     - Reject if `actor.trip.preset !== 'trip'` (`403`), or if `paidFromFund` / `sport` is set (`422`).
     - On `POST`: reject if `!actor.trip.multiCurrency` (`403`).
     - On `PATCH`: allow if `actor.trip.multiCurrency`, OR if `!actor.trip.multiCurrency` and the existing head expense already has `meta.fx?.currency === body.fx.currency` (so existing foreign expenses stay editable after turning the switch off).
     - Validate `fx.currency` (`isCurrencyCode` & `!== 'VND'`), `fx.amount` (`isValidAmount(fx.amount, fx.currency)`), `fx.rate` (finite `> 0`, bounded e.g. `<= 1_000_000_000`), `fx.rateMode` (`'rate' | 'total'`), and `amount` (integer `1..MAX_AMOUNT`).
     - Consistency check: let `foreignMajor = fx.amount / 10 ** CURRENCIES[fx.currency].decimals`.
       - If `fx.rateMode === 'rate'`: verify `Math.abs(amount - Math.round(foreignMajor * fx.rate)) <= 1`.
       - If `fx.rateMode === 'total'`: compute canonical `derivedRate = Math.round((amount / foreignMajor) * 1_000_000) / 1_000_000` (must be `> 0`) and verify client `fx.rate` is within 1% (or overwrite with canonical `derivedRate` on store so `rate` and `amount` never disagree).
     - Share calculation:
       - `equal`, `percent`, `shares`: run `computeShares(amount, mode, sortedEntries)` for VND shares and `computeShares(fx.amount, mode, sortedEntries)` for `fx.shares`.
       - `amounts`, `adjust`: run `computeShares(fx.amount, mode, sortedEntries)` (where `entries` are foreign minor units / `null`) for `fx.shares` (saving `inputValue` as-is), then run `distributeWeighted(amount, fxShares.map(s => s.amount))` for exact whole-VND `transaction_shares.amount` (storing VND share in `transaction_shares.inputValue` for legacy compatibility while `meta.fx.shares` carries the true foreign inputs).
     - Persist `metaJson = JSON.stringify({ fx: { ...fx, shares: fxShares } })`, `transactions.amount = amount` (VND), `transactions.currency = 'VND'`.
     - Include `fxCurrency`, `fxAmount`, `fxRate` in the activity `details` payload.
5. **Group `fxContext` derivation (`apps/api/src/trips/snapshot.ts` & `view.ts`):**
   - Derived in memory from `snapshot.expenses` (filtering `status === 'approved'`, ordered by original creation time descending—specifically the earliest version's `createdAt` or `e.createdAt` when unedited, so editing a typo on an older expense doesn't jump it ahead of newer trip expenses).
   - `lastCurrency`: `meta.fx?.currency ?? 'VND'` of the newest approved expense (or `'VND'` if none).
   - `rates[code]`: `{ rate, updatedAt, updatedByName }` from the newest approved expense with `meta.fx?.currency === code`.

### 5.4 Cloudflare Free-Plan Cost

| Action | Extra D1 Queries | Extra D1 Rows Read/Written |
|---|---|---|
| `GET /api/trips/:id` | `0` (`fxContext` derived from existing `snapshot.expenses`) | `0` |
| `POST /api/trips` / `PATCH /api/trips/:id` | `0` (existing single `trips` insert/update) | `0` |
| `POST/PATCH /api/trips/:id/expenses` | `0` (`fx` inside existing `transactions.meta_json`) | `0` |
| `GET /api/trips/:id/exchange-rate` (cache hit) | `1` PK lookup on `exchange_rates_cache` | `1` read, `0` writes |
| `GET /api/trips/:id/exchange-rate` (cache miss, ≤2×/day globally) | `1` read + `1` upsert | `1` read, `1` write |

Well within the 50 queries/request, 5M reads/day, and 100k writes/day free-plan limits.

---

## 6. What's Next & Left to the Builder

### Next step (before implementation planning): Impeccable UX/UI Flow Shaping (`shape`)
- Exact placement and affordance of the clickable currency control inside/beside `AmountField` on `ExpenseForm`.
- Exact interaction sequence from tapping currency → `CurrencyPickerSheet` → exchange-rate sheet/drawer/inline panel (including unit rate ↔ exact VND total two-way sync, balance-subtraction hint, and online rate refresh).
- Visual hierarchy and layout of foreign amount + converted VND on `ExpenseRow`, `ExpenseDetails`, `ExpenseForm` (new & edit), `ExpenseApproval`, `ExpensePay`, and `ExpenseBillShare` at 375px phone width and desktop.
- Group Settings & Create Group switch placement and Vietnamese (`// REVIEW`) / English copy.

### Left to the builder (during implementation planning & build)
- Exact helper file organization in `@cc/core` (e.g. `libs/shared/core/src/fx.ts` for conversion, rate formatting, and `computeFxShares`) and API route modules (`apps/api/src/trips/exchangeRates.ts`).
- Exact upstream fetch timeout, JSON parsing guards, and mockable fetcher injection for API unit tests.
- Exact rate number formatting precision in UI strings (e.g., whole VND for large rates vs 2 decimals for small rates like JPY/KRW/IDR) and input sanitization helpers.
- Test matrix: `@cc/core` FX & foreign-split rounding tests (including 0-decimal JPY/KRW and 2-decimal CNY/USD, blank/auto boxes, zero-share participants, exact VND total lock), API tests (switch guards, guest pending isolation, edit-when-switch-off, rate cache hit/miss/stale/offline, rollback preserving `fx`), and web screen tests (`Settings`, `CreateTrip`, `ExpenseForm` new/edit, `ExpenseRow`, `ExpenseDetails`, `ExpensePay`, plus VND/sport regressions).

---

## 7. Confirmed UX/UI Flow Brief (Impeccable `shape`, 2026-12-01)

Confirmed by the owner on 2026-12-01 against the interactive 375px Friendly Ledger mockup:

- **Currency → Rate flow (Two-Step `CurrencyRateSheet` + Tappable Rate Strip):**
  - On multi-currency travel groups, `AmountField`'s trailing currency symbol becomes a 44px pill trigger (`¥ CNY ▾`).
  - Tapping it opens one unified `Sheet` (`Modal` ≥640px): **Step 1 (`Chọn tiền tệ`)** extends `CurrencyPickerSheet` with a top **"Đã dùng trong nhóm"** section showing each currency's last group rate; selecting `VND` closes immediately, while selecting any foreign currency advances inside the same sheet to **Step 2 (`Tỷ giá · <Name>`)** with a `←` back button.
  - Directly beneath `AmountField`, a tappable conversion & rate strip (`≈ 668.450₫ · 1 CNY ≈ 3.613,24₫ · Sửa tỷ giá ›`) shows live VND feedback and jumps straight to Step 2 in 1 tap.
- **Rate editor layout (Two synced fields shown together):**
  - Top field: unit rate (`1 <CODE> bằng bao nhiêu VND?`) with origin pill (`Lần trước · <Tên>` / `Tỷ giá online` / `Tự nhập`) and ghost `↻ Lấy tỷ giá online` action (inline skeleton while fetching; neutral muted caption on stale cache, never Turmeric; manual fallback offline).
  - Bottom field: `Hoặc nhập tổng VND ngân hàng trừ` accepting `k`/`tr` shorthand and `old - new` balance subtraction (`15000000-14331550`), paired with an inline **`−` quick-insert chip** (solving iOS Safari's `inputMode="decimal"` keyboard omitting minus). Disabled with a quiet hint when no foreign amount is typed yet.
  - Editing either field syncs the other; entering a VND total locks exact VND (`rateMode: 'total'`), while later editing the top foreign amount on the main form recalculates VND using the active unit rate (`rateMode: 'rate'`).
- **List & read hierarchy:**
  - `ExpenseRow` stacks **paid currency primary** (`61,67 ¥`, 16px semibold Ink) over calculated VND (`≈ 222.817₫`, 12px muted) on the right edge, with foreign total + VND in the payer subline.
  - `ExpenseDetails` shows foreign total hero + `≈ VND` underneath, a `Tỷ giá` fact row, and stacked foreign + `≈ VND` per-person shares; `ExpenseHistoryList` compares `meta.fx` in `isSameState` and displays foreign + VND.
  - `ExpenseApproval` shows foreign total, VND equivalent, and rate; `ExpensePay` / `ExpenseBillShare` keep VietQR payable VND primary with original foreign receipt amount & rate as muted context.
