import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { buildActivitySeedSql, buildAttendanceSeedSql, buildCaptureSeedSql, buildClaimSeedSql, buildDepositSeedSql, buildInboxPlanSeedSql, buildLoanSeedSql, buildMultiCurrencySeedSql, buildPersonalSeedSql, buildPictureSeedSql, buildSeedSql, buildUserCopySql, localD1File, readUsers } from './seed-local.mjs';

const NOW = '2026-11-12T10:00:00.000Z';
const owner = (id, extra = {}) => ({ id, name: 'Owner', google_sub: `g-${id}`, ...extra });

// Pulls the column -> value pairs out of one "INSERT OR IGNORE INTO t (a, b) VALUES (x, y);" statement.
function parseInsert(stmt) {
  const m = stmt.match(/^INSERT OR IGNORE INTO (\w+) \(([^)]*)\) VALUES \((.*)\);$/s);
  if (!m) return null;
  const cols = m[2].split(',').map((c) => c.trim());
  const vals = [];
  let i = 0;
  const s = m[3];
  while (i < s.length) {
    if (s[i] === ' ' || s[i] === ',') { i++; continue; }
    if (s[i] === "'") {
      let v = '';
      i++;
      while (i < s.length) {
        if (s[i] === "'" && s[i + 1] === "'") { v += "'"; i += 2; continue; }
        if (s[i] === "'") { i++; break; }
        v += s[i++];
      }
      vals.push(v);
    } else {
      let j = i;
      while (j < s.length && s[j] !== ',') j++;
      const raw = s.slice(i, j).trim();
      vals.push(raw === 'NULL' ? null : Number(raw));
      i = j;
    }
  }
  return { table: m[1], row: Object.fromEntries(cols.map((c, k) => [c, vals[k]])) };
}

function rows(sql, table) {
  return sql.map(parseInsert).filter((r) => r && r.table === table).map((r) => r.row);
}

test('buildSeedSql: one owner -> contains a direct ledger insert unless owner already has one', () => {
  const fresh = buildSeedSql([owner('abcdef1234')], NOW);
  const direct = rows(fresh, 'trips').filter((t) => t.preset === 'direct' && t.organiser_user_id === 'abcdef1234');
  assert.equal(direct.length, 1);

  const existing = buildSeedSql([owner('abcdef1234', { ledgerTripId: 'real-ledger', ledgerOwnerPid: 'real-me' })], NOW);
  const direct2 = rows(existing, 'trips').filter((t) => t.preset === 'direct' && t.organiser_user_id === 'abcdef1234');
  assert.equal(direct2.length, 0);
  const an = rows(existing, 'participants').find((p) => p.name === 'An');
  assert.equal(an.trip_id, 'real-ledger');
  const lunch = rows(existing, 'transactions').find((t) => t.description === 'Lunch' && t.trip_id === 'real-ledger');
  assert.equal(lunch.payer_id, 'real-me');
});

test('buildSeedSql: every statement is INSERT OR IGNORE and every id starts with "seed-"', () => {
  const sql = buildSeedSql([owner('abcdef1234')], NOW);
  assert.ok(sql.length > 50);
  for (const stmt of sql) {
    assert.ok(stmt.startsWith('INSERT OR IGNORE INTO '), stmt);
    const { table, row } = parseInsert(stmt);
    if (table === 'transaction_shares') {
      assert.ok(row.transaction_id.startsWith('seed-'), stmt);
      assert.ok(row.participant_id.startsWith('seed-'), stmt);
    } else if (table === 'person_links') {
      assert.ok(row.participant_id.startsWith('seed-'), stmt);
    } else {
      assert.ok(row.id.startsWith('seed-'), stmt);
    }
  }
});

test('buildSeedSql: Đà Lạt trip has fewest_transfers 1; Cầu lông has round_transfers 1', () => {
  const trips = rows(buildSeedSql([owner('abcdef1234')], NOW), 'trips');
  const dalat = trips.find((t) => t.name === 'Đà Lạt (seed)');
  const caulong = trips.find((t) => t.name === 'Cầu lông T5 (seed)');
  assert.equal(dalat.fewest_transfers, 1);
  assert.equal(caulong.round_transfers, 1);
  assert.equal(caulong.fewest_transfers, 0);
  for (const t of trips) {
    assert.equal(t.version, 1);
    assert.equal(t.currency, 'VND');
    assert.ok(t.group_token && t.view_token);
  }
});

test('buildSeedSql: shares of each expense sum to its amount', () => {
  const sql = buildSeedSql([owner('abcdef1234')], NOW);
  const shares = rows(sql, 'transaction_shares');
  const txs = rows(sql, 'transactions');
  for (const t of txs) {
    const mine = shares.filter((s) => s.transaction_id === t.id);
    if (t.type === 'payment') {
      assert.equal(mine.length, 0, t.id);
      assert.ok(t.to_id, t.id);
      continue;
    }
    assert.equal(t.split_mode, 'amounts');
    assert.equal(mine.reduce((a, s) => a + s.amount, 0), t.amount, t.description);
    for (const s of mine) assert.equal(s.input_value, s.amount);
    assert.equal(t.root_id, t.id);
    assert.equal(t.is_latest, 1);
  }
});

