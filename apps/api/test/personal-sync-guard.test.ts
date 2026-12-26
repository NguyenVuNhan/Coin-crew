/// <reference types="vite/client" />
import { describe, it, expect } from 'vitest';

const files = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export const ALLOWED: Record<string, string> = {
  '../src/participants/remove.ts':
    'Builds BatchItem queries only; all callers commit them via commitTripWrite.',
  '../src/auth/mergeUsers.ts':
    "Account merge folds ledgers in one batch that also bumps both users' personal epoch, so their saved copies download again.",
  '../src/trips/purge.ts':
    'Pending-delete trips are already excluded from computeGroupsKey/loadGroupRows via isNull(trips.deleteAfter), and Guard 1 rolls back the batch if deleteAfter was concurrently cleared.',
};

describe('personal sync write guards', () => {
  it('every ALLOWED key exists in source files', () => {
    for (const key of Object.keys(ALLOWED)) {
      expect(files, `stale ALLOWED entry: ${key}`).toHaveProperty(key);
    }
  });

  it('personalTransactions writes use commitPersonalWrite', () => {
    const pattern = /(insert|update|delete)\(personalTransactions\b/;
    const offenders = Object.entries(files)
      .filter(([path, text]) => {
        if (!pattern.test(text)) return false;
        if (path === '../src/personal/entries.ts') {
          // Entry writes use both receipt-backed and ordinary personal batches.
          return !/await commitEntryResult\(/.test(text) || /\bdb\.batch\(/.test(text);
        }
        return !text.includes('commitPersonalWrite');
      })
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });

  it('entry receipts and ordinary guarded writes both reach the personal version bump', () => {
    const entry = files['../src/personal/entryReceipt.ts'];
    const reservations = files['../src/personal/reservations.ts'];
    const guards = files['../src/personal/writeGuards.ts'];
    expect(entry).toMatch(/await commitWithWriteReceipt\(/);
    expect(entry).toMatch(/await commitGuardedWrite\(/);
    expect(guards).toMatch(/function commitWithWriteReceipt[\s\S]*?await commitGuardedWrite\(/);
    expect(guards).toMatch(/function commitGuardedWrite[\s\S]*?await commitPersonalWrite\(/);
    for (const source of [entry, reservations, guards]) expect(source).not.toMatch(/\bdb\.batch\(\s*\[\s*db\.(insert|update|delete)\(/);
  });

  it('transactions and transactionShares writes use commitTripWrite or guardedTripWrite', () => {
    const pattern = /(insert|update)\(transactions\)|(insert|update|delete)\(transactionShares\)/;
    const offenders = Object.entries(files)
      .filter(
        ([path, text]) =>
          !(path in ALLOWED) &&
          pattern.test(text) &&
          !text.includes('commitTripWrite') &&
          !text.includes('guardedTripWrite'),
      )
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });
});
