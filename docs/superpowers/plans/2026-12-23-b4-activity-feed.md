# B4 One Activity Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In this repo, implementer work runs as Orca workers per `~/.claude/CLAUDE.md` (gemini-execution skill), with the planner reviewing each worktree diff and running the tests.

**Goal:** Turn the Activity tab into one feed of my recent actions: group activity plus a new Book (Sổ chi tiêu) log of entry adds, edits (with what changed), deletes, restores, imports and automatic posts, with filter chips.

**Architecture:** A new owner-only table `personal_activity` (one row per user action) is written in the same D1 batch as each entry change. `GET /api/me/activity` reads both `activity` and `personal_activity` newest-first, merges them under one `createdAt~id` cursor and filters by `?filter=`. `MyActivity.tsx` adds chips and Book row shapes.

**Tech Stack:** Hono on Cloudflare Workers + D1 (drizzle-orm 0.45), vitest with `cloudflare:test`, React 19 + react-router + TanStack Query, shadcn/ui + Tailwind v4, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-b4-activity-feed-design.md` (approved 2026-12-23). Mockup: https://claude.ai/artifact/TDKao7zFZ4GKrTyxxwBTMA

## Global Constraints

- Workspace import rules from `CLAUDE.md`. `@cc/core` = shared types and pure logic. `@cc/api-db` = schema and write helpers. Routes live in `apps/api`. Web: data-access → util → i18n → screens. No `@/` alias. Relative imports inside a library.
- The personal log is read **only by its owner** (`user_id = me`). It is never joined to trips or shown on group pages.
- A feed page costs a **fixed number of queries**: 2 page queries + the existing name lookups + at most 1 `IN (...)` existence lookup. Never a query per row.
- The log row goes **in the same D1 batch** as the change (`commitPersonalWrite` / `commitEntryResult` item lists).
- **One log row per action the person took.** Several entries from one action make one batch row.
- **Not logged:** group-share sync into the Book (`groupLinks.ts`, `personalSync`), and side-effect rewrites (category / wallet / asset delete or merge, event tagging in `categories.ts`, `assets.ts`, `events.ts`).
- **No backfill.** The Book part starts on ship day.
- Copy is Vietnamese first. New `vi.ts` lines get `// REVIEW`. No jargon ("audit", "diff", "sync").
- Money uses `tabular-nums` and existing formatters (`formatMoneyCode` / `formatVnd`).
- Touch targets are ≥44px (`min-h-11`). Theme colours only (no raw hex). Keep the existing `fsl-activity__*` classes and the `activity-load-more` test id.
- Migration `apps/api/migrations/0055_personal_activity.sql` is hand-written SQL. Apply it with `--local` for the tunnel.
- Gemini workers add new test files and never edit or delete existing tests. The planner runs all tests.
- Commit steps run only once the owner has OK'd commits on `feat/b4-activity-feed`. Until then, leave the changes staged in the worktree.

## Review Focus

1. **An entry deleted after it was added or edited.** The earlier add/edit rows must stop being links (`exists: false`), not open an empty entry page. → Task 6 test `marks rows of deleted entries as not existing`.
2. **Ties on `created_at` across the two sources at a page boundary.** No row may be lost or repeated. → Task 6 test `pages across both sources with equal timestamps without gaps or repeats`.
3. **A transfer** (two `personal_transactions` rows) logs **one** line, not two, and its snapshot carries both wallet names. → Task 3 test `a transfer logs one row with both wallets`.
4. **An edit that changes nothing visible** (same values resent, or only `excludeFromReports`) logs nothing. → Task 1 test `ignores unchanged and hidden fields` and Task 3 test `an edit with no visible change logs nothing`.
5. **Book switched off after use.** The feed must not query or show Book rows, and the chips are hidden. → Task 6 test `ignores the Book part when the personal area is off` and Task 8 test `hides chips when the Book is off`.

---

### Task 1: Shared types and the change list (`@cc/core`)

