# A choice about data sharing · 31 December 2026

**Chosen by the owner:** one page, "Chia sẻ dữ liệu", in the account menu with three switches, all off at first.

This is not legal advice.

## The design

**Decided by the owner:** option 2, "One page with three switches, all off at first".

**Decided by the coordinator**, marked **[C]** below:

- Everyone starts with all three off and is asked again, people who said yes earlier included. An earlier no stays no.
- Booking pictures ask before the first one is sent.
- The email defaults are not part of this work.
- The guard keeps its plan check, so a Google key on a free plan never gets personal data.
- Pictures of bank messages, receipts and statements are read on the device only. They are never sent, also not with a switch on.

### Options that were weighed

| | For | Against |
|---|---|---|
| 1. One switch | Simplest to see | Cannot hold "AI yes, samples no" |
| **2. One page, three switches (chosen)** | Each question is clear; one stored answer each | Three things to read |
| 3. No outside AI | Strongest promise | Removes a feature before reading on the device is proven |

There is no master switch above the three. It would be a fourth answer that can disagree with the others.

### The three answers

| Purpose name in code | Covers | Stored in |
|---|---|---|
| `messages` | Text of bank messages our rules cannot read, to Google or Groq | `personal_capture_consent.choice`, as today |
| `samples` | Partly hidden samples to the team's Google Sheet | `samples_choice`, as today |
| `bookingPictures` | Court booking pictures to Google, **and nothing else** | new `booking_pictures_choice` in the same row |

The third purpose is named after booking pictures on purpose. A future feature for bank pictures has no purpose it could use, so the guard refuses it **[C]**.

### Asking again can only narrow sharing [C]

Each yes gets the version number of the text the person saw. A yes counts only when that number is the current one.

| Stored today | Counts as | Change |
|---|---|---|
| yes | not answered, so off; asked again | narrower |
| no | no | none |
| nothing | not answered, so off | none |
| booking pictures, nothing stored | not answered, so off | narrower |

No old answer turns into a yes, and no row has to be rewritten. Two edges:

- **An old app version** still shows the old text. Its yes is saved without a number and so does not count. Its no counts at once.
- **Later text changes:** raising the number asks everybody again.

### Where it sits

Account menu, last group, directly above "Thông báo quyền riêng tư" (`AccountMenu.tsx:417`). The rows in Auto-import keys and Android setup open the same sheet.

```
 +--------------------------------------------+
 | (eye-off) Chia sẻ dữ liệu     Đang tắt   > |
 | (shield)  Thông báo quyền riêng tư       > |
 +--------------------------------------------+

Chia sẻ dữ liệu                             x
 Tất cả đều tắt sẵn. CoinCrew vẫn dùng được
 khi bạn tắt hết.
 +--------------------------------------------+
 | Đọc tin ngân hàng bằng AI           (o  )  |
 | Tin nào CoinCrew chưa đọc được ...         |
 | Hiện chưa dùng, nên chưa gửi gì đi.        |
 |--------------------------------------------|
 | Đọc ảnh đặt sân bằng AI             (o  )  |
 | Khi bạn chọn ảnh đặt sân ...               |
 |--------------------------------------------|
 | Gửi mẫu tin cho đội CoinCrew        (o  )  |
 | Tin lạ hoặc đọc sai ...                    |
 +--------------------------------------------+
 Ảnh tin ngân hàng, hóa đơn và sao kê không
 bao giờ được gửi cho AI. ...
 Không gồm: ...
```

All three switches always show. Each saves at once and goes back if saving fails. When the server has no usable key for a purpose, its row says that it is not in use. Guests have no account and cannot use any of the three features, so they see no row.

Components: `GroupedList`, `Item`, `ui/switch`, `Sheet`, `InlineError`, `Button`, all existing.

### Wording

Vietnamese lines are drafts and get `// REVIEW`. The training line is true because the guard refuses a Google key that is not declared paid, and Groq's agreement rules out training [Q2].

