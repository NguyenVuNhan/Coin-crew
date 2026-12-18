import { describe, it, expect } from 'vitest';
import { renderPaymentEmail } from '../src/notifications/templates/paymentEmail';
import { renderTransactionEmail } from '../src/notifications/templates/transactionEmail';
import { renderLoanReminderEmail } from '../src/notifications/templates/loanReminderEmail';
import { renderMonthlyNoticeEmail } from '../src/notifications/templates/monthlyNoticeEmail';

describe('Notification email template group links (/j/)', () => {
  const APP_ORIGIN = 'https://app.coincrew.io';

  it('renderPaymentEmail uses /j/<token>', () => {
    const email = renderPaymentEmail({
      tripName: 'Pickleball Club',
      groupToken: 'tok-pay',
      action: 'says_paid',
      amount: 100000,
      payerName: 'An',
      payeeName: 'Binh',
      appOrigin: APP_ORIGIN,
    });

    expect(email.html).toContain(`${APP_ORIGIN}/j/tok-pay`);
    expect(email.text).toContain(`${APP_ORIGIN}/j/tok-pay`);
    expect(email.html).not.toContain(`${APP_ORIGIN}/g/tok-pay`);
    expect(email.text).not.toContain(`${APP_ORIGIN}/g/tok-pay`);
  });

  it('renderTransactionEmail uses /j/<token>', () => {
    const email = renderTransactionEmail({
      tripName: 'Badminton',
      groupToken: 'tok-tx',
      action: 'created',
      description: 'Court fee',
      totalAmount: 200000,
      userShare: 50000,
      appOrigin: APP_ORIGIN,
    });

    expect(email.html).toContain(`${APP_ORIGIN}/j/tok-tx`);
    expect(email.text).toContain(`${APP_ORIGIN}/j/tok-tx`);
    expect(email.html).not.toContain(`${APP_ORIGIN}/g/tok-tx`);
    expect(email.text).not.toContain(`${APP_ORIGIN}/g/tok-tx`);
  });

  it('renderLoanReminderEmail uses /j/<token>#settle', () => {
    const email = renderLoanReminderEmail({
      recipientName: 'Minh',
      groups: [
        {
          tripName: 'Tennis SG',
          groupToken: 'tok-loan',
          totalDebt: 150000,
          debts: [{ creditorName: 'Bao', amount: 150000 }],
        },
      ],
      appOrigin: APP_ORIGIN,
    });

    expect(email.html).toContain(`${APP_ORIGIN}/j/tok-loan#settle`);
    expect(email.text).toContain(`${APP_ORIGIN}/j/tok-loan#settle`);
    expect(email.html).not.toContain(`${APP_ORIGIN}/g/tok-loan`);
    expect(email.text).not.toContain(`${APP_ORIGIN}/g/tok-loan`);
  });

  it('renderMonthlyNoticeEmail uses /j/<token>', () => {
    const email = renderMonthlyNoticeEmail({
      month: '10/2026',
      groups: [
        {
          tripName: 'Pingpong Q1',
          groupToken: 'tok-month',
          totalGroupSpend: 1000000,
          userSpend: 500000,
          closingBalance: 100000,
        },
      ],
      appOrigin: APP_ORIGIN,
    });

    expect(email.html).toContain(`${APP_ORIGIN}/j/tok-month`);
    expect(email.text).toContain(`${APP_ORIGIN}/j/tok-month`);
    expect(email.html).not.toContain(`${APP_ORIGIN}/g/tok-month`);
    expect(email.text).not.toContain(`${APP_ORIGIN}/g/tok-month`);
  });
});
