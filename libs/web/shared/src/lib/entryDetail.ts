import type { ComponentType } from 'react';
import type { AssetView, CategoryView, EntryView, TermDepositView, WalletDetailView } from '@cc/core';

export interface EntryDetailProps {
  entry: EntryView;
  wallets: WalletDetailView[];
  categories: CategoryView[];
  assets?: AssetView[];
  onDone(): void;
  /**
   * Open a linked deposit in the host's own deposit sheet. The host closes this transaction sheet first, so the two
   * never stack; without it (a full page) the deposit sheet opens from here.
   */
  onOpenDeposit?(deposit: TermDepositView): void;
}

/**
 * The Book's entry detail, as a feature library receives it. A feature can't import the Book's screens, so the app
 * passes the component in when it builds the route (`App.tsx`).
 */
export type EntryDetailComponent = ComponentType<EntryDetailProps>;
