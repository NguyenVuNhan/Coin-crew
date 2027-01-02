import { sql } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import type { personalBankLines } from '@cc/api-db/schema';
import { addDaysUtc, timeBucket, type CaptureDraft } from '@cc/core';
import { foldVi, lineForServer, type BankCandidate, type CheckedLine } from '@cc/core-capture';
import {
  guessFromMemory,
  merchantKey,
  pairLines,
  walletForLine,
  type MemoryRow,
  type SavedReference,
} from '@cc/api-domain';
import { loadGroupRows } from './groupShares';

type Row = typeof personalBankLines.$inferSelect;
interface Item {
  id: string;
  refKey: string;
  status: string;
  draft: string | null;
  transactionId: string | null;
  importId: string | null;
  walletName: string | null;
}
interface RecordedPayment {
  recordingId: string;
  importId: string;
  refKey: string;
  paymentId: string;
  amount: number;
  status: string | null;
  revised: number;
  /** In no wallet yet, and still in a group where the person can link it. */
  unlinked: number;
}
interface Past {
  refKey: string;
  key: string | null;
  words: string | null;
  at: string;
  title: string | null;
}
const sender = (words: string) => foldVi(words).replace(/\d/g, '').trim();
const stamp = (date: string, time: string | null) =>
  date + 'T' + (!time ? '12:00:00' : time.length === 5 ? time + ':00' : time) + '+07:00';

