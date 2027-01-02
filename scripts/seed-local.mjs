#!/usr/bin/env node
// Seeds this checkout's local D1 with one mock fixture per person-history scenario (S1–S18 in
// docs/manual-testing/person-history.md), for every signed-in user ("owner").
//
//   npm run seed:local                 seed (idempotent: INSERT OR IGNORE, ids seed-<owner8>-...)
//   npm run seed:local -- --reset      delete every seed-% row first, then seed
//   npm run seed:local -- --dry-run    print the SQL (copied account rows redacted), change nothing
//   node scripts/seed-local.mjs --from <checkout>   copy users from that checkout's local D1
//                                                   when this one has none yet
//
// Only ever touches the local D1 (`wrangler d1 execute --local`). Sessions and devices are never copied.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DAY = 86400000;
export const CHECKLIST = 'docs/manual-testing/person-history.md';
const SQL_FILE = '.wrangler/seed-local.sql';

/** The non-metadata `*.sqlite` of the local D1 under `<apiDir>/.wrangler`, or null. */
export function localD1File(apiDir) {
  const dir = path.join(apiDir, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
  if (!fs.existsSync(dir)) return null;
  const file = fs.readdirSync(dir).find((n) => n.endsWith('.sqlite') && n !== 'metadata.sqlite');
  return file ? path.join(dir, file) : null;
}

function hasTable(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/**
 * Every row of `users`, each with `ledgerTripId` / `ledgerOwnerPid` when the user already has a
 * `direct` ledger in this database. Opened read-only.
 */
export function readUsers(sqlitePath) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    if (!hasTable(db, 'users')) return [];
    const users = db.prepare('SELECT * FROM users').all().map((u) => ({ ...u }));
    if (!hasTable(db, 'trips') || !hasTable(db, 'participants')) return users;
    const ledger = db.prepare("SELECT id FROM trips WHERE preset = 'direct' AND organiser_user_id = ? LIMIT 1");
    const me = db.prepare('SELECT id FROM participants WHERE trip_id = ? AND user_id = ? ORDER BY sort_order LIMIT 1');
    for (const u of users) {
      const t = ledger.get(u.id);
      if (!t) continue;
      u.ledgerTripId = t.id;
      const p = me.get(t.id, u.id);
      if (p) u.ledgerOwnerPid = p.id;
    }
    return users;
  } finally {
    db.close();
  }
}

function tableColumns(sqlitePath, table) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  } finally {
    db.close();
  }
}

function tableNames(sqlitePath) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
  } finally {
    db.close();
  }
}

export function seedCounts(sqlitePath) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const count = (sql) => db.prepare(sql).get().c;
    return {
      trips: count("SELECT count(*) c FROM trips WHERE id LIKE 'seed-%'"),
      participants: count("SELECT count(*) c FROM participants WHERE id LIKE 'seed-%'"),
      transactions: count("SELECT count(*) c FROM transactions WHERE id LIKE 'seed-%'"),
      shares: count("SELECT count(*) c FROM transaction_shares WHERE transaction_id LIKE 'seed-%'"),
      person_links: count("SELECT count(*) c FROM person_links WHERE participant_id LIKE 'seed-%'"),
      users: count("SELECT count(*) c FROM users WHERE id LIKE 'seed-%'"),
      ...(hasTable(db, 'personal_transactions')
        ? { personal_entries: count("SELECT count(*) c FROM personal_transactions WHERE id LIKE 'seed-%'") }
        : {}),
      ...(hasTable(db, 'personal_activity')
        ? { personal_activity: count("SELECT count(*) c FROM personal_activity WHERE id LIKE 'seed-%'") }
        : {}),
      ...(hasTable(db, 'personal_contract_loans')
        ? { loans: count("SELECT count(*) c FROM personal_contract_loans WHERE id LIKE 'seed-%'") }
        : {}),
    };
  } finally {
    db.close();
  }
}

const normalizeName = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replaceAll("'", "''")}'`;
}

function insert(table, row) {
  const cols = Object.keys(row);
  return `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => lit(row[c])).join(', ')});`;
}

/** `INSERT OR IGNORE` rows for real users, limited to the columns the target `users` table has. */
export function buildUserCopySql(users, targetColumns) {
  const cols = new Set(targetColumns);
  return users
    .filter((u) => !String(u.id).startsWith('seed-'))
    .map((u) => insert('users', Object.fromEntries(Object.entries(u).filter(([k]) => cols.has(k)))));
}

/** A short, id-safe tag for an owner: the first 8 alphanumerics of their user id. */
export function ownerTag(ownerId) {
  return String(ownerId).replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
}

function seedPaydayPlanId(ownerId) {
  return `seed-${ownerTag(ownerId)}-loan-plan-salary`;
}

/** The seeded ids an owner's checklist needs (S16 URL, S17 group link, S18 token). */
export function seedRefs(ownerId) {
  const o = ownerTag(ownerId);
  return {
    hoianTripId: `seed-${o}-hoian`,
    giangPid: `seed-${o}-hoian-giang`,
    dalatGroupToken: `seed-${o}-dalat-g`,
    requestToken: `seed-r-${o}-an`.padEnd(32, '0'),
    attClubTripId: `seed-${o}-att-club`,
    shanghaiTripId: `seed-${o}-shanghai`,
    shanghaiGroupToken: `seed-${o}-mc-g`,
    claimGroupToken: `seed-${o}-claim-g`,
  };
}

/**
 * Pure: the SQL that seeds scenarios S1–S18 for each owner. Every statement is `INSERT OR IGNORE`
 * and every id starts with `seed-<owner8>-`, so running it twice adds nothing.
 */
export function buildSeedSql(owners, now) {
  const end = Date.parse(now);
  const start = end - 30 * DAY;
  const setup = new Date(start - DAY).toISOString();
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const id = (s) => `seed-${o}-${s}`;
    const ownerName = (owner.name || 'Me').trim().slice(0, 40) || 'Me';
    const refs = seedRefs(owner.id);

    const trip = (slug, name, extra = {}) => {
      out.push(insert('trips', {
        id: id(slug), name, preset: 'trip', currency: 'VND', fewest_transfers: 0, round_transfers: 0,
        default_lang: 'vi', organiser_user_id: owner.id, group_token: id(`${slug}-g`), view_token: id(`${slug}-v`),
        version: 1, created_at: setup, ...extra,
      }));
      return id(slug);
    };
    let order = 0;
    const person = (pid, tripId, name, extra = {}) => {
      out.push(insert('participants', {
        id: pid, trip_id: tripId, name, normalized_name: normalizeName(name), user_id: null, is_admin: 0,
        status: 'active', sort_order: order++, created_at: setup, ...extra,
      }));
      return pid;
    };
    const link = (participantId, personPid) =>
      out.push(insert('person_links', { owner_user_id: owner.id, participant_id: participantId, person_pid: personPid, kind: 'merge', created_at: setup }));

    // --- Owner's personal ledger (reuse the real one when it exists).
    let ledger = owner.ledgerTripId;
    let me = owner.ledgerOwnerPid;
    if (!ledger) {
      ledger = trip('ledger', ownerName, { preset: 'direct' });
    }
    if (!me) {
      me = person(id('l-me'), ledger, ownerName, { user_id: owner.id, is_admin: 1 });
    }
    const an = person(id('l-an'), ledger, 'An', { request_token: refs.requestToken });
    const anCu = person(id('l-ancu'), ledger, 'An (cũ)');
    const dung = person(id('l-dung'), ledger, 'Dũng');
    const chi = person(id('l-chi'), ledger, 'Chi');
    link(anCu, an); // S6

    // --- Mock account Khoa with his own ledger holding the owner (S7).
    const khoaId = id('khoa');
    out.push(insert('users', { id: khoaId, google_sub: `seed-khoa-${o}`, name: 'Khoa', custom_profile: 0, created_at: setup }));
    const khoaLedger = trip('khoa-ledger', 'Khoa', { preset: 'direct', organiser_user_id: khoaId });
    const kKhoa = person(id('k-khoa'), khoaLedger, 'Khoa', { user_id: khoaId, is_admin: 1 });
    const kMe = person(id('k-me'), khoaLedger, ownerName, { user_id: owner.id });

    // --- Groups. The owner is each group's admin participant.
    const group = (slug, name, members, extra = {}) => {
      const tripId = trip(slug, name, extra);
      const pids = { me: person(id(`${slug}-me`), tripId, ownerName, { user_id: owner.id, is_admin: 1 }) };
      for (const [key, label] of members) pids[key] = person(id(`${slug}-${key}`), tripId, label);
      return { tripId, ...pids };
    };
    const hoian = group('hoian', 'Hội An (seed)', [['dung', 'Dũng'], ['an', 'An'], ['giang', 'Giang']]);
    link(hoian.an, an); // S9
    const dalat = group('dalat', 'Đà Lạt (seed)', [['an', 'An'], ['binh', 'Bình'], ['minh', 'Minh'], ['ha', 'Hà']], { fewest_transfers: 1 });
    const phuquoc = group('phuquoc', 'Phú Quốc (seed)', [['binh', 'Bình'], ['minh', 'Minh'], ['chi', 'Chi']], { fewest_transfers: 1 });
    const nhatrang = group('nhatrang', 'Nha Trang (seed)', [['binh', 'Bình'], ['minh', 'Minh']], { fewest_transfers: 1 });
    const caulong = group('caulong', 'Cầu lông T5 (seed)', [['chi', 'Chi']], { preset: 'sport', round_transfers: 1 });

    // --- Money, in scenario order.
    const events = [];
    const expense = (tripId, description, amount, payer, shares, extra = {}) =>
      events.push({ kind: 'expense', tripId, description, amount, payer, shares, ...extra });
    const payment = (tripId, from, to, amount, status) => events.push({ kind: 'payment', tripId, from, to, amount, status });

    expense(ledger, 'Lunch', 240000, me, [[me, 120000], [an, 120000]]); // S1
    payment(ledger, an, me, 120000, 'confirmed');
    expense(ledger, 'Taxi', 330000, me, [[me, 165000], [an, 165000]]);
    payment(ledger, an, me, 50000, 'says_paid'); // S2
    expense(ledger, 'Boat', 200000, me, [[me, 100000], [an, 100000]], { status: 'disabled' }); // S3
    expense(ledger, 'Coffee', 90000, an, [[me, 45000], [an, 45000]]); // S4
    expense(ledger, 'Dinner', 400000, dung, [[me, 200000], [dung, 200000]]); // S5
    expense(ledger, 'Snack', 60000, me, [[anCu, 60000]]); // S6
    expense(khoaLedger, 'Fuel', 100000, kKhoa, [[kMe, 100000]]); // S7
    for (let i = 0; i < 25; i++) { // S8
      expense(ledger, `Ăn vặt ${i + 1}`, (10 + ((i * 3) % 5) * 10) * 1000, me, [[chi, (10 + ((i * 3) % 5) * 10) * 1000]]);
    }
    expense(hoian.tripId, 'Lantern tour', 100000, hoian.me, [[hoian.an, 100000]]); // S9
    expense(dalat.tripId, 'Room', 300000, dalat.me, [[dalat.binh, 300000]]); // S10
    expense(dalat.tripId, 'Bus', 90000, dalat.minh, [[dalat.me, 90000]]);
    expense(dalat.tripId, 'Ice cream', 100000, dalat.me, [[dalat.binh, 100000]], { status: 'pending', createdBy: dalat.ha }); // S11
    expense(phuquoc.tripId, 'Villa', 400000, phuquoc.me, [[phuquoc.binh, 400000]]); // S12
    expense(phuquoc.tripId, 'Lunch', 100000, phuquoc.minh, [[phuquoc.me, 100000]]);
    expense(phuquoc.tripId, 'Taxi', 100000, phuquoc.chi, [[phuquoc.me, 100000]]);
    expense(nhatrang.tripId, 'Kayak', 300000, nhatrang.me, [[nhatrang.minh, 300000]]); // S13
    expense(nhatrang.tripId, 'Bar', 300000, nhatrang.minh, [[nhatrang.binh, 300000]]);
    expense(hoian.tripId, 'Lantern', 400000, hoian.dung, [[hoian.me, 200000], [hoian.dung, 200000]]); // S14
    expense(caulong.tripId, 'Court', 250600, caulong.me, [[caulong.me, 125300], [caulong.chi, 125300]]); // S15
    expense(hoian.tripId, 'Tea', 80000, hoian.me, [[hoian.giang, 80000]]); // S16
    payment(hoian.tripId, hoian.giang, hoian.me, 80000, 'confirmed');
    // An old "Vay/Nợ" loan from the personal page (the personal seed links it as intent 'loan'): opening it
    // checks how an existing loan edits now that loans live under "Chia với ai?".
    expense(ledger, 'Cho Dũng mượn', 500000, me, [[dung, 500000]], { fixedId: 'loan-dung' });

    // B9: group expenses carry a category, so picking a suggested title on a group's form fills it.
    const GROUP_CATEGORY = {
      Lunch: 'food-dining', Dinner: 'food-dining', Coffee: 'food-dining', Snack: 'food', Taxi: 'transport-taxi',
      Fuel: 'transport-fuel', Bus: 'transport-bus-train', Room: 'transport-hotel', Villa: 'transport-hotel',
      'Ice cream': 'food', Kayak: 'entertainment', Bar: 'food-liquor', Lantern: 'entertainment',
      'Lantern tour': 'entertainment', Tea: 'food-dining', Boat: 'entertainment', Court: 'entertainment-sports',
    };
    const groupCategory = (description) =>
      GROUP_CATEGORY[description] ?? (description.startsWith('Ăn vặt') ? 'food' : null);

    const step = (end - start) / events.length;
    events.forEach((e, i) => {
      const txId = e.fixedId ? id(e.fixedId) : id(`t${String(i + 1).padStart(2, '0')}`);
      const createdAt = new Date(Math.round(start + (i + 0.5) * step)).toISOString();
      const base = {
        id: txId, root_id: txId, parent_id: null, is_latest: 1, trip_id: e.tripId, currency: 'VND',
        spent_on: createdAt.slice(0, 10), created_at: createdAt, updated_at: createdAt,
      };
      if (e.kind === 'payment') {
        out.push(insert('transactions', {
          ...base, type: 'payment', description: '', amount: e.amount,
          amount_confirmed: e.status === 'confirmed' ? e.amount : null,
          payer_id: e.from, to_id: e.to, split_mode: 'equal', status: e.status,
          created_by_participant_id: e.from, confirmed_by_participant_id: e.status === 'confirmed' ? e.to : null,
        }));
        return;
      }
      const status = e.status ?? 'approved';
      out.push(insert('transactions', {
        ...base, type: 'expense', description: e.description, category_key: groupCategory(e.description),
        amount: e.amount, amount_confirmed: null,
        payer_id: e.payer, to_id: null, split_mode: 'amounts', status,
        disabled_by_user_id: status === 'disabled' ? owner.id : null,
        created_by_participant_id: e.createdBy ?? e.payer, confirmed_by_participant_id: null,
      }));
      for (const [pid, amount] of e.shares) {
        out.push(insert('transaction_shares', { transaction_id: txId, participant_id: pid, input_value: amount, input_auto: 0, amount }));
      }
    });
  }
  return out;
}

