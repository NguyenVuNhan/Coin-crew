import { transactionReference } from './depositReference';
import { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import type { AppBindings } from "@cc/api-db/env";
import { getDb } from "@cc/api-db/client";
import {
  personalAssets,
  personalCategories,
  personalLoanPaymentAllocations,
  personalTags,
  personalTransactionFx,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from "@cc/api-db/schema";
import { getSessionUser } from "@cc/api-auth/session";
import { requirePersonal } from "@cc/api-auth/personal";
import { ApiError } from "@cc/api-util/errors";
import { nowIso } from "@cc/api-util/ids";
import { requestToday } from "@cc/api-util/today";
import {
  buildLinkedEntryRef,
  compareListRows,
  compareRecentRows,
  createGroupWalletResolver,
  filterGroupRows,
  groupRowEffect,
  groupRowsTotals,
  isBeforeStart,
  loanPaybacks,
  matchesNote,
  reportableAmount,
  depositRefOf,
  newestListRows,
  TERM_DEPOSIT_CATEGORY_KEY,
  type CountedRow,
  type CurrencyCode,
  type EntryFx,
  type EntryView,
  type FxRateMode,
  type FxRateSource,
  type GroupRow,
  type LinkedParentRow,
  type ListQuery,
  type ListResponse,
  type ListRow,
  type PersonalEntryType,
  type PersonalSummary,
  CLIENT_DATE_HEADER,
} from '@cc/core';
import { sumCounted, vndTotal } from '@cc/api-domain';
import { loadGroupSettings } from "./groupShares";
import { loadCachedGroupRows } from "./tripCache";
import { loadCachedWalletsSummary } from "./wallets";
import { loadPersonRows } from "./personRows";
import { requireDate } from "./validate";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_RANGE_DAYS = 366;
const loanAllocationJoin = and(
  eq(personalLoanPaymentAllocations.userId, personalTransactions.userId),
  eq(personalLoanPaymentAllocations.transactionId, personalTransactions.id),
);

function monthBounds(month: string): { from: string; to: string } {
  if (!MONTH_RE.test(month)) {
    throw new ApiError("VALIDATION", 422, "Invalid month");
  }
  const year = Number(month.slice(0, 4));
  const mon = Number(month.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function parseListPeriod(query: {
  month: string | undefined;
  from: string | undefined;
  to: string | undefined;
}): { from: string; to: string } {
  if (query.month !== undefined) {
    if (query.from !== undefined || query.to !== undefined) {
      throw new ApiError("VALIDATION", 422, "Provide either month or from/to");
    }
    return monthBounds(query.month);
  }
  if (query.from === undefined || query.to === undefined) {
    throw new ApiError("VALIDATION", 422, "Provide month or from/to");
  }
  const from = requireDate(query.from);
  const to = requireDate(query.to);
  if (from > to) {
    throw new ApiError("VALIDATION", 422, "Invalid date range");
  }
  const diffDays =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000;
  if (diffDays > MAX_RANGE_DAYS) {
    throw new ApiError("VALIDATION", 422, "Date range exceeds 366 days");
  }
  return { from, to };
}

type ListTypeParam = NonNullable<ListQuery["type"]> | "group";

function parseListType(raw: string | undefined): ListTypeParam | undefined {
  if (raw === undefined) return undefined;
  if (
    raw === "expense" ||
    raw === "income" ||
    raw === "transfer" ||
    raw === "person" ||
    raw === "trade" ||
    raw === "group"
  ) {
    return raw;
  }
  throw new ApiError("VALIDATION", 422, "Invalid type");
}

function parseGroupsParam(raw: string | undefined): ListQuery["groups"] {
  if (raw === undefined) return undefined;
  if (raw === "show" || raw === "hide") return raw;
  throw new ApiError("VALIDATION", 422, "Invalid groups");
}

function toCountedRow(row: ListRow): CountedRow {
  if (row.kind === "person") {
    return { currency: row.currency, signedAmount: -row.share, counted: true };
  }
  return toCountedEntry(row.entry, row.entry.currency);
}

function toCountedEntry(
  entry: Pick<EntryView, "amount" | "reportAmount" | "excludeFromReports"> & { type: string },
  currency: CurrencyCode,
): CountedRow {
  const isTrade = entry.type === "buy" || entry.type === "sell";
  const isOut = entry.type === "expense" || entry.type === "transfer_out";
  const amount = entry.reportAmount ?? entry.amount;
  const included = entry.reportAmount === undefined ? !entry.excludeFromReports : entry.reportAmount > 0;
  return {
    currency,
    signedAmount: isOut ? -amount : amount,
    counted: included && !isTrade,
  };
}

export function listRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get("/me/personal/transactions", requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    // `recent=N`: "Giao dịch gần đây" wants the newest activity across all months, not one month by date.
    const recentRaw = c.req.query("recent");
    const recentParsed =
      recentRaw === undefined ? undefined : Number.parseInt(recentRaw, 10);
    if (
      recentParsed !== undefined &&
      (!Number.isSafeInteger(recentParsed) ||
        recentParsed < 1 ||
        recentParsed > 20)
    ) {
      throw new ApiError("VALIDATION", 422, "Invalid recent");
    }
    const recent = recentParsed;
    const rule = c.req.query("rule")?.trim() || undefined;
    const hasPeriod =
      c.req.query("month") !== undefined ||
      c.req.query("from") !== undefined ||
      c.req.query("to") !== undefined;
    const { from, to } =
      recent !== undefined || (rule !== undefined && !hasPeriod)
        ? { from: "0000-01-01", to: "9999-12-31" }
        : parseListPeriod({
            month: c.req.query("month"),
            from: c.req.query("from"),
            to: c.req.query("to"),
          });
    const walletId = c.req.query("walletId") || undefined;
    const categoryId = c.req.query("categoryId") || undefined;
    const assetId = c.req.query("assetId") || undefined;
    const tagId = c.req.query("tagId") || undefined;
    const tripId = c.req.query("tripId") || undefined;
    const groups = parseGroupsParam(c.req.query("groups"));
    const showGroups = groups === "show";
    const type = parseListType(c.req.query("type"));
    const rawQ = c.req.query("q");
    const qTerm =
      rawQ !== undefined && rawQ.trim().length > 0 ? rawQ.trim() : undefined;

    const db = getDb(c.env);

    if (assetId) {
      const assetRow = await db
        .select({ id: personalAssets.id })
        .from(personalAssets)
        .where(
          and(
            eq(personalAssets.id, assetId),
            eq(personalAssets.userId, user.id),
          ),
        )
        .get();
      if (!assetRow) {
        throw new ApiError("NOT_FOUND", 404, "Asset not found");
      }
    }

    const walletRows = await db
      .select({
        id: personalWallets.id,
        currency: personalWallets.currency,
        startDate: personalWallets.startDate,
        isDefault: personalWallets.isDefault,
        kind: personalWalletSettings.kind,
        archivedAt: personalWalletSettings.archivedAt,
      })
      .from(personalWallets)
      .leftJoin(
        personalWalletSettings,
        eq(personalWalletSettings.walletId, personalWallets.id),
      )
      .where(eq(personalWallets.userId, user.id))
      .all();

    const walletMap = new Map(
      walletRows.map((w) => [
        w.id,
        {
          id: w.id,
          currency: w.currency as CurrencyCode,
          startDate: w.startDate,
          isDefault: w.isDefault === 1,
        },
      ]),
    );
    const defaultWalletId =
      walletRows.find((w) => w.isDefault === 1)?.id ?? null;

    const rows: ListRow[] = [];

    // Filtering by a group shows that group's rows only: personal entries belong to no group.
    if (type !== "person" && type !== "group" && !tripId) {
      const conditions = [
        eq(personalTransactions.userId, user.id),
        gte(personalTransactions.date, from),
        lte(personalTransactions.date, to),
      ];

      if (walletId) {
        conditions.push(eq(personalTransactions.walletId, walletId));
        conditions.push(
          sql`(${personalTransactions.parentTxId} IS NULL OR NOT EXISTS (SELECT 1 FROM personal_transactions p WHERE p.id = ${personalTransactions.parentTxId} AND p.user_id = ${personalTransactions.userId} AND p.wallet_id = ${personalTransactions.walletId}))`,
        );
      } else {
        conditions.push(
          sql`(${personalTransactions.parentTxId} IS NULL OR NOT EXISTS (SELECT 1 FROM personal_transactions p WHERE p.id = ${personalTransactions.parentTxId} AND p.user_id = ${personalTransactions.userId}))`,
        );
      }
      if (categoryId) {
        conditions.push(
          or(
            eq(personalTransactions.categoryId, categoryId),
            sql`${personalTransactions.categoryId} IN (SELECT id FROM personal_categories WHERE parent_id = ${categoryId} AND user_id = ${user.id})`,
          )!,
        );
      }
      if (assetId) {
        conditions.push(eq(personalTransactions.assetId, assetId));
      }
      if (tagId) {
        conditions.push(
          sql`${personalTransactions.id} IN (SELECT transaction_id FROM personal_transaction_tags WHERE tag_id = ${tagId})`,
        );
      }
      if (rule) {
        const escapedRule = rule.replace(/[\\%_]/g, "\\$&");
        conditions.push(eq(personalTransactions.source, "recurring"));
        conditions.push(
          sql`${personalTransactions.externalRef} LIKE ${`${escapedRule}:%`} ESCAPE '\\'`,
        );
      }
      // A saving's first payment and returned principal are own money moving: transfers, not income or spending.
      const opening = sql`(${personalTransactions.type} = 'expense' AND ${personalTransactions.excludeFromReports} = 1 AND coalesce(${personalTransactions.categoryId}, '') = ${`${user.id}:${TERM_DEPOSIT_CATEGORY_KEY}`})`;
      const principal = sql`coalesce(${personalTransactions.externalRef}, '') LIKE 'deposit:%:principal'`;
      if (type === "expense") {
        conditions.push(eq(personalTransactions.type, "expense"), sql`NOT ${opening}`);
      } else if (type === "income") {
        conditions.push(eq(personalTransactions.type, "income"), sql`NOT (${principal})`);
      } else if (type === "transfer") {
        conditions.push(
          or(inArray(personalTransactions.type, ["transfer_out", "transfer_in"]), opening, principal)!,
        );
      } else if (type === "trade") {
        conditions.push(inArray(personalTransactions.type, ["buy", "sell"]));
      }

      const selectEntries = () => db
        .select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          categoryId: personalTransactions.categoryId,
          assetId: personalTransactions.assetId,
          quantity: personalTransactions.quantity,
          transferId: personalTransactions.transferId,
          parentTxId: personalTransactions.parentTxId,
          counterpartWalletId: sql<
            string | null
          >`(SELECT pt2.wallet_id FROM personal_transactions pt2 WHERE pt2.transfer_id = personal_transactions.transfer_id AND pt2.id <> personal_transactions.id LIMIT 1)`,
          cashWalletId: sql<
            string | null
          >`CASE WHEN ${personalTransactions.parentTxId} IS NULL THEN (SELECT leg.wallet_id FROM personal_transactions leg WHERE leg.parent_tx_id = personal_transactions.id AND leg.user_id = personal_transactions.user_id AND leg.type = CASE WHEN personal_transactions.type = 'sell' THEN 'transfer_in' ELSE 'transfer_out' END AND leg.wallet_id <> personal_transactions.wallet_id LIMIT 1) ELSE NULL END`,
          date: personalTransactions.date,
          time: personalTransactions.time,
          note: personalTransactions.note,
          excludeFromReports: personalTransactions.excludeFromReports,
          source: personalTransactions.source,
          externalRef: transactionReference,
          createdAt: personalTransactions.createdAt,
          allocation: personalLoanPaymentAllocations,
        })
        .from(personalTransactions)
        .leftJoin(personalLoanPaymentAllocations, loanAllocationJoin)
        .orderBy(desc(personalTransactions.createdAt), asc(personalTransactions.id));
      const entryRows = await selectEntries()
        .where(and(...conditions))
        // A saving writes up to three rows at once and its two returned parts count once: read enough to keep both.
        .limit(recent === undefined ? -1 : recent * 3)
        .all();

      if (recent !== undefined) {
        const missing = new Map<string, string>();
        for (const row of entryRows) {
          const ref = depositRefOf({ ...row, type: row.type as PersonalEntryType, excludeFromReports: !!row.excludeFromReports });
          if (!ref?.id) continue;
          if (!missing.delete(ref.id)) missing.set(ref.id, row.id);
        }
        if (missing.size) {
          // Apply the same filters to older siblings. One JSON parameter keeps large filters below D1's bind limit.
          const siblings = await selectEntries().where(and(...conditions, sql`${personalTransactions.id} IN (
            SELECT other.id FROM personal_term_deposits d
            JOIN personal_transactions selected ON selected.user_id = d.user_id
              AND selected.id IN (d.principal_tx_id, d.interest_tx_id)
            JOIN personal_transactions other ON other.user_id = d.user_id
              AND other.id IN (d.principal_tx_id, d.interest_tx_id) AND other.id <> selected.id
              AND other.wallet_id = selected.wallet_id AND other.date = selected.date
            WHERE d.user_id = ${user.id} AND selected.id IN (SELECT value FROM json_each(${JSON.stringify([...missing.values()])}))
          )`)).all();
          entryRows.push(...siblings);
        }
      }

      const tagsByTx = new Map<string, string[]>();
      const fxByTx = new Map<string, EntryFx>();
      let linkedParentById = new Map<string, LinkedParentRow>();
      if (entryRows.length > 0) {
        const entryIdSet = new Set(entryRows.map((e) => e.id));
        const metadataFilter = recent === undefined ? and(...conditions)
          : sql`${personalTransactions.id} IN (SELECT value FROM json_each(${JSON.stringify([...entryIdSet])}))`;
        const parentIds = [
          ...new Set(entryRows.flatMap((e) => (e.parentTxId ? [e.parentTxId] : []))),
        ];
        const loadLinkedParents = async () => {
          const map = new Map<string, LinkedParentRow>();
          for (let i = 0; i < parentIds.length; i += 90) {
            const chunk = await db
              .select({
                id: personalTransactions.id,
                walletId: personalTransactions.walletId,
                type: personalTransactions.type,
                assetId: personalTransactions.assetId,
              })
              .from(personalTransactions)
              .where(
                and(
                  eq(personalTransactions.userId, user.id),
                  inArray(personalTransactions.id, parentIds.slice(i, i + 90)),
                ),
              )
              .all();
            for (const p of chunk) {
              map.set(p.id, {
                id: p.id,
                walletId: p.walletId,
                type: p.type as PersonalEntryType,
                assetId: p.assetId ?? null,
              });
            }
          }
          return map;
        };
        const [tagRows, fxRows, loadedParents] = await Promise.all([
          db
            .select({
              transactionId: personalTransactionTags.transactionId,
              name: personalTags.name,
            })
            .from(personalTransactionTags)
            .innerJoin(
              personalTransactions,
              eq(personalTransactions.id, personalTransactionTags.transactionId),
            )
            .innerJoin(
              personalTags,
              eq(personalTags.id, personalTransactionTags.tagId),
            )
            .where(metadataFilter)
            .orderBy(sql`${personalTransactionTags}.rowid asc`)
            .all(),
          db
            .select({
              transactionId: personalTransactionFx.transactionId,
              currency: personalTransactionFx.currency,
              amount: personalTransactionFx.amount,
              rate: personalTransactionFx.rate,
              rateMode: personalTransactionFx.rateMode,
              rateSource: personalTransactionFx.rateSource,
            })
            .from(personalTransactionFx)
            .innerJoin(
              personalTransactions,
              eq(personalTransactions.id, personalTransactionFx.transactionId),
            )
            .where(metadataFilter)
            .all(),
          loadLinkedParents(),
        ]);
        linkedParentById = loadedParents;

        for (const tr of tagRows) {
          if (!entryIdSet.has(tr.transactionId)) continue;
          const list = tagsByTx.get(tr.transactionId) ?? [];
          list.push(tr.name);
          tagsByTx.set(tr.transactionId, list);
        }

        for (const fr of fxRows) {
          if (!entryIdSet.has(fr.transactionId)) continue;
          fxByTx.set(fr.transactionId, {
            currency: fr.currency as CurrencyCode,
            amount: fr.amount,
            rate: fr.rate,
            rateMode: fr.rateMode as FxRateMode,
            rateSource: fr.rateSource as FxRateSource,
          });
        }
      }

      for (const r of entryRows) {
        const wallet = walletMap.get(r.walletId);
        if (!wallet) continue;
        const entrySource: EntryView["source"] =
          r.source === "recurring" ? "recurring" : "manual";
        const ruleId =
          entrySource === "recurring" && r.externalRef
            ? r.externalRef.split(":")[0] || null
            : null;
        const fx = fxByTx.get(r.id);
        const excludeFromReports = Boolean(r.excludeFromReports);
        const linkedParent = r.parentTxId ? linkedParentById.get(r.parentTxId) : undefined;
        const linkedEntry = linkedParent ? buildLinkedEntryRef(linkedParent) : undefined;
        const cashWalletId = !r.parentTxId && r.cashWalletId ? r.cashWalletId : undefined;
        const deposit = depositRefOf({
          type: r.type as PersonalEntryType, categoryId: r.categoryId, excludeFromReports, externalRef: r.externalRef,
        });
        const entry: EntryView = {
          id: r.id,
          walletId: r.walletId,
          type: r.type as PersonalEntryType,
          amount: r.amount,
          ...(r.allocation ? {
            reportAmount: reportableAmount({ amount: r.amount, excludeFromReports }, [r.allocation]),
          } : {}),
          currency: wallet.currency,
          categoryId: r.categoryId ?? null,
          assetId: r.assetId ?? null,
          quantity: r.quantity ?? null,
          transferId: r.transferId ?? null,
          counterpartWalletId: r.counterpartWalletId ?? null,
          date: r.date,
          time: r.time ?? null,
          note: r.note ?? null,
          tags: tagsByTx.get(r.id) ?? [],
          excludeFromReports,
          source: entrySource,
          ...(ruleId ? { ruleId } : {}),
          ...(fx ? { fx } : {}),
          ...(cashWalletId ? { cashWalletId } : {}),
          ...(linkedEntry ? { linkedEntry } : {}),
          ...(deposit ? { deposit } : {}),
          beforeStart: isBeforeStart(
            { date: r.date },
            { startDate: wallet.startDate },
          ),
          createdAt: r.createdAt,
        };
        rows.push({ kind: "entry", entry });
      }
    }

    const includePersonRows =
      !showGroups &&
      !rule &&
      !categoryId &&
      !assetId &&
      !tagId &&
      (type === undefined || type === "person") &&
      defaultWalletId !== null &&
      (!walletId || walletId === defaultWalletId);

    if (includePersonRows) {
      const personRows = await loadPersonRows(db, {
        userId: user.id,
        defaultWalletId,
        from,
        to,
      });
      rows.push(...personRows);
    }

    const filteredRows =
      qTerm !== undefined
        ? rows.filter((row) => {
            const text = row.kind === "entry" ? row.entry.note : row.note;
            return matchesNote(text, qTerm);
          })
        : rows;

    if (recent !== undefined) {
      filteredRows.sort(compareRecentRows);
      filteredRows.splice(0, filteredRows.length, ...newestListRows(filteredRows, recent));
    } else {
      filteredRows.sort(compareListRows);
    }

    if (!showGroups) {
      const totals = sumCounted(filteredRows.map(toCountedRow));
      return c.json<ListResponse>({ rows: filteredRows, totals }, 200);
    }

    const [cachedGroupRows, groupSettings] = await Promise.all([
      loadCachedGroupRows(db, user.id),
      loadGroupSettings(db, user.id),
    ]);
    const allGroupRows = cachedGroupRows.filter((r) => r.date >= from && r.date <= to);
    // A payback can repay a loan from an earlier month, so paybacks walk all history (only needed when loans count).
    const paybacks = groupSettings.countLoans
      ? loanPaybacks(cachedGroupRows)
      : new Map<string, number>();

    // Part 2 Task 1: every group row, direct-group expenses included (they no longer come as PersonRow).
    const groupCandidates = allGroupRows;

    const tagNameById = new Map<string, string>();
    if (qTerm !== undefined && groupCandidates.length > 0) {
      const neededTagIds = new Set<string>();
      for (const r of groupCandidates) {
        for (const tid of r.link?.tagIds ?? []) {
          neededTagIds.add(tid);
        }
      }
      if (neededTagIds.size > 0) {
        const linkTagRows = await db
          .select({ id: personalTags.id, name: personalTags.name })
          .from(personalTags)
          .where(
            and(
              eq(personalTags.userId, user.id),
              inArray(personalTags.id, [...neededTagIds]),
            ),
          )
          .all();
        for (const t of linkTagRows) {
          tagNameById.set(t.id, t.name);
        }
      }
    }

    const categoryParentById = new Map<string, string | null>();
    if (categoryId !== undefined) {
      const catRows = await db
        .select({
          id: personalCategories.id,
          parentId: personalCategories.parentId,
        })
        .from(personalCategories)
        .where(eq(personalCategories.userId, user.id))
        .all();
      for (const cat of catRows) {
        categoryParentById.set(cat.id, cat.parentId ?? null);
      }
    }

    const resolveWalletId = createGroupWalletResolver(
      walletRows.map((w) => ({
        id: w.id,
        currency: w.currency as CurrencyCode,
        startAmount: 0,
        startDate: w.startDate,
        startCostVnd: null,
        archived: w.archivedAt !== null && w.archivedAt !== undefined,
        kind: w.kind ?? "everyday",
        isDefault: w.isDefault === 1,
      })),
      defaultWalletId,
    );

    const groupRows = filterGroupRows(
      groupCandidates,
      {
        from,
        to,
        walletId,
        categoryId,
        assetId,
        tagId,
        type,
        tripId,
        groups,
        q: qTerm,
      },
      tagNameById,
      resolveWalletId,
      {
        settings: groupSettings,
        paybacks,
        fallbackGroupCategoryId: null,
        categoryParentOf:
          categoryId !== undefined
            ? (id) => categoryParentById.get(id) ?? null
            : undefined,
        period: { from, to },
      },
    );

    const countedRows: CountedRow[] = filteredRows.map(toCountedRow);

    const groupTotals = groupRowsTotals(groupRows, groupSettings, paybacks);
    if (groupTotals.spent > 0) {
      countedRows.push({
        currency: "VND",
        signedAmount: -groupTotals.spent,
        counted: true,
      });
    }
    if (groupTotals.income > 0) {
      countedRows.push({
        currency: "VND",
        signedAmount: groupTotals.income,
        counted: true,
      });
    }

    const totals = sumCounted(countedRows);

    if (recent !== undefined) {
      const newest = [...groupRows].sort(compareRecentRows).slice(0, recent);
      return c.json<ListResponse>(
        { rows: filteredRows, totals: [], groupRows: newest },
        200,
      );
    }
    return c.json<ListResponse>({ rows: filteredRows, totals, groupRows }, 200);
  });

  app.get("/me/personal/summary", requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const rawMonth = c.req.query("month");
    const month = rawMonth !== undefined ? rawMonth : requestToday(c.req.header(CLIENT_DATE_HEADER)).slice(0, 7);
    const { from, to } = monthBounds(month);

    const db = getDb(c.env);
    const [{ wallets, vnd }, entryRows] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          excludeFromReports: personalTransactions.excludeFromReports,
          allocation: personalLoanPaymentAllocations,
        })
        .from(personalTransactions)
        .leftJoin(personalLoanPaymentAllocations, loanAllocationJoin)
        .where(
          and(
            eq(personalTransactions.userId, user.id),
            gte(personalTransactions.date, from),
            lte(personalTransactions.date, to),
          ),
        )
        .all(),
    ]);

    const walletCurrency = new Map(wallets.map((w) => [w.id, w.currency]));
    const excludedWalletIds = new Set(wallets.filter((w) => w.excludeFromReports).map((w) => w.id));
    const defaultWalletId = wallets.find((w) => w.isDefault)?.id ?? null;

    const personRows = await loadPersonRows(db, {
      userId: user.id,
      defaultWalletId,
      from,
      to,
    });

    const counted: CountedRow[] = [];
    for (const e of entryRows) {
      if (excludedWalletIds.has(e.walletId)) continue;
      const currency = walletCurrency.get(e.walletId);
      if (!currency) continue;
      const excludeFromReports = Boolean(e.excludeFromReports);
      const reportAmount = e.allocation
        ? reportableAmount({ amount: e.amount, excludeFromReports }, [e.allocation])
        : undefined;
      counted.push(toCountedEntry({ type: e.type, amount: e.amount, excludeFromReports, reportAmount }, currency));
    }
    for (const p of personRows) {
      counted.push({
        currency: p.currency,
        signedAmount: -p.share,
        counted: true,
      });
    }

    const totals = sumCounted(counted);

    const summary: PersonalSummary = {
      totalVnd: vnd.totalVnd,
      ...(vnd.cashVnd !== undefined ? { cashVnd: vnd.cashVnd } : {}),
      approximate: vnd.approximate,
      perCurrency: vnd.perCurrency,
      unratedWalletIds: vnd.unratedWalletIds,
      month,
      spent: totals
        .filter((t) => t.spent > 0)
        .map((t) => ({ currency: t.currency, amount: t.spent })),
      income: totals
        .filter((t) => t.income > 0)
        .map((t) => ({ currency: t.currency, amount: t.income })),
    };

    return c.json<PersonalSummary>(summary, 200);
  });

  return app;
}
