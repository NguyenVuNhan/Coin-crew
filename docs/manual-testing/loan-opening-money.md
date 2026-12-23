# Loan opening money

Test on a phone first, then a computer. Use the local data from `npm run seed:local` ([seed cheat sheet](./seed-cheat-sheet.md), Khoản vay section). Use **Techcombank (seed)** and **Tiền mặt (seed)**, both VND. The loan picker should already show seeded loans such as **Techcombank – HĐ chính**. Write down the wallet balance before each save so the check works even if you've used the seed data before.

## On a phone

### 1. Open a loan and put the money in a wallet

1. Open **Định kỳ** (`/recurring`) → **+** → **Khoản vay**.
2. Name it **Test vay có ví**. Set **Ngày bắt đầu** to yesterday, **Dư nợ gốc ban đầu** to **5.000.000₫**, and **Mục tiêu tiết kiệm hằng tháng** to **0**.
3. Tap **Ví nhận tiền vay ban đầu** and pick **Techcombank (seed)**. Expect the row to show that wallet. **USD Card** and the archived **MoMo cũ (seed)** are absent from the picker.
4. Tap **Tạo khoản vay**. Expect the new loan page to open with **Dư nợ gốc** of **5.000.000₫**. Its history shows **Dư nợ ban đầu**.
5. Open **Techcombank (seed)**. Expect the balance to rise by exactly **5.000.000₫** and one **Đi vay** income for that amount on yesterday's date. Reload and check the same balance, one income row, and **5.000.000₫** principal.

### 2. Open a loan with no wallet

1. Go back to **Định kỳ** → **+** → **Khoản vay**. Name it **Test vay không ví**, enter **3.000.000₫** opening principal and **0** monthly savings target.
2. Open **Ví nhận tiền vay ban đầu** and choose **Không chọn ví**. Tap **Tạo khoản vay**.
3. Expect the loan page to show **3.000.000₫** principal. Check **Sổ chi tiêu** and the wallet balance again. This save creates no **Đi vay** transaction or wallet credit.

### 3. Start a new loan from Chuyển

1. In **Sổ chi tiêu**, tap **+** → **Chuyển**. Enter **7.000.000₫**, set **Ngày** to yesterday, and choose **Tiền mặt (seed)** in **Đến ví**.
2. Open **Từ ví** → **Khoản vay mới…**. Expect the new loan form to show **7.000.000₫**, yesterday's date, and **Tiền mặt (seed)** already selected.
3. Open the wallet picker and check that **Không chọn ví** is absent. To check the save guard, open the same form URL with just the `wallet` query parameter removed. Fill in **Test vay từ chuyển** and **0** monthly savings target. Expect the row to show **Chọn ví** and **Tạo khoản vay** to be disabled until you pick a wallet.
4. Pick **Tiền mặt (seed)** and save. Expect the loan page to show **7.000.000₫** principal, and the receiving wallet to show one **Đi vay** income dated yesterday and a **7.000.000₫** balance increase.

### 4. Choose the only active loan explicitly

Use **Test vay có ví** from step 1. Its opening date is yesterday, so today's additional draw is later than the opening balance. The seeds supply multiple active loans. Use the [local fixture steps](#make-one-loan-active-in-local-test-data) below to leave just this one active for steps 4 and 5.

1. In **Sổ chi tiêu**, tap **+** → **Thu**. Use **Techcombank (seed)**, enter **1.000.000₫**, leave **Ngày** set to today, and pick **Đi vay**.
2. Expect **Giải ngân bổ sung** to show **Không gắn khoản vay**, even with one active loan. Expect the help text “Chọn khoản vay sẽ cộng số tiền này vào dư nợ gốc. Để ghi tiền vay ban đầu, chọn ví nhận tiền khi tạo khoản vay.”
3. Tap the row and pick **Test vay có ví**. Tap **Lưu**. Expect the wallet balance to rise by **1.000.000₫** and the loan page to show **6.000.000₫** principal and a new **Giải ngân bổ sung** in **Lịch sử khoản vay**.

### 5. Undo an additional draw

1. Note the wallet balance after step 4. Repeat the same flow with **2.000.000₫** and explicitly pick **Test vay có ví**.
2. Tap **Lưu**, then **Hoàn tác** in **Đã ghi tiền vay vào ví** as soon as it appears.
3. Expect the loan to be back at **6.000.000₫** and the wallet balance to match the number you noted. The **2.000.000₫** draw and its wallet income are gone. The **1.000.000₫** draw from step 4 remains. Restore the local fixture before moving to the computer.

## On a computer (≥1024px)

1. Repeat steps 1–5 with a **PC** suffix on each test loan name, using the current wallet balances as your starting values. Use the new **Test vay có ví PC** as the one active loan. Restore the local fixture when done.
2. Open the wallet picker by keyboard. Expect the dialog to show the current wallet, **Escape** to close it, and focus to return to **Ví nhận tiền vay ban đầu**. Repeat the transfer save guard in step 3.

## Make one loan active in local test data

Do this only in the disposable local database. Copy the ID of **Test vay có ví** from its `/loans/<id>` URL. From the repository root, run the first command with that ID in place of `<test-loan-id>`. It temporarily archives the other active loans for that same test account. Reload and verify that **Giải ngân bổ sung** offers just your test loan. Run the second command with the same ID after step 5 to restore the loans, then reload.

```sh
npx -w @cc/api wrangler d1 execute fsl --local --command "UPDATE personal_contract_loans SET archived_at = '2099-01-15T00:00:00.000Z' WHERE user_id = (SELECT user_id FROM personal_contract_loans WHERE id = '<test-loan-id>') AND id <> '<test-loan-id>' AND archived_at IS NULL"
npx -w @cc/api wrangler d1 execute fsl --local --command "UPDATE personal_contract_loans SET archived_at = NULL WHERE user_id = (SELECT user_id FROM personal_contract_loans WHERE id = '<test-loan-id>') AND id <> '<test-loan-id>' AND archived_at = '2099-01-15T00:00:00.000Z'"
```
