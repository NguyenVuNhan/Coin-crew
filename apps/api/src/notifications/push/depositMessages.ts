import { formatVnd } from '@cc/core';
import type { PushPayload } from './webPush';
import { MAX_BODY, MAX_TITLE, clip } from './messages';

/** `YYYY-MM-DD` → `dd/mm`. */
function dayMonth(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

/** N days before a term deposit's end date. */
export function depositBeforeMessage(i: {
  depositId: string;
  walletId: string;
  walletName: string;
  endDate: string;
  daysLeft: number;
  returnAmount: number;
}): PushPayload {
  return {
    title: clip(`Còn ${i.daysLeft} ngày: tiết kiệm đáo hạn`, MAX_TITLE),
    body: clip(
      `${dayMonth(i.endDate)} về ví ${i.walletName} ${formatVnd(i.returnAmount)}. Lên kế hoạch dùng khoản này nhé.`,
      MAX_BODY,
    ),
    url: `/wallets/${i.walletId}`,
    tag: `deposit-${i.depositId}-before`,
  };
}

/** On the end date, after the return is written. */
export function depositDayMessage(i: {
  depositId: string;
  walletId: string;
  walletName: string;
  amount: number;
  interest: number;
}): PushPayload {
  return {
    title: clip('Hôm nay tiết kiệm đáo hạn', MAX_TITLE),
    body: clip(
      `Đã ghi ${formatVnd(i.amount)} gốc + ${formatVnd(i.interest)} lãi vào ví ${i.walletName}. Chạm để xem hoặc sửa tiền lãi.`,
      MAX_BODY,
    ),
    url: `/wallets/${i.walletId}`,
    tag: `deposit-${i.depositId}-day`,
  };
}
