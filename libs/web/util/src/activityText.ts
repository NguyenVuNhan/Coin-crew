import {
  formatMoneyCode,
  formatVnd,
  isForeignCurrencyCode,
  type ActivityItem,
  type BatchSnapshot,
  type BookActivityItem,
  type EntryChangeField,
  type EntrySnapshot,
  type TripView,
} from '@cc/core';
import type { MessageKey } from '@cc/web-i18n/en';
import { t as translate } from '@cc/web-i18n';
import { formatDay } from './time';
import { nameOf } from './tripText';

type T = typeof translate;

const NAME_LINE = {
  name_added: 'activity.nameAdded',
  name_approved: 'activity.nameApproved',
  person_removed: 'activity.personRemoved',
  person_restored: 'activity.personRestored',
} as const satisfies Record<string, MessageKey>;

const INCOME_LINE = {
  income_disabled: 'activity.incomeDisabled',
  income_enabled: 'activity.incomeEnabled',
  income_rolled_back: 'activity.incomeRolledBack',
} as const satisfies Record<string, MessageKey>;

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const money = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? formatVnd(v) : null);

/**
 * What an activity item says, using its `details` when they hold what the sentence needs
 * ("Chi added Bánh tráng nướng · 180.000₫"), and the generic wording ("Chi added an expense") when they do not.
 */
