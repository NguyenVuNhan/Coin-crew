# The Wallet Decides Add Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Picking a savings or investment wallet after + gives the right form, and a buy or deposit paid from an everyday wallet is one entry.

**Architecture:** A direct buy, sale or deposit stays the row it is today (the *parent*). The money moved between wallets is an ordinary `transfer_out` / `transfer_in` pair (the *legs*) whose new `parent_tx_id` column points at the parent. Balances keep working through the existing triggers. One server module writes legs, one core rule decides which rows a list shows, and the web form sends one new field, `cashWalletId`.

**Tech Stack:** Nx, TypeScript, React, TanStack Query, Hono, Drizzle, Cloudflare D1, Vitest, Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-23-wallet-decides-add-form-design.md`](../specs/2026-12-23-wallet-decides-add-form-design.md). Read both documents before starting.

## Global Constraints

- Always three tabs. A fourth is forbidden. URL values stay `type=expense|income|transfer`.
- Chuyển stays a plain transfer for every wallet.
- One payer per entry, same currency as the main wallet. Deposits stay VND only.
- Money moved for a buy, sale or deposit never counts as spending or income.
- Requests without `cashWalletId` behave exactly as they do now.
- Parent and legs are written in one `commitPersonalWrite` batch. Never two requests.
- D1 migrations are hand-written SQL. The next number is `0055`.
- New copy goes in both `libs/web/i18n/src/vi.ts` and `en.ts`; new Vietnamese lines end with `// REVIEW`.
- UI: read `DESIGN.md` and `PRODUCT.md` first. Use the app wrappers, theme colours only, touch targets of at least 44px, and existing `data-testid`s kept on the same elements.
- Across libraries import by package name; inside a library use relative imports.
- "Commit" steps apply only once the owner has said commits are fine. Work on a branch named `feat/wallet-decides-add-form`, off `main`.
- Implementers may add tests. Changes to existing tests are made by the planner, and are listed in the task that causes them. The planner runs all tests.

Test commands, from the repo root: `npm test -w <package> -- <file>` with `@cc/core`, `@cc/api` or `@cc/web-screens`. Full check: `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`.

## Review Focus

1. **Switching wallets with details already typed.** Going from an everyday wallet with a category and a split to an investment wallet must keep the amount, date and note, and must not save the old category or split. (Task 2)
2. **Editing an entry from a screen that doesn't know about payers.** Changing only the date in the detail sheet sends no `cashWalletId`. The payer must stay and the money must move to the new date. (Task 5)
3. **Double tap or a retry on a slow phone.** One buy, one movement. (Tasks 4 and 8)
4. **The paying wallet was archived later.** The buy must still open and delete correctly. (Task 5)
5. **Turning a buy into a sale while editing.** The money must change direction, not leave the everyday wallet twice. (Task 5)

---

## File map

| Prefix | Directory |
|---|---|
| C | `libs/shared/core/src` |
| A | `apps/api/src/personal` |
| D | `libs/web/data-access/src` |
| S | `libs/web/screens/src` |

| New file | Responsibility |
|---|---|
| `apps/api/migrations/0055_linked_moves.sql` | `parent_tx_id` column and index |
| `A/linkedMove.ts` | Load, insert, update and remove the legs of a parent |
| `C/linkedMove.ts` | Which legs a list shows; building `linkedEntry` / `cashWalletId` from rows |
| `C/cashWallet.ts` | The starting payer rule |
| `S/screens/entry/walletForm.ts` | Wallet kind → tab labels and form mode |
| `S/components/entry/InvestmentKindPills.tsx` | Mua tài sản / Phí and Bán tài sản / Cổ tức |
| `S/components/entry/CashWalletRow.tsx` | The Trả từ / Tiền về row, its picker and its reason line |
| `S/screens/entry/useCashWallet.ts` | Payer state: follows the amount until picked by hand |

Stage 1 is Tasks 1–3, stage 2 is Tasks 4–9, stage 3 is Tasks 10–11. Each stage can ship by itself. Task 12 closes the branch.

---

## Stage 1: the form follows the wallet

### Task 1: Fee and dividend categories for investment wallets

**Files:**
- Modify: `C/fixedCategories.ts`, `C/visibility.ts`, `S/components/sharedExpense/DanhMucSheet.tsx`, `S/screens/ExpenseForm.tsx`
- Test: `libs/shared/core/test/investment-categories.test.ts`, `S/components/__tests__/shared-expense-investment-categories.test.tsx`

**Interfaces:**
- Produces: `INVESTMENT_FEE_CATEGORY_KEY = 'investment-fee'`, `DIVIDEND_CATEGORY_KEY = 'dividend'`, `INVESTMENT_ONLY_CATEGORY_KEYS: ReadonlySet<string>`, all from `@cc/core`.

- [ ] **Step 1: Write the failing core tests**

