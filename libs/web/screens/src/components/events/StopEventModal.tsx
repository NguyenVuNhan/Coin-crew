import { useEffect, type JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { useStopEvent } from '@cc/web-data-access/events';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';

export interface StopEventModalProps {
  open: boolean;
  event: { id: string; name: string } | null;
  onClose: () => void;
}

/** Confirmation modal for stopping a running event, shared by BookEventRow and EventDetailScreen. */
export function StopEventModal({ open, event, onClose }: StopEventModalProps): JSX.Element | null {
  const t = useT();
  const stopEvent = useStopEvent();

  useEffect(() => {
    if (open) {
      stopEvent.reset();
    }
  }, [open, stopEvent.reset]);

  if (!event) return null;

  const handleConfirm = () => {
    if (stopEvent.isPending) return;
    stopEvent.mutate(event.id, {
      onSuccess: () => {
        onClose();
      },
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={t('events.stopTitle', { name: event.name })}>
      <div className="flex flex-col gap-4" data-testid="event-stop-confirm-modal">
        <p className="m-0 text-sm text-foreground">
          {t('events.stopConfirm', { name: event.name })}
        </p>
        {stopEvent.error && <InlineError error={stopEvent.error} />}
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="primary"
            block
            loading={stopEvent.isPending}
            data-testid="event-stop-confirm"
            onClick={handleConfirm}
          >
            {t('events.stopAction')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            block
            disabled={stopEvent.isPending}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
