# Vietnamese Bank & E-Wallet Notification Formats (Research for CoinCrew #118)

**Date:** 2026-11-29  
**Purpose:** Empirical survey of real SMS banking and app push (*biến động số dư*) notification formats across Vietnamese banks, digital banks, e-wallets, and mobile NFC wallets (Apple Pay / Google Wallet) to validate and improve CoinCrew's planned token-skeleton + Drain-style template-learning parser.

**Trustworthiness Legend (per sample):**
- **`verbatim from source (digits replaced)`** — Exact text structure, punctuation, diacritics, casing, and line breaks taken from a real user-submitted sample or fixture in an open-source repository, with real account numbers, card digits, personal names, and amounts replaced by realistic fake values.
- **`reconstructed from a regex/description`** — Reconstructed from a production regex, parser test fixture, or official/community description where the original raw screenshot/capture was not directly quoted.

---

## 1. Per-Bank & E-Wallet Samples

### 1.1 Vietcombank (VCB / VCB Digibank)
Android package: `com.VCB`, `com.vcb.digibank` | SMS shortcode: `6167`

1. **Debit (App Push / SMS, with diacritics — NFD/NFC)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push (`Thông báo VCB`) / SMS  
   - **Source:** [zenmoney/sms-formats `Vietcombank-vn_15723`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/SD%20TK%20VND%20luc%20SD%20VND%20Ref%20MBVCB%20ALEKSANDR%20VANIUSHKI_6144.txt) (2024-02-22)
   ```text
   Số dư TK VCB 0011001234567 -65,000 VND lúc 22-02-2024 11:31:18. Số dư 1,886,900 VND. Ref MBVCB.5353444593.NGUYEN VAN A transfer.CT tu 0011001234567 NGUYEN VAN A toi 1016323628 TRAN THI B ║ Thông báo VCB
   ```
   *(Note: Source text uses decomposed Unicode NFD accents such as `lúc` and `Số dư`, and `toi1016323628` without a space in some transfers.)*

2. **Debit (SMS, ASCII / no diacritics)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `Vietcombank-vn_15723`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/SD%20TK%20VND%20luc%20SD%20VND%20Ref%20MBVCB%20ALEKSANDR%20VANIUSHKI_6144.txt) (2024-03-05)
   ```text
   SD TK 0011001234567 -303,000VND luc 05-03-2024 20:24:35. SD 301,211,180VND. Ref MBVCB.5439093730.070752.NGUYEN VAN A transfer.CT tu 0011001234567 NGUYEN VAN A
   ```

3. **Credit / Incoming IBT Transfer & Refund (App Push)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push (`Thông báo VCB`)  
   - **Source:** [zenmoney/sms-formats `Vietcombank-vn_15723`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/S%E1%BB%91%20d%C6%B0%20TK%20VCB%20VND%20lu%20c%20S%C3%B4%20d%C6%B0%20VND%20Ref%20IBT%20hW%20JC%20DMIT_10299.txt) (2025-12-10 & 2026-02-13)
   ```text
   Số dư TK VCB 0011001234567 +41,884,869 VND lúc 10-12-2025 16:59:15. Số dư 42,136,052 VND. Ref 5344IBT1hW253JC1.NGUYEN VAN A ct.20251210.165914.1234567890.NGUYEN VAN A.970403 ║ Thông báo VCB
   ```
   ```text
   Số dư TK VCB 0011001234567 +58,232 VND lúc 13-02-2026 11:45:07. Số dư 416,259 VND. Ref 6044IBT1iJ9C4B1R.ZP260440257883 260213001785313 260202000075003 ZaloPay hoan tien VietQR.20260213.114507.212356786.CONG TY CO PHAN ZION.970432 ║ Thông báo VCB
   ```

4. **QR Payment (App Push with `ND:`)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026)
   ```text
   Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. Ref 5123IBT1aW12345.Thanh toan QR. ND: Thanh toan QR-PHO HOA
   ```

5. **Card Payment (MasterCard / Visa, with and without balance)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS / App push  
   - **Source:** [zenmoney/sms-formats `The VCB MasterCard..._5744.txt`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/The%20VCB%20MasterCard%20s%C6%B0%20du%20ng%20ta%20i%20Netflix%20com%20Los%20G_5744.txt) (2023-02-01) & [`The VCB Visa..._4612.txt`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/The%20VCB%20Visa%20su%20dung%20tai%20BRANCH%20OF%20CJ%20BAKERY%20VN%20HA_4612.txt) (2020-04-05)
   ```text
   Thẻ VCB MasterCard 222806...9672 sử dụng tại Netflix.com Los Gatos SGP số tiền 260,000 VND lúc 01-02-2023 02:44:24. Số dư TK trích nợ tạm tính 1027959072: 17,704,287VND
   ```
   ```text
   The VCB Visa 428310...814 su dung tai BRANCH OF CJ BAKERY VN HA NOI VN so tien 180,000 VND luc 05-04-2020 10:15:12
   ```
   *(Note: Credit/debit card messages have NO `+`/`-` sign on the amount—direction is implied by `sử dụng tại` / `su dung tai`.)*

6. **OTP (English)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `Your OTP is valid..._10004.txt`](https://github.com/zenmoney/sms-formats/blob/main/src/Vietcombank-vn_15723/formats/Your%20OTP%20is%20valid%20in%20minutes%20Transaction%20details%20T_10004.txt) (2025)
   ```text
   Your OTP is 273415, valid in 1 minutes. Transaction details: Topup, amount 500,000 VND on Mobile of VCB Digibank
   ```
   *(Critical trap: contains `amount 500,000 VND`!)  *

7. **Security / Maintenance (Non-transaction)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `vietcombank.jsonl`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/data/corpus/vietcombank.jsonl) (2026)
   ```text
   Quy khach vua dang nhap Vietcombank tren thiet bi moi luc 01:44 25/08. Neu khong phai ban, vui long lien he hotline.
   ```