```ts
it('adds the two investment categories', () => {
  expect(fixedCategory('investment-fee')).toMatchObject({ type: 'expense', name: 'Phí đầu tư', icon: 'receipt', parentKey: null });
  expect(fixedCategory('dividend')).toMatchObject({ type: 'income', name: 'Cổ tức', icon: 'coins', parentKey: null });
});
it.each(['investment-fee', 'dividend'])('%s shows only in investment wallets', (key) => {
  const cat = categoryWith({ systemKey: key }); // local CategoryView factory
  expect(categoryDefaultVisible(cat, [cat], 'investment')).toBe(true);
  expect(categoryDefaultVisible(cat, [cat], 'everyday')).toBe(false);
  expect(categoryDefaultVisible(cat, [cat], 'saving')).toBe(false);
});
it('is not accepted as a group expense category', () => {
  expect(isFixedExpenseKey('investment-fee')).toBe(false);
});
```

- [ ] **Step 2: Run** `npm test -w @cc/core -- investment-categories`. Expected: FAIL, `fixedCategory('investment-fee')` is undefined.
- [ ] **Step 3: Implement.** Append both to the end of their type block in `RAW_FIXED_CATEGORIES`, so other sort orders don't move. `categoryDefaultVisible` checks `INVESTMENT_ONLY_CATEGORY_KEYS` against `systemKey` before its other rules. `isFixedExpenseKey` returns false for these keys, which also makes the group expense API refuse them.
- [ ] **Step 4: Write a failing test** that `DanhMucSheet` renders no "Phí đầu tư" option, then filter `INVESTMENT_ONLY_CATEGORY_KEYS` out of the `FIXED_CATEGORIES` lists in `DanhMucSheet.tsx` and `ExpenseForm.tsx`.
- [ ] **Step 5: Planner updates** any count or snapshot of fixed categories in `fixedCategories.test.ts`, `fixed-category-icons.test.ts`, `personal-fixed-categories.test.ts` and `personal-categories.test.ts`. Existing users receive the rows through `ensureFixedCategories`; no migration is needed.
- [ ] **Step 6: Run** the core, api and web-screens tests above. Expected: PASS.
- [ ] **Step 7: Commit** `feat(categories): fee and dividend categories for investment wallets`

### Task 2: Mua / Bán tabs and pills

**Files:**
- Create: `S/screens/entry/walletForm.ts`, `S/components/entry/InvestmentKindPills.tsx`
- Modify: `S/screens/EntryPage.tsx` (`handleTabChange`, `handleWalletPick`, `handleSelectTrade`, the defaults effect that calls `pickDefaultWallet`, the `TabsList`, the sr-only title, `CategoryPicker` props), both i18n files
- Test: `S/screens/entry/__tests__/walletForm.test.ts`, `S/screens/__tests__/entry-wallet-decides.test.tsx`

**Interfaces:**
- Produces:

```ts
export type FormKind = 'standard' | 'deposit' | 'trade';
/** What a new entry starts as in this wallet and tab. */
export function startingFormKind(kind: WalletKind | undefined, tab: 'expense' | 'income' | 'transfer'): FormKind;
export function tabLabelKey(kind: WalletKind | undefined, tab: 'expense' | 'income'): MessageKey; // the i18n key type useT accepts

export interface InvestmentKindPillsProps {
  tab: 'expense' | 'income';
  value: 'trade' | 'other';
  onChange(value: 'trade' | 'other'): void;
}
```

- Test ids: `invest-pills`, `invest-pill-trade`, `invest-pill-other`.
- Copy (vi / en): tabs `Mua` / `Buy`, `Bán` / `Sell`; pills `Mua tài sản` / `Buy asset`, `Phí` / `Fee`, `Bán tài sản` / `Sell asset`, `Cổ tức` / `Dividend`.

- [ ] **Step 1: Write failing unit tests** for the pure functions.

```ts
expect(startingFormKind('investment', 'expense')).toBe('trade');
expect(startingFormKind('investment', 'income')).toBe('trade');
expect(startingFormKind('saving', 'expense')).toBe('deposit');
expect(startingFormKind('saving', 'income')).toBe('standard');
expect(startingFormKind('everyday', 'expense')).toBe('standard');
for (const kind of ['investment', 'saving', 'everyday'] as const) {
  expect(startingFormKind(kind, 'transfer')).toBe('standard');
}
```