/**
 * Pure: builds SQL for "Cầu lông CN (seed)" with 7 planned->billed sessions per real owner,
 * covering regular, rare, flaky, topGuest, back, new, and wantedStamp.
 */
export function buildAttendanceSeedSql(owners, now) {
  const end = Date.parse(now);
  const setup = new Date(end - 50 * DAY).toISOString();
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const id = (s) => `seed-${o}-att-${s}`;
    const ownerName = (owner.name || 'Me').trim().slice(0, 40) || 'Me';
    const tripId = id('club');

    out.push(insert('trips', {
      id: tripId, name: 'Cầu lông CN (seed)', preset: 'sport', currency: 'VND',
      fewest_transfers: 0, round_transfers: 1, default_lang: 'vi', organiser_user_id: owner.id,
      group_token: id('g'), view_token: id('v'), version: 1, created_at: setup,
    }));

    let order = 0;
    const person = (slug, name, extra = {}) => {
      const pid = id(slug);
      out.push(insert('participants', {
        id: pid, trip_id: tripId, name, normalized_name: normalizeName(name), user_id: null,
        is_admin: 0, status: 'active', sort_order: order++, created_at: setup, ...extra,
      }));
      return pid;
    };

    const me = person('me', ownerName, { user_id: owner.id, is_admin: 1 });
    const an = person('an', 'An');
    const binh = person('binh', 'Bình');
    const chi = person('chi', 'Chi');
    const dung = person('dung', 'Dũng');
    const ha = person('ha', 'Hà');
    const giang = person('giang', 'Giang');

    const sessions = [
      [[me, an, binh, chi, ha], [[me, 1], [an, 1], [binh, 1], [chi, 1], [dung, 1], [ha, 1]]],
      [[me, an, binh, chi, ha], [[me, 1], [an, 1], [binh, 1], [chi, 1]]],
      [[me, an, binh, chi, ha], [[me, 1], [an, 1], [chi, 1], [ha, 1]]],
      [[me, an, binh, chi, ha], [[me, 1], [an, 1], [chi, 1]]],
      [[me, an, binh, chi, ha], [[me, 1], [an, 2], [ha, 1]]],
      [[me, an, binh, chi, ha, giang], [[me, 1], [an, 3], [giang, 1]]],
      [[me, an, binh, chi, ha, giang], [[me, 1], [an, 2], [chi, 1], [dung, 1], [ha, 1], [giang, 1]]],
    ];

    const slotRate = 100000;
    sessions.forEach(([planIds, billEntries], idx) => {
      const n = idx + 1;
      const daysAgo = (sessions.length - idx) * 7 - 6;
      const planAt = new Date(end - (daysAgo + 2) * DAY).toISOString();
      const billAt = new Date(end - daysAgo * DAY).toISOString();
      const spentOn = billAt.slice(0, 10);
      const rootId = id(`s${n}-p`);
      const billId = id(`s${n}-b`);

      const planMeta = JSON.stringify({
        sport: {
          planning: true,
          court: slotRate * planIds.length,
          shuttlecocks: [],
          extra: 0,
          rule: { kind: 'equal' },
          entries: planIds.map((pid) => ({ participantId: pid, maleSlots: 1, femaleSlots: 0 })),
          maleSlotRate: 0,
          femaleSlotRate: 0,
        },
      });

      out.push(insert('transactions', {
        id: rootId, root_id: rootId, parent_id: null, is_latest: 0, trip_id: tripId, type: 'expense',
        description: `Buổi ${n} (Chủ nhật)`, amount: 0, amount_confirmed: null, currency: 'VND',
        payer_id: me, to_id: null, split_mode: 'amounts', status: 'approved', spent_on: spentOn,
        meta_json: planMeta, created_by_participant_id: me, created_at: planAt, updated_at: planAt,
      }));

      const totalSlots = billEntries.reduce((sum, [, slots]) => sum + slots, 0);
      const totalAmount = slotRate * totalSlots;
      const billMeta = JSON.stringify({
        sport: {
          planning: false,
          court: totalAmount,
          shuttlecocks: [],
          extra: 0,
          rule: { kind: 'equal' },
          entries: billEntries.map(([pid, slots]) => ({ participantId: pid, maleSlots: slots, femaleSlots: 0 })),
          maleSlotRate: slotRate,
          femaleSlotRate: 0,
        },
      });

      out.push(insert('transactions', {
        id: billId, root_id: rootId, parent_id: rootId, is_latest: 1, trip_id: tripId, type: 'expense',
        description: `Buổi ${n} (Chủ nhật)`, amount: totalAmount, amount_confirmed: null, currency: 'VND',
        payer_id: me, to_id: null, split_mode: 'amounts', status: 'approved', spent_on: spentOn,
        meta_json: billMeta, created_by_participant_id: me, created_at: billAt, updated_at: billAt,
      }));

      for (const [pid, slots] of billEntries) {
        const share = slotRate * slots;
        out.push(insert('transaction_shares', {
          transaction_id: billId, participant_id: pid, input_value: share, input_auto: 0, amount: share,
        }));
      }
    });
  }

  return out;
}

/**
 * Pure: builds SQL for "Thượng Hải" (multi-currency travel group) per real owner,
 * with CNY (bank-total & unit-rate), VND-only, JPY (exact amounts), and a partial payment.
 */
/**
 * Pure: "Nhận tên (seed)", a group the owner is NOT in, with a guest named like the owner (the last word of their
 * name, as "Định" for "Nguyễn Phạm Quang Định"), for claiming a name as a signed-in user
 * (docs/manual-testing/claim-identity.md). Its admin is another real account when there is one, so the owner can
 * approve the claim from there too; otherwise a mock admin.
 */
export function buildClaimSeedSql(owners, now) {
  const setup = new Date(Date.parse(now) - 3 * DAY).toISOString();
  const out = [];
  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const id = (s) => `seed-${o}-claim-${s}`;
    const ownerName = (owner.name || 'Me').trim().slice(0, 40) || 'Me';
    const guestName = ownerName.split(/\s+/).at(-1) || ownerName;
    const other = owners.find((u) => u.id !== owner.id);
    let adminUserId = other?.id;
    let adminName = other ? (other.name || 'Admin').trim().slice(0, 40) || 'Admin' : 'Lan';
    if (!other) {
      adminUserId = id('lan');
      out.push(insert('users', { id: adminUserId, google_sub: `seed-claim-lan-${o}`, name: adminName, custom_profile: 0, created_at: setup }));
    }
    const tripId = `seed-${o}-claim`;
    out.push(insert('trips', {
      id: tripId, name: 'Nhận tên (seed)', preset: 'trip', currency: 'VND', fewest_transfers: 0, round_transfers: 0,
      default_lang: 'vi', organiser_user_id: adminUserId, group_token: id('g'), view_token: id('v'), version: 1, created_at: setup,
    }));
    let order = 0;
    const person = (slug, name, extra = {}) => {
      const pid = id(slug);
      out.push(insert('participants', {
        id: pid, trip_id: tripId, name, normalized_name: normalizeName(name), user_id: null, is_admin: 0,
        status: 'active', sort_order: order++, created_at: setup, ...extra,
      }));
      return pid;
    };
    const admin = person('admin', adminName, { user_id: adminUserId, is_admin: 1 });
    const guest = person('guest', guestName);
    const thao = person('thao', 'Thảo');
    const txId = id('e1');
    out.push(insert('transactions', {
      id: txId, root_id: txId, parent_id: null, is_latest: 1, trip_id: tripId, currency: 'VND', spent_on: setup.slice(0, 10),
      created_at: setup, updated_at: setup, type: 'expense', description: 'Lẩu', amount: 450000, amount_confirmed: null,
      payer_id: admin, to_id: null, split_mode: 'amounts', status: 'approved', created_by_participant_id: admin,
      confirmed_by_participant_id: null,
    }));
    for (const pid of [admin, guest, thao]) {
      out.push(insert('transaction_shares', { transaction_id: txId, participant_id: pid, input_value: 150000, input_auto: 0, amount: 150000 }));
    }
  }
  return out;
}

export function buildMultiCurrencySeedSql(owners, now, { hasMultiCurrency = true } = {}) {
  const end = Date.parse(now);
  const setup = new Date(end - 10 * DAY).toISOString();
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const id = (s) => `seed-${o}-mc-${s}`;
    const ownerName = (owner.name || 'Me').trim().slice(0, 40) || 'Me';
    const tripId = `seed-${o}-shanghai`;

    out.push(insert('trips', {
      id: tripId, name: 'Thượng Hải', preset: 'trip', currency: 'VND',
      fewest_transfers: 0, round_transfers: 1, default_lang: 'vi', organiser_user_id: owner.id,
      group_token: id('g'), view_token: id('v'), version: 1, created_at: setup,
      ...(hasMultiCurrency ? { multi_currency: 1 } : {}),
    }));

    let order = 0;
    const person = (slug, name, extra = {}) => {
      const pid = id(slug);
      out.push(insert('participants', {
        id: pid, trip_id: tripId, name, normalized_name: normalizeName(name), user_id: null,
        is_admin: 0, status: 'active', sort_order: order++, created_at: setup, ...extra,
      }));
      return pid;
    };

    const me = person('me', ownerName, { user_id: owner.id, is_admin: 1 });
    const an = person('an', 'An');
    const binh = person('binh', 'Bình');

    const events = [
      {
        slug: 'e1',
        kind: 'expense',
        description: 'Lẩu Trùng Khánh',
        categoryKey: 'food-dining',
        amount: 668450,
        payer: me,
        splitMode: 'equal',
        shares: [[me, 222817, 1], [an, 222817, 1], [binh, 222816, 1]],
        meta: {
          fx: {
            currency: 'CNY',
            amount: 18500,
            rate: 3613.243243,
            rateMode: 'total',
            rateSource: 'manual',
            shares: [
              { participantId: me, amount: 6167 },
              { participantId: an, amount: 6167 },
              { participantId: binh, amount: 6166 },
            ],
          },
        },
      },
      {
        slug: 'e2',
        kind: 'expense',
        description: 'Vé tàu cao tốc',
        categoryKey: 'transport-bus-train',
        amount: 1080000,
        payer: binh,
        splitMode: 'equal',
        shares: [[me, 360000, 1], [an, 360000, 1], [binh, 360000, 1]],
        meta: {
          fx: {
            currency: 'CNY',
            amount: 30000,
            rate: 3600,
            rateMode: 'rate',
            rateSource: 'manual',
            shares: [
              { participantId: me, amount: 10000 },
              { participantId: an, amount: 10000 },
              { participantId: binh, amount: 10000 },
            ],
          },
        },
      },
      {
        slug: 'e3',
        kind: 'expense',
        description: 'Sim 4G',
        amount: 300000,
        payer: me,
        splitMode: 'equal',
        shares: [[me, 100000, 1], [an, 100000, 1], [binh, 100000, 1]],
        meta: null,
      },
      {
        slug: 'e4',
        kind: 'expense',
        description: 'Đồ ăn sân bay',
        amount: 201600,
        payer: an,
        splitMode: 'amounts',
        shares: [[me, 117600, 117600], [an, 84000, 84000]],
        meta: {
          fx: {
            currency: 'JPY',
            amount: 1200,
            rate: 168,
            rateMode: 'rate',
            rateSource: 'manual',
            shares: [
              { participantId: me, amount: 700, inputValue: 700 },
              { participantId: an, amount: 500, inputValue: 500 },
            ],
          },
        },
      },
      {
        slug: 'p1',
        kind: 'payment',
        from: an,
        to: me,
        amount: 100000,
        status: 'confirmed',
      },
    ];

    events.forEach((e, idx) => {
      const txId = id(e.slug);
      const createdAt = new Date(end - (events.length - idx) * DAY).toISOString();
      const base = {
        id: txId, root_id: txId, parent_id: null, is_latest: 1, trip_id: tripId, currency: 'VND',
        spent_on: createdAt.slice(0, 10), created_at: createdAt, updated_at: createdAt,
      };
      if (e.kind === 'payment') {
        out.push(insert('transactions', {
          ...base, type: 'payment', description: '', amount: e.amount, amount_confirmed: e.amount,
          payer_id: e.from, to_id: e.to, split_mode: 'equal', status: e.status,
          created_by_participant_id: e.from, confirmed_by_participant_id: e.to,
        }));
        return;
      }
      out.push(insert('transactions', {
        ...base, type: 'expense', description: e.description, category_key: e.categoryKey ?? null,
        amount: e.amount, amount_confirmed: null,
        payer_id: e.payer, to_id: null, split_mode: e.splitMode, status: 'approved',
        meta_json: e.meta ? JSON.stringify(e.meta) : null,
        created_by_participant_id: e.payer, confirmed_by_participant_id: null,
      }));
      for (const [pid, amount, inputValue] of e.shares) {
        out.push(insert('transaction_shares', {
          transaction_id: txId, participant_id: pid, input_value: inputValue, input_auto: 0, amount,
        }));
      }
    });
  }

  return out;
}

