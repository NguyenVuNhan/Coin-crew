# More ways to import, and an audit against the bank

Date: 2026-12-31 · Status: written design, waiting for the owner to read it. Nothing is built.

Builds on: `2026-11-30-spreadsheet-import-design.md` (#119: import, repeats, undo), `2026-11-29-review-inbox-and-capture-keys-design.md` (#118: inbox, duplicate rule, shop memory). Related, on other branches: `2026-12-31-data-sharing-choice-design.md` (`docs/data-sharing-choice`) and the offline reader trial (`test/offline-picture-reader`, `experiments/offline-reader/REPORT.md`).

**(owner)** = said or agreed by the owner in this brainstorm. **(my call)** = chosen by the writer; the owner may overrule it. All examples are made up.

> The standing Phase 2 rules still apply: additive hand-written migrations (new tables and indexes only), existing tests stay as they are, the listed group money code is not edited, at most 50 queries per request and within the daily limits, nothing visible with the personal area off, personal data private, money in whole smallest units, and no push, SMS or email about personal money.

## 1. Why

The owner sometimes forgets to enter transactions for a few days. Gemini collects many from email, but not every payment sends one. So they open the Vietcombank app, scroll through its notifications, compare them by eye with CoinCrew's "View all" page, and type in what is missing. **(owner)**

Three things make that hard **(owner)**:
- the bank's note means nothing, because some shops fill in their own code;
- money arrives and they don't know who sent it or why;
- the transaction is too old to remember. They then save it as Other and update it once they find out.

Even with a perfect import they would still go back to check that each transaction was recorded correctly and which ones belong to groups: "In short: audit". **(owner)**

**So the job is not only bringing transactions in. It is showing that CoinCrew and the bank agree, and exactly where they don't.**

## 2. Goals, non-goals, anti-goals

### Goals
1. One import page with four ways in: pictures or video, bank statement PDF, spreadsheet, automatic import. **(owner)**
2. Show only what is missing. What CoinCrew already has stays out of the way but can be opened. **(owner)**
3. An audit page: every bank line beside its CoinCrew record, with group links and differences. **(owner)**
4. Help with unclear notes, unknown senders and old transactions, and "I don't remember, save as Other". **(owner)**
5. Pictures, videos, PDFs and passwords never leave the device. **(owner: Google must not see them; extended to "nobody" my call)**
6. A monthly statement closes the month. **(owner: the bank has already audited it)**

### Non-goals
- Reading pictures with an outside AI, even as a fallback.
- Changes to spreadsheet import or to the Gemini instruction.
- Matching one bank line to several records, or several lines to one record. **(my call)**
- Proving that a category is right. The app can only show it beside the bank's words.
- Foreign-currency statements in the first versions. Such a line follows the inbox's existing foreign-currency rule.

### Anti-goals (a failure even if it works)
- Saying "all there" when something is missing. A wrong match hides a payment, so an unsure match is never counted as matched.
- A misread amount saved without anyone seeing it.
- Recording a friend's payment without the owner's tap, or for the wrong friend.
- A picture, PDF, password, balance or full account number on the server or in a log.
- Text read from a picture or PDF going to Gemini, Groq or the sample sheet.

## 3. Order of building

| Step | What | Why here |
|---|---|---|
| 1 | Import page, with automatic import moved in | Small; every later step hangs off it |
| 2a | Vietcombank screenshots: missing list, audit, save as Other | **The first version the owner can really use.** A statement only comes monthly, or by asking at the bank, so it can't help after a few days **(owner)** |
| 2b | Screen recordings of the same list | The owner already records while scrolling **(owner)**. Same flow, plus choosing still frames, which is untested. If that fails, 2a still stands on its own |
| 3a | Receipts | Adds names to unclear lines |
| 3b | TPBank and VPBank lists | Needs real samples; both apps are on the iPhone |
| 4 | Statement PDFs, also locked | Monthly check; needs a real sample file |

Each step gets its own plan and pull request, or several. The owner said they can give more feedback only after using it, so **stop after step 2b and collect that feedback before planning step 3**.

## 4. The import page

`/import` ("Nhập giao dịch" `// REVIEW`, "Import transactions"), web and Mini App, phones first.

- **Catch up now:** Pictures or video · Bank statement · Spreadsheet
- **From now on:** Automatic import, with its state ("On. Last one arrived today, 08:20" / "Off")

Rules **(my calls unless marked)**:
- The import button on the spending page (`/trips`) and both import links in the inbox open this page. In the settings menu, "Auto-import keys" and "Import from spreadsheet" become one row, "Import". **(owner: merge the keys in)**
- `/inbox/import` and `/settings/capture` with its two setup pages keep their addresses; bookmarks and the setup guides use them. Their back buttons lead to `/import`.
- Under the list: earlier imports of every kind, each with its audit and undo. This replaces the list at the bottom of the spreadsheet page.
- A way in that isn't built yet is not shown. Step 1 shows Spreadsheet and Automatic import only.
- Use existing parts: `GroupedList`, `Item`, `Icon`.

## 5. Pictures (step 2a)

### 5.1 On the phone

1. **Choose** one or more pictures. `pickFile` in `@cc/web-platform` takes one file today; add a `pickFiles` beside it.
2. **First time only:** say how large the reader is ("about 24 MB, once") before downloading it. The reader is served from CoinCrew's own address and kept on the device. It is loaded only here and never adds to the app's normal start.
3. **Read** in a worker, with progress ("12 transactions found so far"), Cancel, and the line "Read on this phone. Your pictures are not uploaded."
4. **Join** the pictures (5.3), **check** the balances (5.4), then ask the server what is missing (§6).

The original pictures stay in memory until the import is finished or closed, so small crops can be shown. They are not saved. If the page is closed before "Save", the reading starts again; nothing has been written.

**The reader:** the trial's pair, PP-OCRv6 small detector with the English PP-OCRv5 recogniser on onnxruntime-web.

| Known | Unknown |
|---|---|
| Every amount, date, time and code right in seven made-up pictures on a PC | Whether every amount was right on the owner's phone |
| Samsung S26 Ultra, Chrome, WebGPU: 5.9 s first load, 23.8 MB, 1.7 s per picture, 58 MB memory | The iPhone: speed, memory, WebGPU |
| Accents are often lost or wrong | Heat and speed over many pictures |

So amounts, dates, times and codes may be relied on; Vietnamese words may not. Compare words only with accents folded away, and show them as read.

### 5.2 One line

The parser is pure code and must run in the browser, so it belongs in `@cc/core-capture`, not `@cc/api-domain`. It uses each text box's position to group boxes into cards. One parser per bank layout; the first is the Vietcombank "Biến động" list.

A line has: date and time, account or card (last 4 digits only), signed amount, currency, balance after **or** remaining limit, code, the bank's words, and the certainty of each number.

- A card cut off at a picture's edge is dropped unless another picture shows the whole card.
- **Unsure amount:** certainty below a threshold, more than one possible reading, or a failed balance check. It shows a crop of the picture beside an amount field, and cannot be saved until the person confirms it. **(my call; owner: "looks right")** Set the threshold from real screenshots; start at 90%.
- A picture with no known layout is named and skipped: "Couldn't read picture 3." It never blocks the others.

### 5.3 Joining pictures

Lines from overlapping pictures are the same when they have the same account, code, time and amount. With no code, use account, time, amount and balance after. Two equal payments with different codes or balances stay two lines.

### 5.4 Balance check

For neighbouring lines of one account: earlier balance + later line's signed amount = later balance. When it fails:

| Where the two lines were seen | Meaning | What happens |
|---|---|---|
| Next to each other in one picture | Nothing can be missing between them, so a number was misread | Both amounts become unsure (5.2) |
| Not next to each other in any picture | Something is missing between them | A **gap**: date, from, to, and the unexplained amount, with "Add a picture of that time" |

This runs on the device. Lines without a balance get no gap check, and the page says so for that card. For cards, compare the remaining limit in the same way; a mismatch there is only a hint, because holds and refunds change the limit without a line. **(my call)**

"Next to each other means nothing is missing" assumes the bank's list shows every movement of the account. Check this against one real statement before relying on it.

## 6. Matching

The server receives the lines **without balances** and compares them with what CoinCrew has. Nothing is written yet, as in today's `imports/check`.

**Pairing is one to one.** Two coffees at the same price on one day need two records. The current rule, `isLikelyDuplicate`, asks "is there any match?", which is right for a warning but would let one record cover both. Keep that function and its behaviour, and add a pairing step on top. For each line, best first:

| Rank | Evidence | Result |
|---|---|---|
| 1 | Same bank code already imported or captured for this account | Matched |
| 2 | Same amount, direction and wallet, within 10 minutes | Matched |
| 3 | Same amount, direction and wallet, same day | Matched, if there is only one candidate each way |
| 4 | Same amount, direction and wallet, one day apart | **Different: date** |
| 5 | Same amount and direction, another wallet or none, same day | **Different: wallet** |
| – | Several equally good candidates, or anything else that is unclear | **Unsure**: the person picks one or says it is missing |
| – | Nothing | **Missing** |

Settle all of rank 1 first, then rank 2, and so on; each record is used once. Candidates are the same as today: transactions, both sides of transfers, waiting inbox items, group expenses the person paid (**full amount**, not their share) and group payments made or received.

- The bank's note is never needed for a match. **(owner's case)**
- A match with a waiting inbox item leaves the item waiting. The line shows "Waiting in your inbox" and opens it; it is neither missing nor finished.
- The wallet comes from the last 4 digits. An unknown one is asked **once** and remembered, using the existing account memory (`personal_capture_accounts`). A line without a wallet can't be saved, not even as Other, because a balance would be wrong.