test('buildSeedSql: seeds every scenario S1–S18', () => {
  const o = 'abcdef1234';
  const sql = buildSeedSql([owner(o)], NOW);
  const trips = rows(sql, 'trips');
  const parts = rows(sql, 'participants');
  const txs = rows(sql, 'transactions');
  const links = rows(sql, 'person_links');
  const users = rows(sql, 'users');
  const pid = (tripName, name) => {
    const trip = trips.find((t) => t.name === tripName);
    return parts.find((p) => p.trip_id === trip.id && p.name === name)?.id;
  };
  const ledger = trips.find((t) => t.preset === 'direct' && t.organiser_user_id === o);
  const lp = (name) => parts.find((p) => p.trip_id === ledger.id && p.name === name);
  const tx = (desc) => txs.find((t) => t.description === desc);

  // S1: Lunch, confirmed payment, Taxi in order.
  const lunch = tx('Lunch');
  const taxi = txs.find((t) => t.description === 'Taxi' && t.trip_id === ledger.id);
  const s1pay = txs.find((t) => t.type === 'payment' && t.status === 'confirmed' && t.payer_id === lp('An').id);
  assert.ok(lunch && taxi && s1pay);
  assert.equal(s1pay.amount_confirmed, 120000);
  assert.ok(lunch.created_at < s1pay.created_at && s1pay.created_at < taxi.created_at);
  // S2, S3, S4, S5
  assert.ok(txs.find((t) => t.status === 'says_paid' && t.amount === 50000 && t.payer_id === lp('An').id));
  assert.equal(tx('Boat').status, 'disabled');
  assert.equal(tx('Coffee').payer_id, lp('An').id);
  assert.equal(tx('Dinner').payer_id, lp('Dũng').id);
  // S6: An (cũ) merged into An
  assert.ok(links.find((l) => l.participant_id === lp('An (cũ)').id && l.person_pid === lp('An').id && l.kind === 'merge'));
  assert.equal(tx('Snack').trip_id, ledger.id);
  // S7: Khoa's direct trip with the owner as participant
  const khoa = users.find((u) => u.name === 'Khoa');
  assert.equal(khoa.google_sub, `seed-khoa-${o.slice(0, 8)}`);
  const khoaLedger = trips.find((t) => t.preset === 'direct' && t.organiser_user_id === khoa.id);
  assert.ok(parts.find((p) => p.trip_id === khoaLedger.id && p.user_id === o));
  assert.equal(tx('Fuel').trip_id, khoaLedger.id);
  // S8: 25 Chi expenses
  const chiExpenses = txs.filter((t) => t.trip_id === ledger.id && t.payer_id !== lp('Chi').id && t.description.startsWith('Ăn vặt'));
  assert.equal(chiExpenses.length, 25);
  // S9: Hội An's An linked to ledger An
  assert.ok(links.find((l) => l.participant_id === pid('Hội An (seed)', 'An') && l.person_pid === lp('An').id && l.kind === 'merge'));
  assert.equal(tx('Lantern tour').trip_id, trips.find((t) => t.name === 'Hội An (seed)').id);
  // S10 + S11
  assert.equal(tx('Room').trip_id, trips.find((t) => t.name === 'Đà Lạt (seed)').id);
  const ice = tx('Ice cream');
  assert.equal(ice.status, 'pending');
  assert.equal(ice.created_by_participant_id, pid('Đà Lạt (seed)', 'Hà'));
  assert.equal(parts.find((p) => p.id === pid('Đà Lạt (seed)', 'Hà')).user_id, null);
  // S12, S13, S14, S15, S16
  assert.equal(tx('Villa').amount, 400000);
  assert.equal(tx('Kayak').trip_id, trips.find((t) => t.name === 'Nha Trang (seed)').id);
  assert.equal(trips.find((t) => t.name === 'Hội An (seed)').fewest_transfers, 0);
  assert.equal(tx('Lantern').payer_id, pid('Hội An (seed)', 'Dũng'));
  assert.equal(tx('Court').amount, 250600);
  assert.ok(txs.find((t) => t.type === 'payment' && t.status === 'confirmed' && t.payer_id === pid('Hội An (seed)', 'Giang')));
  // S17: Đà Lạt has a group token
  assert.ok(trips.find((t) => t.name === 'Đà Lạt (seed)').group_token.startsWith('seed-'));
  // S18: request token on ledger An that findRequest's TOKEN_RE accepts
  assert.match(lp('An').request_token, /^[A-Za-z0-9_-]{32,64}$/);
  // Owner is the admin participant of every group they own.
  for (const t of trips.filter((t) => t.organiser_user_id === o)) {
    assert.ok(parts.find((p) => p.trip_id === t.id && p.user_id === o && p.is_admin === 1), t.name);
  }
});

