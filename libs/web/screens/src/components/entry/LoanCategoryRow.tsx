import type { JSX } from 'react';
import type { CategoryView } from '@cc/core';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { Icon } from '@cc/web-ui/components/icons';
import { useT } from '../../copy';
import type { FormEntryType } from '../../lib/entryDefaults';

export interface LoanCategoryRowProps {
  autoLoanCategory: CategoryView | null;
  entryType: FormEntryType;
}

/** The category a loan sets by itself, shown but not editable. */
export function LoanCategoryRow({ autoLoanCategory, entryType }: LoanCategoryRowProps): JSX.Element {
  const t = useT();
  return (
    <div
      data-testid="entry-loan-category-row"
      className="px-4 py-3 min-h-11 flex flex-col gap-1"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground shrink-0">
          {t('personalEntry.categoryLine')}
        </span>
        <span className="inline-flex items-center gap-1.5 text-base font-medium text-foreground min-w-0">
          <Icon
            name={categoryIconName(autoLoanCategory?.icon, entryType)}
            size={18}
            className="text-muted-foreground shrink-0"
          />
          <span className="truncate">
            {autoLoanCategory
              ? categoryLabel(autoLoanCategory, t)
              : t(entryType === 'income' ? 'category.borrow' : 'category.lend')}
          </span>
        </span>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        {t('entry.loanCategoryNote')}
      </p>
    </div>
  );
}