## 7. Result: only what is missing

Mockup: §13, step 3 in it. **(owner: "looks right")**

- Heading: "5 missing", then "38 read, 33 already in CoinCrew" and the period covered. Different and unsure lines are counted separately: "2 look different". They are **not** presented as fine.
- Gaps, in the yellow box.
- The missing lines, each opening a sheet; after saving, the next one opens.
- "Check all 38" opens the audit.
- "All agree" appears only when nothing is missing, different, unsure, waiting, unread or in a gap. After all missing ones are saved but a gap remains, the heading is "All 5 sorted" and the gap stays visible.

**A missing line's sheet** shows the amount, the bank's words, time and wallet, then **one clue**, the first that applies:

1. *Money in:* a group member owes exactly this amount (§8).
2. The usual choice for this shop: "The last 4 times here you chose Eating out." (existing shop memory)
3. *Money in:* the same sender before, if that earlier bank line is still kept (§10).
4. What else was recorded within three hours that day: "Parking 17:45, Cinema 19:10".
5. None: "Nobody in your groups owes you this amount" for money in; otherwise no clue.

Then category chips, **Confirm**, "Edit more" (the normal entry form, also for transfers between own wallets) and **"I don't remember, save as Other"**.

**Saving creates the entry directly.** The missing list is the review, so these lines don't wait in the inbox as well. If the person leaves before finishing, the rest go to the inbox under this import, so nothing read is lost. **(my call)** Nothing changes a balance before a confirm. **(owner)**

