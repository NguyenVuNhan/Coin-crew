# Payments dated by your own day, not UTC (#180)

Test on a laptop (Chrome DevTools) or a phone. The bug only showed between 00:00 and 07:00 Vietnam time, so the easy way to test is to change the device's clock. No new seed is needed: use any group from `npm run seed:local` where you lent a friend money.

## 1. Payback early in the morning (the reported bug)
1. Set the device clock to **01:30** today (Vietnam time): on Windows, **Settings → Time & language → Date & time**, turn off *Set time automatically*, then **Change**; on a phone, turn off automatic date & time and set it by hand. Set it back afterwards.
2. In a group, record a loan to a friend (**+** → expense, only the friend has a share), then record their payback right away (**Đã trả** / settle).
3. Expect: both rows show **today's** date in the group history and in the person's history. The payback counts against the loan in your personal book (the loan is no longer shown as open).

## 2. The request carries the phone's date
1. Open DevTools → **Network**, record any payment or settle-up.
2. Expect: the request has an `X-Client-Date: YYYY-MM-DD` header equal to the device's date.

## 3. Old payments (migration 0050)
- After `npx wrangler d1 migrations apply fsl --local` in `apps/api`, any payment recorded between 00:00 and 07:00 Vietnam time before this fix shows the Vietnam day instead of the day before.

## 4. Nothing else moved
- Reports, the monthly summary, and a new wallet's start date still open on today.
- The Zalo Mini App keeps working before its redeploy (it doesn't send the header yet; the server uses Vietnam's day).
