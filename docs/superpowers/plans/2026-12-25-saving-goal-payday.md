# Saving Goal Used by Payday: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: follow the `gemini-execution` skill (the owner's standing rule), with superpowers:subagent-driven-development for task order and review. The planner reviews every diff and runs all tests. Workers may add tests but never edit or delete existing ones. Steps marked **(planner)** are done by the planner. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A saving wallet has one goal (amount, optional date), the payday suggestion follows it, and "Use for allocation" leaves wallet edit.

**Architecture:** The goal rules live once in `@cc/core-allocation`, used by both API and web. `buildSuggestion` takes a list of goals in place of the old priority and yearly funds. A "reached" mark is set by one SQL statement added to the end of every personal write.

**Tech Stack:** TypeScript, Hono, Drizzle on Cloudflare D1, React, React Query, shadcn/ui, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-saving-goal-payday-design.md`

## Global Constraints

- Start from `main` after `feat/simple-loan-edit` is merged. Branch: `feat/saving-goal-payday`.
- Migrations are hand-written SQL using the next free number (0057 when this was written). Never run `drizzle-kit generate`.
- No type picker. Tips cannot be selected and store nothing.
- Copy goes in the library's own `src/copy/en.ts` and `vi.ts`, always both.
- Feature libraries never import each other. `@cc/web-screens` may import any of them.
- Use the wrappers in `libs/web/ui/COMPONENTS.md`. Touch targets at least 44px, field text 16px, money in `tabular-nums`, no raw hex.
- Keep existing `data-testid` values, including `wallet-form-goal-*` and `wallet-goal-*`.
- All payday maths is whole VND. Typecheck passes at every commit.

## Who builds what

- **Orca workers (Gemini Helium, medium effort), one worktree per task:** Tasks 1, 5, 6, 7 and 8, and `boundShares` from Task 3 (Steps 1 and 4).
- **Planner:** the rest of Task 3, and Tasks 2, 4 and 9. They touch migrations, deletions, every write path or the payday order, which is outside what the worker rules allow.
- Tasks run in order, except 5 and 8, which can run side by side once Task 4 is merged.

## Review Focus

1. Closing a bank deposit writes the returned cash and the deposit's new status in one batch. The goal must not be marked reached from counting that money twice. (Task 2)
2. Saving wallet edit without touching a finished goal must not restart it. (Tasks 2 and 6)
3. The payday money comes from the goal's own wallet: no goal line and no crash. (Task 4)
4. A foreign-currency wallet with a zero balance has no rate: the goal is ignored with a message, never `NaN`. (Tasks 1 and 5)
5. The person locks every line below the payday amount: the rest stays in the source wallet, with no error. (Task 3)

**Known limit:** a goal's balance includes group money assigned to the wallet, but the stored mark only sees the wallet's own entries and deposits. A goal filled only by group money shows as finished while it is full, but is not remembered after that money leaves.

## File Map

| File | Responsibility |
|---|---|
| `libs/shared/allocation/src/savingGoal.ts` (new) | Goal rules: missing, mode, paydays left, need, payday state |
| `libs/api/db/src/savingGoals.ts` (new) | The "mark reached" statement |
| `apps/api/migrations/0057_*.sql`, `0058_*.sql` (new) | Rebuild the goals table; drop the old fund table |
| `libs/api/domain/src/boundShares.ts` (new) | Split money with minimums and limits |
| `libs/api/domain/src/allocationSuggest.ts` | The payday order, goals and leftover |
| `libs/web/allocation/src/data/goalPayday.ts` (new) | Payday line and six-months hooks |
| `libs/web/screens/src/components/SavingGoalFields.tsx` (new) | Goal fields, tips and payday line, shared by all three places |
| `libs/web/screens/src/components/NewGoalSheet.tsx` (new) | "Start a new goal" sheet |

---

### Task 1: Goal rules

**Files:**
- Create: `libs/shared/allocation/src/savingGoal.ts` (export it from `index.ts`)
- Test: `libs/shared/allocation/test/saving-goal.test.ts`

**Interfaces — Produces:**
```ts
export interface GoalFacts { targetAmount: number; targetDate: string | null; reached: boolean; saved: number } // wallet currency
export interface GoalWalletRate { currency: CurrencyCode; balance: number; vndValue: number | null }
export interface GoalTrigger { schedule: RecurringSchedule | null; dayOfMonth: number | null }
export type GoalMode = 'finished' | 'dated' | 'undated';
export type GoalPaydayState =
  | { kind: 'finished' | 'full' | 'no_plan' | 'no_rate' | 'in_plan' | 'not_in_plan' | 'date_passed' }
  | { kind: 'dated'; amount: number; date: string };

