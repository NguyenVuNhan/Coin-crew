import { describe, expect, it } from 'vitest';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE } from '@cc/core-capture';
import { parseCaptureLineBody } from '../src/capture/lineBody';

describe('parseCaptureLineBody', () => {
  it('parses the happy path into the exact CaptureItemInput', async () => {
    const epochMs = Date.UTC(2026, 10, 29, 12, 40, 0);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.VCB',
      String(epochMs),
      'VCB Digibank',
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026',
    ].join('\n');

    const result = await parseCaptureLineBody(body);
    expect(result).not.toBeNull();
    expect(result!.source).toBe('com.VCB');
    expect(result!.occurredAt).toBe('2026-11-29T12:40:00.000Z');
    expect(result!.rawText).toBe(
      'VCB Digibank\nTK 0011****1234 -85,000VND luc 19:40 29/11/2026',
    );
    expect(result!.externalRef).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.keys(result!).sort()).toEqual([
      'externalRef',
      'occurredAt',
      'rawText',
      'source',
    ]);
  });

  it('line body edge cases: CRLF, empty title, quotes, emoji, trailing blank line, inner newlines kept', async () => {
    const epochMs = Date.UTC(2026, 10, 29, 5, 15, 0);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.mservice.momotransfer',
      String(epochMs),
      '',
      'Bạn vừa thanh toán "Phở Bò" 🍜 -65,000đ',
      'Tại: Quán "Ông Bảy" — Quận 1',
      '',
    ].join('\r\n');

    const result = await parseCaptureLineBody(body);
    expect(result).not.toBeNull();
    expect(result!.source).toBe('com.mservice.momotransfer');
    expect(result!.occurredAt).toBe('2026-11-29T05:15:00.000Z');
    expect(result!.rawText).toBe(
      'Bạn vừa thanh toán "Phở Bò" 🍜 -65,000đ\nTại: Quán "Ông Bảy" — Quận 1',
    );
    expect(result!.externalRef).toMatch(/^[0-9a-f]{32}$/);
  });

  it('handles epoch seconds, ISO pass-through, and empty time line', async () => {
    const epochSec = Math.floor(Date.UTC(2026, 10, 29, 12, 40, 0) / 1000);
    const fromSec = await parseCaptureLineBody(
      `${CAPTURE_LINE_MAGIC}\ncom.VCB\n${epochSec}\nVCB\n-50,000VND`,
    );
    expect(fromSec?.occurredAt).toBe('2026-11-29T12:40:00.000Z');

    const fromIso = await parseCaptureLineBody(
      `${CAPTURE_LINE_MAGIC}\ncom.VCB\n2026-11-29T19:40\nVCB\n-50,000VND`,
    );
    expect(fromIso?.occurredAt).toBe('2026-11-29T19:40');

    const fromEmpty = await parseCaptureLineBody(
      `${CAPTURE_LINE_MAGIC}\ncom.VCB\n   \nVCB\n-50,000VND`,
    );
    expect(fromEmpty).not.toBeNull();
    expect(fromEmpty!.occurredAt).toBeUndefined();
    expect('occurredAt' in fromEmpty!).toBe(false);
  });

  it('returns null for a non-magic first line', async () => {
    expect(await parseCaptureLineBody('{"source":"shortcut","amount":50000}')).toBeNull();
    expect(await parseCaptureLineBody('cc-md2\ncom.VCB\n\nTitle\nBody')).toBeNull();
    expect(await parseCaptureLineBody('')).toBeNull();
  });

  it('produces a stable externalRef for the same body and changes it when only the time changes', async () => {
    const t1 = String(Date.UTC(2026, 10, 29, 12, 0, 0));
    const t2 = String(Date.UTC(2026, 10, 29, 12, 1, 0));

    const body1 = `${CAPTURE_LINE_MAGIC}\n${CAPTURE_TEST_SOURCE}\n${t1}\nTest\nHello`;
    const body2 = `${CAPTURE_LINE_MAGIC}\n${CAPTURE_TEST_SOURCE}\n${t2}\nTest\nHello`;

    const a = await parseCaptureLineBody(body1);
    const b = await parseCaptureLineBody(body1);
    const c = await parseCaptureLineBody(body2);

    expect(a?.externalRef).toBe(b?.externalRef);
    expect(a?.externalRef).not.toBe(c?.externalRef);
  });
});
