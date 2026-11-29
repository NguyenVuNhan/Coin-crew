import { describe, it, expect } from 'vitest';
import { tokenizeCapture } from '../src/capture/tokens';
import {
  ALIGN_THRESHOLD,
  TRUST_STREAK,
  alignScore,
  guessCapture,
  learnCapture,
  learnNotPayment,
  parseCapture,
  type CaptureTemplate,
} from '../src/capture/templates';
import { CAPTURE_SAMPLES } from '../src/capture/__fixtures__/samples';

describe('guessCapture', () => {
  it('guess reads a VCB debit', () => {
    const text =
      'SD TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';
    const parsed = guessCapture(tokenizeCapture(text));
    expect(parsed.amount).toBe(85000);
    expect(parsed.direction).toBe('out');
    expect(parsed.balance).toBe(23400000);
    expect(parsed.accountLast4).toBe('1234');
    expect(parsed.merchant).toBe('GRAB*FOOD 8821 HCM');
    expect(parsed.notPayment).toBe(false);
    expect(parsed.templateId).toBeNull();
    expect(parsed.trusted).toBe(false);
  });

  it('VIB: signed balance is not the amount', () => {
    const vibSample = CAPTURE_SAMPLES.find((s) => s.id === 'vib-card-verbatim');
    expect(vibSample).toBeDefined();
    const parsed = guessCapture(tokenizeCapture(vibSample!.text));
    expect(parsed.amount).toBe(71000);
    expect(parsed.balance).toBe(2429000);
  });

  it('OTP is not a payment', () => {
    const otpSample = CAPTURE_SAMPLES.find((s) => s.id === 'vcb-otp-verbatim');
    expect(otpSample).toBeDefined();
    const parsed = guessCapture(tokenizeCapture(otpSample!.text));
    expect(parsed.notPayment).toBe(true);
  });

  it('MoMo sentence direction', () => {
    const outParsed = guessCapture(
      tokenizeCapture('Bạn đã thanh toán 75.000đ cho Highlands Coffee'),
    );
    expect(outParsed.amount).toBe(75000);
    expect(outParsed.direction).toBe('out');
    expect(outParsed.merchant).toBe('Highlands Coffee');

    const inParsed = guessCapture(
      tokenizeCapture('Nhận tiền chuyển khoản từ NGUYEN VAN B\nSố tiền 10.000 đ'),
    );
    expect(inParsed.direction).toBe('in');
  });
});

