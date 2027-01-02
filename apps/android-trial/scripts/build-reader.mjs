import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const trialRoot = resolve(__dirname, '..');
const entryPath = resolve(__dirname, 'reader-entry.ts');
const assetsDir = resolve(trialRoot, 'app/src/main/assets');
const readerOutPath = resolve(assetsDir, 'reader.js');
const casesOutPath = resolve(assetsDir, 'cases.json');
const testsOutPath = resolve(assetsDir, 'tests.json');

// 30 made-up messages: VCB transfers, cards, QR, incoming; Google Wallet; adverts; OTP codes; ACB; edge cases.
const RAW_CASES = [
  // --- Vietcombank transfers & QR (1..8) ---
  {
    id: 'vcb-transfer-debit',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011001234567 -65,000 VND lúc 22-02-2026 11:31:18. Số dư 1,886,900 VND. Ref MBVCB.5353444593.NGUYEN VAN A transfer.CT tu 0011001234567 NGUYEN VAN A toi 1016323628 TRAN THI B',
  },
  {
    id: 'vcb-transfer-credit',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011001234567 +4,500,000 VND lúc 10-12-2026 16:59:15. Số dư 12,136,052 VND. Ref 5344IBT1hW253JC1.TRAN THI B chuyen tien an trua',
  },
  {
    id: 'vcb-qr-payment',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. Ref 5123IBT1aW12345.Thanh toan QR. ND: PHO HOA',
  },
  {
    id: 'vcb-vietqr-refund',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011001234567 +58,232 VND lúc 13-02-2026 11:45:07. Số dư 416,259 VND. Ref 6044IBT1iJ9C4B1R.Hoan tien VietQR.CONG TY CO PHAN ABC',
  },
  {
    id: 'vcb-debit-nfd-footer',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011001234567 -220,000 VND lu\u0301c 05-03-2026 20:24:35. Sô\u0301 dư 3,211,180 VND. ND: HIGHLANDS COFFEE ║ Thông báo VCB',
  },
  {
    id: 'vcb-debit-voucher-note',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011001234567 -65,000 VND lúc 22-02-2026 11:31:18. Số dư 1,886,900 VND. Ref 1. ND: mua voucher cafe',
  },
  {
    id: 'vcb-debit-otp-warning',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'VCB: TK 0071000123456 -500,000 VND luc 10:20 09/12/2026. ND: GRAB FOOD. Khong cung cap ma OTP cho bat ky ai.',
  },
  {
    id: 'vcb-debit-hotline-footer',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Số dư TK VCB 0011009998887 -85,000 VND lúc 18-04-2026 08:15:00. Số dư 915,000 VND. ND: BUN BO HUE. LH 1900545413',
  },

  // --- Vietcombank cards (9..12) ---
  {
    id: 'vcb-card-mastercard',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'The\u0309 VCB MasterCard 222806...9672 sư\u0309 du\u0323ng ta\u0323i STREAMING APP SGP sô\u0301 tiê\u0300n 260,000 VND lu\u0301c 01-02-2026 02:44:24. Số dư TK trích nợ tạm tính 1027959072: 17,704,287VND',
  },
  {
    id: 'vcb-card-visa',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'The VCB Visa 428310...8142 su dung tai BAKERY VN HA NOI VN so tien 180,000 VND luc 05-04-2026 10:15:12',
  },
  {
    id: 'vcb-card-usd',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'The VCB Visa 428310...8142 su dung tai CLOUD HOSTING US so tien 12.50 USD luc 12-05-2026 14:22:00',
  },
  {
    id: 'vcb-card-refund',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'The VCB MasterCard 222806...9672 hoan tien tai BOOKSTORE VN so tien +120,000 VND luc 14-05-2026 09:10:00',
  },

  // --- Google Wallet (13..18) ---
  {
    id: 'gwallet-vnd-symbol',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'PHO HOA',
    text: '₫150,000 with Visa ••1234',
  },
  {
    id: 'gwallet-spent-vnd',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Highlands Coffee',
    text: 'You spent 75,000 ₫ using Visa •••• 1234',
  },
  {
    id: 'gwallet-usd',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Corner Market',
    text: '$7.30 with Mastercard ••5678',
  },
  {
    id: 'gwallet-eur',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Cafe Central',
    text: '€4.50 with Visa ••4321',
  },
  {
    id: 'gwallet-tap-vi',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Circle K',
    text: '42.000 ₫ bằng Visa ••1234',
  },
  {
    id: 'gwallet-no-amount',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Google Wallet',
    text: 'Your card Visa ••1234 is ready for contactless payments',
  },

  // --- Adverts & non-payment notices (19..23) ---
  {
    id: 'vcb-advert-first-tx',
    source: 'com.VCB',
    title: 'Ưu đãi VCB',
    text: 'Nhận ngay 100.000 VND cho giao dịch đầu tiên trên VCB Digibank hôm nay!',
  },
  {
    id: 'vcb-advert-cashback',
    source: 'com.VCB',
    title: 'Khuyến mãi',
    text: 'Hoàn tiền 300.000 VND khi chi tiêu từ 2.000.000 VND bằng thẻ tín dụng.',
  },
  {
    id: 'vcb-login-alert',
    source: 'com.VCB',
    title: 'Thông báo VCB',
    text: 'Quy khach vua dang nhap Vietcombank tren thiet bi moi luc 01:44 25/08/2026. Neu khong phai ban, vui long lien he hotline.',
  },
  {
    id: 'vcb-password-notice',
    source: 'com.VCB',
    title: 'Bảo mật VCB',
    text: 'Mat khau dang nhap cua Quy khach da duoc thay doi thanh cong luc 09:00 10/11/2026.',
  },
  {
    id: 'acb-advert-promo',
    source: 'mobile.acb.com.vn',
    title: 'ACB ONE',
    text: 'Mo tiet kiem online nhan lai suat uu dai len den 5.5%/nam trong thang nay.',
  },

  // --- One-time codes / OTP (24..27) ---
  {
    id: 'otp-vcb-smart',
    source: 'com.VCB',
    title: 'VCB Smart OTP',
    text: 'VCB: Smart OTP 551122 de xac thuc giao dich. Khong cung cap cho bat ky ai.',
  },
  {
    id: 'otp-code-before-cue',
    source: 'com.VCB',
    title: 'Thông báo',
    text: '482913 la ma OTP cua ban, het han sau 3 phut.',
  },
  {
    id: 'otp-en-verification',
    source: 'com.google.android.apps.walletnfcrel',
    title: 'Google Wallet',
    text: 'Your verification code is 99887766. Do not share this code.',
  },
  {
    id: 'otp-vi-accented',
    source: 'mobile.acb.com.vn',
    title: 'ACB ONE',
    text: 'Mã xác thực: 774411. Không cung cấp cho người khác.',
  },

  // --- ACB made-up messages & special-character edge cases (28..30) ---
  {
    id: 'acb-debit-sample',
    source: 'mobile.acb.com.vn',
    title: 'ACB ONE',
    text: 'ACB: TK 12345678(VND) - 300,000 luc 10:15 28/11/2026. So du 1,000,000. GD: CK TIEN COM',
  },
  {
    id: 'acb-credit-sample',
    source: 'mobile.acb.com.vn',
    title: 'ACB ONE',
    text: 'ACB: TK 12345678(VND) + 1,500,000 luc 14:20 29/11/2026. So du 2,500,000. GD: NGUYEN VAN B',
  },
  {
    id: 'edge-special-chars',
    source: 'com.VCB',
    title: 'Quote "test" </script> ${1+1}',
    text: 'Số dư TK VCB 0011001234567 -99,000 VND lúc 01-12-2026 19:00:00. Số dư 500,000 VND. ND: Cafe \u2028 "A\'B" ☕',
  },
];

