import type { CaptureRead } from '../api-types';

export type { CaptureRead };

/**
 * Compare a parsed read snapshot against the final confirmed fields.
 * A field counts as corrected only when `read[f] !== null` and it differs from `final[f]`.
 * Merchant is compared after trim and case-fold; `occurredAt` by its first 10 chars (YYYY-MM-DD).
 */
export function correctedFields(
  read: CaptureRead,
  final: CaptureRead,
): Array<keyof CaptureRead> {
  const changed: Array<keyof CaptureRead> = [];

  if (read.amount !== null && read.amount !== final.amount) {
    changed.push('amount');
  }

  if (read.direction !== null && read.direction !== final.direction) {
    changed.push('direction');
  }

  if (read.merchant !== null) {
    const a = read.merchant.trim().toLowerCase();
    const b = final.merchant !== null ? final.merchant.trim().toLowerCase() : null;
    if (b === null || a !== b) {
      changed.push('merchant');
    }
  }

  if (read.occurredAt !== null) {
    const a = read.occurredAt.slice(0, 10);
    const b = final.occurredAt !== null ? final.occurredAt.slice(0, 10) : null;
    if (b === null || a !== b) {
      changed.push('occurredAt');
    }
  }

  return changed;
}