test('buildSeedSql: two owners get disjoint ids', () => {
  const sql = buildSeedSql([owner('aaaaaaaa-1111'), owner('bbbbbbbb-2222')], NOW);
  const ids = sql.map(parseInsert).filter((r) => r.row.id).map((r) => r.row.id);
  assert.equal(new Set(ids).size, ids.length);
  const tokens = rows(sql, 'trips').flatMap((t) => [t.group_token, t.view_token]);
  assert.equal(new Set(tokens).size, tokens.length);
  const a = ids.filter((id) => id.startsWith('seed-aaaaaaaa-'));
  const b = ids.filter((id) => id.startsWith('seed-bbbbbbbb-'));
  assert.equal(a.length + b.length, ids.length);
  assert.equal(a.length, b.length);
});

test('buildUserCopySql: copies only the target columns, never seed users', () => {
  const sql = buildUserCopySql(
    [{ id: 'u1', google_sub: 'g1', name: 'X', email: 'x', extra_col: 'nope', created_at: NOW }, { id: 'seed-x-khoa', name: 'Khoa', created_at: NOW }],
    ['id', 'google_sub', 'name', 'email', 'created_at'],
  );
  assert.equal(sql.length, 1);
  assert.ok(sql[0].startsWith('INSERT OR IGNORE INTO users (id, google_sub, name, email, created_at)'));
  assert.ok(!sql[0].includes('nope'));
});