**Files:**
- Create: `libs/shared/core/src/personalActivity.ts`
- Modify: `libs/shared/core/src/index.ts` (export it)
- Modify: `libs/shared/core/src/api-types.ts:574-588` (`MyActivityItem`, `MyActivityPage`)
- Test: `libs/shared/core/test/personal-activity.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PersonalActivityAction = 'entry_added' | 'entry_edited' | 'entry_deleted' | 'entry_restored'
    | 'batch_added' | 'batch_undone' | 'entry_auto_added';
  export type PersonalActivityOrigin = 'manual' | 'inbox' | 'import' | 'recurring' | 'allocation' | 'loan' | 'deposit' | 'other';
  export type ActivityFilter = 'all' | 'book' | 'group' | 'mine';
  export interface EntrySnapshot {
    type: PersonalEntryType; amount: number; currency: CurrencyCode;
    note: string | null; date: string; time: string | null;
    walletName: string; counterpartWalletName: string | null; // transfer
    categoryName: string | null; tags: string[];
    assetName: string | null; quantity: number | null;
  }
  export type EntryChangeField = 'amount' | 'wallet' | 'counterpartWallet' | 'category' | 'date' | 'time' | 'note' | 'type' | 'tags' | 'quantity';
  export interface EntryChange { field: EntryChangeField; from: string | null; to: string | null }
  export interface BatchSnapshot {
    count: number; totals: { currency: CurrencyCode; amount: number }[];
    preview: { transactionId: string; note: string | null; amount: number; currency: CurrencyCode }[]; // ≤ 20
    label: string | null;
  }
  export interface PersonalActivityDetails { entry?: EntrySnapshot; changes?: EntryChange[]; batch?: BatchSnapshot }
  export function entryChanges(before: EntrySnapshot, after: EntrySnapshot): EntryChange[];
  ```
- `MyActivityItem` becomes a union. Keep the group shape and add a Book shape:
  ```ts
  export interface GroupActivityItem extends ActivityItem { tripId: string; tripName: string; kind: 'group' | 'direct'; names: Record<string, string> }
  export interface BookActivityItem { id: string; kind: 'book'; action: PersonalActivityAction; origin: PersonalActivityOrigin;
    transactionId: string | null; batchRef: string | null; details: PersonalActivityDetails;
    deviceShort: string | null; createdAt: string; exists: boolean }
  export type MyActivityItem = GroupActivityItem | BookActivityItem;
  ```
  Also export a narrow helper `isBookActivity(item: MyActivityItem): item is BookActivityItem`.

- [ ] **Step 1: Write the failing tests** in `personal-activity.test.ts`:
  - `lists each changed field in a fixed order`: before amount 55000 / wallet "Tiền mặt", after 50000 / "Techcombank". Changes carry display strings, with money via `formatMoneyCode`. Expect `[{ field: 'amount', from: formatMoneyCode(55000,'VND'), to: formatMoneyCode(50000,'VND') }, { field: 'wallet', from: 'Tiền mặt', to: 'Techcombank' }]`.
  - `ignores unchanged and hidden fields`: identical snapshots → `[]`.
  - `shows tags as a comma list and treats order as unchanged`: `['a','b']` vs `['b','a']` → `[]`. `['a']` → `['a','c']` gives `{ field:'tags', from:'a', to:'a, c' }`.
  - `reports a type change and a cleared note`: `note: 'x' → null` gives `{ field:'note', from:'x', to:null }`.
- [ ] **Step 2: Run** `npm run test -w @cc/core -- test/personal-activity.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `entryChanges` and the types in `personalActivity.ts`. Field order = the `EntryChangeField` order above. Update `api-types.ts` as in Interfaces. Fix any compile errors in existing users of `MyActivityItem` (`MyActivity.tsx`, `activityText.ts`) by narrowing with `isBookActivity`, with no behaviour change yet.
- [ ] **Step 4: Run** the test, then `npx nx run-many -t typecheck --skip-nx-cache`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(activity): shared types and change list for the Book log`.