// Starter category keys (apps/api/src/personal/starterCategories.ts). The server creates them
// lazily as `<userId>:<key>`; the seed creates the same rows so either side can go first.
const STARTER_CATEGORIES = [
  ['food', null, 'expense', 'Ăn uống', 'utensils', 0],
  ['transport', null, 'expense', 'Di chuyển', 'bus', 1],
  ['shopping', null, 'expense', 'Mua sắm', 'shopping-bag', 2],
  ['bills', null, 'expense', 'Hóa đơn', 'receipt', 3],
  ['health', null, 'expense', 'Sức khỏe', 'heart-pulse', 4],
  ['invest', null, 'expense', 'Đầu tư', 'trending-up', 5],
  ['tax', null, 'expense', 'Thuế', 'landmark', 6],
  ['fee', null, 'expense', 'Phí', 'badge-percent', 7],
  ['invest-stock', 'invest', 'expense', 'Cổ phiếu', 'candlestick-chart', 0],
  ['invest-crypto', 'invest', 'expense', 'Crypto', 'coins', 1],
  ['invest-etf', 'invest', 'expense', 'ETF', 'pie-chart', 2],
  ['invest-gold', 'invest', 'expense', 'Vàng', 'gem', 3],
  ['general', null, 'expense', 'Chung', 'tag', 8],
  ['salary', null, 'income', 'Lương', 'wallet', 0],
  ['interest', null, 'income', 'Lãi', 'piggy-bank', 1],
  ['dividend', null, 'income', 'Cổ tức', 'coins', 2],
  ['other-income', null, 'income', 'Thu nhập khác', 'gift', 3],
];

/** A raw SQL expression for `insert()` values (a sub-select), never user data. */
const raw = (sql) => ({ raw: sql });

function personalLit(v) {
  return v && typeof v === 'object' && 'raw' in v ? v.raw : lit(v);
}

function personalInsert(table, row) {
  const cols = Object.keys(row);
  return `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => personalLit(row[c])).join(', ')});`;
}

