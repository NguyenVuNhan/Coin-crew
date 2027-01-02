import type { BankDoubt } from '@cc/core-capture';
import type { MessageKey } from '../../copy';

export const DOUBT_WORDS: Record<BankDoubt, MessageKey> = {
  amount: 'pictures.doubtAmount',
  direction: 'pictures.doubtDirection',
  moment: 'pictures.doubtMoment',
  account: 'pictures.doubtAccount',
  overlap: 'pictures.doubtOverlap',
  partial: 'pictures.doubtPartial',
};