### Task 2: Table, migration, write helper, account purge (`@cc/api-db`)

**Files:**
- Create: `apps/api/migrations/0055_personal_activity.sql`
- Modify: `libs/api/db/src/schema.ts` (add `personalActivity` after `activity`)
- Create: `libs/api/db/src/personalActivity.ts`
- Modify: `apps/api/src/auth/purgeUsers.ts` (`PERSONAL_TABLES`: add `personalActivity` first)
- Test: `apps/api/test/schema-personal-activity.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  ```ts
  // schema.ts
  export const personalActivity: table personal_activity(id text pk, user_id text not null → users.id ON DELETE CASCADE,
    action text not null, origin text not null, transaction_id text, batch_ref text, details_json text not null,
    actor_device text, created_at text not null), index personal_activity_user_created_idx (user_id, created_at, id),
    unique index personal_activity_batch_uq (user_id, batch_ref) WHERE batch_ref IS NOT NULL AND action = 'batch_added'
  // personalActivity.ts
  export interface PersonalActivityInsert { id?: string; userId: string; action: PersonalActivityAction; origin: PersonalActivityOrigin;
    transactionId?: string | null; batchRef?: string | null; details: PersonalActivityDetails; device: string | null; now: string }
  export function personalActivityStmt(db: Db, row: PersonalActivityInsert): BatchItem<'sqlite'>;
  /** Upsert on (user_id, batch_ref): adds count and totals and appends preview up to 20; keeps the first created_at. */
  export function personalBatchActivityStmt(db: Db, row: PersonalActivityInsert & { batchRef: string; details: { batch: BatchSnapshot } }): BatchItem<'sqlite'>;
  ```
  The upsert merge is done in SQL with `json_set` / `json_extract`, or by reading the existing row first in the caller. Either is fine, but it must stay in one batch with the write.

- [ ] **Step 1: Write the failing tests:**
  - `creates personal_activity with its index`: query `sqlite_master` for the table, `personal_activity_user_created_idx` and `personal_activity_batch_uq`.
  - `personalActivityStmt writes one row`: run it through `env.DB`. Assert the columns and that `details_json` parses back to the input.
  - `personalBatchActivityStmt merges a second call with the same batch_ref`: count 2 + 3 → 5, totals summed per currency, preview concatenated and capped at 20, `created_at` unchanged.
  - `account purge removes personal_activity rows`: follow the existing pattern in `account-delete.test.ts`.
- [ ] **Step 2: Run** `npm run test -w @cc/api -- test/schema-personal-activity.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration (match `0053`'s style: `CREATE TABLE IF NOT EXISTS`, `--> statement-breakpoint` between statements), the schema, the helpers and the purge entry. Check how the test pool applies migrations (`apps/api` vitest config) and register 0055 the same way 0053 is.
- [ ] **Step 4: Run** the test, then `npx wrangler d1 migrations apply DB --local` in `apps/api` (or the repo's documented local-apply command). Expected: PASS, and the migration applies cleanly.
- [ ] **Step 5: Commit** `feat(activity): personal_activity table and write helpers`.

### Task 3: Log single-entry writes from the entry page

**Files:**
- Create: `apps/api/src/personal/activityLog.ts`
- Modify: `apps/api/src/personal/entryWrite.ts` (`EntryWriteOptions`, `prepareEntryWrite`)
- Modify: `apps/api/src/personal/entryDelete.ts` (`DeleteTransactionOptions`, `prepareTransactionDelete`)
- Modify: `apps/api/src/personal/entries.ts` (POST `:343`, PATCH `:374`, DELETE `:942`, restore `:1047`)
- Test: `apps/api/test/personal-activity-entries.test.ts`

**Interfaces:**
- Consumes: `personalActivityStmt` (Task 2), `entryChanges` / `EntrySnapshot` (Task 1).
- Produces:
  ```ts
  // activityLog.ts
  /** One query for wallet, category and asset names (tags come from the entry view). */
  export async function snapshotEntries(db: Db, userId: string, views: EntryView[]): Promise<Map<string, EntrySnapshot>>; // keyed by the first leg's id; a transfer's two legs → one snapshot
  export interface ActivityLogOption { origin: PersonalActivityOrigin; device: string | null; action?: 'entry_added' | 'entry_auto_added' }
  ```
  - `EntryWriteOptions.activity?: ActivityLogOption | false`. Default (undefined) = log as `entry_added` with origin from `source` (`manual`→`manual`, `capture`→`inbox`, `recurring`→`recurring`, `allocation`→`allocation`, `import_sheet`→`import`). `false` = the caller logs (batch callers).
  - `DeleteTransactionOptions.activity?: ActivityLogOption | false`, same rule, action `entry_deleted`, snapshot from the deleted rows.
  - The device id comes from the same place group writes read `actor_device` (see `commitTripWrite` callers / `ActivityInput` in `libs/api/db/src/commit.ts`).

- [ ] **Step 1: Write the failing tests** (seed with `memberSid` + `switchOn` + `addWallet`, as in `personal-entries.test.ts`). Each reads `personal_activity` for the user:
  - `adding an entry logs entry_added with a snapshot`: action, origin `manual`, `transaction_id`, `details.entry` matching `{ amount: 55000, walletName: 'Tiền mặt', note: 'Cà phê' }`.
  - `editing amount and wallet logs entry_edited with both changes`: `details.changes` equals the two changes, and `details.entry` is the after-snapshot.
  - `an edit with no visible change logs nothing`: PATCH with the same body. Rows stay at 1.
  - `a transfer logs one row with both wallets`: one row, `walletName` and `counterpartWalletName` both set. Editing it logs one `entry_edited`.
  - `deleting logs entry_deleted with the snapshot`: `details.entry.amount` is kept after the row is gone.
  - `restoring logs entry_restored`.
  - `a failed write logs nothing`: an oversell / invalid wallet returns 4xx and leaves 0 rows.
  - `another user's log is separate`: user B's rows are untouched.
- [ ] **Step 2: Run** `npm run test -w @cc/api -- test/personal-activity-entries.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Build the before-snapshot from the row that PATCH and DELETE already load (`target` / `outRow` + `inRow`), and the after-snapshot from the returned `EntryView`s. Append the log item to the same `items` list. Skip it when `entryChanges` is empty.
- [ ] **Step 4: Run** the new test plus the existing `personal-entries*.test.ts`, `personal-entry-*.test.ts`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(activity): log entry adds, edits, deletes and restores`.

### Task 4: Batch writers (import, inbox, planned confirm, allocation)

**Files:**
- Modify: `apps/api/src/personal/imports.ts` (`/imports/:id/rows` `:1430`, `/assign` `:1865`)
- Modify: `apps/api/src/personal/importUndo.ts` and the route `imports.ts:2105`
- Modify: `apps/api/src/personal/inbox.ts` (`confirm-batch` `:1653`, `:id/resolve` `:3022`, the match update `:3450`)
- Modify: `apps/api/src/personal/planned.ts` (`/planned/:id/confirm` `:249`)
- Modify: `apps/api/src/personal/allocationRun.ts` (`accept` `:1244`, `confirm-batch` `:1546`)
- Test: `apps/api/test/personal-activity-batches.test.ts`

**Interfaces:**
- Consumes: `personalBatchActivityStmt`, `personalActivityStmt` (Task 2), `snapshotEntries`, `EntryWriteOptions.activity` (Task 3).
- Rules (from the spec):
  - import rows: `batch_added`, origin `import`, `batch_ref = 'import:' + importId`, label = the import's file name. Repeated `/rows` calls merge into one row.
  - `/assign` logs nothing.
  - import undo: one `batch_undone`, `batch_ref = 'import:' + importId` (a plain insert: the unique index covers only `batch_added`), count = entries removed.
  - inbox `confirm-batch`: N > 1 → `batch_added` origin `inbox`, `batch_ref = 'inbox:' + requestId` (or a fresh id). N = 1 → `entry_added`.
  - inbox resolve as a match to an existing entry: `entry_edited` origin `inbox` with its changes.
  - `planned/:id/confirm`: `entry_added`. Origin `recurring` for a rule check-in, `loan` for a loan expense, `inbox` for a capture item.
  - allocation `accept` / `confirm-batch`: one `batch_added` origin `allocation` (`entry_added` when it writes one entry).

- [ ] **Step 1: Write the failing tests**, reusing seed patterns from `personal-import-send.test.ts`, `personal-import-undo.test.ts`, `personal-import-assign.test.ts`, `personal-inbox.test.ts`, `personal-inbox-resolve.test.ts`, `personal-planned.test.ts` and the allocation tests:
  - `an import sent in two parts logs one batch row`: count = total rows, totals per currency, preview ≤ 20, label = the file name.
  - `assigning import rows logs nothing more`.
  - `undoing an import logs one batch_undone`.
  - `confirming several inbox items logs one batch row; confirming one logs entry_added origin inbox`.
  - `matching a capture to an existing entry logs entry_edited with its changes`.
  - `confirming a recurring check-in logs entry_added origin recurring`.
  - `an allocation run logs one batch row`.
- [ ] **Step 2: Run** `npm run test -w @cc/api -- test/personal-activity-batches.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Batch callers pass `activity: false` to the shared helpers and add one batch statement to the same batch.
- [ ] **Step 4: Run** the new test plus the existing `personal-import-*`, `personal-inbox*`, `personal-planned*`, `capture-*`, `alloc*` tests. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(activity): log imports, inbox, planned and allocation batches`.

### Task 5: Automatic posts, loans, deposits, wallet credit, and the silent paths

**Files:**
- Modify: `apps/api/src/personal/recurringJob.ts` / `recurringApply.ts` (`applyRule`)
- Modify: `apps/api/src/personal/contractLoanPayments.ts` (payments `:485`/`:693`, disbursements `:782`/`:882`)
- Modify: `apps/api/src/personal/termDeposits.ts` (`:358`, `:407`, `:479`, `:517`, wherever entries are written)
- Modify: `apps/api/src/personal/walletCredit.ts` (`credit-check/fix` `:155`)
- Test: `apps/api/test/personal-activity-auto.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Rules:
  - the scheduled recurring post → `entry_auto_added`, origin `recurring`, `device: null`
  - loans → origin `loan`, deposits → `deposit`, wallet-credit fix → `other`
  - an action writing several entries → one `batch_added` (`batch_ref` = a fresh id)
  - a removal of one entry → `entry_deleted` with its snapshot
  - one action removing several entries (for example deleting a loan payment with its fee entries) → **one** `entry_deleted` row with `transaction_id: null` and `details.batch` (count, totals, preview), shown as "Bạn đã xóa {count} mục" (Task 7 `deletedMany`)

- [ ] **Step 1: Write the failing tests:**
  - `the recurring job logs entry_auto_added without a device`: run `runRecurring` as in `personal-recurring-job.test.ts`.
  - `a loan payment logs origin loan`.
  - `opening a term deposit logs origin deposit`.
  - `the wallet credit fix logs origin other`.
  - `group share sync logs nothing`: drive a group expense that syncs into the Book (pattern in `personal-sync-helpers.test.ts` / group-link tests). Expect 0 personal_activity rows.
  - `deleting a category that moves entries logs nothing`.
  - `tagging entries into an event logs nothing`.
- [ ] **Step 2: Run** `npm run test -w @cc/api -- test/personal-activity-auto.test.ts`. Expected: FAIL (the first four; the silent ones may already pass, which is fine).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test plus the existing `personal-recurring-*`, loan, deposit and wallet-credit tests. Expected: all PASS. Then a writer-coverage check: `grep -rn "insert(personalTransactions)\|delete(personalTransactions)" apps/api/src`. Every hit is either covered by Tasks 3–5 or on the silent list. Note the result in the PR description.
- [ ] **Step 5: Commit** `feat(activity): log automatic posts, loans, deposits and credit fixes`.

### Task 6: `GET /api/me/activity` merge, filter and `exists`

**Files:**
- Modify: `apps/api/src/me/activity.ts`
- Test: `apps/api/test/my-activity-book.test.ts` (new; the existing `my-activity.test.ts` must keep passing unchanged)

**Interfaces:**
- Consumes: `personalActivity` (Task 2), `isPersonalAreaOn` (`@cc/api-auth/personal`), Task 1 item types.
- Produces: `GET /api/me/activity?filter=all|book|group|mine&before=<createdAt>~<id>` → `MyActivityPage` with `items: MyActivityItem[]`. An unknown `filter` → 422 `VALIDATION`. A missing filter = `all`.
- Algorithm (must be exactly this, for the tie-safety test):
  1. `bookOn = await isPersonalAreaOn(db, user.id)`. If `filter === 'book'` and not `bookOn`, return an empty page.
  2. Group query (skip when `filter === 'book'`): as today. Add `filter === 'mine'` → `activity.actor_user_id = me OR activity.actor_participant_id IN (my participant ids)`. Limit `PAGE_SIZE + 1`.
  3. Book query (skip when `filter === 'group'` or `!bookOn`): `user_id = me`, the same cursor condition `(created_at < c) OR (created_at = c AND id < cid)`, order `created_at desc, id desc`, limit `PAGE_SIZE + 1`.
  4. Merge both lists by `(createdAt desc, id desc)` and take the first `PAGE_SIZE`. `next` = the cursor of the last item taken if the merged total was more than `PAGE_SIZE`, else null.
  5. `exists`: one query `SELECT id FROM personal_transactions WHERE user_id = me AND id IN (page's transaction ids)`. Rows with no `transaction_id` → `exists: false`.

- [ ] **Step 1: Write the failing tests** (seed `personal_activity` rows directly, plus the trip/person/act helpers copied from `my-activity.test.ts`):
  - `mixes Book and group rows newest first`.
  - `filter=book returns only Book rows; filter=group only group rows`.
  - `filter=mine returns all Book rows plus group rows I did myself, including my quick ledger`.
  - `pages across both sources with equal timestamps without gaps or repeats`: 60 rows split across both tables, several sharing `created_at`. Walk pages via `next`. The ids collected equal the full set, in order, with no duplicates.
  - `marks rows of deleted entries as not existing`.
  - `ignores the Book part when the personal area is off`: rows exist, `switchOn(user, 0)`. `all` shows only group rows, `book` is empty.
  - `never returns another user's Book rows`.
  - `rejects an unknown filter with 422`.
- [ ] **Step 2: Run** `npm run test -w @cc/api -- test/my-activity-book.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test, `test/my-activity.test.ts` and `test/trip-activity-paging.test.ts`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(activity): merge Book activity into /me/activity with filters`.

### Task 7: Data hook, line text and copy (web)

**Files:**
- Modify: `libs/web/data-access/src/myActivity.ts`
- Modify: `libs/web/util/src/activityText.ts`
- Modify: `libs/web/i18n/src/vi.ts`, `libs/web/i18n/src/en.ts`
- Test: `libs/web/util/src/__tests__/activity-text-book.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function useMyActivity(opts?: { enabled?: boolean; filter?: ActivityFilter }): { /* same return as today */ };
  // queryKey ['me','activity', filter ?? 'all']; adds &filter= / ?filter= to the URL when not 'all'
  export function bookActivityLine(item: BookActivityItem, t: T): string;
  export function bookChangeLines(item: BookActivityItem, t: T): { label: string; from: string | null; to: string | null }[];
  export function bookActivityMeta(item: BookActivityItem, t: T, today: string): string; // "Sổ chi tiêu · {wallet} · {HH:mm}", plus "· ngày {d/M}" when entry.date ≠ the action's local day
  ```
- Copy (vi / en). Keys go under `activity.book.*`:

  | key | vi | en |
  |---|---|---|
  | `added` | `Bạn đã thêm {name} · {amount}` | `You added {name} · {amount}` |
  | `edited` | `Bạn đã sửa {name}` | `You edited {name}` |
  | `deleted` | `Bạn đã xóa {name} · {amount}` | `You deleted {name} · {amount}` |
  | `deletedMany` | `Bạn đã xóa {count} mục · {total}` | `You deleted {count} entries · {total}` |
  | `restored` | `Bạn đã khôi phục {name}` | `You restored {name}` |
  | `imported` | `Bạn đã nhập {count} mục · {total}` | `You imported {count} entries · {total}` |
  | `batchAdded` | `Bạn đã thêm {count} mục · {total}` | `You added {count} entries · {total}` |
  | `undone` | `Bạn đã hoàn tác nhập {count} mục` | `You undid an import of {count} entries` |
  | `auto` | `{name} · {amount}` | `{name} · {amount}` |
  | `autoTag` | `Tự động` | `Automatic` |
  | `deletedTag` | `Đã xóa` | `Deleted` |
  | `book` | `Sổ chi tiêu` | `Spending Book` |
  | `seeAll` | `Xem cả {count} mục trong Sổ` | `See all {count} in the Book` |
  | `emptyBook` | `Các thay đổi trong Sổ chi tiêu sẽ hiện ở đây từ hôm nay.` | `Changes in your Spending Book will show here from today.` |
  | `filter.all` / `.book` / `.group` / `.mine` | `Tất cả` / `Sổ chi tiêu` / `Nhóm` / `Của tôi` | `All` / `Book` / `Groups` / `Mine` |
  | `field.amount` … `field.quantity` | `Số tiền`, `Ví`, `Ví nhận`, `Danh mục`, `Ngày`, `Giờ`, `Ghi chú`, `Loại`, `Thẻ`, `Số lượng` | `Amount`, `Wallet`, `To wallet`, `Category`, `Date`, `Time`, `Note`, `Type`, `Tags`, `Quantity` |

  `{name}` = note, else category name, else the type word (existing `Khoản chi` / `Khoản thu` / transfer keys). `{total}` with several currencies = the totals joined with ` + `.

- [ ] **Step 1: Write the failing tests:** one per action key above (vi), plus `falls back to category then type when there is no note`, `adds the entry date when it differs from the action day` and `joins totals in several currencies`.
- [ ] **Step 2: Run** `npm run test -w @cc/web-util -- src/__tests__/activity-text-book.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test plus the existing `activity-text-*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(activity): Book activity lines, copy and filter in the data hook`.

### Task 8: Activity screen (chips, Book rows, expand, empty state)

**Files:**
- Modify: `libs/web/screens/src/screens/MyActivity.tsx` (split the row into `libs/web/screens/src/components/activity/BookActivityRow.tsx` and `ActivityFilterChips.tsx`)
- Test: `libs/web/screens/src/screens/__tests__/my-activity-book.test.tsx` (new; the existing `my-activity.test.tsx` keeps passing unchanged)

**Interfaces:**
- Consumes: `useMyActivity({ filter })`, the Task 7 text functions, `usePersonalArea()` (`@cc/web-data-access/hooks`), `isBookActivity`.
- UI rules (the spec's "Screen" section and the mockup):
  - **Chips:** shadcn `ToggleGroup` (`@cc/web-ui/components/ui/toggle-group`, already installed) as single choice. Classes `fsl-activity__filter`, items `data-testid="activity-filter-<all|book|group|mine>"`, `min-h-11`, horizontally scrollable. The value lives in the URL `?filter=` (`useSearchParams`). `all` removes the param. **Not rendered when `usePersonalArea()` is false.**
  - **Leading icon** (32px round, `Icon` lucide via `@cc/web-ui/components/Icon`): `book-open` for Book rows (`bg-secondary text-secondary-foreground`), `users` for group rows (`bg-avatar-1 text-avatar-1-fg`), `download` for imports, `repeat` for `entry_auto_added`. Deleted rows use `bg-muted text-muted-foreground`. Group rows gain the icon too, with no other change.
  - **Edit change lines:** class `fsl-activity__change`. Label in `text-muted-foreground`, old value in `<s>`, new value `font-semibold`, `tabular-nums`.
  - **Deleted row:** the line has `line-through text-muted-foreground`, a `Pill` "Đã xóa" (danger-soft). It is never a `Link`.
  - **Auto row:** a `Pill` "Tự động" (secondary).
  - **Links:** add / edit / restore / auto rows link to `/entries/:id` only when `exists`.
  - **Batch rows:** a chevron `Button` (ghost, icon, `aria-expanded`, `aria-label`) toggles an inline list (`fsl-activity__batch`) of `details.batch.preview` (up to 3 shown) and a "see all" link. It goes to `/inbox/import` for an import if that screen can open one import (check `ImportScreen`), otherwise `/transactions`.
  - **Empty state:** `filter=book` and no rows → `activity.book.emptyBook`. Otherwise the existing `activity.empty`.

- [ ] **Step 1: Write the failing tests** (`renderAt` + `mockApi`, as in `my-activity.test.tsx`):
  - `shows filter chips and refetches with the chosen filter`: click `activity-filter-book`. The request URL contains `filter=book` and the location has `?filter=book`.
  - `hides chips when the Book is off`.
  - `renders an edit row with its changes`: text `Số tiền`, old value inside `s`, new value present.
  - `a deleted row is not a link and shows Đã xóa`.
  - `an add row links to its entry only when it still exists`.
  - `a batch row expands to show its entries`.
  - `an automatic row shows Tự động`.
  - `shows the Book empty line under the Book filter`.
- [ ] **Step 2: Run** `npm run test -w @cc/web-screens -- src/screens/__tests__/my-activity-book.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new test, `my-activity.test.tsx` and `src/test/style-guard.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(activity): filter chips and Book rows on the Activity tab`.

### Task 9: End-to-end walkthrough and full verification

**Files:**
- Create: `e2e/activity-feed.spec.ts`
- Modify: `scripts/seed-local.mjs` (only if the tunnel seed needs a Book-on user with some activity for the owner's manual test)

- [ ] **Step 1: Write the e2e** (pattern from `e2e/personal-entry.spec.ts`): sign in with the Book on. Add "Cà phê" 55.000₫, edit it to 50.000₫ and another wallet, then delete it. Open `/activity` and expect three Book rows, newest first: deleted (no link, "Đã xóa"), edited (shows `55.000₫` struck and `50.000₫`), added. Tap the Sổ chi tiêu chip: the URL has `?filter=book` and the group rows are gone.
- [ ] **Step 2: Run** `npm run e2e -- e2e/activity-feed.spec.ts` (this builds web first). Expected: PASS.
- [ ] **Step 3: Full checks:** `npm test`, `npx nx run-many -t typecheck --skip-nx-cache`, `npm run lint`. Expected: all green. Report any failure with its output; don't paper over it.
- [ ] **Step 4: UI gate:** run the impeccable critique, then the audit, on the Activity screen, and fix the findings (owner rule: fix before hand-off).
- [ ] **Step 5: Hand-off:** apply migration 0055 `--local` in the main worktree, start the tunnel from the latest build per the owner's tunnel routine, browser-check `/activity`, and wait for the owner's manual test before any push or PR into `main`.
