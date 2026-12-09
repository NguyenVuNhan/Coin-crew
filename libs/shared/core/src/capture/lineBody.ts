import type { CaptureItemInput } from '../api-types';

export const CAPTURE_LINE_MAGIC = 'cc-md1';
export const CAPTURE_TEST_SOURCE = 'cc.test';

const EPOCH_SECONDS_RE = /^\d{10}$/;
const EPOCH_MS_RE = /^\d{13}$/;

async function sha256Hex32(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += view[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function parseTimeLine(timeLine: string): string | undefined {
  if (timeLine.length === 0) return undefined;
  if (EPOCH_SECONDS_RE.test(timeLine)) {
    const dt = new Date(Number(timeLine) * 1000);
    return Number.isNaN(dt.getTime()) ? timeLine : dt.toISOString();
  }
  if (EPOCH_MS_RE.test(timeLine)) {
    const dt = new Date(Number(timeLine));
    return Number.isNaN(dt.getTime()) ? timeLine : dt.toISOString();
  }
  return timeLine;
}

/**
 * Parse a MacroDroid line-based capture body:
 *   Line 1: cc-md1
 *   Line 2: app package (source)
 *   Line 3: notification time (epoch seconds/ms, ISO string, or empty)
 *   Line 4: notification title (may be empty)
 *   Lines 5+: notification text (inner newlines preserved)
 *
 * Returns null if line 1 is not `cc-md1`.
 */
export async function parseCaptureLineBody(
  body: string,
): Promise<CaptureItemInput | null> {
  const normalized = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== CAPTURE_LINE_MAGIC) {
    return null;
  }

  const source = (lines[1] ?? '').trim();
  const timeLine = (lines[2] ?? '').trim();
  const title = (lines[3] ?? '').trim();
  const text = lines.slice(4).join('\n').trimEnd();

  const rawText =
    title.length > 0 && text.length > 0
      ? `${title}\n${text}`
      : title.length > 0
        ? title
        : text;

  const occurredAt = parseTimeLine(timeLine);
  const externalRef = await sha256Hex32(`${source}\n${timeLine}\n${title}\n${text}`);

  return {
    source,
    externalRef,
    ...(rawText.length > 0 ? { rawText } : {}),
    ...(occurredAt !== undefined ? { occurredAt } : {}),
  };
}