"Save the ones that look fine" confirms, in one tap, lines whose wallet and category are known and that have no doubt of any kind.

### Save as Other, update later

- Expense uses the fixed category `general` ("Chung"), income `other-income`. There is no fixed expense category called "Other" today; add none. **(my call)**
- The entry goes on a short list, "Other, to update". It leaves the list when its category changes, or when the person taps "Leave it as Other".
- Entry points: the import page, and a quiet row with a count on the spending page, shown only while the list isn't empty. No reminders.

## 8. Money in from a friend

For an unmatched incoming line, look for people in the person's active VND groups who owe them:

| Found | Shown |
|---|---|
| One person, one group, exactly this amount | "Minh owes you exactly 240.000₫ in Badminton Tuesday." Button: **"Yes, Minh paid me back"** |
| Several people or groups with this amount, or one person's debts across groups adding up to it | The possible people; none is chosen beforehand |
| Close, but not equal | Named as possible; no one-tap button |
| Nobody | The normal sheet |

The name in the bank's words may move a person up the list. It never decides by itself. **(owner's concern; it only suggests)**

**Recording reuses the existing payment functions without editing them** (standing rule 2 forbids changing the payment routes and `me/settle.ts`; importing from them is allowed). A new personal route calls `insertPayment` for one group, or `createSettlement` for one person across groups. It makes the same checks as the existing routes: the person is a member and the receiver, the group is writable, and the debt is still open for this amount, so one somebody already cleared is refused. A key per bank line stops a double tap from recording twice.

