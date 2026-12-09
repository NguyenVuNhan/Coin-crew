/** Android apps whose notifications CoinCrew can capture (#121). Pure data, kept apart from the macro builder. */

export interface AndroidCaptureApp {
  pkg: string;
  name: string;
  kind: 'bank' | 'wallet' | 'shop';
}

export const ANDROID_CAPTURE_APPS: readonly AndroidCaptureApp[] = [
  // Verified on the owner's phone (2026-12-09).
  { pkg: 'com.VCB', name: 'VCB Digibank', kind: 'bank' },
  { pkg: 'mobile.acb.com.vn', name: 'ACB ONE', kind: 'bank' },
  { pkg: 'com.mservice.momotransfer', name: 'MoMo', kind: 'wallet' },
  { pkg: 'vn.com.vng.zalopay', name: 'ZaloPay', kind: 'wallet' },
  { pkg: 'com.grabtaxi.passenger', name: 'Grab', kind: 'shop' },
  { pkg: 'com.gsm.customer', name: 'Xanh SM', kind: 'shop' },
  // From docs/superpowers/research/2026-11-29-vn-bank-notification-formats.md.
  { pkg: 'vn.com.techcombank.bb.app', name: 'Techcombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.techcombank.mobile', name: 'Techcombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.mbmobile', name: 'MB Bank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.mbbank', name: 'MB Bank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vpbank.neo', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.vpbankonline', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vpb.mbanking', name: 'VPBank NEO', kind: 'bank' }, // unverified on phone
  { pkg: 'com.tpb.mb.gprsandroid', name: 'TPBank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.bidv', name: 'BIDV', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vietinbank.ipay', name: 'VietinBank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.Agribank3g', name: 'Agribank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.sacombank.ewallet', name: 'Sacombank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vib.myvib2', name: 'VIB', kind: 'bank' }, // unverified on phone
  { pkg: 'com.vnpay.hdbank', name: 'HDBank', kind: 'bank' }, // unverified on phone
  { pkg: 'vn.com.seabank.mb1', name: 'SeABank', kind: 'bank' }, // unverified on phone
  { pkg: 'com.beeasy.toppay', name: 'ShopeePay', kind: 'wallet' }, // unverified on phone
  { pkg: 'com.shopee.vn', name: 'Shopee', kind: 'shop' }, // unverified on phone
  { pkg: 'com.samsung.android.spay', name: 'Samsung Wallet', kind: 'wallet' }, // unverified on phone
  { pkg: 'com.google.android.apps.walletnfcrel', name: 'Google Wallet', kind: 'wallet' }, // unverified on phone
];
