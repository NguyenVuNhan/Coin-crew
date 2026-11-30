# Spreadsheet import with review (#119)

Date: 2026-11-30 · Issue: #119 (P2-08 · Stage 2) · Parent: #55 · Follow-up: #163 (Money Lover preset)
Builds on: `2026-11-29-review-inbox-and-capture-keys-design.md` (#118: inbox, duplicate rule, merchant memory), `2026-11-16-wallets-and-transactions-design.md` (#113: `source`, `external_ref`, transfers, buy/sell), `2026-11-21-group-shares-in-spending-book-design.md` (#114 §4.7: group rows and outside entries).

> **The 11 Phase 2 rules in issue #119 apply unchanged.** In short: additive migrations only (new tables and indexes; never alter or add a column to an existing table); do not edit the group money code listed in the issue; never edit or delete an existing test; at most 50 queries per request and stay inside the daily limits (100,000 rows written, 5,000,000 read); nothing new visible or reachable with the personal area off; personal data private; hand-written SQL migrations with `schema.ts` kept in step; money in whole smallest units; no push, SMS or email about personal money; do not use the name "ledger"; same screens in `apps/web` and `apps/zalo`, platform specifics through `usePlatform()`.

## 1. Intent

The owner asks Gemini (with Gmail access) to go through their email and save every money movement into a Google Sheet in a fixed format. They download it (`.xlsx` or `.csv`) or copy the rows, and bring it into CoinCrew. CoinCrew reads it, says what is new, what it already has, and what it could not read, then puts the rows in the review inbox from #118 for the owner to confirm. **(owner)**

Why: it is the safety net under automatic capture. Whatever capture missed turns up here; whatever it caught (or the owner typed, or a group already holds) is not doubled. CoinCrew never reads email itself; Gemini does, on the owner's side. **(issue)**

The format is ours to set **(owner: "help me create the prompt")**: we publish a template and a ready-to-copy Gemini instruction (§3). A file in the template needs no mapping. Any other sheet goes through a mapping screen.

## 2. Goals, non-goals, anti-goals

### Goals
1. Upload `.csv` or `.xlsx` from phone or computer, or paste rows copied from Google Sheets. (issue req. 1)
2. The CoinCrew template and Gemini instruction (§3), shown in the app with a copy button; a template file skips mapping. (req. 4; owner)
3. Column mapping for other sheets, guessed, corrected on one screen with a preview, remembered by header row. (req. 2)
4. Amount and date styles: signed column or money-in/money-out columns; `1.245.000` and `1,245,000.50`; currency signs; `dd/mm/yyyy`, `yyyy-mm-dd`, spreadsheet date cells. (req. 3)
5. Row types beyond spending: expense, income, **transfer** between own wallets, **buy** and **sell** of an asset with a quantity. (owner: SSI, ETF, Tikop, Infina emails)
6. A check step before anything is saved: counts of new / likely duplicate / unreadable, with every unreadable row listed with its reason. (req. 5)
7. Rows land in the #118 inbox, grouped under their import; duplicates pre-marked to skip; nothing is confirmed automatically, the owner uses "Xác nhận K khoản ổn". (req. 6; **owner: keep the confirm button**)
8. Importing the same file again adds nothing. (req. 7)
9. One wallet for the whole file, or a column per row; unknown wallet names matched once and remembered; bank-linked wallets matched automatically. (req. 8, 12)
10. 2,000+ rows, in parts with visible progress, within the free-plan budget; refused up front if over the day's allowance. (req. 9)
11. Undo a whole import, including rows already confirmed or edited. (req. 10; **owner: remove all**)
12. The file is never stored; only parsed rows are sent. (req. 11)
13. Every imported transaction carries the tags `#import` and, for a template file, `#gemini`. (**owner**)
14. Bank rows that match a group payment the owner **made** are flagged as duplicates, like group expenses already are. (**owner: "Duplicate"**)

### Non-goals
- Money Lover preset and history import: #163. The mapping is stored as data so a preset can be added there without changing this flow. **(owner)**
- Reading Gmail, Drive or any mailbox; a live link to Google Sheets (epic #57); Splitwise (epic #58). (issue)
- Spotting transfers in a non-template bank export (pairs of in/out rows across two own wallets). Those rows come in as expense/income; the inbox form can already switch an item to a transfer (#118 I5). **(my call)**
- Date tags or period tags on imported rows. **(owner: the date is on the row)**
- A second review screen or a second duplicate rule. (issue)

### Anti-goals (a failure even if it works)
- A row silently skipped or silently changed (amount, sign, date) without the owner seeing it.
- The same transaction counted twice after importing a sheet that overlaps capture, typing, a group, or an earlier import.
- An import that drains the app's shared daily write budget for everyone.
- Undo leaving pieces behind (half a transfer, a stray asset holding, wrong wallet balance).
- The uploaded file or its unrelated columns kept anywhere.

## 3. The template and the Gemini instruction

### 3.1 Template **(my call; owner tested it on real email, 2026-11-30)**

One tab named `transactions`, row 1 exactly:

`date, time, type, amount, currency, wallet, to_wallet, category, description, asset, quantity, reference`

| Column | Content |
|---|---|
| date | `yyyy-mm-dd` |
| time | `HH:mm` 24h, or empty |
| type | `expense`, `income`, `transfer`, `buy`, `sell` |
| amount | positive; whole number for VND, up to 2 decimals with a dot for other currencies; no separators or signs. Direction comes from `type`. |
| currency | ISO code, `VND` by default |
| wallet | where money left / arrived: bank or app plus last 4 digits if shown (`VCB 6706`, `MoMo`, `SSI`, `Tikop`) |
| to_wallet | transfers only: destination |
| category | short English guess (`Food`, `Transport`, `Shopping`, `Bills`, `Health`, `Entertainment`, `Salary`, `Interest`, `Investment`, `Other`); empty for transfer/buy/sell |
| description | merchant or counterparty plus a short note, ≤ 60 chars |
| asset | buy/sell only: ticker or fund code (`E1VFVN30`, `SSISCA`) |
| quantity | buy/sell only: units, decimals allowed |
| reference | transaction / order ID exactly as in the email, or empty |

How each kind of email maps **(owner: "looks right")**: SSI or ETF order matched → `buy`/`sell` in the broker wallet, `amount` = total cash including fees and tax; Tikop/Infina deposit → `transfer` bank → app; withdrawal → `transfer` app → bank; interest, profit or dividend → `income` where it arrives.

A file whose `transactions` tab (or CSV, or pasted block) has exactly this header row, in any letter case, is a **template file**: no mapping step, provider tag `#gemini`. Other tabs (Gemini's `unsure` tab) are ignored.

### 3.2 The instruction (shown in the app with "Sao chép", copied verbatim; English, since Gemini reads it fine and the column names are English)

```text
Search my Gmail for every email about money moving in or out of my accounts between [START DATE] and [END DATE]. Include:
- bank transaction alerts (balance change / "biến động số dư"), from any bank
- e-wallet receipts (MoMo, ZaloPay, ShopeePay, VNPay, etc.)
- shop and service invoices or payment receipts
- SSI and any other securities company: order matched / filled confirmations, dividends, cash in/out
- ETF or fund purchase and sale confirmations
- Tikop and Infina: deposits, withdrawals, interest or profit paid

Ignore promotions, OTP codes, statements that only show a balance, and failed or cancelled transactions.

Output one table, one row per transaction, with exactly these columns in this order:
date | time | type | amount | currency | wallet | to_wallet | category | description | asset | quantity | reference

Rules:
- date: yyyy-mm-dd. time: HH:mm (24h) or empty.
- type: one of expense, income, transfer, buy, sell.
  - Money from one of my own accounts to another of my own accounts (e.g. bank → MoMo, bank → Tikop, bank → SSI) is "transfer", with wallet = from and to_wallet = to. If a bank alert and a receipt from the other side describe the same transfer, output it once.
  - Withdrawals from Infina, Tikop or SSI are "transfer"; put the receiving bank account in to_wallet if the email names it.
  - A securities or fund order that was matched is "buy" or "sell"; wallet = the broker or fund app (e.g. SSI), asset = the ticker or fund code, quantity = units matched, amount = total cash paid or received including fees and tax.
  - Interest, profit or dividends paid to me are "income" in the wallet where they arrive.
- amount: positive, no thousand separators, no currency sign. Whole number for VND (example: 1245000); for other currencies up to 2 decimals with a dot (example: 5.99).
- currency: VND unless the email states another currency.
- wallet: the bank or app name plus the last 4 digits of the account or card if shown, e.g. "VCB 1234", "MoMo", "SSI", "Tikop". Use the same name every time for the same account.
- to_wallet: only for transfers, otherwise empty.
- category: a short English guess (Food, Transport, Shopping, Bills, Health, Entertainment, Salary, Interest, Investment, Other). Empty for transfers, buy and sell.
- description: the merchant or counterparty and a short note, under 60 characters.
- asset, quantity: only for buy and sell, otherwise empty.
- reference: the transaction ID, order number or reference code from the email, exactly as written. Empty if none.
- Do not invent values. If something is unclear, leave the cell empty rather than guess, except category.

Save the result as a new Google Sheet in my Google Drive:
- File name: "CoinCrew import [START DATE] to [END DATE]"
- One tab named "transactions"
- Row 1 is the header row, exactly: date, time, type, amount, currency, wallet, to_wallet, category, description, asset, quantity, reference
- One transaction per row from row 2, oldest first. No totals, notes, blank rows or merged cells.
- Format the date, amount and quantity columns as plain text so Sheets does not reformat them.
- Add a second tab named "unsure" listing any emails you were unsure about: date, sender, subject, and why.

When done, reply with the link to the sheet.
```

### 3.3 What the owner's real sheet showed (2026-11-30, 68 rows, 16–29 Nov)

The import must handle these, all seen in the owner's first run. The sheet becomes a test fixture with names and account digits changed (§10).
- Header exact; dates and amounts clean; nearly every row has a reference.
- 5 rows with **no wallet** (card not named: Cloudflare USD, Google refund, SSIAM deposit, GrabFood, FUTA).
- 6 Infina withdrawals with **no `to_wallet`**.
- Rows with **no reference** (cashback, the SSISCA buy).
- A **USD** row; a **fractional quantity** (25.3 units of SSISCA).
- Payments to sport-group members ("badminton settle") that may already be group payments the owner made (§6, G14).
- Transfers to a credit card wallet (`ACB 7151 → ACB 6570`).

## 4. Flow and screens

Entry point: the inbox ("Chờ xác nhận") gets a "Nhập từ bảng tính" `// REVIEW` action, and Sổ chi tiêu settings link to it. Phones first (375px), Vietnamese first. Screens are shaped with `/impeccable` and reviewed live with the owner before building (issue step 4); this section fixes what they must do, not how they look.

1. **Bring the file.** File picker (`.csv`, `.xlsx`, `.xls` optional) through `usePlatform()` (works in the Zalo Mini App webview), or a paste box for rows copied from Google Sheets (tab-separated). A folded "Mẫu và câu lệnh cho Gemini" `// REVIEW` section shows the template columns and the §3.2 instruction with a copy button.
2. **Read in the browser** **(my call)**. The file never leaves the device; only the parsed rows of the mapped columns are sent (req. 11). The xlsx parser is lazy-loaded so it does not grow the main bundle. For `.xlsx`: the `transactions` tab if present, else the first tab; date cells read as dates.
3. **Mapping** (skipped for a template file). One screen: for each field (date, amount *or* money-in + money-out, description; optional time, type, currency, wallet, to_wallet, category, asset, quantity, reference) a picker of the sheet's columns, pre-guessed from header names in Vietnamese and English and from the values; a preview of the first 5 rows as they will be read; a choice "Cả file vào ví …" vs "Cột ví". Saved by a fingerprint of the normalised header row and reused next time.
4. **Check** (the summary before saving, req. 5). Shows: N new, D likely duplicates (by what: an earlier import, a transaction, a waiting item, a group expense or payment), U unreadable with each row number and reason ("Ngày không đọc được: 31/02/2026", "Thiếu số tiền", "Loại không rõ: refund") — U rows are listed, never dropped silently, and can be copied out. Then it asks, once per unknown value, and remembers (§5):
   - each wallet name not yet matched ("VCB 6706" → a wallet; bank-linked wallets pre-selected, G9);
   - a wallet for rows with none (one choice applied to all, changeable per row later in the inbox);
   - a destination for transfers with no `to_wallet`, per source wallet ("Rút từ Infina về ví…");
   - each category name not yet matched ("Food" → Ăn uống);
   - each asset not yet known (match or create, with its unit and decimals).
   Every one of these can be left "Để sau" `// REVIEW`; the row then arrives in the inbox needing a look. Rows exactly seen before (§6 D-I1) are counted "Đã nhập trước đó" and not sent again.
   Nothing is written in this step. The answers travel with the first part sent (§4.5), which writes the remembered names and creates any new assets. **(my call)**
   If the file needs more rows than today's import allowance (§9), the screen says so here, before anything is written, and offers to import the first part that fits.
5. **Save to the inbox.** Rows are sent in parts with a progress bar; leaving mid-way keeps the parts already sent and the import shows as "chưa xong" with "Tiếp tục" (the browser computes a hash of the parsed rows; re-picking a file with the same hash resumes that import instead of starting a new one, and the exact-repeat rule makes resending safe) **(my call)**. Then the owner lands on the inbox filtered to this import.
6. **Review in the inbox (#118 screen, one addition).** An import appears as one group header: source ("Sheet" / "Gemini"), date range, "N khoản", "Xác nhận K khoản ổn" when K > 0, and "Hoàn tác nhập" `// REVIEW`. Inside, rows are grouped by day as everywhere else. Likely duplicates carry the existing "Có thể trùng" / "Có thể đã có trong nhóm <tên>" pills and are **pre-marked to skip**: they are not ticked by "Xác nhận K khoản ổn", and a one-tap "Bỏ qua các khoản trùng" dismisses them with reason "Trùng"; the owner can still confirm one ("Khác") or resolve "Cùng một khoản" through #118 D4. Transfers and buy/sell rows open the existing entry form in transfer / trade mode pre-filled.
7. **Undo.** "Hoàn tác nhập" on the import header (and in an imports list in Sổ chi tiêu settings) asks once with counts ("Xoá 60 giao dịch đã xác nhận và 8 khoản đang chờ") and then removes every transaction confirmed from this import (including edited ones, both sides of transfers, trades), every waiting item, and the import's flags. Duplicates resolved "same" changed nothing, so there is nothing to remove for them. If removing a buy would leave a later sell (imported or typed) with more units than held, the undo dialog lists those sells as a warning and still proceeds when the owner agrees. **(my call)** Undone imports stay in the list as "Đã hoàn tác" and their exact-repeat keys are released, so the same file can be imported again afterwards. **(owner: remove all; key release my call)**

### 4a. Screen brief (shaped with /impeccable, owner-confirmed 2026-11-30)

Mockup (throwaway): `.superpowers/brainstorm/335-1795994239/content/import-screens-v1.html`. Mode: Operate. Inside the established "Friendly Ledger" world (DESIGN.md); no new tokens or components beyond the wrappers.

- **Entry ("Nhập từ bảng tính"):** back link to the inbox; a white card with "Chọn tệp…" (primary) and the line "Tệp chỉ được đọc trên máy này, không lưu lại."; a 16px paste box with "Đọc các dòng đã dán" (secondary); a fold "Mẫu và câu lệnh cho Gemini" (open until the first import exists) with the 12 column names, the instruction preview and "Sao chép câu lệnh"; a fold "Các lần nhập trước · N" listing imports (provider, date range, count, status) → each opens its inbox group, with undo.
- **Mapping ("Chọn cột"):** one grouped list of field → column pickers (date, amount style, description, reference, wallet "Cả file vào: <ví>" or "Theo cột…"), a fold for optional fields, a live preview of the first 5 rows as read (amount in Leaf/Lychee, `tabular-nums`), a line naming the number and date styles detected, "Tiếp tục".
- **Check ("Kiểm tra trước khi lưu") — one page (owner):** three count tiles (mới / có thể trùng / không đọc được; a fourth line "Đã nhập trước đó · N" when any); "Cần bạn chọn một lần · CoinCrew sẽ nhớ" with one white card per question (wallet names with row counts and pre-selected linked banks, rows with no wallet, transfer destinations, category names, new assets), each defaulting to "Để sau" when nothing is guessed; the unreadable rows (row number, reason in bold, the row's text) with "Sao chép các dòng lỗi"; "Hôm nay còn nhập được N dòng"; full-width "Gửi K khoản vào hộp chờ" and the line "Chưa có gì thay đổi số dư cho đến khi bạn xác nhận."
- **Sending:** count "40 / 66 khoản", a progress bar, "Có thể rời trang này; mở lại cùng tệp để gửi tiếp."; ends on the inbox filtered to the import.
- **Review — card mode filtered to the import (owner):** header "<provider> · <range> · i/N" with "Xem danh sách", thin progress line; Jade Mist banner "K khoản ổn · Xác nhận hết"; cards as #118 §4b. The type-conflict card (D-I4b) shows the Turmeric pill "Khác loại · cần xem", two stacked cards "Trong bảng tính" / "Đã có trong sổ", "Dùng bản trong sheet" (primary), "Giữ bản cũ" (secondary), links "Khác, giữ cả hai" and "Để sau".
- **Review — list mode:** the import is one white header card above its day groups: title, "N khoản · D có thể trùng · nhãn #import #gemini", "Xác nhận K khoản ổn" (primary pill), "Bỏ qua D khoản trùng" (muted pill), "Hoàn tác nhập" (Lychee-text ghost). Rows as #118, with source "Sheet"; transfers show ⇄ and a neutral amount.
- **Undo sheet (`Sheet` wrapper):** "Hoàn tác lần nhập này?", exact counts of confirmed (incl. edited) and waiting rows, "Số dư các ví trở lại như trước khi nhập", the replaced-rows note when any, the buy/sell warning (§4.7) when any; destructive "Hoàn tác N khoản" and "Thôi". Afterwards a `Snackbar` with the result.
- **States:** Skeleton while reading a large file; InlineError for an unreadable file ("Không đọc được tệp này") or an empty sheet; allowance refusal shown on the check page above the send button, offering "Gửi N dòng đầu".
- **Computer ≥1024px:** entry, mapping and check centred at ~560px; the inbox keeps #118's list + side panel, the import header above the days list.

## 5. Remembered choices **(my call)**

- **Mapping per header fingerprint** (new table): the field→column map, amount style, number style, date order, whole-file wallet if chosen.
- **Wallet names**: `(user, normalised name) → wallet` (new table). Before asking, a name whose bank part matches a wallet's `linkedBankCode` (#118/#134) and whose 4 digits match a `personal_capture_accounts` hint is pre-selected; a bank match alone is pre-selected when only one wallet links to that bank. (req. 12)
- **Category names**: `(user, normalised name, type) → category` (new table). Merchant memory from #118 still wins over the sheet's category for a known merchant; the sheet's category is the fallback guess.
- **Transfer destinations when empty**: `(user, source wallet) → wallet` (new table, or the wallet-name table with a marker; builder's choice).
- **Assets**: matched by name/code to `personal_assets`; unknown ones are created on the owner's say-so in the check step.
- Confirming a sheet row in the inbox teaches merchant memory exactly as a captured row does.

## 6. Duplicates (extends #118's rule; no second rule)

| # | Decision | Source |
|---|---|---|
| D-I1 | **Exact repeat** key per row: `sheet:<normalised wallet name>:<reference>` when a reference is present (wallet included so short order numbers from different banks or brokers cannot collide), else `sheet:` + a hash of (date, time, type, amount, currency, normalised wallet name, normalised description). Stored as the planned item's `ref_key` (#118 I2), so the existing unique index and `personal_capture_seen` tombstones (#118 D1) make re-imports add nothing. Checked in the check step (read only) so the summary is right before sending. | req. 7; key shape my call |
| D-I2 | **Likely duplicate** uses #118 D2 unchanged (same amount and currency, wallet equal or unknown, ±1 day; 10 min when both sides have a time). Candidates: confirmed transactions (including ones captured by Apple Pay / notifications), other waiting items, group expenses the owner paid, group payments the owner received, **and group payments the owner made** (new, G14). | #118 D2; owner |
| D-I3 | **Group payments made** match outgoing rows (expense or transfer out) and resolve like #118 D5: on "same", the group row stays, the imported row is marked "already in a group" and changes nothing. Implemented inside the existing `isLikelyDuplicate` / flag code: the `group_payment` candidate already carries `direction`; payments the owner made are added with `direction = 'out'` and match `out` items. The `personal_capture_flags.match_kind` CHECK (`group_payment`) is unchanged, so no table is altered. Behaviour for payments received must stay exactly as today (existing tests unchanged). | owner; mechanism my call |
| D-I4 | **Transfers** are compared per leg: the source leg as `out` on `wallet`, the destination leg as `in` on `to_wallet`. One transfer row matching an existing transfer (same amount, same two wallets, ±1 day) is one flag. **Buy/sell** compare on wallet, amount, date and asset. | my call |
| D-I4b | **Type conflict needs review.** When an imported transfer, buy or sell matches an existing expense or income on one leg (e.g. a confirmed "VCB −2,000,000" expense vs the sheet's VCB → Tikop transfer), the row is flagged "Khác loại" `// REVIEW`, is never "looks fine", and is not pre-marked to skip. The side-by-side resolve (#118 D4) offers three choices: **"Dùng bản trong sheet"** (the existing transaction is replaced by the transfer/trade; its note and tags carry over; it becomes part of this import, so undo restores the original), **"Giữ bản cũ"** (dismiss the imported row as "same"), **"Khác"** (keep both). The replace runs through the existing write paths (delete + create), never raw SQL. | owner ("uncertain, needs review"); three choices and undo restore my call |
| D-I5 | **Within one file**: two rows with the same exact-repeat key are one row (the second counted "Trùng trong file"); likely duplicates within the file are flagged against each other like waiting items. | my call |
| D-I6 | Foreign-currency rows follow #118 D6 and I10 (marked "Ngoại tệ", never "looks fine", estimate on confirm). | #118 |

## 7. Inbox items for sheet rows

- `personal_planned_items` with `kind = 'capture'`, source `sheet`, `ref_key` from D-I1, `draft` = the read values, `meta` = source details including the import id. No raw text row is written (nothing to keep, req. 11).
- **The draft grows** to carry transfers and trades: `type` gains `transfer`, `buy`, `sell`; new optional fields `toWalletId`, `assetId`, `quantity` (in the asset's smallest unit per `decimals`), and `tags` gets the import tags. Confirm builds the right entry input (transfer → the existing transfer write; buy/sell → the existing trade write). Existing expense/income capture behaviour is unchanged. **(my call; needed for owner's investment rows)**
- **"Looks fine"** (#118 I4) for a sheet row: source `sheet` counts as explicit fields from a trusted source; still needs wallet (and `to_wallet` / asset where relevant) and category (expense/income only) known, no flag, currency equal to the wallet's, amount > 0.
- **Cross-currency transfers** (template has one `amount`): arrive needing a look; confirm asks the received amount as #118 I10 does. **Sell** rows count as looks-fine under the same rule as buy. **(my call)**
- **Tags**: `#import` always, `#gemini` for template files; created in `personal_tags` if missing (names stored without `#`, as tags are today). Owner can edit them like any tag.
- Confirmed transactions get `source = 'import_sheet'` and `external_ref` = the row's exact-repeat key (minus prefix), so #113's unique index keeps them single too.

## 8. Data (one new migration, next free number after `0041`; all new tables; `schema.ts` in step by hand)

- `personal_imports` (id, user_id, provider `gemini|sheet`, header_fingerprint, rows_hash, row_count, sent_count, unreadable_count, first_date, last_date, status `sending|done|undone`, created_at, undone_at).
- `personal_import_items` (import_id, item_id, ref_key; primary key import_id + item_id; **no** foreign key cascade on item_id, so the list survives #118's 30-day purge of dismissed items, which turns them into `personal_capture_seen` tombstones). Undo deletes the tombstones for its `ref_key`s, so re-importing after undo brings every row back. **(my call)** **Undo uses this list, not the tags** **(my call, owner suggested tags; tags stay for viewing, the list makes undo exact even if a tag is removed)**. Transactions are reached through the item's `transaction_id` (and the transfer's pair through `transfer_id`).
- `personal_import_replaced` (import_id, item_id, original transaction snapshot JSON incl. tags; primary key both) for D-I4b, so undo can put the replaced transaction back. **(my call)**
- `personal_import_mappings` (user_id, header_fingerprint, mapping JSON, updated_at; primary key first two).
- `personal_import_names` (user_id, kind `wallet|category|to_wallet_default`, name_key, target_id, updated_at; primary key first three).
- Daily allowance counter: reuse `personal_capture_counters` with scope `import:<user_id>` and a day window.

Undo deletes through the existing transaction delete path (the one `DELETE /me/personal/transactions/:id` uses) so balance caches, sync deletions, tags and links stay right; it never writes raw SQL around them.

## 9. Cost (Cloudflare free plan) **(my call; numbers checked during planning)**

| Action | Queries | Rows written |
|---|---|---|
| Check step (per part of ≤ 200 rows, read only) | ~8: switch, mappings/names, exact-repeat keys (`IN`), seen tombstones, duplicate candidates by date range (transactions, waiting items, group expenses paid, group payments in and out) | 0 |
| Send a part (≤ 50 rows) | ≤ 40: import row update, multi-row inserts of items, import-item links and flags, counter | ~3 per row (item, link, flag if any) |
| Confirm | #118 batch confirm, ≤ 15 items per request | ~6 per item (transfer ~8) |
| Undo (per part of ≤ 15 transactions) | ≤ 45 | ~4 per transaction (deletes, sync deletion, cache) |

A 2,000-row file ≈ 6,000 rows written to arrive and ≈ 12,000 to confirm: about 18% of the app's daily 100,000. **Allowance: 2,500 rows imported per user per day, and 6,000 per day across the whole app** (both counted when sent, in `personal_capture_counters`), so import plus the confirms that follow stay well inside the shared 100,000 even on a busy day; the check step refuses up front and offers the first part that fits. Confirm and undo are not counted (they are owner taps, already chunked). **(my call)** Reads stay far below 5,000,000.

## 10. Tests (beyond unit tests for every parser and rule)

- Parsers (`@cc/core`): number styles (`1.245.000`, `1,245,000.50`, `₫`, `đ`, `VND`, `$`, negatives, parentheses), dates (`dd/mm/yyyy`, `yyyy-mm-dd`, Excel serials, invalid dates), signed vs in/out columns, header guessing in VI and EN.
- The owner's sheet as a fixture (anonymised): imports with correct dates and amounts, types, transfers, the SSISCA buy with 25.3 units, the USD row; rows already present (seeded transaction, captured item, group payment made) are flagged. (done-when 1)
- Same file twice → second import sends nothing; also after undo of the first, re-import works. (done-when 2)
- A deliberately messy file → every unreadable row reported with its reason, none silently dropped. (done-when 3)
- Undo removes every confirmed (incl. edited, transfer both legs, trade) and waiting row; wallet balances and holdings return to before. (done-when 4)
- Type conflict (confirmed expense vs imported transfer): flagged "Khác loại", each of the three choices works, and undo after "Dùng bản trong sheet" brings the original expense back.
- Group payment made + matching bank row → flagged, "same" changes nothing; payments received behave as before.
- Allowance: a file over the day's allowance is refused before any write.
- Mapping and name choices remembered for a second file with the same headers.
- Personal switch off: no import entry point on screen, every import route refused (rule 5). Second account cannot see, send to, or undo another user's import (rule 6).
- The file content is not sent to the server beyond mapped fields (request body check).
- `npm test`, `npm run typecheck`, `npm run lint`, Playwright `golden-path` and `walkthrough` pass.

## 11. Left to the builder

Component structure; the xlsx library (lazy-loaded, browser-only, no server use); route names (under `/me/personal/imports`, guarded by `requirePersonal`); exact part sizes within §9's limits; header-guess word lists; the normalisation for name keys (reuse `foldVi`); exact Vietnamese copy (every new line `// REVIEW`); how the inbox list route filters by import; screen look via `/impeccable` with the owner.
