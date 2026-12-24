import type { Dispatch, JSX, SetStateAction } from 'react';
import { Button } from '@cc/web-ui/components/Button';
import { Modal } from '@cc/web-ui/components/Modal';
import { useT } from '../../copy';
import { clearEntryDraft, type DraftEntryTab } from '../../screens/entry/entryDraft';

export interface LeaveEntryModalProps {
  leaveGuardOpen: boolean;
  handleLeaveGuardKeep: () => void;
  clearDraftTimer: () => void;
  isNewEntryForm: boolean;
  currentDraftTab: DraftEntryTab;
  setLeaveGuardOpen: Dispatch<SetStateAction<boolean>>;
  goBack: () => void;
}

/** Asks before leaving an entry with unsaved changes. */
export function LeaveEntryModal({
  leaveGuardOpen,
  handleLeaveGuardKeep,
  clearDraftTimer,
  isNewEntryForm,
  currentDraftTab,
  setLeaveGuardOpen,
  goBack,
}: LeaveEntryModalProps): JSX.Element {
  const t = useT();
  return (
    <Modal
      open={leaveGuardOpen}
      onClose={handleLeaveGuardKeep}
      title={t('personalEntry.discardTitle')}
    >
      <div className="flex flex-col gap-4">
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            data-testid="leave-guard-discard"
            className="text-danger border border-danger/40 hover:bg-danger-soft hover:text-danger"
            onClick={() => {
              clearDraftTimer();
              if (isNewEntryForm) clearEntryDraft(currentDraftTab);
              setLeaveGuardOpen(false);
              goBack();
            }}
          >
            {t('personalEntry.discardConfirm')}
          </Button>
          <Button
            type="button"
            variant="primary"
            data-testid="leave-guard-keep"
            onClick={handleLeaveGuardKeep}
          >
            {t('personalEntry.discardKeepEditing')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
