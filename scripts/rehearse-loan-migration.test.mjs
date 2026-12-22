import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { readD1Migrations } from '@cloudflare/vitest-plugin';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

const run = promisify(execFile);
const script = 'scripts/rehearse-loan-migration.mjs';
const id = '00000000-0000-0000-0000-000000000000';

test('reviews a paused local D1 copy and only exports verified cutover on request', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'coincrew-migration-operator-test-'));
  const source = join(scratch, 'input');
  const output = join(scratch, 'output');
  const { outputFiles } = await build({
    entryPoints: ['apps/api/test/fixtures/loanMigrationWorker.ts'], write: false, bundle: true,
    format: 'esm', platform: 'browser', external: ['node:*', 'cloudflare:*'],
  });
  const open = (path) => new Miniflare({
    workers: [{ config: {
      name: 'test-seed', compatibilityDate: '2026-09-01', compatibilityFlags: ['nodejs_compat'],
      env: { DB: { type: 'd1', id } },
      manifest: {
        mainModule: 'seed.mjs', modulesRoot: scratch,
        modules: { 'seed.mjs': { type: 'esm', contents: outputFiles[0].text } },
      },
    } }],
    resourcePersistencePath: path, cf: false,
  });
  const query = async (path) => {
    const mf = open(path);
    try {
      const db = await mf.getD1Database('DB');
      return await db.prepare('SELECT count(*) FROM personal_loan_principal_anchors').first('count(*)');
    } finally {
      await mf.dispose();
    }
  };
  try {
    const mf = open(source);
    try {
      const db = await mf.getD1Database('DB');
      for (const { queries } of await readD1Migrations('apps/api/migrations')) {
        await db.batch(queries.map((statement) => db.prepare(statement)));
      }
      assert.equal((await mf.dispatchFetch('http://local.invalid/seed')).status, 204);
    } finally {
      await mf.dispose();
    }
    const args = [script, '--local', '--persist-from', source, '--as-of', '2026-12-20'];
    const dry = await run(process.execPath, args);
    assert.match(dry.stdout, /"loanId": "house"/);
    assert.equal(await query(source), 0);
    await assert.rejects(run(process.execPath, [...args, '--output', output, '--simulate-mismatch']));
    await run(process.execPath, [...args, '--output', output]);
    assert.equal(await query(source), 0);
    assert.equal(await query(output), 3);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
