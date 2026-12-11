# Rename a group: manual checklist

Uses the groups from `npm run seed:local` (`<o>` = your 8-char owner tag, see `seed-cheat-sheet.md`). You are an admin of every seeded group, so no extra seed is needed. Spec: `docs/superpowers/specs/2026-12-11-group-rename-design.md`.

## 1. Rename (admin, phone width)

- [ ] Open **Đà Lạt (seed)** (`/t/seed-<o>-dalat`) → gear → **Cài đặt**. The first row reads **Tên nhóm**, with `Đà Lạt (seed)` on the right and a chevron.
- [ ] Tap it. A sheet opens with the name selected and the keyboard up; **Lưu** is greyed out.
- [ ] Tap inside the text once to place the cursor: the name stays (it is selected only on opening).
- [ ] Clear the field, or type only spaces: **Lưu** stays greyed out.
- [ ] Type `Đà Lạt 2026` and press Enter (or tap **Lưu**). The sheet closes and the row shows `Đà Lạt 2026`.
- [ ] Back on the group: the header shows `Đà Lạt 2026`. **Nhóm** (groups list) shows it too.
- [ ] **Hoạt động** shows `<you> đã đổi tên nhóm: Đà Lạt (seed) → Đà Lạt 2026`.

## 2. Edges

- [ ] Type a long name: from 50 characters a `50/60` counter appears under the field; typing stops at 60.
- [ ] Open the sheet and save the same name (add a space at the end): **Lưu** stays greyed out, and no Activity line is added.
- [ ] Desktop width (≥640px): the same form opens as a centred dialog.
- [ ] English (account menu → language): the row reads **Group name**, and Activity reads `<you> renamed the group: … → …`.

## 3. Who does not see the row

- [ ] **Your Personal Ledger** (`/t/seed-<o>-ledger`) settings: no **Tên nhóm** row.
- [ ] Archive a group (Settings → Lưu trữ): the row disappears; unarchive brings it back.
- [ ] A guest link (`/j/...` from the group's Share) or a second account that is a plain member: no row.
