import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import type { CategoryView } from '@cc/core';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { Icon } from '@cc/web-ui/components/icons';
import { useT } from '../../copy';
import type { FormEntryType } from '../../lib/entryDefaults';

export interface EntryCategoryRowProps {
  categoryRowRef: RefObject<HTMLButtonElement | null>;
  categorySheetOpen: boolean;
  setCategorySheetOpen: Dispatch<SetStateAction<boolean>>;
  isTradeMode: boolean;
  entryType: FormEntryType;
  selectedCategory: CategoryView | undefined;
  categoryFromNote: boolean;
  isCategoryGuessed: boolean;
}

/** The category of this entry; opens the category picker. */
export function EntryCategoryRow({
  categoryRowRef,
  categorySheetOpen,
  setCategorySheetOpen,
  isTradeMode,
  entryType,
  selectedCategory,
  categoryFromNote,
  isCategoryGuessed,
}: EntryCategoryRowProps): JSX.Element {
  const t = useT();
  return (
    <button
      type="button"
      ref={categoryRowRef}
      data-testid="entry-category-row"
      aria-haspopup="dialog"
      aria-expanded={categorySheetOpen}
      onClick={() => setCategorySheetOpen(true)}
      className="min-h-11 px-4 py-2 w-full flex items-center gap-3 text-left bg-transparent border-x-0 border-t-0 cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="text-sm font-medium text-muted-foreground flex-1">
        {t('personalEntry.categoryLine')}
      </span>
      <span className="inline-flex items-center gap-1.5 min-w-0">
        {isTradeMode ? (
          <>
            <Icon
              name="trending-up"
              size={18}
              className="text-muted-foreground shrink-0"
            />
            <span className="text-base font-medium text-foreground truncate">
              {entryType === 'expense'
                ? t('personalEntry.buyAsset')
                : t('personalEntry.sellAsset')}
            </span>
          </>
        ) : selectedCategory ? (
          <>
            <Icon
              name={categoryIconName(selectedCategory.icon, entryType)}
              size={18}
              className="text-muted-foreground shrink-0"
            />
            {categoryFromNote && (
              <span
                data-testid="entry-category-from-note"
                className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
              >
                {t('entry.categoryFromNote')}
              </span>
            )}
            {!categoryFromNote && isCategoryGuessed && (
              <span
                data-testid="entry-category-guess"
                className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
              >
                {t('entry.categoryGuessTag')}
              </span>
            )}
            <span className="text-base font-medium text-foreground truncate">
              {categoryLabel(selectedCategory, t)}
            </span>
          </>
        ) : (
          <span className="text-base font-medium text-warning truncate">
            {t('personalEntry.chooseCategory')}
          </span>
        )}
        <Icon
          name="chevronRight"
          size={18}
          className="text-muted-foreground shrink-0"
        />
      </span>
    </button>
  );
}
