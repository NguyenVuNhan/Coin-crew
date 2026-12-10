import { describe, it, expect } from 'vitest';
import { maskCaptureText, VN_SURNAMES } from '../src/capture/mask';

describe('VN_SURNAMES', () => {
  it('exports the Vietnamese surname list', () => {
    expect(VN_SURNAMES).toContain('NGUYEN');
    expect(VN_SURNAMES).toContain('TRAN');
    expect(VN_SURNAMES).toContain('QUACH');
    expect(VN_SURNAMES.length).toBe(25);
  });
});

describe('maskCaptureText', () => {
  it('masks account digits, balance, and personal names in ai mode while keeping amount and merchant', () => {
    expect(maskCaptureText('TK 0071000123456', 'ai')).toBe('TK ****3456');
    expect(maskCaptureText('SD: 12,500,000VND', 'ai')).toBe('SD: [SỐ DƯ]');
    expect(maskCaptureText('tu NGUYEN VAN AN chuyen', 'ai')).toBe(
      'tu [TÊN] chuyen',
    );

    const full =
      'TK 0071000123456 -500,000VND luc 10:20 09/12/2026. SD: 12,500,000VND. tu NGUYEN VAN AN chuyen GRAB*FOOD';
    expect(maskCaptureText(full, 'ai')).toBe(
      'TK ****3456 -500,000VND luc 10:20 09/12/2026. SD: [SỐ DƯ]. tu [TÊN] chuyen GRAB*FOOD',
    );
  });

  it('additionally masks memo spans in sample mode while keeping date, time, and amount', () => {
    const ndText =
      'TK 0071000123456 -500,000VND luc 10:20 09/12/2026. SD: 12,500,000VND. ND: thanh toan GRAB*FOOD';
    expect(maskCaptureText(ndText, 'sample')).toBe(
      'TK ****3456 -500,000VND luc 10:20 09/12/2026. SD: [SỐ DƯ]. ND: [NỘI DUNG]',
    );

    const noiDungText =
      'TK 190312345678 -250,000 VND luc 14:05 09/12/2026. Noi dung: chuyen tien an trua cho TRAN THI B';
    expect(maskCaptureText(noiDungText, 'sample')).toBe(
      'TK ****5678 -250,000 VND luc 14:05 09/12/2026. Noi dung: [NỘI DUNG]',
    );
  });

  it('is idempotent in both ai and sample modes', () => {
    const msg =
      'TK 0071000123456 -500,000VND luc 10:20 09/12/2026. SD: 12,500,000VND. ND: tu NGUYEN VAN AN chuyen GRAB*FOOD';

    const aiOnce = maskCaptureText(msg, 'ai');
    const aiTwice = maskCaptureText(aiOnce, 'ai');
    expect(aiTwice).toBe(aiOnce);

    const sampleOnce = maskCaptureText(msg, 'sample');
    const sampleTwice = maskCaptureText(sampleOnce, 'sample');
    expect(sampleTwice).toBe(sampleOnce);
  });
});