- [ ] **Step 2: Write failing page tests** in `entry-wallet-decides.test.tsx`, reusing the wallet and `mockApi` fixtures of `entry-trade.test.tsx`:
  - `picking an investment wallet opens the buy form`: start at `/entries/new?type=expense`, pick `w-inv`. `entry-tab-expense` reads `Mua`, `entry-tab-income` reads `Bán`, `entry-asset-row` is shown, `entry-category-row` is not.
  - `Bán opens the sell form`: click `entry-tab-income`. `entry-asset-row` still shown, and saving posts `type: 'sell'`.
  - `Phí records an expense with the fee category`: click `invest-pill-other`, save 50000. The POST body has `type: 'expense'`, `walletId: 'w-inv'`, and the category whose `systemKey` is `investment-fee`. `entry-category-row` is shown and can be changed. The same for `Cổ tức`, with `income` and `dividend`.
  - `switching wallets keeps amount, date and note and drops the category and split` (Review Focus 1): type 120000, a note, a category and a split person in the everyday wallet, then pick `w-inv`. Amount, date and note are unchanged. The saved body has no `categoryId`, and no quick-share request is sent.
  - `going back to an everyday wallet restores Chi / Thu` with no asset fields.
  - `Chuyển stays a transfer into an investment wallet`: no `entry-asset-row`, and the POST has `type: 'transfer'`.
  - `the trade tile is gone for new entries`: open the category sheet under Phí; `category-tile-buy` is absent.
- [ ] **Step 3: Run** `npm test -w @cc/web-screens -- walletForm entry-wallet-decides`. Expected: FAIL.
- [ ] **Step 4: Implement.** Put "enter this wallet's form" in one function called from the wallet pick, the tab change and the defaults effect, so all three agree. It applies only to new entries. Edit, planned-confirm, capture-confirm and rule-edit keep their current behaviour, including the trade tile. Clearing the split uses the page's existing group and people reset.
- [ ] **Step 5: Planner updates** tests that reach a new trade through the tile: `entry-trade.test.tsx`, `entry-category-row.test.tsx`, `entry-fold-save.test.tsx`, `p2-final-fixes.test.tsx`.
- [ ] **Step 6: Run** `npm test -w @cc/web-screens`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(entry): investment wallets open on buy and sell`

### Task 3: + on the wallet page, and the next + stays everyday

**Files:**
- Modify: `S/screens/WalletScreen.tsx`, `S/screens/EntryPage.tsx` (`pickDefaultWallet` and every `writeLastWallet` call), both i18n files (remove `wallet.addDeposit` if unused)
- Modify (planner): `saving-wallet.test.tsx`, `wallet-deposits.test.tsx`, `e2e/assets-holdings.spec.ts`, `e2e/wallets.spec.ts`
- Test: `S/screens/__tests__/wallet-add-button.test.tsx`

**Interfaces:**
- Produces, in `S/screens/entry/walletForm.ts`: `remembersAsLast(kind: WalletKind | undefined): boolean`, false for `saving` and `investment`.

- [ ] **Step 1: Write failing tests**
  - On `/wallets/w-inv`: `wallet-quick-add` is absent, and the + links to `/entries/new?type=expense&wallet=w-inv`. The same for a savings and an everyday wallet.
  - On an archived wallet the + links to `/entries/new?type=expense`.
  - After saving a trade, a fee, a dividend, or income in a savings wallet, `readLastWallet()` still returns `w-vnd`.
  - With a stored last wallet of `w-inv`, `/entries/new?type=expense` opens on the default everyday wallet.
  - `/entries/new?type=expense&wallet=w-inv` still opens on `w-inv`.
- [ ] **Step 2: Run** `npm test -w @cc/web-screens -- wallet-add-button`. Expected: FAIL.
- [ ] **Step 3: Implement.** Route every `writeLastWallet` in `EntryPage.tsx` through one local helper that checks `remembersAsLast`. `pickDefaultWallet` ignores a stored wallet that fails the same check, and its final fallback prefers a wallet that passes it.
- [ ] **Step 4: Planner updates** the four existing test files to use the + instead of `wallet-add-expense` / `wallet-add-income`, and the e2e trade to skip the category sheet.
- [ ] **Step 5: Run** `npm test -w @cc/web-screens` and `npm run e2e -- e2e/assets-holdings.spec.ts e2e/wallets.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(wallets): one + on the wallet page`

---

## Stage 2: direct buys and sales

### Task 4: Store and create linked movements

**Files:**
- Create: `apps/api/migrations/0055_linked_moves.sql`, `A/linkedMove.ts`
- Modify: `libs/api/db/src/schema.ts`, `C/api-types.ts`, `A/entryInput.ts`, `A/entryWrite.ts` (trade branch of `prepareEntryWrite`)
- Test: `apps/api/test/personal-linked-trades.test.ts`

**Interfaces:**
- Produces in `@cc/core`:

```ts
// EntryInput, 'buy' | 'sell' member, gains:
  /** Wallet the cash comes from (buy) or goes to (sell). null = this wallet's own cash; omitted = own cash on create, unchanged on edit. */
  cashWalletId?: string | null;
  requestId?: string;

export interface LinkedEntryRef { id: string; walletId: string; type: 'buy' | 'sell' | 'deposit'; assetId: string | null }

