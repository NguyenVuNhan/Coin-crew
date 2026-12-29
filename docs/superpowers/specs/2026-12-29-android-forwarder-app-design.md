# CoinCrew Nhận tin: our own Android app that forwards bank notifications

Date: 2026-12-29 · Status: design, not built · Replaces the "native Android app" non-goal in `2026-12-08-android-notification-capture-design.md` (called "the capture spec" below).

**In short:** a small Kotlin app reads notifications of the bank and wallet apps the user ticked, drops one-time codes, and sends the rest to the inbox Coin Crew already has. It is linked with a short code instead of a file. Friends get it through a private Google Play test. MacroDroid keeps working beside it.

**Reading guide:** the owner needs only §1, §7 (the probe), §9, §10 and §15, plus the pictures: about 10 minutes. The rest is for the builder.

Marks: **[owner]** decided by the owner · **[shown]** shown to the owner, not objected to · **[call]** my decision, the owner may overrule · **[phone]** only a real phone can answer it.

![All six screens](assets/2026-12-29-android-forwarder-app/overview.png)

## 1. Goals and limits

**Why:** MacroDroid now demands watching ads. The owner chose an own app over MacroDroid Pro and Message487. **[owner]**

**Goals**
1. A bank or wallet notification reaches the inbox without ads and without a file or key to copy. **[shown]**
2. Nothing is lost while the phone is offline, within the limits in §5. **[shown]**
3. When reading stops, the user finds out, on the phone or in Coin Crew. **[shown]**
4. It works for VCB, ACB, TPBank, VPBank, MoMo and ZaloPay on the owner's Samsung. **[owner]**

**Non-goals:** SMS, iPhone, ads, tracking, Coin Crew inside the app **[shown]**; a public Play listing; reading or sorting amounts on the phone; installing from our own link (Play Protect blocks it [S1]) **[owner]**.

**Anti-goals (a failure even if the rest works)**
- A one-time code that `otp.ts` recognises leaves the phone.
- Text from an app the user did not tick is stored or sent.
- The long capture key appears in a URL, browser history, log, screenshot or backup.
- Someone is tricked into sending their bank messages to another person's account.
- The app says "working" while it is not.
- MacroDroid stops working before the owner is happy with the app. **[shown]**

## 2. Linking

The server hands out a **link code**: 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, valid 10 minutes, usable once. Only its SHA-256 hash is stored. A new code cancels the user's previous unused one. The app exchanges it for a normal `cck_…` capture key, sent once in the HTTPS response body. **[call]**

| Situation | What happens |
|---|---|
| Page open on the phone, app installed | "Kết nối điện thoại này" opens the app through an Android intent link that names our package, with the code as an extra (format below). |
| App not installed | The same link falls back to the Android page with `?app=missing`, which highlights step 1 (Google Play). The fallback address never contains the code. After installing, the user taps "Kết nối" again and gets a new code. |
| Page open on a computer | A QR code with `https://<origin>/android/link#c=<code>`, and the code in large type. A verified App Link opens the app. Otherwise the browser shows the public page `/android/link`, with the install step and a "Mở app" button. The part after `#` is never sent to a server; the page removes it from the address bar after reading it. |
| Link does not open (Zalo, other browsers) | The app's first screen has "Nhập mã" for typing the 8 characters. The Zalo Mini App shows the code and says to type it in the app. |
| App already linked, same account | The new key replaces the old one; the old key of this installation is revoked. Waiting messages are kept. |
| App already linked, other account | The app names both accounts and asks. If the user continues, waiting messages are deleted, never sent to the new account. |

```
intent://link#Intent;scheme=coincrewlink;package=<app id>;S.code=<code>;S.browser_fallback_url=<encoded page URL>;end
```

Chrome supports this form and needs a real tap [S2]. The page must therefore ask for the code first and show the button once it has it; it refreshes the code when it expires. Behaviour in Samsung Internet, Zalo's browser and the home-screen version is **[phone]**.

