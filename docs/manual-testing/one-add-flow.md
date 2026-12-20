# B9: one add flow

Design: `docs/superpowers/specs/2026-12-19-one-add-flow-design.md`. Plan: `docs/superpowers/plans/2026-12-19-one-add-flow.md`. Mockup: https://claude.ai/artifact/LxaQxntdq8ghSNMoAhCQLe.

Test on a phone in Vietnamese first, then once on a PC. Seed first with `npm run seed:local`. It gives you:
- months of Book entries with repeated notes ("Cà phê sữa đá", "Phở bò", "Bún chả Hà Nội"…);
- the VND groups, plus the multi-currency trip **Thượng Hải**;
- the ledger people (Minh, Lan, Dũng…);
- three loans: **Techcombank – HĐ chính** (fund Quỹ nhà), **Techcombank – HĐ ưu đãi** (paid by someone else) and **VPBank – Vay mua xe** (fee tier 2%, so "Phí" shows; a second disbursement of 50.000.000₫ two months back);
- group expenses with categories, so a suggested title fills the category on a group's form.

## Stage 1: the Book's add page

### 1.1 Keypad
1. Tap **+** on Home. The page opens on Chi with the keypad up and no "Xong" key.
2. Before any amount there is no category row. Type **45000**: the row right above the keypad, **Danh mục gần đây · chạm để chọn**, shows up to 3 chips (the guess first) and a pinned **Tất cả**. If the budget for that category is near or over, its warning sits right under the amount.
3. Tap a chip. Expect:
   - the category is set;
   - the keypad closes;
   - the essentials list shows.
4. Tap the amount. The keypad comes back.
5. Tap **⌄**. It closes without changing anything.
6. On a PC there is no keypad, just a typed amount field; the same recent row shows under it once there's an amount.
7. A guessed category that you didn't tap shows a small **đoán** tag on the category row.

### 1.2 Three lists, no folds
- **Ghi chú** (note) is the first row of the first list, then **Danh mục**, then **Ngày**. Nothing folds or animates open.
- **Danh mục** opens a sheet with the category grid. Picking closes it.
- **Cho ai** is the second list. With a group or person chosen, the note row shows **bắt buộc**, and the extras keep only the event rows.
- The last list holds Lặp lại, Thẻ, Sự kiện and Không tính vào báo cáo.
- **Ngày** is one line while the date is today. Tap the date to pick another day; once it isn't today, the quick chips (**Hôm qua/Hôm nay**, **Chọn ngày**) appear under it.
- The note field shows no border when tapped.

### 1.3 Held date
1. Change the date to yesterday and save.
2. Open + again. Expect:
   - the date is still yesterday;
   - the pill **Ghi cho hôm qua dd/MM ✕** shows above the keypad;
   - the date row looks like any other date (no tag, no highlight);
   - the save snackbar names the day.
3. Tap **✕**. The date goes back to today.
4. Hold a date again, then reload the app. The date is today again.

### 1.4 Modes that must still work
Each of these opens and saves as before:
- confirming a planned item (Inbox → Sửa);
- editing a rule;
- a deposit from **Quỹ nhà**;
- buy and sell in the investment wallet;
- Chuyển between two wallets.

## Stage 2: note suggestions
1. On the add page, tap **Ghi chú** and type **cà**. A dropdown lists matching notes, such as "Cà phê sữa đá", each with a count like **N lần**. It sits under the field and doesn't push the page.
2. With no category picked, pick a suggestion. Expect:
   - the note fills;
   - the category fills with the one used most for that note;
   - the category row shows the muted tag **theo ghi chú**.
3. Pick a category yourself first, then pick a note. Your category stays.
4. Typing without picking never changes the category.
5. With an empty field and a category picked, the heading reads **Hay dùng với …** and lists that category's usual notes.
6. As a new user (no entries), nothing drops down.
7. Typing doesn't make any extra network calls. Watch the Network tab: no request per keystroke.

## Stage 3: groups and one page everywhere

### 3.1 Cho ai on the Book page
1. Tap **Cho ai**. A sheet offers:
   - **Chỉ mình tôi**;
   - the groups, with kind and people count;
   - up to 6 people;
   - **Người khác…**.
2. Pick a VND group. The page stays put and shows the group split (payer, modes, outcome line). Saving puts the expense in the group and the linked row in the Book.
3. Pick **Thượng Hải** (multi-currency). The group's own form opens with the amount, note and date carried over.
4. On **Thu**, the row reads **Từ ai** and offers only you or one person.