export async function bankContext(db: Db, userId: string, importId: string, now: Date, rows: Row[], clues: boolean) {
  const dates = rows.map((r) => r.date).sort();
  const from = addDaysUtc(dates[0]!, -2);
  const to = addDaysUtc(dates.at(-1)!, 2);
  const keys = JSON.stringify(rows.map((r) => r.refKey));
  const shops = rows.filter((r) => r.kind === 'card' && r.direction === 'out').map((r) => merchantKey(r.words));
  const [transactions, items, groups, past, memory, payments] = await Promise.all([
    db.all<
      Omit<BankCandidate, 'kind' | 'group' | 'at' | 'hasTime' | 'editable'> & {
        editable: number;
        corrected: number;
        time: string | null;
        date: string;
      }
    >(sql`
      SELECT t.id, t.amount, w.currency, w.name AS walletName, t.wallet_id AS walletId,
        t.date, t.time, coalesce(nullif(t.note,''), c.name) AS title, t.category_id AS categoryId,
        CASE WHEN t.type IN ('income','transfer_in','sell') THEN 'in' ELSE 'out' END AS direction,
        t.type IN ('expense','income') AND t.parent_tx_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM personal_contract_loan_payments WHERE transaction_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM personal_contract_loan_disbursements WHERE transaction_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM personal_loan_payment_allocations WHERE transaction_id=t.id AND user_id=t.user_id)
          AND NOT EXISTS (SELECT 1 FROM personal_term_deposits WHERE user_id=t.user_id
            AND t.id IN (deposit_tx_id,principal_tx_id,interest_tx_id)) AS editable,
        EXISTS (SELECT 1 FROM personal_import_replaced r JOIN personal_planned_items p ON p.id=r.item_id AND p.user_id=r.user_id
          WHERE r.import_id=${importId} AND r.user_id=t.user_id AND p.transaction_id=t.id) AS corrected
      FROM personal_transactions t JOIN personal_wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
      LEFT JOIN personal_categories c ON c.id=t.category_id AND c.user_id=t.user_id
      WHERE t.user_id=${userId} AND t.date BETWEEN ${from} AND ${to}`),
    db.all<Item>(sql`SELECT p.id, p.ref_key AS refKey, p.status, t.id AS transactionId,
        CASE WHEN json_extract(p.meta,'$.bankWords') IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM personal_bank_lines l WHERE l.user_id=p.user_id AND l.item_id=p.id
            AND l.import_id=json_extract(p.meta,'$.importId') AND l.delete_after>${now.toISOString()}
        ) THEN json_replace(p.draft,'$.merchant',NULL) ELSE p.draft END AS draft,
        json_extract(p.meta,'$.importId') AS importId, w.name AS walletName
      FROM personal_planned_items p
      LEFT JOIN personal_transactions t ON t.user_id=p.user_id AND p.transaction_id=t.id
      LEFT JOIN personal_wallets w ON w.id=json_extract(p.draft,'$.walletId') AND w.user_id=p.user_id
      WHERE p.user_id=${userId} AND p.kind='capture' AND
        ((p.status='waiting' AND p.due_on BETWEEN ${from} AND ${to}) OR p.ref_key IN (SELECT value FROM json_each(${keys})))`),
    loadGroupRows(db, userId, { from, to }),
    db.all<Past>(sql`SELECT l.ref_key AS refKey,
        CASE WHEN l.import_id<>${importId} THEN
          CASE WHEN p.transaction_id IS NOT NULL THEN 'transaction:' || p.transaction_id
          ELSE l.match_kind || ':' || l.match_id END END AS key,
        l.date || 'T' || l.time AS at, CASE WHEN l.direction='in' THEN l.words END AS words,
        coalesce(nullif(t.note,''),c.name) AS title
      FROM personal_bank_lines l
      LEFT JOIN personal_planned_items p ON l.match_kind='item' AND p.id=l.match_id AND p.user_id=l.user_id
        AND p.status='confirmed'
      LEFT JOIN personal_transactions t ON t.user_id=l.user_id
        AND t.id=CASE WHEN l.match_kind='transaction' THEN l.match_id ELSE p.transaction_id END
      LEFT JOIN personal_categories c ON c.id=t.category_id AND c.user_id=l.user_id
      WHERE l.user_id=${userId} AND l.delete_after>${now.toISOString()} AND l.match_id IS NOT NULL
        AND l.overlap_keep IS NOT 0 AND ((l.import_id<>${importId} AND l.ref_key IN (SELECT value FROM json_each(${keys})))
        OR (${clues && rows.some((r) => r.direction === 'in') ? 1 : 0} AND l.direction='in' AND t.id IS NOT NULL))
      ORDER BY l.created_at,l.rowid`),
    shops.length
      ? db.all<MemoryRow & { merchantKey: string }>(sql`
      SELECT merchant_key AS merchantKey, bucket, category_id AS categoryId, nullif(wallet_id,'') AS walletId, count
      FROM personal_merchant_memory m JOIN personal_categories c ON c.id=m.category_id AND c.user_id=m.user_id
      WHERE m.user_id=${userId} AND merchant_key IN (SELECT value FROM json_each(${JSON.stringify(shops)}))`)
      : [],
    db.all<RecordedPayment>(sql`
      SELECT coalesce(json_extract(root.meta_json, '$.settlementId'), g.payment_id) AS recordingId,
        g.import_id AS importId, g.ref_key AS refKey, g.payment_id AS paymentId, g.amount, h.status,
        coalesce(h.amount_confirmed, g.amount) <> g.amount AS revised,
        gl.wallet_id IS NULL AND EXISTS (SELECT 1 FROM participants m JOIN trips tr ON tr.id=m.trip_id
          WHERE m.trip_id=g.trip_id AND m.user_id=g.user_id AND m.status='active' AND tr.delete_after IS NULL) AS unlinked
      FROM personal_import_group_payments g
      LEFT JOIN transactions root ON root.id=g.payment_id
      LEFT JOIN transactions h ON h.root_id=g.payment_id AND h.is_latest=1
      LEFT JOIN personal_group_links gl ON gl.user_id=g.user_id AND gl.root_id=g.payment_id
      WHERE g.user_id=${userId}`),
  ]);
  const candidates: BankCandidate[] = transactions.map(({ date, time, corrected, ...t }) => ({
    ...t,
    kind: 'transaction',
    editable: !!t.editable,
    group: null,
    at: stamp(date, time),
    hasTime: !!time,
  }));
  const refs = new Map<string, SavedReference>();
  for (const p of past) {
    if (p.key) refs.set(p.refKey, { origin: 'history', key: p.key });
  }
  const byRef = new Map(items.map((i) => [i.refKey, i]));
  for (const item of items) {
    if (item.status === 'waiting' && item.draft) {
      const d: CaptureDraft = JSON.parse(item.draft);
      const ms = Date.parse(d.occurredAt);
      if (!Number.isFinite(ms)) continue;
      const at = new Date(ms + 7 * 3600000).toISOString().slice(0, 19) + '+07:00';
      candidates.push({
        kind: 'item',
        id: item.id,
        amount: d.amount ?? 0,
        currency: d.currency ?? 'VND',
        walletId: d.walletId,
        walletName: item.walletName,
        at,
        hasTime: d.time !== null && d.occurredAt.includes('T'),
        direction: d.type === 'income' || d.type === 'sell' ? 'in' : 'out',
        title: d.merchant,
        categoryId: d.categoryId,
        group: null,
        editable: false,
      });
      refs.set(item.refKey, { origin: 'inbox', key: 'item:' + item.id });
    } else if (item.status === 'confirmed' && item.transactionId) {
      refs.set(item.refKey, { origin: 'inbox', key: 'transaction:' + item.transactionId });
    } else {
      // Dismissed and deleted records release this reference for a new save.
      refs.delete(item.refKey);
    }
  }
  for (const g of groups) {
    if (!(g.source === 'expense' && g.iPaid) && g.source !== 'payment') continue;
    candidates.push({
      kind: g.source === 'expense' ? 'group_expense' : 'group_payment',
      id: g.rootId,
      amount: g.total,
      currency: 'VND',
      walletId: g.link?.walletId ?? null,
      at: stamp(g.date, null),
      hasTime: false,
      direction: g.iPaid ? 'out' : 'in',
      title: g.title,
      categoryId: g.link?.categoryId ?? null,
      walletName: null,
      editable: false,
      group: { tripId: g.tripId, name: g.tripName, share: g.myShare },
    });
  }
  const corrected = new Set(transactions.filter((t) => t.corrected).map((t) => t.id));
  return { candidates, corrected, refs, byRef, memory, past, importId, ...settlements(payments) };
}

