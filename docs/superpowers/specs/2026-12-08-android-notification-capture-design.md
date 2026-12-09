# Android notification capture (MacroDroid), AI reading and shared samples

Date: 2026-12-08 · Issue: [#121](https://github.com/NguyenVuNhan/Coin-crew/issues/121) (Phase 2 · Stage 2 · sub-task 10 of 12; epic #55) · Blocked by #118 (closed) · Blocks nothing.

Builds on: `2026-11-29-review-inbox-and-capture-keys-design.md` (#118: inbox, capture keys, `POST /api/capture/items`, message learning §6, duplicates, raw-text rules), `2026-11-01-anonymous-feedback-design.md` (D1 → Apps Script → Google Sheet → weekly Gemini digest), and the Mise AI provider chain (`C:\repo\Mise\src\worker\ai\`: `chain.ts`, `meter.ts`, `providers/gemini.ts`, `providers/openai-compatible.ts`).

Research: `docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md`; the #118-session comment on issue #121 (MacroDroid `.macro` format and an untested-on-phone draft patch: `buildCaptureMacro()`, `ANDROID_CAPTURE_APPS`, `parseCaptureLineBody()`). Mockups from this brainstorm (throwaway): `.superpowers/brainstorm/1343-1796693471/content/android-setup-flow.html` (option B chosen), `consent-and-test.html`.

Lines marked **(owner)** were decided or confirmed by the owner in the brainstorm on 2026-12-07/08. **(issue)** comes from issue #121. **(my call)** was proposed by the writer and not objected to; the owner may overrule it.

> **The 11 Phase 2 rules in issue #121 apply unchanged.** Additive migrations only (new tables and indexes; never a column on a Phase 1 table); do not edit the group money code or `libs/api/auth/src/device.ts`; never edit or delete an existing test; at most 50 queries per request and inside the daily row limits; nothing new visible or reachable with the personal area off; personal data private; hand-written SQL migrations with `schema.ts` in step; money in whole smallest units; no push, SMS or email about personal money; do not use the name "ledger"; same screens in `apps/web` and `apps/zalo` (platform-specific actions such as downloading a file go through `usePlatform()`).

---

## 1. Intent

The owner's main phone is Android (Samsung). They pay by QR bank transfer, Samsung or Google Wallet, MoMo, ZaloPay, and cards linked in Shopee and Grab. Every one of those apps already shows a notification. **MacroDroid** on the phone forwards those notifications to CoinCrew, and each one lands in the review inbox from #118, already read, ready to confirm. **(owner, issue)**

Most of the reading already exists (#118 §6: rules, per-user learning on confirm, "needs details", duplicates, raw-text deletion). This ticket adds:

1. The **MacroDroid recipe**: a per-user `.macro` file generated in the browser with the key and the chosen apps filled in, a line-based request body, retry, and a test action.
2. The **setup checklist page** in CoinCrew (Vietnamese first, English second, screenshots).
3. **One-time codes never stored.**
4. **One account-level data consent** (yes/no) that switches on two things: **AI reading** of problem items (Gemini, then Groq, in a quiet hourly batch) and **shared samples** (masked, no identity) forwarded to the owner's Google Sheet for a weekly Gemini analysis, from which the owner adds built-in formats for everyone through a normal code change. **(owner)**

Personal learning (#118) stays per user and always on. Global learning only ever comes from users who said yes, and a person (the owner as maintainer) decides what becomes a built-in format. **(owner)**

## 2. Goals, non-goals, anti-goals

### Goals
1. A user with personal area on can set up Android capture from one checklist page in a few minutes, without typing a key or URL. **(owner: one-click install, option B)**
2. They choose which bank and wallet apps are forwarded; the downloaded file contains exactly those. **(owner)**
3. Each forwarded notification sends app package, title, full text and arrival time; the phone does no reading. **(issue req. 2; owner)**
4. One-time codes are dropped before any text is stored. **(issue req. 5)**
5. Unreadable or wrongly read items are handled quietly in the background: AI reading for consenting users, samples for global learning. **(owner)**
6. A test action proves the phone → CoinCrew path works. **(issue req. 8)**
7. The guide is honest about limits (notification access, battery settings per brand, offline loss, spreadsheet import as the safety net). **(issue req. 9)**

### Non-goals
- **A native Android app** or on-phone reading (Gemini Nano via ML Kit/AICore). Moved to a separate future epic. **(owner)** Research note for that epic: Chrome on Android does not expose the built-in Prompt API to websites; Gemini Nano is available to native apps via ML Kit GenAI on Android 14+ flagships (Galaxy S24/S25/S26, Z Fold/Flip 6+); Samsung Galaxy AI has no third-party API; MacroDroid reportedly has an "AI LLM Query" action (cloud key or on-device model), unverified.
- **SMS forwarding.** The owner's banks notify by app; SMS is an option they do not use. The endpoint already accepts `sms:<sender>` sources, so an SMS trigger can be added later. **(owner; my call to defer)**
- **Tasker.** MacroDroid only. **(owner, #118 session)**
- **Investment apps** (Infina, Tikop, OKX, Binance, BingX, VCBF, Fmarket): not in the app list. **(owner)**
- **Per-wallet notification switch** (issue req. 11): dropped. The hidden "Enable wallet notification" option on the wallet form stays hidden and untouched. **(owner: "we have no wallet switch, only the yes/no for data consent")**
- Reading email; automatic confirmation; changes to #118's duplicate, income or raw-text rules. **(issue)**

### Anti-goals (a failure even if it works)
- A one-time code's text reaching any table, log, AI provider or the Sheet.
- Any message text going to an AI provider or the Sheet for a user who did not say yes. With "no" there is **no AI at all**, including Cloudflare Workers AI. **(owner)**
- A shared sample carrying a user id, device, key, account digits, names or balances.
- An AI reading marking an item "looks fine" (I4 in #118) on its own.
- A shared sample changing how anyone's messages are read without the owner reviewing it.
- The setup page implying messages stay on the phone. They go to CoinCrew's server (Cloudflare) to be read; the consent sheet says so. **(owner)**
- The macro flooding the endpoint (e.g. one notification re-posted in a loop).

## 3. The MacroDroid recipe

| # | Decision | Source |
|---|---|---|
| M1 | **One `.macro` file per download, built in the browser** (the secret exists only client-side at key creation; the server keeps the hash). JSON `{ macro: {...}, macroExportVersion: 1 }` with a `NotificationTrigger` (`m_packageNameList` = chosen packages, `m_applicationNameList` = names, `m_ignoreOngoing: true`, `m_supressMultiples: true`) and an `HttpRequestAction` (`requestType: 1` POST, `urlToOpen` = the capture endpoint on the current origin, header `Authorization: Bearer cck_…`, `contentType: text/plain`). Built by `buildCaptureMacro()` in `@cc/core` (draft in the issue comment). | owner (#118 session) |
| M2 | **Line body, not JSON** (MacroDroid pastes magic text as-is; quotes and new lines break JSON). Lines: `cc-md1` / app package / notification time / title / text (all remaining lines). Read by `parseCaptureLineBody()` before JSON parsing in `POST /api/capture/items`. The draft in the issue has no time line; add it. | owner (#118 session); time line my call |
| M3 | **Idempotency:** `external_ref` = hash of (package, notification time, title, text), so a retried or doubled send stores once (#118 D1). | my call |
| M4 | **Retry:** when the HTTP action fails (no response or 5xx/429), wait and retry, about 3 tries over ~30 minutes; then give up. No retry on 4xx other than 429. | owner ("not yet" a problem; this is enough) |
| M5 | **Test action:** the same macro has a second, manual trigger (e.g. a MacroDroid shortcut/launcher trigger) that sends a test body (package line `cc.test`). The item is stored with `meta.test = true`, labelled "Thử" in the inbox, excluded from learning, AI and samples. A test item can only be dismissed (no "Xác nhận", left out of the "looks fine" batch), so it never becomes a transaction. The test body's time line carries the send time to the second, so each test run hashes differently and is never folded into an earlier one as a duplicate. CoinCrew's checklist waits for it (polls the user's latest test item, at most every 5 s for 2 min). A "send from CoinCrew" button is not used, since it proves nothing about the phone. | my call (issue req. 8) |
| M6 | **App list** (`ANDROID_CAPTURE_APPS`): the research list (draft in the issue) plus Shopee (`com.shopee.vn`), ShopeePay (`com.beeasy.toppay`), Grab (`com.grabtaxi.passenger`), Samsung Wallet (`com.samsung.android.spay`). Package names marked "to verify on the owner's phone" except those already in fixtures. Nothing ticked by default. | owner (apps used); defaults my call |
| M7 | **Re-download** (e.g. to change apps) creates a new key named "MacroDroid · DD/MM"; the page then offers to revoke the previous MacroDroid key(s). Keys stay within #118's cap of 10. | my call |

**Owner's phone export comes before building (owner, 2026-12-09).** The owner hand-builds a small macro in MacroDroid (notification trigger on one bank app, HTTP POST with the line body, a retry, and a manual "send test" trigger) and sends its export plus the real package names. The macro tasks start from that export, and the golden `.macro` fixture is based on it. Non-macro work (consent, AI, samples, OTP drop, screens) can start meanwhile. From the export the builder records in this spec: magic-text syntax (`{not_title}` vs `[not_title]`, and the variable for notification time); whether opening a downloaded `.macro` goes straight into MacroDroid or needs Export/Import → Import; how retry and the second trigger are best expressed in the exported JSON (export a hand-built macro from the phone and copy its shape); whether the free MacroDroid tier is enough (one macro); the real package names in M6.

**Phone findings (2026-12-09, owner's Galaxy S26 Ultra, MacroDroid 6.2.9, export format 2).** Export fixture: `libs/shared/core/src/capture/__fixtures__/owner-export.macro` (the macro only, placeholder key and URL).
- **Magic text:** both `{…}` and `[…]` work. Notification fields: `{not_app_package}`, `{not_timestamp}`, `{not_title}`, `{notification}` (text), `{not_text_big}` (expanded text); also `{system_time_ms}` and `{lv=<local var>}`. The line body is built in a local string variable `cc_body` and sent as `{lv=cc_body}`. The format of `{not_timestamp}` is still unseen (the test path uses `{system_time_ms}`, epoch ms).
- **Shape:** `NotificationTrigger` (`m_packageNameList`, `m_applicationNameList`, `m_supressMultiples`, `m_ignoreOngoing`), `EmptyTrigger`; actions `IfConditionAction` (`TriggerThatInvokedConstraint`) / `SetVariableAction` / `ElseAction` / `EndIfAction`; `LoopAction` (`m_fixedOptionCount: 3`) containing `HttpRequestAction` (`requestConfig`: `requestType 1`, `contentType "text/plain"`, `contentBodyText`, `headerParams [{paramName, paramValue}]`, `blockNextAction true`, `saveReturnCodeToVariable true`, `returnCodeVariableName "cc_code"`), an `IfConditionAction` with two `MacroDroidVariableConstraint` (`cc_code > 199 AND cc_code < 429`) → `BreakFromLoopAction`, and `PauseAction` (`m_delayInSeconds 600`, `m_useAlarm true`); `localVariables` `cc_body` (string) and `cc_code` (int). MacroDroid asks for the "Alarms and reminders" permission for the wait.
- **Real packages:** VCB `com.VCB`, Xanh SM `com.gsm.customer`, Grab `com.grabtaxi.passenger`, ACB ONE `mobile.acb.com.vn`, MoMo `com.mservice.momotransfer`, ZaloPay `vn.com.vng.zalopay`.
- **Export/import:** "Export/Import → local storage" writes a full `.mdr` backup (all macros plus settings). Per-macro "Share macro" produces `<name>.macro` through the Android share sheet.
- **MacroDroid opens only `.mdr` / `.emdr` / `.ablock` files** (VIEW intent, type `application/mdr`), not `.macro`. A minimal `.mdr` holding `{ "macroList": [macro], "exportFormat": 2, "exportAppVersion": 602000009 }` opens MacroDroid's Import screen ("This file contains 1 macro"). **"Select items to import" → tick → Import → OK (with "Clear existing data on import" left unticked)** adds the macro and keeps existing ones. The other option, **"Clear Existing and Import All", wipes the user's macros**, so the guide must warn against it. **The download is therefore `CoinCrew.mdr`, built in that minimal shape (decision replaces M1's `.macro`).**
- **Notification time:** `{not_timestamp}` is **epoch milliseconds** (e.g. `1796783743329`), already handled by `parseCaptureLineBody`. A real notification posted on the phone arrived as `cc-md1\n<package>\n<epoch ms>\n<title>\n<text>`, with quotes and punctuation intact.
- **Test path:** "Test trigger" on the `EmptyTrigger` (macro → tap the trigger) fires the test branch. **The macro-level "Test actions" (long-press the macro) fires no trigger, so it takes the Else branch, and MacroDroid then sends the magic text literally (`{not_app_package}` …).** Decisions for the generated file: invert the If (`Trigger Fired: Notification Received` → real body, `Else` → test body), so both "Test actions" and "Test trigger" send the `cc.test` body, and the guide says "giữ macro → Test actions". The endpoint also rejects (400) a line body whose package line is still an unfilled `{…}` token.
- **Ongoing notifications:** "Ignore ongoing notifications" (`m_ignoreOngoing`) is a checkbox on the trigger; the generated file sets it to `true`.
- **Android 15+:** MacroDroid warns that with "Enhanced notifications" on, OTP content may be withheld from it. That is extra protection; the server-side OTP drop (A1) still applies.
- **Free tier:** enough for one macro (with ads).

**End-to-end check (2026-12-09 20:15–20:23, same phone, tunnel build 457b23bd).**
- **Download:** the checklist page saved `CoinCrew.mdr` (15.9 KB) to Downloads, and the key `MacroDroid · 09/12 20:20` was created. Chrome's "Open" on the download bar opens Chrome's **Downloads list**, not the file; tapping `CoinCrew.mdr` there opens MacroDroid's Import screen.
- **Import:** "Select items to import" → tick → Import → OK added the macro **switched on**, next to the existing (disabled) "Coin Crew test" macro. The trigger lists the six ticked apps by name.
- **Trigger icon:** MacroDroid draws the Notification Received trigger with a red warning-triangle icon. That is its normal icon, not an error; the guide should say so if users ask.
- **Permissions:** notification access and "Alarms & reminders" were already granted on this phone, so no prompt appeared. A first-time phone has not been seen yet.
- **Test send:** "Test actions" twice → two `POST /api/capture/items 200`, two separate `cc.test` items (not folded), the page step turned "Đã xong" with "Lần thử gần nhất nhận lúc 20:21". Each test item opens with only "Bỏ qua".
- **Fix found:** the "Xác nhận 3 lần để CoinCrew nhớ mẫu này" hint showed over a day holding only test items; test items are now excluded from it.
- **Not yet seen:** a real bank or wallet notification through the generated macro, the OTP drop on a real OTP, and a first-time phone's permission prompts.

## 4. Arrival in CoinCrew

| # | Decision | Source |
|---|---|---|
| A1 | **One-time codes are dropped first.** Before any insert (item, raw, template, counter excepted), if the text matches the OTP rule (cues such as `OTP`, `smart otp`, `mã xác thực`, `mã OTP`, `ma xac thuc`, `verification code`, `không cung cấp`/`khong cung cap` + a 4–8 digit code), the endpoint answers 200 `{ id: null, ignored: true }` and stores nothing. Today `cues.ts` puts these under "probably not a payment" with their text kept; this changes that path only for OTPs. Other not-payment messages (ads, balance alerts, login notices) keep #118's folded section. | issue req. 5 |
| A2 | Known layouts: #118 §6 unchanged (user templates → first guess). New: **built-in formats** (A6) are consulted after the user's own templates and before the first guess. | my call |
| A3 | **Problem items** = waiting capture items that are "needs details" (no amount), or read only by the first guess ("Chưa quen"), not test, not OTP. They appear immediately as today. If the user's consent is yes, the item is added to the AI queue (§5). | owner ("process asynchronously, gather quietly") |
| A4 | **Wrongly read items** = items confirmed with any parsed field corrected (amount, direction, merchant, date). The fields as read (by rules, and again after AI fills them) are snapshotted in the item's `meta.read`; confirm compares the final draft with that snapshot. Filling a field that was empty is not a correction; changing an AI-filled field is. On confirm, if consent is yes, a masked sample is queued (§6) before the raw text is deleted. | owner; snapshot rule my call |
| A5 | Incoming money and duplicates: #118 rules unchanged (MoMo + VCB for one payment → "Có thể trùng"). | issue req. 6–7 |
| A6 | **Built-in formats** (`BUILTIN_CAPTURE_TEMPLATES` in `@cc/core`, one entry per reviewed sample, each with a fixture test) read items for every user. They follow #118's trust rule per user (not "looks fine" until 3 clean confirmations by that user; then copied into the user's templates as trusted). | my call |

## 5. AI reading (consent yes only)

| # | Decision | Source |
|---|---|---|
| R1 | **Hourly, in the background, on its own cron trigger.** A fifth trigger (e.g. `45 * * * *` in `apps/api/wrangler.jsonc`; the free plan allows 5) runs the AI batch and sample delivery, so it does not share the default hourly branch's 50-query budget with `purgeCapture`, `checkUsage`, feedback retry, reminders and notices. No alert to the user; the item's guess simply improves. Items confirmed or dismissed before the run are skipped. | owner; hourly and own trigger my call |
| R2 | **Provider chain** ported from Mise: Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`, already in `env.ts`) → Groq (`GROQ_API_KEY`, `GROQ_MODEL`, new optional secrets). On 429/quota/timeout/bad output, try the next; if all fail, leave the item for the next run; after 3 failed runs, stop trying (the item stays "needs details"). Missing key → that provider is skipped. No Cloudflare Workers AI. | owner (Mise approach); chain order and no Workers AI my call |
| R3 | **Batched prompts:** up to 10 items per call, at most 10 items per user and 30 items per run in total (oldest first), to stay inside free quotas and the 50-query budget. The prompt asks for strict JSON per item: amount (string, smallest unit), currency, direction, merchant, occurred_at, account last 4, `not_payment` flag; validated with zod; invalid fields ignored. | my call |
| R4 | **Masking before sending:** account and card digits → last 4 only (`****1234`); balances (MONEY after a balance cue) → `[SỐ DƯ]`; Vietnamese personal names (runs of 2–5 upper-case words starting with a common surname list: NGUYEN, TRAN, LE, PHAM, HOANG, HUYNH, PHAN, VU, VO, DANG, BUI, DO, HO, NGO, DUONG, LY…) → `[TÊN]`. Merchant text and amounts are kept (needed to read). Masking lives in `@cc/core` (`maskCaptureText`) with unit tests. | owner ("blank digits and names"); rules my call |
| R5 | **Result:** fills the item's draft fields the item lacks or that the first guess produced, stored with `meta.ai = true`. The item stays "Chưa quen" and is never "looks fine" from AI alone. When the user confirms, #118 learning binds roles as usual, so the next message of that layout needs no AI. | my call |
| R6 | **Metering:** each call writes one row to `personal_capture_ai_calls` (provider, ok, error_code, latency_ms, items, created_at; no text, no user id); rows older than 90 days are purged by the same cron. Visible only in logs/D1 for now. | Mise; my call |

## 6. Shared samples and global learning (consent yes only)

| # | Decision | Source |
|---|---|---|
| S1 | A sample is queued for (a) a problem item (A3) the first time its fingerprint is seen, and (b) a wrongly read item on confirm (A4). Not every notification. | owner |
| S2 | **Masked harder than for AI:** R4's masking plus the memo/free-text span (`TEXT` tokens) → `[NỘI DUNG]`, amounts kept as written (format matters), date/time kept. Stored with source package, reason (`unknown`/`corrected`), the corrected field names for (b), and the fingerprint. **No user id, key, device or item id.** | owner (no identity); details my call |
| S3 | **Deduplicated** by (source, fingerprint, reason): at most one `unknown` and one `corrected` sample per layout across all users. | my call |
| S4 | **Delivery like feedback:** inserted into D1, forwarded to an Apps Script web app that appends to the owner's Google Sheet (new optional secrets `CAPTURE_SAMPLES_WEBHOOK_URL`, `CAPTURE_SAMPLES_TOKEN`; unset → rows stay in D1). The hourly cron retries undelivered rows (pattern: `apps/api/src/feedback/deliver.ts`, `scripts/feedback-apps-script.gs`). Delivered rows are deleted after 30 days. A new `scripts/capture-samples-apps-script.gs` is added. | owner ("similar to how we set up the feedback") |
| S5 | **Weekly analysis is outside the product:** the owner runs a scheduled Gemini action on the Sheet once a week, then adds good layouts as built-in formats (A6) with fixture tests in a normal pull request. | owner |

## 7. Consent

| # | Decision | Source |
|---|---|---|
| C1 | **One account-level yes/no** covers both AI reading (§5) and shared samples (§6). Stored in a new table `personal_capture_consent` (user_id pk, choice `yes`/`no`, decided_at). No row = not asked = treated as no. | owner ("same yes") |
| C1b | **Covers every capture source.** A "yes" applies AI reading and samples to every captured item of that user, whether it came from MacroDroid or the iPhone Shortcut (#118). The iPhone guide gets the same consent step as Android step 2, so iPhone-only users are asked too. | owner (2026-12-09) |
| C2 | Asked once at checklist step 2 (Android) or the matching iPhone guide step; changeable any time in "Khóa nhập tự động" settings. Turning it off stops new AI calls and new samples at once; already-delivered samples are not recalled (they hold no identity), which the sheet says. | owner; recall wording my call |
| C3 | **The sheet lists everything** (owner): what is read by AI (problem messages) and by whom (Gemini, Groq), that they **may use the content for training**; what is shared (masked layout samples) and where (CoinCrew team's Google Sheet), without identity; what is always removed first (account and card digits, names, balances, plus message content for samples) with a masked example; what "Không" means (no AI at all; CoinCrew's own rules only; nothing shared); and that messages are sent to CoinCrew's server to be read, so anyone who wants everything to stay on the phone should wait for CoinCrew's Android app. | owner |

## 8. Screens

Phones first at 375px, Vietnamese first, English second, new Vietnamese lines `// REVIEW`. Wrappers from `libs/web/ui` and theme colours only. Run `/impeccable` before building (issue "How to work"). Tests select by `fsl-*` classes and `data-testid`.

1. **"Khóa nhập tự động" settings** (`CaptureKeysScreen`): a new row "Cài cho Android (MacroDroid)" at the top, and a "Chia sẻ dữ liệu" row showing the consent state (opens the sheet). The inbox empty state ("Chưa có khoản nào chờ") links to the Android setup. **(my call)**
2. **Android setup: one checklist page (option B, owner)**, route under the personal area. Steps, each a card that shows a check when done; done-state is derived from data where possible (apps chosen and consent from saved state, download from a key named "MacroDroid · …" existing, test from a test item arriving) **(my call)**:
   1. **Chọn app**: list of `ANDROID_CAPTURE_APPS` with checkboxes, none ticked by default; summary when collapsed ("8 app: VCB, MoMo… · Sửa"). The chosen list is saved per user (new table or a JSON row in `personal_capture_consent`; builder's choice).
   2. **Chia sẻ dữ liệu**: opens the consent sheet (C3). Mockup: `consent-and-test.html` left.
   3. **Tải file cho MacroDroid**: link "Cài từ Google Play"; primary button "Tải file .macro" creates the key (#118 key route) and downloads the file via `usePlatform()`; note "Khóa được tạo và điền sẵn trong file". After a re-download, offer to revoke older MacroDroid keys (M7).
   4. **Mở file trong MacroDroid**: short steps + screenshot.
   5. **Cho phép đọc thông báo & tắt tiết kiệm pin**: steps + screenshots; per-brand battery tips, Samsung first (Pin › Giới hạn nền › remove MacroDroid from "Ứng dụng ngủ"), then Xiaomi, Oppo, Google Pixel as short text tips.
   6. **Gửi thử**: tells the user to run the test action in MacroDroid; waits; success "✓ Đã nhận lúc HH:mm từ MacroDroid"; after 1 minute without it, a Turmeric note listing checks (macro on, notification access, network). Mockup: `consent-and-test.html` right.
   Footer: honest limits line (offline loss; spreadsheet import as safety net). **(issue req. 9)**
3. **Inbox:** test items carry a "Thử" pill and offer only "Bỏ qua"; nothing else changes.
4. **iPhone guide (#118):** gains the same "Chia sẻ dữ liệu" step, opening the same consent sheet (C1b).

Screenshots come from the owner's phone during the real-phone check; placeholders until then. Zalo Mini App: the page renders; downloading the file goes through `usePlatform()` (if the Zalo shell cannot save files, show the "open CoinCrew in Chrome on your phone" note). **(my call)**

## 9. Data (next free migration, `0047_personal_android_capture.sql`; all new tables; `schema.ts` in step by hand)

- `personal_capture_consent` (user_id pk, choice, decided_at, apps_json nullable: chosen packages).
- `personal_capture_ai_queue` (item_id pk → planned item, user_id, attempts, last_error, next_run_at, created_at). Deleted when the item is resolved, read by AI successfully, or after 3 attempts. Index on (next_run_at).
- `personal_capture_ai_calls` (id, provider, ok, error_code, latency_ms, items, created_at). No user id.
- `capture_samples` (id, source, fingerprint, masked_text, reason, corrected_fields, created_at, delivered_at). Unique (source, fingerprint, reason). No user id. Not "personal" data by design (masked, anonymous), so it is not behind `requirePersonal`; nothing reads it through any route.

## 10. Cost per action (Cloudflare free plan)

| Action | Queries | Rows written |
|---|---|---|
| Capture POST, OTP | ~4 (key, owner switch, counter, return) | 1 (counter) |
| Capture POST, normal | #118's ~12 + 1 consent read + 1 builtin lookup (in-memory, 0) + 0–2 (AI queue insert, sample insert) | #118's ~5 + 0–2 |
| Confirm (wrongly read, consent yes) | #118's ~10 + 1 sample insert | +1 |
| Hourly AI run (own trigger) | ~1 queue select + 1 raw select + 1 consent select + ≤30 item updates batched in `db.batch` + 1 queue update batch + ≤3 call-log inserts batched ≈ 8–10 statements groups, ≤ 45 queries | ≤ ~65 (30 items × 2 + calls) per run, ≤ ~1,600/day worst case |
| Sample delivery (hourly, with feedback retry) | 1 select + 1 batched update | ≤ undelivered count |
| Setup page | key create (#118) + consent upsert + apps save + test-item poll (1 query per poll, ≤ 24 polls) | 2–3 |

Worst case well under 2% of the daily 100,000 rows written. **(my call)**

## 11. Tests (beyond unit tests for every rule above)

- `buildCaptureMacro()` output matches a golden `.macro` fixture (packages, URL, header, line body, retry, test trigger). **(issue draft)**
- Line body: package, time, multi-line text with quotes, CRLF, empty title; JSON bodies still work. **(issue draft)**
- **An OTP notification is never stored**: no planned item, no raw, no template, no sample, no AI queue row; response `ignored: true`. **(issue "done when")**
- **An unreadable notification arrives as "needs details"** with raw text. **(issue "done when")**
- Consent no / no row: nothing is queued for AI or samples, and the AI runner sends nothing for that user (provider fetch mocked and asserted not called).
- Consent yes: problem item queued; runner masks text (assert the outgoing prompt holds no account digits beyond last 4, no `[SỐ DƯ]` values, no listed surnames); result fills the draft with `meta.ai`; item is not "looks fine".
- Provider fallback: Gemini 429 → Groq used; all fail → attempts incremented, item untouched.
- Sample: masked (no digits beyond last 4, no names, no memo text), no user id column, deduped by fingerprint, delivered and retried like feedback.
- Test item: labelled, excluded from learning, AI and samples.
- Built-in formats: a fixture per format reads correctly for a user with no templates; not "looks fine" before 3 clean confirmations.
- Personal switch off: setup route, consent route and app list unreachable; capture key refused (existing). **(rule 5)**
- Second account cannot read or change another user's consent, app list or queue. **(rule 6)**
- Real-sample fixtures from the owner's phone for every supported format (personal details replaced). **(issue "done when")**
- `npm test`, `npm run typecheck`, `npm run lint`, Playwright `golden-path` and `walkthrough` pass.

**Done when (issue):** a real bank transfer and a real wallet tap on the owner's Android phone each appear in the inbox with the right amount and direction; the tests above pass.

## 12. Left to the builder

Component structure; exact copy (Vietnamese `// REVIEW`); the AI prompt text and zod schema shape; where the chosen-apps list is stored (C1 table column or its own table); how the test-item poll is exposed (a small "latest test item" route under the personal guard, or reuse of the inbox list); the Apps Script code and Sheet columns; per-brand battery tip wording beyond Samsung; the exact MacroDroid JSON for retry and the second trigger (copy from a phone export); the surname list's completeness. Record the phone-verification answers (§3) in this spec when known.

## 13. Future work

- **Native Android app epic** (owner): notification listener, Gemini Nano via ML Kit for on-phone reading, so "everything stays on the phone" becomes possible.
- SMS trigger in the macro if the owner turns on SMS banking.