### 3.2 The group form
Open a group, then **+**. Expect the same look as the Book page:
- amount first, with the docked keypad on a phone;
- then **Cho việc gì** (with **bắt buộc**), **Danh mục** and **Ngày**;
- then the Cho ai list (Nhóm, payer, split).

Then check:
- **Book on, paid by me:** a wallet chip shows. Saving links the expense to that wallet. **Không ghi vào ví** turns the link off.
- **Guest on an invite link:** the same form, with no wallet chip.
- **Sport costs:** they keep their own form.

### 3.3 Book off and "+"
1. Turn the Book off (Cài đặt).
2. Tap + on Home. With nothing remembered yet, **Cho ai?** lists your groups, the quick-expense ledger and up to 6 ledger people (the same people the Book page shows), and the line to turn the Book on. With neither groups nor people, + goes straight to the quick-expense form.
3. Add an expense to a group.
4. Tap + on Home again. It opens that group's form straight away.
5. Pick a **person** instead (e.g. Minh): the quick-expense form opens with you and Minh in the split. Save; the next + opens the same form with Minh preset. If Minh leaves the ledger, + shows the sheet again.
6. On a group's form, pick a suggested **Cho việc gì**: its category fills (tag **theo ghi chú**). The split modes are one line of symbols; on a phone the recent-category chips sit above the keypad.

## Stage 4: savings, investment and loans

### 4.1 Repay a loan from Chuyển
1. Tap + → **Chuyển**, with the from wallet **Techcombank**.
2. Open the "to" wallet. Under the wallets, the section **Khoản vay** lists the 3 loans with what's left to pay.
3. Pick **VPBank – Vay mua xe**. The page stays on Chuyển, the "to" row reads **Trả vào: VPBank – Vay mua xe ✕**, paid from Techcombank. Expect:
   - the **Loại** chips **Trả góp kỳ này · Trả trước gốc · Trả lãi · Phí**, with Trả góp kỳ này selected;
   - the line **Lãi … · gốc …**;
   - the line **Còn nợ sau lần này: …**.
4. Type **5.000.000** and save. The loan page shows two payments, interest up to the estimate and principal for the rest. The wallet drops by 5.000.000₫.
5. Repeat with **Trả trước gốc**. One principal payment is saved, and the "left to pay" line goes down by the full amount.
6. **Techcombank – HĐ ưu đãi** has no fee tiers, so it shows no **Phí** chip.

### 4.2 Take a new bank loan
1. Tap + → **Chuyển**, type **50.000.000**, and open the "from" wallet.
2. Tap **Khoản vay mới…**. The loan form opens with the principal, start date and repayment wallet filled in. **Ghi tiền vay vào ví** is on.
3. Fill in the name and rate, then save. Expect:
   - the loan page opens;
   - the wallet shows a **Đi vay** income of 50.000.000₫ on the start date.
4. From **Kế hoạch → Khoản vay → +**, the switch starts off and nothing goes into a wallet.

### 4.4 Draw more on an existing loan (second disbursement)
1. Open **Kế hoạch → VPBank – Vay mua xe**. **Các lần nhận tiền vay** lists **Lần đầu** (300.000.000₫, with its date) and **Lần 2** (+50.000.000₫, the seeded one), with **Tổng đã vay: 350.000.000₫**. Tapping **Lần 2** opens its Đi vay income.
2. Tap **+ Nhận thêm tiền vay** in that section's header. The sheet's title is short, with the loan's name under it; the wallet starts at your everyday wallet (not the savings fund). Type **20000000** (on a phone the keyboard is digits only; a hardware keyboard also takes **20tr**): a line shows **Còn nợ gốc: … → …** and the button reads **Ghi 20.000.000₫ vào …**. A date before the loan's start is refused. Save. Expect:
   - the snackbar **Đã ghi 20.000.000₫, còn nợ gốc …** with **Hoàn tác** (Undo removes the disbursement and its income);
   - a new **Lần 3** row, a higher total, and a higher "còn nợ";
   - a **Đi vay** income of 20.000.000₫ in that wallet, shown in Giao dịch straight away.
