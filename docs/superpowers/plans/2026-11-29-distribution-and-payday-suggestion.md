# Distribution, plans and the payday suggestion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In this repo, routine tasks run as Orca workers per the owner's `gemini-execution` setup; the planner reviews every diff and runs the tests.

**Goal:** Show the owner how the money they paid for what they hold is spread across kinds and wallets against their targets, and turn any amount (or a payday) into an exact, explained split that lands in "Chờ xác nhận".

**Architecture:** All arithmetic is pure functions in `@cc/core` (`libs/shared/core/src/allocation*.ts`), fed by the existing cached wallet summary and recurring rules. The API (`apps/api/src/personal/allocation*.ts`) stores kinds, wallet settings, plans and rates in new tables (migration `0042`) and reuses `personal_planned_items` with two new kinds. Screens live in `@cc/web-screens` as a new "Phân bổ" tab in Báo cáo, a suggestion route, a plans route, and a section in the wallet form.

**Tech Stack:** TypeScript 7, Hono on Cloudflare Workers + D1 (Drizzle), Vitest (`cloudflare:test` pool for the API), React + React Query, shadcn/ui + Tailwind v4, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-distribution-and-payday-suggestion-design.md` (read §3 decisions, §8 arithmetic and §11 screens before any task). Mockup: `docs/superpowers/mockups/distribution/1-five-screens.html`.

## Global Constraints

- Additive only: new tables and indexes; never alter, drop, or add a column to an existing table. Next migration is `apps/api/migrations/0042_personal_allocation.sql`, hand-written; keep `libs/api/db/src/schema.ts` in step by hand. Never run `drizzle-kit generate`.
- Do not edit: `libs/api/db/src/commit.ts`, `computeBalances`, `computeShares`, `suggestTransfers`, `apps/api/src/trips/snapshot.ts`, `apps/api/src/me/{balances,settle,ledger}.ts`, `libs/api/auth/src/device.ts`, expense/payment routes. Never name new code "ledger" or "fund" (`fund.ts` is the Phase 1 sport fund); use `alloc` / `allocation`.
- Never edit or delete an existing test. Gemini workers may add tests, never run them.
- Every new route is under `/me/personal/allocation/…` (plus `/me/personal/wallets/:id/rate`), behind `requirePersonal`, filters every query by the signed-in user's id; another user's id → 404.
- ≤ 50 queries per request; costs per spec §14.
- Money is integers in the smallest unit; every amount leaving a core function is an integer; parts sum exactly to the input.
- No push/SMS/email; the app never moves money; no market prices.
- UI: wrappers first (`Button`, `Sheet`, `Modal`, `Pill`, `Amount`, `Icon`, `EmptyState`, `InlineError`, `Skeleton`, `BottomBar`), theme tokens only (no raw hex, no new .css), `tabular-nums` for money, fields `text-base`, targets `min-h-11`. Gap words and bars never use Leaf/Lychee/Turmeric; Turmeric only for the payday card tile and the "chưa có tỷ giá" tile. Vietnamese first; every new vi line ends with `// REVIEW`. Tests select by `data-testid`.
- Before merge: `npm test`, `npm run typecheck`, `npm run lint`, `npm run e2e -- golden-path`, `npm run e2e -- walkthrough` all pass.

## Review Focus

1. **A wallet archived or deleted while a plan still points at it** → plan reads and suggestions skip it, show "không có trong kế hoạch"-style notice, never crash or 500. Test in Task 7.
2. **Amount typed as 0 or below the sum of fixed lines** → suggestion returns every fixed line in order with "không đủ" on the ones not covered and no split lines; total still equals the amount. Test in Task 2.
3. **Plan percentages not adding to 100 sent straight to the API** → 422, nothing saved. Test in Task 7.
4. **Confirming the same `alloc_suggestion` twice (double tap / two tabs)** → second accept is a no-op (existing unique `ref_key`), no duplicate transfer items. Test in Task 8.
5. **A wallet in a non-VND currency as a destination** → the transfer draft leaves `amountReceived` empty and confirming asks for it; nothing is converted silently. Test in Task 8.

---

## File Structure