export function goalMissing(goal: GoalFacts): number;
export function goalMode(goal: GoalFacts, today: string): GoalMode;
export function toVnd(amount: number, rate: GoalWalletRate): number | null;
export function paydaysUntil(trigger: GoalTrigger, today: string, until: string): number;
export function goalNeed(p: { missing: number; paydaysLeft: number; step: number }): number;
export function goalPaydayState(p: {
  goal: GoalFacts; rate: GoalWalletRate; today: string;
  plan: { roundStep: number; trigger: GoalTrigger; includesWallet: boolean } | null;
}): GoalPaydayState;
```

- [ ] **Step 1: Write the failing tests**
```ts
const goal = (o: Partial<GoalFacts> = {}): GoalFacts =>
  ({ targetAmount: 12_000_000, targetDate: '2027-06-20', reached: false, saved: 0, ...o });
const vnd = { currency: 'VND', balance: 0, vndValue: 0 } as const;
const noTrigger = { schedule: null, dayOfMonth: null };
const plan = { roundStep: 10_000, trigger: { schedule: null, dayOfMonth: 5 }, includesWallet: true };

it('missing never goes below 0', () => expect(goalMissing(goal({ saved: 13_000_000 }))).toBe(0));
it('mode', () => {
  expect(goalMode(goal(), '2027-01-01')).toBe('dated');
  expect(goalMode(goal(), '2027-06-20')).toBe('dated');
  expect(goalMode(goal(), '2027-06-21')).toBe('undated');                       // date passed, not full
  expect(goalMode(goal({ reached: true }), '2027-01-01')).toBe('finished');     // spent after it was reached
  expect(goalMode(goal({ saved: 12_000_000 }), '2027-01-01')).toBe('finished');
  expect(goalMode(goal({ targetDate: null, saved: 12_000_000 }), '2027-01-01')).toBe('undated');
});
it('counts fixed-day paydays, both ends included', () => {
  expect(paydaysUntil({ schedule: null, dayOfMonth: 5 }, '2027-01-05', '2027-06-05')).toBe(6);
  expect(paydaysUntil({ schedule: null, dayOfMonth: 5 }, '2027-01-06', '2027-01-20')).toBe(1); // at least 1
});
it('estimates monthly with no trigger', () => expect(paydaysUntil(noTrigger, '2027-01-10', '2027-06-20')).toBe(6));
it('need rounds up to the step but never past missing', () => {
  expect(goalNeed({ missing: 12_000_000, paydaysLeft: 6, step: 10_000 })).toBe(2_000_000);
  expect(goalNeed({ missing: 1_000_001, paydaysLeft: 3, step: 10_000 })).toBe(340_000);
  expect(goalNeed({ missing: 5_000, paydaysLeft: 1, step: 10_000 })).toBe(5_000);
  expect(goalNeed({ missing: 0, paydaysLeft: 3, step: 10_000 })).toBe(0);
});
it('converts with the wallet rate, or null when there is none', () => {
  expect(toVnd(500, vnd)).toBe(500);
  expect(toVnd(10_000, { currency: 'USD', balance: 20_000, vndValue: 5_000_000 })).toBe(2_500_000);
  expect(toVnd(10_000, { currency: 'USD', balance: 0, vndValue: 0 })).toBeNull();
  expect(toVnd(10_000, { currency: 'USD', balance: 20_000, vndValue: null })).toBeNull();
});
```
Also one `goalPaydayState` test per state. They must prove the order: finished or full, then `no_plan`, then `no_rate`, then the rest. Include: a passed date with `includesWallet: false` gives `not_in_plan`; a dated goal with `includesWallet: false` still gives `dated`; `dated` on 2027-01-05 with `plan` above gives `{ kind: 'dated', amount: 2_000_000, date: '2027-06-20' }`.

- [ ] **Step 2:** Run `npm test -w @cc/core-allocation -- saving-goal`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** A rule schedule uses `occurrencesBetween(schedule, today, until).length`. The monthly estimate is the existing `estimateMonthlyPaydaysLeft` from `allocationRun.ts`, moved here. `toVnd` returns `Math.round(amount * vndValue / balance)`, and null when the balance is 0 or less.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(allocation): saving goal rules shared by API and web`.

---

### Task 2: Goals without a date, and the "reached" mark

