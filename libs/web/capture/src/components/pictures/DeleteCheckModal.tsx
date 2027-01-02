import type { JSX } from 'react';
import { usePlatform } from '@cc/web-platform';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { useT } from '../../copy';
import { useDeleteAllChecks, useDeleteCheck } from '../../data/bankImports';
import { forgetAllCounted, forgetCounted } from '../../lib/amountCheck';

export function DeleteCheckModal({
  importId, onClose, onDeleted,
}: {
  /** The check to delete, or 'all' of them; null keeps the sheet closed. */
  importId: string | null;
  onClose: () => void;
  onDeleted?: () => void;
}): JSX.Element {
  const t = useT();
  const one = useDeleteCheck();
  const every = useDeleteAllChecks();
  const all = importId === 'all';
  const remove = all ? every : one;
  const title = t(all ? 'pictures.deleteAll' : 'pictures.delete');
  const { storage } = usePlatform();
  const close = () => {
    one.reset();
    every.reset();
    onClose();
  };

  return (
    <Modal
      open={importId !== null}
      onClose={close}
      title={title}
      footer={
        <div className="flex flex-col gap-2">
          {remove.isError && <InlineError error={remove.error} />}
          <Button
            variant="danger"
            block
            loading={remove.isPending}
            data-testid="delete-check-confirm"
            onClick={() => {
              if (!importId) return;
              remove.mutate(importId, {
                onSuccess: () => {
                  void (all ? forgetAllCounted(storage) : forgetCounted(storage, importId));
                  onClose();
                  onDeleted?.();
                },
              });
            }}
          >
            {title}
          </Button>
          <Button variant="secondary" block onClick={close}>
            {t('common.cancel')}
          </Button>
        </div>
      }
    >
      <p className="m-0 text-sm text-foreground">{t('pictures.deleteBody')}</p>
    </Modal>
  );
}