| File | Responsibility |
|---|---|
| `libs/shared/core/src/allocation.ts` | Types; `leanShares`, `roundParts` (§8.1, §8.5). |
| `libs/shared/core/src/allocationSuggest.ts` | `buildSuggestion`: fixed lines, priority funds, bills, recurring floors, services, reasons, advice (§8.0–8.6). |
| `libs/shared/core/src/allocationHeld.ts` | "Already in" per kind × wallet, earmark replay (§4, §4.1); yearly-fund need (§6). |
| `libs/shared/core/src/wallets.ts` | Additive: optional `rates` input to the replay (§10). |
| `libs/shared/core/src/api-types.ts` | View/response types for the new routes. |
| `apps/api/migrations/0042_personal_allocation.sql`, `libs/api/db/src/schema.ts` | New tables. |
| `apps/api/src/personal/allocationSettings.ts` | Kinds, wallet alloc settings, wallet rate routes. |
| `apps/api/src/personal/allocationPlans.ts` | Plan CRUD. |
| `apps/api/src/personal/allocationRun.ts` | Distribution read, suggestion compute, accept; planned-kind handlers; payday hook. |
| `libs/web/data-access/src/allocation.ts` | React Query hooks. |
| `libs/web/screens/src/components/allocation/*` | DistributionTab, KindBars, BreakdownSheet, RateSheet, WalletAllocSection. |
| `libs/web/screens/src/screens/AllocSuggestScreen.tsx`, `AllocPlansScreen.tsx` | Routes `/allocation/suggest`, `/allocation/plans`. |

---

### Task 1: Lean shares and exact rounding (core)

**Files:**
- Create: `libs/shared/core/src/allocation.ts`; export from `libs/shared/core/src/index.ts`
- Test: `libs/shared/core/test/allocation-lean.test.ts`

**Interfaces — Produces:**
```ts
export type LeanPreset = 'none' | 'gentle' | 'normal' | 'strong' | 'fastest';
export const LEAN_STRENGTH: Record<Exclude<LeanPreset,'fastest'>, number> = { none: 0, gentle: 0.5, normal: 1, strong: 2 };
export interface LeanInput { key: string; targetBps: number; held: number }   // held in VND, negatives treated as 0
export function leanShares(items: LeanInput[], amount: number, preset: LeanPreset): Map<string, number>; // exact (unrounded) VND per key, sums to amount
export function roundParts(exact: Map<string, number>, total: number, step: number, tieOrder: string[]): Map<string, number>;
```