**Files:**
- Create: `apps/api/migrations/0057_saving_goal_payday.sql`, `libs/api/db/src/savingGoals.ts`
- Modify: `libs/api/db/src/schema.ts` (`personalSavingGoals`), `libs/api/db/src/personalSync.ts`, `libs/shared/core/src/api-types.ts:576`, `apps/api/src/personal/wallets.ts`, `planned.ts:77,197`, `inbox.ts:591`, `recurringApply.ts` (statement estimate), `termDepositJob.ts` (cost), `contractLoans.ts:850` (`verifyFundWallet`)
- Test: `apps/api/test/saving-goal-reached.test.ts`, `apps/api/test/migration-0057.test.ts`

**Interfaces — Produces:**
```ts
// @cc/core
export interface WalletSavingGoal { targetAmount: number; targetDate: string | null; reached: boolean; saved: number }
export interface WalletSavingGoalInput { targetAmount: number; targetDate: string | null; restart?: true }
// CreateWalletInput and UpdateWalletInput use `savingGoal?: WalletSavingGoalInput | null`
// @cc/api-db/savingGoals
export function markReachedGoals(db: Db, userId: string): BatchItem<'sqlite'>;
```

- [ ] **Step 1: Write the failing API tests** (setup as in `personal-saving-wallets.test.ts`; amounts in VND)
  - `creates a goal without a date`: POST with `{ targetAmount: 50_000_000, targetDate: null }` returns `{ targetAmount: 50_000_000, targetDate: null, reached: false, saved: <start amount> }`.
  - `rejects a zero amount`: 422.
  - `counts active deposits as saved`: cash 10.000.000 plus an active deposit of 40.000.000 gives `saved` 50.000.000.
  - `stays reached after the money is spent`: dated goal of 12.000.000, income of 12.000.000, expense of 12.000.000. Then `reached` is true and `saved` is 0.
  - `an undated goal is never marked`: same steps with no date give `reached` false.
  - `a goal already full when saved is reached`: for both create and PATCH.
  - `closing a deposit does not count its money twice`: goal 60.000.000, cash 0, deposit 40.000.000, close it early. `reached` is false.
  - `an unchanged goal keeps the mark`: PATCH with a new name and the same goal leaves `reached` true.
  - `changing the amount or date clears it`: PATCH a spent goal to 15.000.000 gives `reached` false.
  - `restart clears it with the same values`: PATCH with `restart: true` gives `reached` false.
  - `confirming a payday transfer can finish a goal`: accept and confirm an `alloc_transfer` that fills the goal, spend the money, and `reached` stays true.
  - `a loan accepts a fund wallet that has a goal`: PUT returns 200.
- [ ] **Step 2: Write the failing migration test**, re-running its queries as `migration-0054.test.ts` does. A row with `target_date` '2027-12-31' keeps its amount and date and has `reached_at` NULL. A row with `target_date` NULL can then be inserted. The user index exists.
- [ ] **Step 3:** Run `npm test -w @cc/api -- saving-goal-reached migration-0057`. Expected: FAIL.
- [ ] **Step 4: Migration.** Create `personal_saving_goals_new` with the same columns, keys, cascades and check, but `target_date text` nullable, plus `reached_at text`. Copy rows, drop the old table, rename, and recreate `personal_saving_goals_user_idx`. Match it in `schema.ts` (`reachedAt`).
- [ ] **Step 5: `markReachedGoals`.** One UPDATE that sets `reached_at` to now for this user's goals where `target_date` is not null, `reached_at` is null, `target_amount > 0`, and
  `start_amount + coalesce(personal_net, 0) + sum(active deposits) >= target_amount`.
- [ ] **Step 6: Call it last, after every other statement in the batch:** at the end of `commitPersonalWrite`; at the end of `extra` in `planned.ts:77`, `planned.ts:197` and `inbox.ts:591`; and in the direct `db.batch` calls in `wallets.ts` that create or update a wallet. Add 1 to the statement estimates in `recurringApply.ts` and `termDepositJob.ts`, so their limit of 45 still holds.
- [ ] **Step 7: Goal reads and writes in `wallets.ts`.**
  - Both loaders also select `reached_at` and the wallet's active deposit total. Compute the total only when a goal exists: `CASE WHEN goal.wallet_id IS NULL THEN 0 ELSE (…) END`.
  - `saved` = the final wallet balance + active deposits. `reached` = the date is set and (`reached_at` is set or `saved >= targetAmount`).
  - An amount of 0 or less reads as no goal.
  - PATCH clears `reached_at` only when the amount or date changed, or `restart` is true.