/** Deterministic 0..1 numbers so a re-seed builds the same rows. */
function rng(seedText) {
  let a = [...seedText].reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure: Sổ chi tiêu fixtures for /transactions search and date picks (#133 / PR #139), per owner.
 * Turns the personal area on, adds 4 wallets (one archived), a custom sub-category, 6 tags,
 * 3 assets and ~18 months of entries (with 3 empty months 8–10 months back and one entry 26
 * months back), then bumps the owner's sync epoch so every browser copy downloads afresh.
 */
export function buildPersonalSeedSql(owners, now, { hasFx = true, hasWalletOptions = true, hasParentTxId = true } = {}) {
  const VN = 7 * 3600000;
  const todayMs = Date.parse(now) + VN;
  const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
  const today = dayStr(todayMs);
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const uid = owner.id;
    const pid = (s) => `seed-${o}-p-${s}`;
    const rand = rng(o);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const between = (lo, hi, stepK = 1000) => Math.round((lo + rand() * (hi - lo)) / stepK) * stepK;
    const setup = new Date(todayMs - 800 * DAY).toISOString();
    const nowIso = new Date(Date.parse(now)).toISOString();

    out.push(`INSERT INTO user_personal_settings (user_id, enabled, updated_at) VALUES (${lit(uid)}, 1, ${lit(nowIso)}) ON CONFLICT(user_id) DO UPDATE SET enabled = 1, updated_at = excluded.updated_at;`);

    // --- Categories: starters (same ids as the server makes) + one seeded sub-category.
    const cat = (key) => `${uid}:${key}`;
    for (const [key, parent, type, name, icon, sort] of STARTER_CATEGORIES) {
      out.push(personalInsert('personal_categories', {
        id: cat(key), user_id: uid, parent_id: parent ? cat(parent) : null, type, name, icon, hidden: 0,
        sort_order: sort, created_at: setup, updated_at: setup,
      }));
    }
    const coffeeCat = pid('cat-coffee');
    out.push(personalInsert('personal_categories', {
      id: coffeeCat, user_id: uid, parent_id: cat('food'), type: 'expense', name: 'Cà phê', icon: 'coffee',
      hidden: 0, sort_order: 0, created_at: setup, updated_at: setup,
    }));

    // A tight monthly "Cà phê" budget, so saving one coffee shows the post-save budget snackbar (#184).
    const monthStart = `${today.slice(0, 7)}-01`;
    const coffeeBudget = pid('budget-coffee');
    out.push(personalInsert('personal_budgets', {
      id: coffeeBudget, user_id: uid, name: 'Cà phê', target_kind: 'category', target_id: coffeeCat, currency: 'VND',
      period_kind: 'month', month_start_day: 1, from_date: null, to_date: null, suggestion_dismissed_until: null,
      created_on: monthStart, created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_budget_limits', { budget_id: coffeeBudget, effective_from: monthStart, amount: 300000 }));

    // "Cho vay" (lend) starter: the server makes it lazily; the seed's old loan needs it now.
    out.push(personalInsert('personal_categories', {
      id: cat('lend'), user_id: uid, parent_id: null, type: 'expense', name: 'Cho vay', icon: 'hand-coins',
      hidden: 0, sort_order: 9, system_key: 'lend', created_at: setup, updated_at: setup,
    }));
    // "Đi vay" (borrow), the fixed income category a loan's money comes in under (the loan seed's
    // second disbursement needs it now; the server would create it lazily).
    out.push(personalInsert('personal_categories', {
      id: cat('borrow'), user_id: uid, parent_id: null, type: 'income', name: 'Đi vay', icon: 'handshake',
      hidden: 0, sort_order: 4, system_key: 'borrow', created_at: setup, updated_at: setup,
    }));

    // --- Wallets. The cash wallet becomes the default only when the owner has none.
    const startDate = dayStr(todayMs - 800 * DAY);
    const wallet = (slug, name, startAmount, kind, sort, extra = {}) => {
      const wid = pid(`w-${slug}`);
      out.push(personalInsert('personal_wallets', {
        id: wid, user_id: uid, name, currency: extra.currency ?? 'VND', start_amount: startAmount, start_date: extra.startDate ?? startDate,
        is_default: 0, created_at: setup, updated_at: setup,
      }));
      out.push(personalInsert('personal_wallet_settings', {
        wallet_id: wid, user_id: uid, kind, start_cost_vnd: null, icon: null, sort_order: sort,
        archived_at: extra.archivedAt ?? null, updated_at: setup,
      }));
      if (hasWalletOptions && extra.linkedBankCode) {
        out.push(personalInsert('personal_wallet_options', {
          wallet_id: wid, user_id: uid, exclude_from_reports: 0, enable_notification: 0,
          linked_bank_code: extra.linkedBankCode, updated_at: setup,
        }));
      }
      return wid;
    };
    const cash = wallet('cash', 'Tiền mặt (seed)', 2000000, 'everyday', 100);
    const bank = wallet('bank', 'Techcombank (seed)', 30000000, 'everyday', 101);
    const invest = wallet('invest', 'Ví đầu tư (seed)', 0, 'investment', 102);
    const momo = wallet('momo', 'MoMo cũ (seed)', 500000, 'everyday', 103, { archivedAt: new Date(todayMs - 330 * DAY).toISOString() });
    const usd = wallet('usd', 'USD Card', 50000, 'everyday', 104, { currency: 'USD' });
    // Spreadsheet import (#119) wallets.
    const vcb = wallet('vcb', 'VCB (seed)', 60000000, 'everyday', 105, { startDate: '2026-11-01', linkedBankCode: 'VCB' });
    wallet('acb', 'ACB (seed)', 10000000, 'everyday', 106, { startDate: '2026-11-01', linkedBankCode: 'ACB' });
    wallet('infina', 'Infina (seed)', 5000000, 'everyday', 107, { startDate: '2026-11-01' });
    wallet('tikop', 'Tikop (seed)', 25000000, 'everyday', 108, { startDate: '2026-11-01' });
    wallet('ssi', 'SSI (seed)', 5000000, 'investment', 109, { startDate: '2026-11-01' });
    // The seeded ledger's old loan to Dũng (buildSeedSql) as a personal-page loan link, paid from cash.
    const ledgerTrip = owner.ledgerTripId ?? `seed-${o}-ledger`;
    out.push(personalInsert('personal_group_links', {
      user_id: uid, root_id: `seed-${o}-loan-dung`, trip_id: ledgerTrip, wallet_id: cash,
      category_id: raw(`(SELECT id FROM personal_categories WHERE user_id = ${lit(uid)} AND system_key = 'lend')`),
      intent: 'loan', exclude_from_reports: 0, created_at: setup, updated_at: setup, sync_version: 0,
    }));
    out.push(`UPDATE personal_wallets SET is_default = 1 WHERE id = ${lit(cash)} AND NOT EXISTS (SELECT 1 FROM personal_wallets WHERE user_id = ${lit(uid)} AND is_default = 1);`);

    // --- Tags and assets: linked by name, so an owner's own same-named tag/asset is reused.
    for (const name of ['congtac', 'giadinh', 'dulich-dalat', 'Tết', 'sinhnhat', 'hoàn-tiền']) {
      out.push(personalInsert('personal_tags', { id: pid(`tag-${normalizeName(name)}`), user_id: uid, name, created_at: setup }));
    }
    const assets = [['btc', 'BTC', 'BTC', 'Crypto', 8], ['fpt', 'FPT', 'cp', 'Cổ phiếu', 0], ['sjc', 'Vàng SJC', 'chỉ', 'Vàng', 1]];
    assets.forEach(([slug, name, unit, group, decimals], i) => out.push(personalInsert('personal_assets', {
      id: pid(`a-${slug}`), user_id: uid, name, unit, group_name: group, decimals, hidden: 0, sort_order: 100 + i,
      created_at: setup, updated_at: setup,
    })));
    const assetRef = (name) => raw(`(SELECT id FROM personal_assets WHERE user_id = ${lit(uid)} AND lower(name) = lower(${lit(name)}))`);

    // --- Entries.
    let n = 0;
    const entry = (date, type, walletId, amount, fields = {}) => {
      if (date > today) return null;
      const id = fields.id ?? pid(`e${String(++n).padStart(4, '0')}`);
      const time = fields.time ?? null;
      const rawMs = Date.parse(`${date}T${time ?? '12:00'}:00.000Z`) - VN;
      const stamp = new Date(Math.min(rawMs, Date.parse(now))).toISOString();
      out.push(personalInsert('personal_transactions', {
        id, user_id: uid, wallet_id: walletId, type, amount, category_id: fields.category ?? null,
        transfer_id: fields.transferId ?? null,
        ...(hasParentTxId && fields.parentTxId ? { parent_tx_id: fields.parentTxId } : {}),
        asset_id: fields.asset ?? null, quantity: fields.quantity ?? null,
        date, time, note: fields.note ?? null, exclude_from_reports: fields.exclude ? 1 : 0, source: 'manual',
        external_ref: null, created_at: stamp, updated_at: stamp, sync_version: 0,
      }));
      for (const tag of fields.tags ?? []) {
        out.push(`INSERT OR IGNORE INTO personal_transaction_tags (transaction_id, tag_id) SELECT ${lit(id)}, id FROM personal_tags WHERE user_id = ${lit(uid)} AND lower(name) = lower(${lit(tag)});`);
      }
      if (hasFx && fields.fx) {
        out.push(personalInsert('personal_transaction_fx', {
          transaction_id: id,
          user_id: uid,
          currency: fields.fx.currency,
          amount: fields.fx.amount,
          rate: fields.fx.rate,
          rate_mode: fields.fx.rateMode,
          rate_source: fields.fx.rateSource,
          created_at: stamp,
        }));
      }
      return id;
    };
    const transfer = (date, from, to, amount, note) => {
      if (date > today) return;
      const tid = pid(`x${String(n + 1).padStart(4, '0')}`);
      entry(date, 'transfer_out', from, amount, { transferId: tid, note, exclude: true });
      entry(date, 'transfer_in', to, amount, { transferId: tid, note, exclude: true });
    };
    const time = () => `${String(7 + Math.floor(rand() * 15)).padStart(2, '0')}:${String(Math.floor(rand() * 60)).padStart(2, '0')}`;

    const coffees = ['Cà phê sữa đá', 'Cà phê muối', 'Bạc xỉu', 'Cà phê đen Highlands', null];
    const meals = ['Phở bò', 'Bún chả Hà Nội', 'Cơm tấm sườn', 'Bánh mì', 'Bún bò Huế', 'Lẩu với bạn'];
    const rides = ['Grab đi làm', 'Grab về nhà', 'Đổ xăng', 'Gửi xe'];
    const shops = ['Shopee: áo khoác', 'Tiki: sách', 'Giày chạy bộ', 'Đồ gia dụng'];

    const base = new Date(todayMs);
    for (let back = 17; back >= 0; back--) {
      if (back >= 8 && back <= 10) continue; // three empty months in a row
      const y = base.getUTCFullYear();
      const m = base.getUTCMonth() - back;
      const first = Date.UTC(y, m, 1);
      const daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const on = (d) => dayStr(first + (Math.min(d, daysIn) - 1) * DAY);
      const label = `${new Date(first).getUTCMonth() + 1}/${new Date(first).getUTCFullYear()}`;
      const isTet = new Date(first).getUTCMonth() === 1; // February

      entry(on(1), 'expense', bank, 6500000, { category: cat('bills'), note: 'Tiền nhà', tags: ['giadinh'] });
      entry(on(5), 'income', bank, 25000000, { category: cat('salary'), note: `Lương tháng ${label}`, time: '09:00' });
      entry(on(10), 'expense', bank, between(500000, 1200000), { category: cat('bills'), note: 'Tiền điện', tags: ['giadinh'] });
      entry(on(12), 'expense', bank, 220000, { category: cat('bills'), note: 'Internet FPT' });
      entry(on(28), 'income', bank, between(80000, 150000), { category: cat('interest'), note: 'Lãi tiết kiệm' });
      transfer(on(6), bank, cash, 3000000, 'Rút tiền mặt');
      transfer(on(7), bank, invest, 5000000, 'Nạp ví đầu tư');
      entry(on(8), 'buy', invest, 2000000, { asset: assetRef('BTC'), quantity: between(80000, 160000, 1), note: 'Mua BTC định kỳ' });
      entry(on(9), 'buy', invest, between(2400000, 2800000, 10000), { asset: assetRef('FPT'), quantity: 20, note: 'Mua FPT' });
      for (let i = 0; i < 12; i++) {
        entry(on(1 + Math.floor(rand() * daysIn)), 'expense', cash, between(25000, 65000), { category: coffeeCat, note: pick(coffees), time: time() });
      }
      for (let i = 0; i < 7; i++) {
        entry(on(1 + Math.floor(rand() * daysIn)), 'expense', pick([cash, bank]), between(35000, 450000), { category: cat('food'), note: pick(meals), time: time(), tags: rand() < 0.2 ? ['congtac'] : [] });
      }
      for (let i = 0; i < 5; i++) {
        entry(on(1 + Math.floor(rand() * daysIn)), 'expense', cash, between(20000, 120000), { category: cat('transport'), note: pick(rides) });
      }
      entry(on(15 + Math.floor(rand() * 10)), 'expense', bank, between(300000, 1500000), { category: cat('shopping'), note: pick(shops) });
      if (isTet) {
        entry(on(8), 'expense', cash, 5000000, { category: cat('shopping'), note: 'Lì xì Tết', tags: ['Tết', 'giadinh'] });
        entry(on(9), 'expense', bank, 2500000, { category: cat('shopping'), note: 'Đồ cúng Tết', tags: ['Tết'] });
        entry(on(10), 'income', cash, 2000000, { category: cat('other-income'), note: 'Tiền mừng tuổi', tags: ['Tết'] });
      }
      if (back >= 11 && back <= 15) { // the archived wallet's history
        entry(on(14), 'expense', momo, between(50000, 200000), { category: cat('bills'), note: 'Nạp điện thoại MoMo' });
        entry(on(18), 'expense', momo, between(30000, 90000), { category: coffeeCat, note: 'Cà phê qua MoMo' });
      }
    }

    // A trip two months back, a birthday, a lent amount kept out of reports, a sale, a refund.
    const ago = (days) => dayStr(todayMs - days * DAY);
    for (const [d, note, amount, category] of [[62, 'Vé xe Đà Lạt', 600000, 'transport'], [61, 'Homestay Đà Lạt', 1800000, 'bills'], [61, 'Bánh tráng nướng', 60000, 'food'], [60, 'Dâu tây Đà Lạt', 150000, 'food'], [59, 'Cà phê Túi Mơ To', 90000, 'food']]) {
      entry(ago(d), 'expense', cash, amount, { category: cat(category), note, tags: ['dulich-dalat'] });
    }
    entry(ago(45), 'expense', bank, 850000, { category: cat('shopping'), note: 'Quà sinh nhật mẹ', tags: ['sinhnhat', 'giadinh'] });
    entry(ago(33), 'expense', bank, 3000000, { note: 'Cho Minh mượn', exclude: true });
    entry(ago(95), 'sell', invest, 3200000, { asset: assetRef('FPT'), quantity: 25, note: 'Bán FPT chốt lời' });
    entry(ago(120), 'buy', invest, 8500000, { asset: assetRef('Vàng SJC'), quantity: 10, note: 'Mua 1 chỉ vàng' });
    if (hasParentTxId) {
      // Direct gold buy: parent in the investment wallet plus linked transfer legs from Techcombank (matching linkedMoveStmts).
      const directGoldDate = ago(15);
      const directGoldId = entry(directGoldDate, 'buy', invest, 15000000, {
        id: pid('direct-gold'), asset: assetRef('Vàng SJC'), quantity: 10, note: 'Mua trực tiếp 1 chỉ vàng SJC',
      });
      if (directGoldId) {
        const directGoldXfer = pid('direct-gold-xfer');
        entry(directGoldDate, 'transfer_out', bank, 15000000, {
          id: pid('direct-gold-out'), transferId: directGoldXfer, parentTxId: directGoldId, exclude: true,
        });
        entry(directGoldDate, 'transfer_in', invest, 15000000, {
          id: pid('direct-gold-in'), transferId: directGoldXfer, parentTxId: directGoldId, exclude: true,
        });
      }
    }
    entry(ago(18), 'income', bank, 250000, { category: cat('other-income'), note: 'Hoàn tiền Shopee', tags: ['hoàn-tiền'] });
    entry(ago(790), 'expense', bank, 12000000, { category: cat('shopping'), note: 'Mua laptop cũ' });

    // One entry on every quick-pick boundary: today, yesterday, this/last week, last 30 days.
    entry(ago(0), 'expense', cash, 45000, { category: coffeeCat, note: 'Cà phê sáng nay', time: '07:45' });
    entry(ago(0), 'expense', cash, 55000, { category: cat('food'), note: 'Bún chả trưa nay', time: '12:10', tags: ['congtac'] });
    entry(ago(1), 'expense', bank, 320000, { category: cat('health'), note: 'Thuốc cảm', time: '20:30' });
    entry(ago(7), 'expense', cash, 150000, { category: cat('food'), note: 'Ăn tối tuần trước', tags: ['congtac'] });
    entry(ago(29), 'expense', bank, 499000, { category: cat('fee'), note: 'Phí thường niên thẻ' });

    // Foreign-currency personal entries (CNY -> VND rate/total, CNY -> USD rate).
    entry(ago(2), 'expense', bank, 432000, {
      id: pid('fx-hotpot'),
      category: cat('food'),
      note: 'Lẩu Haidilao',
      time: '19:30',
      fx: { currency: 'CNY', amount: 12000, rate: 3600, rateMode: 'rate', rateSource: 'manual' },
    });
    entry(ago(3), 'expense', bank, 2017000, {
      id: pid('fx-tea'),
      category: cat('food'),
      note: 'Trà sữa + quà',
      time: '15:15',
      fx: { currency: 'CNY', amount: 56000, rate: 3601.7857, rateMode: 'total', rateSource: 'manual' },
    });
    entry(ago(4), 'expense', usd, 1177, {
      id: pid('fx-taxi'),
      category: cat('transport'),
      note: 'Taxi',
      time: '21:10',
      fx: { currency: 'CNY', amount: 8500, rate: 0.13843, rateMode: 'rate', rateSource: 'online' },
    });

    // Spreadsheet import (#119): type conflict (vs VCB 1111 -> ACB 3333 transfer) and exact likely duplicate.
    entry('2026-11-19', 'expense', vcb, 2000000, {
      id: pid('imp-conflict'),
      time: '08:13',
      category: cat('general'),
      note: 'Chuyển khoản (đã ghi)',
    });
    entry('2026-11-16', 'expense', vcb, 120000, {
      id: pid('imp-dup'),
      time: '19:24',
      category: cat('transport'),
      note: 'Thay nhớt',
    });

    // Every browser copy downloads afresh (new epoch) on its next sync.
    out.push(`INSERT INTO personal_sync_state (user_id, version, epoch, purged_version, updated_at) VALUES (${lit(uid)}, 1, 1, 0, ${lit(nowIso)}) ON CONFLICT(user_id) DO UPDATE SET version = version + 1, epoch = epoch + 1, updated_at = excluded.updated_at;`);
  }
  return out;
}

/**
 * Pure: Contract loan planner fixtures (#123), per owner.
 * Seeds a "Quỹ nhà" wallet (~310.000.000₫) with a #122 fund link, two Techcombank loans
 * ("Techcombank – HĐ chính" with 2 principal + 1 yearly interest payments, and
 * "Techcombank – HĐ ưu đãi" with paid_by='other'), one irregular expense 3 months back,
 * a current distribution plan with a fixed day trigger and loan line, one confirmed
 * alloc_transfer (3.000.000₫), and one waiting group of 3 alloc_transfer items.
 */
export function buildLoanSeedSql(owners, now) {
  const VN = 7 * 3600000;
  const todayMs = Date.parse(now) + VN;
  const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
  const nowIso = new Date(Date.parse(now)).toISOString();
  const setup = '2024-03-15T00:00:00.000Z';
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const uid = owner.id;
    const lid = (s) => `seed-${o}-loan-${s}`;
    const pid = (s) => `seed-${o}-p-${s}`;
    const cat = (key) => `${uid}:${key}`;
    const bankWallet = pid('w-bank');

    const base = new Date(todayMs);

    // --- House fund wallet ("Quỹ nhà"): balance 310.000.000₫ (773M start + 3M saved transfer - 466M payments).
    const houseFundWallet = lid('w-house-fund');
    out.push(personalInsert('personal_wallets', {
      id: houseFundWallet, user_id: uid, name: 'Quỹ nhà', currency: 'VND',
      start_amount: 773000000, start_date: '2024-03-15', is_default: 0,
      created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_wallet_settings', {
      wallet_id: houseFundWallet, user_id: uid, kind: 'saving', start_cost_vnd: null,
      icon: null, sort_order: 104, archived_at: null, updated_at: setup,
    }));
    // A goal without a date that is already full (310M of 300M).
    out.push(personalInsert('personal_saving_goals', {
      wallet_id: houseFundWallet, user_id: uid, target_amount: 300000000,
      target_date: null, reached_at: null, updated_at: setup,
    }));
    out.push(personalInsert('personal_loan_fund_settings', {
      wallet_id: houseFundWallet, user_id: uid, cover_months: 12, stress_micro: 20000,
      updated_at: setup,
    }));

    // --- Target-goal saving wallet ("Quỹ du lịch"): 30.000.000₫ by ~6 months from now.
    const travelMonthStart = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 6, 1));
    const travelMonthDays = new Date(
      Date.UTC(travelMonthStart.getUTCFullYear(), travelMonthStart.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const travelTargetDate = dayStr(
      Date.UTC(
        travelMonthStart.getUTCFullYear(),
        travelMonthStart.getUTCMonth(),
        Math.min(base.getUTCDate(), travelMonthDays),
      ),
    );
    const travelWallet = lid('w-travel');
    out.push(personalInsert('personal_wallets', {
      id: travelWallet, user_id: uid, name: 'Quỹ du lịch', currency: 'VND',
      start_amount: 10000000, start_date: '2024-03-15', is_default: 0,
      created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_wallet_settings', {
      wallet_id: travelWallet, user_id: uid, kind: 'saving', start_cost_vnd: null,
      icon: null, sort_order: 110, archived_at: null, updated_at: setup,
    }));
    out.push(personalInsert('personal_saving_goals', {
      wallet_id: travelWallet, user_id: uid, target_amount: 30000000,
      target_date: travelTargetDate, reached_at: null, updated_at: setup,
    }));

    // --- Finished goal ("Điện thoại mới"): 15.000.000₫ was reached and spent, so the wallet is empty again.
    const phoneWallet = lid('w-phone');
    out.push(personalInsert('personal_wallets', {
      id: phoneWallet, user_id: uid, name: 'Điện thoại mới', currency: 'VND',
      start_amount: 0, start_date: '2024-03-15', is_default: 0,
      created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_wallet_settings', {
      wallet_id: phoneWallet, user_id: uid, kind: 'saving', start_cost_vnd: null,
      icon: null, sort_order: 111, archived_at: null, updated_at: setup,
    }));
    out.push(personalInsert('personal_saving_goals', {
      wallet_id: phoneWallet, user_id: uid, target_amount: 15000000,
      target_date: travelTargetDate, reached_at: setup, updated_at: setup,
    }));

    // --- Loan tags (reused if the owner already has same-named tags).
    for (const [slug, name] of [['hd-chinh', 'HĐ-chính'], ['lai', 'Lãi'], ['goc', 'Gốc']]) {
      out.push(personalInsert('personal_tags', {
        id: lid(`tag-${slug}`), user_id: uid, name, created_at: setup,
      }));
    }

    // --- Loan 1: Techcombank – HĐ chính (2.8B, yearly 12-25, free principal, 7,0% + 2,5%, fund = Quỹ nhà).
    const mainLoanId = lid('main');
    out.push(personalInsert('personal_contract_loans', {
      id: mainLoanId, user_id: uid, name: 'Techcombank – HĐ chính', lender: 'Techcombank',
      principal: 2800000000, start_date: '2024-03-15', end_date: '2046-03-15',
      interest_json: '{"kind":"yearly","mmdd":"12-25"}', principal_mode: 'free',
      grace_end: null, shorten_on_prepay: 1, day_count: 'skip_first',
      fee_free_per_year: 0, min_prepay: 0, min_principal_per_year: 100000000, paid_by: 'owner',
      fund_wallet_id: houseFundWallet, archived_at: null, created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_contract_loan_rates', {
      id: lid('main-rate-1'), loan_id: mainLoanId, user_id: uid,
      from_date: '2024-03-15', part_a_micro: 70000, part_b_micro: 25000,
    }));
    out.push(personalInsert('personal_contract_loan_part_defaults', {
      loan_id: mainLoanId, user_id: uid, part: 'principal',
      category_id: cat('bills'), exclude_from_reports: 1, tags_json: '["HĐ-chính","Gốc"]',
    }));
    out.push(personalInsert('personal_contract_loan_part_defaults', {
      loan_id: mainLoanId, user_id: uid, part: 'interest',
      category_id: cat('bills'), exclude_from_reports: 0, tags_json: '["HĐ-chính","Lãi"]',
    }));

    const loanPayments = [
      { slug: 'int-1', date: '2025-12-25', part: 'interest', amount: 266000000, exclude: 0, note: 'Trả lãi HĐ chính 2025', tags: ['HĐ-chính', 'Lãi'] },
      { slug: 'prin-1', date: '2025-12-25', part: 'principal', amount: 150000000, exclude: 1, note: 'Trả gốc HĐ chính', tags: ['HĐ-chính', 'Gốc'] },
      { slug: 'prin-2', date: '2026-11-10', part: 'principal', amount: 50000000, exclude: 1, note: 'Trả gốc HĐ chính', tags: ['HĐ-chính', 'Gốc'] },
    ];
    for (const p of loanPayments) {
      const txId = lid(`tx-${p.slug}`);
      const stamp = new Date(Date.parse(`${p.date}T10:00:00.000Z`) - VN).toISOString();
      out.push(personalInsert('personal_transactions', {
        id: txId, user_id: uid, wallet_id: houseFundWallet, type: 'expense', amount: p.amount,
        category_id: cat('bills'), transfer_id: null, asset_id: null, quantity: null,
        date: p.date, time: null, note: p.note, exclude_from_reports: p.exclude,
        source: 'manual', external_ref: null, created_at: stamp, updated_at: stamp, sync_version: 0,
      }));
      for (const tag of p.tags) {
        out.push(`INSERT OR IGNORE INTO personal_transaction_tags (transaction_id, tag_id) SELECT ${lit(txId)}, id FROM personal_tags WHERE user_id = ${lit(uid)} AND lower(name) = lower(${lit(tag)});`);
      }
      out.push(personalInsert('personal_contract_loan_payments', {
        id: lid(`pay-${p.slug}`), loan_id: mainLoanId, user_id: uid, date: p.date,
        part: p.part, amount: p.amount, transaction_id: txId, source: 'wallet', created_at: stamp,
      }));
    }

    // --- Loan 2: Techcombank – HĐ ưu đãi (1.2B, paid_by='other').
    const bonusLoanId = lid('bonus');
    out.push(personalInsert('personal_contract_loans', {
      id: bonusLoanId, user_id: uid, name: 'Techcombank – HĐ ưu đãi', lender: 'Techcombank',
      principal: 1200000000, start_date: '2024-03-15', end_date: '2046-03-15',
      interest_json: '{"kind":"monthly","day":25}', principal_mode: 'free',
      grace_end: null, shorten_on_prepay: 0, day_count: 'skip_first',
      fee_free_per_year: 0, min_prepay: 0, paid_by: 'other',
      fund_wallet_id: null, archived_at: null, created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_contract_loan_rates', {
      id: lid('bonus-rate-1'), loan_id: bonusLoanId, user_id: uid,
      from_date: '2024-03-15', part_a_micro: 65000, part_b_micro: 0,
    }));

    // --- Loan 3: VPBank – Vay mua xe (300M, monthly day 10, annuity, early-repayment fee 2%): B9's
    // Chuyển → loan repayment shows the "Phí" Loại chip only for a loan with fee tiers.
    const carLoanId = lid('car');
    out.push(personalInsert('personal_contract_loans', {
      id: carLoanId, user_id: uid, name: 'VPBank – Vay mua xe', lender: 'VPBank',
      principal: 300000000, start_date: '2025-06-10', end_date: '2030-06-10',
      interest_json: '{"kind":"monthly","day":10}', principal_mode: 'annuity',
      grace_end: null, shorten_on_prepay: 0, day_count: 'skip_first',
      fee_free_per_year: 0, min_prepay: 0, paid_by: 'owner',
      fund_wallet_id: bankWallet, archived_at: null, created_at: setup, updated_at: setup,
    }));
    out.push(personalInsert('personal_contract_loan_rates', {
      id: lid('car-rate-1'), loan_id: carLoanId, user_id: uid,
      from_date: '2025-06-10', part_a_micro: 95000, part_b_micro: 0,
    }));
    out.push(personalInsert('personal_contract_loan_fees', {
      loan_id: carLoanId, user_id: uid, from_month: 1, fee_bps: 200,
    }));

    // --- A second disbursement on the car loan (B9 follow-up): 50.000.000₫ drawn two months back into
    // the bank wallet, recorded as a "Đi vay" income linked to the disbursement.
    const carDisbDate = dayStr(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 2, 12));
    const carDisbStamp = new Date(Date.parse(`${carDisbDate}T09:00:00.000Z`) - VN).toISOString();
    out.push(personalInsert('personal_transactions', {
      id: lid('tx-car-disb-1'), user_id: uid, wallet_id: bankWallet, type: 'income',
      amount: 50000000, category_id: cat('borrow'), transfer_id: null, asset_id: null, quantity: null,
      date: carDisbDate, time: null, note: 'VPBank – Vay mua xe', exclude_from_reports: 0,
      source: 'manual', external_ref: null, created_at: carDisbStamp, updated_at: carDisbStamp, sync_version: 0,
    }));
    out.push(personalInsert('personal_contract_loan_disbursements', {
      id: lid('car-disb-1'), loan_id: carLoanId, user_id: uid, date: carDisbDate, amount: 50000000,
      transaction_id: lid('tx-car-disb-1'), created_at: carDisbStamp,
    }));

    // --- One irregular month (3 months back).
    const irregularDate = dayStr(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 3, 15));
    const irregularStamp = new Date(Date.parse(`${irregularDate}T10:00:00.000Z`) - VN).toISOString();
    out.push(personalInsert('personal_transactions', {
      id: lid('tx-irregular'), user_id: uid, wallet_id: bankWallet, type: 'expense',
      amount: 12000000, category_id: cat('bills'), transfer_id: null, asset_id: null, quantity: null,
      date: irregularDate, time: null, note: 'Đóng học phí (chi đột xuất)', exclude_from_reports: 0,
      source: 'manual', external_ref: null, created_at: irregularStamp, updated_at: irregularStamp, sync_version: 0,
    }));

    // --- Current distribution plan ("Lương tháng") with a fixed day trigger (day 26).
    const planId = seedPaydayPlanId(uid);
    out.push(personalInsert('personal_alloc_plans', {
      id: planId, user_id: uid, name: 'Lương tháng', is_current: 0, lean_preset: 'normal',
      round_step: 10000, priority_cap_pct: 50, trigger_rule_id: null, trigger_category_id: null,
      trigger_wallet_id: bankWallet, sort_order: 0, created_at: setup, updated_at: setup,
    }));
    out.push(`UPDATE personal_alloc_plans SET is_current = 1 WHERE id = ${lit(planId)} AND NOT EXISTS (SELECT 1 FROM personal_alloc_plans WHERE user_id = ${lit(uid)} AND is_current = 1);`);
    out.push(personalInsert('personal_alloc_plan_day_triggers', {
      plan_id: planId, user_id: uid, day: 26,
    }));
    out.push(personalInsert('personal_alloc_plan_lines', {
      id: lid('plan-line-1'), plan_id: planId, user_id: uid, line_type: 'kind', sort_order: 0,
      target_type: 'wallet', target_id: bankWallet, wallet_id: null, rule_id: null, amount: null, bps: 4000,
    }));
    out.push(personalInsert('personal_alloc_plan_lines', {
      id: lid('plan-line-2'), plan_id: planId, user_id: uid, line_type: 'kind', sort_order: 1,
      target_type: 'category', target_id: cat('invest-etf'), wallet_id: null, rule_id: null, amount: null, bps: 3500,
    }));
    out.push(personalInsert('personal_alloc_plan_lines', {
      id: lid('plan-line-3'), plan_id: planId, user_id: uid, line_type: 'kind', sort_order: 2,
      target_type: 'category', target_id: cat('invest-crypto'), wallet_id: null, rule_id: null, amount: null, bps: 2500,
    }));

    // --- Plan loan line: current plan, owner's loan, fixed 35.000.000₫.
    out.push(personalInsert('personal_alloc_plan_loans', {
      plan_id: planId, loan_id: mainLoanId, user_id: uid, mode: 'fixed',
      amount: 35000000, bps: null, sort_order: 0,
    }));

    // --- Confirmed alloc_transfer (2 months ago, 3.000.000₫) so "Đã để dành" counts a real transfer.
    const confirmedMonthStart = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 2, 1));
    const confirmedMonthDays = new Date(
      Date.UTC(confirmedMonthStart.getUTCFullYear(), confirmedMonthStart.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const confirmedDate = dayStr(
      Date.UTC(
        confirmedMonthStart.getUTCFullYear(),
        confirmedMonthStart.getUTCMonth(),
        Math.min(base.getUTCDate(), confirmedMonthDays),
      ),
    );
    const confirmedStamp = new Date(Date.parse(`${confirmedDate}T10:00:00.000Z`) - VN).toISOString();
    const confirmedSugId = lid('sug-past');
    const confirmedRefKey = `alloc:${confirmedSugId}:${houseFundWallet}`;
    const confirmedTransferId = lid('xfer-saved-int');
    const confirmedOutId = lid('tx-saved-int-out');
    const confirmedInId = lid('tx-saved-int-in');
    out.push(personalInsert('personal_transactions', {
      id: confirmedOutId, user_id: uid, wallet_id: bankWallet, type: 'transfer_out', amount: 3000000,
      category_id: null, transfer_id: confirmedTransferId, asset_id: null, quantity: null,
      date: confirmedDate, time: null, note: 'Để dành lãi HĐ chính', exclude_from_reports: 1,
      source: 'allocation', external_ref: null, created_at: confirmedStamp, updated_at: confirmedStamp, sync_version: 0,
    }));
    out.push(personalInsert('personal_transactions', {
      id: confirmedInId, user_id: uid, wallet_id: houseFundWallet, type: 'transfer_in', amount: 3000000,
      category_id: null, transfer_id: confirmedTransferId, asset_id: null, quantity: null,
      date: confirmedDate, time: null, note: 'Để dành lãi HĐ chính', exclude_from_reports: 1,
      source: 'allocation', external_ref: null, created_at: confirmedStamp, updated_at: confirmedStamp, sync_version: 0,
    }));
    out.push(personalInsert('personal_planned_items', {
      id: lid('pi-saved-int'), user_id: uid, kind: 'alloc_transfer', ref_key: confirmedRefKey,
      rule_id: null, due_on: confirmedDate,
      draft: JSON.stringify({
        type: 'transfer', walletId: bankWallet, toWalletId: houseFundWallet, amount: 3000000,
        tags: [], note: 'Để dành lãi HĐ chính', excludeFromReports: true,
      }),
      meta: JSON.stringify({
        planId, suggestionItemId: confirmedSugId, sourceWalletId: bankWallet,
        parts: [{ kindId: null, amount: 3000000, lineId: `loan-int:${mainLoanId}`, reason: 'loan_interest' }],
      }),
      status: 'confirmed', transaction_id: confirmedInId, created_on: confirmedDate, resolved_at: confirmedStamp,
    }));

    // --- Waiting group of 3 alloc_transfer items (dueOn today) for the confirm page.
    const todayDate = dayStr(todayMs);
    const waitingSugId = lid('sug-today');
    const waitingTransfers = [
      {
        slug: 'wait-house',
        toWalletId: houseFundWallet,
        amount: 35000000,
        note: 'Quỹ nhà',
        parts: [
          { kindId: null, amount: 22000000, lineId: `loan-int:${mainLoanId}`, reason: 'loan_interest' },
          { kindId: null, amount: 13000000, lineId: `loan-prin:${mainLoanId}`, reason: 'loan_principal' },
        ],
      },
      {
        slug: 'wait-etf',
        toWalletId: pid('w-ssi'),
        amount: 3500000,
        note: 'ETF',
        parts: [{ kindId: `category:${cat('invest-etf')}`, amount: 3500000 }],
      },
      {
        slug: 'wait-crypto',
        toWalletId: pid('w-tikop'),
        amount: 2500000,
        note: 'Crypto',
        parts: [{ kindId: `category:${cat('invest-crypto')}`, amount: 2500000 }],
      },
    ];
    for (const wt of waitingTransfers) {
      out.push(personalInsert('personal_planned_items', {
        id: lid(`pi-${wt.slug}`), user_id: uid, kind: 'alloc_transfer',
        ref_key: `alloc:${waitingSugId}:${wt.toWalletId}`, rule_id: null, due_on: todayDate,
        draft: JSON.stringify({
          type: 'transfer', walletId: bankWallet, toWalletId: wt.toWalletId, amount: wt.amount,
          tags: [], note: wt.note, excludeFromReports: true,
        }),
        meta: JSON.stringify({
          planId, suggestionItemId: waitingSugId, sourceWalletId: bankWallet, parts: wt.parts,
        }),
        status: 'waiting', transaction_id: null, created_on: todayDate, resolved_at: null,
      }));
    }

    out.push(`INSERT INTO personal_sync_state (user_id, version, epoch, purged_version, updated_at) VALUES (${lit(uid)}, 1, 1, 0, ${lit(nowIso)}) ON CONFLICT(user_id) DO UPDATE SET version = version + 1, epoch = epoch + 1, updated_at = excluded.updated_at;`);
  }
  return out;
}

/**
 * Pure: one loan in the current format (what POST /loans/manual writes), per owner. The planner loans above
 * are the older kind and can't take a payment from the entry page; this one can, e.g. from "Quỹ nhà".
 */
export function buildManualLoanSeedSql(owners, now) {
  const VN = 7 * 3600000;
  const at = Date.parse(now);
  const day = (days) => new Date(at + VN + days * DAY).toISOString().slice(0, 10);
  const setup = new Date(at - 60 * DAY).toISOString();
  return owners.flatMap(({ id: uid }) => {
    const lid = (s) => `seed-${ownerTag(uid)}-loan-${s}`;
    const row = { user_id: uid, created_at: setup };
    return [
      personalInsert('personal_contract_loans', {
        ...row, id: lid('repair'), name: 'BIDV – Vay sửa nhà', principal: 200000000,
        start_date: day(-60), end_date: day(-60), interest_json: '{"kind":"dates","dates":[]}', updated_at: setup,
      }),
      personalInsert('personal_loan_settings', {
        ...row, loan_id: lid('repair'), monthly_target: 5000000,
        scheduled_end_date: day(3 * 365), updated_at: setup,
      }),
      personalInsert('personal_loan_principal_anchors', {
        ...row, id: lid('repair-opening'), loan_id: lid('repair'), date: day(-60), principal: 200000000, kind: 'opening',
      }),
      personalInsert('personal_loan_obligations', {
        ...row, id: lid('repair-monthly'), loan_id: lid('repair'), type: 'monthly', date: day(7),
        principal: 0, interest: 1500000, updated_at: setup,
      }),
      personalInsert('personal_loan_obligations', {
        ...row, id: lid('repair-annual'), loan_id: lid('repair'), type: 'annual', date: day(20),
        principal: 20000000, interest: 5000000, updated_at: setup,
      }),
    ];
  });
}

/** Pure: one loan per owner whose principal is already back to zero, so its page offers "Tất toán khoản vay". */
export function buildPaidOffLoanSeedSql(owners, now) {
  const VN = 7 * 3600000;
  const at = Date.parse(now);
  const day = (days) => new Date(at + VN + days * DAY).toISOString().slice(0, 10);
  const setup = new Date(at - 90 * DAY).toISOString();
  return owners.flatMap(({ id: uid }) => {
    const lid = (s) => `seed-${ownerTag(uid)}-loan-${s}`;
    const row = { user_id: uid, created_at: setup };
    return [
      personalInsert('personal_contract_loans', {
        ...row, id: lid('paid'), name: 'ACB – Vay mua xe (đã trả hết)', principal: 30000000,
        start_date: day(-90), end_date: day(-90), interest_json: '{"kind":"dates","dates":[]}', updated_at: setup,
      }),
      personalInsert('personal_loan_settings', {
        ...row, loan_id: lid('paid'), monthly_target: 1000000,
        scheduled_end_date: day(300), updated_at: setup,
      }),
      personalInsert('personal_loan_principal_anchors', {
        ...row, id: lid('paid-opening'), loan_id: lid('paid'), date: day(-90), principal: 30000000, kind: 'opening',
      }),
      personalInsert('personal_loan_principal_anchors', {
        ...row, id: lid('paid-zero'), loan_id: lid('paid'), date: day(-10), principal: 0, kind: 'correction',
        created_at: new Date(at - 10 * DAY).toISOString(),
      }),
    ];
  });
}

/**
 * Pure: term deposit fixtures (2026-12-11 term-deposit design), per owner, inside the "Quỹ nhà" saving wallet
 * from buildLoanSeedSql (which funds the main loan's yearly 25/12 interest bill):
 * - "soon": ends in 5 days (inside the default 5-day reminder window, before the bill: the planner counts it),
 * - "after-bill": ends 5 days after the next 25/12 bill (the planner shows the locked note),
 * - "matured": 01/03 → 01/09/2026, already back in the wallet with its principal and interest rows,
 * - "shared" (with `linkSharedLoan`): 40.000.000₫ counting for the repair loan and a second small loan.
 */
export function buildDepositSeedSql(owners, now, { hasParentTxId = true, linkManualLoan = false, linkSharedLoan = false } = {}) {
  const VN = 7 * 3600000;
  const todayMs = Date.parse(now) + VN;
  const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
  const today = dayStr(todayMs);
  const addDays = (ymd, n) => dayStr(Date.parse(`${ymd}T00:00:00.000Z`) + n * 86400000);
  const addMonths = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const total = y * 12 + (m - 1) + n;
    const ty = Math.floor(total / 12);
    const tm = (total % 12) + 1;
    const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    return `${ty}-${String(tm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  };
  const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const interestOf = (amount, bps, start, end) => Math.round((amount * bps * days(start, end)) / (10000 * 365));
  const year = Number(today.slice(0, 4));
  const nextBill = `${year}-12-25` >= today ? `${year}-12-25` : `${year + 1}-12-25`;
  const nowIso = new Date(Date.parse(now)).toISOString();
  const setup = '2024-03-15T00:00:00.000Z';
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const uid = owner.id;
    const lid = (s) => `seed-${o}-loan-${s}`;
    const did = (s) => `seed-${o}-dep-${s}`;
    const pid = (s) => `seed-${o}-p-${s}`;
    const cat = (key) => `${uid}:${key}`;
    const wallet = lid('w-house-fund');
    const bankWallet = pid('w-bank');

    // The fixed categories the deposit rows use (the server makes them lazily; same ids it would use).
    for (const [key, type, name] of [
      ['term-deposit', 'expense', 'Gửi tiết kiệm'],
      ['term-deposit-return', 'income', 'Tiết kiệm về ví'],
      ['interest', 'income', 'Lãi'],
    ]) {
      out.push(personalInsert('personal_categories', {
        id: cat(key), user_id: uid, parent_id: null, type, name, icon: 'piggy-bank',
        hidden: 0, sort_order: 20, system_key: key, created_at: setup, updated_at: setup,
      }));
    }

    // The active deposits' money came into Quỹ nhà earlier (left out of reports), so the loan seed's free
    // balance (~310.000.000₫, "Đủ" cover) stays as documented while 160.000.000₫ more sits in deposits.
    const fundingDate = addMonths(addDays(today, 5), -7);
    out.push(personalInsert('personal_transactions', {
      id: did('tx-funding'), user_id: uid, wallet_id: wallet, type: 'income', amount: 160000000,
      category_id: cat('other-income'), transfer_id: null, asset_id: null, quantity: null,
      date: fundingDate, time: null, note: 'Tiền tiết kiệm chuyển về Quỹ nhà', exclude_from_reports: 1,
      source: 'manual', external_ref: null, created_at: setup, updated_at: setup, sync_version: 0,
    }));
    // The shared deposit brings its own money, so seeding again over an older seed stays balanced.
    if (linkSharedLoan) {
      out.push(personalInsert('personal_transactions', {
        id: did('tx-funding-shared'), user_id: uid, wallet_id: wallet, type: 'income', amount: 40000000,
        category_id: cat('other-income'), transfer_id: null, asset_id: null, quantity: null,
        date: fundingDate, time: null, note: 'Tiền tiết kiệm cho hai khoản vay', exclude_from_reports: 1,
        source: 'manual', external_ref: null, created_at: setup, updated_at: setup, sync_version: 0,
      }));
      const row = { user_id: uid, created_at: setup };
      out.push(personalInsert('personal_contract_loans', {
        ...row, id: lid('study'), name: 'VPBank – Vay học phí', principal: 60000000,
        start_date: addDays(today, -60), end_date: addDays(today, -60), interest_json: '{"kind":"dates","dates":[]}', updated_at: setup,
      }));
      out.push(personalInsert('personal_loan_settings', {
        ...row, loan_id: lid('study'), monthly_target: 1000000,
        scheduled_end_date: addDays(today, 2 * 365), updated_at: setup,
      }));
      out.push(personalInsert('personal_loan_principal_anchors', {
        ...row, id: lid('study-opening'), loan_id: lid('study'), date: addDays(today, -60), principal: 60000000, kind: 'opening',
      }));
      out.push(personalInsert('personal_loan_obligations', {
        ...row, id: lid('study-annual'), loan_id: lid('study'), type: 'annual', date: addDays(today, 90),
        principal: 15000000, interest: 0, updated_at: setup,
      }));
    }

    const directStart = addDays(today, -20);
    const deposits = [
      { slug: 'soon', linked: true, amount: 100000000, bps: 480, start: addMonths(addDays(today, 5), -6), end: addDays(today, 5), matured: false },
      { slug: 'after-bill', amount: 60000000, bps: 450, start: addMonths(addDays(nextBill, 5), -3), end: addDays(nextBill, 5), matured: false },
      { slug: 'matured', amount: 50000000, bps: 500, start: `${year}-03-01`, end: `${year}-09-01`, matured: true },
      ...(linkManualLoan ? [{
        slug: 'recent', linked: true, amount: 10000000, bps: 450,
        start: addMonths(addDays(today, -3), -3), end: addDays(today, -3), matured: true,
      }] : []),
      ...(linkSharedLoan ? [{
        slug: 'shared', shared: true, amount: 40000000, bps: 500,
        start: addDays(today, -10), end: addMonths(addDays(today, -10), 2), matured: false,
      }] : []),
      ...(hasParentTxId ? [{ slug: 'direct', amount: 20000000, bps: 520, start: directStart, end: addMonths(directStart, 6), matured: false, paidFrom: bankWallet }] : []),
    ];
    for (const d of deposits) {
      const stamp = new Date(Date.parse(`${d.start}T09:00:00.000Z`) - VN).toISOString();
      const depositTx = did(`tx-${d.slug}-out`);
      const tx = (id, type, amount, category, date, note, exclude, externalRef) =>
        personalInsert('personal_transactions', {
          id, user_id: uid, wallet_id: wallet, type, amount, category_id: cat(category), transfer_id: null,
          asset_id: null, quantity: null, date, time: null, note, exclude_from_reports: exclude,
          source: 'manual', external_ref: externalRef, created_at: stamp, updated_at: stamp, sync_version: 0,
        });
      out.push(tx(depositTx, 'expense', d.amount, 'term-deposit', d.start, 'Gửi tiết kiệm', 1, null));
      if (d.paidFrom) {
        // Direct deposit: linked transfer legs moving cash from the everyday wallet into the saving wallet (matching linkedMoveStmts).
        const transferId = did(`xfer-${d.slug}`);
        const leg = (legId, legType, legWallet) =>
          personalInsert('personal_transactions', {
            id: legId, user_id: uid, wallet_id: legWallet, type: legType, amount: d.amount, category_id: null,
            transfer_id: transferId, parent_tx_id: depositTx, asset_id: null, quantity: null, date: d.start,
            time: null, note: null, exclude_from_reports: 1, source: 'manual', external_ref: null,
            created_at: stamp, updated_at: stamp, sync_version: 0,
          });
        out.push(leg(did(`tx-${d.slug}-leg-out`), 'transfer_out', d.paidFrom));
        out.push(leg(did(`tx-${d.slug}-leg-in`), 'transfer_in', wallet));
      }
      let principalTx = null;
      let interestTx = null;
      if (d.matured) {
        principalTx = did(`tx-${d.slug}-principal`);
        interestTx = did(`tx-${d.slug}-interest`);
        const depositId = did(d.slug);
        out.push(tx(principalTx, 'income', d.amount, 'term-deposit-return', d.end, 'Tiết kiệm đáo hạn · tiền gốc', 1, `deposit:${depositId}:principal`));
        out.push(tx(interestTx, 'income', interestOf(d.amount, d.bps, d.start, d.end), 'interest', d.end, 'Lãi tiết kiệm', 0, `deposit:${depositId}:interest`));
      }
      out.push(personalInsert('personal_term_deposits', {
        ...((linkManualLoan && d.linked) || d.shared ? { loan_id: lid('repair') } : {}),
        id: did(d.slug), user_id: uid, wallet_id: wallet, amount: d.amount, rate_bps: d.bps,
        start_date: d.start, end_date: d.end, status: d.matured ? 'matured' : 'active',
        deposit_tx_id: depositTx, principal_tx_id: principalTx, interest_tx_id: interestTx,
        reminded_before_for: d.matured ? d.end : null, reminded_day_for: d.matured ? d.end : null,
        note: null, closed_at: null, created_at: stamp, updated_at: stamp,
      }));
      if (d.shared) {
        [lid('repair'), lid('study')].forEach((loanId, sortOrder) => {
          out.push(personalInsert('personal_deposit_loans', {
            user_id: uid, deposit_id: did(d.slug), loan_id: loanId, sort_order: sortOrder,
            typed_amount: null, final_amount: null, created_at: stamp,
          }));
        });
      }
    }

    out.push(`INSERT INTO personal_sync_state (user_id, version, epoch, purged_version, updated_at) VALUES (${lit(uid)}, 1, 1, 0, ${lit(nowIso)}) ON CONFLICT(user_id) DO UPDATE SET version = version + 1, epoch = epoch + 1, updated_at = excluded.updated_at;`);
  }
  return out;
}

/**
 * Pure: Android notification capture fixtures (#121) per owner: a waiting MacroDroid test arrival
 * and an unreadable VCB message (both "needs details"), each with its raw text when the table exists.
 */
export function buildCaptureSeedSql(owners, now, { hasCaptureRaw = true } = {}) {
  const VN = 7 * 3600000;
  const today = new Date(Date.parse(now) + VN).toISOString().slice(0, 10);
  const nowIso = new Date(Date.parse(now)).toISOString();
  const rawExpires = new Date(Date.parse(now) + 60 * DAY).toISOString();
  const items = [
    { slug: 'capture-test', source: 'cc.test', test: true, rawText: 'Thử CoinCrew\nGửi thử từ MacroDroid' },
    {
      slug: 'capture-vcb-unknown', source: 'com.VCB', test: false,
      rawText: 'VCB Digibank\nTai khoan 0071000123456 vua co bien dong. Mo ung dung de xem chi tiet',
    },
  ];
  const out = [];
  for (const owner of owners) {
    const uid = owner.id;
    const lid = (s) => `seed-${ownerTag(uid)}-${s}`;
    for (const ci of items) {
      const itemId = lid(ci.slug);
      out.push(personalInsert('personal_planned_items', {
        id: itemId, user_id: uid, kind: 'capture', ref_key: `seed:${ci.slug}`,
        rule_id: null, due_on: today,
        draft: JSON.stringify({
          type: null, amount: null, currency: null, walletId: null, categoryId: null,
          merchant: null, occurredAt: nowIso, note: null, tags: [],
        }),
        meta: JSON.stringify({
          source: ci.source, templateId: null, trusted: false, explicitFields: false, notPayment: false,
          accountLast4: null, balance: null, merchantKey: null, clue: null, needsAmount: true,
          test: ci.test,
          read: { amount: null, direction: null, merchant: null, occurredAt: nowIso },
        }),
        status: 'waiting', transaction_id: null, created_on: today, resolved_at: null,
      }));
      if (hasCaptureRaw) {
        out.push(personalInsert('personal_capture_raw', {
          item_id: itemId, user_id: uid, raw_text: ci.rawText, expires_at: rawExpires,
        }));
      }
    }
  }
  return out;
}

/** The made-up pictures of the picture-import tests, for the phone test (docs/superpowers/test-notes/picture-import.md). */
const PICTURE_FIXTURES = ['list-1', 'list-2'];
/** Lines of those pictures the book is left without, so that the check finds them missing. */
const PICTURE_MISSING = ['CUA HANG MOT', 'CUA HANG HAI', 'TRAN THI MINH', 'CUA HANG BA', 'CUA HANG BON'];

/** Pure: a wallet per owner holding the payments of the made-up pictures that are meant to be there already. */
export function buildPictureSeedSql(owners, now) {
  const read = (name) => JSON.parse(fs.readFileSync(new URL(`../e2e/fixtures/pictures/${name}.json`, import.meta.url), 'utf8')).lines;
  const there = new Map(PICTURE_FIXTURES.flatMap(read)
    .filter((line) => !PICTURE_MISSING.includes(line.who))
    .map((line) => [`${line.date} ${line.time}`, line]));
  const nowIso = new Date(Date.parse(now)).toISOString();
  const out = [];
  for (const owner of owners) {
    const uid = owner.id;
    const id = (s) => `seed-${ownerTag(uid)}-pic-${s}`;
    out.push(personalInsert('personal_wallets', {
      id: id('vcb'), user_id: uid, name: 'Vietcombank (thử ảnh)', currency: 'VND', start_amount: 60000000,
      start_date: '2026-08-01', is_default: 0, created_at: nowIso, updated_at: nowIso,
    }));
    [...there.values()].forEach((line, i) => {
      const [day, month, year] = line.date.split('-');
      out.push(personalInsert('personal_transactions', {
        id: id(`e${i}`), user_id: uid, wallet_id: id('vcb'), type: line.amount < 0 ? 'expense' : 'income',
        amount: Math.abs(line.amount), category_id: `${uid}:${line.amount < 0 ? 'food' : 'other-income'}`, date: `${year}-${month}-${day}`, time: line.time.slice(0, 5),
        note: null, exclude_from_reports: 0, source: 'manual', created_at: nowIso, updated_at: nowIso, sync_version: 0,
      }));
    });
  }
  return out;
}

/**
 * Pure: B4 "One activity feed" fixtures per owner, spread over the last 2 days of `now`.
 * Covers manual add (linked to seeded expense), edit with 2 changes, deleted snapshot,
 * income add, transfer add, import batch (120 items, 3 preview entries), import undo (12),
 * and automatic recurring post.
 */
export function buildActivitySeedSql(owners, now) {
  const VN = 7 * 3600000;
  const end = Date.parse(now);
  const todayMs = end + VN;
  const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
  const ago = (days) => dayStr(todayMs - days * DAY);
  const at = (hoursAgo) => new Date(end - hoursAgo * 3600000).toISOString();
  const out = [];

  for (const owner of owners) {
    const o = ownerTag(owner.id);
    const uid = owner.id;
    const pid = (s) => `seed-${o}-p-${s}`;
    const aid = (s) => `seed-act-${o}-${s}`;

    const rows = [
      {
        id: aid('added-exp'),
        action: 'entry_added',
        origin: 'manual',
        transaction_id: pid('fx-hotpot'),
        batch_ref: null,
        details: {
          entry: {
            type: 'expense',
            amount: 432000,
            currency: 'VND',
            note: 'Lẩu Haidilao',
            date: ago(2),
            time: '19:30',
            walletName: 'Techcombank (seed)',
            counterpartWalletName: null,
            categoryName: 'Ăn uống',
            tags: [],
            assetName: null,
            quantity: null,
          },
        },
        created_at: at(2),
      },
      {
        id: aid('edited-exp'),
        action: 'entry_edited',
        origin: 'manual',
        transaction_id: pid('fx-tea'),
        batch_ref: null,
        details: {
          entry: {
            type: 'expense',
            amount: 2017000,
            currency: 'VND',
            note: 'Trà sữa + quà',
            date: ago(3),
            time: '15:15',
            walletName: 'Techcombank (seed)',
            counterpartWalletName: null,
            categoryName: 'Ăn uống',
            tags: [],
            assetName: null,
            quantity: null,
          },
          changes: [
            { field: 'amount', from: '1.950.000₫', to: '2.017.000₫' },
            { field: 'wallet', from: 'Tiền mặt (seed)', to: 'Techcombank (seed)' },
          ],
        },
        created_at: at(5),
      },
      {
        id: aid('deleted-exp'),
        action: 'entry_deleted',
        origin: 'manual',
        transaction_id: aid('gone'),
        batch_ref: null,
        details: {
          entry: {
            type: 'expense',
            amount: 55000,
            currency: 'VND',
            note: 'Cà phê chiều',
            date: ago(1),
            time: '15:00',
            walletName: 'Tiền mặt (seed)',
            counterpartWalletName: null,
            categoryName: 'Cà phê',
            tags: [],
            assetName: null,
            quantity: null,
          },
        },
        created_at: at(9),
      },
      {
        id: aid('added-inc'),
        action: 'entry_added',
        origin: 'manual',
        transaction_id: null,
        batch_ref: null,
        details: {
          entry: {
            type: 'income',
            amount: 250000,
            currency: 'VND',
            note: 'Hoàn tiền Shopee',
            date: ago(1),
            time: '10:15',
            walletName: 'Techcombank (seed)',
            counterpartWalletName: null,
            categoryName: 'Thu nhập khác',
            tags: ['hoàn-tiền'],
            assetName: null,
            quantity: null,
          },
        },
        created_at: at(14),
      },
      {
        id: aid('added-xfer'),
        action: 'entry_added',
        origin: 'manual',
        transaction_id: null,
        batch_ref: null,
        details: {
          entry: {
            type: 'transfer_out',
            amount: 3000000,
            currency: 'VND',
            note: 'Rút tiền mặt',
            date: ago(1),
            time: '08:30',
            walletName: 'Techcombank (seed)',
            counterpartWalletName: 'Tiền mặt (seed)',
            categoryName: null,
            tags: [],
            assetName: null,
            quantity: null,
          },
        },
        created_at: at(20),
      },
      {
        id: aid('batch-imp'),
        action: 'batch_added',
        origin: 'import',
        transaction_id: null,
        batch_ref: aid('imp-120'),
        details: {
          batch: {
            count: 120,
            totals: [{ currency: 'VND', amount: 18450000 }],
            preview: [
              { transactionId: pid('fx-hotpot'), note: 'Lẩu Haidilao', amount: 432000, currency: 'VND' },
              { transactionId: pid('fx-tea'), note: 'Trà sữa + quà', amount: 2017000, currency: 'VND' },
              { transactionId: aid('imp-preview-3'), note: 'Bún chả Hà Nội', amount: 55000, currency: 'VND' },
            ],
            label: 'sao-ke-thang-12.csv',
          },
        },
        created_at: at(28),
      },
      {
        id: aid('batch-undo'),
        action: 'batch_undone',
        origin: 'import',
        transaction_id: null,
        batch_ref: aid('imp-12'),
        details: {
          batch: {
            count: 12,
            totals: [{ currency: 'VND', amount: 1450000 }],
            preview: [],
            label: 'sao-ke-cu.csv',
          },
        },
        created_at: at(36),
      },
      {
        id: aid('auto-rec'),
        action: 'entry_auto_added',
        origin: 'recurring',
        transaction_id: null,
        batch_ref: null,
        details: {
          entry: {
            type: 'expense',
            amount: 220000,
            currency: 'VND',
            note: 'Internet FPT',
            date: ago(2),
            time: '09:00',
            walletName: 'Techcombank (seed)',
            counterpartWalletName: null,
            categoryName: 'Hóa đơn',
            tags: [],
            assetName: null,
            quantity: null,
          },
        },
        created_at: at(44),
      },
    ];

    for (const r of rows) {
      out.push(personalInsert('personal_activity', {
        id: r.id,
        user_id: uid,
        action: r.action,
        origin: r.origin,
        transaction_id: r.transaction_id,
        batch_ref: r.batch_ref,
        details_json: JSON.stringify(r.details),
        actor_device: null,
        created_at: r.created_at,
      }));
    }
  }
  return out;
}

/** Waiting decisions for the Inbox, using the Book wallets and the seeded payday plan. */
export function buildInboxPlanSeedSql(owners, now, { hasPaydayPlan = true } = {}) {
  const nowIso = new Date(now).toISOString();
  const vnTime = new Date(Date.parse(now) + 7 * 3600000);
  const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
  const today = dayStr(vnTime);
  const nextMonth = (day) => dayStr(Date.UTC(vnTime.getUTCFullYear(), vnTime.getUTCMonth() + 1, day));
  const monthly = (day) => ({ unit: 'month', every: 1, monthDay: day, startDate: nextMonth(day), end: { kind: 'never' } });
  const out = [];

  for (const { id: uid } of owners) {
    const prefix = `seed-${ownerTag(uid)}`;
    const ruleId = `${prefix}-inbox-internet-rule`;
    const walletId = `${prefix}-p-w-bank`;
    const categoryId = `${uid}:bills`;
    const expense = (note, amount) => ({ type: 'expense', walletId, categoryId, amount, tags: [], note });
    const waiting = (kind, { ruleId = null, draft = null, meta }) => personalInsert('personal_planned_items', {
      id: `${prefix}-inbox-${kind}`, user_id: uid, kind, ref_key: `seed:inbox:${kind}`,
      rule_id: ruleId, due_on: today, draft: draft && JSON.stringify(draft), meta: JSON.stringify(meta),
      status: 'waiting', transaction_id: null, created_on: today, resolved_at: null,
    });

    out.push(personalInsert('personal_recurring_rules', {
      id: ruleId, user_id: uid, type: 'expense', draft: JSON.stringify(expense('Internet FPT', 220000)),
      schedule: JSON.stringify(monthly(12)), ask_me: 0, status: 'active', paused_reason: null,
      next_due_on: nextMonth(12), last_confirmed_on: dayStr(vnTime.getTime() - 183 * DAY),
      created_at: nowIso, updated_at: nowIso,
    }));
    out.push(waiting('recurring_checkin', { ruleId, meta: { pausesAfter: { occurrences: 3 } } }));

    const draft = expense('Tiền điện', 880000);
    out.push(waiting('rule_suggestion', {
      draft,
      meta: { pattern: { schedule: monthly(10), amount: draft.amount, categoryId, walletId, type: draft.type, count: 3 } },
    }));

    if (hasPaydayPlan) {
      out.push(waiting('alloc_suggestion', {
        meta: { planId: seedPaydayPlanId(uid), amount: 45000000, sourceWalletId: walletId, name: 'Lương tháng' },
      }));
    }
  }
  return out;
}

// Rows that hang off seeded trips or mock users; deleted by --reset when the table exists.
const RESET_SQL = [
  ['personal_activity', "DELETE FROM personal_activity WHERE id LIKE 'seed-%';"],
  ['personal_capture_raw', "DELETE FROM personal_capture_raw WHERE item_id LIKE 'seed-%';"],
  ['personal_deposit_loans', "DELETE FROM personal_deposit_loans WHERE deposit_id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_term_deposits', "DELETE FROM personal_term_deposits WHERE id LIKE 'seed-%' OR wallet_id LIKE 'seed-%';"],
  ['personal_planned_items', "DELETE FROM personal_planned_items WHERE id LIKE 'seed-%';"],
  ['personal_alloc_plan_loans', "DELETE FROM personal_alloc_plan_loans WHERE plan_id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_alloc_plan_day_triggers', "DELETE FROM personal_alloc_plan_day_triggers WHERE plan_id LIKE 'seed-%';"],
  ['personal_alloc_plan_services', "DELETE FROM personal_alloc_plan_services WHERE plan_id LIKE 'seed-%';"],
  ['personal_alloc_plan_lines', "DELETE FROM personal_alloc_plan_lines WHERE id LIKE 'seed-%' OR plan_id LIKE 'seed-%';"],
  ['personal_alloc_plans', "DELETE FROM personal_alloc_plans WHERE id LIKE 'seed-%';"],
  ['personal_recurring_rules', "DELETE FROM personal_recurring_rules WHERE id LIKE 'seed-%';"],
  ['personal_saving_goals', "DELETE FROM personal_saving_goals WHERE wallet_id LIKE 'seed-%';"],
  ['personal_loan_fund_settings', "DELETE FROM personal_loan_fund_settings WHERE wallet_id LIKE 'seed-%';"],
  ['personal_contract_loan_part_defaults', "DELETE FROM personal_contract_loan_part_defaults WHERE loan_id LIKE 'seed-%';"],
  ['personal_contract_loan_disbursements', "DELETE FROM personal_contract_loan_disbursements WHERE id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_contract_loan_figures', "DELETE FROM personal_contract_loan_figures WHERE id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_contract_loan_payments', "DELETE FROM personal_contract_loan_payments WHERE id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_contract_loan_fees', "DELETE FROM personal_contract_loan_fees WHERE loan_id LIKE 'seed-%';"],
  ['personal_contract_loan_rates', "DELETE FROM personal_contract_loan_rates WHERE id LIKE 'seed-%' OR loan_id LIKE 'seed-%';"],
  ['personal_loan_payment_allocations', "DELETE FROM personal_loan_payment_allocations WHERE loan_id LIKE 'seed-%';"],
  ['personal_loan_obligations', "DELETE FROM personal_loan_obligations WHERE loan_id LIKE 'seed-%';"],
  ['personal_loan_principal_anchors', "DELETE FROM personal_loan_principal_anchors WHERE loan_id LIKE 'seed-%';"],
  ['personal_loan_settings', "DELETE FROM personal_loan_settings WHERE loan_id LIKE 'seed-%';"],
  ['personal_contract_loans', "DELETE FROM personal_contract_loans WHERE id LIKE 'seed-%';"],
  ['personal_group_link_tags', "DELETE FROM personal_group_link_tags WHERE tag_id LIKE 'seed-%';"],
  ['personal_group_links', "DELETE FROM personal_group_links WHERE root_id LIKE 'seed-%';"],
  ['personal_group_links', "UPDATE personal_group_links SET wallet_id = NULL WHERE wallet_id LIKE 'seed-%';"],
  ['personal_group_links', "UPDATE personal_group_links SET category_id = NULL WHERE category_id LIKE 'seed-%';"],
  ['personal_balance_checks', "DELETE FROM personal_balance_checks WHERE wallet_id LIKE 'seed-%';"],
  ['personal_budget_excluded_wallets', "DELETE FROM personal_budget_excluded_wallets WHERE budget_id LIKE 'seed-%';"],
  ['personal_budget_limits', "DELETE FROM personal_budget_limits WHERE budget_id LIKE 'seed-%';"],
  ['personal_budgets', "DELETE FROM personal_budgets WHERE id LIKE 'seed-%';"],
  ['personal_transaction_tags', "DELETE FROM personal_transaction_tags WHERE transaction_id LIKE 'seed-%' OR tag_id LIKE 'seed-%';"],
  ['personal_transaction_fx', "DELETE FROM personal_transaction_fx WHERE transaction_id LIKE 'seed-%';"],
  ['personal_transactions', "DELETE FROM personal_transactions WHERE id LIKE 'seed-%' OR wallet_id LIKE 'seed-%';"],
  ['personal_tags', "DELETE FROM personal_tags WHERE id LIKE 'seed-%';"],
  ['personal_assets', "DELETE FROM personal_assets WHERE id LIKE 'seed-%';"],
  ['personal_categories', "DELETE FROM personal_categories WHERE id LIKE 'seed-%';"],
  ['personal_wallet_options', "DELETE FROM personal_wallet_options WHERE wallet_id LIKE 'seed-%';"],
  ['personal_wallet_settings', "DELETE FROM personal_wallet_settings WHERE wallet_id LIKE 'seed-%';"],
  ['personal_wallets', "DELETE FROM personal_wallets WHERE id LIKE 'seed-%';"],
  ['attendance_scores', "DELETE FROM attendance_scores WHERE trip_id LIKE 'seed-%';"],
  ['attendance_counted', "DELETE FROM attendance_counted WHERE trip_id LIKE 'seed-%';"],
  ['attendance_state', "DELETE FROM attendance_state WHERE trip_id LIKE 'seed-%';"],
  ['transaction_shares', "DELETE FROM transaction_shares WHERE transaction_id LIKE 'seed-%' OR participant_id LIKE 'seed-%';"],
  ['transactions', "DELETE FROM transactions WHERE id LIKE 'seed-%' OR trip_id LIKE 'seed-%';"],
  ['person_links', "DELETE FROM person_links WHERE participant_id LIKE 'seed-%' OR person_pid LIKE 'seed-%';"],
  ['notification_logs', "DELETE FROM notification_logs WHERE trip_id LIKE 'seed-%' OR user_id LIKE 'seed-%';"],
  ['user_notification_settings', "DELETE FROM user_notification_settings WHERE user_id LIKE 'seed-%';"],
  ['trip_views', "DELETE FROM trip_views WHERE trip_id LIKE 'seed-%';"],
  ['activity', "DELETE FROM activity WHERE trip_id LIKE 'seed-%';"],
  ['device_participants', "DELETE FROM device_participants WHERE trip_id LIKE 'seed-%';"],
  ['device_expense_grants', "DELETE FROM device_expense_grants WHERE trip_id LIKE 'seed-%';"],
  ['payment_refs', "DELETE FROM payment_refs WHERE trip_id LIKE 'seed-%';"],
  ['membership_requests', "DELETE FROM membership_requests WHERE trip_id LIKE 'seed-%';"],
  ['merge_proposals', "DELETE FROM merge_proposals WHERE trip_id LIKE 'seed-%';"],
  ['player_ratings', "DELETE FROM player_ratings WHERE trip_id LIKE 'seed-%';"],
  ['trip_locations', "DELETE FROM trip_locations WHERE trip_id LIKE 'seed-%';"],
  ['zalo_chat_links', "DELETE FROM zalo_chat_links WHERE trip_id LIKE 'seed-%';"],
  ['participants', "DELETE FROM participants WHERE id LIKE 'seed-%' OR trip_id LIKE 'seed-%';"],
  ['trips', "DELETE FROM trips WHERE id LIKE 'seed-%';"],
  ['users', "DELETE FROM users WHERE id LIKE 'seed-%';"],
];

const short = (id) => String(id).slice(0, 8);

function parseArgs(argv) {
  const args = { from: null, reset: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--from' && argv[i + 1]) args.from = argv[++i];
    else if (argv[i] === '--reset') args.reset = true;
    else if (argv[i] === '--dry-run') args.dryRun = true;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const apiDir = path.join(root, 'apps', 'api');
  const target = localD1File(apiDir);
  if (!target) {
    console.error('No local D1 found. Apply migrations first: cd apps/api && CI=1 npx wrangler d1 migrations apply fsl --local');
    process.exit(1);
  }
  const tables = new Set(tableNames(target));
  if (!tables.has('users') || !tables.has('transactions')) {
    console.error('The local D1 has no schema yet. Apply migrations first: cd apps/api && CI=1 npx wrangler d1 migrations apply fsl --local');
    process.exit(1);
  }

  const isReal = (u) => !String(u.id).startsWith('seed-');
  let owners = readUsers(target).filter(isReal);
  let copySql = [];
  if (owners.length === 0 && args.from) {
    const sourceFile = localD1File(path.join(path.resolve(args.from), 'apps', 'api'));
    if (sourceFile && path.resolve(sourceFile).toLowerCase() !== path.resolve(target).toLowerCase()) {
      const copied = readUsers(sourceFile).filter(isReal).filter((u) => u.google_sub || u.zalo_sub);
      copySql = buildUserCopySql(copied, tableColumns(target, 'users'));
      // Their ledgers live in the source DB, not here: seed fresh ones.
      owners = copied.map(({ ledgerTripId, ledgerOwnerPid, ...u }) => u);
      console.log(`Copying ${copied.length} user(s) from the source checkout: ${copied.map((u) => short(u.id)).join(', ')}`);
    }
  }
  if (owners.length === 0) {
    console.log('Sign in once on the local app, then run `npm run seed:local`.');
    return;
  }
  if (args.reset) {
    // A ledger the seed created goes away with the reset, so seed a new one.
    owners = owners.map((u) => (String(u.ledgerTripId ?? '').startsWith('seed-') ? { ...u, ledgerTripId: undefined, ledgerOwnerPid: undefined } : u));
  }

  const now = new Date().toISOString();
  const resetSql = args.reset ? RESET_SQL.filter(([t]) => tables.has(t)).map(([, s]) => s) : [];
  const hasFx = tables.has('personal_transaction_fx');
  const hasWalletOptions = tables.has('personal_wallet_options');
  const hasParentTxId = tables.has('personal_transactions')
    && new Set(tableColumns(target, 'personal_transactions')).has('parent_tx_id');
  const personalSql = tables.has('personal_sync_state') ? buildPersonalSeedSql(owners, now, { hasFx, hasWalletOptions, hasParentTxId }) : [];
  const captureSql = tables.has('personal_planned_items') && tables.has('personal_sync_state')
    ? buildCaptureSeedSql(owners, now, { hasCaptureRaw: tables.has('personal_capture_raw') }) : [];
  const loanSql = tables.has('personal_contract_loans') ? buildLoanSeedSql(owners, now) : [];
  const manualLoanSql = tables.has('personal_loan_settings') ? [...buildManualLoanSeedSql(owners, now), ...buildPaidOffLoanSeedSql(owners, now)] : [];
  const inboxPlanSql = personalSql.length > 0 && tables.has('personal_recurring_rules') && tables.has('personal_planned_items')
    ? buildInboxPlanSeedSql(owners, now, { hasPaydayPlan: loanSql.length > 0 }) : [];
  const depositSql = tables.has('personal_contract_loans') && tables.has('personal_term_deposits') ? buildDepositSeedSql(owners, now, {
    hasParentTxId,
    linkManualLoan: tables.has('personal_loan_settings') && tableColumns(target, 'personal_term_deposits').includes('loan_id'),
    linkSharedLoan: tables.has('personal_loan_settings') && tables.has('personal_deposit_loans'),
  }) : [];
  const pictureSql = personalSql.length > 0 ? buildPictureSeedSql(owners, now) : [];
  const activitySql = tables.has('personal_activity') ? buildActivitySeedSql(owners, now) : [];
  const hasMultiCurrency = new Set(tableColumns(target, 'trips')).has('multi_currency');
  const seedSql = [
    ...buildSeedSql(owners, now),
    ...buildAttendanceSeedSql(owners, now),
    ...buildMultiCurrencySeedSql(owners, now, { hasMultiCurrency }),
    ...buildClaimSeedSql(owners, now),
    ...personalSql,
    ...pictureSql,
    ...loanSql,
    ...manualLoanSql,
    ...inboxPlanSql,
    ...depositSql,
    ...captureSql,
    ...activitySql,
  ];

  if (args.dryRun) {
    // Copied rows and owner names are real account data: never print them.
    const redact = (s) => owners.reduce((acc, u) => {
      const name = (u.name || 'Me').trim().slice(0, 40) || 'Me';
      return acc
        .replaceAll(lit(name), "'<owner>'")
        .replaceAll(lit(normalizeName(name)), "'<owner>'")
        .replaceAll(String(u.id), `${short(u.id)}…`);
    }, s);
    const shown = [...resetSql, ...copySql.map(() => '-- INSERT OR IGNORE INTO users (...) -- copied account row, redacted'), ...seedSql.map(redact)];
    console.log(shown.join('\n'));
    return;
  }

  const before = seedCounts(target);
  const sqlPath = path.join(apiDir, SQL_FILE);
  fs.mkdirSync(path.dirname(sqlPath), { recursive: true });
  fs.writeFileSync(sqlPath, [...resetSql, ...copySql, ...seedSql].join('\n') + '\n', 'utf8');
  let result;
  try {
    result = spawnSync(`npx wrangler d1 execute fsl --local --file=${SQL_FILE}`, {
      cwd: apiDir, shell: true, encoding: 'utf8', env: { ...process.env, CI: '1' },
    });
  } finally {
    // The file can hold copied account rows; it has done its job.
    fs.rmSync(sqlPath, { force: true });
  }
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    console.error('Failed to execute the seed SQL on the local D1.');
    process.exit(1);
  }
  const after = seedCounts(target);
  const fmt = (c) => Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`Seed rows before: ${fmt(before)}`);
  console.log(`Seed rows after:  ${fmt(after)}`);
  console.log(`Seeded ${owners.length} owner(s): ${owners.map((u) => short(u.id)).join(', ')}`);
  console.log(`Checklist: ${CHECKLIST}   Cheat sheet: docs/manual-testing/seed-cheat-sheet.md`);
  for (const u of owners) {
    const r = seedRefs(u.id);
    console.log(`  ${short(u.id)}: S16 /people/in/${r.hoianTripId}/${r.giangPid}   S17 /j/${r.dalatGroupToken}   S18 /r/${r.requestToken}`);
    console.log(`  ${short(u.id)}: Attendance /t/${r.attClubTripId}/expenses/new?mode=planning   Awards /t/${r.attClubTripId}/awards`);
    console.log(`  ${short(u.id)}: Multi-currency /t/${r.shanghaiTripId}   Guest /j/${r.shanghaiGroupToken}`);
    console.log(`  ${short(u.id)}: Claim a name /j/${r.claimGroupToken}`);
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) main();