Three facts to respect:
- The existing routes date a payment **today**, but the bank's date is needed here. Both functions already accept `spentOn`; the new route passes the line's date and refuses a future one.
- The payment then shows in the spending book as a group row. Put that row in the wallet the money reached, through the existing group link. **Do not also create an income entry.**
- The friend sees the payment in the group, as with any payment the receiver records.

## 9. The audit page

Mockup: §13, step 4. **(owner: "looks right")** On a phone it is a list; from 1024px, list left and pair right, like the inbox.

**Top box:** the last balance the bank shows, CoinCrew's balance for that wallet at that moment, and the difference with its reasons in words: gaps, missing lines, wallet differences, or "Not explained". The bank's balance comes from the device only. When an old audit is reopened, the box shows the saved difference and its reasons, not the balances (§10).

**Filters with counts:** All · Different · In groups · Just added. Add "Unsure" when there are any. "Just added" counts paid-back debts recorded by this check too, in the number and in the filtered list; totals and balances do not change.

**Each row:** the bank's time and words, then CoinCrew's note, category and wallet, amount, and a mark if something is off. Group rows show the group and the person's own share.

**A pair, side by side:** what, when, wallet, group.

| Case | Actions |
|---|---|
| Different | "Use the bank's date/wallet" · "Keep mine" (remembered, not flagged again) |
| In a group | "Open in <group>" (does not leave the check, like "Edit": the remaining lines stay, and going back returns to the check). For a group expense marked different date or wallet, also "Keep mine" (the same decision as for a personal entry; the group expense itself is not touched, and the line counts as settled so "All agree" can appear). A group expense's date or wallet changes through the existing group row actions, never here |
| Same | "Edit" |
| Any | "These are not the same payment": the pair is split, that pairing is not offered again, and the line becomes missing or gets its next candidate |

**Checked up to.** When everything agrees, or each leftover has been accepted by the person, the wallet remembers "Checked up to 31 Dec, 19:40". The next picture import says "You only need to go back to 31 Dec, 19:40". Accepting a gap asks once and is shown in the audit as accepted. **(idea shown to the owner; details my call)**

## 10. What is kept

**Agreed with the owner:** the bank's line is kept with its transaction only while it is useful.

| Data | Where | How long |
|---|---|---|
| Pictures, video, PDF, password, account number, balances in the lines | Device memory | Until the import is closed |
| Bank line: date, time, amount, direction, last 4 digits, code, the bank's words, what it matched | CoinCrew's database (Cloudflare) | Until month close or expiry, whichever comes first. Removal is due on day 89. Day 90 is the hard deadline for lines, codes and words, including inbox copies. Every read excludes expired data even if cleanup is behind. Open Other entries stay on the to-update list without bank words. |
| A fingerprint of the bank code | Same | With the transaction, so the same line is never added twice |
| "Checked up to", and each audit's counts, difference and accepted gaps | Same | Keep until the person deletes the check or import. Store the account’s walletId on each gap and difference. For an unassigned part, resolve the owner’s picture account by bank and last four digits before deletion. Permanent wallet deletion removes only its gaps, differences and checked marks. Other wallets and plain counts survive. Archiving changes nothing. |
| The transaction | Same | As today |