**Confirm the account.** A stranger could send a link carrying *their* code and receive the victim's bank messages. So the app first calls `check`, shows the account name and masked email, and links only after "Kết nối" (picture 1). `check` does not use up the code.

**Unlinking**
- *In the app:* "Ngắt kết nối" revokes the key on the server and deletes the key, queue and settings on the phone. Offline, it deletes locally and says the key can still be revoked in Coin Crew.
- *In Coin Crew:* the existing revoke button. The app learns this from its next request (401) and stops reading at once.
- *Uninstalling* removes everything on the phone. The key stays listed until the user revokes it; Coin Crew shows when the phone was last seen.

**On the phone:** the key is encrypted with a non-exportable AES-GCM key in the Android Keystore [S3]. The old `security-crypto` library is deprecated [S4], so use the Keystore directly. Backup and phone-to-phone transfer are switched off for all app data; a new phone links again.

## 3. What is sent

**Reuse `POST /api/capture/items` and the inbox, unchanged.** One JSON request per message: **[call]**

| Field | Value |
|---|---|
| `source` | package name, exactly as in `ANDROID_CAPTURE_APPS` |
| `rawText` | title, new line, text. Text is `EXTRA_BIG_TEXT` if present, else `EXTRA_TEXT`, else the joined `EXTRA_TEXT_LINES`. Cut to 2,000 characters **after** the one-time-code check: the server refuses longer JSON text. |
| `occurredAt` | the notification's post time, ISO in UTC |
| `externalRef` | first 32 hex characters of SHA-256 of `package\npostTimeMs\ntitle\ntext`, text = `EXTRA_TEXT` (or the fallback used) |

**Stable reference.** It is the same formula as `parseCaptureLineBody`: normalise line ends, trim the title, trim the end of the text. It is computed once and stored with the queued message, so every retry carries the same reference and the server stores it once.

**MacroDroid still on.** If both read the same time and text, the references match and the second copy is dropped. Whether MacroDroid's `{not_timestamp}` equals Android's post time is **[phone]**. If not, both arrive and the inbox's existing "Có thể trùng" check should flag them (same amount and direction, close in time). After the first real message from the app, the Android page offers to revoke keys named `MacroDroid · …`; it never does so by itself.

**Which notifications count**
1. Drop at once if the app is not linked, consent is missing, or the package is not ticked. Nothing is stored or counted.
2. Drop ongoing notifications (calls, progress), and group summaries when a child from the same group is present.
3. **Repeats:** drop a message with the same notification key and same text as one seen less than 2 minutes ago; each repeat restarts the 2 minutes, so a loop is sent once. Everything else is sent. When unsure, send: a duplicate is visible, a lost payment is not.
4. **Updates:** same notification key but different text is a new message, because an app may reuse one notification for several payments.
5. Drop one-time codes (§4), then queue.
6. After a reconnect, also check notifications still in the shade. Skip those already seen, and those posted before the user agreed.

**The server stays the second line.** Rate limits (30 a minute and 300 a day per key, 1,000 a day per user), the app filter and `isOneTimeCode` still run there. The app sends one at a time, at most 20 a minute.

**The app list is built in.** The phone accepts only packages in its built-in copy of `ANDROID_CAPTURE_APPS`, so not even the server can ask it to read Zalo. The ticked apps are one list shared with Coin Crew (`apps_json`). The app reads it when linking, opening and checking in, and writes it when changed there. An empty list means "nothing" on the phone, although the server treats it as "everything".

## 4. One-time codes on the phone

The check runs in memory on title plus all text fields, before anything is written to storage or logs. Only a daily count is kept.

