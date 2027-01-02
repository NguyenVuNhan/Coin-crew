import { formatMoney, type CategoryView } from '@cc/core';
import type { BankCandidate } from '@cc/core-capture';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import type { useT } from '../copy';

/**
 * A record without a note is sent titled with its category's stored name: shown in the app's language
 * instead, as the category itself is everywhere else.
 */
export function recordTitle(
  record: Pick<BankCandidate, 'title' | 'categoryId'>,
  categories: CategoryView[],
  t: Parameters<typeof categoryLabel>[1],
): string | null {
  const category = categories.find((c) => c.id === record.categoryId);
  return category && record.title === category.name ? categoryLabel(category, t) : record.title;
}

/** The group of a record, with the person's share of an expense. A payment has no share. */
export function groupWords({ kind, group }: Pick<BankCandidate, 'kind' | 'group'>, t: ReturnType<typeof useT>): string | null {
  if (!group) return null;
  return kind === 'group_payment'
    ? t('pictures.groupPayment', { group: group.name })
    : t('pictures.yourShare', { group: group.name, amount: formatMoney(group.share, 'VND') });
}