| Key `dataSharing.*` | Tiếng Việt | English |
|---|---|---|
| `title` | Chia sẻ dữ liệu | Data sharing |
| `allOff` | Đang tắt | Off |
| `someOn` | Đang bật {n} | {n} on |
| `intro` | Tất cả đều tắt sẵn. CoinCrew vẫn dùng được khi bạn tắt hết. | Everything starts off. CoinCrew still works with all of it off. |
| `messagesTitle` | Đọc tin ngân hàng bằng AI | Read bank messages with AI |
| `messagesBody` | Tin nào CoinCrew chưa đọc được sẽ gửi tới Google hoặc Groq để đọc. Chúng tôi cố che tên, số tài khoản và số dư, nhưng có thể còn sót. | Messages CoinCrew can't read are sent to Google or Groq. We try to hide names, account numbers and balances, but some may be missed. |
| `picturesTitle` | Đọc ảnh đặt sân bằng AI | Read booking pictures with AI |
| `picturesBody` | Khi bạn chọn ảnh đặt sân để tự điền, cả tấm ảnh được gửi tới Google, không che gì. Ảnh có thể có thông tin của người khác, chỉ gửi khi họ đồng ý. | When you pick a booking picture to fill in the form, the whole picture goes to Google with nothing hidden. It may show other people's details, so send it only if they agree. |
| `samplesTitle` | Gửi mẫu tin cho đội CoinCrew | Send message samples to the CoinCrew team |
| `samplesBody` | Tin lạ hoặc đọc sai được che bớt rồi lưu vào Google Sheet của đội để đọc đúng hơn. Có thể còn sót thông tin. Mẫu đã gửi không lấy lại được. | Unfamiliar or misread messages are partly hidden and kept in the team's Google Sheet so we read them better. Some details may be missed. Samples already sent can't be taken back. |
| `notInUse` | Hiện chưa dùng, nên chưa gửi gì đi. | Not in use right now, so nothing is sent. |
| `noTraining` | Google và Groq không dùng dữ liệu này để huấn luyện AI, nhưng có thể giữ một thời gian để chống lạm dụng. | Google and Groq don't use this data to train AI, but may keep it for a while to prevent abuse. |
| `never` | Ảnh tin ngân hàng, hóa đơn và sao kê không bao giờ được gửi cho AI. Đừng chọn chúng làm ảnh đặt sân. | Pictures of bank messages, receipts and statements are never sent to AI. Don't pick one as a booking picture. |
| `notCovered` | Không gồm: máy chủ CoinCrew, đăng nhập, thông báo và email, góp ý, những gì bạn tự chia sẻ, và những gì người khác trong nhóm gửi. | Not covered: CoinCrew's own server, sign-in, notifications and email, feedback, what you share yourself, and what other people in a group send. |
| `againTitle` | Chọn lại việc chia sẻ dữ liệu | Choose again what you share |
| `againBody` | Lời giải thích cũ chưa đúng: có thông tin chưa che được hết. Chúng tôi đã tắt chia sẻ cho đến khi bạn chọn lại. | Our earlier explanation was wrong: some details could not be hidden. We turned sharing off until you choose again. |
| `againOpen` / `againKeepOff` | Xem lựa chọn / Để tắt | See the choices / Keep it off |
| `askTitle` | Gửi ảnh này tới Google để tự điền? | Send this picture to Google to fill in the form? |
| `askAllow` / `askAttach` | Cho phép đọc ảnh / Chỉ đính kèm ảnh | Allow reading pictures / Only attach the picture |

The line `never` does not say that pictures are read on the device, because that is not built yet. The last sentence is there because the app cannot tell what a chosen picture shows.

### When a switch is off

| Feature | Without sharing | Finishing the task |
|---|---|---|
| Bank messages | Our own rules read known layouts | The message waits in the inbox; fill in what is missing. |
| Booking picture, not answered | The picture is attached and the question opens. Nothing is sent before a yes **[C]**. | "Chỉ đính kèm ảnh" stores "no". Type club, courts, time and cost. Closing the question stores nothing. |
| Booking picture, "no" | The button reads "Gửi kèm ảnh đặt sân", as it does today without a key. No repeated question. | Same. Changing it is done in the account menu. |
| Samples | Nothing is made or sent | Nothing to finish |

People whose earlier yes no longer counts see one card at the top of the inbox with "Xem lựa chọn" and "Để tắt". It shows only while that purpose is in use on the server, so nobody is asked about something that does nothing.

### Waiting data

- **AI queue:** deleted on "no". Also emptied when a yes starts to count, so a new yes covers new messages only.
- **A run in progress:** permission is read again just before each person's messages go, for at most 3 people per run. The rest wait in the queue, oldest first, for the next hourly run. A request already on its way cannot be recalled.
- **Spending book off:** its queue is skipped too.
- **Samples:** keep the owner's id **until sent**, then erase it. "No" and account deletion remove waiting samples, and sending checks the permission again. Waiting samples without an owner are deleted, never sent. From the moment of sending, a sample carries no user id.
- **Merging two accounts:** the account that stays keeps its answers, except that a "no" on either side becomes "no", even when it had no row itself.

### One guard on the server

1. **One way out.** `@cc/api-util/outgoing` holds the only outside `fetch` of the API and the list of receivers. A *needed* receiver is called with `sendNeeded`. An *optional* one names the purposes it may be used for and is called with `sendShared`, which refuses without a permit.
2. **One permission reader.** `@cc/api-db/sharing` reads the answer and issues a permit for one person and one purpose, valid for 60 seconds. No row, "no", an outdated yes or a database error gives none.
3. **Plan check [C].** The plain server setting `GEMINI_PLAN` must be `paid`. Otherwise Google counts as not set up and `sendShared` refuses it, even with a key and a yes. It is the owner's statement; code cannot verify it.
4. **Checks that catch the next feature.** A lint rule fails on any `fetch` in the API outside that one file, in the same way as the existing import rule. Tests cover unset, "no", outdated yes, wrong purpose, expired permit and free plan, each with zero calls. Google sign-in calls out inside its library and is the one exception, noted in the receiver list.

The booking route answers `403 SHARING_OFF` without permission. `aiBookingExtract` in the group view is true only for a counting yes, so an old app version attaches the picture without reading it. The new `aiBookingAsk` tells a new version that it may ask. The extra lookup is one row, only for admins of sport groups and only when Google is usable.

### Not covered by the switches

Our own server and Cloudflare, sign-in, email and push (own switches), feedback, what people share themselves, what others in a group send, and what has already been sent. The page says so in one line and the privacy notice in more words.

The notice is updated in the same pull request.

### Reading on the device, later

Reading on the phone or computer sends nothing out, so it needs no permission and never passes the guard. For bank messages, receipts and statements it is the only way **[C]**: when the device cannot read one, the person types it. For booking pictures it can run first, with the switch covering only what is left.

### First version and later

**First version:** the page, the guard, the version numbers, booking pictures ask first, owned samples, the notice. Plan: `docs/superpowers/plans/2026-12-31-data-sharing-choice.md`.

**Provider terms**, read on 31 December 2026:

- [G1] [Gemini API terms](https://ai.google.dev/gemini-api/terms)
- [Q2] [Groq services agreement](https://console.groq.com/docs/legal/services-agreement), section 4.2