/**
 * What "paid back" recorded, per line reference. Each recording (one payment or settlement) counts for itself, so
 * a payment taken back and recorded again settles the line. A full recording wins over a partial one.
 */
function settlements(rows: RecordedPayment[]) {
  const recordings = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.recordingId + ' ' + r.refKey;
    recordings.set(key, [...(recordings.get(key) ?? []), r]);
  }
  const settled = new Map<
    string,
    { full: boolean; amount: number; paymentId: string | null; importId: string; unlinked: string[] }
  >();
  for (const recording of recordings.values()) {
    const openRows = recording.filter((r) => r.status === 'confirmed');
    const open = openRows.length;
    const { refKey, paymentId, importId } = recording[0]!;
    if (!open || settled.get(refKey)?.full) continue;
    settled.set(refKey, {
      full: open === recording.length && !recording.some((r) => r.revised),
      amount: recording.reduce((sum, r) => sum + r.amount, 0),
      paymentId: recording.length === 1 ? paymentId : null,
      importId,
      unlinked: openRows.filter((r) => r.unlinked).map((r) => r.paymentId),
    });
  }
  // A recorded payment settles its own line and matches no other.
  return { settled, recorded: new Set(rows.map((r) => r.paymentId)) };
}

export type BankContext = Awaited<ReturnType<typeof bankContext>>;

export function compare(
  rows: Row[],
  accounts: { source: string; last4: string; walletId: string }[],
  ctx: BankContext,
  clues: boolean,
): CheckedLine[] {
  const input = rows.map((r) => ({
    id: r.id,
    walletId: walletForLine(r, accounts),
    chosen: r.chosen,
    keepMine: r.keepMine,
    notSame: JSON.parse(r.notSame),
    line: lineForServer({ ...r, doubts: JSON.parse(r.doubts) }, r.refKey),
  }));
  // Folding is slow, so do it once per earlier line and not once per pair.
  const senders = new Map<string, Past[]>();
  for (const p of clues ? [...ctx.past].sort((a, b) => b.at.localeCompare(a.at)) : []) {
    if (!p.title || !p.words) continue;
    const key = sender(p.words);
    senders.set(key, senders.get(key) ?? []);
    senders.get(key)!.push(p);
  }
  const paired = new Map(
    pairLines(
      input.filter((l) => !ctx.settled.has(l.line.refKey)),
      ctx.candidates.filter((c) => c.kind !== 'group_payment' || !ctx.recorded.has(c.id)),
      ctx.refs,
    ).map((p) => [p.id, p]),
  );
  return input.map(({ id }, i) => {
    let pair = paired.get(id);
    if (!pair) {
      const { line } = input[i]!;
      const { full, paymentId, amount } = ctx.settled.get(line.refKey)!;
      const agrees = line.direction === 'in' && line.currency === 'VND' && amount === line.amount;
      pair = {
        id,
        state: full && agrees && !line.doubts.length ? 'matched' : 'unsure',
        match: ctx.candidates.find((c) => c.kind === 'group_payment' && c.id === paymentId) ?? null,
        options: [],
      };
    }
    const { line, walletId } = input[i]!;
    const row = rows[i]!;
    const item = ctx.byRef.get(line.refKey);
    const paid = ctx.settled.get(line.refKey);
    row.walletId = walletId;
    row.state = pair.state;
    row.matchKind = pair.match?.kind ?? null;
    row.matchId = pair.match?.id ?? null;
    const result: CheckedLine = {
      ...line,
      ...pair,
      walletId,
      usual: null,
      before: null,
      nearby: [],
      added:
        (!!item?.transactionId && item.importId === ctx.importId && item.transactionId === row.matchId) ||
        (!!paid?.full && paid.importId === ctx.importId && row.state === 'matched'),
      corrected: row.matchKind === 'transaction' && ctx.corrected.has(row.matchId!),
      ...(paid?.unlinked.length ? { unlinkedPayments: paid.unlinked } : {}),
    };
    if (line.kind === 'card' && line.direction === 'out') {
      const shop = merchantKey(line.words);
      const { clue } = guessFromMemory(
        ctx.memory.filter((m) => m.merchantKey === shop),
        timeBucket(line.time),
      );
      if (clue) result.usual = { categoryId: clue.categoryId, count: clue.total };
    }
    if (!clues) return result;
    if (line.direction === 'in' && sender(line.words)) {
      const previous = senders.get(sender(line.words))?.find((p) => p.at < line.date + 'T' + line.time);
      if (previous?.title) result.before = { title: previous.title };
    }
    const ms = Date.parse(stamp(line.date, line.time));
    const distance = (c: BankCandidate) => Math.abs(Date.parse(c.at) - ms);
    result.nearby = ctx.candidates
      .filter(
        (c) =>
          c.kind === 'transaction' &&
          c.hasTime &&
          c.title &&
          c.id !== row.matchId &&
          c.at.startsWith(line.date) &&
          distance(c) <= 3 * 3600000,
      )
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, 3)
      .map((c) => ({ title: c.title!, time: c.at.slice(11, 16) }));
    return result;
  });
}
