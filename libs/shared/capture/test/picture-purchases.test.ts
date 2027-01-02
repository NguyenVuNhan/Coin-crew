import { describe, expect, it } from 'vitest';
import { parseVcbList } from '../src';
import { rowsOf } from './picture-fixtures';

const prefix = 'Thẻ VCB Visa 422222...5678 sử dụng tại';
const payment = 'số tiền 467,200 VND lúc 31-08-2026 10:50:52.';
const limit = 'Hạn mức khả dụng tạm tính: 42,518,365VND';

describe('VCB card purchases', () => {
  it.each([
    [prefix + ' XY]', 'DA LAT LAM DONG VN ' + payment, limit],
    ['Thé VCB Visa 422222...5678 súr dung tai XY]', 'DA LAT LAM DONG VN só tièn 467,200 VND lúC', '31-08-2026 10:50:52. Han múc khá dung tam tính:', '42,518,365VND'],
    [prefix, 'CAFE (DA LAT) - VN ' + payment],
    [prefix + ' #A-32 / TIEM BANH số', 'tiền 467,200 VND lúc 31-08-2026', '10:50:52.'],
  ])('reads %s', (...rows) => {
    const result = parseVcbList(rowsOf(rows), 0);
    expect(result.unread).toEqual([]);
    expect(result.lines).toMatchObject([{
      kind: 'card', last4: '5678', date: '2026-08-31', time: '10:50:52',
      amount: 467200, direction: 'out', doubts: [],
    }]);
  });

  it('keeps uncertain digits for review and never substitutes the credit limit', () => {
    const picture = rowsOf([prefix.replace('sử', 'súr') + ' XY]', payment, limit]);
    picture.boxes[1]!.certainty[payment.indexOf('467')] = 0.6;
    expect(parseVcbList(picture, 0).lines[0]?.doubts).toContain('certainty');
    expect(parseVcbList(rowsOf([prefix + ' SHOP', payment.replace('467,200', '?'), limit]), 0).unread).toHaveLength(1);
  });
});

it('prefills only independently certain fields of an unread message', () => {
  const failed = (row: string) => parseVcbList(rowsOf([row]), 0).unread[0]!;
  const missingAmount = failed(prefix + ' SHOP ' + payment.replace('467,200', '?'));
  expect(missingAmount).toMatchObject({ kind: 'card', direction: 'out', date: '2026-08-31', time: '10:50', reason: 'amount' });
  expect(missingAmount.amount).toBeUndefined();
  const missingTime = failed('TK VCB 1122334455 +45,600 VND luc 31-08-2026 ?');
  expect(missingTime).toMatchObject({ direction: 'in', amount: 45600, date: '2026-08-31', reason: 'moment' });
  expect(missingTime.time).toBeUndefined();
  const uncertain = rowsOf(['TK VCB 1122334455 +45,600 VND luc 31-08-2026 ?']);
  uncertain.boxes[0]!.certainty.fill(0.6);
  const [card] = parseVcbList(uncertain, 0).unread;
  expect(card?.amount).toBeUndefined();
  expect(card?.direction).toBeUndefined();
});