test('localD1File and readUsers: finds the non-metadata sqlite and reads users with their ledger', () => {
  const apiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-local-'));
  try {
    assert.equal(localD1File(apiDir), null);
    const dir = path.join(apiDir, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'metadata.sqlite'), '');
    const file = path.join(dir, 'abc.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE users (id text, name text, google_sub text);
      CREATE TABLE trips (id text, preset text, organiser_user_id text);
      CREATE TABLE participants (id text, trip_id text, user_id text, sort_order integer);
      INSERT INTO users VALUES ('u1', 'A', 'g1'), ('u2', 'B', 'g2');
      INSERT INTO trips VALUES ('t1', 'direct', 'u1'), ('t2', 'trip', 'u2');
      INSERT INTO participants VALUES ('p1', 't1', 'u1', 0);`);
    db.close();
    assert.equal(localD1File(apiDir), file);
    const users = readUsers(file);
    assert.equal(users.length, 2);
    const u1 = users.find((u) => u.id === 'u1');
    assert.equal(u1.ledgerTripId, 't1');
    assert.equal(u1.ledgerOwnerPid, 'p1');
    assert.equal(users.find((u) => u.id === 'u2').ledgerTripId, undefined);
  } finally {
    fs.rmSync(apiDir, { recursive: true, force: true });
  }
});

test('buildAttendanceSeedSql: seeds Cầu lông CN (seed) with 7 planned->billed sessions and 7 members', () => {
  const sql = buildAttendanceSeedSql([owner('abcdef1234')], NOW);
  const trips = rows(sql, 'trips');
  const parts = rows(sql, 'participants');
  const txs = rows(sql, 'transactions');
  const shares = rows(sql, 'transaction_shares');

  assert.equal(trips.length, 1);
  assert.equal(trips[0].name, 'Cầu lông CN (seed)');
  assert.equal(trips[0].preset, 'sport');
  assert.equal(parts.length, 7);
  assert.equal(txs.length, 14);
  assert.equal(txs.filter((t) => t.is_latest === 0).length, 7);
  assert.equal(txs.filter((t) => t.is_latest === 1).length, 7);
  for (const head of txs.filter((t) => t.is_latest === 1)) {
    const headShares = shares.filter((s) => s.transaction_id === head.id);
    assert.equal(headShares.reduce((a, s) => a + s.amount, 0), head.amount);
  }
});

test('buildPersonalSeedSql: turns the area on, pairs transfers, skips future dates, bumps the sync epoch', () => {
  const sql = buildPersonalSeedSql([owner('abcdef1234')], NOW);
  assert.match(sql[0], /^INSERT INTO user_personal_settings .* ON CONFLICT\(user_id\) DO UPDATE SET enabled = 1/);
  assert.match(sql.at(-1), /^INSERT INTO personal_sync_state .* epoch = epoch \+ 1/);

  const entries = rows(sql, 'personal_transactions');
  assert.ok(entries.length > 500, `expected a multi-page download, got ${entries.length}`);
  assert.ok(entries.every((e) => e.id.startsWith('seed-abcdef12-p-')));
  assert.ok(entries.every((e) => e.date <= '2026-11-12'));
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);

  const byTransfer = Map.groupBy(entries.filter((e) => e.transfer_id), (e) => e.transfer_id);
  for (const pair of byTransfer.values()) {
    assert.deepEqual(pair.map((e) => e.type).sort(), ['transfer_in', 'transfer_out']);
  }
  // Three empty months in a row (8–10 months back), and one entry far back for all-time search.
  const months = new Set(entries.map((e) => e.date.slice(0, 7)));
  for (const m of ['2026-01', '2026-02', '2026-03']) assert.ok(!months.has(m), `${m} should be empty`);
  assert.ok(entries.some((e) => e.note === 'Mua laptop cũ' && e.date < '2025-01-01'));

  // Same rows on a re-run.
  assert.deepEqual(buildPersonalSeedSql([owner('abcdef1234')], NOW), sql);
});

test('buildMultiCurrencySeedSql: seeds Thượng Hải with FX expenses, shares summing to totals, and partial payment', () => {
  const sql = buildMultiCurrencySeedSql([owner('abcdef1234')], NOW);
  for (const stmt of sql) {
    assert.ok(stmt.startsWith('INSERT OR IGNORE INTO '), stmt);
  }
  const trips = rows(sql, 'trips');
  const parts = rows(sql, 'participants');
  const txs = rows(sql, 'transactions');
  const shares = rows(sql, 'transaction_shares');

  assert.equal(trips.length, 1);
  assert.equal(trips[0].name, 'Thượng Hải');
  assert.equal(trips[0].preset, 'trip');
  assert.equal(trips[0].multi_currency, 1);
  assert.equal(trips[0].round_transfers, 1);
  assert.equal(parts.length, 3);
  assert.ok(parts.find((p) => p.user_id === 'abcdef1234' && p.is_admin === 1));
  assert.equal(txs.length, 5);

  const expenses = txs.filter((t) => t.type === 'expense');
  assert.equal(expenses.length, 4);
  for (const exp of expenses) {
    assert.equal(exp.status, 'approved');
    const expShares = shares.filter((s) => s.transaction_id === exp.id);
    assert.equal(expShares.reduce((a, s) => a + s.amount, 0), exp.amount, exp.description);
    if (exp.meta_json) {
      const meta = JSON.parse(exp.meta_json);
      assert.equal(meta.fx.shares.reduce((a, s) => a + s.amount, 0), meta.fx.amount, exp.description);
    }
  }

  const hotpot = expenses.find((t) => t.description === 'Lẩu Trùng Khánh');
  assert.equal(hotpot.amount, 668450);
  assert.equal(hotpot.split_mode, 'equal');
  const hotpotFx = JSON.parse(hotpot.meta_json).fx;
  assert.equal(hotpotFx.currency, 'CNY');
  assert.equal(hotpotFx.amount, 18500);
  assert.equal(hotpotFx.rateMode, 'total');
  assert.equal(hotpotFx.rate, 3613.243243);
  assert.deepEqual(hotpotFx.shares.map((s) => s.amount), [6167, 6167, 6166]);

  const train = expenses.find((t) => t.description === 'Vé tàu cao tốc');
  assert.equal(train.amount, 1080000);
  assert.equal(train.split_mode, 'equal');
  const trainFx = JSON.parse(train.meta_json).fx;
  assert.equal(trainFx.currency, 'CNY');
  assert.equal(trainFx.amount, 30000);
  assert.equal(trainFx.rateMode, 'rate');
  assert.equal(trainFx.rate, 3600);

  const sim = expenses.find((t) => t.description === 'Sim 4G');
  assert.equal(sim.amount, 300000);
  assert.equal(sim.meta_json, null);

  const airport = expenses.find((t) => t.description === 'Đồ ăn sân bay');
  assert.equal(airport.amount, 201600);
  assert.equal(airport.split_mode, 'amounts');
  const airportFx = JSON.parse(airport.meta_json).fx;
  assert.equal(airportFx.currency, 'JPY');
  assert.equal(airportFx.amount, 1200);
  assert.equal(airportFx.rateMode, 'rate');
  assert.equal(airportFx.rate, 168);
  assert.deepEqual(airportFx.shares.map((s) => s.amount), [700, 500]);

  const pay = txs.find((t) => t.type === 'payment');
  assert.equal(pay.amount, 100000);
  assert.equal(pay.amount_confirmed, 100000);
  assert.equal(pay.status, 'confirmed');

  const unmigrated = buildMultiCurrencySeedSql([owner('abcdef1234')], NOW, { hasMultiCurrency: false });
  const unmigratedTrip = rows(unmigrated, 'trips')[0];
  assert.equal('multi_currency' in unmigratedTrip, false);
});

test('buildPersonalSeedSql: seeds USD Card wallet and three personal_transaction_fx rows when hasFx is true', () => {
  const sql = buildPersonalSeedSql([owner('abcdef1234')], NOW);
  const wallets = rows(sql, 'personal_wallets');
  const txs = rows(sql, 'personal_transactions');
  const fxRows = rows(sql, 'personal_transaction_fx');

  const usdWallet = wallets.find((w) => w.name === 'USD Card');
  assert.ok(usdWallet);
  assert.equal(usdWallet.currency, 'USD');

  assert.equal(fxRows.length, 3);
  for (const fx of fxRows) {
    assert.ok(fx.transaction_id.startsWith('seed-abcdef12-p-fx-'));
    assert.equal(fx.user_id, 'abcdef1234');
  }

  const hotpotTx = txs.find((t) => t.note === 'Lẩu Haidilao');
  const hotpotFx = fxRows.find((f) => f.transaction_id === hotpotTx?.id);
  assert.equal(hotpotTx?.amount, 432000);
  assert.deepEqual(
    { currency: hotpotFx.currency, amount: hotpotFx.amount, rate: hotpotFx.rate, rate_mode: hotpotFx.rate_mode, rate_source: hotpotFx.rate_source },
    { currency: 'CNY', amount: 12000, rate: 3600, rate_mode: 'rate', rate_source: 'manual' },
  );

  const teaTx = txs.find((t) => t.note === 'Trà sữa + quà');
  const teaFx = fxRows.find((f) => f.transaction_id === teaTx?.id);
  assert.equal(teaTx?.amount, 2017000);
  assert.deepEqual(
    { currency: teaFx.currency, amount: teaFx.amount, rate: teaFx.rate, rate_mode: teaFx.rate_mode, rate_source: teaFx.rate_source },
    { currency: 'CNY', amount: 56000, rate: 3601.7857, rate_mode: 'total', rate_source: 'manual' },
  );

  const taxiTx = txs.find((t) => t.note === 'Taxi' && t.wallet_id === usdWallet.id);
  const taxiFx = fxRows.find((f) => f.transaction_id === taxiTx?.id);
  assert.equal(taxiTx?.amount, 1177);
  assert.deepEqual(
    { currency: taxiFx.currency, amount: taxiFx.amount, rate: taxiFx.rate, rate_mode: taxiFx.rate_mode, rate_source: taxiFx.rate_source },
    { currency: 'CNY', amount: 8500, rate: 0.13843, rate_mode: 'rate', rate_source: 'online' },
  );

  const withoutFx = buildPersonalSeedSql([owner('abcdef1234')], NOW, { hasFx: false });
  assert.equal(rows(withoutFx, 'personal_transaction_fx').length, 0);
});

test('buildClaimSeedSql: a group the owner is not in, with a look-alike guest, run by their other account or a mock admin', () => {
  const solo = buildClaimSeedSql([owner('abcdef1234', { name: 'Nguyễn Phạm Quang Định' })], NOW);
  const trip = rows(solo, 'trips').find((t) => t.id === 'seed-abcdef12-claim');
  assert.equal(trip.group_token, 'seed-abcdef12-claim-g');
  assert.notEqual(trip.organiser_user_id, 'abcdef1234');
  const people = rows(solo, 'participants').filter((p) => p.trip_id === trip.id);
  assert.ok(people.every((p) => p.user_id !== 'abcdef1234'), 'the owner is not a member');
  assert.equal(people.find((p) => p.user_id === null && p.name === 'Định')?.normalized_name, 'dinh');
  const admin = people.find((p) => p.is_admin === 1);
  assert.equal(admin.user_id, trip.organiser_user_id);
  assert.ok(rows(solo, 'users').some((u) => u.id === admin.user_id), 'a mock admin account');
  const shares = rows(solo, 'transaction_shares').reduce((s, r) => s + r.amount, 0);
  assert.equal(shares, rows(solo, 'transactions')[0].amount);

  const pair = buildClaimSeedSql([owner('abcdef1234'), owner('zzzzzz9999', { name: 'Second' })], NOW);
  assert.equal(rows(pair, 'trips').find((t) => t.id === 'seed-abcdef12-claim').organiser_user_id, 'zzzzzz9999');
  assert.equal(rows(pair, 'users').length, 0, 'no mock admin when a real one exists');
  assert.ok(pair.every((s) => s.startsWith('INSERT OR IGNORE')));
});

test('buildCaptureSeedSql: a MacroDroid test arrival and an unreadable VCB item, each with raw text', () => {
  const sql = buildCaptureSeedSql([owner('abcdef1234')], NOW);
  const items = rows(sql, 'personal_planned_items');
  const raws = rows(sql, 'personal_capture_raw');
  assert.equal(items.length, 2);
  assert.equal(raws.length, 2);
  for (const it of items) {
    assert.ok(it.id.startsWith('seed-abcdef12-'));
    assert.equal(it.kind, 'capture');
    assert.equal(it.status, 'waiting');
    assert.equal(it.due_on, '2026-11-12');
    assert.equal(JSON.parse(it.meta).needsAmount, true);
    assert.equal(JSON.parse(it.draft).amount, null);
  }
  const test = items.find((i) => i.ref_key === 'seed:capture-test');
  assert.equal(JSON.parse(test.meta).source, 'cc.test');
  assert.equal(JSON.parse(test.meta).test, true);
  const vcb = items.find((i) => i.ref_key === 'seed:capture-vcb-unknown');
  assert.equal(JSON.parse(vcb.meta).source, 'com.VCB');
  assert.equal(JSON.parse(vcb.meta).test, false);
  assert.equal(raws.find((r) => r.item_id === test.id).raw_text, 'Thử CoinCrew\nGửi thử từ MacroDroid');
  assert.match(raws.find((r) => r.item_id === vcb.id).raw_text, /^VCB Digibank\nTai khoan 0071000123456/);
  assert.ok(raws.every((r) => r.expires_at === '2027-01-11T10:00:00.000Z'));

  assert.equal(rows(buildCaptureSeedSql([owner('abcdef1234')], NOW, { hasCaptureRaw: false }), 'personal_capture_raw').length, 0);
});

test('buildActivitySeedSql: seeds 8 personal_activity rows with seed-act- ids, valid details_json, and idempotent output', () => {
  const personalSql = buildPersonalSeedSql([owner('abcdef1234')], NOW);
  const personalIds = new Set(rows(personalSql, 'personal_transactions').map((e) => e.id));

  const sql = buildActivitySeedSql([owner('abcdef1234')], NOW);
  const items = rows(sql, 'personal_activity');
  assert.equal(items.length, 8);
  assert.ok(sql.every((s) => s.startsWith('INSERT OR IGNORE INTO ')));

  const nowMs = Date.parse(NOW);
  for (const it of items) {
    assert.ok(it.id.startsWith('seed-act-'), it.id);
    assert.equal(it.user_id, 'abcdef1234');
    assert.equal(it.actor_device, null);
    const createdMs = Date.parse(it.created_at);
    assert.ok(createdMs <= nowMs && createdMs >= nowMs - 2 * 86400000, `${it.id} created_at out of 2-day window: ${it.created_at}`);
    const details = JSON.parse(it.details_json);
    assert.ok(details && typeof details === 'object');
  }

  const addedExp = items.find((i) => i.action === 'entry_added' && i.origin === 'manual' && i.details_json.includes('"type":"expense"'));
  assert.ok(addedExp);
  assert.ok(personalIds.has(addedExp.transaction_id), `expected linked tx ${addedExp.transaction_id} in personal seed`);

  const edited = items.find((i) => i.action === 'entry_edited');
  assert.ok(edited);
  assert.ok(personalIds.has(edited.transaction_id), `expected edited tx ${edited.transaction_id} in personal seed`);
  const editedChanges = JSON.parse(edited.details_json).changes;
  assert.equal(editedChanges.length, 2);
  assert.deepEqual(editedChanges.map((c) => c.field), ['amount', 'wallet']);

  const deleted = items.find((i) => i.action === 'entry_deleted');
  assert.ok(deleted);
  assert.ok(deleted.transaction_id && !personalIds.has(deleted.transaction_id), 'deleted entry should reference a missing transaction_id');
  assert.ok(JSON.parse(deleted.details_json).entry);

  const income = items.find((i) => i.action === 'entry_added' && JSON.parse(i.details_json).entry?.type === 'income');
  assert.ok(income);

  const transfer = items.find((i) => i.action === 'entry_added' && JSON.parse(i.details_json).entry?.counterpartWalletName);
  assert.ok(transfer);

  const batchAdded = items.find((i) => i.action === 'batch_added' && i.origin === 'import');
  assert.ok(batchAdded);
  assert.ok(batchAdded.batch_ref);
  const batch = JSON.parse(batchAdded.details_json).batch;
  assert.equal(batch.count, 120);
  assert.ok(batch.totals.length > 0);
  assert.equal(batch.preview.length, 3);
  assert.ok(batch.label);

  const batchUndone = items.find((i) => i.action === 'batch_undone' && i.origin === 'import');
  assert.ok(batchUndone);
  assert.equal(JSON.parse(batchUndone.details_json).batch.count, 12);

  const autoAdded = items.find((i) => i.action === 'entry_auto_added' && i.origin === 'recurring');
  assert.ok(autoAdded);
  assert.ok(JSON.parse(autoAdded.details_json).entry);

  // Idempotent: deterministic SQL and running twice in SQLite adds no duplicates.
  assert.deepEqual(buildActivitySeedSql([owner('abcdef1234')], NOW), sql);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE personal_activity (
        id text PRIMARY KEY NOT NULL,
        user_id text NOT NULL,
        action text NOT NULL,
        origin text NOT NULL,
        transaction_id text,
        batch_ref text,
        details_json text NOT NULL,
        actor_device text,
        created_at text NOT NULL
      );
      CREATE UNIQUE INDEX personal_activity_batch_uq
        ON personal_activity (user_id, batch_ref)
        WHERE batch_ref IS NOT NULL AND action = 'batch_added';
    `);
    for (const stmt of sql) db.exec(stmt);
    for (const stmt of sql) db.exec(stmt);
    assert.equal(db.prepare('SELECT count(*) c FROM personal_activity').get().c, 8);
  } finally {
    db.close();
  }
});

