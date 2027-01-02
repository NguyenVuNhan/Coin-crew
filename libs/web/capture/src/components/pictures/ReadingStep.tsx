import type { JSX } from 'react';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownLoadError } from '@cc/web-ui/components/InlineError';
import { Card, CardContent } from '@cc/web-ui/components/ui/card';
import { Progress } from '@cc/web-ui/components/ui/progress';
import { useT } from '../../copy';
import type { PictureImport } from '../../lib/pictureImport';

export function ReadingStep({ p }: { p: PictureImport }): JSX.Element {
  const t = useT();
  const { progress, download, support } = p;
  const downloading = download !== null && download.loaded < download.total;
  const value = downloading
    ? (download.loaded / download.total) * 100
    : p.sending || p.error === 'server'
      ? 100
      : (progress.done / Math.max(progress.total, 1)) * 100;

  return (
    <div className="flex flex-col gap-3" data-testid="pictures-reading">
      <Card size="sm" className="ring-0">
        <CardContent className="flex flex-col gap-3">
          {p.tooMany !== null && (
            <p className="m-0 text-sm text-muted-foreground">{t('pictures.tooMany', { count: p.tooMany })}</p>
          )}
          <p role="status" aria-live="polite" className="m-0 min-h-6 text-base font-semibold tabular-nums">
            {p.sending || p.error === 'server'
              ? t('pictures.comparing')
              : t('pictures.reading', { n: Math.min(progress.done + 1, progress.total), total: progress.total })}
          </p>
          {downloading && support?.ok && (
            <p className="m-0 text-sm">{t('pictures.downloading', { size: Math.round(support.downloadBytes / 1_000_000) })}</p>
          )}
          {progress.found > 0 && !p.sending && (
            <p aria-live="polite" className="m-0 text-sm tabular-nums">{t('pictures.found', { count: progress.found })}</p>
          )}
          <Progress value={value} aria-label={t('pictures.row')} />
          <p className="m-0 text-sm text-muted-foreground">{t('pictures.onDevice')}</p>
        </CardContent>
      </Card>
      {p.error === 'server' && (
        <InlineError error={ownLoadError(t('pictures.sendFailed'))} onRetry={p.retrySend} />
      )}
      {!p.sending && (
        <Button variant="secondary" block onClick={p.cancel}>
          {t('common.cancel')}
        </Button>
      )}
    </div>
  );
}
