import { formatVnd } from '@cc/core';
import { clip, MAX_BODY, MAX_TITLE } from './push/messages';
import { escapeHtml } from './templates/base';

interface ObligationMessageInput {
  id: string;
  date: string;
  loanName: string;
  type: 'monthly' | 'annual';
  unpaidPrincipal: number;
  unpaidInterest: number;
}

export function obligationMessage(due: ObligationMessageInput) {
  const title = due.type === 'annual' ? 'Khoản vay đến hạn trả năm' : 'Khoản vay đến hạn trả lãi tháng';
  const date = due.date.split('-').reverse().join('/');
  const parts = [
    due.unpaidPrincipal > 0 ? `gốc ${formatVnd(due.unpaidPrincipal)}` : '',
    due.unpaidInterest > 0 ? `lãi ${formatVnd(due.unpaidInterest)}` : '',
  ].filter(Boolean).join(' + ');
  return {
    title,
    body: `${due.loanName} · ${date} · Còn phải trả ${parts}.`,
    url: '/recurring',
    tag: `loan-obligation-${due.id}-${due.date}`,
  };
}

export function obligationPush(due: ObligationMessageInput) {
  const message = obligationMessage(due);
  return { ...message, title: clip(message.title, MAX_TITLE), body: clip(message.body, MAX_BODY) };
}

export function obligationEmail(due: ObligationMessageInput, appOrigin = 'https://app.coincrew.io') {
  const { title, body, url } = obligationMessage(due);
  const destination = `${appOrigin.replace(/\/$/, '')}${url}`;
  return {
    subject: title,
    text: `${body}\n\nXem lịch trả nợ: ${destination}`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(destination)}">Xem lịch trả nợ</a></p>`,
  };
}
