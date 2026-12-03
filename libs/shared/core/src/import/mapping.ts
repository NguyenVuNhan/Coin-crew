import type {
  ImportField,
  ImportMapping,
  ImportRow,
  ImportRowType,
  ImportUnreadable,
  ImportWarning,
} from '../api-types';
import { foldVi } from '../capture/tokens';
import { isCurrencyCode } from '../currency';
import { vnDate } from '../recurring';
import { detectDateOrder, parseDateCell, parseTimeCell } from './dates';
import { detectNumberStyle, parseAmount } from './numbers';
import { TEMPLATE_HEADERS } from './template';

type CellValue = string | number | Date;

const VALID_ROW_TYPES: ReadonlySet<string> = new Set<ImportRowType>([
  'expense',
  'income',
  'transfer',
  'buy',
  'sell',
]);

const SCIENTIFIC_REF_RE = /^\d+(?:[.,]\d+)?[eE][+-]?\d+$/;

const FIELD_HEADER_SYNONYMS: Record<ImportField, readonly string[]> = {
  date: ['date', 'ngay', 'ngay giao dich', 'ngay gd', 'transaction date', 'trans date', 'ngay hach toan'],
  time: ['time', 'gio', 'thoi gian'],
  type: ['type', 'loai', 'loai giao dich'],
  amount: ['amount', 'so tien', 'tien', 'value', 'gia tri'],
  currency: ['currency', 'ccy', 'loai tien', 'tien te', 'don vi'],
  wallet: ['wallet', 'vi', 'tai khoan', 'nguon tien', 'account'],
  to_wallet: ['to_wallet', 'to wallet', 'den vi', 'tai khoan nhan', 'destination'],
  category: ['category', 'danh muc', 'nhom', 'hang muc'],
  description: ['description', 'noi dung', 'mo ta', 'dien giai', 'ghi chu', 'memo', 'note', 'details', 'particulars'],
  asset: ['asset', 'tai san', 'ma ck', 'ticker', 'symbol'],
  quantity: ['quantity', 'qty', 'units', 'so luong', 'khoi luong'],
  reference: ['reference', 'ref', 'ref no', 'so tham chieu', 'ma tham chieu', 'ma gd', 'so gd', 'transaction id'],
};

const IN_HEADER_SYNONYMS: readonly string[] = [
  'ghi co',
  'tien vao',
  'credit',
  'credit amount',
  'deposit',
  'in',
];

const OUT_HEADER_SYNONYMS: readonly string[] = [
  'ghi no',
  'tien ra',
  'debit',
  'debit amount',
  'withdrawal',
  'out',
];

function normHeader(cell: string): string {
  return foldVi(cell).replace(/\s+/g, ' ').trim();
}

export function headerFingerprint(row: string[]): string {
  return row.map((cell) => foldVi(cell).trim()).join('|');
}

export function templateMapping(): ImportMapping {
  const columns: Partial<Record<ImportField, number>> = {};
  TEMPLATE_HEADERS.forEach((field, index) => {
    columns[field] = index;
  });
  return {
    columns,
    amountStyle: 'signed',
    numberStyle: 'en',
    dateOrder: 'ymd',
    walletForAll: null,
  };
}

function matchSynonym(norm: string, synonyms: readonly string[]): boolean {
  if (!norm) return false;
  if (synonyms.includes(norm)) return true;
  return synonyms.some((s) => s.length >= 4 && norm.includes(s));
}

