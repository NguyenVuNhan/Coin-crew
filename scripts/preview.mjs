#!/usr/bin/env node
// Run from the checkout to serve. Even branches without this script can use it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { execSync, spawn } from 'node:child_process';
import { DatabaseSync, backup } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { readTunnelOrigin } from './tunnel.mjs';

// Miniflare's local key for the all-zero fsl binding. Fail closed on a layout change.
const filename = '9ba2b04bf514d9facfd57ed57d849e77241a7adc99d1c1545d06688b43d84248.sqlite';
export const relativeDb = path.join('v3', 'd1', 'miniflare-D1DatabaseObject', filename);
const read = (file) => fs.readFileSync(file, 'utf8');

function schema(api) {
  const dir = path.join(api, 'migrations');
  return fs.readdirSync(dir).filter(n => n.endsWith('.sql')).sort().map(name => ({
    name,
    hash: createHash('sha256').update(read(path.join(dir, name)).replaceAll('\r\n', '\n')).digest('hex'),
  }));
}

function check(file, migrations, init) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const applied = db.prepare('SELECT name FROM d1_migrations ORDER BY name').all();
    if (!migrations.length || applied.length !== migrations.length ||
        applied.some((row, i) => row.name !== migrations[i].name)) {
      throw Error('Migration history differs. Use a matching checkout (docs/setup.md 3.2).');
    }
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('D1 integrity check failed');
    if (init && !db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw Error('Sign in on the source checkout first.');
  } finally {
    db.close();
  }
}

export async function prepare(api, home, init) {
  // The repository config uses whole-line comments. Reject unfamiliar bindings
  // before Wrangler can silently create another database in the same store.
  const config = JSON.parse(read(path.join(api, 'wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, ''));
  const [binding] = config.d1_databases;
  if (config.d1_databases.length !== 1 || Object.keys(config.env ?? {}).length || config.vars?.E2E_LOGIN ||
      binding.binding !== 'DB' || binding.database_name !== 'fsl' ||
      binding.database_id !== '00000000-0000-0000-0000-000000000000' || binding.remote ||
      binding.migrations_dir !== 'migrations') throw Error('Unexpected local D1 configuration');
  const state = path.join(home, 'state');
  const migrations = schema(api);
  const manifest = JSON.stringify(migrations);
  const source = path.join(init ? path.join(api, '.wrangler/state') : state, relativeDb);
  if (init && fs.existsSync(state)) throw Error('Shared state already exists. Omit --init.');
  if (!fs.existsSync(source)) throw Error('Missing local D1. See docs/setup.md 3.2 before using --init.');
  if (!init && read(path.join(state, 'schema.json')) !== manifest) {
    throw Error('Schema changed. Use a matching checkout (docs/setup.md 3.2).');
  }

  const backups = path.join(home, 'backups');
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  const snapshot = fs.mkdtempSync(path.join(backups, String(Date.now()) + '-'));
  const copy = path.join(snapshot, filename);
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, copy);
  } finally {
    db.close();
  }
  console.log('Preview backup', snapshot);
  check(copy, migrations, init);
  fs.writeFileSync(path.join(snapshot, 'schema.json'), manifest);
  if (init) {
    const stage = fs.mkdtempSync(path.join(home, 'init-'));
    fs.mkdirSync(path.dirname(path.join(stage, relativeDb)), { recursive: true });
    fs.copyFileSync(copy, path.join(stage, relativeDb), fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(path.join(stage, 'schema.json'), manifest);
    fs.renameSync(stage, state);
  }
  return state;
}

export function devArgs(state, origin, varsFile, ip = '0.0.0.0', port = 8787) {
  return [
    'dev', '--config', 'wrangler.jsonc', '--local', '--persist-to', state,
    '--ip', ip, '--port', String(port), '--inspector-port', '0',
    '--env-file', varsFile, '--var', 'APP_ORIGIN:' + origin,
  ];
}

async function main() {
  const { values } = parseArgs({ options: { init: { type: 'boolean' }, 'settings-from': { type: 'string' } } });
  const api = path.resolve('apps/api');
  const home = path.resolve(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local/share'), 'CoinCrew/preview');
  const settings = path.resolve(values['settings-from'] ?? '.');
  const origin = readTunnelOrigin(read(path.join(settings, '.env.tunnel.local')));
  if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin) throw Error('Expected HTTPS TUNNEL_ORIGIN');
  const varsFile = path.join(settings, 'apps/api/.dev.vars');
  const vars = parseEnv(read(varsFile));
  if ('E2E_LOGIN' in vars || process.env.E2E_LOGIN) {
    throw Error('Remove E2E_LOGIN before serving a public preview');
  }
  const wrangler = path.resolve('node_modules/wrangler/bin/wrangler.js');
  fs.accessSync(wrangler);

  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const lockPath = path.join(home, 'preview.lock');
  const lock = fs.openSync(lockPath, 'wx', 0o600);
  try {
    fs.writeFileSync(lock, String(process.pid));
    await new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once('error', reject);
      server.listen(8787, '0.0.0.0', () => server.close(resolve));
    });
    const state = await prepare(api, home, values.init);
    if (values.init) return;
    execSync('npm run build -w @cc/web', { stdio: 'inherit' });
    await serve(wrangler, api, devArgs(state, origin, varsFile));
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(lockPath);
  }
}

async function serve(wrangler, api, args) {
  const child = spawn(process.execPath, [wrangler, ...args], {
    cwd: api,
    stdio: 'inherit',
    env: {
      ...process.env,
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'true',
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      // Wrangler's local database explorer is intended for a private dev server.
      X_LOCAL_EXPLORER: 'false',
    },
  });
  // Ctrl+C reaches Wrangler in the foreground console too. Hold the lock until it exits.
  const handleInterrupt = () => {};
  process.on('SIGINT', handleInterrupt);
  try {
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0 || code === 130 || signal === 'SIGINT') resolve();
        else reject(Error(`Wrangler exited with ${signal ?? code}`));
      });
    });
  } finally {
    process.off('SIGINT', handleInterrupt);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error('Preview:', error.message);
    process.exitCode = 1;
  }
}
