/**
 * Folded (lower-case, ASCII, đ→d) cue and blocklist word lists for capture
 * message guessing and learning. Copied from research §3.3 and spec §6.4.
 */

export const AMOUNT_CUES: readonly string[] = [
  'gd',
  'ps',
  'phat sinh',
  'so tien',
  'so tien gd',
  'giao dich',
  'gia tri',
  'giatri',
  'amount',
  'thay doi',
  'charged',
  'thanh toan',
  'da nhan',
  'vua nhan',
  'nhan duoc',
  'da chuyen',
  'vua chuyen',
  'ghi co',
  'ghi no',
  'giam',
  'spent',
  'chi tieu',
  'fee',
  'received',
  'nap tien',
];

export const BALANCE_CUES: readonly string[] = [
  'sd',
  'sdc',
  'so du',
  'so du cuoi',
  'so du hien tai',
  'so du kha dung',
  'sd kha dung',
  'sdkd',
  'so du vi',
  'so du vi hien tai',
  'so du tk trich no tam tinh',
  'han muc kha dung',
  'ending balance',
  'balance',
];

export const MEMO_CUES: readonly string[] = [
  'nd',
  'noi dung',
  'noi dung giao dich',
  'mo ta',
  'dien giai',
  'loi nhan',
  'subject',
  'transaction note',
  'tai',
  'cho',
  'tu',
  'den',
  'from',
];

export const BLOCKLIST_CUES: readonly string[] = [
  'otp',
  'smart otp',
  'ma xac thuc',
  'verification code',
  'du no',
  'han thanh toan',
  'sao ke',
  'dang nhap',
  'uu dai',
  'khuyen mai',
  'voucher',
  'bao tri',
];

export const OUT_DIRECTION_CUES: readonly string[] = [
  'thanh toan',
  'da chuyen',
  'vua chuyen',
  'chuyen',
  'chi tieu',
  'chi',
  'tru',
  'ghi no',
  'su dung tai',
  'giao dich the',
  'the tt',
  'charged',
  'spent',
  'fee',
  'giam',
];

export const IN_DIRECTION_CUES: readonly string[] = [
  'nhan tien',
  'da nhan',
  'vua nhan',
  'nhan duoc',
  'nhan',
  'nap tien',
  'nap',
  'hoan tien',
  'hoan tra',
  'hoan',
  'ghi co',
  'received',
  'nop tien',
];