export function guessMapping(header: string[], sample: string[][]): ImportMapping {
  const columns: Partial<Record<ImportField, number>> = {};
  const usedCols = new Set<number>();
  let inColumn: number | undefined;
  let outColumn: number | undefined;

  const normed = header.map(normHeader);

  // First pass: in/out columns
  normed.forEach((h, idx) => {
    if (inColumn === undefined && matchSynonym(h, IN_HEADER_SYNONYMS)) {
      inColumn = idx;
      usedCols.add(idx);
    } else if (outColumn === undefined && matchSynonym(h, OUT_HEADER_SYNONYMS)) {
      outColumn = idx;
      usedCols.add(idx);
    }
  });

  // Second pass: named fields (exact match first, then substring)
  const fields: ImportField[] = [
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
  ];

  for (const field of fields) {
    if (field === 'amount' && (inColumn !== undefined || outColumn !== undefined)) {
      continue;
    }
    const synonyms = FIELD_HEADER_SYNONYMS[field];
    const exactIdx = normed.findIndex((h, idx) => !usedCols.has(idx) && synonyms.includes(h));
    if (exactIdx !== -1) {
      columns[field] = exactIdx;
      usedCols.add(exactIdx);
      continue;
    }
    const partialIdx = normed.findIndex(
      (h, idx) => !usedCols.has(idx) && matchSynonym(h, synonyms),
    );
    if (partialIdx !== -1) {
      columns[field] = partialIdx;
      usedCols.add(partialIdx);
    }
  }

  // Fallback on value shapes for date
  if (columns.date === undefined && sample.length > 0) {
    for (let col = 0; col < header.length; col++) {
      if (usedCols.has(col)) continue;
      const vals = sample.map((r) => (r[col] ?? '').trim()).filter(Boolean);
      if (vals.length === 0) continue;
      const dateHits = vals.filter(
        (v) =>
          parseDateCell(v, 'dmy') !== null ||
          parseDateCell(v, 'ymd') !== null ||
          parseDateCell(v, 'mdy') !== null,
      ).length;
      if (dateHits / vals.length >= 0.6) {
        columns.date = col;
        usedCols.add(col);
        break;
      }
    }
  }

  const useInOut = inColumn !== undefined || outColumn !== undefined;

  // Fallback on value shapes for amount
  if (!useInOut && columns.amount === undefined && sample.length > 0) {
    for (let col = 0; col < header.length; col++) {
      if (usedCols.has(col)) continue;
      const vals = sample.map((r) => (r[col] ?? '').trim()).filter(Boolean);
      if (vals.length === 0) continue;
      const amtHits = vals.filter((v) => parseAmount(v, 'VND', 'auto').ok).length;
      if (amtHits / vals.length >= 0.6) {
        columns.amount = col;
        usedCols.add(col);
        break;
      }
    }
  }

  const dateSamples =
    columns.date !== undefined
      ? sample.map((r) => (r[columns.date!] ?? '').trim()).filter(Boolean)
      : [];
  const dateOrder = detectDateOrder(dateSamples);

  const amountSamples: string[] = [];
  for (const r of sample) {
    if (useInOut) {
      if (inColumn !== undefined && r[inColumn]?.trim()) amountSamples.push(r[inColumn]!.trim());
      if (outColumn !== undefined && r[outColumn]?.trim()) amountSamples.push(r[outColumn]!.trim());
    } else if (columns.amount !== undefined && r[columns.amount]?.trim()) {
      amountSamples.push(r[columns.amount]!.trim());
    }
  }
  const numberStyle = detectNumberStyle(amountSamples);

  const mapping: ImportMapping = {
    columns,
    amountStyle: useInOut ? 'in_out' : 'signed',
    numberStyle,
    dateOrder,
    walletForAll: null,
  };
  if (useInOut) {
    if (inColumn !== undefined) mapping.inColumn = inColumn;
    if (outColumn !== undefined) mapping.outColumn = outColumn;
  }
  return mapping;
}

function getCell(row: CellValue[], colIndex: number | undefined): CellValue | undefined {
  if (colIndex === undefined || colIndex < 0 || colIndex >= row.length) return undefined;
  return row[colIndex];
}

function cellToString(cell: CellValue | undefined): string {
  if (cell === undefined || cell === null) return '';
  if (typeof cell === 'string') return cell.trim();
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? '' : vnDate(cell);
  return '';
}

function formatRowText(row: CellValue[]): string {
  return row
    .map((c) => cellToString(c))
    .filter((s) => s.length > 0)
    .join(' · ')
    .slice(0, 120);
}

function isRowEmpty(row: CellValue[]): boolean {
  return row.every((c) => cellToString(c) === '');
}

