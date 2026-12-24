export interface CaptureSample {
  id: string;
  bank: string;
  source: string;
  text: string;
  expect: {
    amount: number | null;
    currency: string | null;
    direction: 'out' | 'in' | null;
    balance?: number;
    merchant?: string;
    notPayment?: boolean;
  };
}

/**
 * Notification fixtures built from docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md §1.
 * Real account numbers, card digits and personal names are replaced with fake values.
 */
export const CAPTURE_SAMPLES: CaptureSample[] = [
  // 1.1 Vietcombank (VCB)
  {
    id: 'vcb-debit-verbatim',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'Số dư TK VCB 0011001234567 -65,000 VND lu\u0301c 22-02-2024 11:31:18. Sô\u0301 dư 1,886,900 VND. Ref MBVCB.5353444593.NGUYEN VAN A transfer.CT tu 0011001234567 NGUYEN VAN A toi 1016323628 TRAN THI B ║ Thông báo VCB',
    expect: { amount: 65000, currency: 'VND', direction: 'out', balance: 1886900 },
  },
  {
    id: 'vcb-debit-sms-verbatim',
    bank: 'VCB',
    source: 'sms:6167',
    text: 'SD TK 0011001234567 -303,000VND luc 05-03-2024 20:24:35. SD 301,211,180VND. Ref MBVCB.5439093730.070752.NGUYEN VAN A transfer.CT tu 0011001234567 NGUYEN VAN A',
    expect: { amount: 303000, currency: 'VND', direction: 'out', balance: 301211180 },
  },
  {
    id: 'vcb-credit-ibt-verbatim',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'Số dư TK VCB 0011001234567 +41,884,869 VND lu\u0301c 10-12-2025 16:59:15. Sô\u0301 dư 42,136,052 VND. Ref 5344IBT1hW253JC1.NGUYEN VAN A ct.20251210.165914.1234567890.NGUYEN VAN A.970403 ║ Thông báo VCB',
    expect: { amount: 41884869, currency: 'VND', direction: 'in', balance: 42136052 },
  },
  {
    id: 'vcb-refund-vietqr-verbatim',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'Số dư TK VCB 0011001234567 +58,232 VND lu\u0301c 13-02-2026 11:45:07. Sô\u0301 dư 416,259 VND. Ref 6044IBT1iJ9C4B1R.ZP260440257883 260213001785313 260202000075003 ZaloPay hoan tien VietQR.20260213.114507.212356786.CONG TY CO PHAN ZION.970432 ║ Thông báo VCB',
    expect: { amount: 58232, currency: 'VND', direction: 'in', balance: 416259 },
  },
  {
    id: 'vcb-qr-reconstructed',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. Ref 5123IBT1aW12345.Thanh toan QR. ND: Thanh toan QR-PHO HOA',
    expect: {
      amount: 150000,
      currency: 'VND',
      direction: 'out',
      balance: 1200000,
      merchant: 'Thanh toan QR-PHO HOA',
    },
  },
  {
    id: 'vcb-card-mastercard-verbatim',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'The\u0309 VCB MasterCard 222806...9672 sư\u0309 du\u0323ng ta\u0323i Netflix.com Los Gatos SGP sô\u0301 tiê\u0300n 260,000 VND lu\u0301c 01-02-2023 02:44:24. Số dư TK trích nợ tạm tính 1027959072: 17,704,287VND',
    expect: {
      amount: 260000,
      currency: 'VND',
      direction: 'out',
      balance: 17704287,
      merchant: 'Netflix.com Los Gatos SGP',
    },
  },
  {
    id: 'vcb-card-visa-verbatim',
    bank: 'VCB',
    source: 'sms:6167',
    text: 'The VCB Visa 428310...814 su dung tai BRANCH OF CJ BAKERY VN HA NOI VN so tien 180,000 VND luc 05-04-2020 10:15:12',
    expect: {
      amount: 180000,
      currency: 'VND',
      direction: 'out',
      merchant: 'BRANCH OF CJ BAKERY VN HA NOI VN',
    },
  },
  {
    id: 'vcb-otp-verbatim',
    bank: 'VCB',
    source: 'sms:6167',
    text: 'Your OTP is 273415, valid in 1 minutes. Transaction details: Topup, amount 500,000 VND on Mobile of VCB Digibank',
    expect: { amount: null, currency: null, direction: null, notPayment: true },
  },
  {
    id: 'vcb-login-reconstructed',
    bank: 'VCB',
    source: 'android:com.VCB',
    text: 'Quy khach vua dang nhap Vietcombank tren thiet bi moi luc 01:44 25/08. Neu khong phai ban, vui long lien he hotline.',
    expect: { amount: null, currency: null, direction: null, notPayment: true },
  },

  // 1.2 Techcombank (TCB)
  {
    id: 'tcb-credit-multiline-verbatim',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'Account 1903123456\nAmount: + 1,247,272\nBalance: 21,191,225\nG1234567890 NGUYEN VAN A',
    expect: { amount: 1247272, currency: null, direction: 'in', balance: 21191225 },
  },
  {
    id: 'tcb-debit-multiline-verbatim',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'Account 1903123456\nAmount: - 14,115,000\nBalance: 19,943,953\nTRAN THI B',
    expect: { amount: 14115000, currency: null, direction: 'out', balance: 19943953 },
  },
  {
    id: 'tcb-pos-verbatim',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'Account 1903123456 Amount: - 175,000 Balance: 47,796,020 GD THE QUA POS SO THE 422149...3710 NGAY 06/03/2023 TAI PHARMACITY DNPMC886 DA NANG VN APPCODE 698629 TID 24000176',
    expect: { amount: 175000, currency: null, direction: 'out', balance: 47796020 },
  },
  {
    id: 'tcb-debit-vi-reconstructed',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'Tài khoản 1903****7890\nSố tiền: - VND 45,000\nSố dư hiện tại: VND 2,345,000\nMô tả: Thanh toan QR HIGHLANDS COFFEE',
    expect: {
      amount: 45000,
      currency: 'VND',
      direction: 'out',
      balance: 2345000,
      merchant: 'Thanh toan QR HIGHLANDS COFFEE',
    },
  },
  {
    id: 'tcb-credit-vi-reconstructed',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'Tài khoản 1903****7890\nSố tiền giao dịch: +VND 2,000,000\nSố dư hiện tại: VND 5,000,000\nMô tả: NGUYEN VAN A chuyen tien',
    expect: {
      amount: 2000000,
      currency: 'VND',
      direction: 'in',
      balance: 5000000,
      merchant: 'NGUYEN VAN A chuyen tien',
    },
  },
  {
    id: 'tcb-pipe-reconstructed',
    bank: 'TCB',
    source: 'android:vn.com.techcombank.bb.app',
    text: 'TCB: TK 19031234567890|GD: +1,500,000VND|SD: 5,000,000VND|ND: LUONG THANG 9',
    expect: {
      amount: 1500000,
      currency: 'VND',
      direction: 'in',
      balance: 5000000,
      merchant: 'LUONG THANG 9',
    },
  },

  // 1.3 MB Bank
  {
    id: 'mb-debit-pipe-reconstructed',
    bank: 'MB',
    source: 'android:com.mbmobile',
    text: 'TK 0123456789|GD: -75,000VND 09/09/2026 10:28|SD: 2,500,000VND|ND: TT QR HIGHLANDS COFFEE',
    expect: {
      amount: 75000,
      currency: 'VND',
      direction: 'out',
      balance: 2500000,
      merchant: 'TT QR HIGHLANDS COFFEE',
    },
  },
  {
    id: 'mb-credit-pipe-reconstructed',
    bank: 'MB',
    source: 'android:com.mbmobile',
    text: 'TK 0123456789|GD: +15,000,000VND 05/09/2026 08:00|SD: 17,500,000VND|ND: CONG TY ABC TRA LUONG THANG 8',
    expect: {
      amount: 15000000,
      currency: 'VND',
      direction: 'in',
      balance: 17500000,
      merchant: 'CONG TY ABC TRA LUONG THANG 8',
    },
  },
  {
    id: 'mb-debit-dot-reconstructed',
    bank: 'MB',
    source: 'android:com.mbmobile',
    text: 'MBBank: TK 0123456789 | GD: -1.234.567 VND | SD: 8.765.432 VND | ND: Mua sam',
    expect: {
      amount: 1234567,
      currency: 'VND',
      direction: 'out',
      balance: 8765432,
      merchant: 'Mua sam',
    },
  },

  // 1.4 BIDV
  {
    id: 'bidv-debit-retail-verbatim',
    bank: 'BIDV',
    source: 'android:com.vnpay.bidv',
    text: 'TK 880xxx3447 tai BIDV -325,440VND vao 14:11 18/04/2026. So du:102,526VND. ND: Retail-511957******5875-533871-2026-04-16 07:34:10-Lazada VN',
    expect: { amount: 325440, currency: 'VND', direction: 'out', balance: 102526 },
  },
  {
    id: 'bidv-credit-verbatim',
    bank: 'BIDV',
    source: 'android:com.vnpay.bidv',
    text: 'TK 880xxx3447 tai BIDV +2,674,000VND vao 18:07 26/04/2026. So du:2,808,259VND. ND: TKThe :3412416888, tai LPBank. NGUYEN VAN A chuyen tien -CTLNHIDI000015',
    expect: { amount: 2674000, currency: 'VND', direction: 'in', balance: 2808259 },
  },
  {
    id: 'bidv-debit-en-verbatim',
    bank: 'BIDV',
    source: 'android:com.vnpay.bidv',
    text: 'Transaction time: 18:41 22/04/2026 Accounts: 8808493447 Transaction amount: -500,000 VND Ending balance: 567,380 VND Transaction note: 8818493479 MerchantName Transaction code: 0391pZUu-88Ya7hD3N ║ Thông báo BIDV',
    expect: { amount: 500000, currency: 'VND', direction: 'out', balance: 567380 },
  },
  {
    id: 'bidv-card-usd-verbatim',
    bank: 'BIDV',
    source: 'android:com.vnpay.bidv',
    text: 'Your card 5119xx5875 has been charged 7.30 USD; boosty.to; 09/06/2026 12:28:23 ║ Thông báo BIDV',
    expect: { amount: 730, currency: 'USD', direction: 'out', merchant: 'boosty.to' },
  },
  {
    id: 'bidv-credit-vi-reconstructed',
    bank: 'BIDV',
    source: 'android:com.vnpay.bidv',
    text: 'Thời gian giao dịch: 01:30 28/12/2025. Tài khoản thanh toán: 1234567890 Số tiền GD: +1 VND Số dư cuối: 1 VND Nội dung giao dịch: Thanh toan lai thang 12/2025 Mã giao dịch: 0001AbCdEf',
    expect: { amount: 1, currency: 'VND', direction: 'in', balance: 1 },
  },

  // 1.5 VietinBank
  {
    id: 'vietinbank-debit-multiline-verbatim',
    bank: 'VietinBank',
    source: 'android:com.vietinbank.ipay',
    text: 'Tin biến động số dư\nVietinBank: 16/10/2026 07:38\nTK: 1088xxxx1234\nGD: -50,000 VND\nSDC: 1,250,000 VND\nND: CT DI:628111031960 NGUYEN VAN A Chuyen tien; tai iPay',
    expect: { amount: 50000, currency: 'VND', direction: 'out', balance: 1250000 },
  },
  {
    id: 'vietinbank-debit-singleline-reconstructed',
    bank: 'VietinBank',
    source: 'android:com.vietinbank.ipay',
    text: 'VietinBank:08/10/2026 11:08 TK:107876452515 GD:-5,000 VND SDC:2,860,075 VND ND:CT DI:628111031960 NGUYEN VAN A Chuyen tien; tai iPay',
    expect: { amount: 5000, currency: 'VND', direction: 'out', balance: 2860075 },
  },
  {
    id: 'vietinbank-credit-labelled-reconstructed',
    bank: 'VietinBank',
    source: 'android:com.vietinbank.ipay',
    text: 'Thời gian giao dịch: 28/11/2026 10:15\nTài khoản: 1088xxxx1234\nGiao dịch: +2,500,000VND\nSố dư hiện tại: 7,500,000VND\nNội dung: hoan tien don hang',
    expect: {
      amount: 2500000,
      currency: 'VND',
      direction: 'in',
      balance: 7500000,
      merchant: 'hoan tien don hang',
    },
  },

  // 1.6 TPBank
  {
    id: 'tpbank-debit-multiline-verbatim',
    bank: 'TPBank',
    source: 'android:com.tpb.mb.gprsandroid',
    text: '(TPBank): 16/09/26;20:30\nTK: xxxx3688261\nPS:-62.000VND\nSD: 23.457.587VND\nSD KHA DUNG: 23.457.587VND\nND: NGUYEN VAN A chuyen tien\nSO GD: 669V60026259AAFF',
    expect: {
      amount: 62000,
      currency: 'VND',
      direction: 'out',
      balance: 23457587,
      merchant: 'NGUYEN VAN A chuyen tien',
    },
  },
  {
    id: 'tpbank-credit-sms-verbatim',
    bank: 'TPBank',
    source: 'sms:8055',
    text: '(TPBank): 03/06/21;11:37 TK: xxxx9314401 PS:+4.700.000VND SD: 4.700.000VND SD KHA DUNG: 4.700.000VND ND: CHUYEN TIEN DEN SO TAI KHOAN 04339314401 - NGUYEN VAN A',
    expect: { amount: 4700000, currency: 'VND', direction: 'in', balance: 4700000 },
  },
  {
    id: 'tpbank-debit-sms-verbatim',
    bank: 'TPBank',
    source: 'sms:8055',
    text: '(TPBank):16/06/21;16:34 TK: xxxx9314401 PS: -65.000VND SD: 2.366.571VND SD KHA DUNG: 2.366.571VND ND: GIAO DICH THE 3152 TAI CUA HANG GREEN MARTHA NOIVN',
    expect: { amount: 65000, currency: 'VND', direction: 'out', balance: 2366571 },
  },

  // 1.7 ACB
  {
    id: 'acb-credit-reconstructed',
    bank: 'ACB',
    source: 'android:mobile.acb.com.vn',
    text: 'ACB: TK 12345678(VND) + 1,500,000 luc 09:15 27/10/2026. So du 4,500,000. GD: NGUYEN VAN B CHUYEN KHOAN',
    expect: {
      amount: 1500000,
      currency: null,
      direction: 'in',
      balance: 4500000,
      merchant: 'NGUYEN VAN B CHUYEN KHOAN',
    },
  },
  {
    id: 'acb-debit-reconstructed',
    bank: 'ACB',
    source: 'android:mobile.acb.com.vn',
    text: 'ACB: TK 123456(VND) - 300,000 luc 10:15 28/11/2026. So du 1,000,000. GD: CK den cua hang',
    expect: {
      amount: 300000,
      currency: null,
      direction: 'out',
      balance: 1000000,
      merchant: 'CK den cua hang',
    },
  },
  {
    id: 'acb-debit-decimal-reconstructed',
    bank: 'ACB',
    source: 'android:mobile.acb.com.vn',
    text: 'ACB: 16/09/26 TK 1234567890\nGD: -1,234,567.00 VND\nSD: 2,000,000.00 VND\nND: Hoa don',
    expect: {
      amount: 1234567,
      currency: 'VND',
      direction: 'out',
      balance: 2000000,
      merchant: 'Hoa don',
    },
  },

  // 1.8 VPBank
  {
    id: 'vpbank-debit-nbsp-reconstructed',
    bank: 'VPBank',
    source: 'android:com.vpbank.neo',
    text: 'VPBank: TK 123456789\nSo tien: -50\u00A0000 VND\nSo du: 1\u00A0200\u00A0000 VND\nND: Ca phe',
    expect: {
      amount: 50000,
      currency: 'VND',
      direction: 'out',
      balance: 1200000,
      merchant: 'Ca phe',
    },
  },
  {
    id: 'vpbank-debit-singleline-reconstructed',
    bank: 'VPBank',
    source: 'android:com.vpbank.neo',
    text: 'TK 1234xxxx789 -1,200,000VND luc 27/10/2026 18:45:10. SD 3,800,000VND. ND: thanh toan the tin dung',
    expect: {
      amount: 1200000,
      currency: 'VND',
      direction: 'out',
      balance: 3800000,
      merchant: 'thanh toan the tin dung',
    },
  },
  {
    id: 'vpbank-credit-multiline-reconstructed',
    bank: 'VPBank',
    source: 'android:com.vpbank.neo',
    text: 'VPBank\nTK 1234xxxx789 +500,000 VND\nlúc 08:14 12/03/2026\nSD: 12,345,000 VND\nND: Nguyen Van A chuyen tien',
    expect: {
      amount: 500000,
      currency: 'VND',
      direction: 'in',
      balance: 12345000,
      merchant: 'Nguyen Van A chuyen tien',
    },
  },

  // 1.9 VIB
  {
    id: 'vib-credit-verbatim',
    bank: 'VIB',
    source: 'android:com.vib.myvib2',
    text: '15:12;21/07/2022 ACCT:023901788VND AMOUNT:+2,500,000 SUBJECT:NOP TIEN BALANCE:+2,500,000',
    expect: {
      amount: 2500000,
      currency: null,
      direction: 'in',
      balance: 2500000,
      merchant: 'NOP TIEN',
    },
  },
  {
    id: 'vib-fee-verbatim',
    bank: 'VIB',
    source: 'android:com.vib.myvib2',
    text: '13:10;31/07/2022 ACCT:023901788VND PERIOD TRAN: SMS FEE:-11,000 VND BALANCE:2,285,185',
    expect: { amount: 11000, currency: 'VND', direction: 'out', balance: 2285185 },
  },
  {
    id: 'vib-card-verbatim',
    bank: 'VIB',
    source: 'android:com.vib.myvib2',
    text: '18:16;27/07/2022 THE TT VIB:****4588 GIATRI:71,000 VND TAI:lazadavn,ho chi minh SDKD:+2,429,000 LH 18008180 de duoc ho tro',
    expect: {
      amount: 71000,
      currency: 'VND',
      direction: 'out',
      balance: 2429000,
      merchant: 'lazadavn,ho chi minh',
    },
  },
  {
    id: 'vib-credit-ghico-reconstructed',
    bank: 'VIB',
    source: 'android:com.vib.myvib2',
    text: 'VIB: TK 0123456789 ghi co 1,000,000 VND luc 27/10/2026 10:10. SD: 6,000,000 VND. ND: Tran Thi B tra tien an',
    expect: {
      amount: 1000000,
      currency: 'VND',
      direction: 'in',
      balance: 6000000,
      merchant: 'Tran Thi B tra tien an',
    },
  },

  // 1.10 Sacombank
  {
    id: 'sacombank-credit-reconstructed',
    bank: 'Sacombank',
    source: 'android:com.sacombank.ewallet',
    text: 'Sacombank 16/06/2023 11:57\nTK: 030082...\nPS: +2,556,000 VND\nSố dư khả dụng: 2,919,200 VND\nND: NGUYEN VAN A chuyen tien',
    expect: {
      amount: 2556000,
      currency: 'VND',
      direction: 'in',
      balance: 2919200,
      merchant: 'NGUYEN VAN A chuyen tien',
    },
  },
  {
    id: 'sacombank-debit-reconstructed',
    bank: 'Sacombank',
    source: 'android:com.sacombank.ewallet',
    text: 'Sacombank 27/10/2026 12:30 TK:0601xxxx1234 PS:-99,000VND So du kha dung:1,901,000VND ND:Thanh toan Shopee',
    expect: {
      amount: 99000,
      currency: 'VND',
      direction: 'out',
      balance: 1901000,
      merchant: 'Thanh toan Shopee',
    },
  },

  // 1.11 Agribank
  {
    id: 'agribank-credit-reconstructed',
    bank: 'Agribank',
    source: 'android:com.vnpay.Agribank3g',
    text: 'Agribank: 16:17 22/06/2026 Tài khoản 1234xxxx5678 +5,000,000VND. Nội dung giao dịch: MB(641035)(NGUYEN VAN A chuyen tien). Số dư cuối: 80,136,010VND',
    expect: { amount: 5000000, currency: 'VND', direction: 'in', balance: 80136010 },
  },
  {
    id: 'agribank-debit-reconstructed',
    bank: 'Agribank',
    source: 'android:com.vnpay.Agribank3g',
    text: 'Agribank: 12:30 27/10/2026 Tai khoan 1500205123456: -200,000VND. Noi dung giao dich: CHUYEN TIEN NHA. So du: 3,000,000VND',
    expect: {
      amount: 200000,
      currency: 'VND',
      direction: 'out',
      balance: 3000000,
      merchant: 'CHUYEN TIEN NHA',
    },
  },

  // 1.12 HDBank
  {
    id: 'hdbank-credit-reconstructed',
    bank: 'HDBank',
    source: 'android:com.vnpay.hdbank',
    text: 'HDBank: TK 0123xxx789 GD: +300,000 VND luc 27/10/2026 08:00. SD: 1,300,000 VND. ND: Hoan tien don hang',
    expect: {
      amount: 300000,
      currency: 'VND',
      direction: 'in',
      balance: 1300000,
      merchant: 'Hoan tien don hang',
    },
  },

  // 1.13 SeABank
  {
    id: 'seabank-debit-verbatim',
    bank: 'SeABank',
    source: 'android:vn.com.seabank.mb1',
    text: '26/10/2026 TK: 0332723157 Phat sinh: -260,600 VND. So du: 1,647,693 VND. ND: Giao dich tai lotte mart gold coast n. LH 1900555587 ║ Dịch vụ biến động số dư TKTT',
    expect: {
      amount: 260600,
      currency: 'VND',
      direction: 'out',
      balance: 1647693,
      merchant: 'Giao dich tai lotte mart gold coast n',
    },
  },
  {
    id: 'seabank-refund-verbatim',
    bank: 'SeABank',
    source: 'android:vn.com.seabank.mb1',
    text: '23/10/26 18:07 TK 0332723157 phat sinh +553,732VND. SD: 1,470,011VND. ND: HOAN TRA GD Shopee NGD   STIEN 5537 32 VND ST 437421xxxxxx8664 BK 2210. 26 ARN 753455 ║ Dịch vụ biến động số dư TKTT',
    expect: { amount: 553732, currency: 'VND', direction: 'in', balance: 1470011 },
  },

  // 1.14 Timo Digital Bank
  {
    id: 'timo-credit-en-reconstructed',
    bank: 'Timo',
    source: 'android:io.lifestyle.plus',
    text: 'Your account received 2,000,000 VND from NGUYEN VAN A. Balance: 5,000,000 VND',
    expect: {
      amount: 2000000,
      currency: 'VND',
      direction: 'in',
      balance: 5000000,
      merchant: 'NGUYEN VAN A',
    },
  },
  {
    id: 'timo-card-reconstructed',
    bank: 'Timo',
    source: 'android:io.lifestyle.plus',
    text: 'Giao dịch thẻ 65.000 VND tại GRAB*FOOD thành công',
    expect: {
      amount: 65000,
      currency: 'VND',
      direction: 'out',
      merchant: 'GRAB*FOOD',
    },
  },
  {
    id: 'timo-credit-vi-reconstructed',
    bank: 'Timo',
    source: 'android:io.lifestyle.plus',
    text: 'Timo: Ban da nhan duoc 2,500,000 VND tu NGUYEN VAN A. Noi dung: Tien phong tro thang 11. So du Spend Account: 8,900,000 VND',
    expect: {
      amount: 2500000,
      currency: 'VND',
      direction: 'in',
      balance: 8900000,
      merchant: 'Tien phong tro thang 11',
    },
  },

  // 1.15 Cake by VPBank
  {
    id: 'cake-credit-reconstructed',
    bank: 'Cake',
    source: 'android:xyz.be.cake',
    text: 'Tài khoản của bạn vừa nhận 500.000 đ từ TRAN THI B. Nội dung: tien an trua',
    expect: {
      amount: 500000,
      currency: 'VND',
      direction: 'in',
      merchant: 'tien an trua',
    },
  },
  {
    id: 'cake-debit-reconstructed',
    bank: 'Cake',
    source: 'android:xyz.be.cake',
    text: 'Bạn vừa chuyển 120.000 đ đến NGUYEN VAN C. Số dư: 380.000 đ',
    expect: {
      amount: 120000,
      currency: 'VND',
      direction: 'out',
      balance: 380000,
      merchant: 'NGUYEN VAN C',
    },
  },

  // 1.16 MoMo
  {
    id: 'momo-credit-split-verbatim',
    bank: 'MoMo',
    source: 'android:com.mservice.momotransfer',
    text: 'Nhận tiền chuyển khoản từ NGUYEN VAN B\nSố tiền 10.000 đ, kèm lời nhắn: "NGUYEN VAN A chuyen tien"',
    expect: {
      amount: 10000,
      currency: 'VND',
      direction: 'in',
      merchant: 'NGUYEN VAN B',
    },
  },
  {
    id: 'momo-payment-reconstructed',
    bank: 'MoMo',
    source: 'android:com.mservice.momotransfer',
    text: 'Bạn đã thanh toán 75.000đ cho Highlands Coffee. Số dư: 2.500.000đ',
    expect: {
      amount: 75000,
      currency: 'VND',
      direction: 'out',
      balance: 2500000,
      merchant: 'Highlands Coffee',
    },
  },
  {
    id: 'momo-payment-long-reconstructed',
    bank: 'MoMo',
    source: 'android:com.mservice.momotransfer',
    text: 'Bạn đã thực hiện thanh toán thành công cho HIGHLANDS COFFEE với số tiền 119.000đ. Nhấn để kiểm tra giao dịch ngay bạn nhé.',
    expect: {
      amount: 119000,
      currency: 'VND',
      direction: 'out',
      merchant: 'HIGHLANDS COFFEE',
    },
  },
  {
    id: 'momo-credit-reconstructed',
    bank: 'MoMo',
    source: 'android:com.mservice.momotransfer',
    text: 'Bạn đã nhận 500.000đ từ NGUYEN VAN A. Số dư: 3.000.000đ',
    expect: {
      amount: 500000,
      currency: 'VND',
      direction: 'in',
      balance: 3000000,
      merchant: 'NGUYEN VAN A',
    },
  },

  // 1.17 ZaloPay
  {
    id: 'zalopay-payment-reconstructed',
    bank: 'ZaloPay',
    source: 'android:vn.com.vng.zalopay',
    text: 'Thanh toán thành công 45.000đ tại VinMart+ Nguyen Trai. Số dư ví: 820.000đ',
    expect: {
      amount: 45000,
      currency: 'VND',
      direction: 'out',
      balance: 820000,
      merchant: 'VinMart+ Nguyen Trai',
    },
  },
  {
    id: 'zalopay-topup-reconstructed',
    bank: 'ZaloPay',
    source: 'android:vn.com.vng.zalopay',
    text: 'Nạp tiền thành công 1.000.000đ từ Vietcombank. Số dư ví: 1.820.000đ',
    expect: {
      amount: 1000000,
      currency: 'VND',
      direction: 'in',
      balance: 1820000,
      merchant: 'Vietcombank',
    },
  },
  {
    id: 'zalopay-credit-reconstructed',
    bank: 'ZaloPay',
    source: 'android:vn.com.vng.zalopay',
    text: 'Bạn đã nhận 50.000 VND từ Trần Thị B qua ZaloPay',
    expect: {
      amount: 50000,
      currency: 'VND',
      direction: 'in',
      merchant: 'Trần Thị B',
    },
  },

  // 1.18 ShopeePay
  {
    id: 'shopeepay-payment-reconstructed',
    bank: 'ShopeePay',
    source: 'android:com.beeasy.toppay',
    text: 'ShopeePay: Giao dịch thanh toán mã 123456789 với số tiền - 55.000VND vào lúc 14:30 - 15/11/2026 đã thành công. Số dư ví hiện tại: 450.000 VND.',
    expect: { amount: 55000, currency: 'VND', direction: 'out', balance: 450000 },
  },

  // 1.19 Apple Wallet & Google Wallet
  {
    id: 'apple-wallet-payment-reconstructed',
    bank: 'AppleWallet',
    source: 'apple_pay',
    text: 'Vietcombank Visa •••• 1234\nHighlands Coffee\n-75.000 ₫',
    expect: {
      amount: 75000,
      currency: 'VND',
      direction: 'out',
      merchant: 'Highlands Coffee',
    },
  },
  {
    id: 'google-wallet-payment-reconstructed',
    bank: 'GoogleWallet',
    source: 'google_wallet',
    text: 'Highlands Coffee\nYou spent 75,000 ₫ using Visa •••• 1234',
    expect: {
      amount: 75000,
      currency: 'VND',
      direction: 'out',
      merchant: 'Highlands Coffee',
    },
  },
];