**Keeping it equal to `otp.ts`:**
- New file `libs/shared/capture/src/capture/__fixtures__/otp-cases.json`: a list of `{ "text", "otp" }` with every case of the current test, plus the boundary cases below. A new Vitest test and a Kotlin test read the same file. Existing tests stay as they are.
- A change to `otp.ts`, `foldVi` or the file also starts the Android workflow. A pull request that changes the rule on one side only then fails.
- Kotlin must not copy the patterns blindly, because JavaScript, Java and Android treat `\b`, `\d` and `\s` differently. Write `[0-9]`, `(?<![A-Za-z0-9_])`, `(?![A-Za-z0-9_])` and an explicit list of spaces. Lower-case with `Locale.ROOT`. Replace each emoji outside the basic Unicode plane with two placeholder characters, because JavaScript counts it as two.
- Run the Kotlin test on the JVM **and** on an emulator: their regex engines differ.
- Boundary cases: accents and đ, 3/4/8/9 digits, code before and after the word, exactly 25 and 26 characters between, `500.000`, no-break space, emoji between, full-width digits.

An installed app can be older than the server's rule; the server check covers that gap. The rule recognises known wording, not every possible code, so the consent text says "mã OTP mà app nhận ra".

## 5. Queue

One SQLite table; text and title are encrypted with the Keystore key. A row is deleted as soon as the server answers 200, including `duplicate` and `ignored`. **[call]** for all numbers:

- **Limits:** 500 messages, 7 days. When full, the oldest goes first. Any loss is counted and shown on the status screen.
- **Sending:** immediately from the listener. If that fails, WorkManager retries when there is a network, starting at 30 seconds and doubling up to 5 hours. While waiting, a new message may trigger one try per 5 minutes.
- **Kept for the status screen:** time and app name of the last sent message, no text or amount. References of sent messages are kept 7 days, repeat checks 1 hour.

| Answer | What the app does |
|---|---|
| 200 | Delete the message; update "last sent". |
| 401 `BAD_KEY` | Stop reading, delete the key, show "Đã mất kết nối". Keep waiting messages 24 hours in case the user links the same account again, then delete them. |
| 403 `PERSONAL_OFF` | Stop reading, keep the queue within its 7 days, say "Sổ chi tiêu đang tắt". Check again when opened and at each check-in. |
| 400, 413, 422 | Drop this message, count it as "không gửi được", continue. Never retry. |
| 429 | Pause the whole queue for `error.retry_after` seconds from the JSON body. If missing, 60 seconds. |
| Other 4xx | Pause sending and show "Cần cập nhật app". Keep messages within the 7 days. |
| 5xx, timeout, no network | Retry as above. |

## 6. Staying alive

| Event | Answer |
|---|---|
| Listener disconnected | Call `requestRebind`, the one call Android allows in that state [S5]. On reconnect, read what is still in the shade (§3). |
| Restart, app update | Android binds the listener again **[phone]**. The app also runs its health check. |
| Samsung sleeping apps | Samsung restricts jobs and alarms of apps unused for about 3 days that drain the battery, and stops "deep sleeping" apps completely, currently after 16 days [S6]. One tap opens Samsung's own "never sleeping apps" screen through the deep link Samsung documents: action `com.samsung.android.sm.ACTION_OPEN_CHECKABLE_LISTACTIVITY`, package `com.samsung.android.lool`, `activity_type` 2 [S6]. The user adds the app there. If the link fails, or on other brands, open the app's own settings page and show the brand tip from the current guide. |
| Battery exemption dialog | Not used. Google Play limits who may ask directly [S7], and the settings screens are enough. |
| Force stop | Nothing runs until the app is opened. Only Coin Crew can notice this. |

**Noticing silence.** "No bank messages" may simply mean "no payments", so the app never uses that as a sign. Two independent checks:
1. **On the phone**, every 6 hours and on opening: is access still granted, does the listener answer a call for the current notifications, is a message older than 24 hours still waiting, is the key valid? A problem gives one phone notification, repeated at most once a day, and picture 5.
2. **In Coin Crew:** the phone checks in at most every 12 hours. If it was not seen for 48 hours, or reports a problem, the Android page and the inbox show "Điện thoại chưa báo về từ …" with the fix. No push or email. This also catches force stop, deep sleep, uninstalling and a phone that is off.

**"Gửi thử"** proves the whole chain: the app posts its own notification with a random marker, its listener must see it, and the message goes out as `cc.test`, the existing test source. This marker is the only exception to the "ticked apps only" rule; all other notifications from our own app are ignored.

