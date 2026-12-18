# Journey audit, wave 4: integrity and consistency (fix/journey-wave-4)

Guards on writes, one cache refresh after group changes, and in-app dialogs instead of the browser's confirm box. Test on a phone (Android Chrome and the Zalo Mini App where noted), Vietnamese, after `npm run seed:local` ([seed-cheat-sheet.md](./seed-cheat-sheet.md)).

## 1. In-app confirm dialogs (GR-10, ON-12, ST-3, CP-3)
Each one now opens the app's own sheet (bottom drawer on phones): red action on top, **Hủy** below. Try them in the Mini App too, where the browser box used to be unreliable.
1. Group **Cài đặt → Lưu trữ nhóm** (organiser) and **Rời nhóm** (member). Leaving lands straight on **Nhóm**.
2. **Người** → **Xóa** a member, and **Gộp** a look-alike name.
3. A guest's bank details → **Xóa**.
4. **Kế hoạch → Phân bổ**: change a %, then tap another plan or **+**: the discard dialog; **Xóa kế hoạch** in the plan sheet.
Hủy always leaves everything as it was.

## 2. Lists stay in step after group changes (GR-7, ST-23)
1. Add an expense in a group, go back: the **Nhóm** list balance, **Hoạt động** and **Người** already show it (no pull to refresh).
2. Record or approve a payment: the person's page and the pay screen are up to date.

## 3. Paying and settling (ST-13, ST-14, ST-15)
1. As a guest on an expense's pay page, double-tap **Tôi đã trả**: one payment is recorded.
2. The organiser gets the payment email/notification for a guest's "I paid" and for a pay-link payment, and when they confirm a settlement.
3. Confirm (or reject) a settlement in two tabs at once: the second says it was already handled.

## 4. Joining and sign-ins (ON-6)
1. With both Google and Zalo linked, unlink one in two tabs at once: one succeeds, the other says you need at least one sign-in.
2. Joining a group twice at the same moment ends with one membership.

## 5. Signing out (ON-11)
1. With Sổ chi tiêu on, sign out: the landing page shows without the Spending Book flashing.

## 6. Checked by tests
- Deleting a group (after the waiting period) also removes its balance cache, event links and share marks (GR-9).
- Term-deposit reminders missed at 09:00 VN go out in a later hourly run the same day, once (CP-11).
- After AI fills a captured payment, the wallet/category guess and duplicate check run again (CP-6).