---

### 1.2 Techcombank (TCB)
Android package: `vn.com.techcombank.bb.app`, `com.techcombank.mobile`

1. **Incoming / Outgoing Transfer (Multi-line, NO currency unit, NO memo label)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push  
   - **Source:** [zenmoney/sms-formats `Techcombank-vn_15990`](https://github.com/zenmoney/sms-formats/blob/main/src/Techcombank-vn_15990/formats/Account%20Amount%20Balance%20G%20NHAT%20TAN%20NGUYEN_6233.txt) (2023)
   ```text
   Account 1903123456
   Amount: + 1,247,272
   Balance: 21,191,225
   G1234567890 NGUYEN VAN A
   ```
   ```text
   Account 1903123456
   Amount: - 14,115,000
   Balance: 19,943,953
   TRAN THI B
   ```

2. **POS Card Payment (Single-line, NO currency unit)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS / App push  
   - **Source:** [zenmoney/sms-formats `Techcombank-vn_15990`](https://github.com/zenmoney/sms-formats/blob/main/src/Techcombank-vn_15990/formats/Account%20Amount%20Balance%20GD%20THE%20QUA%20POS%20SO%20THE%20NGAY_5666.txt) (2023-03-06)
   ```text
   Account 1903123456 Amount: - 175,000 Balance: 47,796,020 GD THE QUA POS SO THE 422149...3710 NGAY 06/03/2023 TAI PHARMACITY DNPMC886 DA NANG VN APPCODE 698629 TID 24000176
   ```

3. **Vietnamese App Push (Multi-line, sign separated from `VND`)** — `reconstructed from a regex/description`  
   - **Channel:** App push (`Title: Biến động số dư`)  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [NhanSamLe/money-manage-app `notify_parser_test.dart`](https://github.com/NhanSamLe/money-manage-app/blob/main/apps/android/test/notify_parser_test.dart) (2026)
   ```text
   Tài khoản 1903****7890
   Số tiền: - VND 45,000
   Số dư hiện tại: VND 2,345,000
   Mô tả: Thanh toan QR HIGHLANDS COFFEE
   ```
   ```text
   Tài khoản 1903****7890
   Số tiền giao dịch: +VND 2,000,000
   Số dư hiện tại: VND 5,000,000
   Mô tả: NGUYEN VAN A chuyen tien
   ```

4. **Pipe-delimited Push Variant** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [yushaku/expense-tracker `BankNotificationParserTests.swift`](https://github.com/yushaku/expense-tracker/blob/main/MonMonTests/Transactions/BankNotificationParserTests.swift) (2025/2026)
   ```text
   TCB: TK 19031234567890|GD: +1,500,000VND|SD: 5,000,000VND|ND: LUONG THANG 9
   ```

---

### 1.3 MB Bank (MB)
Android package: `com.mbmobile`, `com.mbbank` | SMS shortcode: `8136`

1. **Debit / QR Payment (Pipe-delimited Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push (`Title: Thông báo biến động số dư` or `MB Bank - Biến động số dư`)  
   - **Source:** [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026) & [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   TK 0123456789|GD: -75,000VND 09/09/2026 10:28|SD: 2,500,000VND|ND: TT QR HIGHLANDS COFFEE
   ```
   *(Note from `FinMate_BE` `mb_qr_v2`: some MB notifications insert an optional `|TU: ...` or `|DEN: ...` counterparty segment between `SD:` and `ND:`.)*

2. **Credit / Salary (Pipe-delimited Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026)
   ```text
   TK 0123456789|GD: +15,000,000VND 05/09/2026 08:00|SD: 17,500,000VND|ND: CONG TY ABC TRA LUONG THANG 8
   ```

3. **Dot-separated Thousands Variant** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [yushaku/expense-tracker `BankNotificationParserTests.swift`](https://github.com/yushaku/expense-tracker/blob/main/MonMonTests/Transactions/BankNotificationParserTests.swift) (2025/2026)
   ```text
   MBBank: TK 0123456789 | GD: -1.234.567 VND | SD: 8.765.432 VND | ND: Mua sam
   ```

---

### 1.4 BIDV (BIDV SmartBanking)
Android package: `com.vnpay.bidv`

1. **Debit / Retail Card (SMS / Push)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS / App push  
   - **Source:** [zenmoney/sms-formats `BIDV-vn_16147`](https://github.com/zenmoney/sms-formats/blob/main/src/BIDV-vn_16147/formats/TK%20xxx%20tai%20BIDV%20VND%20vao%20So%20du%20VND%20ND%20Retail%20Lazada_11352.txt) (2026-04-18)
   ```text
   TK 880xxx3447 tai BIDV -325,440VND vao 14:11 18/04/2026. So du:102,526VND. ND: Retail-511957******5875-533871-2026-04-16 07:34:10-Lazada VN
   ```

2. **Credit / Incoming Transfer (SMS / Push)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS / App push  
   - **Source:** [zenmoney/sms-formats `BIDV-vn_16147`](https://github.com/zenmoney/sms-formats/blob/main/src/BIDV-vn_16147/formats/TK%20xxx%20tai%20BIDV%20VND%20vao%20So%20du%20VND%20ND%20TKThe%20tai%20LPB_11378.txt) (2026-04-26)
   ```text
   TK 880xxx3447 tai BIDV +2,674,000VND vao 18:07 26/04/2026. So du:2,808,259VND. ND: TKThe :3412416888, tai LPBank. NGUYEN VAN A chuyen tien -CTLNHIDI000015
   ```

3. **English App Push (SmartBanking)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push (`Thông báo BIDV`)  
   - **Source:** [zenmoney/sms-formats `BIDV-vn_16147`](https://github.com/zenmoney/sms-formats/blob/main/src/BIDV-vn_16147/formats/Transaction%20time%20Accounts%20Transaction%20amount%20VND%20E_11357.txt) (2026-04-22)
   ```text
   Transaction time: 18:41 22/04/2026 Accounts: 8808493447 Transaction amount: -500,000 VND Ending balance: 567,380 VND Transaction note: 8818493479 MerchantName Transaction code: 0391pZUu-88Ya7hD3N ║ Thông báo BIDV
   ```

4. **Foreign-Currency Card Payment (USD, NO balance, MM/DD/YYYY!)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push (`Thông báo BIDV`)  
   - **Source:** [zenmoney/sms-formats `BIDV-vn_16147`](https://github.com/zenmoney/sms-formats/blob/main/src/BIDV-vn_16147/formats/Your%20card%20xx%20has%20been%20charged%20USD%20boosty%20to%20Th%C3%B4ng_11631.txt) (2026-09-06 / 2026-06-09)
   ```text
   Your card 5119xx5875 has been charged 7.30 USD; boosty.to; 09/06/2026 12:28:23 ║ Thông báo BIDV
   ```
   *(Critical: `7.30 USD` uses a decimal dot; `09/06/2026` was parsed by Zenmoney as `date#Mdy`! No balance field is present.)*

5. **Vietnamese App Push (Multi-line / Labelled)** — `reconstructed from a regex/description`  
   - **Channel:** App push (`Title: Thông báo BIDV`)  
   - **Source:** [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2025-12-28) & [at6pm/6pm](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   Thời gian giao dịch: 01:30 28/12/2025. Tài khoản thanh toán: 1234567890 Số tiền GD: +1 VND Số dư cuối: 1 VND Nội dung giao dịch: Thanh toan lai thang 12/2025 Mã giao dịch: 0001AbCdEf
   ```

6. **OTP (SMS)** — `reconstructed from a regex/description`  
   - **Channel:** SMS  
   - **Source:** [itsluminous/ClearSMS `bidv.json`](https://github.com/itsluminous/ClearSMS/blob/main/rules/vietnam/banks/bidv.json) (2026-10-06)
   - Matches: `(?i)nhap\s+OTP\s+(\d{4,8})` and `(?i)SmartBanking[\s\S]{0,50}?nhap\s+(\d{4,8})\s+de\s+xac\s+thuc`.

---

### 1.5 VietinBank (VietinBank iPay)
Android package: `com.vietinbank.ipay`

1. **Debit (App Push, Multi-line, `SDC:`)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push (`Title: Tin biến động số dư`)  
   - **Source:** [triet4p/aegis-f `vietinbank-notification-context.md`](https://github.com/triet4p/aegis-f/blob/main/artifacts/sprint-3/handoffs/vietinbank-notification-context.md) (2026-10-16)
   ```text
   Tin biến động số dư
   VietinBank: 16/10/2026 07:38
   TK: 1088xxxx1234
   GD: -50,000 VND
   SDC: 1,250,000 VND
   ND: CT DI:628111031960 NGUYEN VAN A Chuyen tien; tai iPay
   ```

2. **Debit (Single-line Push with `CT DI:` / `QR -`)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `provider_patterns.json` `vietinbank_v3`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026-10-08)
   ```text
   VietinBank:08/10/2026 11:08 TK:107876452515 GD:-5,000 VND SDC:2,860,075 VND ND:CT DI:628111031960 NGUYEN VAN A Chuyen tien; tai iPay
   ```
   *(Notes in `FinMate_BE`: `ND:` can also start with `CT DEN:<alphanum>` for incoming credits, or `QR - <merchant>` for QR payments.)*

3. **Labelled Multi-line Variant** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [at6pm/6pm](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [NhanSamLe/money-manage-app](https://github.com/NhanSamLe/money-manage-app/blob/main/apps/android/test/notify_parser_test.dart) (2026)
   ```text
   Thời gian giao dịch: 28/11/2026 10:15
   Tài khoản: 1088xxxx1234
   Giao dịch: +2,500,000VND
   Số dư hiện tại: 7,500,000VND
   Nội dung: hoan tien don hang
   ```

---

### 1.6 TPBank (TPBank Mobile)
Android package: `com.tpb.mb.gprsandroid` | SMS shortcode: `8055` / `6089`

1. **Debit (App Push, Multi-line, `PS:` + `SD:` + `SD KHA DUNG:`)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push  
   - **Source:** [yushaku/expense-tracker `BankNotificationParserTests.swift`](https://github.com/yushaku/expense-tracker/blob/main/MonMonTests/Transactions/BankNotificationParserTests.swift) (2026-09-16)
   ```text
   (TPBank): 16/09/26;20:30
   TK: xxxx3688261
   PS:-62.000VND
   SD: 23.457.587VND
   SD KHA DUNG: 23.457.587VND
   ND: NGUYEN VAN A chuyen tien
   SO GD: 669V60026259AAFF
   ```

2. **Credit / Debit (SMS, Single-line, dot thousands)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `TPBank-vn_15812`](https://github.com/zenmoney/sms-formats/blob/main/src/TPBank-vn_15812/formats/TPBank%20TK%20xxxx%20PS%20VND%20SD%20VND%20SD%20KHA%20DUNG%20VND%20ND%20CH_5057.txt) (2021-06-03 & 2021-06-16)
   ```text
   (TPBank): 03/06/21;11:37 TK: xxxx9314401 PS:+4.700.000VND SD: 4.700.000VND SD KHA DUNG: 4.700.000VND ND: CHUYEN TIEN DEN SO TAI KHOAN 04339314401 - NGUYEN VAN A
   ```
   ```text
   (TPBank):16/06/21;16:34 TK: xxxx9314401 PS: -65.000VND SD: 2.366.571VND SD KHA DUNG: 2.366.571VND ND: GIAO DICH THE 3152 TAI CUA HANG GREEN MARTHA NOIVN
   ```

3. **Credit Card Transaction / Statement Due / OTP (SMS)** — `reconstructed from a regex/description`  
   - **Channel:** SMS  
   - **Source:** [itsluminous/ClearSMS `tpbank.json`](https://github.com/itsluminous/ClearSMS/blob/main/rules/vietnam/banks/tpbank.json) (2026-10-06)
   - Credit card debit regex: `THE TIN DUNG SO [\d*Xx]*(\d{4})\b[\s\S]{0,60}?\bPS:\s*-\s*([\d.,]+)\s*([A-Z]{3})`
   - Statement due notice regex: `The TD [\d*Xx]*(\d{4})\b[\s\S]{0,60}?Du no:\s*([\d.,]+)\s*VND[\s\S]{0,120}?Ngay den han TT:\s*(\d{1,2}/\d{1,2}/\d{2,4})`
   - OTP regex: `(?:Ma OTP(?:\s+de\s+xac\s+thuc)?\s*(?:la|:)|Su\s+dung\s+OTP)\s*(\d{4,8})`

---

### 1.7 ACB (ACB ONE)
Android package: `mobile.acb.com.vn` | SMS shortcode: `997`

1. **Credit / Debit (SMS / Push, `(VND)` attached to account, `GD:` = memo!)** — `reconstructed from a regex/description`  
   - **Channel:** SMS / App push  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [NhanSamLe/money-manage-app `notify_parser_test.dart`](https://github.com/NhanSamLe/money-manage-app/blob/main/apps/android/test/notify_parser_test.dart) (2026)
   ```text
   ACB: TK 12345678(VND) + 1,500,000 luc 09:15 27/10/2026. So du 4,500,000. GD: NGUYEN VAN B CHUYEN KHOAN
   ```
   ```text
   ACB: TK 123456(VND) - 300,000 luc 10:15 28/11/2026. So du 1,000,000. GD: CK den cua hang
   ```
   *(Critical conflict: in ACB, `GD:` is the **memo/description**, whereas in VCB/MB/VietinBank `GD:` is the **transaction amount**!)*

2. **Multi-line `.00` Decimal Variant** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [yushaku/expense-tracker `BankNotificationParserTests.swift`](https://github.com/yushaku/expense-tracker/blob/main/MonMonTests/Transactions/BankNotificationParserTests.swift) (2025/2026)
   ```text
   ACB: 16/09/26 TK 1234567890
   GD: -1,234,567.00 VND
   SD: 2,000,000.00 VND
   ND: Hoa don
   ```

---

### 1.8 VPBank (VPBank NEO)
Android package: `com.vnpay.vpbankonline`, `com.vpbank.neo`, `com.vpb.mbanking`

1. **Debit / Credit (Multi-line with U+00A0 non-breaking spaces)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [yushaku/expense-tracker `BankNotificationParserTests.swift`](https://github.com/yushaku/expense-tracker/blob/main/MonMonTests/Transactions/BankNotificationParserTests.swift) (2025/2026)
   ```text
   VPBank: TK 123456789
   So tien: -50 000 VND
   So du: 1 200 000 VND
   ND: Ca phe
   ```
   *(Note: Spaces inside `50\u00A0000` and `1\u00A0200\u00A0000` are U+00A0 non-breaking spaces.)*

2. **Single-line / Multi-line `SD` Variants** — `reconstructed from a regex/description`  
   - **Channel:** SMS / App push  
   - **Source:** [at6pm/6pm](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [henryexpense.com](https://www.henryexpense.com/) (2026)
   ```text
   TK 1234xxxx789 -1,200,000VND luc 27/10/2026 18:45:10. SD 3,800,000VND. ND: thanh toan the tin dung
   ```
   ```text
   VPBank
   TK 1234xxxx789 +500,000 VND
   lúc 08:14 12/03/2026
   SD: 12,345,000 VND
   ND: Nguyen Van A chuyen tien
   ```

---

### 1.9 VIB (MyVIB)
Android package: `com.vib.myvib2`

1. **Credit / Deposit (SMS, `ACCT:...VND`, `BALANCE:+...` with `+` sign!)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `VIB-vn_15920`](https://github.com/zenmoney/sms-formats/blob/main/src/VIB-vn_15920/formats/ACCT%20VND%20AMOUNT%20SUBJECT%20NOP%20TIEN%20BALANCE_5335.txt) (2022-07-21 & 2022-11-07)
   ```text
   15:12;21/07/2022 ACCT:023901788VND AMOUNT:+2,500,000 SUBJECT:NOP TIEN BALANCE:+2,500,000
   ```
   *(Critical trap: `BALANCE:+2,500,000` carries a `+` sign! Also `VND` is glued to `ACCT:`, while `AMOUNT:` has no currency suffix.)*

2. **Periodic Fee (SMS)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `VIB-vn_15920`](https://github.com/zenmoney/sms-formats/blob/main/src/VIB-vn_15920/formats/ACCT%20VND%20PERIOD%20TRAN%20SMS%20FEE%20VND%20BALANCE_5358.txt) (2022-07-31)
   ```text
   13:10;31/07/2022 ACCT:023901788VND PERIOD TRAN: SMS FEE:-11,000 VND BALANCE:2,285,185
   ```

3. **Credit Card Payment (`THE TT VIB`, `SDKD:+...`, NO sign on `GIATRI:`)** — `verbatim from source (digits replaced)`  
   - **Channel:** SMS  
   - **Source:** [zenmoney/sms-formats `VIB-vn_15920`](https://github.com/zenmoney/sms-formats/blob/main/src/VIB-vn_15920/formats/THE%20TT%20VIB%20GIATRI%20VND%20TAI%20lazadavn%20ho%20chi%20minh%20SDK_5342.txt) (2022-07-27)
   ```text
   18:16;27/07/2022 THE TT VIB:****4588 GIATRI:71,000 VND TAI:lazadavn,ho chi minh SDKD:+2,429,000 LH 18008180 de duoc ho tro
   ```
   *(Critical trap: `GIATRI:71,000 VND` has NO `-` sign, while `SDKD:+2,429,000` (số dư khả dụng) HAS a `+` sign!)*

4. **App Push (`ghi có` / `ghi nợ` without sign)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   VIB: TK 0123456789 ghi co 1,000,000 VND luc 27/10/2026 10:10. SD: 6,000,000 VND. ND: Tran Thi B tra tien an
   ```

---

### 1.10 Sacombank (Sacombank Pay)
Android package: `com.sacombank.ewallet`

1. **Credit / Debit (SMS, `PS:` + `Số dư khả dụng:`)** — `reconstructed from a regex/description`  
   - **Channel:** SMS  
   - **Source:** [Scribd Sacombank SMS samples](https://www.scribd.com/) (2023-04-28 / 2023-06-16) & [at6pm/6pm](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   Sacombank 16/06/2023 11:57
   TK: 030082...
   PS: +2,556,000 VND
   Số dư khả dụng: 2,919,200 VND
   ND: NGUYEN VAN A chuyen tien
   ```
   ```text
   Sacombank 27/10/2026 12:30 TK:0601xxxx1234 PS:-99,000VND So du kha dung:1,901,000VND ND:Thanh toan Shopee
   ```

---

### 1.11 Agribank (Agribank Plus)
Android package: `com.vnpay.Agribank3g`

1. **Credit / Debit (App Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `provider_patterns.json` `agribank_v1`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026-06-22) & [at6pm/6pm](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   Agribank: 16:17 22/06/2026 Tài khoản 1234xxxx5678 +5,000,000VND. Nội dung giao dịch: MB(641035)(NGUYEN VAN A chuyen tien). Số dư cuối: 80,136,010VND
   ```
   ```text
   Agribank: 12:30 27/10/2026 Tai khoan 1500205123456: -200,000VND. Noi dung giao dich: CHUYEN TIEN NHA. So du: 3,000,000VND
   ```

---

### 1.12 HDBank
Android package: `com.vnpay.hdbank`

1. **Credit / Refund (App Push / SMS; SMS applies to >= 100,000 VND)** — `reconstructed from a regex/description`  
   - **Channel:** App push / SMS  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [hdbank.com.vn](https://hdbank.com.vn/)
   ```text
   HDBank: TK 0123xxx789 GD: +300,000 VND luc 27/10/2026 08:00. SD: 1,300,000 VND. ND: Hoan tien don hang
   ```

---

### 1.13 SeABank (Bonus — observed in `zenmoney/sms-formats`)
Android package: `vn.com.seabank.mb1`

1. **Debit / Refund (App Push `Dịch vụ biến động số dư TKTT`)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push  
   - **Source:** [zenmoney/sms-formats `SeABank-vn_16013`](https://github.com/zenmoney/sms-formats/blob/main/src/SeABank-vn_16013/formats/TK%20Phat%20sinh%20VND%20So%20du%20VND%20ND%20Giao%20dich%20tai%20lotte_12142.txt) (2026-10-26 & 2026-10-23)
   ```text
   26/10/2026 TK: 0332723157 Phat sinh: -260,600 VND. So du: 1,647,693 VND. ND: Giao dich tai lotte mart gold coast n. LH 1900555587 ║ Dịch vụ biến động số dư TKTT
   ```
   ```text
   23/10/26 18:07 TK 0332723157 phat sinh +553,732VND. SD: 1,470,011VND. ND: HOAN TRA GD Shopee NGD   STIEN 5537 32 VND ST 437421xxxxxx8664 BK 2210. 26 ARN 753455 ║ Dịch vụ biến động số dư TKTT
   ```
   *(Note: Refund memo contains `STIEN 5537 32 VND` and `ST 437421xxxxxx8664`—another money-like token inside `ND:`!)*

---

### 1.14 Timo Digital Bank
1. **Credit / Card Payment (App Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026) & [Finora `bankSmsParser.ts`](https://github.com/congcuong14062003/Finora/blob/main/src/lib/bankSmsParser.ts) (2026)
   ```text
   Your account received 2,000,000 VND from NGUYEN VAN A. Balance: 5,000,000 VND
   ```
   ```text
   Giao dịch thẻ 65.000 VND tại GRAB*FOOD thành công
   ```
   ```text
   Timo: Ban da nhan duoc 2,500,000 VND tu NGUYEN VAN A. Noi dung: Tien phong tro thang 11. So du Spend Account: 8,900,000 VND
   ```

---

### 1.15 Cake by VPBank
Android package: `xyz.be.cake` (free app push; no paid SMS banking)

1. **Credit / Debit (App Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [at6pm/6pm `bank-alert-banks.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert-banks.test.ts) (2026)
   ```text
   Tài khoản của bạn vừa nhận 500.000 đ từ TRAN THI B. Nội dung: tien an trua
   ```
   ```text
   Bạn vừa chuyển 120.000 đ đến NGUYEN VAN C. Số dư: 380.000 đ
   ```
   *(Note: Cake also sends structured HTML/text emails with labels `Tài khoản nhận`, `Số tiền`, `Nội dung giao dịch`, `Mã giao dịch`, `Ngày giờ giao dịch` — see [payhook `cake.js`](https://github.com/taivippro123/payhook/blob/main/be/parsers/cake.js).)*

---

### 1.16 MoMo
Android package: `com.mservice.momotransfer`, `com.mservice.momo`

1. **Incoming Transfer (Title + Body Split!)** — `verbatim from source (digits replaced)`  
   - **Channel:** App push  
   - **Source:** [NhanSamLe/money-manage-app `notify_parser_test.dart`](https://github.com/NhanSamLe/money-manage-app/blob/main/apps/android/test/notify_parser_test.dart) (2026)
   ```text
   [Title] Nhận tiền chuyển khoản từ NGUYEN VAN B
   [Body]  Số tiền 10.000 đ, kèm lời nhắn: "NGUYEN VAN A chuyen tien"
   ```
   *(Critical: Counterparty is ONLY in the notification **title**, while amount and memo are in the **body**!)*

2. **Merchant Payment / Incoming (App Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026) & [at6pm/6pm `bank-alert.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert.test.ts) (2026)
   ```text
   Bạn đã thanh toán 75.000đ cho Highlands Coffee. Số dư: 2.500.000đ
   ```
   ```text
   Bạn đã thực hiện thanh toán thành công cho HIGHLANDS COFFEE với số tiền 119.000đ. Nhấn để kiểm tra giao dịch ngay bạn nhé.
   ```
   ```text
   Bạn đã nhận 500.000đ từ NGUYEN VAN A. Số dư: 3.000.000đ
   ```

---

### 1.17 ZaloPay
Android package: `vn.com.vng.zalopay`

1. **Merchant Payment / Topup / Incoming (App Push)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [FinMate_BE `provider_patterns.json`](https://github.com/queoisme/FinMate_BE/blob/main/ai-service/app/data/provider_patterns.json) (2026) & [at6pm/6pm `bank-alert.test.ts`](https://github.com/at6pm/6pm/blob/main/packages/domain/src/capture/bank-alert.test.ts) (2026)
   ```text
   Thanh toán thành công 45.000đ tại VinMart+ Nguyen Trai. Số dư ví: 820.000đ
   ```
   ```text
   Nạp tiền thành công 1.000.000đ từ Vietcombank. Số dư ví: 1.820.000đ
   ```
   ```text
   Bạn đã nhận 50.000 VND từ Trần Thị B qua ZaloPay
   ```

---

### 1.18 ShopeePay
Android package: `com.beeasy.toppay`

1. **Payment / Refund (App Push / In-app)** — `reconstructed from a regex/description`  
   - **Channel:** App push  
   - **Source:** [shopee.vn](https://shopee.vn/) / [shopeepay.vn](https://shopeepay.vn/) & community descriptions (no verbatim GitHub capture found)
   ```text
   ShopeePay: Giao dịch thanh toán mã 123456789 với số tiền - 55.000VND vào lúc 14:30 - 15/11/2026 đã thành công. Số dư ví hiện tại: 450.000 VND.
   ```

---

### 1.19 Apple Pay / Apple Wallet & Google Wallet (in Vietnam)
- **Important architectural fact:** In Vietnam, both Apple Wallet (iOS) and Google Wallet (`com.google.android.apps.walletnfcrel`) act as NFC card tokenizers. **Neither wallet prints an account balance or bank account number.** Instead, the wallet emits a minimal tap-to-pay notification (merchant + amount), and the issuing Vietnamese bank (VCB, TCB, VPBank, MB, ACB, Sacombank, etc.) separately sends its normal SMS/app push with the balance.
- **Apple Wallet (iOS Lock Screen)** — `reconstructed from a regex/description` (Apple Wallet docs & [Reddit](https://reddit.com)):
  ```text
  [Title]    Vietcombank Visa •••• 1234
  [Subtitle] Highlands Coffee
  [Body]     -75.000 ₫
  ```
- **Google Wallet (Android)** — `reconstructed from a regex/description` ([9to5Google](https://9to5google.com/) / Google Wallet docs):
  ```text
  [Title] Highlands Coffee
  [Body]  You spent 75,000 ₫ using Visa •••• 1234
  ```
  *(Or localized Vietnamese: `Bạn đã chi tiêu 75.000 ₫...`)*

---

## 2. Field Format Comparison Table

| Bank / Wallet | Amount (Sep / Currency / Sign) | Date & Time Format | Account / Card Mask | Balance / Credit Label | Merchant / Description Label |
|---|---|---|---|---|---|
| **Vietcombank** | `,` thousands, `VND` (spaced or glued), `+`/`-`; **no sign** on card alerts | `DD-MM-YYYY HH:MM:SS` (`luc` / `lúc`) | `0011001234567` (full) or `222806...9672` (card) | `Số dư` / `Số dư` / `SD`; `Số dư TK trích nợ tạm tính <acc>:` | `Ref ...` + optional `ND:` / `ND `; `sử dụng tại <merchant>` (card) |
| **Techcombank** | `,` thousands; `VND` **often omitted**, or `+VND 2,000,000` / `- 175,000` | Often **absent** in multi-line push; `DD/MM/YYYY` after `NGAY` (POS) | `1903123456`, `1903****7890`, `422149...3710` (card) | `Balance:` / `Số dư hiện tại:` / `SD:` | **Unlabelled** 4th line, or `Mô tả:` / `ND:` / `TAI <merchant>` |
| **MB Bank** | `,` or `.` thousands, `VND` glued/spaced, `GD: +/-` | `DD/MM/YY HH:MM` or `DD/MM/YYYY HH:MM` | `0123456789` or `0123xxx456` | `SD:` | `ND:` (optional `\|TU:` / `\|DEN:` before `ND:`) |
| **BIDV** | `,` or `.` thousands (`,00` / `7.30 USD`), `VND` / `USD`, `+/-` or none | `HH:MM DD/MM/YYYY` (push) or `MM/DD/YYYY HH:MM:SS` (USD card!) | `880xxx3447`, `8808493447`, `5119xx5875` | `So du:` / `Số dư cuối:` / `Ending balance:` / **none** (FX card) | `ND:` / `Nội dung giao dịch:` / `Transaction note:` / `; <merchant>;` |
| **VietinBank** | `,` thousands, `VND`, `GD: +/-` or `Giao dịch: +/-` | `DD/MM/YYYY HH:MM` (no label, or `Thời gian giao dịch:`) | `107876452515`, `1088xxxx1234` | `SDC:` / `Số dư hiện tại:` | `ND: CT DI:<ref> <text>` / `CT DEN:` / `QR -` / `Nội dung:` |
| **TPBank** | `.` thousands, `VND` glued, `PS:+` / `PS: -` | `DD/MM/YY;HH:MM` (semicolon!) | `xxxx3688261`, `THE TIN DUNG SO xxxx1234` | `SD:` **and** `SD KHA DUNG:` | `ND:` (followed by `SO GD: <id>`) |
| **ACB** | `,` thousands (+ optional `.00`), `VND` or **omitted**, `+ ` / `- ` | `HH:MM DD/MM/YYYY` or `DD/MM/YY` | `12345678(VND)` | `So du` / `SD:` | **`GD:`** (conflicts with amount label elsewhere!) or `ND:` |
| **VPBank** | `,` or **U+00A0** thousands, `VND`, `+/-` or `So tien: -` | `DD/MM/YYYY HH:MM:SS` or `HH:MM DD/MM/YYYY` | `1234xxxx789`, `123456789` | `SD` / `SD:` / `So du:` | `ND:` |
| **Sacombank** | `,` thousands, `VND`, `PS: +/-` or `Số tiền GD: +/-` | `DD/MM/YYYY HH:MM` | `030082...`, `0601xxxx1234` | `Số dư khả dụng:` / `Số dư cuối:` | `ND:` / `Nội dung:` |
| **Agribank** | `,` thousands, `VND` glued, `+/-` | `HH:MM DD/MM/YYYY` | `1234xxxx5678`, `1500205123456` | `Số dư cuối:` / `So du:` | `Nội dung giao dịch:` |
| **HDBank** | `,` thousands, `VND`, `GD: +/-` | `DD/MM/YYYY HH:MM` | `0123xxx789` | `SD:` | `ND:` |
| **VIB** | `,` thousands, `VND` or **omitted**, `+`/`-` or **none** (`GIATRI:`, `ghi co`) | `HH:MM;DD/MM/YYYY` (semicolon!) | `ACCT:023901788VND`, `****4588` | `BALANCE:+...` (`+` sign!), `SDKD:+...`, `SD:` | `SUBJECT:` / `TAI:` / `ND:` |
| **SeABank** | `,` thousands, `VND`, `Phat sinh: +/-` | `DD/MM/YYYY` or `DD/MM/YY HH:MM` | `0332723157` | `So du:` / `SD:` | `ND:` (trailing `. LH 1900555587`) |
| **Timo** | `,` or `.` thousands, `VND`, **no sign** (verb-driven) | Usually **absent** | `Spend Account` / `xxx1234` | `Balance:` / `So du Spend Account:` | `tu <sender>` / `tai <merchant>` / `Noi dung:` |
| **Cake** | `.` thousands, `đ` (spaced), **no sign** (verb-driven) | Absent in push | Unmasked/omitted in push | `Số dư:` | `từ <sender>` / `đến <payee>` / `Nội dung:` |
| **MoMo** | `.` thousands, `đ` (glued or spaced), **no sign** | Absent in push | None (wallet) | `Số dư:` / `Số dư ví:` | `cho <merchant>` / `từ <sender>` / `Lời nhắn:` (sender often in **title**) |
| **ZaloPay** | `.` thousands, `đ` or `VND`, **no sign** | Absent in push | None (wallet) | `Số dư ví:` | `tại <merchant>` / `từ <sender>` |
| **ShopeePay** | `.` thousands, `VND`, `- ` (inferred) | `HH:MM - DD/MM/YYYY` | None (wallet) | `Số dư ví hiện tại:` | `mã <id>` |
| **Apple / Google Wallet** | `.` or `,` thousands, `₫` / `VND`, `-` or none | OS delivery time | `•••• 1234` | **None** | Merchant in **Title** (Google) or **Subtitle** (Apple) |

---

## 3. Assessment of CoinCrew's Planned Parser (#118)

### 3.1 Assumptions That Hold
1. **Typed-token skeleton + Drain-style clustering works well for the majority of bank push/SMS alerts.** Banks like VCB, MB, BIDV, VietinBank, TPBank, Sacombank, Agribank, SeABank, and VIB have rigid, machine-generated templates with stable structural anchors (`TK`, `GD:`, `PS:`, `SD:`, `SDC:`, `ND:`).
2. **Owner confirmation to bind which blank is `amount` vs `balance` vs `account` is a strong fit**—especially for formats that emit multiple numbers (e.g. TPBank's `PS:` + `SD:` + `SD KHA DUNG:`, or VCB's `Ref` + `amount` + `balance`).

### 3.2 Assumptions That Break
1. **Unlabelled / missing fixed tokens (Techcombank & MoMo/Cake):**
   - Techcombank's 4-line push has **no label** on the 4th line (`G1234567890 NGUYEN VAN A`) and **no currency** on `Amount:` / `Balance:`.
   - MoMo/Cake/ZaloPay/Timo use natural-language sentences (`Bạn đã thanh toán 75.000đ cho Highlands Coffee`) with **no sign** (`+`/`-`)—direction comes from verbs (`nhận`, `nạp`, `hoàn` vs `thanh toán`, `chuyển`, `chi`), not a `MONEY` sign.
2. **Title vs Body split (MoMo, Apple Wallet, Google Wallet):**
   - MoMo puts `Nhận tiền chuyển khoản từ NGUYEN VAN B` in the **title** and `Số tiền 10.000 đ...` in the **body**. Parsing body alone loses the counterparty; concatenating `title + "\n" + body` fixes this.
   - Apple Wallet / Google Wallet have **no balance** and put merchant in Title/Subtitle.
3. **Same label, opposite meaning across banks (`GD:`):**
   - In VCB, MB, VietinBank, HDBank: `GD:` = **transaction amount**.
   - In ACB: `GD:` = **memo/description** (`GD: NGUYEN VAN B CHUYEN KHOAN`), while the amount is unlabelled before `luc`!
   - A global cue-word rule mapping `GD:` -> `MONEY` will misclassify ACB if not scoped per bank/skeleton.
4. **Sign on Balance (`+` on `BALANCE:` / `SDKD:` in VIB):**
   - VIB outputs `BALANCE:+2,500,000` and `SDKD:+2,429,000` while `GIATRI:71,000 VND` has **no sign**. A naive "first signed `MONEY` token = transaction amount" rule will pick the balance!
5. **Currency/Number tokenization edge cases:**
   - **U+00A0 non-breaking spaces** as thousands separators in VPBank (`-50\u00A0000 VND`).
   - **Currency glued to account or separated from sign:** `ACCT:023901788VND` (VIB), `TK 12345678(VND)` (ACB), `+VND 2,000,000` / `- VND 45,000` (Techcombank).
   - **Foreign-currency decimals vs VND thousands:** `7.30 USD` (BIDV) has 2 decimals, whereas `65.000VND` (TPBank/MoMo) has 3-digit dot thousands, and `1,234,567.00 VND` (ACB) has `.00` decimals.
   - **Money-like tokens inside `ND:` / `Ref`:** SeABank's `STIEN 5537 32 VND` and `ST 437421xxxxxx8664`, VCB's `260213001785313`, and hotline numbers `LH 18008180` / `LH 1900555587`.
   - **OTP / Statement notices containing `amount ... VND`:** VCB OTP (`amount 500,000 VND`) and TPBank statement due (`Du no: ... VND`) will false-positive as transactions without an OTP/statement guard.
6. **Unicode & Diacritics:**
   - VCB emits **decomposed Unicode (NFD)** (`lúc`, `Số dư`) alongside NFC and ASCII-folded variants.
   - Combined `DD/MM/YY;HH:MM` (TPBank) and `HH:MM;DD/MM/YYYY` (VIB) use `;` as a date-time separator.

### 3.3 Concrete Improvements for #118
1. **Pre-tokenization Normalization:**
   - Normalize Unicode to **NFC** (and fold a shadow copy to ASCII for keyword matching).
   - Replace `\u00A0`, `\u202F`, `\u2007` with ASCII space.
   - Concatenate `title + "\n" + body` (preserve `\n` and `|` as structural delimiter tokens `SEP`).
   - Split `;` between `DATE` and `TIME` (`16/09/26;20:30` -> `DATE` `;` `TIME`).
   - Strip trailing bank footer noise (`║ Thông báo ...`, `LH 18008180 ...`).
2. **Additional Token Types & Rules:**
   - Separate `MONEY` (with `currency`, `sign`, `has_decimals`) from `PLAIN_INT` (so `6167`, `18008180`, `260213001785313` are not `MONEY`).
   - Require `MONEY` to have either a currency (`VND`, `VNĐ`, `đ`, `₫`, `USD`, etc.), a `+/-` sign with grouped thousands, or a preceding amount-label cue (`Amount:`, `Số tiền:`, `PS:`, `GIATRI:`).
   - Add `SEP` token for `\n` and `|` so Drain alignment does not merge across line/pipe boundaries.
3. **Expanded Cue Words (NFC + ASCII-folded):**
   - **Amount:** `gd`, `ps`, `phat sinh`, `so tien`, `so tien gd`, `giao dich`, `gia tri`, `giatri`, `amount`, `thay doi`, `charged`, `thanh toan`, `da nhan`, `vua nhan`, `nhan duoc`, `da chuyen`, `ghi co`, `ghi no`, `giam`
   - **Balance / Available Credit:** `sd`, `sdc`, `so du`, `so du cuoi`, `so du hien tai`, `so du kha dung`, `sd kha dung`, `sdkd`, `so du vi`, `so du tk trich no tam tinh`, `han muc kha dung`, `ending balance`, `balance`
   - **Memo / Counterparty:** `nd`, `noi dung`, `noi dung giao dich`, `mo ta`, `dien giai`, `loi nhan`, `subject`, `transaction note`, `tai`, `cho`, `tu`, `den`
   - **Blocklist (pre-filter before skeleton matching):** `otp`, `smart otp`, `ma xac thuc`, `verification code`, `du no`, `han thanh toan`, `sao ke`, `dang nhap`, `uu dai`, `khuyen mai`, `voucher`, `bao tri`
4. **Samples Needed per Bank:**
   - Because each bank typically has **2–4 active templates** (incoming transfer, outgoing/QR transfer, card/POS payment, and English/ASCII vs Vietnamese variants), **3–5 distinct confirmed samples per bank** (covering at least 1 credit, 1 debit, and 1 card alert if used) are sufficient to stabilize Drain skeletons, provided `title + body` concatenation and Unicode/whitespace normalization are in place.

---

## 4. Inaccessible Sources & Coverage Gaps

- **VCB Credit Card Foreign-Currency SMS with `hạn mức khả dụng`:** No verbatim raw sample of a Vietcombank credit card foreign-currency (USD/EUR) SMS showing *both* the foreign currency amount and remaining available credit (`hạn mức khả dụng`) was found in public GitHub fixtures or forums; only VCB VND card alerts (`Số dư TK trích nợ tạm tính`) and BIDV USD card alerts (`Your card ... has been charged 7.30 USD`) were verified verbatim.
- **ShopeePay:** No verbatim user-captured notification fixture was found on GitHub; format is reconstructed from ShopeePay help docs and community descriptions.
- **Apple Pay / Apple Wallet & Google Wallet (Vietnam):** No verbatim Vietnam lock-screen notification capture was found in public repos; formats are reconstructed from Apple/Google documentation and community descriptions.
- **Agribank in `zenmoney/sms-formats`:** `Agribank-vn_16032` contained only `senders.txt` (no `formats/` directory), so Agribank samples are reconstructed from `FinMate_BE` and `at6pm/6pm`.