// EntryView gains:
  /** On a buy, sale or deposit row: the other wallet, when cash moved to or from one. */
  cashWalletId?: string | null;
  /** On a hidden movement: the entry it belongs to. */
  linkedEntry?: LinkedEntryRef;
```

- Produces in `A/linkedMove.ts`:

```ts
export interface LinkedMove { transferId: string; outId: string; inId: string; outWalletId: string; inWalletId: string; amount: number }
export interface LinkedMoveSpec {
  parentId: string; parentCreatedAt: string;
  direction: 'to_parent' | 'from_parent'; // buy and deposit | sell
  parentWallet: WalletInfo; cashWallet: WalletInfo;
  amount: number; date: string; time: string | null;
}
export function loadLinkedMove(db: Db, userId: string, parentId: string): Promise<LinkedMove | null>;
/** Inserts, updates in place (ids kept) or removes the legs so they match `next`. */
export function linkedMoveStmts(db: Db, userId: string, current: LinkedMove | null, next: LinkedMoveSpec | null, v: SQL, now: string): BatchItem<'sqlite'>[];
/** 422 unless the wallet exists, is active, differs from the parent's and shares its currency. */
export function requireCashWallet(parent: WalletInfo, cash: WalletInfo): void;
export function assertNotLinkedLeg(db: Db, userId: string, txId: string): Promise<void>; // 409 CONFLICT 'Edit this through the linked entry'
```

- [ ] **Step 1: Write the migration**

```sql
-- Money moved for a direct buy, sale or deposit: both transfer legs point at the entry they belong to.
ALTER TABLE `personal_transactions` ADD COLUMN `parent_tx_id` text;
--> statement-breakpoint
CREATE INDEX `personal_tx_parent_idx` ON `personal_transactions` (`parent_tx_id`) WHERE `parent_tx_id` IS NOT NULL;
```

Add `parentTxId: text('parent_tx_id')` and the partial index to the Drizzle table.

- [ ] **Step 2: Write failing API tests.** Fixture: everyday `bank` with 42,500,000, investment `gold` with 0, one asset.

```ts
const res = await createEntry(sid, { type: 'buy', walletId: gold, cashWalletId: bank, assetId, quantity: 100, amount: 15_000_000, date });
expect(res.status).toBe(201);
const { entries } = await json<EntriesResponse>(res);
expect(entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
expect(entries[0]).toMatchObject({ walletId: gold, cashWalletId: bank });
expect(entries[1]).toMatchObject({ walletId: bank, linkedEntry: { id: entries[0]!.id, walletId: gold, type: 'buy', assetId } });
expect(await balanceOf(sid, bank)).toBe(27_500_000);
expect(await balanceOf(sid, gold)).toBe(0);
```

  Also:
  - A sale with `cashWalletId: bank` adds its amount to `bank` and leaves `gold`'s cash unchanged.
  - The holding's cost after a direct buy equals its cost after the same buy from own cash.
  - The month report is identical before and after.
  - `retrying the same requestId creates one buy` (Review Focus 3): two identical POSTs give identical bodies and 3 rows in total.
  - A USD `cashWalletId` for a VND wallet, an archived one, and another user's wallet are refused with no rows written. A `cashWalletId` equal to `walletId` is treated as null.
  - `bank` holding 10,000,000 with 9,000,000 reserved: a 5,000,000 direct buy returns 409 with no rows written. Without reservations, a buy larger than `bank`'s cash succeeds.
  - Without `cashWalletId`, the response has one row and no new fields.
- [ ] **Step 3: Run** `npm test -w @cc/api -- personal-linked-trades`. Expected: FAIL.
- [ ] **Step 4: Implement.** Decisions the tests don't show:
  - Legs: `exclude_from_reports = 1`, `source = 'manual'`, no note and no tags, sharing one `transfer_id`.
  - For a sale, legs get `createdAt` one millisecond after the parent's, so replays see the sale's cash before it leaves. For buys and deposits, legs share the parent's `createdAt`; `entryOrderKey` already puts transfers before buys.
  - Reservation planning sees one effect: the signed trade amount on the *cash* wallet, with `transactionId` set to the parent id. The investment wallet nets to zero and is left out. Always use the tracked path (`prepareEntryReservationWrite`), not `untrackedDebit`.
  - Balances come from the triggers. Add `walletBalanceDeltaStmts` for replay flags, and `markAllNonVndOrInvestmentReplayStmt` when the currency isn't VND.
- [ ] **Step 5: Run** the new file plus `personal-trades`, `personal-entries`, `personal-balance-parity` and `reservation-indirect-debits`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): direct buys and sales in one write`

### Task 5: Edit, delete and undo together

**Files:**
- Modify: `A/entries.ts` (`prepareEdit`, `prepareDelete`, `parseRestoreItem`, the restore route, `prepareRestore`, `GET /me/personal/transactions/:id`), `A/entryDelete.ts` (`prepareTransactionDelete`)
- Test: `apps/api/test/personal-linked-trades-edit.test.ts`

**Interfaces:**
- Consumes: everything Task 4 produces.
- Produces: delete returns `entries` as `[parent, out, in]`, and `restore` accepts exactly that. `GET` returns `cashWalletId` or `linkedEntry` as defined in Task 4.

- [ ] **Step 1: Write failing tests**, each asserting both wallets' balances and the holding:
  - Changing the amount from 15,000,000 to 14,000,000 changes both legs and keeps their ids.
  - `a date-only edit without cashWalletId keeps the payer` (Review Focus 2): legs move to the new date, `cashWalletId` is unchanged.
  - `cashWalletId: null` removes the legs, and the gold wallet's cash becomes −15,000,000. Setting it on an ordinary buy adds legs. Changing it to `momo` moves the money.
  - `turning a buy into a sale reverses the money` (Review Focus 5): start with 2 held, edit a 1-unit direct buy to `sell`. `bank` ends 15,000,000 above its starting balance.
  - Deleting the parent removes 3 rows and restores both balances. Restoring the returned entries gives back the same ids, balances and `cashWalletId`.
  - `deleting works after the payer was archived` (Review Focus 4): 200, and the archived wallet's balance is back. `GET` of the buy also still works.
  - `PATCH` or `DELETE` on a leg returns 409. Restoring legs without their parent returns 422.
  - With a reservation on `bank`, delete then restore leaves the reservation totals unchanged.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-linked-trades-edit`. Expected: FAIL.
- [ ] **Step 3: Implement.** `prepareTransactionDelete` selects rows by id, shared `transfer_id`, or `parent_tx_id = id`, and refuses a leg as the target, so the inbox and import-undo callers get the same behaviour. An edit loads the archived check only for wallets the request changes. `counterpartWalletId` must be found by matching `transferId`, not by assuming two rows. In restore, `linkedEntry.id` on a leg must equal the first item's id.
- [ ] **Step 4: Run** the new file plus `personal-entries`, `personal-trades`, `personal-import-undo` and `personal-inbox-resolve`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): edit, delete and undo linked trades as one`

### Task 6: One row in every list, online and from the saved copy

**Files:**
- Create: `C/linkedMove.ts` (export it from `C/index.ts`)
- Modify: `C/api-types.ts` (`SyncEntryRow.parentId?: string`), `C/copyRows.ts`, `A/sync.ts`, `A/list.ts`
- Test: `libs/shared/core/test/linked-move.test.ts`, `apps/api/test/personal-linked-list.test.ts`

**Interfaces:**
- Produces:

```ts
/** Legs show only in a list narrowed to their own wallet, and never in the parent's wallet. */
export function linkedLegVisible(leg: { walletId: string; parentWalletId: string }, listWalletId: string | undefined): boolean;
```

- [ ] **Step 1: Write failing core tests**

```ts
expect(linkedLegVisible({ walletId: 'bank', parentWalletId: 'gold' }, undefined)).toBe(false);
expect(linkedLegVisible({ walletId: 'bank', parentWalletId: 'gold' }, 'bank')).toBe(true);
expect(linkedLegVisible({ walletId: 'gold', parentWalletId: 'gold' }, 'gold')).toBe(false);
```

  And for `listFromCopy` with the three sync rows of one direct buy: no wallet filter gives `[buy]` with `cashWalletId: 'bank'`. `walletId: 'bank'` gives `[transfer_out]` with `linkedEntry` filled in. `walletId: 'gold'` gives `[buy]`. `type: 'transfer'` without a wallet gives `[]`.
- [ ] **Step 2: Write a failing API test** that, for the same four queries, `GET /me/personal/transactions` equals `listFromCopy` applied to the `/sync` response. Follow `personal-sync-parity.test.ts`. Also check that `recent=1` right after a direct buy returns the buy.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement.** The server filters legs in SQL, because `recent` limits rows. `listFromCopy` resolves parents by id from its own rows, and a leg whose parent is missing shows as an ordinary transfer. The type of a parent stored as `expense` is `'deposit'`. Rows cached before this release have no `parentId` and need no reset, since no old row has a parent.
- [ ] **Step 5: Run** core tests plus `personal-list`, `personal-sync-entries`, `personal-sync-parity` and the new file. Expected: PASS.
- [ ] **Step 6: Commit** `feat(book): a direct buy is one row`

### Task 7: Payday-plan earmarks and bank notifications

**Files:**
- Modify: `C/allocationHeld.ts`, `A/allocationRun.ts` (`computeHeld`), `A/inbox.ts` (`txCandidates` and the D3 matching loop)
- Test: `libs/shared/core/test/allocation-held-linked.test.ts`, `apps/api/test/personal-inbox-linked.test.ts`

**Interfaces:**
- Produces: `HeldEntry` gains `linkedAssetId?: string | null`, set on the legs of a direct buy.

- [ ] **Step 1: Write a failing core test.** `bank` holds earmarks of 10,000,000 for `asset:gold` and 10,000,000 for `asset:fund`. A 10,000,000 direct gold buy leaves `asset:fund` at 10,000,000 pending in `bank`, no gold earmark in either wallet, and gold held at 10,000,000. A 12,000,000 buy also leaves `asset:fund`'s earmark at 10,000,000 when `bank` has the cash. An ordinary transfer still splits in proportion.
- [ ] **Step 2: Implement.** A `transfer_out` with `linkedAssetId` carries only `min(that asset's earmark, moved)`, and the buy then uses it up as it does today. A leg of a deposit or sale carries nothing.
- [ ] **Step 3: Write failing inbox tests**, following `personal-inbox.test.ts`:
  - After a direct buy from `bank`, a captured 15,000,000 expense for `bank` is flagged with `kind: 'transaction'` and the *buy's* id.
  - After a sale paid to `bank`, a captured income is flagged with the sale's id.
  - An ordinary hand-recorded transfer still does not flag an expense draft.
  - `replace` on the flagged buy returns 422 and changes nothing. Dismissing works as today.
- [ ] **Step 4: Implement.** Compare the leg's own wallet, amount, date and the parent's time through `isLikelyDuplicate`, and use the parent id for the ignored check, the flag key and `matchId`. Drafts of type `expense` match `transfer_out` legs, and `income` matches `transfer_in` legs. Hide "replace" in the inbox UI for these matches if it is offered based on the draft rather than the matched type.
- [ ] **Step 5: Run** both new files plus `allocation-held`, `personal-allocation-run`, `personal-inbox` and `personal-inbox-resolve`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(inbox): recognise the money behind a direct buy`

### Task 8: Trả từ and Tiền về on the form

**Files:**
- Create: `C/cashWallet.ts`, `S/screens/entry/useCashWallet.ts`, `S/components/entry/CashWalletRow.tsx`
- Modify: `S/screens/EntryPage.tsx` (trade rows, `tradeDisabledReason`, save body, save label, edit initialisation), `D/personalMoney.ts` (`useCreateEntry`), both i18n files
- Test: `libs/shared/core/test/cash-wallet.test.ts`, `S/screens/__tests__/entry-cash-wallet.test.tsx`

**Interfaces:**
- Produces:

```ts
export interface StartCashWalletInput {
  amount: number;
  own: { id: string; cash: number };
  /** Active everyday wallets in the same currency, in display order. */
  everyday: { id: string; isDefault: boolean }[];
  lastUsedId: string | null;
}
/** null = the wallet's own cash. */
export function startCashWallet(input: StartCashWalletInput): string | null;

export interface CashWalletRowProps {
  direction: 'from' | 'to';
  ownWallet: WalletDetailView; ownCash: number;
  wallets: { wallet: WalletDetailView; available: number }[];
  value: string | null;
  onPick(value: string | null): void;
  /** Shown when the starting payer moved off own cash. */
  reason: string | null;
}
```

- Test ids: `entry-cash-wallet-row`, `entry-cash-wallet-reason`, `cash-wallet-option-own`, `cash-wallet-option-<id>`, `entry-trade-summary`.
- Copy (vi / en): `Trả từ` / `Paid from`; `Tiền về` / `Money goes to`; `Tiền trong ví {wallet}` / `Cash in {wallet}`; `còn {amount}` / `{amount} left`; reason `{wallet} chỉ còn {amount}, nên trả từ {payer}` / `{wallet} has only {amount} left, so it's paid from {payer}`; summary `{payer} −{amount} → ví {wallet} thêm {qty}` / `{payer} −{amount} → {qty} added to {wallet}`; blocked `Khoản này sẽ dùng tới tiền đã dành riêng trong {wallet}` / `This would use money reserved in {wallet}`.

- [ ] **Step 1: Write failing tests** for the rule.

```ts
const everyday = [{ id: 'bank', isDefault: true }, { id: 'momo', isDefault: false }];
const start = (amount: number, cash: number, lastUsedId: string | null = null, list = everyday) =>
  startCashWallet({ amount, own: { id: 'fm', cash }, everyday: list, lastUsedId });
expect(start(2_000_000, 5_000_000)).toBeNull();
expect(start(5_000_000, 5_000_000)).toBeNull();
expect(start(6_000_000, 5_000_000)).toBe('bank');
expect(start(6_000_000, 5_000_000, 'momo')).toBe('momo');
expect(start(6_000_000, 5_000_000, 'closed')).toBe('bank');
expect(start(0, 0)).toBe('bank');
expect(start(0, 5_000_000)).toBeNull();
expect(start(6_000_000, 0, null, [])).toBeNull();
```

- [ ] **Step 2: Write failing page tests**
  - Fmarket with 5,000,000: at 2,000,000 the row reads "Tiền trong ví Fmarket" with no reason line. At 6,000,000 it reads the everyday wallet and the reason line shows.
  - Picking a payer by hand stops it following the amount. Changing the main wallet starts it over.
  - The save body carries `cashWalletId` (`null` for own cash) and a `requestId`. `retrying after a network error sends the same requestId` (Review Focus 3), and changing the amount before retrying makes a new one.
  - On Bán the row is "Tiền về", starts on own cash and does not follow the amount.
  - The picker offers only active, same-currency everyday wallets plus own cash, and is absent for a USD wallet with no USD everyday wallet.
  - With a repeat chosen, the row is hidden and the rule body has no `cashWalletId`.
  - A payer with too little money and no reservations shows the shortfall and can be saved. With reserved money, saving is disabled and the blocked line shows.
  - Editing a direct buy starts on its saved payer and never moves by itself.
  - The save button reads `Mua · 15.000.000 ₫`, using `formatMoney`'s own output, and the summary line matches the copy above with the price per unit below it.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement.** Available cash comes from `useReservations` (`availableMinor`), falling back to `wallet.balance`. `useCreateEntry` stays as it is for other types. Trades keep a `requestId` in a ref together with the serialised body, and reuse it while the body is unchanged. The price per unit is `amount / quantity` using the asset's decimals, and is hidden until both are set.
- [ ] **Step 5: Run** `npm test -w @cc/web-screens` and the core file. Expected: PASS.
- [ ] **Step 6: Commit** `feat(entry): pay for a buy from an everyday wallet`

### Task 9: Rows and details name both wallets

**Files:**
- Modify: `S/components/TransactionRow.tsx`, `S/screens/TransactionDetail.tsx`, both i18n files
- Test: `S/components/__tests__/linked-rows.test.tsx`, `S/screens/__tests__/tx-detail-linked.test.tsx`

**Interfaces:**
- Consumes: `EntryView.cashWalletId`, `EntryView.linkedEntry`, `usePersonalEntry`.

- [ ] **Step 1: Write failing tests**
  - A buy row with `cashWalletId` shows "Techcombank → Vàng" in its meta line. A sale shows "Vàng → Techcombank".
  - A leg row in Techcombank's list is titled "Mua Vàng nhẫn" with `−15.000.000 ₫`, not "Chuyển tiền". For a sale it is "Bán Vàng nhẫn" with a plus sign.
  - Opening a leg's detail loads and shows its parent. While loading it shows the skeleton, and on an error `InlineError` with retry. Edit and Delete are never offered on the leg itself.
  - Deleting a direct buy from the detail and tapping undo posts all three returned entries to `/restore`.
  - A date change in the detail sends no `cashWalletId`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** Resolve the parent in one wrapper around `TransactionDetailContent`, so every host that opens a detail gets it. Give `TransactionRow` the asset name through its existing `assetMap`, and make sure `WalletScreen` loads assets when a row's `linkedEntry.assetId` needs one.
- [ ] **Step 4: Run** `npm test -w @cc/web-screens`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(book): linked trades show both wallets`

---

## Stage 3: direct deposits

### Task 10: Deposits paid from an everyday wallet, on the server

**Files:**
- Modify: `C/api-types.ts` (`TermDepositInput`, `TermDepositView`), `A/termDeposits.ts`, `A/depositReservations.ts`
- Test: `apps/api/test/personal-linked-deposits.test.ts`

**Interfaces:**
- Consumes: `linkedMoveStmts`, `loadLinkedMove`, `requireCashWallet`; the parent id is `depositTxId`.
- Produces: `cashWalletId?: string | null` on `TermDepositInput`, with the same meaning as in Task 4, and on `TermDepositView`.

- [ ] **Step 1: Write failing tests.** Fixture: `bank` 42,500,000, savings `tk` 0.
  - A 20,000,000 deposit with `cashWalletId: bank` leaves `bank` at 22,500,000 and `tk` at 0, and the view carries `cashWalletId`. The month report is unchanged.
  - At maturity (follow `term-deposit-job.test.ts`), principal and interest land in `tk`, and `bank` stays at 22,500,000.
  - More than `bank`'s unreserved cash gives 422 `depositExceedsBalance`, including for a deposit that has already ended.
  - `reservationId` with an everyday payer assigns the whole deposit to that purpose. `fundingLots` with an everyday payer gives 422.
  - Reserved cash already in `tk` is untouched by a deposit paid from `bank`.
  - PATCH: the amount moves both wallets; omitting `cashWalletId` keeps the payer; `null` removes the legs and is refused if `tk` can't cover it; a new wallet moves the money; assigning a purpose later still works.
  - DELETE returns the money to `bank`, for an active and for a matured deposit. Early close leaves `bank` as it was.
  - The same `requestId` twice creates one deposit.
  - A captured 20,000,000 expense for `bank` is flagged with `depositTxId`, and `replace` on it is refused with nothing changed.
  - A deposit without `cashWalletId` gives the same response as before, plus `cashWalletId: null`.
- [ ] **Step 2: Run** `npm test -w @cc/api -- personal-linked-deposits`. Expected: FAIL.
- [ ] **Step 3: Implement.** Decisions the tests don't show:
  - Load the reservation ledger for both wallets. Record the spend in the paying wallet against the `transfer_out` leg's id, not `depositTxId`, because `correct()` and `remove()` read every movement on `depositTxId` as the deposit's own.
  - With an outside payer, `open()` skips existing lots in the savings wallet and records the whole principal as a fresh contribution.
  - Removing legs detaches their reservation movements before the delete, using the `detachTransactionIds` argument of `items()`.
  - Balance checks apply to the paying wallet. The already-ended exception stays only for own cash.
  - Extend the inbox `replace` guard to refuse a deposit's outgoing row, if it doesn't already.
- [ ] **Step 4: Run** the new file plus `personal-term-deposits`, `term-deposit-job`, `reservation-deposits`, `reservation-cash` and `personal-inbox-linked`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): deposits paid from an everyday wallet`

### Task 11: Trả từ for deposits in the app

**Files:**
- Modify: `S/screens/EntryPage.tsx` (deposit section and its balance checks), `S/components/deposits/DepositSheet.tsx`, `S/components/TransactionRow.tsx`, both i18n files
- Test: `S/screens/__tests__/entry-deposit-cash-wallet.test.tsx`, `S/components/deposits/__tests__/deposit-sheet-cash-wallet.test.tsx`

**Interfaces:**
- Consumes: `useCashWallet`, `CashWalletRow`, `startCashWallet`, `TermDepositInput.cashWalletId`.

- [ ] **Step 1: Write failing tests**
  - An empty savings wallet starts on the everyday wallet, and saving posts `cashWalletId`.
  - 2,000,000 free plus 10,000,000 reserved with a 10,000,000 deposit starts on the savings wallet's own cash.
  - `?reservation=<id>` links start on own cash and don't follow the amount.
  - With an everyday payer, the lot editor and renewal funding are hidden, the purpose picker stays, and the body has no `fundingLots`.
  - Too much for the payer disables saving and names the payer's balance.
  - The summary names the payer, the term and the estimated interest. The save button reads `Gửi tiết kiệm · 20.000.000 ₫`.
  - The deposit sheet shows "Trả từ: Techcombank". Edit offers the row while active, and the balance check uses the chosen payer plus the deposit's own amount when the payer is unchanged.
  - A deposit's leg in Techcombank's list is titled "Gửi tiết kiệm", and opening it shows the deposit.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** For a savings wallet, `own.cash` in `startCashWallet` is `availableMinor + reservedMinor`. For an everyday payer, only `availableMinor` counts.
- [ ] **Step 4: Planner updates** any `entry-deposit-mode.test.tsx` and `wallet-deposits.test.tsx` cases that assert the old save label or balance text.
- [ ] **Step 5: Run** `npm test -w @cc/web-screens`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(entry): pay for a deposit from an everyday wallet`

---

### Task 12: End-to-end check and hand-off

**Files:**
- Create: `e2e/wallet-decides.spec.ts`
- Modify: `scripts/seed-local.mjs` and `scripts/seed-local.test.mjs` (one direct gold buy and one direct deposit in the seed)

- [ ] **Step 1: Write the e2e** on the phone viewport used by `e2e/wallets.spec.ts`:
  - Home → + → pick the gold wallet → 15,000,000 → asset → 1 → save. Assert one row in the Book, the everyday wallet down by 15,000,000, and the holding up by 1.
  - Delete it, undo it, and assert the same numbers.
  - Transfer to Fmarket with no extra fields, then buy from its own cash.
  - A deposit paid from the everyday wallet.
- [ ] **Step 2: Run** `npm run e2e -- e2e/wallet-decides.spec.ts`. Expected: PASS.
- [ ] **Step 3: Run the full check**: `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`. Expected: all PASS.
- [ ] **Step 4: Review the UI**: impeccable critique, then audit, on the buy, sell and deposit forms at 360px and 1280px. Fix what they find.
- [ ] **Step 5: Hand off**: apply `0055` with `--local`, seed, build and start the tunnel from the main worktree, and check the first e2e flow there in a browser. Note that the Mini App needs a redeploy.
- [ ] **Step 6: Commit** `test(e2e): wallet decides the add form`. After the owner's manual test and approval, push and open a PR into `main`.
