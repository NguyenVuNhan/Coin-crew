# Personal wallet entries in a foreign currency (v1)

Date: 2026-12-02 · Scope: Sổ chi tiêu personal entries (expense and income) · Builds on: `2026-12-01-group-multi-currency-design.md` (PR #167), `2026-11-21-wallet-form-currency-and-icon-picker-design.md` (#134).

Brainstormed with the owner on 2026-12-02. Each decision is marked **owner** (stated or confirmed by the owner) or **my call** (settled in design; the owner may overrule).

---

## 1. Intent and why

You're abroad and pay ¥120 for dinner with your VND bank card. PR #167 made this painless in a travel group. In Sổ chi tiêu it's still manual: an entry can only be in its wallet's currency, so you convert ¥120 to VND yourself. When a capture (bank SMS) says `CNY 120`, today's entry page leaves the amount blank and appends "¥120" to the note (`EntryPage.tsx` capture branch, `foreignToWallet`).

This feature brings the **same experience as PR #167** to personal entries. You pick ¥ and type 120, then accept a rate or type the exact VND your bank charged. The wallet moves by that exact amount, and the entry keeps ¥120 and the rate so lists and detail show what you actually paid. **owner** ("the experience should be the same")

The wallet itself never holds a second currency. One wallet = one currency, as today. **owner** (chose "pay in foreign currency" over "one wallet holding several balances")

---

## 2. Goals, non-goals, anti-goals

### Goals
- On the personal entry page (expense and income), the currency beside the amount is tappable and opens the same **currency picker → rate step** as the group expense form (`CurrencyRateSheet` + `CurrencyPickerList`). **owner**
- The rate step offers what the group version offers: unit rate (`1 CNY = 3.600₫`), or the exact wallet-currency total from the bank notification (with `old - new` subtraction and `k`/`tr` shorthand for VND), plus a "use online rate" action. It must keep working offline. **owner**
- The wallet's balance moves by the exact converted amount in **the wallet's currency** (`personal_transactions.amount` stays the wallet-currency minor amount, unchanged in meaning). **owner**
- The entry stores the foreign currency, foreign amount, rate, rate mode and rate source. Editing the entry reopens it in the foreign currency with the converted wallet amount underneath, like group edit mode. **owner**
- **Transaction list** rows show the foreign amount with ≈ wallet amount, styled like group expense rows (`ExpenseRow` fx display). **Transaction detail** adds an exchange-rate row. **owner**
- **Rate memory:** the default rate for a currency is *your own* last rate for that currency (from your latest personal entry in it, across all wallets with the same target currency). The first time you use a currency, the online rate is fetched. **owner** (confirmed guess)
- **No on/off switch.** Any wallet can take a foreign-currency entry. **owner** (confirmed guess)
- **Captures:** when a capture draft's currency differs from the chosen wallet's, pre-fill the foreign currency and amount and open the rate step, instead of blanking the amount and writing the original amount into the note. **owner** (confirmed guess)
- **Non-VND wallets work too:** paying ¥ from a USD wallet uses a ¥→$ rate, and the wallet moves in USD. **owner** (confirmed guess)
- The currency picker pins currencies you've used before at the top. **my call** (mirrors #167's pinned group currencies)