A payment made while the listener is dead *and* whose notification was swiped away is lost. The app says so and points to spreadsheet import.

## 7. Android versions and hidden notifications

- **Minimum Android 9 (API 28), target API 36.** Google Play requires 36 for new apps and updates since 31 August 2026 [S8].
- **Android 15 and later** hide the content of notifications in which the system detected a one-time code from ordinary listeners [S9]. We are an ordinary listener and do not try to get around it. For real codes this helps us.
- **The risk:** a payment message with a warning such as "Không cung cấp OTP" could be hidden by mistake. We found no Google document on how detection decides, and another app's maker reports that some phones also hide ordinary messages [S10]. MacroDroid is subject to the same rule, so messages it receives today should reach our app too. That is an inference, not proof. **[phone]**
- If hidden text is recognised, the app does not send the placeholder. It counts it and says "Android đã ẩn 1 tin của VCB". The English placeholder is reported as "Sensitive notification content hidden" [S10]; the Vietnamese one is **[phone]**. The same source says the user can switch the hiding off in Android's settings. That also shows one-time codes to every app that reads notifications, so we mention it only as the user's own choice, never as a setup step.
- **Android 17** adds delays for SMS codes [S11]; we do not read SMS.
- Listeners are ignored in a work profile [S5]. A bank app inside Samsung's Secure Folder is probably also invisible **[phone]**.
- Phone notifications need the user's permission from Android 13 [S22]. Ask after notification access. If refused, warnings appear only in the app and in Coin Crew, and "Gửi thử" checks only the sending half and says so.

### First step: the probe

Before anything else, build a throwaway app with **no internet permission**. It listens to the six apps and records only facts, never text: package, post time, which text fields exist and their lengths, group and ongoing flags, whether the same key comes back, whether the text was hidden, whether our rule sees a one-time code, and every connect and disconnect. One button copies this report.

An agent installs it over USB with `adb`; the owner grants access and uses the phone normally for **5 days**, including a night, a restart and an app update. Days 1–3 use Samsung's default battery settings; then the app goes on the never-sleeping list. Google describes the Play Protect block for apps from browsers, chats and file managers [S1], not USB. If the access switch is grey, allow restricted settings in the app's info page [S23].

It passes when:
1. at least one real payment from each of the six apps arrives, not hidden (small transfers if needed);
2. the real package names of TPBank and VPBank are known; today's list marks them unverified;
3. the listener is alive after the night, the restart and the update, or a rebind repairs it.

If 1 fails for one app, that app is listed as unsupported and the owner decides whether to continue. If 3 fails even on the never-sleeping list, stop and redesign.

## 8. Technology, building and signing

**Kotlin, Jetpack Compose, WorkManager; nothing else at runtime.** HTTP, JSON and SQLite come with Android. React Native, Flutter or Capacitor would still need a native listener, plus a second runtime. No analytics or crash library. **[call]**

**Where:** `apps/android/`, a separate Gradle project without a `package.json`, so npm and Nx ignore it. A change only there skips the web e2e tests; mixed with web or API changes it starts all of them (`scripts/select-e2e.mjs`), so keep Android pull requests separate. The app list and test cases stay in `libs/shared/capture`. A script writes the list to JSON for the app, and a test fails when it is out of date.

**Building:** GitHub Actions only, as this computer has no Java or Android SDK. GitHub's Ubuntu machines already have both [S12].
- `android.yml` (pull requests touching the app or shared files): lint, JVM tests, debug build, emulator tests. No secrets.
- `android-release.yml` (started by hand, on `main` only): builds and signs the app bundle. It uses a GitHub environment `play` that needs the owner's approval.

**Signing:** Google keeps the real app signing key (Play App Signing); we hold only an *upload key* [S13].
- The owner runs a small script that creates the upload key with OpenSSL (included with Git), saves it in their password manager and stores it as secrets of the `play` environment. An agent writes the script but never sees the key.
- A lost upload key can be reset through Google [S13].
- The repository is public and so are its artifacts. The signed bundle contains no secret, but keep it 1 day only. Never print the environment or the signing setup.
- Actions are pinned to a commit; the Gradle wrapper is checked in CI.

