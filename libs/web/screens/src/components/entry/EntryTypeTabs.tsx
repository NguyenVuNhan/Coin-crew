import type { JSX } from 'react';
import type { WalletDetailView } from '@cc/core';
import { Tabs, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import type { FormEntryType, TabValue } from '../../lib/entryDefaults';
import { tabLabelKey } from '../../screens/entry/walletForm';

export interface EntryTypeTabsProps {
  isEdit: boolean;
  isTransferMode: boolean;
  isInvestmentWalletNew: boolean;
  activeTab: TabValue;
  isDirectEdit: boolean;
  entryType: FormEntryType;
  handleTabChange: (next: TabValue) => void;
  editLockedTransfer: boolean;
  editLockedTrade: boolean;
  isSavingWalletNew: boolean;
  isSavingLoanPayment: boolean;
  walletDecides: boolean;
  selectedWallet: WalletDetailView | undefined;
}

/** Expense, income or transfer, for the entries that can switch. */
export function EntryTypeTabs({
  isEdit,
  isTransferMode,
  isInvestmentWalletNew,
  activeTab,
  isDirectEdit,
  entryType,
  handleTabChange,
  editLockedTransfer,
  editLockedTrade,
  isSavingWalletNew,
  isSavingLoanPayment,
  walletDecides,
  selectedWallet,
}: EntryTypeTabsProps): JSX.Element {
  const t = useT();
  return (
    <>
      {!isEdit && (
        <h1 className="sr-only">
          {t(
            isTransferMode
              ? 'personalEntry.newTransferTitle'
              : isInvestmentWalletNew
                ? activeTab === 'income'
                  ? 'personalEntry.sellTab'
                  : 'personalEntry.buyTab'
                : activeTab === 'income'
                  ? 'personalEntry.newIncomeTitle'
                  : 'personalEntry.newExpenseTitle',
          )}
        </h1>
      )}
      <Tabs
      value={isTransferMode ? 'transfer' : isEdit && !isDirectEdit ? entryType : activeTab}
      onValueChange={(v) => handleTabChange(v as TabValue)}
      className="flex-1 min-w-0 gap-0"
    >
      <TabsList
        aria-label={t('personalEntry.tabs')}
        className="flex bg-muted rounded-full p-1 gap-1 h-auto w-full"
      >
        <TabsTrigger
          value="expense"
          disabled={editLockedTransfer || (editLockedTrade && entryType !== 'expense')}
          data-testid="entry-tab-expense"
          className={cn(isSavingWalletNew && !isSavingLoanPayment ? 'flex-[1.4]' : 'flex-1', 'min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold')}
        >
          {t(tabLabelKey(isSavingLoanPayment ? 'everyday' : walletDecides ? selectedWallet?.kind : isSavingWalletNew ? 'saving' : 'everyday', 'expense'))}
        </TabsTrigger>
        <TabsTrigger
          value="income"
          disabled={editLockedTransfer || (editLockedTrade && entryType !== 'income')}
          data-testid="entry-tab-income"
          className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
        >
          {t(tabLabelKey(walletDecides ? selectedWallet?.kind : 'everyday', 'income'))}
        </TabsTrigger>
        <TabsTrigger
          value="transfer"
          disabled={editLockedTrade}
          data-testid="entry-tab-transfer"
          className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
        >
          {t('personalEntry.transferTab')}
        </TabsTrigger>
      </TabsList>
    </Tabs>
    </>
  );
}
