import { foldVi } from '@cc/core-capture';

const OTP_CUES: readonly string[] = [
  'smart otp',
  'ma xac thuc',
  'ma xac nhan',
  'ma otp',
  'verification code',
  'otp',
];

const OTP_CUE_RE = new RegExp(
  `\\b(?:${OTP_CUES.map((c) => c.replace(/\s+/g, '\\s+')).join('|')})\\b`,
);

// The code must sit close to the cue (either side), so a payment that merely carries an
// "OTP" safety warning next to its amount is not dropped. A digit run followed by ".d" or
// ",d" is an amount (500.000), not a code.
const CUE_SRC = OTP_CUES.map((c) => c.replace(/\s+/g, '\\s+')).join('|');
const CUE_THEN_CODE_RE = new RegExp(`\\b(?:${CUE_SRC})\\b[^0-9]{0,25}?\\b\\d{4,8}\\b(?![.,]\\d)`);
const CODE_THEN_CUE_RE = new RegExp(`(?<![.,\\d])\\b\\d{4,8}\\b(?![.,]\\d)[^0-9]{0,25}?\\b(?:${CUE_SRC})\\b`);
const DO_NOT_SHARE_RE = /\b(?:khong cung cap|do not share)\b/;
const NEAR_CODE_RE = /\b(?:ma|code|otp)\b[\s\S]{0,20}?\b\d{4,8}\b/;

/**
 * Returns true if the notification text looks like a one-time password / verification code.
 * OTP messages are dropped before any capture storage.
 */
export function isOneTimeCode(text: string): boolean {
  const folded = foldVi(text);
  if (OTP_CUE_RE.test(folded) && (CUE_THEN_CODE_RE.test(folded) || CODE_THEN_CUE_RE.test(folded))) {
    return true;
  }
  if (DO_NOT_SHARE_RE.test(folded) && NEAR_CODE_RE.test(folded)) {
    return true;
  }
  return false;
}
