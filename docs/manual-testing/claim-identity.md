# Claiming your name in a group while signed in: manual checklist

Fix for a signed-in user tapping **Đúng, tôi là …** ("Yes, I'm …") and landing back on **Tham gia nhóm** ("Join group"), with no request ever sent.

Seed: `npm run seed:local -- --reset` adds **Nhận tên (seed)** (`/j/seed-<o>-claim-g`, the line is printed at the end of the seed). You are **not** in it. It has a guest named like the last word of your account name (for "Nguyễn Phạm Quang Định", that is **Định**), plus Thảo. Its admin is your **other** signed-in account when the local database has one, otherwise a mock admin, Lan.

Use a phone or a private window, signed in with the account that will claim.

---

## 1. Claim the name (the bug)

- [ ] Open `/j/seed-<o>-claim-g`. **Bạn là ai?** lists the admin, your look-alike name and Thảo, and offers **Không có trong danh sách? Tham gia với tên <your name>** ("Not on the list? Join as …").
- [ ] Tap it. The prompt says **"<your name>" có vẻ giống "<short name>", người đã có trong nhóm này.** ("… looks like …, who is already in this group").
- [ ] Tap **Đúng, tôi là <short name>**. You land on what that name owes (150.000 ₫ to the admin for "Lẩu").
- [ ] Instead of **Tham gia nhóm**, the page says **Bạn đã xin trở thành thành viên. Một thành viên sẽ duyệt yêu cầu này.** ("You asked to become a member. A member will approve it.")
- [ ] Reload: the banner is still there (the server remembers the request). Back does not lead into a loop of the picker.

## 2. The admin approves (only with a second real account)

- [ ] Sign in as the other account and open **Nhận tên (seed)**. The approvals list holds the request to be **<short name>**.
- [ ] Approve it. Back on the first account, the group opens in full and you are the short name, now linked to your account.

## 3. Someone else already asked for the name

- [ ] Needs a third real account (skip otherwise). With section 1 done and not yet approved, sign in as the third account, open the same link and claim the same name the same way.
- [ ] The picker stays open with **Đã có người khác xin nhận tên này. Hãy hỏi quản trị viên nhóm.** ("Someone else already asked for this name. Ask a group admin.")

## 4. Not affected

- [ ] **Không phải, thêm tôi vào** ("No, add me") still joins straight away under your account name.
- [ ] Signed out, picking a name still lands on what it owes, with **Đăng nhập** ("Log in").
