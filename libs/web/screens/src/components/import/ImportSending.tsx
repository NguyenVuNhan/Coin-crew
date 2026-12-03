import type { JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { formatImportCount } from '../../lib/importFormat';

export interface ImportSendingProps {
  sent: number;
  total: number;
  error: unknown;
  onRetry: () => void;
  onBack: () => void;
}

export function ImportSending({
  sent,
  total,
  error,
  onRetry,
  onBack,
}: ImportSendingProps): JSX.Element {
  const t = useT();
  const pct = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
  const sentFmt = formatImportCount(sent);
  const totalFmt = formatImportCount(total);

  return (
    <div className="fsl-import-sending flex flex-col gap-4">
      <div className="rounded-xl bg-card p-5 flex flex-col gap-3">
        <div
          data-testid="import-progress"
          aria-live="polite"
          className="text-lg font-semibold text-foreground tabular-nums"
        >
          {t('import.sendingProgress', { sent: sentFmt, total: totalFmt })}
        </div>
        <div
          role="progressbar"
          aria-label={t('import.sendingProgressLabel')}
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${sentFmt} / ${totalFmt}`}
          className="h-2 w-full rounded-full bg-muted overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-primary transition-all duration-150 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="m-0 text-sm text-muted-foreground">{t('import.sendingNote')}</p>
      </div>

      {error !== null && (
        <div className="flex flex-col gap-2">
          <InlineError error={error} onRetry={onRetry} />
          <Button variant="secondary" block onClick={onBack}>
            {t('common.back')}
          </Button>
        </div>
      )}
    </div>
  );
}