test('buildInboxPlanSeedSql: gives each Book owner three actionable waiting decisions', (t) => {
  const owners = [owner('abcdef1234'), owner('zzzzzz9999')];
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(import.meta.dirname, '..', 'apps', 'api', 'migrations');
  for (const file of fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  const addUser = db.prepare('INSERT INTO users (id, google_sub, name, created_at) VALUES (?, ?, ?, ?)');
  for (const { id, google_sub, name } of owners) addUser.run(id, google_sub, name, NOW);

  db.exec(buildPersonalSeedSql(owners, NOW).join('\n'));
  db.exec(buildLoanSeedSql(owners, NOW).join('\n'));
  const sql = buildInboxPlanSeedSql(owners, NOW);
  db.exec(sql.join('\n'));
  db.exec(sql.join('\n'));
  const rules = db.prepare('SELECT * FROM personal_recurring_rules').all();
  const items = db.prepare("SELECT * FROM personal_planned_items WHERE kind <> 'alloc_transfer'").all();
  const plans = db.prepare('SELECT * FROM personal_alloc_plans').all();
  const wallets = db.prepare('SELECT * FROM personal_wallets').all();
  const categories = db.prepare('SELECT * FROM personal_categories').all();

  assert.equal(new Set(items.map((item) => item.id)).size, 6);
  for (const { id } of owners) {
    const own = items.filter((item) => item.user_id === id);
    assert.deepEqual(own.map((item) => item.kind).sort(), ['alloc_suggestion', 'recurring_checkin', 'rule_suggestion']);
    for (const item of own) {
      assert.match(item.id, /^seed-/);
      assert.equal(item.status, 'waiting');
      assert.equal(item.due_on, '2026-11-12');
      assert.equal(item.resolved_at, null);
    }

    const checkin = own.find((item) => item.kind === 'recurring_checkin');
    const rule = rules.find((rule) => rule.id === checkin.rule_id && rule.user_id === id);
    assert.equal(rule.status, 'active');
    assert.equal(JSON.parse(rule.draft).note, 'Internet FPT');
    assert.ok(rule.next_due_on > checkin.due_on);

    const suggestion = own.find((item) => item.kind === 'rule_suggestion');
    const draft = JSON.parse(suggestion.draft);
    const { pattern } = JSON.parse(suggestion.meta);
    assert.deepEqual(pattern.schedule, {
      unit: 'month', every: 1, monthDay: 10, startDate: '2026-12-10', end: { kind: 'never' },
    });
    assert.equal(pattern.categoryId, draft.categoryId);
    assert.ok(categories.some((category) => category.id === draft.categoryId && category.user_id === id && category.type === draft.type));
    assert.ok(wallets.some((wallet) => wallet.id === draft.walletId && wallet.user_id === id));

    const payday = own.find((item) => item.kind === 'alloc_suggestion');
    const meta = JSON.parse(payday.meta);
    const plan = plans.find((plan) => plan.id === meta.planId && plan.user_id === id);
    assert.equal(plan.name, 'Lương tháng');
    assert.equal(meta.sourceWalletId, plan.trigger_wallet_id);
    assert.equal(meta.amount, 45_000_000);
  }
  assert.deepEqual(buildInboxPlanSeedSql(owners, NOW), sql);
});

test('buildPersonalSeedSql: seeds a direct gold buy linked to Techcombank', () => {
  const sql = buildPersonalSeedSql([owner('abcdef1234')], NOW);
  const wallets = rows(sql, 'personal_wallets');
  const txs = rows(sql, 'personal_transactions');
  const bank = wallets.find((w) => w.name === 'Techcombank (seed)');
  const invest = wallets.find((w) => w.name === 'Ví đầu tư (seed)');
  assert.ok(bank && invest);

  const parent = txs.find((t) => t.id === 'seed-abcdef12-p-direct-gold');
  assert.ok(parent, 'expected direct gold buy parent row');
  assert.equal(parent.type, 'buy');
  assert.equal(parent.wallet_id, invest.id);
  assert.equal(parent.amount, 15_000_000);
  assert.equal(parent.quantity, 10);
  assert.equal(parent.transfer_id, null);
  assert.equal(parent.exclude_from_reports, 0);

  const legs = txs.filter((t) => t.parent_tx_id === parent.id);
  assert.equal(legs.length, 2);
  const outLeg = legs.find((t) => t.type === 'transfer_out');
  const inLeg = legs.find((t) => t.type === 'transfer_in');
  assert.ok(outLeg && inLeg);
  assert.equal(outLeg.wallet_id, bank.id);
  assert.equal(inLeg.wallet_id, invest.id);
  assert.equal(outLeg.transfer_id, inLeg.transfer_id);
  assert.ok(outLeg.transfer_id);
  for (const leg of legs) {
    assert.equal(leg.amount, parent.amount);
    assert.equal(leg.date, parent.date);
    assert.equal(leg.time, parent.time);
    assert.equal(leg.created_at, parent.created_at);
    assert.equal(leg.note, null);
    assert.equal(leg.exclude_from_reports, 1);
    assert.equal(leg.source, 'manual');
    assert.equal(leg.category_id, null);
    assert.equal(leg.asset_id, null);
    assert.equal(leg.quantity, null);
    assert.equal(leg.external_ref, null);
  }

  const unmigrated = buildPersonalSeedSql([owner('abcdef1234')], NOW, { hasParentTxId: false });
  assert.equal(rows(unmigrated, 'personal_transactions').some((t) => t.id === 'seed-abcdef12-p-direct-gold'), false);
  assert.equal(rows(unmigrated, 'personal_transactions').some((t) => t.parent_tx_id), false);
});

test('buildDepositSeedSql: seeds a direct term deposit paid from Techcombank', (t) => {
  const owners = [owner('abcdef1234')];
  const personalSql = buildPersonalSeedSql(owners, NOW);
  const loanSql = buildLoanSeedSql(owners, NOW);
  const depositSql = buildDepositSeedSql(owners, NOW);

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.join(import.meta.dirname, '..', 'apps', 'api', 'migrations');
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  db.prepare('INSERT INTO users (id, google_sub, name, created_at) VALUES (?, ?, ?, ?)').run(
    owners[0].id, owners[0].google_sub, owners[0].name, NOW,
  );
  db.exec(personalSql.join('\n'));
  db.exec(loanSql.join('\n'));
  db.exec(depositSql.join('\n'));
  // Re-running must be idempotent.
  db.exec(depositSql.join('\n'));

  const deposits = rows(depositSql, 'personal_term_deposits');
  const direct = deposits.find((d) => d.id === 'seed-abcdef12-dep-direct');
  assert.ok(direct, 'expected direct term deposit row');
  assert.equal(direct.status, 'active');
  assert.equal(direct.amount, 20_000_000);
  assert.equal(direct.wallet_id, 'seed-abcdef12-loan-w-house-fund');

  const txs = rows(depositSql, 'personal_transactions');
  const parent = txs.find((r) => r.id === direct.deposit_tx_id);
  assert.ok(parent, 'expected direct deposit parent row');
  assert.equal(parent.type, 'expense');
  assert.equal(parent.wallet_id, direct.wallet_id);
  assert.equal(parent.amount, direct.amount);
  assert.equal(parent.exclude_from_reports, 1);

  const legs = txs.filter((r) => r.parent_tx_id === parent.id);
  assert.equal(legs.length, 2);
  const outLeg = legs.find((r) => r.type === 'transfer_out');
  const inLeg = legs.find((r) => r.type === 'transfer_in');
  assert.ok(outLeg && inLeg);
  assert.equal(outLeg.wallet_id, 'seed-abcdef12-p-w-bank');
  assert.equal(inLeg.wallet_id, direct.wallet_id);
  assert.equal(outLeg.transfer_id, inLeg.transfer_id);
  assert.ok(outLeg.transfer_id);
  for (const leg of legs) {
    assert.equal(leg.amount, direct.amount);
    assert.equal(leg.date, parent.date);
    assert.equal(leg.time, parent.time);
    assert.equal(leg.created_at, parent.created_at);
    assert.equal(leg.note, null);
    assert.equal(leg.exclude_from_reports, 1);
    assert.equal(leg.source, 'manual');
    assert.equal(leg.category_id, null);
    assert.equal(leg.asset_id, null);
    assert.equal(leg.quantity, null);
    assert.equal(leg.external_ref, null);
  }

  const dbLegs = db.prepare('SELECT * FROM personal_transactions WHERE parent_tx_id = ?').all(parent.id);
  assert.equal(dbLegs.length, 2);

  assert.deepEqual(buildDepositSeedSql(owners, NOW), depositSql);

  const unmigrated = buildDepositSeedSql(owners, NOW, { hasParentTxId: false });
  assert.equal(rows(unmigrated, 'personal_term_deposits').some((d) => d.id === 'seed-abcdef12-dep-direct'), false);
  assert.equal(rows(unmigrated, 'personal_transactions').some((r) => r.parent_tx_id), false);
});

test('buildPictureSeedSql: the seven payments of the made-up pictures the book already has, once each', () => {
  const sql = buildPictureSeedSql([owner('abcdef1234')], NOW);
  const entries = rows(sql, 'personal_transactions');
  assert.deepEqual(
    entries.map((e) => e.amount).sort((a, b) => a - b),
    [45000, 64000, 72000, 99000, 685000, 1398500, 5563900],
  );
  assert.ok(entries.every((e) => e.id.startsWith('seed-abcdef12-pic-') && e.wallet_id === 'seed-abcdef12-pic-vcb'));
  assert.equal(rows(sql, 'personal_wallets').length, 1);
  assert.deepEqual(sql, buildPictureSeedSql([owner('abcdef1234')], NOW));
});
