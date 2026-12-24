import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useT } from '@cc/web-i18n';
import { useRenameGroup } from '@cc/web-data-access/groupName';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';

const MAX_NAME = 60;
/** The counter appears only near the limit, where it helps. */
const COUNTER_FROM = 50;

/** Some keyboards type Vietnamese marks as separate characters; compose them so counts and comparisons agree with the server. */
const clean = (name: string) => name.normalize('NFC').trim();

export interface RenameGroupSheetProps {
  open: boolean;
  onClose: () => void;
  tripId: string;
  currentName: string;
}

/** One field and Save. Save waits for a real change: an empty or unchanged name has nothing to save. */
export function RenameGroupSheet({ open, onClose, tripId, currentName }: RenameGroupSheetProps) {
  const t = useT();
  const fieldId = useId();
  const errorId = useId();
  const counterId = useId();
  // Select the whole name once, when the sheet opens; a later tap places the cursor to fix one letter.
  const selectOnFocus = useRef(true);
  const rename = useRenameGroup(tripId);
  const [draft, setDraft] = useState(currentName);

  // Each opening starts from the saved name, without the last attempt's error.
  useEffect(() => {
    if (!open) return;
    setDraft(currentName);
    selectOnFocus.current = true;
    rename.reset();
  }, [open]);

  const trimmed = clean(draft);
  const canSave = trimmed.length > 0 && trimmed !== clean(currentName) && !rename.isPending;
  const length = draft.normalize('NFC').length;
  const showCounter = length >= COUNTER_FROM;
  const describedBy = [rename.error ? errorId : null, showCounter ? counterId : null].filter(Boolean).join(' ') || undefined;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    rename.mutate(trimmed, { onSuccess: onClose });
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('settings.groupName')} autoFocusField>
      <form className={cn('fsl-rename-group flex flex-col gap-3 py-2')} onSubmit={handleSubmit} noValidate>
        <Label htmlFor={fieldId} className="sr-only">
          {t('settings.groupName')}
        </Label>
        <Input
          id={fieldId}
          type="text"
          className="fsl-input h-11 text-base"
          data-testid="group-name-input"
          maxLength={MAX_NAME}
          autoComplete="off"
          enterKeyHint="done"
          aria-invalid={rename.error ? true : undefined}
          aria-describedby={describedBy}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => {
            if (!selectOnFocus.current) return;
            selectOnFocus.current = false;
            e.currentTarget.select();
          }}
        />
        {showCounter && (
          <p id={counterId} className="fsl-rename-group__count m-0 -mt-1 text-right text-sm text-muted-foreground tabular-nums">
            {t('settings.groupNameCount', { count: length, max: MAX_NAME })}
          </p>
        )}
        {rename.error && (
          <div id={errorId}>
            <InlineError error={rename.error} />
          </div>
        )}
        <Button type="submit" variant="primary" block disabled={!canSave} loading={rename.isPending}>
          {t('settings.groupNameSave')}
        </Button>
      </form>
    </Sheet>
  );
}
