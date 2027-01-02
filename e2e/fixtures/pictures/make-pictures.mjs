// Draws the made-up Vietcombank "Biến động" pictures of the picture-import tests, and writes beside
// each one the values it shows. Every name, number and amount here is invented.
//   node e2e/fixtures/pictures/make-pictures.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const out = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve('@fontsource/be-vietnam-pro/package.json')), 'files');
const face = async (subset, weight) => {
  const bytes = await readFile(join(fontDir, `be-vietnam-pro-${subset}-${weight}-normal.woff2`));
  const range = subset === 'vietnamese' ? 'unicode-range:U+0102-0103,U+0110-0111,U+01A0-01B0,U+1EA0-1EF9;' : '';
  return `@font-face{font-family:'Be';font-weight:${weight};${range}src:url(data:font/woff2;base64,${bytes.toString('base64')})}`;
};
const fonts = (await Promise.all([face('latin', 400), face('vietnamese', 400), face('latin', 700)])).join('');

const money = (n) => n.toLocaleString('en-US');
const ME = 'LE VAN TEST';

/** Newest first. `who` is the other side of a transfer, or the shop of a card payment. */
const main = [
  { date: '31-08-2026', time: '10:55:03', amount: -38000, who: 'CUA HANG MOT' },
  { date: '30-08-2026', time: '18:36:58', amount: 5563900, who: 'TRAN VAN HAI' },
  { date: '29-08-2026', time: '09:05:39', amount: -865000, who: 'CUA HANG HAI' },
  { date: '28-08-2026', time: '23:38:56', amount: 240000, who: 'TRAN THI MINH' },
  { date: '27-08-2026', time: '08:15:22', amount: -64000, who: 'MOCK COFFEE', card: true },
  { date: '26-08-2026', time: '06:53:35', amount: -1398500, who: 'PHAM THI TU' },
  { date: '25-08-2026', time: '12:00:10', amount: -72000, who: 'QUAN COM MAU' },
  { date: '24-08-2026', time: '19:20:00', amount: 685000, who: 'HO VAN NAM' },
  { date: '23-08-2026', time: '07:45:12', amount: -51000, who: 'CUA HANG BA' },
  { date: '22-08-2026', time: '15:30:45', amount: -99000, who: 'NHA SACH MAU' },
  { date: '21-08-2026', time: '21:10:05', amount: -132000, who: 'CUA HANG BON' },
  { date: '20-08-2026', time: '08:00:00', amount: -45000, who: 'BANH MI MAU' },
];
const ACCOUNT = '1234567890';
const CARD = '423456....5678';
const CARD_LIMIT = 27364819;

let balance = 41527913;
for (let i = main.length - 1; i >= 0; i--) {
  const line = main[i];
  if (line.card) continue;
  if (i < main.length - 1) balance += line.amount;
  line.balance = balance;
}

/** Older than the rest, with a balance that doesn't follow on: something is missing in between. */
const older = [{ date: '15-08-2026', time: '11:11:11', amount: -27000, who: 'CHO MAU', balance: 39173658 }];
/** Another account, for a second check. */
const other = [
  { date: '18-08-2026', time: '10:10:10', amount: -33000, who: 'TIEM MAU', balance: 12846173, account: '9876543210' },
  { date: '17-08-2026', time: '09:09:09', amount: -11000, who: 'XE MAU', balance: 12879173, account: '9876543210' },
];

const text = (l, i) => {
  if (l.card) {
    return `Thẻ VCB Visa ${CARD} su dung tai ${l.who} so tien ${money(-l.amount)} VND luc ${l.date} ${l.time}. Han muc con lai ${money(CARD_LIMIT)} VND`;
  }
  const account = l.account ?? ACCOUNT;
  const [from, to] = l.amount < 0 ? [ME, l.who] : [l.who, ME];
  const sender = l.amount < 0 ? account : '5566778899';
  const ref = `MBVCB.5550${l.date.slice(0, 2)}${i}.QAZ`;
  return `Số dư TK VCB ${account} ${l.amount < 0 ? '-' : '+'}${money(Math.abs(l.amount))} VND lúc ${l.date} ${l.time}. `
    + `Số dư ${money(l.balance)} VND. Ref ${ref}.CT tu ${sender} ${from} toi ${to}`;
};

const pictures = {
  // Two screens of one scroll: the sixth and seventh notifications are on both.
  'list-1': main.slice(0, 7),
  'list-2': main.slice(5),
  older,
  other,
};

/** Natural line wrapping, so dates like 30-08-2026 can wrap across lines at their hyphens just as on a phone. */
const renderCard = (card) => card;

const browser = await chromium.launch({ channel: 'chrome' });
for (const [name, lines] of Object.entries(pictures)) {
  const cards = lines.map((l) => text(l, main.indexOf(l) + 1));
  const page = await browser.newPage({ viewport: { width: 920, height: 2000 } });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${fonts}</style>
    <body style="margin:0;background:#f4f5f7;color:#1d2025;font:400 28px/1.4 'Be'">
    <div style="padding:34px 30px;font-size:42px;font-weight:700">Thông báo</div>
    ${cards.map((card) => `<div style="margin:0 22px 20px;padding:20px 26px;border-radius:22px;background:#fff">
      <div style="color:#6b7280;font-size:22px">VCB Digibank · biến động số dư</div><div>${renderCard(card)}</div></div>`).join('')}
    </body>`);
  await page.evaluate(() => document.fonts.ready);
  await writeFile(join(out, `${name}.png`), await page.screenshot());
  const shown = lines.map((l) => ({
    date: l.date, time: l.time, amount: l.amount, who: l.who,
    ...(l.card ? { limit: CARD_LIMIT } : { balance: l.balance, account: l.account ?? ACCOUNT }),
  }));
  await writeFile(join(out, `${name}.json`), `${JSON.stringify({ file: `${name}.png`, lines: shown, text: cards.join('\n') }, null, 1)}\n`);
  console.log(name);
  await page.close();
}
await browser.close();