3. Tap the trash icon on that row: the confirmation names the amount and date, says what "còn nợ gốc" drops to and which wallet loses the income. Confirm: both go.
4. From the add page: + → **Thu**, a VND wallet, amount, category **Đi vay** (shown when you have active loans). A **Khoản vay** row appears; with one loan it is already picked, and each loan reads "còn nợ …". While a loan is linked, repeat, tags, events and Từ ai are hidden, with a one-line hint why. Save: the loan's history gains the disbursement (not a plain income), and the snackbar offers **Hoàn tác**. With a USD wallet the Khoản vay row doesn't show.
5. From Chuyển: open the **from** wallet; the sheet is titled **Chọn ví hoặc khoản vay** and lists your loans above **Khoản vay mới…**. Pick one: the from row stays in its place, reads **Từ ví** with the loan's name and ✕, and tapping it reopens the picker. Saving records a disbursement into the receiving wallet.

### 4.3 Ways in that preset the wallet
Each opens the one page with that wallet set:
- **Quỹ nhà → Gửi tiết kiệm có kỳ hạn**: deposit mode.
- The investment wallet's **+**: buy/sell.
- **Loan page → Ghi khoản trả**: the loan payment with that loan.

## Stage 5: the phone keyboard (test on a real phone, Firefox and Chrome)
Reload the page twice after a new build: the app's service worker can serve the previous one once.
1. **Note on the add page.** Enter an amount, close the number pad, tap **Ghi chú**. The note row moves up under the Chi / Thu / Chuyển header, the **Lưu** bar hides while the keyboard is up, and the rows under the note stay in view. Type **Ca**: the "Khớp với…" list shows its rows above the keyboard.
2. **From the number pad.** With the number pad open, tap **Ghi chú**: same as 1 (the field is never behind the keyboard or the save bar).
3. **Done and picking.** The keyboard's ↵ reads **Done** and closes it; the **Lưu** bar comes back. Picking a suggestion also closes it (and fills the category unless you picked one yourself).
4. **Tags.** Thẻ → type a tag → ↵ adds it and the field stays ready; tapping a tag's ✕ keeps the keyboard up.
5. **Popups.** Cho ai → **Người khác…** → tap **Thêm người…**: the sheet fills the space above the keyboard, the people list shows under the field, and after typing a new name **+ Thêm "…" là người mới** and **Xong** are on screen (Xong scrolls with the list while you type, and is pinned again once the keyboard closes). ↵ picks the first row: a match, someone from a group, else the new name.
6. **Loan popup.** A loan → **+ Nhận thêm tiền vay** → the amount box keeps its **Số tiền** label in view, with Ngày, Ví and Ghi chú under it; scroll down to the preview line and **Ghi … vào …**.
7. Back (or the keyboard's ⌄) closes the keyboard without leaving the page.

## The 12 add-entry journeys (feature map)
Each runs in `e2e/entry-with-person.spec.ts` (vi phone and en PC). By hand, check each on a phone:

| # | Journey | Expect |
|---|---|---|
| E-01 | Solo 45k coffee at the usual time | The guessed category chip is first above the keypad. Two taps: chip, then save. |
| E-02 | Chi 50k for Minh | Cho ai → Minh. Saved in the ledger with Minh, and in the Book. |
| E-03 | The same, reading the outcome line | The row states who owes what before saving. |
| E-04 | Vay/Nợ: lent Minh 50k | Cho ai → Minh with "not part of this". It's a loan, not a split. |
| E-05 | Thu: borrowed 50k from Minh | Từ ai → Minh. |
| E-06 | Lent Minh and Lan 100k | Two people, each owes their share. |
| E-07 | 120k with Minh and Lan, exact 20/50/50 | Exact mode, and the totals match. |
| E-08 | An old 50/50 quick expense | Made on the quick-expense page, it still opens and edits. |
| E-09 | The group-only quick-expense page | Book off: the group form works. |
| E-10 | The link PUT fails once | The expense is saved, and a snackbar says the wallet link failed. Nothing is lost. |
| E-11 | USD wallet on Chi | Groups need VND: Cho ai offers people only and explains why. |
| E-12 | countLoans on: lend Minh 50k, then he pays it back | Both rows show, and Minh's balance returns to 0. |

## Platforms
- **Zalo Mini App** (after the next Mini App redeploy):
  - the same page, with the left-aligned header and clearance for the capsule;
  - the keypad sits above the safe area;
  - Cho ai → **Người khác…** opens the same people sheet as before, with friend picking unchanged.
- **375px:**
  - no horizontal scroll;
  - fields at 16px (no iOS zoom);
  - every tap target is at least 44px.
