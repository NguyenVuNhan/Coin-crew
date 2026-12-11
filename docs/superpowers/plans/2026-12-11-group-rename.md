# Rename a group: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins rename a group from Group settings; the change is logged in Activity.

**Architecture:** A new `rename_group` permission and `group_renamed` activity action in `@cc/core`. `PATCH /api/trips/:id` accepts `name` alone and writes through `commitTripWrite`. The web side adds `activityLine` copy, a `useRenameGroup` mutation in `@cc/web-data-access`, and a Settings row that opens a `RenameGroupSheet`.

**Tech Stack:** Hono on Workers + D1 (drizzle), React + React Query, Vitest, Tailwind v4 / shadcn wrappers.

**Spec:** `docs/superpowers/specs/2026-12-11-group-rename-design.md`

## Global Constraints

- Name: trimmed, 1–60 characters; the same rule and error (`validationError('groupNameLength', …)`) as `POST /api/trips` (`apps/api/src/trips/routes.ts:94-96`).
- Only for admins (the same rule as `set_theme`) of groups that are not archived and not `preset === 'direct'`.
- Activity action `group_renamed`, details `{ from: string, to: string }`. No push notification.
- en: `'{actor} renamed the group: {from} → {to}'`; vi: `'{actor} đã đổi tên nhóm: {from} → {to}'`. Fallback `activity.action.group_renamed`: en `'renamed the group'`, vi `'đã đổi tên nhóm'`.
- No commits unless the owner asks. Existing tests are never edited or deleted.

## Review Focus

1. A name with only spaces → 422 `groupNameLength` (not an empty group name). Test in Task 1.
2. `"  " + 60 chars + " "` → accepted and stored trimmed; a name that is 61 characters after trimming → 422. Test in Task 1.
3. A name with a newline or tab pasted in → 422 (the header shows names on a single line). Test in Task 1.
4. Saving the same name (after trimming) → 204, nothing written, no Activity entry, no version bump. Test in Task 1.
5. A rename sent together with `theme` or another field → 422, like `theme` today. Test in Task 1.

---

### Task 1: Permission, action type, and `PATCH name` (Orca worker, routine)

**Files:**
- Modify: `libs/shared/core/src/permissions.ts` (the `Action` union, line 8; add `case 'rename_group':` beside `case 'set_theme':`, line 73)
- Modify: `libs/shared/core/src/api-types.ts` (add `| 'group_renamed'` to the activity action union after `'multi_currency_changed'`, ~line 133)
- Modify: `apps/api/src/trips/routes.ts` (the `PATCH /trips/:id` handler, lines 648-741)
- Test (new): `libs/shared/core/test/rename-group.test.ts`, `apps/api/test/group-rename.test.ts`

**Interfaces:**
- Produces: `Action` includes `'rename_group'`; the activity action type includes `'group_renamed'`; `PATCH /api/trips/:id` with body `{ name: string }` → 204; activity details `{ from, to }`.

- [ ] **Step 1: Write the failing tests.** Copy the `member` / `guest` / `viewer` fixtures from `libs/shared/core/test/themes.test.ts`. Test `can(…, 'rename_group')`: admin true, organiser true, plain member false, guest false, viewer false.
  In `apps/api/test/group-rename.test.ts`, copy the setup of `describe('PATCH /api/trips/:id theme')` in `apps/api/test/themes.test.ts` (`seedTrip`, `memberSid`, `linkMember`, `makeAdmin`, `archive`, `guestHeaders`, a local `sql` helper as in `attendance-direct.test.ts:11`). Tests:
  - `an admin renames the group and Activity records from and to`: `patchTrip(an, { name: '  Đà Lạt 2026 ' })` after `makeAdmin(PID.A, true)` → 204; `view(minh).trip.name === 'Đà Lạt 2026'`; `acts[0]` matches `{ action: 'group_renamed', details: { from: <seeded name>, to: 'Đà Lạt 2026' } }`.
  - `the same name is a no-op`: patch with the current name plus spaces → 204; `trip.version` unchanged; `acts[0].action !== 'group_renamed'`.
  - `a plain member gets 403`, `a guest gets 403`.
  - `archived groups refuse a rename`: 409, `error.code === 'TRIP_ARCHIVED'`.
  - `a direct ledger refuses a rename`: `UPDATE trips SET preset = 'direct'` → 422.
  - `invalid names are 422`: for `['', '   ', 'a'.repeat(61), 'Đà\nLạt', 'Đà\tLạt', 3, null]` → 422.
  - `60 characters after trimming is accepted`: `'  ' + 'a'.repeat(60) + ' '` → 204, stored name length 60.
  - `name with another field is 422`: `{ name: 'X', theme: 'sky' }` and `{ name: 'X', fewestTransfers: true }` → 422.

- [ ] **Step 2: Run and see them fail.** `npx nx test @cc/core -- rename-group` and `npx nx test @cc/api -- group-rename`. Expected: FAIL (unknown action / 422 for `name`).

