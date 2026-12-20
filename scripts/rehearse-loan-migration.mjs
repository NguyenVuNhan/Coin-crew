import assert from 'node:assert/strict';
import { cp, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readD1Migrations } from '@cloudflare/vitest-plugin';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

const [target, option, ...extra] = process.argv.slice(2);
const simulateMismatch = option === '--simulate-mismatch';
if (target !== '--local' || (option !== undefined && !simulateMismatch) || extra.length > 0) {
  throw new Error('Usage: node scripts/rehearse-loan-migration.mjs --local [--simulate-mismatch]');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = resolve(tmpdir());
const scratch = await mkdtemp(join(tempRoot, 'coincrew-loan-rehearsal-'));
const active = join(scratch, 'active');
const backup = join(scratch, 'backup');
let instance;
let fixtureSource;
let preserveScratch = false;

function start() {
  instance = new Miniflare({
    workers: [{ config: {
      name: 'loan-migration-fixture',
      compatibilityDate: '2026-09-01',
      compatibilityFlags: ['nodejs_compat'],
      env: { DB: { type: 'd1', id: 'isolated-loan-rehearsal' } },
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
  await rename(active, join(scratch, 'migrated'));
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
  start();
  const db = await instance.getD1Database('DB');
  for (const { queries } of await readD1Migrations(join(root, 'apps/api/migrations'))) {
    await db.batch(queries.map((query) => db.prepare(query)));
  }
  await call('seed');
  const before = await call('snapshot');
  await stop();
  await cp(active, backup, { recursive: true });
  start();

  try {
    const dry = await call('dry-run');
    assert.ok(isDeepStrictEqual(await call('snapshot'), before), 'Dry run changed the database');
    assert.deepStrictEqual(await call('cutover'), dry, 'Cutover differed from the dry run');
    const first = await call('snapshot');
    assert.ok(isDeepStrictEqual(first.legacy, before.legacy), 'Legacy financial snapshot changed');
    assert.equal(first.database.personal_loan_principal_anchors.length, dry.length, 'Expected one baseline per loan');
    assert.equal(first.database.personal_loan_settings.length, dry.length, 'Expected one settings row per loan');
    const comparisons = await call('principal-comparison');
    for (const { loanId, date, expected, actual } of comparisons) {
      assert.equal(actual, expected, `Principal mismatch for ${loanId} on ${date}`);
    }
    assert.deepStrictEqual(await call('cutover'), dry, 'Repeat cutover changed reconciliation');
    const second = await call('snapshot');
    if (simulateMismatch) second.database.personal_loan_principal_anchors.pop();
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
} finally {
  await stop();
  if (!preserveScratch && dirname(resolve(scratch)) === tempRoot) {
    await rm(scratch, { recursive: true, force: true });
  }
}
