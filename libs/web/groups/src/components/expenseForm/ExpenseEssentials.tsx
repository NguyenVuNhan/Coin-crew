import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import type { NoteSuggestion } from '@cc/core';
import { EntryDateRow } from '@cc/web-shared/components/EntryDateRow';
import { NoteCombobox } from '@cc/web-shared/components/NoteCombobox';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { Pill } from '@cc/web-ui/components/Pill';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Label } from '@cc/web-ui/components/ui/label';
import { useT } from '../../copy';

export interface ExpenseEssentialsProps {
  description: string;
  titleInputRef: RefObject<HTMLInputElement | null>;
  setDescription: Dispatch<SetStateAction<string>>;
  titleError: string | null;
  setTitleError: Dispatch<SetStateAction<string | null>>;
  noteSuggestions: NoteSuggestion[];
  noteSuggestionsHeading: string;
  noteCategoryInfo: (id: string | null) => { icon: IconName; label: string } | null;
  handlePickNoteSuggestion: (suggestion: NoteSuggestion) => void;
  setCategorySheetOpen: Dispatch<SetStateAction<boolean>>;
  categoryFromNote: boolean;
  categoryIcon: string;
  categoryLabel: string;
  spentOn: string;
  setSpentOn: Dispatch<SetStateAction<string>>;
}

/** What it was for, its category and the day. */
export function ExpenseEssentials({
  description,
  titleInputRef,
  setDescription,
  titleError,
  setTitleError,
  noteSuggestions,
  noteSuggestionsHeading,
  noteCategoryInfo,
  handlePickNoteSuggestion,
  setCategorySheetOpen,
  categoryFromNote,
  categoryIcon,
  categoryLabel,
  spentOn,
  setSpentOn,
}: ExpenseEssentialsProps): JSX.Element {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <div
        data-testid="group-essentials"
        className="rounded-xl bg-card divide-y divide-border"
      >
        <div className="min-h-11 px-4 flex items-center gap-2">
          <Label
            htmlFor="expense-what-for"
            className="text-sm font-medium text-muted-foreground shrink-0"
          >
            {t('entry.whatFor')}
          </Label>
          {description.trim() === '' && (
            <span aria-hidden="true" className="shrink-0">
              <Pill tone="warning">{t('entry.required')}</Pill>
            </span>
          )}
          <NoteCombobox
            id="expense-what-for"
            inputRef={titleInputRef}
            testId="shared-title-input"
            value={description}
            onChange={(v) => {
              setDescription(v);
              if (titleError) setTitleError(null);
            }}
            placeholder={t('entry.noteRequiredPlaceholder')}
            suggestions={noteSuggestions}
            heading={noteSuggestionsHeading}
            categoryInfo={noteCategoryInfo}
            onPick={handlePickNoteSuggestion}
            required
            describedBy={titleError ? 'expense-what-for-error' : undefined}
            invalid={Boolean(titleError)}
            maxLength={80}
            className="fsl-input truncate"
          />
        </div>

        <button
          type="button"
          data-testid="group-category-row"
          onClick={() => setCategorySheetOpen(true)}
          className="w-full min-h-11 px-4 flex items-center gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="text-sm font-medium text-muted-foreground flex-1">
            {t('personalEntry.categoryLine')}
          </span>
          {categoryFromNote && (
            <span
              data-testid="group-category-from-note"
              className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
            >
              {t('entry.categoryFromNote')}
            </span>
          )}
          <span className="flex items-center gap-1.5 min-w-0">
            <Icon
              name={categoryIconName(categoryIcon, 'expense')}
              size={18}
              className="text-muted-foreground shrink-0"
            />
            <span className="text-base font-medium text-foreground truncate">
              {categoryLabel}
            </span>
            <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
          </span>
        </button>

        <EntryDateRow
          date={spentOn}
          time={null}
          onChange={(next) => setSpentOn(next.date)}
          showTime={false}
        />
      </div>
      {titleError && (
        <p id="expense-what-for-error" role="alert" className="fsl-field-error text-sm text-danger m-0 px-1">
          {titleError}
        </p>
      )}
    </div>
  );
}
