import type { ImportField } from '../api-types';

export const TEMPLATE_HEADERS: readonly ImportField[] = [
  'date',
  'time',
  'type',
  'amount',
  'currency',
  'wallet',
  'to_wallet',
  'category',
  'description',
  'asset',
  'quantity',
  'reference',
] as const;

export const GEMINI_INSTRUCTION = `Search my Gmail for every email about money moving in or out of my accounts between [START DATE] and [END DATE] (inclusive). Include:
- bank transaction alerts (balance change / "biến động số dư"), from any bank
- e-wallet receipts (MoMo, ZaloPay, ShopeePay, VNPay, etc.)
- shop and service invoices or payment receipts
- SSI and any other securities company: order matched / filled confirmations, dividends, cash in/out
- ETF or fund purchase and sale confirmations
- Tikop and Infina: deposits, withdrawals, interest or profit paid

Ignore promotions, OTP codes, statements that only show a balance, and failed or cancelled transactions.

Output one table, one row per transaction, with exactly these columns in this order:
date | time | type | amount | currency | wallet | to_wallet | category | description | asset | quantity | reference

Rules:
- date: yyyy-mm-dd. time: HH:mm (24h) or empty.
- type: one of expense, income, transfer, buy, sell.
  - Money from one of my own accounts to another of my own accounts (e.g. bank → MoMo, bank → Tikop, bank → SSI) is "transfer", with wallet = from and to_wallet = to. If a bank alert and a receipt from the other side describe the same transfer, output it once.
  - Withdrawals from Infina, Tikop or SSI are "transfer"; put the receiving bank account in to_wallet if the email names it.
  - A securities or fund order that was matched is "buy" or "sell"; wallet = the broker or fund app (e.g. SSI), asset = the ticker or fund code, quantity = units matched, amount = total cash paid or received including fees and tax.
  - Interest, profit or dividends paid to me are "income" in the wallet where they arrive.
- amount: positive, no thousand separators, no currency sign. Whole number for VND (example: 1245000); for other currencies up to 2 decimals with a dot (example: 5.99).
- currency: VND unless the email states another currency.
- wallet: the bank or app name plus the last 4 digits of the account or card if shown, e.g. "VCB 1234", "MoMo", "SSI", "Tikop". Use the same name every time for the same account.
- to_wallet: only for transfers, otherwise empty.
- category: a short English guess (Food, Transport, Shopping, Bills, Health, Entertainment, Salary, Interest, Investment, Other). Empty for transfers, buy and sell.
- description: the merchant or counterparty and a short note, under 60 characters except for Shopee purchases and refunds.
- For Shopee purchases and refunds, match payment or refund emails to Shopee order details in Gmail by exact order ID, even if the order email is outside the date range. Only include money movements within the requested dates.
- In description, write "Shopee: " followed by the product names in the original language, variants (such as size or color) and item counts when shown. Example: "Shopee: Áo thun đen (M) x2, Bình nước 500ml x1". For partial refunds, name only confirmed refunded items. If item details are missing, use the shop name or "Shopee" and flag the missing details in the unsure tab.
- Keep one row per actual payment or refund, even for multiple items. Use the final amount paid or refunded. Do not count the order email, ShopeePay receipt and bank alert for the same payment separately. Keep item counts in description and leave quantity empty for these rows.
- asset, quantity: only for buy and sell, otherwise empty.
- reference: the transaction ID, order number or reference code from the email, exactly as written. Empty if none.
- Do not invent values. If something is unclear, leave the cell empty rather than guess, except category.

Save the result as a new Google Sheet in my Google Drive:
- File name: "CoinCrew import [START DATE] to [END DATE]"
- One tab named "transactions"
- Row 1 is the header row, exactly: date, time, type, amount, currency, wallet, to_wallet, category, description, asset, quantity, reference
- One transaction per row from row 2, oldest first. No totals, notes, blank rows or merged cells.
- Format the date, amount and quantity columns as plain text so Sheets does not reformat them.
- Add a second tab named "unsure" listing any emails you were unsure about: date, sender, subject, and why.

When done, reply with the link to the sheet.`;

/**
 * True when the row matches TEMPLATE_HEADERS in exact order (trimmed, case-insensitive),
 * allowing extra empty trailing cells.
 */
export function isTemplateHeader(row: string[]): boolean {
  if (row.length < TEMPLATE_HEADERS.length) return false;
  for (let i = 0; i < TEMPLATE_HEADERS.length; i++) {
    if ((row[i] ?? '').trim().toLowerCase() !== TEMPLATE_HEADERS[i]) {
      return false;
    }
  }
  for (let i = TEMPLATE_HEADERS.length; i < row.length; i++) {
    if ((row[i] ?? '').trim() !== '') return false;
  }
  return true;
}