export function readRows(
  grid: CellValue[][],
  mapping: ImportMapping,
  opts: { headerRow: number },
): { rows: ImportRow[]; unreadable: ImportUnreadable[] } {
  const rows: ImportRow[] = [];
  const unreadable: ImportUnreadable[] = [];

  for (let idx = opts.headerRow + 1; idx < grid.length; idx++) {
    const row = grid[idx];
    if (!row || isRowEmpty(row)) continue;

    const line = idx + 1;
    const text = formatRowText(row);

    const fail = (reason: ImportUnreadable['reason'], value: string | null) => {
      unreadable.push({ line, reason, value, text });
    };

    // 1. Date
    const rawDate = getCell(row, mapping.columns.date);
    if (rawDate === undefined || rawDate === null || (typeof rawDate === 'string' && rawDate.trim() === '')) {
      fail('bad_date', null);
      continue;
    }
    const date = parseDateCell(rawDate, mapping.dateOrder);
    if (!date) {
      fail('bad_date', cellToString(rawDate) || null);
      continue;
    }

    // 2. Time
    const rawTime = getCell(row, mapping.columns.time);
    const time = rawTime !== undefined ? parseTimeCell(rawTime) : null;

    // 3. Currency
    const rawCurrency = cellToString(getCell(row, mapping.columns.currency));
    const currency = rawCurrency === '' ? 'VND' : rawCurrency.toUpperCase();
    if (!isCurrencyCode(currency)) {
      fail('bad_currency', rawCurrency);
      continue;
    }

    // 4. Amount & Type
    let amount = 0;
    let type: ImportRowType | null = null;

    if (mapping.amountStyle === 'in_out') {
      const rawIn = getCell(row, mapping.inColumn);
      const rawOut = getCell(row, mapping.outColumn);

      const inRes =
        rawIn === undefined || rawIn instanceof Date
          ? ({ ok: false, reason: rawIn instanceof Date ? 'not_number' : 'empty' } as const)
          : parseAmount(rawIn, currency, mapping.numberStyle);
      const outRes =
        rawOut === undefined || rawOut instanceof Date
          ? ({ ok: false, reason: rawOut instanceof Date ? 'not_number' : 'empty' } as const)
          : parseAmount(rawOut, currency, mapping.numberStyle);

      if (!inRes.ok && inRes.reason !== 'empty') {
        fail('bad_amount', cellToString(rawIn) || null);
        continue;
      }
      if (!outRes.ok && outRes.reason !== 'empty') {
        fail('bad_amount', cellToString(rawOut) || null);
        continue;
      }

      const inMinor = inRes.ok ? inRes.minor : 0;
      const outMinor = outRes.ok ? outRes.minor : 0;

      if (inMinor > 0 && outMinor === 0) {
        amount = inMinor;
        type = 'income';
      } else if (outMinor > 0 && inMinor === 0) {
        amount = outMinor;
        type = 'expense';
      } else if (inMinor > 0 && outMinor > 0) {
        amount = outMinor;
        type = 'expense';
      } else {
        fail('no_amount', null);
        continue;
      }

      if (mapping.columns.type !== undefined) {
        const rawType = cellToString(getCell(row, mapping.columns.type)).toLowerCase();
        if (rawType !== '') {
          if (!VALID_ROW_TYPES.has(rawType)) {
            fail('unknown_type', cellToString(getCell(row, mapping.columns.type)));
            continue;
          }
          type = rawType as ImportRowType;
        }
      }
    } else {
      const rawAmount = getCell(row, mapping.columns.amount);
      if (
        rawAmount === undefined ||
        rawAmount === null ||
        (typeof rawAmount === 'string' && rawAmount.trim() === '')
      ) {
        fail('no_amount', null);
        continue;
      }
      if (rawAmount instanceof Date) {
        fail('bad_amount', cellToString(rawAmount));
        continue;
      }
      const amtRes = parseAmount(rawAmount, currency, mapping.numberStyle);
      if (!amtRes.ok) {
        fail(amtRes.reason === 'empty' ? 'no_amount' : 'bad_amount', cellToString(rawAmount) || null);
        continue;
      }
      if (amtRes.minor <= 0) {
        fail('no_amount', cellToString(rawAmount) || null);
        continue;
      }
      amount = amtRes.minor;

      if (mapping.columns.type !== undefined) {
        const rawType = cellToString(getCell(row, mapping.columns.type)).toLowerCase();
        if (rawType === '') {
          type = amtRes.negative ? 'expense' : 'income';
        } else if (VALID_ROW_TYPES.has(rawType)) {
          type = rawType as ImportRowType;
        } else {
          fail('unknown_type', cellToString(getCell(row, mapping.columns.type)));
          continue;
        }
      } else {
        type = amtRes.negative ? 'expense' : 'income';
      }
    }

    // 5. Asset & quantity for buy/sell
    const asset = cellToString(getCell(row, mapping.columns.asset)) || null;
    const quantity = cellToString(getCell(row, mapping.columns.quantity)) || null;
    if (type === 'buy' || type === 'sell') {
      if (!asset) {
        fail('no_asset', null);
        continue;
      }
      if (!quantity) {
        fail('no_quantity', null);
        continue;
      }
      const qNum = Number(quantity.replace(',', '.'));
      if (!Number.isFinite(qNum) || qNum <= 0) {
        fail('no_quantity', quantity);
        continue;
      }
    }

    // 6. Remaining fields & warnings
    const walletRaw = cellToString(getCell(row, mapping.columns.wallet));
    const wallet = walletRaw || mapping.walletForAll || null;
    const toWallet = cellToString(getCell(row, mapping.columns.to_wallet)) || null;
    const category = cellToString(getCell(row, mapping.columns.category)) || null;
    const description = cellToString(getCell(row, mapping.columns.description)) || null;
    const reference = cellToString(getCell(row, mapping.columns.reference)) || null;

    const warnings: ImportWarning[] = [];
    if (reference !== null && SCIENTIFIC_REF_RE.test(reference)) {
      warnings.push('reference_mangled');
    }

    rows.push({
      line,
      date,
      time,
      type,
      amount,
      currency,
      wallet,
      toWallet,
      category,
      description,
      asset,
      quantity,
      reference,
      warnings,
    });
  }

  return { rows, unreadable };
}