async function main() {
  mkdirSync(assetsDir, { recursive: true });

  await build({
    configFile: false,
    root: trialRoot,
    logLevel: 'warn',
    resolve: {
      alias: {
        '@cc/core': resolve(repoRoot, 'libs/shared/core/src/index.ts'),
        '@cc/core-capture': resolve(repoRoot, 'libs/shared/capture/src/index.ts'),
      },
    },
    build: {
      outDir: assetsDir,
      emptyOutDir: false,
      minify: 'esbuild',
      sourcemap: false,
      target: 'es2020',
      lib: {
        entry: entryPath,
        name: 'CoinCrewTrialReader',
        formats: ['iife'],
        fileName: () => 'reader.js',
      },
      rollupOptions: {
        output: {
          extend: true,
        },
      },
    },
  });

  const bundle = readFileSync(readerOutPath, 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: 'reader.js' });

  if (typeof sandbox.ccRead !== 'function') {
    throw new Error('reader.js did not define globalThis.ccRead');
  }

  const cases = RAW_CASES.map((c, idx) => {
    const input = { source: c.source, title: c.title, text: c.text };
    const expectedJson = sandbox.ccRead(JSON.stringify(input));
    // Ensure valid JSON output
    JSON.parse(expectedJson);
    return {
      index: idx + 1,
      id: c.id,
      input,
      expectedJson,
    };
  });

  if (cases.length !== 30) {
    throw new Error(`Expected 30 cases, got ${cases.length}`);
  }

  writeFileSync(casesOutPath, `${JSON.stringify(cases, null, 2)}\n`, 'utf8');

  // Node's result for the 30 messages posted on the phone, so the text that really arrives is compared too.
  const messages = JSON.parse(readFileSync(resolve(__dirname, 'phone-messages.json'), 'utf8'));
  const tests = Object.fromEntries(
    messages.map((m) => [
      m.tag,
      sandbox.ccRead(JSON.stringify({ source: 'com.android.shell', title: m.title, text: m.text })),
    ]),
  );
  if (Object.keys(tests).length !== 30) {
    throw new Error('Expected 30 phone messages with different tags');
  }
  writeFileSync(testsOutPath, `${JSON.stringify(tests, null, 2)}\n`, 'utf8');

  const kb = (Buffer.byteLength(bundle, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${readerOutPath} (${kb} KB) and ${casesOutPath} (${cases.length} cases).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
