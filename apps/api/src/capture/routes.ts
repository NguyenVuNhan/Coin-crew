import { Hono } from 'hono';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { ApiError } from '@cc/api-util/errors';
import { CAPTURE_LINE_MAGIC } from '@cc/core-capture';
import { parseAmountField, parseCaptureLineBody, type CaptureItemInput } from '@cc/api-domain';
import { authenticateCaptureKey } from '../personal/captureKeys';
import { isUnpickedCaptureApp } from './consent';
import { ingestCapture, parseOccurredAt } from './ingest';

const MAX_BODY_BYTES = 8 * 1024;
const MAX_RAW_TEXT_CHARS = 2000;
const CURRENCY_RE = /^[A-Za-z]{2,10}$/;
/** A MacroDroid magic-text token left unfilled, e.g. `{not_app_package}` from "Test actions". */
const UNFILLED_TOKEN_RE = /^[{\[][a-z_=]+[}\]]$/i;

function parseAndValidateCaptureBody(
  raw: Record<string, unknown>,
): CaptureItemInput {
  if (typeof raw.source !== 'string' || raw.source.trim().length === 0 || raw.source.trim().length > 100) {
    throw new ApiError('BAD_INPUT', 400, 'Thiếu hoặc sai trường source.');
  }
  const source = raw.source.trim();

  const rawTextVal = raw.rawText !== undefined ? raw.rawText : raw.raw_text;
  let rawText: string | undefined;
  if (rawTextVal !== undefined && rawTextVal !== null) {
    if (typeof rawTextVal !== 'string') {
      throw new ApiError('BAD_INPUT', 400, 'Trường rawText phải là chuỗi.');
    }
    if (rawTextVal.length > MAX_RAW_TEXT_CHARS) {
      throw new ApiError('BAD_INPUT', 400, 'Trường rawText quá dài (tối đa 2000 ký tự).');
    }
    if (rawTextVal.trim().length > 0) {
      rawText = rawTextVal;
    }
  }

  const extRefVal = raw.externalRef !== undefined ? raw.externalRef : raw.external_ref;
  let externalRef: string | undefined;
  if (extRefVal !== undefined && extRefVal !== null) {
    if (typeof extRefVal !== 'string' || extRefVal.trim().length > 200) {
      throw new ApiError('BAD_INPUT', 400, 'Trường externalRef không hợp lệ.');
    }
    if (extRefVal.trim().length > 0) {
      externalRef = extRefVal.trim();
    }
  }

  let currency: string | undefined;
  if (raw.currency !== undefined && raw.currency !== null) {
    if (typeof raw.currency !== 'string' || !CURRENCY_RE.test(raw.currency.trim())) {
      throw new ApiError('BAD_INPUT', 400, 'Trường currency không hợp lệ.');
    }
    currency = raw.currency.trim().toUpperCase();
  }

  let amount: string | number | undefined;
  if (raw.amount !== undefined && raw.amount !== null) {
    if (typeof raw.amount !== 'string' && typeof raw.amount !== 'number') {
      throw new ApiError('BAD_INPUT', 400, 'Trường amount không hợp lệ.');
    }
    const parsedAmount = parseAmountField(raw.amount, currency ?? 'VND');
    if (parsedAmount === null || parsedAmount <= 0) {
      throw new ApiError('BAD_INPUT', 400, 'Trường amount phải là số dương.');
    }
    amount = raw.amount;
  }

  if (rawText === undefined && amount === undefined) {
    throw new ApiError('BAD_INPUT', 400, 'Cần có trường rawText hoặc amount.');
  }

  const occurredVal = raw.occurredAt !== undefined ? raw.occurredAt : raw.occurred_at;
  let occurredAt: string | undefined;
  if (occurredVal !== undefined && occurredVal !== null) {
    if (typeof occurredVal !== 'string' || parseOccurredAt(occurredVal) === null) {
      throw new ApiError('BAD_INPUT', 400, 'Trường occurredAt không hợp lệ.');
    }
    occurredAt = occurredVal.trim();
  }

  let merchant: string | undefined;
  if (raw.merchant !== undefined && raw.merchant !== null) {
    if (typeof raw.merchant !== 'string' || raw.merchant.trim().length > 300) {
      throw new ApiError('BAD_INPUT', 400, 'Trường merchant không hợp lệ.');
    }
    if (raw.merchant.trim().length > 0) {
      merchant = raw.merchant.trim();
    }
  }

  const walletHintVal = raw.walletHint !== undefined ? raw.walletHint : raw.wallet_hint;
  let walletHint: string | undefined;
  if (walletHintVal !== undefined && walletHintVal !== null) {
    if (typeof walletHintVal !== 'string' || walletHintVal.trim().length > 100) {
      throw new ApiError('BAD_INPUT', 400, 'Trường walletHint không hợp lệ.');
    }
    if (walletHintVal.trim().length > 0) {
      walletHint = walletHintVal.trim();
    }
  }

  let direction: 'out' | 'in' | undefined;
  if (raw.direction !== undefined && raw.direction !== null) {
    if (raw.direction !== 'out' && raw.direction !== 'in') {
      throw new ApiError('BAD_INPUT', 400, 'Trường direction phải là out hoặc in.');
    }
    direction = raw.direction;
  }

  return {
    source,
    ...(rawText !== undefined ? { rawText } : {}),
    ...(externalRef !== undefined ? { externalRef } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(currency !== undefined ? { currency } : {}),
    ...(occurredAt !== undefined ? { occurredAt } : {}),
    ...(merchant !== undefined ? { merchant } : {}),
    ...(walletHint !== undefined ? { walletHint } : {}),
    ...(direction !== undefined ? { direction } : {}),
  };
}

export function captureRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: <= 15 (happy path), <= 4 (OTP ignored)
  app.post('/capture/items', async (c) => {
    const contentLength = c.req.header('Content-Length');
    if (contentLength !== undefined) {
      const declared = Number(contentLength);
      if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
        throw new ApiError('TOO_LARGE', 413, 'Nội dung quá lớn (tối đa 8 KB).');
      }
    }

    const rawTextBody = await c.req.text();
    if (new TextEncoder().encode(rawTextBody).byteLength > MAX_BODY_BYTES) {
      throw new ApiError('TOO_LARGE', 413, 'Nội dung quá lớn (tối đa 8 KB).');
    }

    const strippedBody = rawTextBody.replace(/^\uFEFF/, '').trimStart();
    let rawBody: Record<string, unknown>;
    if (
      strippedBody.startsWith(`${CAPTURE_LINE_MAGIC}\n`) ||
      strippedBody.startsWith(`${CAPTURE_LINE_MAGIC}\r\n`) ||
      strippedBody.startsWith(`${CAPTURE_LINE_MAGIC}\r`)
    ) {
      const parsedLine = await parseCaptureLineBody(strippedBody);
      if (!parsedLine) {
        throw new ApiError('BAD_INPUT', 400, 'Dữ liệu dòng không hợp lệ.');
      }
      if (UNFILLED_TOKEN_RE.test(parsedLine.source)) {
        throw new ApiError(
          'BAD_INPUT',
          400,
          'Thiếu thông tin thông báo (macro chạy thử không có thông báo).',
        );
      }
      // A forwarded notification is never refused for length: MacroDroid does not retry a 4xx.
      if (parsedLine.rawText !== undefined && parsedLine.rawText.length > MAX_RAW_TEXT_CHARS) {
        parsedLine.rawText = parsedLine.rawText.slice(0, MAX_RAW_TEXT_CHARS);
      }
      rawBody = parsedLine as unknown as Record<string, unknown>;
    } else {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawTextBody);
      } catch {
        throw new ApiError('BAD_INPUT', 400, 'Dữ liệu JSON không hợp lệ.');
      }

      if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
        throw new ApiError('BAD_INPUT', 400, 'Dữ liệu JSON không hợp lệ.');
      }
      rawBody = parsedJson as Record<string, unknown>;
    }

    const input = parseAndValidateCaptureBody(rawBody);
    const db = getDb(c.env);
    const owner = await authenticateCaptureKey(db, c.req.header('Authorization'));
    // Dropped before rate limits or any storage: nothing from an app the owner didn't pick is kept.
    if (await isUnpickedCaptureApp(db, owner.userId, input.source)) {
      return c.json({ id: null, duplicate: false, ignored: true }, 200);
    }
    const result = await ingestCapture(db, owner, input, new Date());

    return c.json(result, 200);
  });

  return app;
}
