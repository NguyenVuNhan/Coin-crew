import type { AssetView, CategoryView, InboxItemView, RecurringRuleView, WalletDetailView } from '@cc/core';
import type { IconName } from '@cc/web-ui/components/icons';
import type { TranslateFn } from '@cc/web-shared/lib/scheduleWords';
import { draftTitle, ruleSuggestionTitle } from '@cc/web-shared/components/PlannedItemCard';

const REVIEW_KINDS = new Set(['recurring_checkin', 'rule_suggestion', 'alloc_suggestion', 'alloc_transfer']);

export function needsPlannedReview(item: InboxItemView): boolean {
  return REVIEW_KINDS.has(item.kind);
}

export function plannedReviewHeading(
  item: InboxItemView,
  { rule, categoriesById, assetsById, walletsById }: {
    rule?: RecurringRuleView;
    categoriesById: Map<string, CategoryView>;
    assetsById: Map<string, AssetView>;
    walletsById?: Map<string, WalletDetailView>;
  },
  t: TranslateFn,
): { title: string; icon: IconName } | null {
  switch (item.kind) {
    case 'recurring_checkin': {
      const draft = rule?.draft ?? item.draft;
      const title = draft
        ? t('recurring.checkinTitle', { name: draftTitle(draft, categoriesById, assetsById, t) })
        : t('inbox.recurringCheckin');
      return { title, icon: 'repeat' };
    }
    case 'rule_suggestion':
      return { title: ruleSuggestionTitle(item, categoriesById, assetsById, t), icon: 'lightbulb' };
    case 'alloc_suggestion':
      return { title: t('alloc.plannedSuggestionTitle'), icon: 'wallet' };
    case 'alloc_transfer': {
      const toWalletId = item.draft?.toWalletId;
      const wallet = toWalletId ? walletsById?.get(toWalletId)?.name : undefined;
      const title = wallet ? t('inbox.allocTransferTo', { wallet }) : t('inbox.allocTransfer');
      return { title, icon: 'swap' };
    }
    default:
      return null;
  }
}