- [ ] **Step 8:** Remove the "Saving wallet has its own goal" check. Make only the web type fixes needed to compile: `SavingGoalCard` accepts a null date by hiding the date and the monthly figure.
- [ ] **Step 9: (planner)** Update the existing tests that expect the removed error (`personal-contract-loans.test.ts:845` and `:876`), and fixtures typed `WalletSavingGoal`.
- [ ] **Step 10:** Run at the same time: `npm test -w @cc/api -- saving wallet migration`, `npm test -w @cc/api -- balance-cach recurring-job term-deposit`, `npm test -w @cc/api -- loan`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 11:** Commit `feat(wallets): goals without a date, and goals that stay finished`.

---

### Task 3: Goals in the payday calculation

Adds goals next to the old fund inputs, so the API still compiles. Task 4 removes the old ones.

**Files:**
- Create: `libs/api/domain/src/boundShares.ts`
- Modify: `libs/api/domain/src/allocationSuggest.ts`, `libs/shared/allocation/src/allocationSuggest.ts`
- Test: `libs/api/domain/test/bound-shares.test.ts`, `libs/api/domain/test/allocation-goals.test.ts`

**Interfaces — Produces:**
```ts
// boundShares.ts: weights are the leaned shares; fallback is used for money the weights cannot place
export function boundShares(p: {
  weights: Map<string, number>; fallback: Map<string, number>;
  floors: Map<string, number>; caps: Map<string, number>; total: number;
}): { exact: Map<string, number>; pinned: Set<string>; leftover: number };

// allocationSuggest.ts
export interface SuggestGoal {
  walletId: string; kindId: string | null; mode: GoalMode;
  missing: number; need: number;   // whole VND; need is 0 unless mode is 'dated'
  dueOn: string | null;
  incoming: number;                // automatic transfers into this wallet not already in plan.fixed or recurringToKinds
}
// SuggestInput gains  goals?: SuggestGoal[]
// Suggestion gains    unallocated: number   (amount minus total, never negative)
// ReasonCode gains    'goal'
```

- [ ] **Step 1: Write the failing `boundShares` tests**
```ts
// a:50 b:30 c:20 of 100
it('no limits = plain shares');                                  // 50 / 30 / 20
it('a cap sends the rest on in proportion');                     // cap c 5 → a 59.375, b 35.625, c 5
it('floors and caps together');                                  // floor b 40, cap a 30 → a 30, b 42, c 28
it('all capped leaves a leftover');                              // caps 10/10/10 → leftover 70
it('zero-weight keys take money the others cannot, by fallback'); // weights a 1, b 0; cap a 10 → b 90
it('property: 500 random inputs: floor <= share <= cap, and sum + leftover === total');
```
- [ ] **Step 2: Write the failing suggestion tests.** Lean `none`, step 10.000, no bills unless stated. E is the goal wallet; A and B are other wallets.

| Test | Input | Expected |
|---|---|---|
| dated goal before the split | 20M; need 2M; A 50, B 50 | goal 2M; A and B 9M each |
| undated goal fills up | 10M; A 50, B 30, E 20; E missing 505.000 | E 505.000; A 5.935.000; B 3.560.000 |
| full undated goal | same, missing 0 | E 0; A 6.250.000; B 3.750.000 |
| shared line | one line with E (missing 0) and A, 50/50 | A takes the whole line |
| nothing can take it | only E in the plan, missing 0, 10M | total 0; unallocated 10M |
| two goals, short | 4M; both need 3M, dates June and March | March 3M; June 1M with reason `short` |
| bills first | 4M; bill 3M; need 3M | bill 3M; goal 1M |
| recurring first | 4M; recurring 3M into A's line; need 3M | A gets at least 3M; goal 1M |
| automatic transfer counts | need 2M; `incoming` 1.5M | goal 500.000 |
| rule-linked fixed line counts | need 2M; linked fixed 1.5M into E | fixed stays 1.5M; goal 500.000 |
| typed fixed line, dated goal | fixed 5M into E; need 2M | no fixed line; goal 2M |
| typed fixed line, undated goal | fixed 5M into E; missing 1M | fixed 1M |
| dated wallet in the plan | E 20% and need 2M | only the goal line for E |
| finished goal in the plan | mode `finished` | no money for E; its share goes to A and B |
| lock wins | lock E's split line at 1M; missing 505.000 | E 1M |
| locks and limits | 10M; A and E 50/50; lock A at 1M; E missing 505.000 | A 1M; E 505.000; unallocated 8.495.000 |
| everything locked below the amount | 10M; all lines locked, sum 6M | unallocated 4M, no error |
| locked above the amount | 10M; locked sum 12M | throws `AllocLockError(2_000_000)` |