**Uploading:** the owner drags the bundle into Play Console. Automatic upload needs a Google credential in GitHub, which is not worth it for a few releases. **[call]**

**Versions:** name `0.1.0` in Gradle, raised by hand. The version code is the release workflow's run number; Play never accepts a number twice.

**App Links:** `/.well-known/assetlinks.json` in `apps/web/public` (check after the deploy that it is served as JSON) lists the fingerprints of the **Google** signing key, copied from Play Console after the first upload. New apps may have more than one (a hybrid key and a classical one [S13]); list all. If verification fails, the QR still works through the web page.

**Server address:** release builds use the live address only (production `APP_ORIGIN`, already public in `docs/`). Debug builds have their own app ID and use the owner's test address. If the live address ever changes, the old one must keep answering until all phones are updated.

## 9. Google Play

**What the owner does**
1. Open a developer account: $25 once, own name and card, at least 18 years old, identity check with an ID [S14]. For Vietnam, Google also asks for proof of address, such as a utility bill from the last 90 days, matching the payments profile exactly [S15]. **Start now; this can delay everything else.** Google shows the owner's **legal name, country and developer email** on Google Play [S16].
2. Create the app: name, language Vietnamese, type app, free. The app ID is fixed forever with the first upload.
3. Accept Play App Signing. Upload the first bundle under *Test and release → Testing → Internal testing*.
4. Create the tester list with each friend's **Google Play email**. Never put these in the repository.
5. Copy the signing fingerprints and the opt-in link and pass them to the agent.
6. Send friends the opt-in link: accept, install, connect.

**What an agent can do:** code, texts, icon, screenshots with sample data, answers to forms for the owner to check, signed bundles. **What it cannot do:** open or verify the account, pay, accept terms, sign declarations or press "release".

**Rules for the internal test**
- Up to 100 testers. It can start before the store page is complete, and "might not be subject to" the usual reviews [S17]. Testers normally get new versions within minutes; the first link can take hours.
- The data safety form is not needed while the app is *only* in the internal test [S18]. The financial features form names closed, open and production tracks [S19]. If Play Console asks anyway, use the answers below.
- The privacy page and in-app consent are needed from the first version. The rules on user data do not depend on the review.

**Prepared answers:** no ads; for adults; all functions need a Coin Crew account. Data collected: financial info, messages from other apps, name and email (account label), device identifier (installation number). Encrypted in transit; the user can request deletion; nothing sold. No financial features offered, because the app neither moves nor lends money.

**Risks**

| Risk | Answer |
|---|---|
| Refused because the app reads notifications | Google wants a clear disclosure in the app and an active "yes" *before* the permission, separate from other texts [S20]. Picture 3 does this. Declining leaves the app usable for unlinking only; the back button is not a "yes". |
| Google sees it as spying | One visible purpose, a visible app icon, only listed apps, easy to stop, no hidden mode. |
| Confused with a bank | Neutral name and icon. **No bank logos in the app or on Play**, only letters. |
| Account check fails or takes long | MacroDroid stays. The probe and the server work do not depend on it. |
| Growing beyond 100 | New personal accounts must first run a closed test with 12 testers for 14 days [S21]; full review and all forms apply. A separate decision. |

## 10. Privacy

**Consent screen (picture 3), Vietnamese final draft, `// REVIEW`:**

> **CoinCrew Nhận tin đọc thông báo của {n} app bạn chọn và gửi về máy chủ CoinCrew** để tạo khoản chờ xác nhận, **kể cả khi app đang đóng hoặc bạn không dùng app**.
> Gửi đi: tên app, giờ nhận, tiêu đề và nội dung. Có thể gồm số tiền, số dư, số tài khoản, tên người chuyển.
> Không gửi: mã OTP mà app nhận ra, tin nhắn SMS, thông báo của app bạn không chọn.

