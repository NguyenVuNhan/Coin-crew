import type { Dispatch, JSX, SetStateAction } from 'react';
import type { NoteSuggestion } from '@cc/core';
import { NoteCombobox } from '@cc/web-shared/components/NoteCombobox';
import { Pill } from '@cc/web-ui/components/Pill';
import type { IconName } from '@cc/web-ui/components/icons';
import { Label } from '@cc/web-ui/components/ui/label';
import { useT } from '../../copy';

export interface EntryNoteFieldProps {
  isActiveSplit: boolean;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  noteSuggestions: NoteSuggestion[];
  noteSuggestionsHeading: string;
  noteCategoryInfo: (cid: string | null) => { icon: IconName; label: string } | null;
  handlePickNoteSuggestion: (suggestion: NoteSuggestion) => void;
}

/** The note, with suggestions from earlier entries. */
export function EntryNoteField({
  isActiveSplit,
  note,
  setNote,
  noteSuggestions,
  noteSuggestionsHeading,
  noteCategoryInfo,
  handlePickNoteSuggestion,
}: EntryNoteFieldProps): JSX.Element {
  const t = useT();
  return (
    <div className="w-full min-h-11 px-4 flex items-center gap-2">
      <Label
        htmlFor="entry-note-input"
        className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer flex items-center gap-1.5"
      >
        <span>{isActiveSplit ? t('entry.whatFor') : t('personalEntry.note')}</span>
      </Label>
      {/* aria-required already says it to screen readers; keep the label's name short. */}
      {isActiveSplit && note.trim() === '' && (
        <span aria-hidden="true" className="shrink-0">
          <Pill tone="warning">{t('entry.required')}</Pill>
        </span>
      )}
      <NoteCombobox
        id="entry-note-input"
        value={note}
        onChange={setNote}
        placeholder={
          isActiveSplit
            ? t('entry.noteRequiredPlaceholder')
            : t('personalEntry.notePlaceholder')
        }
        suggestions={noteSuggestions}
        heading={noteSuggestionsHeading}
        categoryInfo={noteCategoryInfo}
        onPick={handlePickNoteSuggestion}
        required={isActiveSplit}
        describedBy={
          isActiveSplit && note.trim().length === 0
            ? 'entry-note-required-hint'
            : undefined
        }
        maxLength={200}
      />
    </div>
  );
}