Plus a property test over 500 random inputs with mixed goals: every amount is a whole number and not negative, `total + unallocated === amount`, and no unlocked undated wallet passes `max(missing, its automatic transfers)`.

- [ ] **Step 3:** Run `npm test -w @cc/api-domain -- bound-shares allocation-goals`. Expected: FAIL.
- [ ] **Step 4: Implement `boundShares`.** Find λ so that `Σ clamp(λ·weight, floor, cap) = total`. The sum only grows with λ, so sort the breakpoints, or bisect and then set clamped keys to their exact limit. Put what remains through the same step using `fallback` weights and the room left under each cap. `pinned` holds the keys at a floor or a cap.
- [ ] **Step 5: Implement the order in `buildSuggestion`:**
  1. Fixed lines. Typed lines into a dated or finished goal wallet are dropped. Into an undated one they are limited to what is missing. Rule-linked lines never change.
  2. Bills.
  3. Set aside all recurring money going into plan lines. Recurring transfers into a dated or finished goal wallet become their own `recurring:<ruleId>` lines.
  4. Dated goals, earliest `dueOn` first. Ask for `max(0, min(need, missing) − automatic transfers into the wallet)`. Key `goal:<walletId>`, section `fixed`, reason `goal`, or `short` when it gets less than it asked for.
  5. The percentages, using `boundShares` for lines and again for wallets inside a line. Leave out dated, finished and full goal wallets together with their `held` rows, and add no `not_in_plan` line for them. A wallet's cap is what is still missing, but never below its recurring floor. A line's cap is the sum of its wallets' caps, and there is none if any wallet has no goal.
  6. Locks. Unlocked split lines absorb the difference up to their caps. Throw only when the locked and unchangeable lines add up to more than the amount.

  Rounding: pinned amounts stay exact. The rest go through `roundParts`, and anything a round-up pushes over a cap moves to another line with room, otherwise to `unallocated`.
- [ ] **Step 6: (planner)** Update the existing lock test at `allocation-suggest.test.ts:558` where it expects an error for locks below the amount.
- [ ] **Step 7:** Run `npm test -w @cc/api-domain` and `npm run typecheck`. Expected: PASS, with every other old test unchanged.
- [ ] **Step 8:** Commit `feat(allocation): payday follows saving goals`.

---

### Task 4: Connect goals in the API and remove the old fund settings

**Files:**
- Create: `apps/api/migrations/0058_drop_alloc_wallets.sql`
- Modify: `apps/api/src/personal/allocationRun.ts`, `allocationPlans.ts`, `allocationSettings.ts`, `apps/api/src/auth/purgeUsers.ts`, `libs/api/db/src/schema.ts`, `libs/api/domain/src/allocationSuggest.ts`, `libs/shared/allocation/src/api-types.ts` and `allocationHeld.ts`, `libs/web/allocation/src/screens/AllocPlansScreen.tsx`, `scripts/seed-local.mjs`
- Delete: `WalletAllocSection.tsx` and its package export, `useAllocWallets`, `useSaveAllocWallet`
- Test: `apps/api/test/personal-allocation-goals.test.ts`

**Interfaces:**
- Consumes: Task 1 rules, `WalletSavingGoal` from Task 2, `SuggestGoal` from Task 3.
- Produces: `AllocPlanView.walletIds?: string[]` on `GET /me/personal/allocation/plans`: every wallet the plan can give money to.

- [ ] **Step 1: Write the failing tests** (through the API, date fixed at 2027-01-05, plan with a fixed day of 5)
  - `dated goal`: goal 12.000.000 by 2027-06-05, payday 20.000.000 gives a `goal` line of 2.000.000.
  - `dated goal outside the plan still gets its need`; `undated goal outside the plan gets nothing`.
  - `date passed`: goal dated 2027-01-04, missing 5.000.000, follows its plan share up to 5.000.000.
  - `emergency fund in a deposit`: goal 50.000.000, cash 10.000.000, deposit 40.000.000 gets 0.
  - `finished goal`: reached then spent gets 0.
  - `the payday wallet's own goal is skipped`, `an archived wallet's goal is skipped`.
  - `USD goal with no rate behaves as if there were no goal`.
  - `transfer rule into the goal wallet`: need 2.000.000 and a rule sending 1.500.000 before the next payday gives a goal line of 500.000.
  - `accept works when money is left over`.
  - `plans list walletIds`: includes wallet lines, saved wallet splits, wallets that use a category line by default, and fixed lines.
  - `the old fund endpoints return 404`.
