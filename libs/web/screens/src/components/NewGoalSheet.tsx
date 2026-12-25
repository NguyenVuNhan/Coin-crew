import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
import type { WalletDetailView } from '@cc/core';
import { useUpdateWallet } from '@cc/web-data-access/personalMoney';
import { useT as useLoansT } from '@cc/web-loans/copy';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { useT } from '../copy';
import { SavingGoalFields, readGoalDraft, type GoalDraft } from './SavingGoalFields';

const EMPTY_GOAL_DRAFT: GoalDraft = {
  enabled: true,
  amountText: '',
  date: '',
};

export function NewGoalSheet(p: {
  open: boolean;
  onClose: () => void;
  wallet: WalletDetailView;
}): JSX.Element {
  const { open, onClose, wallet } = p;
  const t = useT();
  const tLoans = useLoansT();
  const formId = useId();
  const updateWallet = useUpdateWallet();

  const [draft, setDraft] = useState<GoalDraft>(EMPTY_GOAL_DRAFT);

  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setDraft(EMPTY_GOAL_DRAFT);
      updateWallet.reset();
    }
    prevOpenRef.current = open;
  }, [open, updateWallet]);

  const parsed = readGoalDraft(draft, wallet.currency);
  const canSubmit = parsed.valid && parsed.input !== null;
  const saved = wallet.savingGoal?.saved ?? wallet.balance;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!parsed.valid || parsed.input === null || updateWallet.isPending) return;

    updateWallet.mutate(
      {
        id: wallet.id,
        input: {
          savingGoal: {
            ...parsed.input,
            restart: true,
          },
        },
      },
      {
        onSuccess: () => onClose(),
      },
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={tLoans('wallet.goalStartNew')}
      footer={
        <Button
          type="submit"
          form={formId}
          variant="primary"
          block
          loading={updateWallet.isPending}
          disabled={!canSubmit || updateWallet.isPending}
          data-testid="new-goal-save"
        >
          {t('walletForm.save')}
        </Button>
      }
    >
      <form
        id={formId}
        data-testid="new-goal-sheet"
        className="flex flex-col gap-4"
        noValidate
        onSubmit={handleSubmit}
      >
        <SavingGoalFields
          draft={draft}
          onChange={setDraft}
          currency={wallet.currency}
          walletId={wallet.id}
          saved={saved}
          reached={false}
          rate={{
            currency: wallet.currency,
            balance: wallet.balance,
            vndValue: wallet.vndValue,
          }}
          hideSwitch
        />
        {updateWallet.error && <InlineError error={updateWallet.error} />}
      </form>
    </Sheet>
  );
}
