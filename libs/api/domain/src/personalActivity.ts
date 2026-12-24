import { type EntryChange, type EntrySnapshot, formatMoneyCode } from '@cc/core';

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function entryChanges(before: EntrySnapshot, after: EntrySnapshot): EntryChange[] {
  const changes: EntryChange[] = [];

  if (before.amount !== after.amount || before.currency !== after.currency) {
    changes.push({
      field: 'amount',
      from: formatMoneyCode(before.amount, before.currency),
      to: formatMoneyCode(after.amount, after.currency),
    });
  }
  if (before.walletName !== after.walletName) {
    changes.push({
      field: 'wallet',
      from: before.walletName,
      to: after.walletName,
    });
  }
  if (before.counterpartWalletName !== after.counterpartWalletName) {
    changes.push({
      field: 'counterpartWallet',
      from: before.counterpartWalletName,
      to: after.counterpartWalletName,
    });
  }
  if (before.categoryName !== after.categoryName) {
    changes.push({
      field: 'category',
      from: before.categoryName,
      to: after.categoryName,
    });
  }
  if (before.date !== after.date) {
    changes.push({
      field: 'date',
      from: before.date,
      to: after.date,
    });
  }
  if (before.time !== after.time) {
    changes.push({
      field: 'time',
      from: before.time,
      to: after.time,
    });
  }
  if (before.note !== after.note) {
    changes.push({
      field: 'note',
      from: before.note,
      to: after.note,
    });
  }
  if (before.type !== after.type) {
    changes.push({
      field: 'type',
      from: before.type,
      to: after.type,
    });
  }

  const beforeTags = [...before.tags].sort();
  const afterTags = [...after.tags].sort();
  if (!sameStringList(beforeTags, afterTags)) {
    changes.push({
      field: 'tags',
      from: beforeTags.length > 0 ? beforeTags.join(', ') : null,
      to: afterTags.length > 0 ? afterTags.join(', ') : null,
    });
  }

  if (before.quantity !== after.quantity) {
    changes.push({
      field: 'quantity',
      from: before.quantity === null ? null : String(before.quantity),
      to: after.quantity === null ? null : String(after.quantity),
    });
  }

  return changes;
}
