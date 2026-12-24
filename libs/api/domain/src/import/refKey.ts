import { foldVi, nameKey } from '@cc/core-capture';
import { type ImportRow } from '@cc/core';

/**
 * Compute the exact-repeat reference key or deterministic hash seed for an imported row.
 * Scientific-notation references mangled by Excel fall back to the hash seed to avoid collisions.
 */
export function importRefSeed(row: ImportRow): { refKey: string } | { hashSeed: string } {
  const hasUsableRef =
    row.reference !== null &&
    row.reference.trim() !== '' &&
    !row.warnings.includes('reference_mangled');

  if (hasUsableRef) {
    return {
      refKey: `sheet:${nameKey(row.wallet ?? '')}:${row.reference!.trim()}`,
    };
  }

  const hashSeed = [
    row.date,
    row.time ?? '',
    row.type,
    row.amount,
    row.currency,
    nameKey(row.wallet ?? ''),
    foldVi(row.description ?? '').toLowerCase(),
  ].join('\n');

  return { hashSeed };
}
