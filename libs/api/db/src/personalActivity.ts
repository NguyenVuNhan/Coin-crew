import type {
  BatchSnapshot,
  PersonalActivityAction,
  PersonalActivityDetails,
  PersonalActivityOrigin,
} from '@cc/core';
import type { BatchItem } from 'drizzle-orm/batch';
import { sql } from 'drizzle-orm';
import { newId } from '@cc/api-util/ids';
import type { Db } from './client';
import { personalActivity } from './schema';

const MAX_BATCH_PREVIEW = 20;

export interface PersonalActivityInsert {
  id?: string;
  userId: string;
  action: PersonalActivityAction;
  origin: PersonalActivityOrigin;
  transactionId?: string | null;
  batchRef?: string | null;
  details: PersonalActivityDetails;
  device: string | null;
  now: string;
}

export function personalActivityStmt(db: Db, row: PersonalActivityInsert): BatchItem<'sqlite'> {
  return db.insert(personalActivity).values({
    id: row.id ?? newId(),
    userId: row.userId,
    action: row.action,
    origin: row.origin,
    transactionId: row.transactionId ?? null,
    batchRef: row.batchRef ?? null,
    detailsJson: JSON.stringify(row.details),
    actorDevice: row.device,
    createdAt: row.now,
  });
}

/**
 * Upsert on (user_id, batch_ref) for `batch_added`: adds count, sums totals per currency,
 * appends preview up to 20 items, keeps the existing label if set, and preserves id and created_at.
 */
export function personalBatchActivityStmt(
  db: Db,
  row: PersonalActivityInsert & { batchRef: string; details: { batch: BatchSnapshot } },
): BatchItem<'sqlite'> {
  const details: PersonalActivityDetails = {
    ...row.details,
    batch: {
      ...row.details.batch,
      preview: row.details.batch.preview.slice(0, MAX_BATCH_PREVIEW),
    },
  };

  return db
    .insert(personalActivity)
    .values({
      id: row.id ?? newId(),
      userId: row.userId,
      action: row.action,
      origin: row.origin,
      transactionId: row.transactionId ?? null,
      batchRef: row.batchRef,
      detailsJson: JSON.stringify(details),
      actorDevice: row.device,
      createdAt: row.now,
    })
    .onConflictDoUpdate({
      target: [personalActivity.userId, personalActivity.batchRef],
      targetWhere: sql`${personalActivity.batchRef} IS NOT NULL AND ${personalActivity.action} = 'batch_added'`,
      set: {
        detailsJson: sql`json_set(
          ${personalActivity.detailsJson},
          '$.batch.count',
          COALESCE(json_extract(${personalActivity.detailsJson}, '$.batch.count'), 0)
            + COALESCE(json_extract(excluded.details_json, '$.batch.count'), 0),
          '$.batch.totals',
          json(COALESCE(
            (
              SELECT json_group_array(json_object('currency', currency, 'amount', total_amount))
              FROM (
                SELECT currency, SUM(amount) AS total_amount
                FROM (
                  SELECT
                    json_extract(value, '$.currency') AS currency,
                    json_extract(value, '$.amount') AS amount
                  FROM json_each(${personalActivity.detailsJson}, '$.batch.totals')
                  UNION ALL
                  SELECT
                    json_extract(value, '$.currency') AS currency,
                    json_extract(value, '$.amount') AS amount
                  FROM json_each(excluded.details_json, '$.batch.totals')
                )
                GROUP BY currency
                ORDER BY currency
              )
            ),
            '[]'
          )),
          '$.batch.preview',
          json(COALESCE(
            (
              SELECT json_group_array(json(item))
              FROM (
                SELECT item
                FROM (
                  SELECT 0 AS src, CAST(key AS INTEGER) AS idx, value AS item
                  FROM json_each(${personalActivity.detailsJson}, '$.batch.preview')
                  UNION ALL
                  SELECT 1 AS src, CAST(key AS INTEGER) AS idx, value AS item
                  FROM json_each(excluded.details_json, '$.batch.preview')
                )
                ORDER BY src, idx
                LIMIT ${MAX_BATCH_PREVIEW}
              )
            ),
            '[]'
          )),
          '$.batch.label',
          COALESCE(
            json_extract(${personalActivity.detailsJson}, '$.batch.label'),
            json_extract(excluded.details_json, '$.batch.label')
          )
        )`,
      },
    });
}
