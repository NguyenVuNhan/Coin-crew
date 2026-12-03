# Phone sheets with the on-screen keyboard: manual checklist

PRs #170 (sheets) and #171 (bank chooser). No new seed data is needed: any signed-in account works, and `npm run seed:local -- --reset` already gives the `Techcombank (seed)` wallet and the **Thượng Hải** trip (CNY) used below.

Test on a real phone in each place the link opens: **Android Chrome**, **Android Firefox**, **Zalo's in-app browser**, the **Zalo Mini App**, and if you can, **iPhone Safari** (it ignores `interactive-widget`, so it takes a different path).

---

## 1. A new event (typing sheet, pinned save bar)

- [ ] Open `/events` → **Sự kiện mới**. The name field is focused and the keyboard comes up by itself (on iPhone, note whether it does).
- [ ] With the keyboard up: the sheet fills the screen above the keyboard, with only a thin strip of dimmed page on top. No drag handle. Title **Sự kiện mới** and ✕ are visible, the name field is visible, **Lưu sự kiện** sits right on the keyboard.
- [ ] Scroll the sheet: the fields scroll under a short fade above the save button; the title stays put.
- [ ] Tap **Bắt đầu** while the keyboard is up: the sheet does not drop twice; it settles once when the keyboard has gone.
- [ ] Close the keyboard (Back / swipe down on the keyboard): the sheet goes back to its natural height, no grey gap, no leftover height.
- [ ] Type a name and press the keyboard's Enter/Done: the event saves.

## 2. Currency rate sheet (footer inside a form)

- [ ] In `Techcombank (seed)`, start a new expense → currency pill → **CNY**. In **Tỷ giá**, type `3600`.
- [ ] Keyboard up: **Dùng tỷ giá này** sits on the keyboard; the rate field is visible above it.
- [ ] Press Enter on the keyboard: the rate applies (same as tapping the button).

## 3. Split people sheet

- [ ] In a group's new expense, open the people/split sheet and tap the add-name field. **Xong** stays on the keyboard; the list scrolls above it.

## 4. Bank chooser (#171)

- [ ] Open `/me/bank` → tap **Ngân hàng**. On a phone it opens as a sheet titled **Chọn ngân hàng**, search focused, the sheet filling the space above the keyboard.
- [ ] Type `techcom`: Techcombank shows **once** (popular list hides while searching); rows show the short name over the full name.
- [ ] Pick it: the sheet closes, the field shows Techcombank, and the account number field is focused next.
- [ ] On a computer (window at least 640×500): it is still a dropdown under the field.

## 5. Short screens and landscape

- [ ] Turn the phone sideways and open **Sự kiện mới**: you get the bottom sheet (not a centred dialog). With the keyboard up the sheet goes compact: the save button scrolls at the end instead of being pinned, and the name field stays visible.
- [ ] Rotate while the bank chooser has text in its search: the text stays.

## 6. Pages without a sheet

- [ ] On a page with the floating bottom nav, tap any text field: the nav pill hides while the keyboard is up and comes back when it closes.
- [ ] People screen add bar: still rides above the keyboard, snackbar ("Added …") still above it.
