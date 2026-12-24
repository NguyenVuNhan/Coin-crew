import type { JSX } from 'react';
import { Button } from '@cc/web-ui/components/Button';
import { useT } from '../../copy';

export interface EntryDraftBannerProps {
  draftPreview: string;
  handleContinueDraft: () => void;
  handleDiscardDraft: () => void;
}

/** An unfinished entry from earlier: carry on with it or drop it. */
export function EntryDraftBanner({
  draftPreview,
  handleContinueDraft,
  handleDiscardDraft,
}: EntryDraftBannerProps): JSX.Element {
  const t = useT();
  return (
    <div
      data-testid="entry-draft-banner"
      className="rounded-xl bg-card border border-border px-4 py-3 flex flex-col gap-2.5"
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        <p className="m-0 text-sm font-medium text-foreground">
          {t('personalEntry.draftBannerTitle')}
        </p>
        {draftPreview && (
          <p
            data-testid="entry-draft-preview"
            className="m-0 text-sm text-muted-foreground tabular-nums truncate"
          >
            {draftPreview}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid="entry-draft-continue"
          className="min-h-11"
          onClick={handleContinueDraft}
        >
          {t('personalEntry.draftContinue')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          data-testid="entry-draft-discard"
          className="min-h-11"
          onClick={handleDiscardDraft}
        >
          {t('personalEntry.draftStartOver')}
        </Button>
      </div>
    </div>
  );
}