- [ ] **Step 2:** Run `npm test -w @cc/api -- personal-allocation-goals`. Expected: FAIL.
- [ ] **Step 3: Build `goals` in the suggest route** from `summary.wallets[].savingGoal`. Skip archived wallets, the source wallet, and goals where `toVnd` returns null. `kindId` comes from `soleKindOfWallet`. `incoming` is the total of active transfer rules into the wallet up to `billsWindowEnd`, leaving out those already in `plan.fixed` or `recurringToKinds`.
- [ ] **Step 4: Return `walletIds`** from the plans list, using `loadCategoryWallets` for category lines with no saved split.
- [ ] **Step 5: Remove the old parts:** both `/allocation/wallets` routes; `AllocWallet*` types; `yearlyFundNeed` and `nextDueDate`; `priorityFunds`, `yearlyFunds` and `priorityCapPct` in types, API and the plan form (keep the `priority_cap_pct` column and ignore the field if an old client sends it); `personalAllocWallets` in the schema and `purgeUsers.ts`; the section, hooks and `WalletForm.tsx:658`. Keep the `priority_fund` reason and its label.
- [ ] **Step 6: Migration:** `DROP TABLE personal_alloc_wallets;`
- [ ] **Step 7: Seed.** The house fund becomes an undated goal of 300.000.000. Add one finished goal whose money was spent. Remove the `personal_alloc_wallets` cleanup line.
- [ ] **Step 8: (planner)** Remove tests of the deleted parts: fund cases in `personal-allocation-settings.test.ts`, `schema-personal-allocation.test.ts`, `allocation-suggest.test.ts` ("yearlyFunds…", "priority fund capped…"), `allocation-hooks.test.tsx` and `alloc-plans.test.tsx`. Remove the old table's `DELETE` lines in the API tests, and update `seed-local-loans.test.mjs:128`.
- [ ] **Step 9:** Run at the same time: `npm test -w @cc/api -- allocation schema`, `npm test -w @cc/api-domain`, `npm test -w @cc/web-allocation`, `npm test -w @cc/web-screens -- alloc wallet`, `node --test scripts/seed-local-loans.test.mjs`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 10:** Commit `feat(allocation): use saving goals and remove wallet fund settings`.

---

### Task 5: The payday line and the six-months figure

**Files:**
- Create: `libs/web/allocation/src/data/goalPayday.ts` (add the package export)
- Modify: `libs/web/allocation/src/copy/en.ts`, `vi.ts`
- Test: `libs/web/allocation/src/data/__tests__/goal-payday.test.tsx`

**Interfaces — Produces:**
```ts
export interface GoalPaydayLine { state: GoalPaydayState; text: string; needsPlan: boolean }
export function useGoalPaydayLine(p: {
  walletId: string | null; goal: GoalFacts | null; rate: GoalWalletRate;
}): GoalPaydayLine | null;               // null while loading, on error, or with no goal
export function useSixMonthsSpending(enabled: boolean): number | null; // VND, rounded to the plan's step
```
`needsPlan` is true for `no_plan` and `not_in_plan`.

- [ ] **Step 1: Add the copy** (`vi.ts` has the same keys with natural Vietnamese)

| Key | English |
|---|---|
| `alloc.goalLine.dated` | Payday will suggest about {amount} until {date} |
| `alloc.goalLine.in_plan` | Gets its share of your plan until it's full |
| `alloc.goalLine.not_in_plan` | Not in your allocation plan, so payday won't add to it |
| `alloc.goalLine.no_plan` | You have no allocation plan yet, so payday won't add to it |
| `alloc.goalLine.date_passed` | The date has passed. This now follows your plan's share until it's full |
| `alloc.goalLine.finished` | Goal reached, so payday won't add more |
| `alloc.goalLine.full` | Full for now. Payday adds to it again if you use some |
| `alloc.goalLine.no_rate` | Can't convert this goal to VND, so payday ignores it |
| `alloc.reason.goal` | Saving goal |
| `alloc.staysInWallet` | Stays in {wallet} |

