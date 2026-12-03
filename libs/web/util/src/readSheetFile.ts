import { parseDelimited, type ImportRow } from '@cc/core';

export type SheetCell = string | number | Date;
export type SheetReadErrorCode = 'unreadable' | 'empty';

export class SheetReadError extends Error {
  constructor(
    public readonly reason: SheetReadErrorCode,
    message?: string,
  ) {
    super(message ?? reason);
    this.name = 'SheetReadError';
  }
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

function isRowEmpty(row: SheetCell[]): boolean {
  return row.every((cell) => cell === '');
}

function trimTrailingEmptyRows(grid: SheetCell[][]): SheetCell[][] {
  let end = grid.length;
  while (end > 0 && isRowEmpty(grid[end - 1]!)) {
    end--;
  }
  return grid.slice(0, end);
}

function normalizeXlsxCell(cell: string | number | boolean | Date | null | undefined): SheetCell {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'boolean') return String(cell);
  return cell;
}

/**
 * Read a `.csv`, `.tsv`, `.txt`, or `.xlsx` File in the browser into a 2D grid.
 * For `.xlsx`, lazily loads `read-excel-file/browser` and selects the `transactions` tab
 * (case-insensitive) if present, otherwise the first tab.
 */
export async function readSheetFile(
  file: File,
): Promise<{ grid: SheetCell[][]; sheetName: string | null }> {
  const ext = fileExtension(file.name);

  if (ext === '.csv' || ext === '.tsv' || ext === '.txt' || (!ext && file.type.startsWith('text/'))) {
    let text: string;
    try {
      text = await file.text();
    } catch (err) {
      throw new SheetReadError('unreadable', err instanceof Error ? err.message : undefined);
    }
    const grid = trimTrailingEmptyRows(parseDelimited(text));
    if (grid.length === 0) {
      throw new SheetReadError('empty');
    }
    return { grid, sheetName: null };
  }

  if (ext === '.xlsx') {
    let sheets: { sheet: string; data: (string | number | boolean | Date | null)[][] }[];
    try {
      const { default: readXlsxFile } = await import('read-excel-file/browser');
      sheets = await readXlsxFile(file);
    } catch (err) {
      if (err instanceof SheetReadError) throw err;
      throw new SheetReadError('unreadable', err instanceof Error ? err.message : undefined);
    }

    if (!sheets || sheets.length === 0) {
      throw new SheetReadError('empty');
    }

    const chosen =
      sheets.find((s) => s.sheet.trim().toLowerCase() === 'transactions') ?? sheets[0]!;
    const grid = trimTrailingEmptyRows(
      chosen.data.map((row) => row.map((cell) => normalizeXlsxCell(cell))),
    );

    if (grid.length === 0) {
      throw new SheetReadError('empty');
    }

    return { grid, sheetName: chosen.sheet };
  }

  throw new SheetReadError('unreadable');
}

/**
 * Compute a deterministic SHA-256 hex digest of parsed import rows for resume / dedup.
 */
export async function rowsHash(rows: ImportRow[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(rows));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
