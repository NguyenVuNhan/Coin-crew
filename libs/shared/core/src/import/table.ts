/**
 * Parse CSV or TSV text into a 2D string grid.
 * Uses tab as delimiter if the first line contains a tab, otherwise comma.
 * Handles RFC-4180 quotes, CRLF/CR/LF line endings, leading UTF-8 BOM, and drops trailing empty lines.
 */
export function parseDelimited(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (cleaned.length === 0) return [];

  const firstNewline = cleaned.indexOf('\n');
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delimiter = firstLine.includes('\t') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      i++;
      continue;
    }

    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      i++;
      continue;
    }

    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
      continue;
    }

    cell += ch;
    i++;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  while (rows.length > 0 && rows[rows.length - 1]!.every((c) => c.trim() === '')) {
    rows.pop();
  }

  return rows;
}
