import assert from 'node:assert/strict';
import { cp, lstat, mkdir, mkdtemp, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { readD1Migrations } from '@cloudflare/vitest-plugin';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

const { values } = parseArgs({ options: {
  local: { type: 'boolean' },
  'simulate-mismatch': { type: 'boolean' },
  'persist-from': { type: 'string' },
  'as-of': { type: 'string' },
  output: { type: 'string' },
} });
const { 'simulate-mismatch': simulateMismatch, 'persist-from': input, 'as-of': cutoverDate, output } = values;
if (!values.local || (input !== undefined) !== (cutoverDate !== undefined) ||
  (output !== undefined && !input) || (input !== undefined && !input.trim()) ||
  (cutoverDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(cutoverDate)) ||
  [input, output].some((path) => path !== undefined && (!path.trim() || /^(?:[\\/]{2}|\w+:\/\/)/.test(path)))) {
  throw new Error('Usage: node scripts/rehearse-loan-migration.mjs --local [--persist-from DIR --as-of YYYY-MM-DD [--output NEW_DIR]] [--simulate-mismatch]');
}

async function requireAbsent(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Output already exists: ${path}`);
}

const source = input ? await realpath(input) : undefined;
const destination = output ? resolve(output) : undefined;
if (destination) await requireAbsent(destination);
const root = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = resolve(tmpdir());
const scratch = await mkdtemp(join(tempRoot, 'coincrew-loan-rehearsal-'));
const active = join(scratch, 'active');
const backup = join(scratch, 'backup');
const migrated = join(scratch, 'migrated');
let instance;
let fixtureSource;
let preserveScratch = false;

function start() {
  instance = new Miniflare({
    workers: [{ config: {
      name: 'loan-migration-fixture',
      compatibilityDate: '2026-09-01',
      compatibilityFlags: ['nodejs_compat'],
      env: {
        DB: { type: 'd1', id: source ? '00000000-0000-0000-0000-000000000000' : 'isolated-loan-rehearsal' },
        ...(cutoverDate && { CUTOVER_DATE: { type: 'text', value: cutoverDate } }),
      },
      manifest: {
        mainModule: 'fixture.mjs',
        modulesRoot: scratch,
        modules: { 'fixture.mjs': { type: 'esm', contents: fixtureSource } },
      },
    } }],
    resourcePersistencePath: active,
    logRequests: false,
    cf: false,
  });
}

async function stop() {
  await instance?.dispose();
  instance = undefined;
}

async function call(path) {
  const response = await instance.dispatchFetch(`http://local.invalid/${path}`);
  if (!response.ok) throw new Error(`${path} failed (${response.status}): ${await response.text()}`);
  return response.status === 204 ? undefined : response.json();
}

async function restore() {
  await stop();
  assert.ok((await stat(backup)).isDirectory(), 'Missing pre-write D1 backup');
  await rename(active, migrated);
  await cp(backup, active, { recursive: true });
  start();
  return call('snapshot');
}

try {
  const bundle = await build({
    absWorkingDir: root,
    entryPoints: ['apps/api/test/fixtures/loanMigrationWorker.ts'],
    write: false,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    external: ['node:*', 'cloudflare:*'],
  });
  fixtureSource = bundle.outputFiles[0].text;
  if (source) {
    await mkdir(active);
    await cp(join(source, 'd1'), join(active, 'd1'), { recursive: true, errorOnExist: true });
  }
  start();
  if (!source) {
    const db = await instance.getD1Database('DB');
    for (const { queries } of await readD1Migrations(join(root, 'apps/api/migrations'))) {
      await db.batch(queries.map((query) => db.prepare(query)));
    }
    await call('seed');
  }
  const before = await call('snapshot');
  const dry = await call('dry-run');
  assert.ok(isDeepStrictEqual(await call('snapshot'), before), 'Dry run changed the database');
  if (source && !destination) {
    console.log(JSON.stringify({ reconciliations: dry }, null, 2));
  } else {
    await rehearse(before, dry);
    if (destination) {
      const staging = await mkdtemp(join(dirname(destination), '.coincrew-migrated-'));
      try {
        await cp(join(migrated, 'd1'), join(staging, 'd1'), { recursive: true });
        await requireAbsent(destination);
        await rename(staging, destination);
      } finally {
        await rm(staging, { recursive: true, force: true });
      }
      console.log(`Exported the verified cutover to ${destination}`);
    }
  }
} finally {
  await stop();
  if (!preserveScratch && dirname(resolve(scratch)) === tempRoot) {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function rehearse(before, dry) {
  await stop();
  await cp(active, backup, { recursive: true, errorOnExist: true });
  assert.ok((await stat(backup)).isDirectory(), 'Missing pre-write D1 backup');
  start();

  try {
    assert.deepStrictEqual(await call('cutover'), dry, 'Cutover differed from the dry run');
    const first = await call('snapshot');
    assert.ok(isDeepStrictEqual(first.legacy, before.legacy), 'Legacy financial snapshot changed');
    for (const { loanId, userId, cutoverDate, principal } of dry) {
      assert.equal(first.database.personal_loan_principal_anchors.filter((row) =>
        row.loan_id === loanId && row.user_id === userId && row.kind === 'cutover' &&
        !row.reversed_at && row.date === cutoverDate && row.principal === principal).length, 1,
      `Expected one reconciled baseline for ${loanId}`);
      assert.equal(first.database.personal_loan_settings.filter((row) =>
        row.loan_id === loanId && row.user_id === userId && row.cutover_date === cutoverDate).length, 1,
      `Expected one cutover settings row for ${loanId}`);
    }
    const comparisons = await call('principal-comparison');
    for (const { loanId, date, expected, actual } of comparisons) {
      assert.equal(actual, expected, `Principal mismatch for ${loanId} on ${date}`);
    }
    assert.deepStrictEqual(await call('cutover'), dry, 'Repeat cutover changed reconciliation');
    const second = await call('snapshot');
    if (simulateMismatch) throw new Error('Simulated reconciliation mismatch');
    assert.ok(isDeepStrictEqual(second, first), 'Repeat cutover changed stored rows');
    console.log(JSON.stringify({ reconciliations: dry, principalComparisons: comparisons }, null, 2));
  } finally {
    try {
      const afterRollback = await restore();
      assert.ok(isDeepStrictEqual(afterRollback, before), 'Restored snapshot differs from the pre-write copy');
      console.log('Restored the pre-write D1 copy and verified every snapshot field.');
    } catch (error) {
      preserveScratch = true;
      throw new Error(`Could not verify the restored snapshot. Rehearsal files retained at ${scratch}`, { cause: error });
    }
  }
}