### Non-goals
- Transfers between wallets and trades (buy/sell) don't get the foreign-currency picker. Different-currency transfers already have their own two-amount flow. **owner** (confirmed guess)
- Wallets holding several currency balances. **owner**
- Recurring rules in a foreign currency (a recurring rule records in its wallet's currency as today). **my call**
- Revaluing past entries when rates change. Reports, budgets, balances and allocation stay in the wallet's currency / VND exactly as today, using the stored converted amount. **my call** (follows #167 MC14)
- Showing ¥ on *group-share* rows that Sổ chi tiêu projects from foreign travel-group expenses. They keep showing the VND share as today. **my call**; a likely follow-up.

### Anti-goals (a failure even if it works)
- Changing any existing entry's amount, any wallet balance, report, budget or sync result for entries without foreign details.
- Rounding drift: typing the exact bank total must store exactly that amount, never a rate round-trip of it.
- Blocking entry when offline or when the online-rate feed fails.
- Extra per-request external FX fetches: reuse the 1-row 12h `exchange_rates_cache` from #167.
- A second, different-looking rate UI. Personal and group must look and behave the same.

---

## 3. Constraints

- `CLAUDE.md`, `DESIGN.md`, `PRODUCT.md`: app wrappers first, theme tokens only, `min-h-11`, `text-base` fields, `tabular-nums` money, phones first at 375px. Vietnamese first in `vi.ts` with `// REVIEW` on new lines, English second. Same behaviour on web and the Zalo Mini App.
- Nx boundaries: FX math in `@cc/core` (`libs/shared/core/src/fx.ts`), schema in `@cc/api-db`, routes in `apps/api`, hooks in `@cc/web-data-access`, UI in `@cc/web-screens`.
- Hand-written migration `apps/api/migrations/0044_personal_entry_fx.sql`, with `libs/api/db/src/schema.ts` edited by hand. Do not touch existing tables' columns; schema column-count tests must stay green.
- Cloudflare free plan: ≤50 queries per request; no new queries on hot read paths beyond one batched lookup where fx rows are needed.
- Integer money: `personal_transactions.amount` stays integer minor units of the wallet currency; foreign amount is integer minor units of its currency (`CURRENCIES[code].decimals`).
- Keep `fsl-*` classes and `data-testid`s on surviving elements; never edit existing tests' expectations.

---

## 4. Decisions

| # | Decision | By |
|---|---|---|
| PF1 | **Where:** personal entry page, `expense` and `income` types only (not transfer, trade, loan/debt, adjustment). Applies to create and edit, and to capture-confirm. | owner (scope); my call (loan/debt excluded: they're VND-only today) |
| PF2 | **Interaction mirrors #167 MC4/MC7/MC8.** Tap the currency on the amount → picker (pinned: currencies you've used, then the full 55) → choosing a currency other than the wallet's opens the rate step. Picking the wallet's own currency clears foreign details. Typed amount text is kept and re-read in the new currency. | owner |
| PF3 | **Generalise the rate sheet's target currency.** `CurrencyRateSheet` is VND-bound in its internals, not just its props: it calls `convertForeignToVnd`, `deriveRateFromVndTotal`, `evaluateVndExpression`, `formatVnd` directly, returns `lockedVndTotal`, strips "₫" from rate text, and takes `tripId` / `TripFxContext`. Refactor it so target currency and the rate source (remembered rates + online fetcher) come in as props. The group form passes VND + trip context, and the entry page passes the wallet's currency + personal context. The result type gains a target-neutral locked total (keep `lockedVndTotal` as an alias for the group caller or migrate it in the same change). Total-mode input parses in the target currency's rules (`k`/`tr` only for VND). Group behaviour must not change: every existing #167 test passes unedited. | my call |
| PF3a | **Allowed pairs and rate precision.** Any paid currency ≠ wallet currency, including VND paid from a USD wallet. Stored `rate` = target major units per 1 paid major unit, kept to **8 significant digits** (not 6 decimals), so ¥→$ ≈ 0.13843 and VND→$ ≈ 0.000039370 keep their precision. **Display** shows whichever direction gives a number ≥ 1, the way banks quote it: `1 $ = 7,2236 ¥`, `1 $ = 25.400 ₫`, `1 CNY = 3.600 ₫`. Typing a unit rate in the sheet uses that same displayed direction, and the code inverts it. Consistency checks use a **relative** tolerance (rounding of the converted amount: ±1 target minor unit), never an absolute 0.01. VND-target behaviour from #167 is unchanged. | my call (reviewer found the VND-only math breaks for strong wallet currencies) |
| PF4 | **Core math generalised.** Add pair-aware functions to `fx.ts` (e.g. `convertFx(paidMinor, from, to, rate)` → target minor units; `deriveRateFromTotal(targetMinor, paidMinor, from, to)`; `isFxConsistent(...)`; `formatFxRate(rate, from, to)` per PF3a). Existing VND functions become wrappers over them with identical results, so #167 server code and tests are unaffected. `FxRateSource` gains `'last'` (your own remembered rate). The group sheet keeps emitting `'group'`. | my call |
| PF5 | **Storage: side table `personal_transaction_fx`** (`transaction_id` PK → `personal_transactions.id` cascade, `user_id`, `currency`, `amount` (foreign minor), `rate` (real), `rate_mode` `'rate'｜'total'`, `rate_source` `'online'｜'last'｜'manual'` (the sheet emits `'last'` for a remembered personal rate), `created_at`, index on `(user_id, currency, created_at)`). One row per entry that was paid in a foreign currency. No row = plain entry. Side table rather than new columns so existing tables and their column-count tests stay untouched. | my call |
| PF6 | **API.** Entry create/update input accepts optional `fx: { currency, amount, rate, rateMode, rateSource }`. Server validates as #167 MC10 does: currency ≠ wallet currency, valid amount and rate, `amount` consistent with `convert(fx.amount, rate)` within ±1 minor unit for `rateMode: 'rate'`; for `'total'`, rate ≈ amount / foreign major. Rejected for non-expense/income types. Sending `fx: null` on update removes the row. Writes go through the same batch as the entry write (`entryWrite.ts`) and bump the entry's `sync_version`. | my call |
| PF7 | **Read paths.** `EntryView` and `SyncEntryRow` gain optional `fx?: EntryFx` (absent when none). The list/sync endpoints load fx rows in one chunked `inArray` lookup alongside tags (same pattern as `personalTransactionTags` in `sync.ts`). The web tx copy (`libs/web/data-access/src/txCopy`) stores and returns it. | my call |
| PF8 | **Rate memory.** `GET /api/me/fx/last-rates?to=<walletCurrency>` (or folded into an existing personal bootstrap call, builder's choice) returns, per foreign currency, your latest rate into that target currency plus the list of currencies you've used (for pinning). Ordered by entry `created_at`, so fixing an old typo doesn't overwrite a newer rate. A new entry defaults to plain wallet currency (not your last foreign currency). | owner (your last rate); my call (no sticky default currency: personal entries are mostly at home, unlike a trip) |
| PF9 | **Online rate for personal entries.** New `GET /api/me/exchange-rate?from=<code>&to=<code>` for signed-in personal users, using the same cached USD-base map as #167 (`exchange_rates_cache`, 12h TTL, stale fallback, `{ rate: null, source: 'unavailable' }` offline). Cross rate = `rates[to] / rates[from]` (with #167's stablecoin mapping). Share the fetch/cache code with `trips/exchangeRates.ts` rather than copying it. | my call |
| PF10 | **Captures.** When a capture draft's currency ≠ the resolved wallet's currency: set the entry's foreign currency and amount from the draft and open the rate step (default rate per PF8/PF9). Don't blank the amount and don't append the original amount to the note any more. If the user picks a wallet whose currency equals the draft's, it's a plain entry. | owner |
| PF10a | **Inbox one-tap confirm stays human.** `captureKindHandler.confirm` (`apps/api/src/personal/inbox.ts`) keeps refusing a foreign-currency draft without an entry body (today's `NEEDS_AMOUNT`). The inbox sends the user to the entry page, where PF10 pre-fills ¥ and the rate step. No server-side auto-conversion: the rate is what the user's bank charged, which only they know. | my call |
| PF10b | **Duplicate detection learns fx.** Capture ingest (`apps/api/src/capture/ingest.ts`) and the inbox duplicate check match by amount in the wallet's currency today. When the incoming capture's currency ≠ the wallet's, also match existing entries via `personal_transaction_fx` (same currency + foreign amount, same date window), so a second "CNY 120" SMS for an entry already logged as ¥120 is caught. One extra batched query, only on the foreign path. | my call |
| PF11 | **Display.** Transaction list row: foreign amount as main figure with ≈ wallet-currency amount underneath, same treatment as group `ExpenseRow`. Exact `≈` vs `=` rule same as #167 (`=` when `rateMode: 'total'`). Transaction detail (`TransactionDetail.tsx`): foreign amount, converted amount below, plus an "Exchange rate" fact row (`FxRateStrip` or the same fact-row pattern as `ExpenseDetails`). Wallet screen list uses the same row. Reports, budgets, wallet balances: unchanged (converted amount). | owner (list like group); my call (detail + wallet list) |
| PF12 | **Edit.** Opening a foreign entry for edit shows it in its foreign currency with the converted amount below and the rate tappable. Changing wallet to one whose currency equals the foreign currency turns it into a plain entry. Changing to another wallet currency keeps the foreign amount and re-asks for the rate into the new target. | my call |
| PF13 | **Offline / feed down.** There is no queued-write path for entries today, so none is added. If the online rate can't be fetched, the rate step still accepts a manual rate or total, and remembered rates (PF8) still fill in. | my call |
| PF14 | **Repeat.** While the entry page's Repeat field is on, the currency is fixed to the wallet's (tap does nothing / picker hidden), because recurring rules stay in wallet currency. Turning Repeat on with foreign details already set asks to drop them (or simply clears them with the amount box showing the converted wallet amount: builder's choice). | my call |

---

## 5. Left to the builder

- Exact component split between the group `ExpenseForm` and `EntryPage` integration (`EntryPage.tsx` is ~3.9k lines; prefer a small hook like `useEntryFx` over growing it).
- Whether PF8's data rides on an existing personal call or a new endpoint.
- Copy wording beyond reusing #167's strings where they fit (add personal variants only where "group" appears).
- Test plan: core fx generalisation, migration/schema test, API create/update/validate/sync tests, rate-sheet test with a non-VND target, entry page and capture tests, list/detail display tests. Seed: add a few foreign entries (¥ from a VND wallet, ¥ from a USD wallet, one `total`-mode) to the personal seed user, plus a manual test note in `docs/manual-testing/`.