**English:** "CoinCrew Nhận tin reads notifications from the {n} apps you chose and sends them to CoinCrew's server to create entries for you to confirm, even when the app is closed or not in use. Sent: app name, time, title and text; this can include amounts, balances, account numbers and the sender's name. Not sent: one-time codes the app recognises, SMS, notifications from apps you didn't choose."

**All data that leaves the phone**

| When | What |
|---|---|
| Linking | the code, a random installation number, phone model, app and Android version |
| A ticked app posts a message that is not a one-time code | the four fields in §3 |
| Check-in, at most every 12 hours, or when something changes | ticked apps, reading works or not, number waiting, app and Android version |

The list of other installed apps is never sent. The app checks only which *listed* apps are present, on the phone.

**After arrival** nothing changes: raw text is deleted when the item is confirmed or dismissed, at the latest after 60 days. AI reading and shared samples remain a separate choice in Coin Crew; the app never mixes them into this consent.

**Existing texts to correct**
- `/privacy` says Coin Crew stores "only" names and bank account numbers, and does not mention bank notifications, although MacroDroid users already send them. Add a section: what is read, why, where stored, how long, the optional AI providers, how to stop and delete. Correct the summary.
- `captureConsent.serverBody` tells people who want everything to stay on the phone to wait for our Android app. This app does not do that. Remove that sentence.
- Play needs a public page that opens without signing in; `/privacy` does.

## 11. Changes in Coin Crew

**Database:** one additive migration, next free number (`0062` today), hand-written with `schema.ts` in step.
- `personal_capture_link_codes`: `code_hash` primary key, `user_id`, `created_at`, `expires_at`, `used_at`; index on `user_id`. Rows older than a day are purged by `purgeCapture`.
- `personal_capture_devices`: `key_id` primary key → `personal_capture_keys`, `user_id`, `install_id`, `device_name`, `app_version`, `android_sdk`, `last_seen_at`, `listener_ok`, `queued`; index on `user_id`. Both tables cascade when the user is deleted.

**Routes**

| Route | Access | Does |
|---|---|---|
| `POST /api/me/personal/capture/link-codes` | signed in, `requirePersonal` | → `{ code, expiresAt }`; at most 20 an hour |
| `POST /api/capture/link/check` `{ code }` | public | → `{ name, maskedEmail }`; email is null for Zalo-only accounts |
| `POST /api/capture/link` `{ code, installId, deviceName, appVersion, androidSdk }` | public | → `{ secret, accountRef, name, maskedEmail, apps }` |
| `PUT /api/capture/device` `{ listenerOk, queued, appVersion, androidSdk, apps? }` | capture key | saves the check-in → `{ name, maskedEmail, apps }` |
| `DELETE /api/capture/device` | capture key | revokes its own key → 204 |
| `GET /api/me/personal/capture/keys` | as today | gains an optional `device` per key |

Rules:
- A wrong, used and expired code all give the same `404 BAD_CODE` (new code in `ApiErrorCode`, with web and app copy). At most 10 attempts per 10 minutes per IP address, counted in `personal_capture_counters` under a hash of the address.
- Mark the code as used in one conditional `UPDATE … RETURNING` before creating the key, so two requests cannot both win. If the answer gets lost, the user takes a new code; the unused key is revoked because it has the same `installId`.
- The limit of 10 active keys stays: revoke the old key of this `installId` first, then check it.
- Key name: `Android · <model>`, cut to 40 characters. `accountRef` is a hash of the user ID, used only to recognise the same account.
- With the personal area off, `check`, `link` and `PUT` answer 403 `PERSONAL_OFF`. `DELETE` always works.

**Android page** (`/settings/capture/android`, picture 6)
- The app comes first with install and connect. Data sharing stays. **MacroDroid is second**, under "Cách khác", and opens today's checklist unchanged. If a MacroDroid key was used in the last 3 days, that row shows its status.
- When linked, the top shows phone model, last check-in, last message, ticked apps, and an unlink button.
- On iPhone, show today's note that this is for Android. Any new Coin Crew user can see the page, so step 1 says an invitation is needed.
- Existing `data-testid` names stay on the MacroDroid checklist.

