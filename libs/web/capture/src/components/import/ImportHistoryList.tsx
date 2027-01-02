import { useEffect, useState, type JSX } from 'react';
import { Link } from 'react-router';
import type { ImportView } from '@cc/core-capture';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Button as IconButton } from '@cc/web-ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@cc/web-ui/components/ui/dropdown-menu';
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@cc/web-ui/components/ui/item';
import { useT } from '../../copy';
import { formatImportCount, formatImportDateRange } from '../../lib/importFormat';
import { DeleteCheckModal } from '../pictures/DeleteCheckModal';
import { UndoImportSheet } from './UndoImportSheet';

function statusTone(status: ImportView['status']): 'neutral' | 'success' | 'warning' {
  if (status === 'done') return 'success';
  if (status === 'sending' || status === 'undoing') return 'warning';
  return 'neutral';
}

export function ImportHistoryList({ imports }: { imports: ImportView[] }): JSX.Element | null {
  const t = useT();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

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

          if (imp.check) {
            const { read, missing, removed, openPayments = 0 } = imp.check;
            const name = range ? `${t('pictures.row')} · ${range}` : t('pictures.row');
            const canDelete = imp.status !== 'undone' && !(removed && read === 0);
            const canUndo =
              imp.status !== 'undone' &&
              (imp.status === 'undoing' || imp.confirmed > 0 || imp.waiting > 0 || openPayments > 0);
            return (
              <Item key={imp.id} className="flex-nowrap gap-0 rounded-none border-0 border-border p-0 not-last:border-b">
                <Link
                  to={`/import/pictures/${encodeURIComponent(imp.id)}`}
                  data-testid={testId}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <ItemContent className="min-w-0 gap-0.5">
                    <ItemTitle className="font-semibold">{name}</ItemTitle>
                    <ItemDescription className="text-xs tabular-nums">
                      {removed ? t('pictures.removed') : t('import.groupCount', { count: formatImportCount(read) })}
                    </ItemDescription>
                    {/* Under the name: beside it, the words left the name one narrow column on a phone. */}
                    <div className="flex flex-wrap gap-1">
                      {imp.status === 'undone' || imp.status === 'undoing' ? (
                        status
                      ) : missing > 0 ? (
                        <Pill tone="warning">{t('pictures.historyMissing', { count: formatImportCount(missing) })}</Pill>
                      ) : imp.waiting > 0 ? (
                        <Pill tone="neutral">{t('pictures.waiting', { count: formatImportCount(imp.waiting) })}</Pill>
                      ) : null}
                    </div>
                  </ItemContent>
                  <ItemActions className="shrink-0">
                    <Icon name="chevronRight" size={16} className="text-muted-foreground" />
                  </ItemActions>
                </Link>
                {(canUndo || canDelete) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        variant="ghost"
                        size="icon"
                        className="mr-1 size-11 shrink-0"
                        aria-label={t('pictures.checkActions')}
                        data-testid={`import-check-menu-${imp.id}`}
                      >
                        <Icon name="ellipsis" size={20} />
                      </IconButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-auto">
                      {canUndo && (
                        <DropdownMenuItem
                          variant="destructive"
                          className="min-h-11"
                          data-testid={`import-undo-${imp.id}`}
                          onSelect={() => setUndoing(imp.id)}
                        >
                          {t('import.undoAction')}
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <DropdownMenuItem
                          variant="destructive"
                          className="min-h-11"
                          data-testid={`import-delete-${imp.id}`}
                          onSelect={() => setDeleting(imp.id)}
                        >
                          {t('pictures.delete')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </Item>
            );
          }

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
      <DeleteCheckModal importId={deleting} onClose={() => setDeleting(null)} />
      <UndoImportSheet
        importId={undoing}
        onClose={() => setUndoing(null)}
        onUndone={(removedCount, reversed = 0) =>
          setToast(t('import.undoDone', { count: removedCount + reversed }))
        }
      />
      {toast && <Snackbar message={toast} onDismiss={() => setToast(null)} />}
    </details>
  );
}
