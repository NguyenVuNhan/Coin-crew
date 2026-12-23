# B4 "One activity feed": design

**Status:** draft for the owner's approval (2026-12-23). Branch: `feat/b4-activity-feed`.
**Mockup:** https://claude.ai/artifact/TDKao7zFZ4GKrTyxxwBTMA (owner: "Looks right").
**Feature map:** bridge B4 in the feature-map whiteboard (bridges table): "Activity tab + Entries. Activity shows group changes only. Add personal entries, with a filter." Effort there: M. This design is closer to **M–L**, because every place that writes Book entries must also write the log (see "Writers to cover").

## Intent

The Activity tab (`/activity`, `MyActivity.tsx`) becomes **one quick place to review my recent actions**, across groups and the Sổ chi tiêu (the Book). The owner uses it to check "what did I just do": catch a wrong amount, a double entry, a wrong wallet, or confirm something got logged.

Today it lists only group changes (the `activity` table: every group I'm an active member of, plus my Quick ledger). The Book has no change log at all: `personal_transactions` keeps only `created_at` / `updated_at`, and deletions survive only as sync tombstones (`personal_sync_deletions`) with no content.

## Decisions the owner made

1. **Purpose:** a quick place to review all my recent actions.
2. **Friends' group changes stay** in the feed. A filter narrows it.
3. **Book adds, edits and deletes all show.** This needs a new log, and it fills from the day it ships.
4. **An edit line shows what changed** (old → new per field), not just "edited".
5. **Bulk and automatic Book additions:**
   - a spreadsheet import is **one line** ("Bạn đã nhập 120 mục"), and you can expand it to see its entries
   - a recurring rule's automatic post is **its own line, marked "Tự động"**
   - group shares that sync into the Book **don't show separately**, because the group change is already in the feed
6. **Row behaviour:** tapping an add or edit row opens that Book entry. A delete row shows what the entry was (crossed out, "Đã xóa"), can't be opened, and offers **no restore**.
7. The mockup as drawn is right (filter chips, row shapes, icons, Tự động / Đã xóa tags).
8. **No backfill:** the Book part of the feed starts on ship day.

## Goals

- One reverse-chronological feed (by when the action happened, not the entry's date) mixing group activity and Book activity.
- Filter chips: **Tất cả · Sổ chi tiêu · Nhóm · Của tôi**.
- Book lines for add, edit (with the field changes), delete (with a snapshot), restore (undoing a delete), import, import undo, and automatic recurring posts.
- Works the same on web, the home-screen app and the Zalo Mini App (no platform-specific behaviour).

## Non-goals

- No restore or undo from the feed. The existing undo snackbars and import undo stay where they are.
- No history for Book changes made before ship day (see "Before ship day").
- No change to group activity lines, who can see them, or the group's own `/t/:id/activity` page.
- No activity for edits to things other than entries: wallets, categories, tags, assets, budgets, rules, plans, loans and deposits themselves. Only the **entries** those actions create, change or delete count, under the rules in "Writers to cover".
- No notifications, badges or "unread" state.

## Anti-goals (a failure even if it works)

- **Anyone but me seeing my Book activity.** The personal log is read only by its owner, never joined to a group, never in a share card or group view.
- **Reads blowing the D1 free-plan budget.** A feed page must stay a small fixed number of queries, as today (the current endpoint does at most 1 + 3 + 1).
- **An import or batch flooding the feed** with hundreds of lines.
- **A Book change that succeeds while its log line fails, or the other way round.** The log row is written in the same D1 batch as the change.
- Jargon in the copy ("audit log", "diff", "sync").

## Approaches considered

**A. A new personal activity table, merged server-side into `/me/activity` (recommended, chosen).**
New table `personal_activity`, one row per user action, written in the same D1 batch as the entry change. `GET /me/activity` reads both sources newest-first, merges them under one cursor, and takes a filter.
- For: personal data stays in personal tables, and the owner-only read is simple. Paging and filtering stay on the server, so "Load more" stays correct. The page cost is fixed: two page queries plus the name lookups.
- Against: every Book writer must call the log helper (the main effort). The cursor gets a bit more involved.

**B. Put Book actions into the existing `activity` table** under the user's Quick-ledger trip.
- For: one query, and paging is unchanged.
- Against: `activity` is trip-scoped and read by group pages and members. Personal entries aren't tied to any trip, and a mistake leaks private money. Rejected on the first anti-goal.

**C. No log: derive the feed from `personal_transactions.created_at` / `updated_at` plus sync tombstones.**
- For: no new writes and no migration of writers.
- Against: it can't show what changed or keep several edits, and it loses a deleted entry's content. Fails decisions 3 and 4. Rejected.

## The design

### Data: `personal_activity` (hand-written migration `0054_personal_activity.sql`)

One row per **user action**, not per entry. Suggested columns (the builder may adjust names):

| column | meaning |
|---|---|
| `id` | text PK |
| `user_id` | owner. FK → `users.id` `ON DELETE CASCADE`, so account deletion (0051 `delete_after`) removes it |
| `action` | `entry_added` · `entry_edited` · `entry_deleted` · `entry_restored` · `batch_added` · `batch_undone` · `entry_auto_added` |
| `origin` | where it came from: `manual`, `inbox` (a captured payment confirmed), `import`, `recurring`, `allocation`, `loan`, `deposit`, `other` |
| `transaction_id` | the entry (single-entry actions). Null for batches |
| `batch_ref` | import id or another batch key (batch actions) |
| `details_json` | snapshot and changes (below) |
| `actor_device` | device id, as group activity does (shown as "thiết bị abc123") |
| `created_at` | ISO time of the action |

Index `(user_id, created_at, id)` for the page query.

**`details_json` holds a snapshot taken at the time**, so a line still reads correctly after the entry, wallet or category is renamed or deleted:
- single entry: `type`, `amount`, `currency`, `note`, `date`, wallet name, category name, and for a transfer the other wallet's name
- `entry_edited` adds `changes: [{ field, from, to }]` over the fields people actually see: amount (with currency), wallet, other wallet (transfer), category, date, time, note, type (Chi/Thu/transfer), tags (names), asset quantity. Fields that didn't change are left out. An edit that changes none of these writes no row.
- batch: `count`, total per currency, and up to the first 20 entry ids with their note and amount (for the expand preview), plus a label (the import's file name, if known)

Write helper in `@cc/api-db` (for example `personalActivityStmt(db, row)`) that returns a statement for the caller's existing D1 batch. **Where it's called is the builder's call, with a lean:** the shared helpers (`entryWrite.ts`, `entryDelete.ts`) already hold the before and after views. So the lean is an option on them that builds the log statement, on by default for single-entry routes. Batch callers turn it off and write one batch row instead. Diffing helper (old view → new view → `changes`) lives next to it or in `@cc/core` if the web needs the field list too.

### Writers to cover

Every path that creates, edits or deletes an entry because the person acted, or because a recurring rule fired, must add the log statement to its batch. Known writers to check (from `apps/api/src/personal/`; the builder confirms the full list with a grep for writes to `personalTransactions`):

| writer | logs as |
|---|---|
| `entries.ts` POST / PATCH / DELETE `/me/personal/transactions` (via `entryWrite.ts`, `entryDelete.ts`) | added / edited / deleted, origin `manual` |
| `entries.ts` POST `/transactions/restore` | `entry_restored` |
| `inbox.ts` resolve / confirm (single) | `entry_added`, origin `inbox` |
| `inbox.ts` confirm-batch | one `batch_added`, origin `inbox` (if it confirms one item, a plain `entry_added`) |
| `imports.ts` (import rows / assign) | one `batch_added` per import, origin `import`. If an import is written in several requests, they add to the same line (keyed by import id) rather than making several. `/assign` edits to that import's entries fold silently into its line, with no edit lines |
| `importUndo.ts` | one `batch_undone` ("Bạn đã hoàn tác nhập 120 mục"). Not 120 delete lines |
| `recurringJob.ts` / `recurringApply.ts` (scheduled) | `entry_auto_added`, origin `recurring`, no device |
| a rule applied by hand now (if such a path exists) | `entry_added`, origin `recurring` |
| `allocationRun.ts` accept / confirm-batch | one `batch_added` (or `entry_added` for one), origin `allocation` |
| `contractLoanPayments.ts`, `termDeposits.ts`, `walletCredit.ts` (fix) | `entry_added` / `entry_deleted` for the entries they create or remove, origin `loan` / `deposit` / `other`. If one action writes several entries, one `batch_added` |
| `planned.ts` POST `/planned/:id/confirm` (confirming a recurring check-in or a loan expense) | `entry_added`, origin `recurring` / `loan`. You confirmed it, so no Tự động tag |
| `inbox.ts`: matching a captured payment to an **existing** entry (rewrites its time, note and wallet) | `entry_edited`, origin `inbox`, with its changes |
| editing or deleting a group-synced entry from the Book | logged like any manual edit or delete, because you did it. Only the sync itself is silent |

**Not logged:**
- group-share sync into the Book (`groupLinks.ts`, `personalSync`)
- side-effect rewrites of many entries caused by editing something else, such as deleting a category, merging or deleting a wallet or asset, or tagging entries into an event (`categories.ts`, `assets.ts`, `events.ts`)

The rule: **one log row per action the person took**. Several entries from one action make one batch line.

### API: `GET /me/activity?filter=all|book|group|mine&before=<cursor>`

- Group part: as today, unchanged rules (active participant; my own Quick ledger only).
- Book part: `personal_activity` where `user_id = me`. **Only queried when the Book is on** for this user (`requirePersonal`'s check). Otherwise the endpoint behaves exactly as today.
- Filters:
  - `all`: both sources
  - `book`: Book part only
  - `group`: group part only
  - `mine`: the Book part (all of it, automatic posts included) plus group rows where I'm the actor (`actor_user_id = me`, or the actor participant is linked to me)
  - The **Quick ledger** (`kind: 'direct'`) stays in the group part, as today. It shows under Tất cả and Nhóm, and under Của tôi when I'm the actor. It keeps the people icon and its Quick-ledger meta label.
- Merge: fetch up to `PAGE_SIZE + 1` from each source after the cursor, merge by `(created_at desc, id desc)`, and return the first `PAGE_SIZE`. The cursor stays `createdAt~id`, applied to both sources (ids are unique across both because both are random ids). Queries per page: 2 page queries + the existing name lookups (Book rows need none, since names are in the snapshot).
- Item shape: extend `MyActivityItem` in `libs/shared/core/src/api-types.ts` with `kind: 'book'` (alongside `'group' | 'direct'`) and fields for Book rows: `action`, `origin`, `transactionId`, `details`, and `exists` (whether the entry still exists, for single-entry rows, so the screen knows whether to link). `exists` must not cost a query per row: one `IN (...)` lookup per page over the page's transaction ids is fine.

### Screen: `MyActivity.tsx` (see the mockup)

- **Filter chips** under the title: Tất cả · Sổ chi tiêu · Nhóm · Của tôi, single choice, default Tất cả. Kept in the URL (`?filter=book`) so Back and reload keep it. **Hidden when the Book is off.** Chips are ≥44px tall in tap area, horizontally scrollable at 375px.
- **Rows** keep today's grouped-by-day list. New:
  - a 32px round leading icon: book for Book rows, people for group rows, download for import, repeat for automatic
  - Book line copy (Vietnamese first, English second):
    - add: "Bạn đã thêm {note} · {amount}"
    - edit: "Bạn đã sửa {note}", with one line per change underneath ("Số tiền: ~~55.000₫~~ → 50.000₫")
    - delete: "Bạn đã xóa {note} · {amount}", crossed out, "Đã xóa" tag
    - restore: "Bạn đã khôi phục {note}"
    - batch: "Bạn đã nhập 120 mục · {total}" for an import, and an equivalent for an inbox or allocation batch
    - undo: "Bạn đã hoàn tác nhập 120 mục"
    - automatic: "{note} · {amount}", "Tự động" tag
  - When there's no note, use the category name; failing that, the type ("Khoản chi").
  - Meta line: "Sổ chi tiêu · {wallet} · {time}", or the entry's own date when it differs from the action's day (for example "ngày 21/12").
- **Taps:**
  - add, edit, restore and automatic rows link to `/entries/:id` when `exists`. Otherwise not a link.
  - delete rows are never links.
  - a batch row has an expand button (chevron) that opens an inline preview of its first few entries (from the snapshot, no extra request) and a link to see them all. The link goes to the import's own screen if one exists, otherwise `/transactions`.
  - group rows behave as today.
- Money in `tabular-nums`, foreign currency via the existing money formatting. Copy in `@cc/web-i18n` with new Vietnamese lines marked `// REVIEW`. Keep the existing `fsl-activity__*` classes and `activity-load-more` test id. New elements get `fsl-activity__filter`, `fsl-activity__change` and similar.
- The empty state per filter reuses "Chưa có hoạt động nào."

### Before ship day

**Owner decision (2026-12-23): start on ship day, no backfill.** The log starts empty, so Book lines appear only for actions after the release. Under the Sổ chi tiêu chip, when the Book part has no rows yet, the empty state says so plainly: "Các thay đổi trong Sổ chi tiêu sẽ hiện ở đây từ hôm nay." (draft, `// REVIEW`). It is not a generic "no activity".

### Where code goes (CLAUDE.md)

| piece | where |
|---|---|
| migration, schema, log and diff helpers | `@cc/api-db` (`libs/api/db`) |
| route change | `apps/api/src/me/activity.ts` |
| writer changes | `apps/api/src/personal/*` |
| types | `@cc/core` |
| hook (add `filter`) | `@cc/web-data-access/myActivity` |
| line text | `@cc/web-util/activityText` |
| copy | `@cc/web-i18n` |
| screen | `@cc/web-screens` |
| chips | a shadcn component looked up with the shadcn MCP (for example a toggle group), or the existing filter-chip pattern if one is already in use, via the app wrappers |

Migrations are hand-written SQL and applied `--local` for the tunnel.

## Testing

- API:
  - each writer in the table logs exactly one row, with the right action, origin and snapshot
  - an edit with no visible change logs nothing
  - the log and the change are in one batch (a failed write leaves neither)
  - side-effect rewrites and group sync log nothing
  - `/me/activity` merges and pages correctly across both sources with ties on `created_at`
  - each filter returns the right rows
  - another user's Book rows never appear
  - the Book being off means no personal query
- Web:
  - chips filter and persist in the URL
  - the edit row renders its changes
  - a delete row is not a link
  - the batch expand works
  - chips are hidden when the Book is off
- e2e walkthrough on the built app (add → edit → delete an entry, then check the feed).

## Left to the builder

- Exact column names, the diff helper's home, and the chip component, within the rules above.
- How imports written across several requests merge into one line (update the existing row, or write it at the final step).
- Which import screen, if any, the batch "see all" link opens.

## Calls I made (owner, please check)

1. **"Của tôi"** = every Book line (automatic posts included) + group lines I did myself.
2. **The leading icon** per row, to tell Book from group rows.
3. **Chips hidden when the Book is off.** The tab is then exactly as today.
4. **Restore and import undo get their own lines** (not covered in the chat, but they are actions you'd want to review).
5. **Captured payments confirmed from the inbox** show as your adds (single) or one batch line (batch confirm). Allocation runs and multi-entry loan or deposit actions also show as one batch line.
6. **Side-effect rewrites are not logged** (category or wallet deletion, event tagging).
7. **No pruning** of the log in v1. Rows go when the account is deleted.
8. Feed order is by **when you did it**. The entry's own date shows in the meta line when it differs.
9. **Quick ledger** rows count as group rows for the chips.
10. **More writers** (from the reviewer): confirming a planned check-in or loan expense logs an add. Matching a captured payment to an existing entry logs an edit with its changes. Import `/assign` folds into the import's line. Editing a group-synced entry from the Book logs like a manual edit.

## Open questions for the owner

None. Backfill was settled: start on ship day.
