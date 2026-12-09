import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { captureSamples } from '@cc/api-db/schema';
import { newId } from '@cc/api-util/ids';
import {
  fingerprintOf,
  maskCaptureText,
  normaliseCaptureText,
  skeletonOf,
  tokenizeCapture,
} from '@cc/core';

/**
 * Build an idempotent insert statement for a masked, anonymous capture layout sample.
 * Deduplicated on `(source, fingerprint, reason)` via `ON CONFLICT DO NOTHING`.
 */
export function sampleInsertStmt(
  db: Db,
  args: {
    source: string;
    text: string;
    reason: 'unknown' | 'corrected';
    correctedFields?: string[];
    now: string;
  },
): BatchItem<'sqlite'> {
  const maskedText = maskCaptureText(args.text, 'sample');
  const fingerprint = fingerprintOf(
    args.source,
    skeletonOf(tokenizeCapture(normaliseCaptureText(null, args.text))),
  );
  const correctedFieldsJson =
    args.correctedFields && args.correctedFields.length > 0
      ? JSON.stringify(args.correctedFields)
      : null;

  return db
    .insert(captureSamples)
    .values({
      id: newId(),
      source: args.source,
      fingerprint,
      maskedText,
      reason: args.reason,
      correctedFields: correctedFieldsJson,
      createdAt: args.now,
      deliveredAt: null,
    })
    .onConflictDoNothing({
      target: [captureSamples.source, captureSamples.fingerprint, captureSamples.reason],
    }) as unknown as BatchItem<'sqlite'>;
}