- [ ] **Step 3: Implement.**
  - Permissions: add `'rename_group'` to `Action` and to the `isMember && isAdmin` case group.
  - Route: add `name?: unknown` to the parsed body and `hasName`. `name` must be sent alone (like `theme`); if it isn't a string → 422 `'Invalid request'`. Trim it; if the trimmed name is outside 1–60 characters or matches `/[\u0000-\u001f\u007f]/` → `validationError('groupNameLength', 'Invalid request')`. If `actor.trip.preset === 'direct'` → `ApiError('VALIDATION', 422, 'Only groups have a name to change.')`. Then `ensure(actor, 'rename_group')`. Run these checks after `assertWritable` (already first), so archived groups still answer 409.
  - If the trimmed name equals `actor.trip.name`, return 204 before writing.
  - Otherwise `patchSet.name = trimmed`, action `'group_renamed'`, details `{ from: actor.trip.name, to: trimmed }`; put it first in the existing `action` ternary.

- [ ] **Step 4: Run both test files plus `apps/api/test/themes.test.ts`.** Expected: PASS. Then `npm run typecheck`: PASS.

### Task 2: Activity line copy (Orca worker, routine; same worker as Task 1)

**Files:**
- Modify: `libs/web/util/src/activityText.ts` (a new `case` in `specific()`, beside `multi_currency_changed`, ~line 145)
- Modify: `libs/web/i18n/src/en.ts`, `libs/web/i18n/src/vi.ts` (next to `activity.multiCurrencyEnabled`, ~line 2663)
- Test (new): `libs/web/util/src/__tests__/activity-text-rename.test.ts`

**Interfaces:**
- Consumes: `group_renamed` + `{ from, to }` from Task 1.
- Produces: message keys `activity.groupRenamed`, `activity.action.group_renamed`.

- [ ] **Step 1: Write the failing test** (reuse the `item` helper from `activity-text-fx.test.ts`):
  - `activityLine(item('group_renamed', { from: 'Đà Lạt', to: 'Đà Lạt 2026' }), undefined, t)` equals `t('activity.groupRenamed', { actor: 'Chi', from: 'Đà Lạt', to: 'Đà Lạt 2026' })` and contains `'Đà Lạt → Đà Lạt 2026'`.
  - With `{}` details it falls back to `t('activity.line', { actor: 'Chi', action: t('activity.action.group_renamed') })`.
- [ ] **Step 2: Run it** with `npx nx test @cc/web-util -- activity-text-rename`. Expected: FAIL.
- [ ] **Step 3: Implement.** `case 'group_renamed'`: return null unless `d.from` and `d.to` are both strings; otherwise use `t('activity.groupRenamed', { actor, from, to })`. Add the four strings from Global Constraints (`vi` is typed `Record<MessageKey, string>`, so both files are required).
- [ ] **Step 4: Run it again**, plus `npm run typecheck`. Expected: PASS.

### Task 3: Settings row, sheet and mutation (planner, UI judgment)

**Files:**
- Create: `libs/web/data-access/src/groupName.ts`
- Create: `libs/web/screens/src/components/RenameGroupSheet.tsx`
- Modify: `libs/web/screens/src/screens/Settings.tsx` (a new first `<li>` in `fsl-settings__list`, ~line 131)
- Modify: `libs/web/i18n/src/en.ts`, `vi.ts` (`settings.groupName`, `settings.groupNameSave`)
- Test (new): `libs/web/screens/src/screens/__tests__/settings-rename-row.test.tsx`

**Interfaces:**
- Consumes: `can(actor, 'rename_group')`, `PATCH { name }`.
- Produces: `useRenameGroup(tripId: string)`, a `useMutation<unknown, ApiClientError, string>` that writes the trimmed name into the `['trip', tripId]` cache when the save succeeds and invalidates `['trip', tripId]`, `['trips']` (group lists) and `['me', 'trips']`.

- [ ] **Step 1: Write the failing UI tests** (pattern from `settings-colours-row.test.tsx`):
  - An admin sees the `button` named `/Group name/`, with class `fsl-settings__name`, showing `trip.name`; it is the first row of the list.
  - A plain member sees no such row; an archived group or `preset: 'direct'` shows no row.
  - Opening the row: `getByTestId('group-name-input')` holds the current name; Save is disabled; after typing `'   '` it is still disabled; after typing `'Đà Lạt 2026'` Save is enabled; submitting sends `PATCH /api/trips/t-1` with `{ name: 'Đà Lạt 2026' }` and the sheet closes.
  - When `PATCH` fails with 403, the sheet stays open, shows `InlineError`, and keeps the typed text.
- [ ] **Step 2: Run** `npx nx test @cc/web-screens -- settings-rename-row`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, the sheet (`Sheet` with `autoFocusField`, selecting all text on focus, `Input` `maxLength={60}` `text-base`, a `<form>` so Enter submits, a primary `Button` with `loading`, `InlineError`), and the row (copy the Colours row classes; the value is `truncate text-muted-foreground font-normal`; the label is `shrink-0`). Run the impeccable critique, then the audit, on the result (owner rule).
- [ ] **Step 4: Run** the new test, every existing `settings-*.test.tsx`, `style-guard.test.ts`, then `npm test`, `npm run typecheck -- --skip-nx-cache`, `npm run lint`. Expected: all PASS.
