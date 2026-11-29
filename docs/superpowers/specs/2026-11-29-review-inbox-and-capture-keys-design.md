# Review inbox, duplicate flagging, capture keys and message learning

Date: 2026-11-29 · Issue: [#118](https://github.com/NguyenVuNhan/Coin-crew/issues/118) (Phase 2 · Stage 2 · sub-task 07 of 12; epic #55) · Blocked by #117 (closed) · Blocks #119, #120, #121.

Builds on: `2026-11-13-phase-2-personal-money-breakdown-design.md` (D5 one inbox, D9 capture key), `2026-11-16-wallets-and-transactions-design.md` (#113: `source`, `external_ref`), `2026-11-21-group-shares-in-spending-book-design.md` (§4.7, the principle for bank capture and group rows), `2026-11-27-recurring-transactions-design.md` (#117: the "to confirm" list, `personal_planned_items`).

Research: `docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md` (notification samples from 19 Vietnamese banks and wallets, collected 2026-11-29). Mockup from the brainstorm (throwaway): `.superpowers/brainstorm/753-1795948377/content/inbox-batches.html` (option A chosen).

Lines marked **(owner)** were decided or confirmed by the owner in the brainstorm on 2026-11-29. Lines marked **(issue)** come from issue #118. Lines marked **(my call)** were proposed by the writer and not answered; the owner may overrule them.

> **The 11 Phase 2 rules in issue #118 apply unchanged.** In short: additive migrations only (new tables and indexes; never a column on an existing Phase 1 table); do not edit the group money code listed in the issue or `libs/api/auth/src/device.ts`; never edit or delete an existing test; at most 50 queries per request and stay inside the daily row limits (100,000 written, 5,000,000 read); nothing new is visible or reachable with the personal area off; personal data is private; hand-written SQL migrations; money is whole numbers in the smallest unit; no push, SMS or email about personal money; do not use the name "ledger"; same screens in `apps/web` and `apps/zalo`.

---

## 1. Intent

Today the owner pays by QR transfer, Apple Pay, Samsung/Google Wallet or a card linked in Shopee or Grab, and types each payment into CoinCrew one or a few days later, opening the bank app to find the amount and time. **(owner)**

The inbox removes that chore. Payments arrive by themselves (sent by outside tools: an iPhone Shortcut, an Android automation app, a spreadsheet upload), wait in one list, and are already guessed: wallet, category, merchant. The owner reviews them in a batch and confirms with a tap. **(owner)**

Two more things make it work after a few days away **(owner: "both")**:
- **Help remembering** what an old payment was: the exact time, the merchant as the bank wrote it, and a clue from the owner's own history ("last 5 times at GRAB FOOD you chose Ăn uống").
- **A nudge** when items have waited too long, inside the app only.

And it **learns the bank's message format** **(owner, part of #118)**: outside tools send the raw notification text; CoinCrew reads it, and each confirmation teaches it that bank's message shape, so the next message is read correctly. New banks and changed formats are learned the same way, with no code change. **(owner asked; mechanism in §6)**

## 2. Goals, non-goals, anti-goals

### Goals
1. One list ("Chờ xác nhận") holding both outside items and #117's planned items, grouped by day, newest day first. **(owner: same list; option A)**
2. Confirm in one tap; fix then confirm; dismiss; restore a dismissed item for 30 days. (issue req. 2, 3; owner: few days)
3. Batch confirm per day: "Xác nhận N khoản ổn" on each day header; select mode across days. **(owner: per batch, option A)**
4. Nothing counts until confirmed. (issue req. 5)
5. A waiting count on the Sổ chi tiêu home screen that becomes more noticeable after 3 days. (issue req. 6; owner: nudge; 3 days my call)
6. Merchant memory: wallet and category guessed from the owner's past choices for that merchant, with a time-of-day clue; visible and deletable. (issue req. 7; owner: remember)
7. Duplicate flags against confirmed transactions, other waiting items, group expenses the owner paid, and group payments received; resolved "same" or "different". (issue req. 8–10)
8. Capture keys and one endpoint, safe to repeat, rate-limited, key can only add. (issue req. 11–16)
9. Message learning per bank (§6). **(owner)**
10. Credit card check: an optional credit limit per wallet; the remaining credit in a message is compared with CoinCrew's figure. **(owner: "it would help if it calculates correctly")**
11. "Link to a bank" on the wallet **edit** form; on create, picking a bank icon links the wallet to that bank silently (issue req. 18; owner, 2026-11-29).
12. Raw text privacy. (issue req. 17)

### Non-goals
- The spreadsheet upload (#119), the Apple Shortcut (#120), the Android recipe (#121). This ticket gives them the endpoint and the parser they send to.
- CoinCrew reading email, SMS or notifications itself; automatic confirmation; push, SMS or email reminders. (issue; rule 9)
- Sending message text to an AI service. **(my call: free, private, explainable; owner did not object)**
- Learning amounts in foreign currency into VND rates from a feed (rule 9: no market price feeds).

### Anti-goals (a failure even if it works)
- A waiting item moving any balance, report, budget "spent" or holding.
- The app dropping an item on its own, except an exact repeat (same source and outside reference).
- A capture key reading anything, confirming, or touching groups or any other part of the account.
- A real card number, balance or raw message kept after the item is resolved (except the masked last 4 digits used to pick the wallet, §6.6).
- The credit card check nagging about money still on its way.
- "Confirm all that look fine" confirming something the owner would have wanted to look at (a duplicate, a foreign-currency item, an item from a message shape the app has not learned yet).
- Machine calls filling the `devices` table.

## 3. Decisions

| # | Decision | Source |
|---|---|---|
| I1 | **One list.** Outside items and #117 planned items share the "Chờ xác nhận" screen and one count; each row shows its source ("Lặp lại", "Apple Pay", "VCB", "Sheet"). #117's home row (`book-recurring-row`, "Định kỳ & chờ xác nhận", link to `/recurring`) **stays unchanged**; its badge (`book-recurring-count`, "N chờ") counts every waiting item, recurring and outside. Tapping the badge opens the inbox; the row still opens `/recurring`. | owner (same list; keep the row, 2026-11-29) |
| I2 | **Storage reuses `personal_planned_items`** (a Phase 2 table, so new `kind` values are allowed): outside items are `kind = 'capture'`, `ref_key` = `<source>:<external_ref>` (or a hash of the normalised raw text and arrival minute when no reference is given), `draft` = the parsed values, `meta` = parse details (template id, confidence, flags). The existing unique key on (user, kind, ref_key) gives "sent twice → stored once". Extra data lives in new tables (§8). | my call |
| I3 | **Grouped by day**, newest day first; within a day newest first. Each day header: "N khoản" and "Xác nhận K khoản ổn" when K > 0. Items needing a look stay unticked. | owner (option A) |
| I4 | **"Looks fine"** = parsed by a trusted template (§6.5) or sent with explicit fields by a trusted source; wallet and category both guessed (from merchant memory, account hint or rule); no duplicate flag; currency equals the wallet's currency; amount > 0. Planned items from #117 with a full draft count as fine. Everything else needs a look. | my call (owner: "looks right") |
| I5 | **Tap** opens the existing entry form pre-filled (wallet, category, amount, date and time, note, tags, or switch to a transfer) with "Xác nhận" as the save button. #117 planned items keep their current confirm/edit flow. | issue req. 2; my call (reuse the form) |
| I6 | **Dismiss** by swipe or long-press menu, with an optional reason: "Không phải giao dịch" (teaches §6), "Trùng" (no teaching). Dismissed items sit in a folded "Đã bỏ qua" section for 30 days, then are deleted. Restore returns the item as it was (minus raw text). | issue req. 3; owner (few days); 30 days my call |
| I7 | **Missed-dismiss hint:** when the owner types a transaction by hand that matches a dismissed item (same amount, within ±1 day), the form shows "Bạn đã bỏ qua một khoản giống vậy ngày D/M, khôi phục?" `// REVIEW` | owner ("until I realize it and correct in later transaction"); wording my call |
| I8 | **Home count:** the I1 badge; quiet style while every item is under 3 days old, `bg-warning-soft` once one is older. Inbox rows older than 3 days show "chờ N ngày". | owner (nudge, keep the row); 3 days my call |
| I9 | **Help remembering:** each row shows amount, date and time, merchant as received, source, guessed wallet and category. The form shows one clue line from merchant memory ("5 lần gần nhất ở GRAB FOOD: Ăn uống"; a time-of-day variant when the choices differ by time). | owner |
| I10 | **Foreign currency** is accepted and marked "Ngoại tệ". Confirming onto a wallet in another currency asks for the wallet-currency amount, pre-filled with an estimate from the last rate the owner used for that currency pair, marked as an estimate; the original amount and currency stay in the note. Never "looks fine". | owner (accept; mostly VND, VCB abroad); estimate my call |
| I11 | **Zero or negative explicit amounts are refused** at the door with a clear error. A raw-text item where no amount could be read is accepted with "Cần nhập số tiền" `// REVIEW` (or folded as "probably not a payment" when §6 says so). | my call |
| I12 | **Raw text** is stored in its own table, readable only by the owner, deleted when the item is confirmed or dismissed, and after 60 days for items left waiting. Items themselves never expire. | issue req. 17; owner (nothing disappears); 60 days my call |

### Duplicates

| # | Decision | Source |
|---|---|---|
| D1 | **Exact repeat** (same user, source and outside reference) is stored once; the second call answers success with the same item id. The only automatic drop. Confirmed and dismissed item rows keep their `ref_key`; when a dismissed row is deleted after 30 days, its `ref_key` moves to a small `personal_capture_seen` table kept for 1 year, so a retried Shortcut or an overlapping sheet (#119) still answers `duplicate: true` instead of re-adding. | issue req. 9, 14; tombstone my call |
| D2 | **Likely duplicate** of an incoming item: same amount in the same currency, wallet equal or either side unknown, time within **±1 day** for card/transfer items (or within 10 minutes when both sides carry a time and come from capture). Compared with: confirmed personal transactions, other waiting items, group expenses the owner paid in full (full amount), and payments the owner received in a group (incoming items). | issue req. 8, 10; owner (group case); windows my call |
| D3 | **Either order:** a flag is also raised when a matching transaction appears after the item (a hand-typed transaction or a new group expense). Checked when the inbox list is read, not by a background job. | my call |
| D4 | **Resolve:** the two are shown side by side. "Cùng một khoản": keep the existing transaction (or the older waiting item), copy in what the other adds (exact time, merchant text, a wallet when the kept one has none or sits on the default wallet) and resolve the incoming item as `dismissed` with reason "same". "Khác": clear the flag; keep both. Unresolved, both stay. | issue req. 9 |
| D5 | **Group rows follow #114 §4.7:** on "same", the group expense stays, and the captured item is marked "already in a group" and changes nothing; if the captured item knows the wallet, the group row moves to that wallet through the existing per-user link table (the same move the row sheet offers). | #114 §4.7 (owner); wallet move my call (owner: "looks right") |
| D6 | **Foreign-currency items** are compared only with items of the same currency and amount; an estimated VND figure never matches. | owner (abroad case); my call |

### Capture keys and the endpoint

| # | Decision | Source |
|---|---|---|
| K1 | **Keys** are created in Sổ chi tiêu settings ("Khoá nhập tự động" `// REVIEW`), named, shown once with a copy button. Format `cck_` + 32 random bytes in base64url; only a SHA-256 hash is stored, plus the last 4 characters for display. Listed with name, created date, last use; revocable at once. At most 10 active keys per user. | issue req. 11; format and cap my call |
| K2 | **A key can do exactly one thing:** add an item to its owner's inbox. Every other route rejects a capture key (it is not a session token, so the session guard already refuses it; tests prove each forbidden action). | issue req. 12 |
| K3 | **Endpoint:** `POST /api/capture/items`, header `Authorization: Bearer cck_…`. Body (JSON): `source` (required: `apple_pay`, `google_wallet`, `android:<package>`, `sheet`, `shortcut`…), `raw_text` (title and body joined by a newline), `external_ref`, `amount` (string or integer in the smallest unit), `currency`, `occurred_at` (ISO 8601), `merchant`, `wallet_hint` (card or account name), `direction` (`out`/`in`). Either `raw_text` or `amount` is required. Explicit fields win over parsed ones. Unknown fields are ignored. Max body 8 KB; `raw_text` max 2,000 characters. | issue req. 13; owner (raw text); field names my call |
| K4 | **Errors** are JSON `{ error: { code, message } }` with a one-line Vietnamese-first `message` a Shortcut can show: 400 `BAD_INPUT` (names the field), 401 `BAD_KEY` (unknown or revoked), 403 `PERSONAL_OFF`, 413 `TOO_LARGE`, 429 `RATE_LIMITED` (with `retry_after`). Success: 200 `{ id, duplicate: boolean }` with no other account data. | issue req. 13, 15 |
| K5 | **Limits:** 30 items per key per minute and 300 per key per day; also 1,000 per user per day across keys. Counted in a small counter table (one upsert per call). | issue req. 15; numbers my call |
| K6 | **Mounting:** the capture routes are registered in `apps/api/src/app.ts` **before** `app.use('/api/*', deviceMiddleware)` so the device middleware never runs for them; `device.ts` is not changed. No cookies needed. A test proves no `devices` row is written. | issue req. 16 |
| K7 | **Personal area off → refused** (403) using `isPersonalAreaOn` from `@cc/api-auth/personal` (the shared guard's check), called with the key's owner. Key management routes use `requirePersonal` as usual. | issue req. 16; rule 5 |

### Credit card check

| # | Decision | Source |
|---|---|---|
| C1 | **Optional credit limit** ("Hạn mức tín dụng" `// REVIEW`) on an everyday wallet, stored in a new table keyed by wallet. The limit is used **only** by the check (C2, C3); wallet screens, totals and reports do not change in this ticket. | owner (credit card); scope and storage my call |
| C2 | **The check:** when a parsed message carries remaining balance or available credit for a wallet, compare it with CoinCrew: available credit = limit + wallet balance (balance ≤ 0); for a normal account, the balance. Differences up to 1,000₫ are ignored. | owner |
| C3 | **No nagging:** the prompt "VCB báo X, CoinCrew tính Y" `// REVIEW` with "Sửa số dư" and "Bỏ qua" appears only when that wallet has no waiting items left and the gap is still there; card holds and late refunds settle first. Fixing writes one adjustment entry the same way #114 §4.5 does (`source = 'adjustment'`, `exclude_from_reports = 1`). Only the latest reported figure per wallet is kept (one row, overwritten). | owner; mechanism my call |

## 4. Screens

All screens are phones first at 375px, Vietnamese first, English second; new Vietnamese lines are marked `// REVIEW`. Use the wrappers in `libs/web/ui` (`Sheet`, `Button`, `Pill`, `Amount`, `Snackbar`, `InlineError`, `Skeleton`) and theme colours only. Run `/impeccable` to shape the screens before building (issue "How to work").

1. **Sổ chi tiêu home:** #117's row unchanged; its badge counts all waiting items and opens the inbox (I1, I8). The test `recurring-home-row.test.tsx` must keep passing as is.
2. **Inbox ("Chờ xác nhận"):** day groups with batch buttons (I3), rows (I9), flags as `Pill`s ("Có thể trùng", "Có thể đã có trong nhóm <tên>", "Ngoại tệ", "Chưa quen", "Cần nhập số tiền"), select mode, a folded "Có thể không phải giao dịch" section (§6.4), a folded "Đã bỏ qua" section (I6). After a batch confirm, a `Snackbar` says how many were saved; there is no undo (a confirmed item is an ordinary transaction and can be edited or deleted as usual), so learning never has to be reversed. **(my call)**
3. **Item form:** the existing entry form, pre-filled, with the clue line (I9), the estimate note for foreign currency (I10), and a "Xem tin gốc" (show original message) link while raw text exists.
4. **Duplicate sheet:** side by side, "Cùng một khoản" / "Khác" (D4).
5. **Settings → "Khoá nhập tự động":** keys list (K1), create sheet with the one-time key display, revoke confirmation. A second section "Đã học" `// REVIEW` lists message patterns per sender, cards (masked last 4 → wallet) and merchant choices, each deletable.
6. **Wallet form:** the credit limit field (C1). Create form: no "Liên kết ngân hàng" text (the existing test at `category-icon-and-wallet-form.test.tsx:109` stays green); choosing a bank icon (`bank:<code>`) sets `personal_wallet_options.linked_bank_code` to that bank. Edit form: a "Liên kết ngân hàng" row to pick or clear the bank. **(owner)**
7. **Wallet:** the credit check prompt (C3).

Tests select by `fsl-*` classes and `data-testid`. The owner must be able to clear ten waiting items in well under a minute (issue "done when"): ten fine items in one day is one tap plus undo time.


### 4a. Screen brief (shaped with /impeccable, owner-confirmed 2026-11-29)

Mockup (throwaway): `.superpowers/brainstorm/753-1795948377/content/inbox-screens-v1.html`. Mode: Operate.

- **Phone:** header "Chờ xác nhận" with "Quy tắc định kỳ ›" link and a line "N khoản · cũ nhất D ngày". One white `rounded-xl` group per Vietnam day, newest first; day header "Hôm nay · 29/11 · N khoản" with a primary pill "Xác nhận K khoản ổn" on the right (hidden at K = 0).
- **Row:** category icon circle, merchant as received (one line, ellipsis), sub line "19:40 · VCB · <wallet> · <category>", amount `tabular-nums` (Lychee out, Leaf in), flag pills under the text (Turmeric `bg-warning-soft` for "Có thể trùng", "Ngoại tệ · cần số VND", "chờ N ngày"; Muted for "Chưa quen · kiểm tra"). Row actions per DESIGN.md (swipe on touch, hover tools with a mouse): "Bỏ qua", "Xác nhận".
- **Quick sheet** (tap a row; `Sheet` wrapper) **(owner)**: big amount (editable), date-time and source, the clue line in a Jade Mist block, wallet and category as tappable chips (pickers reuse the entry form's), full-width "Xác nhận", links "Sửa thêm" (opens `/entries/new?planned=<id>`), "Xem tin gốc", "Bỏ qua". Duplicate items: two stacked cards (new item; existing transaction or group expense) with "Cùng một khoản" (primary) and "Khác, giữ cả hai" (secondary) instead of the chips. Foreign currency: a Turmeric note with the estimated VND amount, editable.
- **Computer ≥1024px** **(owner: list + side panel)**: days list left (~440px), the selected item's sheet content in the right panel; ↑/↓ move, Enter confirms, after confirm the next item is selected.
- **Below the days:** folded "Có thể không phải giao dịch · N" and "Đã bỏ qua · 30 ngày · N", rows with "Khôi phục".
- **States:** EmptyState "Chưa có khoản nào chờ" with a link to capture-key settings; Skeleton rows while loading; InlineError on failure; batch results in a Snackbar ("Đã xác nhận 8 khoản, 1 khoản lỗi").


### 4b. Card review mode on phones (critique follow-up, owner-confirmed 2026-11-29)

- **Phones (<1024px) open the inbox in card mode** when anything waits **(owner)**; "Xem danh sách" (top right) switches to the day list and the choice is remembered on the device. Computers keep list + side panel.
- **Order:** oldest first **(my call)**. Header "Chờ xác nhận · 2/20" with a thin progress line.
- **Card:** source and time, merchant as title, large amount, clue line; wallet and category chips plus a row of the 4 recent categories as one-tap chips; flags inside the card (duplicate compare, foreign-currency VND field).
- **Actions (buttons only, owner):** full-width "Xác nhận" and secondary "Để sau" in thumb reach; "Để sau" leaves the item waiting and moves on **(owner)**; small links "Bỏ qua", "Sửa thêm", "Xem tin gốc". When confirm isn't possible, one line above the button says why ("Chọn danh mục để xác nhận").
- **Batch:** when K items look fine, a banner "K khoản ổn · Xác nhận hết" at the top.
- **End:** "Xong hết!" with the count confirmed, "M khoản để sau · Xem lại" when any were skipped, and "Về sổ chi tiêu". Different from the first-run empty state.
- **First-use speed (critique P1):** the 4 recent-category chips also appear in the quick sheet and side panel; where the day batch button is missing, a hint "Xác nhận 3 lần để CoinCrew nhớ mẫu này"; on phones in list mode the sheet opens the next item after confirm or dismiss ("2/20").

## 5. Merchant memory and wallet guess

- **Merchant key:** the merchant text upper-cased, ASCII-folded, with digit runs, `*` and trailing city or branch words removed (`GRAB*FOOD 8821 HCM` → `GRAB FOOD`). **(my call)**
- **Memory:** per (user, merchant key) the counts of chosen category and wallet, split into four time-of-day buckets (morning, midday, evening, night, Vietnam time). The guess is the most chosen in the item's bucket, else overall. Updated on every confirm (one upsert). Deletable in settings. (issue req. 7)
- **Wallet guess order:** explicit `wallet_hint` matched to a wallet name → account hint from §6.6 → a wallet linked to the sender's bank (§4.6) → merchant memory → none.
- **Category guess:** merchant memory → none. (No hard-coded merchant list.)

## 6. Message learning **(owner)**

Pure TypeScript in `@cc/core` (no I/O, fully unit-tested against the research samples), called by the endpoint and by confirm. Patterned on Drain-style log template mining.

### 6.1 Normalise
Join title and body with `
`; Unicode NFC; replace U+00A0, U+202F, U+2007 with a space; collapse spaces; keep a parallel ASCII-folded, lower-case copy for cue matching; split `;` between a date and a time; drop known footer noise (hotline "LH …", "║ Thông báo …"). (research §3.3)

### 6.2 Tokenise
Types: `WORD`, `SEP` (newline, `|`), `MONEY` (value in smallest unit, sign, currency, has-decimals), `INT` (plain digits: references, hotlines), `ACCOUNT` (masked or long digit runs after TK/STK/thẻ/card, or with `*`/`x` masks), `DATE`, `TIME`, `TEXT` (free text spans after a memo cue). A number is `MONEY` only with a currency (VND, VNĐ, đ, ₫, USD…), a sign with grouped thousands, or a money cue right before it. Separators: `85,000` and `85.000` with 3-digit groups are VND thousands; 2 decimals are a fraction (foreign currency, or `.00` on VND). Dates: DD/MM/YY(YY), and MM/DD/YYYY only when a template learned it (BIDV USD). (research §3.2–3.3)

### 6.3 Skeleton and fingerprint
Replace values with typed blanks; keep `WORD`, `SEP`. Fingerprint = hash of (source, skeleton). Every message of one shape from one sender shares it.

### 6.4 First guess (no template)
Blocklist first (OTP, mã xác thực, dư nợ, hạn thanh toán, sao kê, đăng nhập, ưu đãi, khuyến mãi, voucher, bảo trì …) → "probably not a payment" (folded section, never deleted). Otherwise cue words from research §3.3: amount cues, balance cues, memo cues; direction from the sign or verbs (thanh toán, chuyển, chi, trừ, ghi nợ → out; nhận, nạp, hoàn, ghi có → in). A signed MONEY after a balance cue is the balance, not the amount (VIB). Cues are weak: a learned template for the sender always wins (ACB's `GD:` is the memo). The item is marked "Chưa quen".

### 6.5 Learning on confirm and dismiss
On confirm the true values are known. Bind roles to blanks: the MONEY equal to the confirmed amount (or the original foreign amount) → `amount`; another MONEY after a balance cue or left over → `balance` (or `available_credit` when the wallet has a limit); ACCOUNT → `account` (§6.6); the TEXT span → `merchant`; DATE/TIME → `when`; direction from the confirmed type. Save the template (skeleton, roles, kind `payment`/`incoming`) or update its counts. Dismiss with "Không phải giao dịch" saves the kind `not_payment`. Dismiss as duplicate teaches nothing.

**Trust:** each template counts uses and corrections. Trusted after 3 confirmations in a row with no field corrected; a correction resets the streak and rebinds the corrected role. Only trusted templates make an item "look fine" (I4).

### 6.6 Account hints
The ACCOUNT value is reduced to its last 4 digits and stored as (user, source, last4) → wallet, set when an item is confirmed onto a wallet. This is the only digit data kept. **(my call)**

### 6.7 Matching
Exact fingerprint → read with the template. Otherwise align against the sender's templates (at most 20 per sender) token by token, respecting `SEP`; at ≥ 80% of fixed tokens matched in order, read with it and, on confirm, widen it (differing stretch becomes a `TEXT` blank). Below that → §6.4. Templates unused for 180 days are deleted. **(my call: thresholds)**

### 6.8 Fixtures
Every sample in the research document becomes a unit test fixture (marked verbatim or reconstructed). The owner will add real VCB foreign-currency and Apple Pay samples later; they slot in as fixtures with no design change. **(owner: later)**

## 7. Who can do what

| Caller | Can |
|---|---|
| Owner (session, personal on) | Everything in §4 for their own data. |
| Capture key (valid, owner's personal on) | `POST /api/capture/items` only. Response reveals only the new item id and a duplicate flag. |
| Anyone else (other users, group members, guests, revoked key, owner with personal off) | Nothing: 401/403/404, nothing new on screen. Tests from a second account and with the switch off. |

## 8. Data (migration `0041_personal_capture.sql`, all new tables, schema.ts in step by hand)

- `personal_capture_keys` (id, user_id, name, key_hash unique, last4, created_at, last_used_at, revoked_at).
- `personal_capture_raw` (item_id → planned item, user_id, raw_text, expires_at). Deleted on resolve; swept daily by the existing scheduled job.
- `personal_capture_templates` (id, user_id, source, fingerprint, tokens JSON with roles — fixed words and blank types only, kind, uses, corrections, streak, last_used_at; unique user+source+fingerprint).
- `personal_capture_accounts` (user_id, source, last4, wallet_id; primary key on the first three).
- `personal_merchant_memory` (user_id, merchant_key, bucket, category_id, wallet_id, count, updated_at).
- `personal_capture_flags` (item_id, match_kind `transaction|item|group_expense|group_payment`, match_id, created_at; resolved flags deleted).
- `personal_capture_seen` (user_id, ref_key, seen_at; primary key user+ref_key) for D1.
- `personal_capture_counters` (key_id or user scope, window, count) for K5.
- `personal_wallet_credit` (wallet_id, user_id, limit, reported_value, reported_at).

Confirmed items become ordinary `personal_transactions` rows with `source` set (`capture_apple_pay` etc.) and `external_ref`, whose existing unique index keeps confirmed items single too.

## 9. Cost per action (Cloudflare free plan)

| Action | Queries | Rows written |
|---|---|---|
| Capture POST (known template) | ~12: key, owner switch, counter, idempotency insert, templates for sender, account hints, merchant memory, duplicate candidates (transactions, waiting items, group expenses paid, group payments received), raw insert, flags | ~5 |
| Inbox list | ~6 (items, raw existence, flags, late-match check D3, wallets/categories via existing cache) | 0–N flags |
| Confirm one | ~10 (existing write path + template, memory, account hint, raw delete, item update) | ~6 |
| Batch confirm | client sends at most 15 items per request to stay under 50 queries; more are chunked | ~6 per item |

At the per-user cap (1,000 items a day) that is about 5,000 rows written by capture plus confirms, about 5–11% of the app's daily 100,000 for one extreme user; a normal day (10–30 items) is well under 1%. **(my call; issue req. 15)**

## 10. Tests (beyond unit tests for every rule above)

- A client holding only a capture key can add an item, and fails on: reading any route, confirming, dismissing, key management, groups, personal routes (one test each). (issue)
- Same item twice → one item, second call `duplicate: true`. (issue)
- A waiting item changes no balance, report, budget or holding; after confirm it does. (issue)
- A matching item is flagged and resolved both ways; group expense case per D5. (issue)
- Revoked key refused immediately. (issue)
- No `devices` row from capture calls. (K6)
- Personal switch off: key refused; nothing visible or reachable on screen or API. (rule 5)
- Second account cannot see or touch items, keys, templates, memory. (rule 6)
- Raw text gone after confirm, dismiss, and expiry.
- Parser fixtures from the research document (§6.8).
- Existing Playwright `golden-path` and `walkthrough` pass; `npm test`, `npm run typecheck`, `npm run lint` pass.

## 11. Resolved with the owner (2026-11-29)

- **Home row:** keep #117's row; its badge counts every waiting item and opens the inbox (I1).
- **Link to a bank:** edit form only; on create, a bank icon links silently (§4.6).

## 12. Left to the builder

Component structure, query shapes, exact copy (all new Vietnamese lines `// REVIEW`), token alignment details within §6.7's thresholds, the counter table's window encoding, and how the inbox reuses #117's planned list code. A `capture` handler is registered in #117's `plannedKinds`, so `POST /me/personal/planned/:id/confirm` confirms capture items too, and `GET /me/personal/planned` keeps returning every waiting item (the home badge counts from it; `RecurringScreen` already shows only #117's kinds). The inbox gets its own enriched list route. **(my call, revised while planning)**