Consequences the builder must not miss:
- **Don't copy the bank's words into places that live longer.** For a transfer, leave the transaction's own note empty and show the bank's words from the kept line. A shop name on a card payment may become the note and teach shop memory, as captured messages do today. A transfer's words must not teach shop memory, because they hold people's names.
- Inbox items keep a copy in `meta.bankWords`. Clear it with the line. Omit it from both item and capture whenever the picture switch is off for that person or the line has expired.
- After automatic removal, an old audit still shows the counts and the transactions, and says the bank's words were removed.
- The person can delete all kept lines at once, from the import page. Deleting the account or turning off and erasing the spending book deletes them too.
- **Never queue these lines for AI reading or samples**, whatever the switches say. Those yeses were about messages, not pictures. Add a test.
- The spending-book privacy text needs one sentence about this. Coordinate it with the data-sharing design, which already plans to change that notice.

The one existing exception for balances stays as it is: the latest reported figure per wallet in `personal_wallet_credit`. This work doesn't write to it.

## 11. Recordings, receipts and statements (steps 2b, 3 and 4)

### Recordings (step 2b)
Chosen from the same "Pictures or video" button. Take still frames on the device: skip nearly identical ones, and keep enough overlap for the joining in 5.3. Then continue as with pictures. The sharpest frame wins for each line. If frames don't overlap, that is a gap, not a guess. The video stays on the device, like pictures. **Begin 2b with a small throwaway trial** using a made-up scrolling list: how many frames are needed, how long they take, and whether moving text stays readable. If it is too slow or blurry, screenshots stay the only way, and the owner is told so.

### Receipts
A transfer receipt has an amount, receiver, note and code. If its code matches a bank line or a transaction, it adds the receiver's name there; it never adds a second transaction. With no code match, use the ranks in §6. With no match at all, it is a missing line. Receipts can be chosen together with the list pictures, or added later from an "Other, to update" entry. A receipt has no balance, so it says nothing about gaps.

### Statements
- Read the PDF's own text on the device (pdf.js, loaded only here). A scanned PDF has no text; use the picture reader and its doubt rules.
- **Locked file:** ask for the password, use it on the device, forget it. A wrong password says so and asks again. Offer no "remember". **(owner agreed)**
- **Check it adds up:** opening balance + all lines = closing balance. If not, say that the file wasn't read completely and don't offer to close the month.
- The flow is the same as for pictures: missing list, then audit. Lines imported earlier from pictures match by code and aren't added twice.
- **The statement outranks pictures.** Where they disagree, the pair shows as Different with "Use the statement's". It is never changed silently.
- **Close the month:** when every line is matched or decided, the person taps "Close December". The wallet shows "December checked against the Vietcombank statement", and that period's bank lines are deleted (§10).
- If a transaction in a closed month changes later, the mark becomes "Changed since checked". Nothing is locked.
- **Not known:** what the Vietcombank file looks like. Get one from the owner first. Read it on their computer only; the public repository gets a made-up file with the same layout.

## 12. For the builder

### Data
The existing import tables can carry this: `personal_imports`, `personal_import_items`, `personal_import_replaced`. But `personal_imports.provider` has a CHECK for `gemini | sheet`, and existing tables are not altered. So store `sheet` there and put the real kind in a new table; every screen must read the kind from the new one. New tables, names free:

- **Import details:** import id, kind (`pictures`, `video`, `receipt`, `statement`), bank, period, counts, difference, accepted gaps.
- **Bank lines:** user, import, wallet, the fields in §10, state (`matched`, `different`, `unsure`, `missing`, `saved`), what it matched (kind and id, as in `personal_capture_flags`), decision ("keep mine", "not the same"), delete-after date.
- **Entries to update:** user and transaction id.
- **Checked marks:** user, wallet, checked up to, and per closed month the count and total, so a later change can be noticed.
- **Group payments made by an import:** import, group, payment id, for undo.

Bank-line repeat key: bank + last 4 digits + a hash of the code; without a code, a hash of time, amount and the bank's words. It must also recognise the same payment already captured from a notification. Captured items don't use this key today, so rank 2 catches them; aligning the keys is welcome but not required.

