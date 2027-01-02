import { useState, type JSX } from 'react';
import { useNavigate } from 'react-router';
import type { BankCheckView } from '@cc/core-capture';
import { Button } from '@cc/web-ui/components/Button';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { useT } from '../../copy';
import { DeleteCheckModal } from './DeleteCheckModal';

/** How long the check is kept, and deleting it: under the result and under the audit. */
export function CheckFooter({ view, onStay }: { view: BankCheckView; onStay(): void }): JSX.Element | null {
  const t = useT();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  // Already deleted: nothing is kept, so nothing is left to delete.
  if (view.removed && !view.import.check?.read) return null;
  return (
    <div className="flex flex-col items-start gap-1 px-1">
      {!view.removed && (
        <p className="m-0 text-sm text-muted-foreground" data-testid="pictures-kept">
          {t('pictures.keptUntil', { date: formatDayMonthYear(todayLocal(new Date(view.keptUntil))) })}
        </p>
      )}
      <Button variant="ghost" className="-ml-3 h-auto min-h-11 max-w-full whitespace-normal py-2 text-left text-danger" onClick={() => setDeleting(true)}>
        {t('pictures.delete')}
      </Button>
      <DeleteCheckModal
        importId={deleting ? view.import.id : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          onStay();
          navigate('/import', { replace: true });
        }}
      />
    </div>
  );
}