- [ ] **Step 2: Write the failing tests:** one per state checking the exact English text; `walletId: null` (a new wallet) with no date gives `not_in_plan`; a loading or failed plans request gives null; `useSixMonthsSpending(false)` sends no request; average spending of 10.000.000 gives 60.000.000.
- [ ] **Step 3:** Run `npm test -w @cc/web-allocation -- goal-payday`. Expected: FAIL.
- [ ] **Step 4: Implement** with `useAllocPlans`, `useRecurringRules` and `goalPaydayState`. `useSixMonthsSpending` reuses the average from the deleted `WalletAllocSection` (`baseline3m`, then `previousDelta`, then `totals.spent`), so recover it from git history.
- [ ] **Step 5:** Run again. Expected: PASS. Commit `feat(allocation): say what payday will do for a goal`.

---

### Task 6: Goal fields with tips, in wallet create and edit

**Files:**
- Create: `libs/web/screens/src/components/SavingGoalFields.tsx`
- Modify: `libs/web/screens/src/components/WalletForm.tsx`, `libs/web/screens/src/copy/en.ts`, `vi.ts`
- Test: `libs/web/screens/src/components/__tests__/saving-goal-fields.test.tsx`

**Interfaces — Produces:**
```ts
export interface GoalDraft { enabled: boolean; amountText: string; date: string }  // date '' = no date
export function goalDraftFrom(goal: WalletSavingGoal | null | undefined, currency: CurrencyCode): GoalDraft;
export function readGoalDraft(d: GoalDraft, currency: CurrencyCode): { valid: boolean; input: WalletSavingGoalInput | null };
export function SavingGoalFields(p: {
  draft: GoalDraft; onChange: (d: GoalDraft) => void; currency: CurrencyCode;
  walletId: string | null; saved: number; reached: boolean; rate: GoalWalletRate;
  hideSwitch?: boolean;
}): JSX.Element;
```

- [ ] **Step 1: Add the copy** in both languages: `walletForm.goalDate` becomes "Reach by (optional)"; `walletForm.goalClearDate` "Clear date"; `walletForm.goalTips` "Goal tips"; and the tips:
  - **Buying something?** Set the amount and the date you need it.
  - **Emergency fund?** Set about 6 months of spending, leave the date empty, and give this wallet a share in your plan.
  - With the figure: "about 6 months of spending (≈ {amount})".
  - **Investing or bank saving?** Leave the goal off.
  - **Paying a loan?** Set the next payment and its date. The loan itself is managed in Recurring.
- [ ] **Step 2: Write the failing tests**
  - `an empty date is valid and sent as null`; `the clear button empties the date`.
  - `a zero or empty amount cannot be saved`.
  - `the info icon opens the tips, and no tip is a button`; `spending is requested only after opening`.
  - `the payday line follows the draft`: typing an amount and date shows the `dated` text.
  - `the form shows no plan link`.
  - `saving a finished goal unchanged sends the same amount and date, without restart`.
  - `the "Use for allocation" block is gone for every wallet type`: no `wallet-alloc-section`.
- [ ] **Step 3:** Run `npm test -w @cc/web-screens -- saving-goal-fields`. Expected: FAIL.
- [ ] **Step 4: Implement** by moving the goal block out of `WalletForm`, keeping its test IDs.
  - New IDs: `wallet-form-goal-tips`, `wallet-form-goal-clear-date`, `wallet-form-goal-payday`.
  - Tips use `ui/popover` from an icon button of at least `size-11`, with `aria-label` `walletForm.goalTips`.
  - `saved` is the goal's own figure when there is one. For a wallet without a goal it is the balance plus active deposits. For a new wallet it is the starting balance.
  - Treat the goal as `reached` in the line only while the draft still matches the stored goal.
