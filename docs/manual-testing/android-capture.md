# Android notification capture (MacroDroid): manual checklist

For the owner, on a Samsung Android phone, through the tunnel **https://coincrew-dev.nvnhan.diskstation.me** (#121). Seeded by `npm run seed:local -- --reset` (`scripts/seed-local.mjs`, `buildCaptureSeedSql`).

> **Note:** Use Chrome on the phone for the whole check (the download must happen there). Real notifications need a real bank app and wallet on the phone.

---

## 1. Prerequisites

- [ ] **MacroDroid installed** from Google Play (free tier is enough: one macro).
- [ ] **Old macro.** The hand-built "Coin Crew test" macro can be deleted, or left disabled (long-press → switch off). Two active macros would send every notification twice.
- [ ] **Signed in** on the tunnel in Chrome on the phone, with Sổ chi tiêu on and a fresh seed.

---

## 2. Seeded inbox

- [ ] **"Thử" item.** Open the inbox (**Chờ xác nhận**). Expect an item with a **"Thử"** pill (text `Thử CoinCrew`). It offers **only "Bỏ qua"**: no amount box, no "Xác nhận".
- [ ] **VCB "needs details" item.** Expect a second item from VCB Digibank that is marked as needing details (no amount). The raw text reads `Tai khoan 0071000123456 vua co bien dong…`.
- [ ] **Dismiss the "Thử" item** (check it disappears) and leave the VCB one for later.

---

## 3. Settings

- [ ] **Tự động nhập.** Open Settings › **Nhập giao dịch** › **Tự động nhập**. Expect a row **"Cài trên Android"** at the top and a **"Chia sẻ dữ liệu"** row showing the consent state.

---

## 4. Checklist page

- [ ] **Open "Cài cho Android".** A status row at the top reads **"Còn N bước"** with a button to the next step. Only the current phase is open: first just **apps + data sharing**; download and the later steps open once the earlier phase is done. Done steps collapse to a one-line summary with a chevron to reopen.
- [ ] **Tick apps.** The common apps show first with logos; "Xem thêm" lists the rest. Nothing is ticked at first. Tick **VCB Digibank, MoMo, ZaloPay, ACB ONE, Grab, Xanh SM**. Collapsed summary reads `6 app: …`.
- [ ] **Data sharing.** Open **Chia sẻ dữ liệu**. Check that all three switches start off (bank messages, booking pictures and message samples). The sample description says some details may remain visible. Turn on **Gửi mẫu tin cho đội CoinCrew** only. It saves automatically. Close the sheet and check that step 2 is ticked and reads `AI: Tắt · Mẫu tin: Bật`. Reopen it and check that only samples are on.
- [ ] **Download.** Tap the download button in Chrome on the phone. Expect `CoinCrew.mdr` in Downloads and a new key named `MacroDroid · DD/MM` under **Tự động nhập**. On a PC the page shows a QR code to open the page on the phone instead.
- [ ] **Import link.** At the bottom (**Giới hạn**), **"Nhập bảng tính"** opens the spreadsheet import screen (it used to show a blank page).

---

## 5. Import into MacroDroid

- [ ] **Open the file.** Tap `CoinCrew.mdr` (Chrome's "Open" on the download bar shows the Downloads list first: tap the file there, or use Files). MacroDroid opens its Import screen: "This file contains 1 macro".
- [ ] **Import safely.** Tap **"Select items to import"** → tick the CoinCrew macro → **Import** → **OK**. Leave "Clear existing data on import" **unticked**.

> **Warning:** never tap **"Clear Existing and Import All"**. It wipes all your other macros.

- [ ] **Permissions.** Allow **notification access** for MacroDroid and **Alarms & reminders** (needed for the retry wait).
- [ ] **Samsung battery.** Settings › Battery › Background usage limits: remove MacroDroid from **Sleeping apps** / **Deep sleeping apps**, and set MacroDroid to **Unrestricted**.
- [ ] **Macro is on.** The CoinCrew macro switch is on. The red triangle on the "Notification Received" trigger is MacroDroid's normal icon, not an error.

---

## 6. Test send

- [ ] **Run the test.** On the page tap **"Tôi đã gửi thử"** (it waits up to a minute, with a cancel button), then in MacroDroid long-press the CoinCrew macro → **Test actions** (the page shows a small drawing of this).
- [ ] **Page shows receipt.** Back on the page, the test step turns done within a minute, with a note naming your apps. The status row reads **"Đang hoạt động · tin gần nhất …"**. If nothing arrives, expect **"Chưa nhận được tin thử. Kiểm tra:"** with links to the macro, access and battery steps.
- [ ] **Inbox.** A new **"Thử"** item arrived (dismiss only). Run the test twice: two separate items, not folded as duplicates.

---

## 7. Real notifications

- [ ] **Bank transfer.** Make a small real transfer (or receive one) in VCB / ACB ONE. Within a minute the inbox gets an item with the **right amount** and the **right direction** (out = chi, in = thu).
- [ ] **Wallet payment.** Pay a few thousand đồng with MoMo or ZaloPay (or a Grab/Xanh SM ride). The item lands with the right amount and direction.
- [ ] **Unticked apps are dropped.** A notification from an app you did **not** tick (e.g. Techcombank, if installed) never reaches the inbox.
- [ ] **One-time codes never appear.** Trigger an OTP (e.g. login to a bank app or MoMo). Nothing shows in the inbox, and nothing is stored.

---

## 8. Second download

- [ ] **Re-download.** On the finished download step tap the **re-download** text link. Expect a confirm dialog first (it warns the old file stops working), then an offer to **revoke the older MacroDroid key(s)**; accept it. The old key disappears (or is marked revoked) under **Tự động nhập**.
- [ ] **Old macro stops.** If you did not re-import, the old macro now gets 401 and nothing new arrives; re-import the new file (step 5) and test again.

---

## 9. Screenshots to take (for the in-app guide)

- [ ] MacroDroid **Import screen** ("This file contains 1 macro", Select items to import).
- [ ] **Notification access** screen with MacroDroid on.
- [ ] Samsung **battery screen** (Sleeping apps / Unrestricted).

---

## If something fails

- **Macro off.** Check the switch on the macro and that MacroDroid itself is not disabled or force-stopped.
- **Notification access.** Settings › Notifications › Device & app notifications › MacroDroid must be allowed. Re-toggle it if it was already on.
- **Battery.** MacroDroid in Sleeping apps, or battery set to Optimised, kills the trigger. Set Unrestricted.
- **Network.** The phone needs internet and the tunnel must be up (open the tunnel URL in Chrome). The macro retries about 3 times over ~30 minutes, then gives up.
- **Alarms & reminders** not allowed: the retry wait never runs.

**Where to look:** MacroDroid › **System Log** (shows whether the trigger fired and the HTTP response code: 200 = stored, 400 = unfilled `{…}` token or bad body, 401 = revoked key, 429/5xx = retried).
