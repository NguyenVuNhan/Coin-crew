import { useEffect, useRef, type JSX } from 'react';
import { Navigate, useParams } from 'react-router';
import { useMe } from '@cc/web-data-access/hooks';
import { usePlatform } from '@cc/web-platform';
import { Screen } from '@cc/web-shared/components/Screen';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { cn } from '@cc/web-ui/lib/utils';
import { AuditStep } from '../components/pictures/AuditStep';
import { ChooseStep } from '../components/pictures/ChooseStep';
import { ReadingStep } from '../components/pictures/ReadingStep';
import { ResultStep } from '../components/pictures/ResultStep';
import { useT } from '../copy';
import { useAuditNumbers, useSaveDifferences } from '../lib/auditNumbers';
import { movesOnLeave } from '../lib/lineGroups';
import { usePictureImport } from '../lib/pictureImport';
import { useLeaveOnExit } from '../lib/saveLines';

export function PictureImportScreen(): JSX.Element {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const mini = usePlatform().kind === 'zmp';
  // The route's guard loads it; this only reads the answer.
  const me = useMe({ enabled: false });
  const p = usePictureImport('pictures', id);
  const title = t('pictures.row');
  const view = p.view;
  // Moving between the result, the audit and their sheets stays on this page; only leaving it counts.
  const stay = useLeaveOnExit(view?.import.id, !!view && !view.removed && view.lines.some(movesOnLeave));

  const numbers = useAuditNumbers(view, p.joined);
  useSaveDifferences(view, numbers);
  const audit = p.step === 'audit';

  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(p.step);
  useEffect(() => {
    if (previous.current === p.step) return;
    previous.current = p.step;
    heading.current?.focus();
  }, [p.step]);

  // Hidden like other pages: without the switch the address leads to the import page.
  if (me.data?.user && !me.data.pictureImport) return <Navigate to="/import" replace />;

  return (
    <Screen title={title} back={audit ? `/import/pictures/${id}` : '/import'} wide={audit}>
      <div className={cn('mx-auto flex w-full flex-col gap-5', audit ? 'max-w-[560px] lg:max-w-[960px]' : 'max-w-[560px]')}>
        <h2 ref={heading} tabIndex={-1} className="sr-only focus:outline-none">{title}</h2>
        {p.step === 'reading' ? (
          <ReadingStep p={p} />
        ) : p.step === 'choose' ? (
          mini ? (
            <p className="m-0 rounded-xl bg-card p-4 text-sm">{t('pictures.mini')}</p>
          ) : (
            <>
              {p.tooMany !== null && (
                <p className="m-0 px-1 text-sm text-muted-foreground">{t('pictures.tooMany', { count: p.tooMany })}</p>
              )}
              <ChooseStep p={p} />
            </>
          )
        ) : p.view ? (
          audit ? <AuditStep p={p} view={p.view} numbers={numbers} onStay={stay} /> : <ResultStep p={p} view={p.view} onStay={stay} />
        ) : p.loadError ? (
          <InlineError error={p.loadError} onRetry={p.reload} />
        ) : (
          <Skeleton className="h-40 rounded-xl" />
        )}
      </div>
    </Screen>
  );
}

export default PictureImportScreen;