- [ ] **Step 1: Write the failing tests**
```ts
it('owner case 10M, normal lean', () => {
  const ex = leanShares([{key:'sav',targetBps:5000,held:20e6},{key:'cry',targetBps:3000,held:60e6},{key:'stk',targetBps:2000,held:20e6}], 10_000_000, 'normal');
  expect(ex.get('sav')).toBeCloseTo(7_812_500); expect(ex.get('cry')).toBeCloseTo(937_500); expect(ex.get('stk')).toBeCloseTo(1_250_000);
  const r = roundParts(ex, 10_000_000, 10_000, ['sav','cry','stk']);
  expect([...r.values()]).toEqual([7_810_000, 940_000, 1_250_000]);
});
it('owner case 1M rounds to 780k/90k/130k', /* same inputs, 1_000_000 → [780_000, 90_000, 130_000] */);
it('none = plain split', /* 50/30/20 of 1M → 500k/300k/200k regardless of held */);
it('already on target = plain split at any preset');
it('held 0 for one kind caps ratio at 10');
it('nothing held anywhere = plain split');
it('fastest gives over-target kinds 0 and fills gaps proportionally', /* owner case: cry → 0 */);
it('tiny amount: step falls to 1000 then 1', /* 2_500 over 3 parts with step 10_000 → sums 2_500, all integers */);
it('property: 500 random inputs → integers, sum === total, none negative');
```
- [ ] **Step 2: Run** `npx nx test core -- allocation-lean` → FAIL (module missing).
- [ ] **Step 3: Implement** per spec §8.1/§8.5: `w = t·(t/a)^s`, `a=0` → ratio 10; `fastest` = distribute to `max(0, t·(H+amount) − held)` proportionally (plain split if all gaps 0). `roundParts`: floor to step, hand leftover steps to largest remainders (ties by `tieOrder`); if `total < step × parts` retry with 1000 then 1.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): lean shares and exact rounding for allocation (#122)`

### Task 2: The suggestion pipeline (core)

**Files:** Create `libs/shared/core/src/allocationSuggest.ts`; Test `libs/shared/core/test/allocation-suggest.test.ts`

**Interfaces — Consumes:** Task 1. **Produces:**
```ts
export interface SuggestPlan { leanPreset: LeanPreset; roundStep: number; priorityCapPct: number;
  fixed: { id: string; walletId: string; amount: number; ruleId: string | null; label: string }[];
  kinds: { kindId: string; name: string; targetBps: number; services: { walletId: string; bps: number }[] }[]; }
export interface SuggestInput { amount: number; plan: SuggestPlan;
  held: { kindId: string; walletId: string; vnd: number }[];            // from Task 3
  priorityFunds: { walletId: string; kindId: string | null; missing: number }[];
  yearlyFunds: { fixedId: string; need: number }[];                     // replaces that fixed line's amount
  bills: { ruleId: string; label: string; amount: number }[];          // expense + unlinked transfer rules in window
  recurringToKinds: { ruleId: string; label: string; kindId: string; walletId: string; amount: number; dueOn: string }[]; }
export type ReasonCode = 'fixed'|'fixed_rule'|'bill'|'priority_fund'|'on_target'|'under'|'over'|'recurring'|'not_in_plan'|'short';
export interface SuggestLine { key: string; section: 'fixed'|'bills'|'split'; kindId: string|null; walletId: string|null;
  amount: number; reason: ReasonCode; pctOff?: number; locked: boolean }
export interface RuleAdvice { ruleId: string; kindId: string; current: number; suggested: number }
export interface Suggestion { total: number; lines: SuggestLine[]; transfers: { walletId: string; amount: number; parts: { kindId: string|null; amount: number }[] }[]; advice: RuleAdvice[] }
export function buildSuggestion(input: SuggestInput, locks?: Map<string, number>): Suggestion;
```

- [ ] **Step 1: Failing tests** (values from spec §8):
  - `owner 1M: every kind > 0, crypto least, sum === 1_000_000` (issue Done-when).
  - `fixed 40M then split 10M`: amount 50M, fixed 40M → split lines sum 10M; fixed line reason `'fixed'`.
  - `fixed linked to a rule is not also a bill`: same ruleId in `fixed` and `bills` → counted once.
  - `bills set aside`: 2.4M bills → split base reduced by 2.4M, section `'bills'`.
  - `priority fund capped at 50%`: missing 30M, free 10M → 5M to the fund.
  - `recurring buy below share`: ETF R=1M, share 1.5M → ETF line 1.5M, no advice.
  - `recurring buy above share floors and others scale`: R=2M, share 1.2M → ETF 2M, total unchanged, `advice[0] = {current: 2_000_000, suggested: 1_200_000}`.
  - `R floors exceed free money → paid by dueOn, rest 'short'`.
  - `amount below fixed lines → later fixed lines 'short', no split lines, total === amount` (Review Focus 2).
  - `services lean inside a kind; wallet held but not in plan gets 0 with 'not_in_plan'`.
  - `transfers merge lines to the same wallet with parts per kind` (SSI: Cổ phiếu + ETF → one transfer).
  - `locks: a locked line keeps its amount, other split lines rebalance proportionally, total unchanged`; all locked with a difference → `Suggestion.total !== amount` is never returned; instead throw `AllocLockError` with `diff`.
  - `reason pctOff: under/over carry |actual−target| in whole percent`.
- [ ] **Step 2: Run** `npx nx test core -- allocation-suggest` → FAIL.
- [ ] **Step 3: Implement** `buildSuggestion` in the order of spec §8.0; kind level then service level both via `leanShares`, with R floors per §8.3; `roundParts` once per level with the plan's step; `AllocLockError extends Error { diff: number }`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core): payday suggestion pipeline (#122)`

### Task 3: What is held, earmarks, yearly funds, rates (core)

**Files:** Create `libs/shared/core/src/allocationHeld.ts`; Modify `libs/shared/core/src/wallets.ts` (additive); Test `libs/shared/core/test/allocation-held.test.ts`, `libs/shared/core/test/wallets-rate.test.ts`

**Interfaces — Produces:**
```ts
export interface WalletRate { walletId: string; forAmount: number; vndAmount: number; setOn: string }
// wallets.ts: replayWallets(wallets, entries, opts?: { rates?: WalletRate[] }) — same result as today when opts is absent
export interface Earmark { transactionId: string; parts: { kindId: string; vnd: number }[] }   // from confirmed alloc_transfer meta
export interface HeldInput { wallets: { id: string; kind: 'everyday'|'investment'; kindId: string|null; cashVnd: number | null; archived: boolean }[];
  holdings: { walletId: string; assetId: string; costVnd: number | null }[]; assetKind: Map<string, string>; // assetId → kindId
  entries: CalcEntry[]; entryVnd: Map<string, number | null>; earmarks: Earmark[] }
export interface HeldRow { kindId: string | null; walletId: string; vnd: number; pending: number } // kindId null = "Tiền chờ đầu tư"
export function heldByKindAndWallet(input: HeldInput): { rows: HeldRow[]; unratedWalletIds: string[] };
export function yearlyFundNeed(p: { target: number; saved: number; dueMmdd: string; today: string; paydaysLeft: number; step: number }): number;
export function nextDueDate(dueMmdd: string, today: string): string; // the day after a due date starts next year's cycle
```

- [ ] **Step 1: Failing tests**
  - wallets-rate: `no rates → identical output to replayWallets(w,e)` (compare against the existing fixture in `test/fixtures.ts`); `USDT wallet start 1250, no startCostVnd, rate {1250 → 32_500_000} → vndValue 32_500_000`; `transfer in after setOn keeps averaging`.
  - held: `holdings go to their asset's kind`; `everyday wallet without kind is absent`; `negative cash counts 0`; `earmark counted as pending in its kind`; `buy of kind X uses X earmark first`; `transfer out carries earmarks proportionally (VND→USDT)`; `earmarks capped by wallet cash, largest first`; `unrated wallet listed in unratedWalletIds and excluded`.
  - yearly: `target 480M saved 440M one payday left → 40M`; `already full → 0`; `day after due → next year's cycle, saved carries`; `rounds up to step`.
- [ ] **Step 2: Run** `npx nx test core -- allocation-held wallets-rate` → FAIL.
- [ ] **Step 3: Implement.** Rate: in the W12 replay, at `setOn` for a wallet still unrated, set its VND cost to `vndAmount × balance / forAmount` (integer, round half up). Earmarks: replay entries in date order per wallet. `paydaysLeft` is computed by the caller.
- [ ] **Step 4: Run** the new tests and **all existing core tests** (`npx nx test core`) → PASS.
- [ ] **Step 5: Commit** `feat(core): held amounts, earmarks, yearly funds and wallet rates (#122)`

### Task 4: Migration 0042 and schema

**Files:** Create `apps/api/migrations/0042_personal_allocation.sql`; Modify `libs/api/db/src/schema.ts` (append); Test `apps/api/test/schema-personal-allocation.test.ts`

Tables exactly as spec §13 (`personal_alloc_kinds`, `personal_alloc_wallets`, `personal_alloc_plans`, `personal_alloc_plan_lines`, `personal_alloc_plan_services`, `personal_wallet_rates`), all with `user_id … REFERENCES users(id) ON DELETE CASCADE`, wallet refs `ON DELETE CASCADE`; `personal_alloc_kinds` unique `(user_id, lower(name))`; `personal_alloc_plans` partial unique `(user_id) WHERE is_current = 1`; `bps` integers with CHECK 0–10000; `line_type IN ('fixed','kind')`; `lean_preset IN ('none','gentle','normal','strong','fastest')` default `'normal'`; `round_step` default 10000; `priority_cap_pct` default 50.

- [ ] **Step 1: Failing test** (pattern: `schema-personal-recurring.test.ts`): each table exists; second current plan per user rejected; duplicate kind name differing only by case rejected; deleting a wallet cascades its alloc rows.
- [ ] **Step 2: Run** `npx nx test api -- schema-personal-allocation` → FAIL.
- [ ] **Step 3: Write the SQL and the Drizzle tables.**
- [ ] **Step 4: Run** → PASS; also `npx nx test api -- migration-guard` → PASS.
- [ ] **Step 5: Commit** `feat(db): personal allocation tables (0042) (#122)`

### Task 5: Kinds, wallet settings and rate routes

**Files:** Create `apps/api/src/personal/allocationSettings.ts`; Modify `apps/api/src/personal/routes.ts` (mount), `libs/shared/core/src/api-types.ts`; Test `apps/api/test/personal-allocation-settings.test.ts`

**Produces (routes and types):**
- `GET /me/personal/allocation/kinds → { kinds: AllocKindView[] }` (lazily creates a kind per asset group on first read); `POST …/kinds {name}`, `PATCH …/kinds/:id {name?, assetGroupName?}`, `DELETE …/kinds/:id` (refused 409 while a plan uses it).
- `PUT /me/personal/allocation/wallets/:walletId { kindId|null, fund: null | { target, targetCurrency, dueMmdd|null, priority } }`.
- `PUT /me/personal/wallets/:id/rate { vndAmount }` → stores `forAmount` = current balance, `setOn` = today VN; 409 if the wallet already has a rate.
- Types: `AllocKindView { id; name; assetGroupName: string|null }`, `AllocWalletView { walletId; kindId; fund: {...}|null }`.

- [ ] **Step 1: Failing tests:** lazy kinds match asset groups; rename keeps id; rate makes a USDT wallet appear in `GET /me/personal/wallets` with a `vndValue` (spec Done-when); rate on an already-rated wallet → 409; **switch off → every new route 403/404** (rule 5); **second account → 404 on another user's kind/wallet/rate** (rule 6).
- [ ] **Step 2: Run** `npx nx test api -- personal-allocation-settings` → FAIL.
- [ ] **Step 3: Implement**; the wallets list/detail read passes stored rates into `replayWallets(..., { rates })` (additive change in `apps/api/src/personal/wallets.ts` / balance cache refresh).
- [ ] **Step 4: Run** the new test and `npx nx test api -- personal-wallets personal-balance-parity` → PASS.
- [ ] **Step 5: Commit** `feat(api): allocation kinds, wallet fund settings and wallet rate (#122)`

### Task 6: Plans CRUD

**Files:** Create `apps/api/src/personal/allocationPlans.ts`; Modify `routes.ts`, `api-types.ts`; Test `apps/api/test/personal-allocation-plans.test.ts`

**Produces:** `GET /me/personal/allocation/plans → { plans: AllocPlanView[] }`; `POST …/plans`; `PUT …/plans/:id` (replaces lines and services in one batch); `POST …/plans/:id/current`; `DELETE …/plans/:id`. `AllocPlanView` mirrors `SuggestPlan` plus `id, name, isCurrent, trigger: {ruleId|null, categoryId|null, walletId|null}`. First plan created is current; deleting the current plan makes the next by sort order current.

- [ ] **Step 1: Failing tests:** kinds bps ≠ 10000 → 422, nothing saved (Review Focus 3); services per kind ≠ 10000 → 422; fixed line to another user's wallet → 404; current switch leaves exactly one current; delete current promotes next; save plan ≤ 6 queries (spy on D1 like `size-limits.test.ts`); switch-off and second-account checks.
- [ ] **Step 2–4:** run `npx nx test api -- personal-allocation-plans` FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(api): allocation plans (#122)`

### Task 7: Distribution and suggestion reads

**Files:** Create `apps/api/src/personal/allocationRun.ts` (part 1); Modify `routes.ts`, `api-types.ts`; Test `apps/api/test/personal-allocation-run.test.ts`

**Consumes:** Tasks 2, 3, 5, 6; `loadCachedWalletsSummary` (`apps/api/src/personal/wallets.ts:160`); `occurrencesBetween`, `nextOccurrenceAfter` from `@cc/core`.
**Produces:**
- `GET /me/personal/allocation/distribution?by=kind|wallet → DistributionResponse { rows: { id; name; vnd; pending; pct; targetPct: number|null; gap: number|null }[]; waitingToInvest: number; unrated: { walletId; name; currency }[]; plan: { id; name } | null; waitingSuggestionId: string | null }`
- `GET /me/personal/allocation/breakdown?kindId=|walletId= → { byWallet: {...}[]; byAsset: {...}[] }`
- `POST /me/personal/allocation/suggest { amount, planId?, sourceWalletId?, locks?: Record<string, number> } → SuggestResponse = Suggestion & { plan; billsWindowEnd: string }` (read-only; computes live).

- [ ] **Step 1: Failing tests:** distribution rows equal holdings at cost + kinded cash for the same data (spec Done-when "charts match"); `by=wallet` sums equal `by=kind` sums; unrated wallet listed and excluded; no plan → `targetPct: null`; suggest with the owner's data returns the Task 2 owner-case numbers; **archived wallet in a plan is skipped with `not_in_plan`, no 500** (Review Focus 1); suggest ≤ 12 queries.
- [ ] **Step 2–4:** `npx nx test api -- personal-allocation-run` FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(api): distribution and live suggestion (#122)`

### Task 8: Accept, planned kinds, earmarks, payday trigger

**Files:** Modify `apps/api/src/personal/allocationRun.ts` (part 2), `apps/api/src/personal/planned.ts` (register two kinds in `plannedKinds`), `apps/api/src/personal/entries.ts` (call hook after `writeEntry`, try/catch like `maybeSuggestRule`), `apps/api/src/personal/recurringApply.ts` (call hook after an income occurrence is recorded); Test `apps/api/test/personal-allocation-accept.test.ts`

**Produces:**
- `export async function maybeQueueAllocSuggestion(db: Db, userId: string, entry: EntryView, today: string): Promise<void>` — income entry matching a plan trigger (rule source or category+wallet) inserts `personal_planned_items` `{ kind: 'alloc_suggestion', refKey: '<planId>:<transactionId>', meta: { planId, amount, sourceWalletId } }` with `onConflictDoNothing`.
- `POST /me/personal/allocation/accept { suggestionItemId?, amount, planId, sourceWalletId, lines: { walletId; amount; parts }[] }` → one `alloc_transfer` item per wallet, `refKey '<suggestionId|adhoc-uuid>:<walletId>'`, draft = transfer from `sourceWalletId`, `meta.parts` = kind breakdown; marks the suggestion item confirmed.
- `plannedKinds.alloc_suggestion.confirm` → no transaction; `plannedKinds.alloc_transfer.confirm` → transfer via `prepareEntryWrite` with `source: 'allocation'`; for a non-VND destination require `body.entry.amountReceived`, else 422.

- [ ] **Step 1: Failing tests:** income in the trigger category creates exactly one suggestion item; editing that income creates none; recurring income occurrence creates one; accept creates one transfer item per wallet (SSI merged); **accept twice → no duplicates** (Review Focus 4); confirming an `alloc_transfer` moves balances and the earmark shows as `pending` in `distribution`; nothing moves before confirm; **USDT destination without amountReceived → 422** (Review Focus 5); switch-off and second-account checks on accept and confirm.
- [ ] **Step 2: Run** `npx nx test api -- personal-allocation-accept` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test plus `npx nx test api -- personal-planned personal-entries personal-recurring-job` → PASS.
- [ ] **Step 5: Commit** `feat(api): accept suggestions into Chờ xác nhận, payday trigger (#122)`

### Task 9: Data hooks and copy

**Files:** Create `libs/web/data-access/src/allocation.ts` (export from the package index); Modify `libs/web/i18n/src/vi.ts`, `en.ts`; Test `libs/web/data-access/src/__tests__/allocation-hooks.test.tsx`

**Produces:** `useAllocKinds`, `useSaveAllocWallet`, `useSetWalletRate`, `useAllocPlans`, `useSaveAllocPlan`, `useSetCurrentPlan`, `useDeleteAllocPlan`, `useDistribution(by)`, `useBreakdown(params)`, `useSuggestion(input)`, `useAcceptSuggestion`; mutations invalidate distribution, plans, wallets and `PERSONAL_PLANNED_KEY`. i18n keys under `alloc.*` with every vi string from spec §11 and the mockup, each marked `// REVIEW`, and English equivalents.

- [ ] **Step 1: Failing tests** (pattern: `recurring.test.ts`): accept invalidates planned + distribution; set rate invalidates wallets.
- [ ] **Step 2–4:** `npx nx test web-data-access -- allocation-hooks` FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(web): allocation hooks and copy (#122)`

### Task 10: Báo cáo → Phân bổ tab, breakdown sheet, rate sheet

**Files:** Modify `libs/web/screens/src/screens/ReportsScreen.tsx` (add the "Thu chi | Phân bổ" switch, `?view=alloc`; the existing report renders unchanged under "Thu chi"); Create `libs/web/screens/src/components/allocation/{DistributionTab,KindBars,BreakdownSheet,RateSheet}.tsx`; Test `libs/web/screens/src/screens/__tests__/alloc-distribution.test.tsx`

Layout and copy: spec §11 items 1, 2, 6 and the mockup screens 1, 2, 5 (bottom). Test ids: `alloc-tab`, `alloc-payday-card`, `alloc-free-amount`, `alloc-bar-<kindId>`, `alloc-gap-<kindId>`, `alloc-unrated-row`, `alloc-breakdown-sheet`, `rate-sheet`.

- [ ] **Step 1: Failing tests:** tab switch keeps the existing report's test ids under "Thu chi"; payday card only with `waitingSuggestionId`; gap text "thiếu 28.000.000₫" has no `text-danger`/`text-success`/`text-warning` class; kind without target shows "không có mục tiêu" and no tick; no plan → EmptyState with "Đặt tỷ lệ mong muốn" and the free-amount box hidden; rate sheet shows "≈ 1 USDT = 26.000₫" for 32.500.000₫ / 1.250 and saves; "Chia" navigates to `/allocation/suggest?amount=`.
- [ ] **Step 2–4:** `npx nx test web-screens -- alloc-distribution` FAIL → implement → PASS; also `npx nx test web-screens -- reports style-guard` → PASS.
- [ ] **Step 5: Commit** `feat(web): Phân bổ tab in Báo cáo (#122)`

### Task 11: Gợi ý phân bổ screen

**Files:** Create `libs/web/screens/src/screens/AllocSuggestScreen.tsx`; Modify `libs/web/screens/src/App.tsx` (route `/allocation/suggest` inside `PersonalRoute`), `libs/web/screens/src/components/PlannedItemCard.tsx` (an `alloc_suggestion` item opens this route; an `alloc_transfer` item shows "Chuyển {amount} → {wallet}" and the kinds it carries); Test `libs/web/screens/src/screens/__tests__/alloc-suggest.test.tsx`

Spec §11 item 3, mockup screen 3. Query params `amount`, `itemId`. Editing a line sends `locks` and re-queries; an `AllocLockError` response shows "còn lệch ±X" and disables the primary button.

- [ ] **Step 1: Failing tests:** sections in order fixed → bills → split; reason copy per `ReasonCode`; editing Crypto locks it (`alloc-lock-<key>`) and the footer count stays right; advice card only when `advice.length`; disclaimer rendered once; Accept calls `useAcceptSuggestion` with merged wallets and navigates to `/recurring` with a snackbar; plan switch re-queries.
- [ ] **Step 2–4:** `npx nx test web-screens -- alloc-suggest` FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(web): payday suggestion screen (#122)`

### Task 12: Kế hoạch screen and wallet form section

**Files:** Create `libs/web/screens/src/screens/AllocPlansScreen.tsx`, `libs/web/screens/src/components/allocation/WalletAllocSection.tsx`; Modify `App.tsx` (route `/allocation/plans`), `libs/web/screens/src/components/WalletForm.tsx` (render the section for existing wallets), `libs/web/screens/src/components/PersonalSettingsMenu.tsx` (row "Kế hoạch phân bổ"); Test `libs/web/screens/src/screens/__tests__/alloc-plans.test.tsx`

Spec §11 items 4 and 5, mockup screens 4 and 5 (top).

- [ ] **Step 1: Failing tests:** total shows "100% ✓" only at exactly 100 and "còn 5%"/"thừa 5%" otherwise; Save disabled until 100; per-kind service editor enforces 100; "Nâng cao" rows open their editors; lean row shows the one-sentence explanation; an emergency fund without a date offers "6 tháng chi tiêu" (6 × average monthly spending from the reports, rounded to the step) as its target; wallet section toggles fund block; "Hạn mỗi năm" reveals the day row and the "cần … lần này" line; existing `WalletForm` tests still pass.
- [ ] **Step 2–4:** `npx nx test web-screens -- alloc-plans category-icon-and-wallet-form` FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(web): plans editor and wallet fund settings (#122)`

### Task 13: End-to-end and full gate

**Files:** Create `e2e/allocation.spec.ts`

- [ ] **Step 1: Write the spec:** switch on → wallets (VND salary, savings, investment "SSI" with an ETF buy) → plan 50/30/20 → Báo cáo → Phân bổ shows bars → "Chia" 1.000.000 → suggestion lines sum 1.000.000 → Accept → items in Chờ xác nhận → confirm one → its bar shows "đang chờ mua". Plus: personal switch off → no Phân bổ tab and `/allocation/plans` is not reachable.
- [ ] **Step 2: Run** `npm run build` then `npm run e2e -- allocation` → PASS.
- [ ] **Step 3: Run the gate:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run e2e -- golden-path`, `npm run e2e -- walkthrough` → all PASS.
- [ ] **Step 4: Apply the migration locally** (`--local`) for the tunnel and browser-check at 375px.
- [ ] **Step 5: Commit** `test(e2e): allocation flow (#122)`

---

## Follow-up: kinds are "Đầu tư" sub-categories (spec §11b, A15–A21)

Workers: Claude Opus for Tasks 14–15, Claude Sonnet for Task 16 (Gemini quota out). Same Global Constraints. Migration 0042 is rewritten in place (it never ran remotely); local DBs drop the five alloc tables and the 0042 row from `d1_migrations`, then re-apply.

### Task 14: "Đầu tư" category and category-based held amounts (core + seeding)
**Files:** `libs/shared/core/src/fixedCategories.ts` (add parent `invest` "Đầu tư" with children ETF, Crypto, Cổ phiếu, Vàng, Tiết kiệm; follow how existing starters are lazily added for users who already have categories), `libs/shared/core/src/visibility.ts` (add `'invest'` to `INVESTMENT_VISIBLE_ROOT_KEYS`), `libs/shared/core/src/allocationHeld.ts` (kinds become category ids), tests in `libs/shared/core/test/` (new files; this branch's own allocation tests may be updated).
**Produces:** `heldByKindAndWallet` takes `kindCategories: { id: string; name: string }[]` (Đầu tư children) and `entries` with `categoryId`; holdings map to the child whose name matches the asset's Nhóm (case/diacritic-insensitive, via the existing name-folding helper in `names.ts`); expenses in a child add to "put in", income in it subtracts; wallet set per kind = wallets where the child is visible (`isCategoryVisibleIn`).
**Tests:** asset Nhóm "etf" counts to child "ETF"; expense in Tiết kiệm from wallet A counts for Tiết kiệm/A; income in it subtracts; a child hidden in wallet B never lists B; existing users get Đầu tư added once (idempotent).

### Task 15: Rewrite 0042 and the API onto category ids
**Files:** `apps/api/migrations/0042_personal_allocation.sql` (drop `personal_alloc_kinds`; `kind_id` columns become `category_id REFERENCES personal_categories(id) ON DELETE CASCADE`), `libs/api/db/src/schema.ts`, `apps/api/src/personal/allocationSettings.ts` (kinds routes go away; wallet settings keep fund fields; drop wallet "kind"), `allocationPlans.ts` (validate category ids are Đầu tư children owned by the user), `allocationRun.ts` (feed Task 14's inputs; services default to visibility wallets, even split, when a plan line has none saved), `libs/shared/core/src/api-types.ts`, this branch's API tests (update), new tests for: a non-Đầu-tư category in a plan → 422; switch-off and second-account still enforced.

### Task 16: Screens and copy
**Files:** `AllocPlansScreen.tsx` ("Thêm danh mục đầu tư" sheet = `CategoryPicker` limited to Đầu tư children visible in ≥1 wallet and not in the plan, "+" opens the existing new-category form with parent Đầu tư, primary "Thêm vào kế hoạch", focus the new % field; wallet split rows come from visibility), `WalletAllocSection.tsx` (drop the kind picker; keep fund fields), `DistributionTab.tsx`/`BreakdownSheet.tsx` labels, `libs/web/i18n/src/vi.ts`/`en.ts` (A21 renames), `libs/web/data-access/src/allocation.ts` (drop kinds hooks), this branch's screen tests (update) + a test that only visible Đầu tư children are offered.

### Task 17: Gate and tunnel
`npm test`, `npm run typecheck`, `npm run lint`, e2e `allocation`, `golden-path`, `walkthrough` (WALKTHROUGH=1); reset the main checkout's local alloc tables, re-apply 0042, restart the tunnel, browser-check.
