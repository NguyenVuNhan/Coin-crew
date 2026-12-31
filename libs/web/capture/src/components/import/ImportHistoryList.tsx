import type { JSX } from 'react';
import { Link } from 'react-router';
import type { ImportView } from '@cc/core-capture';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { useT } from '../../copy';
import { formatImportCount, formatImportDateRange } from '../../lib/importFormat';

function statusTone(status: ImportView['status']): 'neutral' | 'success' | 'warning' {
  if (status === 'done') return 'success';
  if (status === 'sending' || status === 'undoing') return 'warning';
  return 'neutral';
}

export function ImportHistoryList({ imports }: { imports: ImportView[] }): JSX.Element | null {
  const t = useT();
  if (imports.length === 0) return null;

  return (
    <details className="group fsl-import-history flex flex-col gap-2">
      <summary className="min-h-11 px-1 flex items-center justify-between gap-2 text-sm font-semibold text-muted-foreground cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
        <span>{t('import.previousImports', { count: formatImportCount(imports.length) })}</span>
        <Icon
          name="chevronRight"
          size={16}
          className="text-muted-foreground transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none shrink-0"
        />
      </summary>
      <GroupedList>
        {imports.map((imp) => {
          const range = formatImportDateRange(imp.firstDate, imp.lastDate);
          const provider = t(imp.provider === 'gemini' ? 'import.source.gemini' : 'import.source.sheet');
          const title = range ? `${provider} · ${range}` : provider;
          const count = imp.sentCount > 0 ? imp.sentCount : imp.rowCount;
          const content = (
            <ItemContent className="min-w-0 gap-0.5">
              <ItemTitle className="font-semibold">{title}</ItemTitle>
              <ItemDescription className="text-xs tabular-nums">
                {t('import.groupCount', { count: formatImportCount(count) })}
              </ItemDescription>
            </ItemContent>
          );
          const status = (
            <Pill tone={statusTone(imp.status)} className="shrink-0">
              {t(`import.status.${imp.status}`)}
            </Pill>
          );
          const testId = `import-history-${imp.id}`;

          if (imp.status === 'sending') {
            return (
              <Item key={imp.id} data-testid={testId} className="gap-2 rounded-none border-0 border-border not-last:border-b">
                {content}
                {status}
                <ItemActions className="w-full justify-between">
                  <span className="text-xs text-muted-foreground">{t('import.resumeHint')}</span>
                  <Button
                    variant="secondary"
                    href="/inbox/import"
                    data-testid={`import-resume-${imp.id}`}
                    className="min-h-11 px-3 text-xs shrink-0"
                  >
                    {t('import.resume')}
                  </Button>
                </ItemActions>
              </Item>
            );
          }

          return (
            <Item key={imp.id} asChild className="min-h-14 flex-nowrap gap-3 rounded-none border-0 border-border not-last:border-b hover:bg-accent focus-visible:ring-inset">
              <Link to={`/inbox?import=${encodeURIComponent(imp.id)}`} data-testid={testId}>
                {content}
                <ItemActions className="shrink-0">
                  {status}
                  <Icon name="chevronRight" size={16} className="text-muted-foreground" />
                </ItemActions>
              </Link>
            </Item>
          );
        })}
      </GroupedList>
    </details>
  );
}