- [ ] **Step 5:** Run `npm test -w @cc/web-screens -- wallet saving-goal` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(wallets): optional goal date, tips and payday line`.

---

### Task 7: Goal card and "Start a new goal"

**Files:**
- Create: `libs/web/screens/src/components/NewGoalSheet.tsx`
- Modify: `libs/web/loans/src/components/SavingGoalCard.tsx`, `libs/web/loans/src/copy/{en,vi}.ts`, `libs/web/screens/src/screens/WalletScreen.tsx`
- Test: `libs/web/screens/src/screens/__tests__/wallet-goal-card.test.tsx`

**Interfaces:**
- Consumes: `SavingGoalFields`, `readGoalDraft` (Task 6), `useGoalPaydayLine` (Task 5).
- Produces:
```ts
export function SavingGoalCard(p: {
  wallet: WalletDetailView;
  payday: { text: string; needsPlan: boolean; hasPlan: boolean } | null;
  onStartNew: () => void;
}): JSX.Element | null;
export function NewGoalSheet(p: { open: boolean; onClose: () => void; wallet: WalletDetailView }): JSX.Element;
```

- [ ] **Step 1: Add the copy** in both languages: `wallet.goalTargetNoDate` "Reach {amount}", `wallet.goalStartNew` "Start a new goal", `wallet.goalOpenPlan` "Open plan".
- [ ] **Step 2: Write the failing tests**
  - `an undated goal shows "Reach 50.000.000 ₫"` and no monthly figure.
  - `progress uses saved, including deposits`: cash 10.000.000, saved 50.000.000 of 50.000.000 is 100%.
  - `a finished goal shows "Goal reached" and "Start a new goal", and no progress bar`, with saved 0.
  - `a full undated goal has no button`.
  - `Start a new goal opens empty fields`: amount and date empty, tips available, no on/off switch.
  - `saving sends only savingGoal with restart: true`; `closing sends nothing`; `a failed save keeps the sheet open and shows the error`.
  - `the plan link shows only when needsPlan`, and goes to `/allocation/plans`.
  - `the monthly figure shows only when there is no plan`.
  - `an archived wallet has no button`.
- [ ] **Step 3:** Run `npm test -w @cc/web-screens -- wallet-goal-card`. Expected: FAIL.
- [ ] **Step 4: Implement.** `NewGoalSheet` uses the `Sheet` wrapper with Save in `footer`, `SavingGoalFields` with `hideSwitch` and an enabled empty draft, and `useUpdateWallet`. Test IDs: `wallet-goal-start-new`, `new-goal-sheet`, `new-goal-save`, `wallet-goal-payday`.
- [ ] **Step 5:** Run `npm test -w @cc/web-screens -- wallet`, `npm test -w @cc/web-loans` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(wallets): finished goals and starting a new one`.

---

### Task 8: Suggestion screen

**Files:**
- Modify: `libs/web/allocation/src/screens/AllocSuggestScreen.tsx`
- Test: `libs/web/screens/src/screens/__tests__/alloc-suggest-goals.test.tsx`

**Interfaces — Consumes:** `Suggestion.unallocated`, reason `goal`, and keys starting `goal:` (Task 3).

- [ ] **Step 1: Write the failing tests**
  - `a goal line shows the wallet name, "Saving goal" and the piggy bank icon` in the "set aside first" section.
  - `a goal line cut short keeps the piggy bank icon`.
  - `leftover money shows "Stays in {wallet}" with the amount`; `no row when it is 0`.
  - `accept sends reason goal and leaves out the leftover`.
  - `accept is not offered when nothing would move`.
- [ ] **Step 2:** Run `npm test -w @cc/web-screens -- alloc-suggest`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Handle `goal` wherever `priority_fund` is handled (lines 62, 425, 438 and 730), and choose the icon by the key prefix. The leftover row uses `data-testid="alloc-unallocated"`.
- [ ] **Step 4:** Run again with `npm run typecheck`. Expected: PASS. Commit `feat(allocation): show goals and leftover money on payday`.

---

### Task 9: End to end, docs and hand-off (planner)

**Files:**
- Create: `e2e/saving-goal.spec.ts`, `docs/manual-testing/saving-goal-payday.md`
- Modify: `docs/journey-audit/personal.md` (note that the audit missed the old block and that it is now gone)

- [ ] **Step 1: E2E** at 375px: create a saving wallet with 12.000.000 and a date; add a plan; run payday and see the goal line; accept and confirm; fill the goal; spend it; the wallet still shows "Goal reached"; start a new goal; payday suggests money for it again.
- [ ] **Step 2: Full gate.** Run at the same time: `npm run typecheck -- --skip-nx-cache` and `npm run lint`. Then `npm test`. Then `npm run e2e -- saving-goal`, `allocation`, `wallets` and `golden-path`, one after another, because they share one server. Expected: all PASS.
- [ ] **Step 3: UI review.** Run impeccable critique, then audit, on the wallet form, tips, goal card, new-goal sheet and suggestion screen at 375px, in Vietnamese and English. Fix what they find.
- [ ] **Step 4: Manual test note and tunnel.** Extend the seed, apply migrations with `--local`, start the tunnel on the latest build, check it in a browser, then wait for the owner's test and approval.
- [ ] **Step 5: Before merging, repeat the read-only production count** of `personal_alloc_wallets`, `personal_saving_goals` and `personal_alloc_plans`. On 2026-12-25 all were 0. If the fund table is no longer empty, stop and ask the owner, because deploying drops it.
- [ ] **Step 6: Push and open a PR into `main`.** After merge, redeploy the Zalo Mini App, testing slot first. The owner signs in to `zmp-cli`.
