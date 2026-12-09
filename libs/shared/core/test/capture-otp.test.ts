import { describe, it, expect } from 'vitest';
import { isOneTimeCode } from '../src/capture/otp';
import { CAPTURE_SAMPLES } from '../src/capture/__fixtures__/samples';

describe('isOneTimeCode', () => {
  it.each([
    'Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai',
    'Mã xác thực: 1234',
    'Your verification code is 99887766',
    'VCB: Smart OTP 551122 de xac thuc giao dich',
    'Ma xac thuc 123456',
    'Ma xac nhan giao dich: 774411',
  ])('returns true for OTP message: %s', (text) => {
    expect(isOneTimeCode(text)).toBe(true);
  });

  describe('otp boundary', () => {
    it('returns false for a payment that carries an OTP safety warning', () => {
      expect(
        isOneTimeCode(
          'VCB: TK 0071000123456 -500000 VND luc 10:20 09/12. ND: GRAB FOOD. Khong cung cap ma OTP cho bat ky ai.',
        ),
      ).toBe(false);
      expect(
        isOneTimeCode('So du TK 1234 thay doi -1.250.000VND. Canh bao: khong chia se OTP.'),
      ).toBe(false);
    });

    it('returns true when the code comes before the cue', () => {
      expect(isOneTimeCode('482913 la ma OTP cua ban, het han sau 3 phut')).toBe(true);
    });

    it('returns false for real payment containing "ma giao dich 123456"', () => {
      expect(
        isOneTimeCode(
          'TK 1234xxx5678 -500,000VND luc 10:20. SD 2,000,000VND. ND: thanh toan ma giao dich 123456',
        ),
      ).toBe(false);
    });

    it('returns false for every CAPTURE_SAMPLES entry that is not notPayment', () => {
      const paymentSamples = CAPTURE_SAMPLES.filter(
        (s) => s.expect.notPayment !== true,
      );
      expect(paymentSamples.length).toBeGreaterThan(0);

      for (const sample of paymentSamples) {
        expect(isOneTimeCode(sample.text), sample.id).toBe(false);
      }
    });

    it('returns true when 4-8 digits sit within 20 chars after ma/code/otp and do-not-share appears', () => {
      expect(
        isOneTimeCode(
          'Ma bi mat cua ban la 123456. Khong cung cap cho bat ky ai.',
        ),
      ).toBe(true);
      expect(
        isOneTimeCode(
          'Mã kích hoạt: 4321. Không cung cấp cho người khác.',
        ),
      ).toBe(true);
      expect(
        isOneTimeCode(
          'Security code: 987654. Do not share this with anyone.',
        ),
      ).toBe(true);
    });

    it('returns false when do-not-share appears without a nearby 4-8 digit code', () => {
      expect(
        isOneTimeCode(
          'Ma giao dich thanh toan don hang cua quy khach rat dai 123456. Khong cung cap thong tin.',
        ),
      ).toBe(false);
      expect(
        isOneTimeCode('Khong cung cap thong tin tai khoan cho bat ky ai.'),
      ).toBe(false);
    });
  });
});