export function activityLine(
  item: ActivityItem,
  view: TripView | undefined,
  t: T,
  names?: Record<string, string>,
): string {
  const actor = item.actorName ?? t('activity.someone');
  const d = item.details;

  const specific = (): string | null => {
    switch (item.action) {
      case 'expense_added':
      case 'expense_edited': {
        const description = text(d.description);
        const vnd = money(d.amount);
        if (!description || !vnd) return null;
        const amount =
          isForeignCurrencyCode(d.fxCurrency) && typeof d.fxAmount === 'number' && Number.isSafeInteger(d.fxAmount) && d.fxAmount > 0
            ? `${formatMoneyCode(d.fxAmount, d.fxCurrency)} (≈ ${vnd})`
            : vnd;
        if (item.action === 'expense_added' && d.paidFromFund === true) return t('activity.fundExpenseAdded', { actor, description, amount });
        return t(item.action === 'expense_added' ? 'activity.expenseAdded' : 'activity.expenseEdited', { actor, description, amount });
      }
      case 'expense_approved':
      case 'expense_rejected': {
        const description = text(d.description);
        if (!description) return null;
        return t(item.action === 'expense_approved' ? 'activity.expenseApproved' : 'activity.expenseRejected', { actor, description });
      }
      case 'payment_recorded': {
        const fromId = text(d.fromId);
        const toId = text(d.toId);
        const amount = money(d.amount);
        if (!fromId || !toId || !amount) return null;
        if (view) {
          const known = (id: string) => view.people.some((p) => p.id === id);
          if (!known(fromId) || !known(toId)) return null;
          return t('activity.paymentRecorded', { from: nameOf(view, fromId), to: nameOf(view, toId), amount });
        }
        if (names) {
          const from = names[fromId];
          const to = names[toId];
          if (!from || !to) return null;
          return t('activity.paymentRecorded', { from, to, amount });
        }
        return null;
      }
      case 'payment_confirmed': {
        const amount = money(d.amount);
        return amount ? t('activity.paymentConfirmed', { actor, amount }) : null;
      }
      case 'payment_arrived': {
        const amount = money(d.amount);
        return amount ? t('activity.paymentArrived', { actor, amount }) : null;
      }
      case 'name_added':
      case 'name_approved':
      case 'person_removed':
      case 'person_restored': {
        const name = text(d.name);
        if (!name) return null;
        return t(NAME_LINE[item.action], { actor, name });
      }
      case 'bank_set':
      case 'bank_removed': {
        const participantId = text(d.participantId);
        if (!participantId) return null;
        if (view) {
          if (!view.people.some((p) => p.id === participantId)) return null;
          return t(item.action === 'bank_set' ? 'activity.bankSet' : 'activity.bankRemoved', { actor, name: nameOf(view, participantId) });
        }
        if (names) {
          const name = names[participantId];
          if (!name) return null;
          return t(item.action === 'bank_set' ? 'activity.bankSet' : 'activity.bankRemoved', { actor, name });
        }
        return null;
      }
      case 'name_merged': {
        const from = text(d.fromName);
        const into = text(d.intoName);
        return from && into ? t('activity.nameMerged', { actor, from, into }) : null;
      }
      case 'admin_promoted': {
        const name = text(d.name);
        if (!name) return null;
        return t('activity.adminPromoted', { actor, name });
      }
      case 'admin_demoted': {
        const name = text(d.name);
        if (!name) return null;
        return t('activity.adminDemoted', { actor, name });
      }
      case 'expense_rolled_back': {
        const description = text(d.description);
        if (!description) return null;
        return t('activity.expenseRolledBack', { actor, description });
      }
      case 'income_added':
      case 'income_edited': {
        const description = text(d.description);
        const amount = money(d.amount);
        if (!description || !amount) return null;
        return t(item.action === 'income_added' ? 'activity.incomeAdded' : 'activity.incomeEdited', { actor, description, amount });
      }
      case 'income_disabled':
      case 'income_enabled':
      case 'income_rolled_back': {
        const description = text(d.description);
        if (!description) return null;
        return t(INCOME_LINE[item.action], { actor, description });
      }
      case 'ratings_changed': {
        if (typeof d.ratingsEnabled !== 'boolean') return null;
        return t(d.ratingsEnabled ? 'activity.ratingsEnabled' : 'activity.ratingsDisabled', { actor });
      }
      case 'multi_currency_changed': {
        if (typeof d.multiCurrency !== 'boolean') return null;
        return t(d.multiCurrency ? 'activity.multiCurrencyEnabled' : 'activity.multiCurrencyDisabled', { actor });
      }
      case 'group_renamed': {
        if (typeof d.from !== 'string' || typeof d.to !== 'string') return null;
        return t('activity.groupRenamed', { actor, from: d.from, to: d.to });
      }
      default:
        return null;
    }
  };

  return specific() ?? t('activity.line', { actor, action: t(`activity.action.${item.action}` as MessageKey) });
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymdOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** "21:40" in the viewer's time zone, for an ISO timestamp. */
export function timeOf(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Items under "Today", "Yesterday" or their date (in the current language), one group per calendar day in the
 * viewer's time zone. Groups and the items in them keep the order they come in (newest first from the server).
 */
export function groupByDay<T extends { createdAt: string } = ActivityItem>(items: T[], now: Date): { label: string; items: T[] }[] {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const todayKey = ymdOf(now);
  const yesterdayKey = ymdOf(yesterday);

  const days = new Map<string, T[]>();
  for (const item of items) {
    const key = ymdOf(new Date(item.createdAt));
    const group = days.get(key);
    if (group) group.push(item);
    else days.set(key, [item]);
  }

  return [...days].map(([key, dayItems]) => ({
    label: key === todayKey ? translate('activity.today') : key === yesterdayKey ? translate('activity.yesterday') : formatDay(key),
    items: dayItems,
  }));
}

const CHANGE_FIELD_KEY = {
  amount: 'activity.book.field.amount',
  wallet: 'activity.book.field.wallet',
  counterpartWallet: 'activity.book.field.counterpartWallet',
  cashWallet: 'activity.book.field.cashWallet',
  category: 'activity.book.field.category',
  date: 'activity.book.field.date',
  time: 'activity.book.field.time',
  note: 'activity.book.field.note',
  type: 'activity.book.field.type',
  tags: 'activity.book.field.tags',
  quantity: 'activity.book.field.quantity',
} as const satisfies Record<EntryChangeField, MessageKey>;

function entryTypeLabel(type: string | null, t: T): string {
  switch (type) {
    case 'expense':
      return t('addMenu.expense');
    case 'income':
      return t('addMenu.income');
    case 'transfer_out':
    case 'transfer_in':
    case 'transfer':
      return t('addMenu.transfer');
    case 'buy':
      return t('import.buyLabel');
    case 'sell':
      return t('import.sellLabel');
    default:
      return t('addMenu.expense');
  }
}

function entryName(entry: EntrySnapshot | undefined, t: T): string {
  return text(entry?.note) ?? text(entry?.categoryName) ?? entryTypeLabel(entry?.type ?? null, t);
}

function formatBatchTotals(totals: BatchSnapshot['totals']): string {
  return totals.map((total) => formatMoneyCode(total.amount, total.currency)).join(' + ');
}

function shortDayMonth(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number);
  if (!m || !d) return ymd;
  return `${d}/${m}`;
}

function formatEntryAmount(entry: EntrySnapshot): string {
  const formatted = formatMoneyCode(entry.amount, entry.currency);
  return entry.type === 'income' || entry.type === 'transfer_in' ? `+${formatted}` : formatted;
}

/** Main sentence for a Book activity row ("Bạn đã thêm Cà phê · 55.000₫"). */
export function bookActivityLine(item: BookActivityItem, t: T): string {
  const entry = item.details.entry;
  const batch = item.details.batch;
  const name = entryName(entry, t);
  const amount = entry ? formatEntryAmount(entry) : '';
  const count = batch?.count ?? 0;
  const total = batch ? formatBatchTotals(batch.totals) : '';

  switch (item.action) {
    case 'entry_added':
      return t('activity.book.added', { name, amount });
    case 'entry_edited':
      return t('activity.book.edited', { name, amount });
    case 'entry_deleted':
      return batch && !entry
        ? t('activity.book.deletedMany', { count, total })
        : t('activity.book.deleted', { name, amount });
    case 'entry_restored':
      return t('activity.book.restored', { name });
    case 'batch_added':
      return item.origin === 'import'
        ? t('activity.book.imported', { count, total })
        : t('activity.book.batchAdded', { count, total });
    case 'batch_undone':
      return t('activity.book.undone', { count });
    case 'entry_auto_added':
      return t('activity.book.auto', { name, amount });
  }
}

/** Field-by-field change lines shown under an `entry_edited` row. */
export function bookChangeLines(
  item: BookActivityItem,
  t: T,
): { label: string; from: string | null; to: string | null }[] {
  return (item.details.changes ?? []).map((change) => ({
    label: t(CHANGE_FIELD_KEY[change.field]),
    from: change.field === 'type' && change.from !== null ? entryTypeLabel(change.from, t) : change.from,
    to: change.field === 'type' && change.to !== null ? entryTypeLabel(change.to, t) : change.to,
  }));
}

/** Meta line for a Book row: "Sổ chi tiêu · Ví · HH:mm", plus "ngày d/M" when entry.date differs from the action's local day. */
export function bookActivityMeta(item: BookActivityItem, t: T, today: string): string {
  void today;
  const parts: string[] = [t('activity.book.book')];
  const entry = item.details.entry;
  const batch = item.details.batch;

  if (entry) {
    const wallet = text(entry.walletName);
    const counterpart = text(entry.counterpartWalletName);
    if (wallet && counterpart) parts.push(`${wallet} → ${counterpart}`);
    else if (wallet) parts.push(wallet);
    else if (counterpart) parts.push(counterpart);
  } else if (batch) {
    const label = text(batch.label);
    if (label) parts.push(label);
  }

  parts.push(timeOf(item.createdAt));

  if (entry?.date && entry.date !== ymdOf(new Date(item.createdAt))) {
    parts.push(t('activity.book.entryDate', { date: shortDayMonth(entry.date) }));
  }

  return parts.join(' · ');
}
