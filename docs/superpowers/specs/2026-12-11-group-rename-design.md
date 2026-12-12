# Rename a group

Confirmed with the owner on 2026-12-11 (impeccable shape).

## Job

An admin fixes a group's name from Group settings, on a phone, in seconds: a typo, a trip that became "Đà Lạt 2026", or a sport group that moved venue. This is an Operate screen: quiet, familiar, no special treatment.

## Outcome

Everyone sees the new name the next time they load the group: header, groups list, Zalo link previews, leave and delete prompts. Activity records who renamed it and from what.

## UI (current design system, no new look)

- **Row:** a new first row in the Settings list, above People: **Group name**, the current name on the right (truncated with "…", `text-muted-foreground`), chevron. Built like the Colours row (`fsl-settings__row`, `min-h-[52px]`). Class `fsl-settings__name`.
- **Sheet:** the app's `Sheet` wrapper. Title, one `Input` at `text-base` filled with the current name, focused with the text selected, `maxLength={60}` (same as creating a group), `data-testid="group-name-input"`. Primary **Save** shows a spinner while saving; Enter saves.
- **Save greyed out** while the trimmed name is empty or unchanged, with no message. Leading and trailing spaces are trimmed; nothing else is cleaned up, so Vietnamese accents are kept as typed.
- **Success:** the sheet closes and the row shows the new name. No snackbar.
- **Errors:** `InlineError` inside the sheet; the typed text stays. A 403 (admin rights lost while the sheet is open) shows the same way.

## Who

- A new `rename_group` permission in `libs/shared/core/src/permissions.ts`: members who are admins (the same rule as `set_theme`, kept separate so the two can split later).
- No row for members, guests, viewers, archived groups, or `direct` ledgers.

## API

- `PATCH /trips/:id` accepts `name` (only together with nothing else, like `theme`).
- The server checks: 1–60 characters after trimming, `rename_group`, and that the group can still be changed (`assertWritable`). It rejects `direct` ledgers.
- It writes a `group_renamed` Activity entry with details `{ from, to }`. No push notification.
- Activity copy (en and vi): "An renamed the group: Đà Lạt → Đà Lạt 2026".

## Out of scope

Renaming from the group header, push notifications, Zalo Mini App specifics (the screens library is shared, so the Mini App gets it on its next redeploy), and link changes (share and join links stay the same).

## Tests

- API: permission check (admin vs member, guest, viewer), archived group, `direct` ledger, length limits (0, 60, 61 characters after trimming), the Activity entry and its `{ from, to }`.
- UI: the row shows only for admins; Save stays greyed out when the name is empty or unchanged; saving updates the row.