**Main copy** (`libs/web/capture/src/copy`, all Vietnamese `// REVIEW`)

| Vietnamese | English |
|---|---|
| App CoinCrew Nhận tin · Nên dùng | CoinCrew Nhận tin app · Recommended |
| Đọc thông báo ngân hàng, ví và đưa vào hộp chờ. Không quảng cáo. | Reads bank and wallet notifications into your inbox. No ads. |
| Đang thử nghiệm: bạn cần được mời bằng email Google. | In testing: you need an invitation by Google email. |
| Cài xong, quay lại đây và bấm nút này. | After installing, come back here and tap this button. |
| Kết nối điện thoại này | Connect this phone |
| Đang mở trên máy tính? Hiện mã QR để quét bằng điện thoại | On a computer? Show a QR code to scan with your phone |
| Mã hết hạn sau 10 phút | The code expires in 10 minutes |
| Điện thoại chưa báo về từ {time} ngày {date}. | Your phone has not checked in since {time} on {date}. |
| App đã nhận được tin thật. Tắt MacroDroid để khỏi nhận trùng? | The app received a real message. Turn off MacroDroid to avoid duplicates? |
| Cách khác: MacroDroid. Vẫn dùng được, có quảng cáo. | Other way: MacroDroid. Still works, has ads. |

App texts are in the pictures. The app has Vietnamese and English and follows the phone's language, Vietnamese otherwise.

## 12. Screens

| Picture | Notes |
|---|---|
| [1 Connect](assets/2026-12-29-android-forwarder-app/1-connect.png) | Shown after a code arrives. Without one: logo, "Mở CoinCrew để kết nối" and "Nhập mã". |
| [2 Choose apps](assets/2026-12-29-android-forwarder-app/2-apps.png) | Installed apps first, earlier choices ticked, nothing else preselected. One row per app name, even with several packages. |
| [3 Permission](assets/2026-12-29-android-forwarder-app/3-permission.png) | Consent first; the button then opens Android's setting. Coming back with access on continues to the battery step, one button with a short Samsung explanation. |
| [4 Working](assets/2026-12-29-android-forwarder-app/4-status-ok.png) | "Chạy nền" shows only what Android reports; if Samsung's list cannot be read **[phone]**, the row is a plain "Mở cài đặt pin". |
| [5 Problem](assets/2026-12-29-android-forwarder-app/5-status-problem.png) | One problem at a time, most serious first: access, link, waiting too long, battery. |
| [6 Android page](assets/2026-12-29-android-forwarder-app/6-coincrew-android-page.png) | In Coin Crew. |

They follow `DESIGN.md`: Jade for working, Turmeric for "needs action", 44-pixel touch targets, Be Vietnam Pro. The app must also work with 200% text and TalkBack. Names and addresses are sample data.

## 13. Tests

| Where | What |
|---|---|
| Vitest | Link code: wrong, used, expired, two at once, rate limit, personal area off, same installation, 10-key limit. Device routes: other user's key, revoked key. Migration. Shared one-time-code and reference cases. Screens. No code or key in logs. |
| JVM (Kotlin) | The same shared cases; filter, repeats, updates, groups; every row of the answer table in §5; queue limits; account switch deletes the queue. |
| Emulator in CI (Android 9 and 16) | A small helper app posts notifications, a fake server answers: arrival, offline then online, restart of the app process, access removed, one-time code never written to the database, consent refused. Regex cases on the real engine. |
| Agent in a browser | Android page on phone and computer width, both languages. |
| Owner's phone | Probe (§7). Then: link by button, QR and typed code; six apps; flight mode; restart; night; test message; MacroDroid on at the same time; unlink from both sides; update through Play. |

An emulator cannot prove Samsung battery behaviour or how real bank messages are treated.

## 14. Build order

S = under 200 lines, M = 200–600, L = more. Each step is one pull request and leaves Coin Crew working.