Deleting old lines joins the daily capture clean-up and its statement budget.

### Undo
Extends today's undo. It removes the transactions this import created, puts back what "Use the bank's…" changed, and deletes its lines, marks and "to update" entries. **It also takes back group payments it recorded**, after listing them by friend and group. **(owner agreed)**

- Use the receiver's own existing `revise` route with `not_arrived`, which rejects the payment so the debt returns. Its `undo` action is wrong here: it leaves the payment as "the friend says they paid", which the friend never said. `disable` is wrong too: a member who isn't a group admin may not use it.
- If a payment can't be taken back (archived group, changed since), leave it, name it, and finish the rest.

### Cost
Keep the daily import limits: 2,500 rows per person, 6,000 for the app. Send at most 200 lines per check and 50 per save, as today. Matched lines are written too, about one row each, so a month of 150 lines is far below the limits. Check the query count per request while planning.

### Platforms
- **Web:** Android Chrome first. The iPhone follows if it passes the test below.
- **When the phone can't do it:** "This phone can't read pictures well enough. Try on another device, or import a spreadsheet." Never send the picture elsewhere. **(owner agreed)**
- **Zalo Mini App:** the import page works. The reader is untested there, so Pictures says "Open CoinCrew in your browser to use this". **(my call)**
- A picture may be read on a computer too.

### Where code goes
Line parsers, joining and the balance check: `@cc/core-capture`. Pairing: `@cc/api-domain`. Screens and the reader: `@cc/web-capture`. Vietnamese first; new lines marked `// REVIEW`. Read `DESIGN.md` and `libs/web/ui/COMPONENTS.md` first. The mockup shows structure, not final styling.

### Checking the amounts with real data, after building
The owner compares amounts **in the built app, during normal use**, not beforehand. **(owner)**

- Pictures starts switched on for the owner's account only.
- **Check mode**, on during that time: every amount in the missing list and the audit shows its crop of the picture beside it, not only the unsure ones. A "Wrong amount" tap lets the owner correct it and adds one to a count. Matched lines are included, because a misread can also hide in a wrong match. **(my call)**
- Undo makes trying it with real data safe.
- **Turn check mode off, and offer Pictures to others,** once at least 300 amounts were compared and none was wrong without a doubt mark. One unmarked mistake means fixing it and starting the count again. The app keeps only counts, never pictures. **(number my call)**
- The iPhone is counted separately. It also needs no page crash with 10 pictures and at most 10 seconds per picture.
- Recordings are counted separately from screenshots, because moving text is harder to read.
- Compare Vietcombank's list once with a real statement (5.4).

### Tests that matter most
- Two equal payments on one day with one record: one is matched or unsure, one is missing. Never "all agree".
- A group expense matches on the full amount; a paid-back debt doesn't also become income.
- A failed balance check inside one picture marks amounts; between pictures it reports a gap.
- The same pictures twice, and overlapping pictures: nothing new.
- No request contains a picture, a balance, a full account number or a password; nothing reaches the AI queue or samples even with both switches on.
- Bank words disappear on time from every place, including open "Other" entries.
- Undo restores wallet balances and group debts exactly.
- The import page with the personal area off: not reachable.
- All fixtures are made up.

## 13. Mockup

`docs/superpowers/specs/assets/2026-12-31-import-modes-mockup.html`: open it in a browser. The owner has seen steps 3 (result) and 4 (audit) and found them right. It is throwaway and shows Vietcombank with made-up data. Where it differs from this text, this text wins. In particular, it counts the two "different" lines among the 33 already there.

## 14. Left open

| Question | Who | When |
|---|---|---|
| Are the amounts right on the Samsung and the iPhone? | Owner, in the built app | During steps 2a and 2b, before others get it |
| What is still missing after real use? | Owner | After step 2b |
| Recordings: which frames, and is it fast enough? | Trial | At the start of 2b |
| TPBank and VPBank layouts | Samples from the owner, kept off the repository | Before 3b |
| The Vietcombank statement's layout | Sample from the owner, kept off the repository | Before step 4 |
