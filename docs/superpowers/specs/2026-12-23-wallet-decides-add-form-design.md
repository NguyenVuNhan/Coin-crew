# The wallet decides: savings deposits and investment trades from +

Date: 2026-12-23. Status: approved by the owner (2026-12-23). Reviewed by a builder check (2026-12-23); its questions are answered below.
Builds on: `2026-12-19-one-add-flow-design.md` (this is its stage 4 for savings and investments; bank loans shipped in #200) and `2026-12-11-term-deposit-end-date-design.md`.

Marks used below: **(Owner)** = the owner said it. **(Shown)** = my proposal, in the clickable mockup the owner saw before asking for this document; they raised no objection, but did not confirm it either. **(My call)** = decided while writing, not yet seen by the owner.

## Why

To record a deposit or a trade today, the owner opens the wallet's page and uses its two buttons ("+ Gửi tiết kiệm" / "+ Thu", or "+ Chi" / "+ Thu"). They want to tap + anywhere, pick the wallet, and have the form become the right one.

There is a second problem. A deposit or buy can only use cash already inside the savings or investment wallet, so paying from an everyday wallet means recording a transfer first. In real life there are two different moments (Owner):

1. **Top up, buy later.** Money goes to a fin app wallet, and assets are bought there afterwards. Two events, two entries.
2. **Buy directly.** The everyday wallet pays and the asset lands in the investment wallet. One event, so one entry.

### What the code does now

- `EntryPage.tsx` already switches to deposit mode when a savings wallet is picked on the Chi tab (`isDepositMode`).
- An investment wallet stays an ordinary Chi / Thu. A trade needs the category sheet and its trade tile (`handleSelectTrade`).
- `POST /me/personal/deposits` and `buy` / `sell` in `prepareEntryWrite` move cash only in the wallet that holds the deposit or asset. A deposit is refused when it exceeds that wallet's cash. A buy is not checked against cash, except that the server refuses (409) any debit that would eat into reserved money.
- Saving a trade remembers the investment wallet as the last-used wallet (`writeLastWallet`). A deposit does not.
- The + on `WalletScreen` opens `/entries/new?type=expense` without the wallet.

## Goals

- Picking the wallet is enough to get the right form.
- A direct buy, or a deposit paid from an everyday wallet, is one entry to add, see, edit and delete.
- Balances, holdings and reports stay correct with no transfer recorded by hand.

## Non-goals

- Bank loans, new asset types, live prices, group or shared purchases of assets.
- Merging an existing transfer and buy into one entry. Old data stays as it is.
- Choosing where a matured or closed deposit returns to. It returns to the savings wallet, as today.
- Changing the import and inbox review flows, apart from the duplicate rule in "Bank notifications". Their trades keep working as they do now.

## Anti-goals

- A plain top-up transfer that pushes the person to pick an asset or a term.
- A direct buy that shows up as two or three separate things to clean up.
- The paying wallet changing without the person being able to see it.
- A deposit, a buy, or the money moved for one, counted as spending or income in reports or budgets.
- A fourth tab (rejected by the owner in the term-deposit design).

## The form

### Tabs and wallet

The wallet chip beside the amount decides the first two tabs. There are always three tabs.

| Wallet kind | Tab 1 (`expense`) | Tab 2 (`income`) | Tab 3 |
|---|---|---|---|
| Everyday, and any other kind | Chi | Thu | Chuyển |
| Savings | Gửi tiết kiệm | Thu | Chuyển |
| Investment | **Mua** (Shown) | **Bán** (Shown) | Chuyển |

- Picking another wallet keeps the current tab position, amount, date and note. Fields that don't fit the new wallet are cleared (category, split, asset). (My call)
- URL values stay `type=expense|income|transfer`, so existing links still work. (My call)
- **Chuyển stays a plain transfer for every wallet**, including into savings and investment wallets. (Owner: topping up is its own entry.) This replaces the stage 4 line saying that a savings or investment wallet on the "to" side of Chuyển becomes a deposit or trade.

### Investment wallet

- **Mua** opens straight on the trade fields: Tài sản, Số lượng, Trả từ. No category sheet first.
- Two pills above the fields: **Mua tài sản** (default) and **Phí**. On **Bán**: **Bán tài sản** (default) and **Cổ tức**. (Shown)
- Phí and Cổ tức record an ordinary expense or income in the investment wallet, as today. The category row is visible and can be changed, so every category available in that wallet today is still reachable. Fees and dividends have no fixed category today, so add one each. They are offered only in investment wallets, never in everyday wallets or group expense pickers. (My call)
- The trade tile leaves the category sheet for new adds, since the pills replace it. (My call)

### Savings wallet

Deposit fields as today (term, end date, rate, purpose, note), plus **Trả từ**. A savings wallet still takes no ordinary expense, by the owner's earlier decision. The one exception is a loan payment (Owner, 2026-12-24): on Chuyển a savings wallet lists the loans as a destination, and picking one opens the usual loan payment, paid from that wallet. It has no repeat, split or save-and-add.

### "Trả từ" (paid from)

A row on Mua and Gửi tiết kiệm showing the paying wallet and what it has left. Tapping it opens a picker with the everyday wallets and "Tiền trong ví này" (cash already in this wallet).

- **Starting value (Shown):** this wallet's own cash when it covers the whole amount. Otherwise, an everyday wallet: the last-used one, or else the default one.
- **It follows the amount until the person picks a wallet themselves.** After that it never changes on its own, unless they change the main wallet. (Shown)
- **When it moves off this wallet's cash**, a short line says why, for example "Fmarket chỉ còn 5.000.000 đ, nên trả từ Techcombank". (My call; the owner was told that the silent switch was the weakest guess.)
- **One payer only.** An amount is never split between two wallets. (My call)
- **Same currency only.** The picker offers wallets in the main wallet's currency. A USD investment wallet funded from VND still needs a transfer first, because it needs a rate. (My call)
- **Not enough money:** a deposit can't be saved, as today, now checked against the paying wallet's available cash. A buy shows the shortfall (new) but can still be saved, unless it would eat into reserved money: then it is blocked with the reason, matching today's server rule. The mockup blocked every shortfall. (My call)
- **Reserved money:** Trả từ counts only unreserved cash in an everyday wallet. For a savings wallet's own cash, the starting value counts free plus reserved money, so depositing reserved savings works as today. Links that open the form for a reservation always start on the savings wallet. Choosing specific reserved money needs the savings wallet to pay, but a deposit paid from an everyday wallet can still be assigned to a purpose. (My call)
- **Payday-plan earmarks:** a direct buy first uses the paying wallet's earmark for that same asset, and leaves other earmarks where they are. `allocationHeld.ts` must recognise linked entries, because a plain transfer would spread across all of them. (My call)
- **Already-ended deposits:** one entered after its end date skips the cash check today because its money is already back. Paid from an everyday wallet, the principal really did leave that wallet, so the check applies. (My call)
- **Repeating buys** don't show Trả từ and use the investment wallet's cash, as today. (My call)

### "Tiền về" (money goes to), on Bán

Same row and picker for a sale. It starts on the investment wallet itself, so the money becomes cash there, and can be changed to an everyday wallet. (The row was shown; the fixed start is my call. The mockup started some sales on the everyday wallet.)

### Summary line and saving

Above Lưu, one line says what will happen, for example "Techcombank −15.000.000 đ → ví Vàng thêm 1 chỉ", with the price per unit below. For a deposit: the paying wallet, the term and the estimated interest. The save button names the action ("Mua · 15.000.000 đ"). (Shown)

After a trade or deposit, the next + opens on the wallet it would have opened on before. So no save in a savings or investment wallet (trade, fee, dividend or income) writes the last-used wallet, and a stored one of those kinds is ignored. Otherwise every + after a buy would open on Mua. (My call)

## The wallet page

- The two quick-add buttons (`wallet-quick-add`) go away. (Owner, for savings and investment wallets.) They go for everyday wallets too, since + now does the same job. (My call)
- The + on a wallet's page opens the form with that wallet picked. An archived wallet's page opens it without a preset. (Shown; the archived case is my call.)

## One entry, wherever it appears

A direct buy moves cash through the investment wallet: the paying wallet goes down, the investment wallet's cash goes in and straight out again, and the holding goes up. The same applies to deposits, and in reverse to a sale paid out to another wallet. The person never sees that middle step. (My calls in this section)

- **All wallets / the Book:** one row, the buy, sale or deposit, naming both wallets.
- **The paying wallet's list:** one row with the money leaving, titled by what it was for ("Mua Vàng nhẫn"). It opens the same entry.
- **The investment or savings wallet's list:** the buy, sale or deposit only. Its cash is unchanged by it.
- **Edit** changes everything together, including the amount, date and Trả từ / Tiền về. A deposit is edited in its own sheet, which gains the Trả từ row, and only while active, as today.
- **Delete** removes the whole thing and puts the money back in the wallet that paid. **Undo** brings the whole thing back wherever undo exists today.
- **Reports and budgets:** the money movement counts as neither spending nor income, like a transfer.
- **Cost of a holding** is the amount paid, the same as a buy from the wallet's own cash.
- **Dates:** the money moves on the buy date, or on the deposit's start date.

## Bank notifications

A bank notification for the money leaving the paying wallet must not be counted again. (Owner)

- When a captured expense draft matches the hidden movement of a direct buy or deposit (same wallet, amount and direction, within today's `isLikelyDuplicate` time rules), the inbox flags it as already recorded and points to the buy or deposit.
- The same applies to a captured income draft and the money arriving from a sale paid out to an everyday wallet. (My call)
- "Replace" is not offered for these matches, since it would break the linked entry. The person can dismiss the notification or keep both, as today. (My call)
- Ordinary transfers recorded by hand keep today's matching. (My call)

## Requirements for the data

- The movement and the buy, sale or deposit are written in one atomic batch. Neither can exist without the other.
- They are linked durably on the server, and the link reaches the app's local copy, so lists can show one row offline too.
- The hidden movement can't be edited or deleted by itself through the API. It follows its parent, as a deposit's outgoing row does now (`assertNotLinkedDepositTx`).
- The write is safe to retry: the same `requestId` never buys twice. Trades have no `requestId` today.
- Requests without a paying wallet behave exactly as they do now.
- Both wallets' cached balances and reservation checks are updated, as for a transfer.

Existing pieces to reuse: the transfer and trade branches of `prepareEntryWrite`, `commitEntryResult` for receipts, `writeDeposit` for deposits.

## Left to the builder

- How the link is stored, and the request shape. Any D1 migration is hand-written.
- How to split the work out of `EntryPage.tsx`. New fields should be their own components.
- Exact Vietnamese and English wording, marked `// REVIEW` as usual.
- Desktop layout, within the existing two columns.

## Suggested order

1. **The form follows the wallet:** Mua / Bán tabs and pills, + on the wallet page, quick-add buttons removed, last-used wallet fix. No server change beyond any new fixed category. Useful on its own.
2. **Trả từ and Tiền về for trades**, with the linked entry in lists, detail, edit, delete and undo, and the inbox duplicate rule.
3. **Trả từ for deposits**, on the same link, including the inbox rule.

## How we know it works

- From Home: + → pick the gold wallet → Mua fields appear with no category step. Save 1 chỉ for 15.000.000 đ from Techcombank. Techcombank is down 15.000.000, the gold wallet's cash is unchanged, it holds 1 chỉ more, and the Book shows one row.
- Fmarket holds 5.000.000. A 2.000.000 buy starts on its own cash. Raising it to 6.000.000 moves Trả từ to the everyday wallet and says why. Picking a payer by hand stops it moving.
- A transfer from Techcombank to Fmarket is a plain transfer and asks for nothing else.
- A 20.000.000 deposit paid from Techcombank is one entry. At maturity, principal and interest return to the savings wallet.
- Editing the amount or payer, deleting, and undoing leave every balance and holding right.
- Reports and budgets are the same before and after a direct buy or deposit.
- After a direct buy from Techcombank, a captured "−15.000.000" expense for Techcombank is flagged as already recorded. The same holds for a direct deposit.
- The same `requestId` sent twice creates one buy.
- Existing deposit, trade, repeat, import and inbox tests still pass. Tests that go through the quick-add buttons (`e2e/assets-holdings.spec.ts`, `e2e/wallets.spec.ts`, `saving-wallet.test.tsx`, `wallet-deposits.test.tsx`) are changed to use +, and those that open the trade tile use the new form.
- Works in the web app and the Zalo Mini App. The Mini App needs a redeploy.
