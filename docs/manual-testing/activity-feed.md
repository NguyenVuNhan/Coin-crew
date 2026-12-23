# Activity feed (B4): manual checklist

Seeded by `npm run seed:local` (`scripts/seed-local.mjs`), once per signed-in user ("O", the owner), when migration `0055_personal_activity.sql` is applied. Ids are `seed-act-<first 8 of your user id>-…`, spread across the last 2 days.

**Book lines start on ship day (no backfill).** Existing entries written before this ships do not appear in the feed; only actions from ship day onward (plus the seeded `seed-act-…` rows locally) are logged.

## Seeded rows (open **Hoạt động** → `/activity`)

- [ ] **Open Hoạt động.** Confirm Book lines appear mixed chronologically with group activity lines (newest first), grouped by day (**Hôm nay** / **Hôm qua** / date).
- [ ] **Manual add (link).** Find **Lẩu Haidilao · 432.000₫** (`entry_added`, `Techcombank (seed)`). Tap it. Expect: opens that Book entry (`/entries/:id`).
- [ ] **Edit with changes.** Find **Trà sữa + quà · 2.017.000₫** (`entry_edited`). Expect: two change lines underneath showing old → new for **Số tiền** (`1.950.000₫` → `2.017.000₫`) and **Ví** (`Tiền mặt (seed)` → `Techcombank (seed)`). Tap it to open the entry.
- [ ] **Deleted snapshot.** Find **Cà phê chiều · 55.000₫** (`entry_deleted`). Expect: crossed out, **Đã xóa** tag, **not tappable** (no link).
- [ ] **Income line.** Find **Hoàn tiền Shopee · +250.000₫**. Expect: amount shows leading **`+`**.
- [ ] **Transfer line.** Find **Rút tiền mặt · 3.000.000₫**. Expect: meta line shows both wallets (`Techcombank (seed) → Tiền mặt (seed)`).
- [ ] **Import batch (expandable).** Find **Bạn đã nhập 120 mục · 18.450.000₫** (`sao-ke-thang-12.csv`). Expand it with the chevron. Expect: 3 preview entries inline and a **Xem cả 120 mục trong Sổ** link.
- [ ] **Import undo.** Find **Bạn đã hoàn tác nhập 12 mục**. Expect: single summary line (no 12 delete rows).
- [ ] **Recurring automatic post.** Find **Internet FPT · 220.000₫**. Expect: **Tự động** tag (`origin: recurring`).

## Filter chips and URL persistence

- [ ] **Tất cả** (`/activity`): shows both Book lines and group activity lines.
- [ ] **Sổ chi tiêu** (`/activity?filter=book`): shows Book lines only.
- [ ] **Nhóm** (`/activity?filter=group`): shows group activity lines (including Quick ledger) only.
- [ ] **Của tôi** (`/activity?filter=mine`): shows all Book lines (including **Tự động**) plus group actions done by you.
- [ ] **Back / reload keeps the filter.** Switch to **Sổ chi tiêu**, confirm URL is `?filter=book`, reload the page, then navigate away and press **Back**. Expect: **Sổ chi tiêu** stays selected both times.

## Live check (add → edit → delete)

- [ ] **Add an entry** in Sổ chi tiêu. Open **Hoạt động** → expect a new **Bạn đã thêm …** line at the top.
- [ ] **Edit its amount and wallet.** Open **Hoạt động** → expect a new **Bạn đã sửa …** line with **Số tiền** and **Ví** old → new lines underneath.
- [ ] **Delete it.** Open **Hoạt động** → expect a new **Bạn đã xóa …** line, crossed out with **Đã xóa**, not tappable. Confirm the three new lines appear in reverse chronological order.

## Book off

- [ ] **Turn Sổ chi tiêu off** in the account menu. Open **Hoạt động**. Expect: filter chips disappear completely and only group activity lines remain (same as before B4).
- [ ] Turn Sổ chi tiêu back on when done.
