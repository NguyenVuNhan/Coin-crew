import { parseWithBuiltins } from '../../../libs/api/domain/src/capture/builtins';
import { normaliseCaptureText } from '../../../libs/api/domain/src/capture/tokens';
import { isOneTimeCode } from '../../../libs/api/domain/src/capture/otp';

interface CcReadInput {
  source?: unknown;
  title?: unknown;
  text?: unknown;
}

interface CcReadOutput {
  otp: boolean;
  amount: number | null;
  currency: string | null;
  direction: 'out' | 'in' | null;
  merchant: string | null;
  accountLast4: string | null;
  date: string | null;
  notPayment: boolean;
}

function ccRead(json: string): string {
  const input = JSON.parse(json) as CcReadInput;
  const source = typeof input.source === 'string' ? input.source : '';
  const title = typeof input.title === 'string' ? input.title : null;
  const text = typeof input.text === 'string' ? input.text : '';

  const otpInput =
    title !== null && title.trim().length > 0 ? `${title}\n${text}` : text;
  const otp = isOneTimeCode(otpInput);
  const norm = normaliseCaptureText(title, text);
  const parsed = parseWithBuiltins(source, norm, []);

  const output: CcReadOutput = {
    otp,
    amount: parsed.amount,
    currency: parsed.currency,
    direction: parsed.direction,
    merchant: parsed.merchant,
    accountLast4: parsed.accountLast4,
    date: parsed.date,
    notPayment: parsed.notPayment,
  };
  return JSON.stringify(output);
}

(globalThis as Record<string, unknown>).ccRead = ccRead;