| # | Step | Size | Needs |
|---|---|---|---|
| 0 | Probe app with its workflow, then 5 days on the owner's phone. Build two versions in one run, so both have the same signature for the update test. | S | owner, USB |
| 0b | Developer account | – | owner, start now |
| 1 | Shared test cases, app list as JSON; package names corrected from the probe | S | 0 for the names only |
| 2 | Migration and routes, with tests | M | – |
| 3 | App core: listener, filter, one-time codes, queue, sending | L | 0, 1 |
| 4 | App screens: connect, choose, consent, status | M | 2, 3 |
| 5 | Health check, warnings, Samsung step, "Gửi thử", emulator tests | M | 4 |
| 6 | Android page, warning in the inbox, privacy page, corrected consent text. The app section stays hidden until 7 is done. | M | 2 |
| 7 | Release workflow, upload key script, first upload, `assetlinks.json`, show the app section | S | 0b, 5, 6 |
| 8 | Owner uses it for 2 weeks beside MacroDroid, then invites friends | – | 7 |

**Done when** the owner has had 2 weeks with every payment from the six apps in the inbox, no one-time code there, and no unnoticed stop. Only then talk about removing MacroDroid.

**Left to the builder:** library versions, class names, table details inside the app, exact wording of small messages, icon variant, animation. Not left to the builder: anything in the anti-goals, the consent text, new permissions, new runtime libraries, any change to `otp.ts` or the ingest route.

**Permissions allowed:** internet, network state, notifications, notification listener, start after restart (WorkManager may add wake lock and foreground service). No SMS, camera, contacts, "all packages" or battery exemption.

## 15. Questions for the owner

1. **Is it all right that Google Play shows your legal name, country and a developer email?** Recommended: yes, with a personal account and a separate email address for this. An organisation account needs a registered business.
2. **Name and permanent app ID?** Recommended: "CoinCrew Nhận tin" and `vn.coincrew.nhantin`. The name can change later, the ID never.
3. **May we put the probe on your phone for 5 days over USB?** Recommended: yes. It has no internet access and records no message text. MacroDroid stays on.
4. **Do you approve the consent text in §10 and the new section on the privacy page?** Recommended: yes after your own reading; you are the operator named there. The page is still marked as a draft, so a legal check before going beyond friends is sensible.

## 16. Sources

Read on 2026-12-29 unless marked.

- [S1] [Play Protect guidance: blocked installs and sensitive permissions](https://developers.google.com/android/play-protect/warning-dev-guidance)
- [S2] [Android intents with Chrome](https://developer.chrome.com/docs/android/intents)
- [S3] [Android Keystore](https://developer.android.com/privacy-and-security/keystore)
- [S4] [Jetpack Security releases](https://developer.android.com/jetpack/androidx/releases/security)
- [S5] [NotificationListenerService](https://developer.android.com/reference/android/service/notification/NotificationListenerService)
- [S6] [Samsung application management](https://developer.samsung.com/mobile/app-management.html)
- [S7] [Doze and App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby)
- [S8] [Target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)
- [S9] [Android 15 behaviour changes](https://developer.android.com/about/versions/15/behavior-changes-all)
- [S10] Not official, one app maker's experience: [AutoResponder on Android 15](https://www.autoresponder.ai/post/android-15-allow-sensitive-notifications)
- [S11] [Android 17 behaviour changes](https://developer.android.com/about/versions/17/behavior-changes-all)
- [S12] [GitHub Ubuntu 24.04 image](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
- [S13] [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756?hl=en)
- [S14] [Get started with Play Console](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en)
- [S15] [Documents for Vietnam](https://support.google.com/googleplay/android-developer/answer/15633622?hl=en&co=GENIE.CountryCode%3DVN)
- [S16] [Information for a developer account](https://support.google.com/googleplay/android-developer/answer/13628312?hl=en)
- [S17] [Internal, closed and open tests](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en)
- [S18] [Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)
- [S19] [Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271?hl=en)
- [S20] [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)
- [S21] [Testing rules for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- [S22] [Notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission)
- [S23] [Restricted settings](https://support.google.com/android/answer/12623953?hl=en)
