import { useState, type JSX, type RefObject } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { GEMINI_INSTRUCTION, TEMPLATE_HEADERS } from '@cc/core-capture';
import { useT } from '../../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Label } from '@cc/web-ui/components/ui/label';
import { Input } from '@cc/web-ui/components/ui/input';
import { todayLocal } from '@cc/web-util/localDate';

export interface ImportEntryProps {
  hasPreviousImports: boolean;
  readingFile: boolean;
  readError: string | null;
  instructionRef?: RefObject<HTMLPreElement | null>;
  onPickFile: () => void;
  onReadPaste: (text: string) => void;
  onCopyInstruction: (instruction: string) => void;
}

export function ImportEntry({
  hasPreviousImports,
  readingFile,
  readError,
  instructionRef,
  onPickFile,
  onReadPaste,
  onCopyInstruction,
}: ImportEntryProps): JSX.Element {
  const t = useT();
  const [pasteText, setPasteText] = useState('');
  const [end, setEnd] = useState(() => todayLocal());
  const [start, setStart] = useState(() => end.slice(0, 8) + '01');
  // Native date fields can accept years longer than the prompt's YYYY-MM-DD format.
  const validStart = start.length === 10;
  const validEnd = end.length === 10;
  const reversed = validStart && validEnd && start > end;
  const dateError = !validStart || !validEnd
    ? t('import.datesRequired')
    : reversed ? t('import.datesReversed') : null;
  const instruction = dateError
    ? null
    : GEMINI_INSTRUCTION.replaceAll('[START DATE]', start).replaceAll('[END DATE]', end);

  return (
    <div className="fsl-import-entry flex flex-col gap-5">
      {readError !== null && <InlineError error={ownError(readError)} />}

      {readingFile ? (
        <SkeletonList rows={3} />
      ) : (
        <section className="rounded-xl bg-card p-5 flex flex-col items-center text-center gap-3">
          <span
            aria-hidden="true"
            className="size-12 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center"
          >
            <FileSpreadsheet size={22} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="m-0 text-base font-semibold text-foreground">
              {t('import.fileCardHeading')}
            </h2>
            <p className="m-0 text-sm text-muted-foreground">
              {t('import.localOnlyNote')}
            </p>
          </div>
          <Button
            variant="primary"
            block
            data-testid="import-pick-file"
            onClick={onPickFile}
          >
            {t('import.pickFile')}
          </Button>
        </section>
      )}

      <div className="flex items-center gap-3 px-1" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-medium text-muted-foreground">{t('import.orDivider')}</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <section className="flex flex-col gap-2">
        <Label htmlFor="import-paste-input" className="sr-only">
          {t('import.pasteLabel')}
        </Label>
        <textarea
          id="import-paste-input"
          data-testid="import-paste"
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={t('import.pastePlaceholder')}
          rows={4}
          className="w-full min-h-24 rounded-xl border border-input bg-card px-3 py-3 text-base text-foreground placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
        />
        <Button
          variant="secondary"
          block
          data-testid="import-read-paste"
          disabled={readingFile || pasteText.trim().length === 0}
          onClick={() => onReadPaste(pasteText)}
        >
          {t('import.readPaste')}
        </Button>
      </section>

      <details
        open={!hasPreviousImports}
        className="group fsl-import-gemini flex flex-col gap-2"
      >
        <summary className="min-h-11 px-1 flex items-center justify-between gap-2 text-sm font-semibold text-muted-foreground cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
          <span>{t('import.geminiFold')}</span>
          <Icon
            name="chevronRight"
            size={16}
            className="text-muted-foreground transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none shrink-0"
          />
        </summary>
        <div className="rounded-xl bg-card p-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">
              {t('import.templateColumnsLabel')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_HEADERS.map((col) => (
                <code
                  key={col}
                  className="rounded-md bg-muted px-2 py-0.5 text-xs text-foreground"
                >
                  {col}
                </code>
              ))}
            </div>
          </div>
          <p className="m-0 text-xs text-muted-foreground leading-relaxed">
            {t('import.geminiSteps')}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1">
              <Label htmlFor="import-start">{t('import.startDate')}</Label>
              <Input
                id="import-start"
                type="date"
                required
                value={start}
                aria-invalid={!validStart || reversed}
                aria-describedby={dateError ? 'import-date-error' : undefined}
                onChange={(event) => setStart(event.target.value)}
              />
            </div>
            <div className="grid min-w-0 gap-1">
              <Label htmlFor="import-end">{t('import.endDate')}</Label>
              <Input
                id="import-end"
                type="date"
                required
                value={end}
                aria-invalid={!validEnd || reversed}
                aria-describedby={dateError ? 'import-date-error' : undefined}
                onChange={(event) => setEnd(event.target.value)}
              />
            </div>
          </div>
          {dateError ? (
            <div id="import-date-error">
              <InlineError error={ownError(dateError)} />
            </div>
          ) : (
            <pre
              ref={instructionRef}
              data-testid="import-gemini-instruction"
              className="m-0 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs text-foreground font-sans leading-relaxed"
            >
              {instruction}
            </pre>
          )}
          <Button
            variant="secondary"
            block
            data-testid="import-copy-instruction"
            disabled={!instruction}
            onClick={() => {
              if (instruction) onCopyInstruction(instruction);
            }}
          >
            <Icon name="copy" size={16} />
            <span>{t('import.copyInstruction')}</span>
          </Button>
        </div>
      </details>
    </div>
  );
}