describe('template learning and alignment', () => {
  it('ACB learns that GD is the memo', () => {
    const first = CAPTURE_SAMPLES.find(
      (s) => s.id === 'acb-credit-reconstructed',
    );
    const second = CAPTURE_SAMPLES.find(
      (s) => s.id === 'acb-debit-reconstructed',
    );
    expect(first).toBeDefined();
    expect(second).toBeDefined();

    const learned = learnCapture({
      source: first!.source,
      text: first!.text,
      existing: null,
      confirmed: {
        amount: 1500000,
        currency: 'VND',
        direction: 'in',
        merchant: 'NGUYEN VAN B CHUYEN KHOAN',
      },
      walletHasLimit: false,
    });

    const tpl: CaptureTemplate = { id: 'tpl-acb-1', ...learned.template };
    const parsed = parseCapture(second!.source, second!.text, [tpl]);

    expect(parsed.templateId).toBe('tpl-acb-1');
    expect(parsed.amount).toBe(300000);
    expect(parsed.direction).toBe('out');
    expect(parsed.balance).toBe(1000000);
    expect(parsed.merchant).toBe('CK den cua hang');
  });

  it('trust after 3 clean confirms', () => {
    const source = 'android:com.VCB';
    const text1 =
      'SD TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';
    const text2 =
      'SD TK 0011****1234 -55,000VND luc 08:15 30/11/2026. SD 23,345,000VND. ND: HIGHLANDS COFFEE';
    const text3 =
      'SD TK 0011****1234 -120,000VND luc 12:00 01/12/2026. SD 23,225,000VND. ND: PHO HOA';

    const r1 = learnCapture({
      source,
      text: text1,
      existing: null,
      confirmed: {
        amount: 85000,
        currency: 'VND',
        direction: 'out',
        merchant: 'GRAB*FOOD 8821 HCM',
      },
      walletHasLimit: false,
    });
    expect(r1.corrected).toBe(false);
    expect(r1.template.streak).toBe(1);

    const t1: CaptureTemplate = { id: 'tpl-vcb', ...r1.template };
    const r2 = learnCapture({
      source,
      text: text2,
      existing: t1,
      confirmed: {
        amount: 55000,
        currency: 'VND',
        direction: 'out',
        merchant: 'HIGHLANDS COFFEE',
      },
      walletHasLimit: false,
    });
    expect(r2.corrected).toBe(false);
    expect(r2.template.streak).toBe(2);

    const t2: CaptureTemplate = { id: 'tpl-vcb', ...r2.template };
    const r3 = learnCapture({
      source,
      text: text3,
      existing: t2,
      confirmed: {
        amount: 120000,
        currency: 'VND',
        direction: 'out',
        merchant: 'PHO HOA',
      },
      walletHasLimit: false,
    });
    expect(r3.corrected).toBe(false);
    expect(r3.template.streak).toBe(TRUST_STREAK);

    const t3: CaptureTemplate = { id: 'tpl-vcb', ...r3.template };
    const trustedParse = parseCapture(source, text3, [t3]);
    expect(trustedParse.trusted).toBe(true);
    expect(trustedParse.templateId).toBe('tpl-vcb');

    const r4 = learnCapture({
      source,
      text: text3,
      existing: t3,
      confirmed: {
        amount: 120000,
        currency: 'VND',
        direction: 'out',
        merchant: 'PHO HOA PASTEUR',
      },
      walletHasLimit: false,
    });
    expect(r4.corrected).toBe(true);
    expect(r4.template.streak).toBe(0);
    expect(r4.template.corrections).toBe(1);
  });

  it('a reworded message aligns and widens', () => {
    const vcbSample = CAPTURE_SAMPLES.find(
      (s) => s.id === 'vcb-qr-reconstructed',
    );
    expect(vcbSample).toBeDefined();

    const learned = learnCapture({
      source: vcbSample!.source,
      text: vcbSample!.text,
      existing: null,
      confirmed: {
        amount: 150000,
        currency: 'VND',
        direction: 'out',
        merchant: 'Thanh toan QR-PHO HOA',
      },
      walletHasLimit: false,
    });
    const tpl: CaptureTemplate = { id: 'tpl-vcb-qr', ...learned.template };

    const reworded = `${vcbSample!.text} Q1`;
    const score = alignScore(tpl.slots, tokenizeCapture(reworded));
    expect(score).toBeGreaterThanOrEqual(ALIGN_THRESHOLD);

    const parsed = parseCapture(vcbSample!.source, reworded, [tpl]);
    expect(parsed.templateId).toBe('tpl-vcb-qr');
    expect(parsed.amount).toBe(150000);
    expect(parsed.balance).toBe(1200000);
    expect(parsed.merchant).toBe('Thanh toan QR-PHO HOA Q1');
  });

  it('different shapes do not align', () => {
    const vcbSample = CAPTURE_SAMPLES.find(
      (s) => s.id === 'vcb-qr-reconstructed',
    );
    const momoSample = CAPTURE_SAMPLES.find(
      (s) => s.id === 'momo-payment-reconstructed',
    );
    expect(vcbSample).toBeDefined();
    expect(momoSample).toBeDefined();

    const learned = learnCapture({
      source: vcbSample!.source,
      text: vcbSample!.text,
      existing: null,
      confirmed: {
        amount: 150000,
        currency: 'VND',
        direction: 'out',
        merchant: 'Thanh toan QR-PHO HOA',
      },
      walletHasLimit: false,
    });

    const score = alignScore(
      learned.template.slots,
      tokenizeCapture(momoSample!.text),
    );
    expect(score).toBeLessThan(ALIGN_THRESHOLD);
  });

  it('every fixture', () => {
    expect(CAPTURE_SAMPLES.length).toBeGreaterThan(0);

    for (const sample of CAPTURE_SAMPLES) {
      if (sample.expect.notPayment) {
        const npTpl = learnNotPayment(sample.source, sample.text, null);
        const tpl: CaptureTemplate = { id: `tpl-${sample.id}`, ...npTpl };
        const parsed = parseCapture(sample.source, sample.text, [tpl]);

        expect(parsed.templateId, sample.id).toBe(tpl.id);
        expect(parsed.notPayment, sample.id).toBe(true);
        expect(parsed.amount, sample.id).toBeNull();
        expect(parsed.currency, sample.id).toBeNull();
        expect(parsed.direction, sample.id).toBeNull();
        continue;
      }

      const learned = learnCapture({
        source: sample.source,
        text: sample.text,
        existing: null,
        confirmed: {
          amount: sample.expect.amount!,
          currency: sample.expect.currency ?? 'VND',
          direction: sample.expect.direction!,
          merchant: sample.expect.merchant ?? null,
        },
        walletHasLimit: false,
      });

      const tpl: CaptureTemplate = { id: `tpl-${sample.id}`, ...learned.template };
      const parsed = parseCapture(sample.source, sample.text, [tpl]);

      expect(parsed.templateId, sample.id).toBe(tpl.id);
      expect(parsed.notPayment, sample.id).toBe(false);
      expect(parsed.amount, sample.id).toBe(sample.expect.amount);
      expect(parsed.currency, sample.id).toBe(sample.expect.currency);
      expect(parsed.direction, sample.id).toBe(sample.expect.direction);
      if (sample.expect.balance !== undefined) {
        expect(parsed.balance, sample.id).toBe(sample.expect.balance);
      }
      if (sample.expect.merchant !== undefined) {
        expect(parsed.merchant, sample.id).toBe(sample.expect.merchant);
      }
    }
  });
});
