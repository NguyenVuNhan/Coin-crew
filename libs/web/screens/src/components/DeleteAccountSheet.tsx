import { useMemo, type JSX } from 'react';
import { useT, useLang } from '@cc/web-i18n';
import { formatDeleteDate } from '@cc/web-util/time';
import { useScheduleAccountDelete } from '@cc/web-data-access/accountDelete';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';

export interface DeleteAccountSheetProps {
  open: boolean;
  onClose(): void;
  onScheduled?(): void;
}

const GRACE_DAYS_MS = 30 * 86_400_000;

export function DeleteAccountSheet({ open, onClose, onScheduled }: DeleteAccountSheetProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const mutation = useScheduleAccountDelete();
  const previewDate = useMemo(
    () => formatDeleteDate(new Date(Date.now() + GRACE_DAYS_MS).toISOString(), lang),
    [open, lang],
  );

  const handleClose = () => {
    if (mutation.isPending) return;
    mutation.reset();
    onClose();
  };

  const handleConfirm = () => {
    mutation.mutate(undefined, {
      onSuccess: () => {
        onClose();
        onScheduled?.();
      },
    });
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      dismissible={!mutation.isPending}
      title={t('accountDelete.title')}
      className="fsl-delete-account-sheet"
    >
      <div className="fsl-delete-account-sheet__body flex flex-col gap-3">
        {mutation.error && <InlineError error={mutation.error} />}

        <div className="fsl-delete-account-sheet__warnings rounded-xl border border-warning-border bg-warning-soft p-3.5 text-sm text-warning-foreground">
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-4">
            <li>{t('accountDelete.warnData', { date: previewDate })}</li>
            <li>{t('accountDelete.warnShared')}</li>
            <li>{t('accountDelete.warnOrganiser')}</li>
            <li>{t('accountDelete.warnCancel')}</li>
          </ul>
        </div>

        <div className="fsl-delete-account-sheet__actions mt-1 flex flex-col gap-2">
          <Button
            variant="danger"
            block
            loading={mutation.isPending}
            data-testid="account-delete-confirm"
            onClick={handleConfirm}
          >
            {t('accountDelete.confirm')}
          </Button>
          <Button variant="ghost" block disabled={mutation.isPending} onClick={handleClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
