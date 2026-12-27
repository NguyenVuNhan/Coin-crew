import { beforeEach } from 'vitest';
import { env, applyD1Migrations } from 'cloudflare:test';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS!);

// Storage is shared by the tests in a file, so every test starts from empty tables.
beforeEach(async () => {
  const tables = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
  ).all<{ name: string }>();
  // Delete referencing tables first to respect SQLite foreign key constraints
  const deleteFirst = [
    'personal_write_receipts',
    'personal_loan_payment_allocations',
    'personal_loan_obligations',
    'personal_loan_principal_anchors',
    'personal_loan_settings',
    'personal_reservation_archive',
    'personal_reservation_movements',
    'personal_reservation_holdings',
    'personal_reservations',
    'notification_logs',
    'user_notification_settings',
    'push_reminders',
    'push_subscriptions',
  ];
  const tableNames = new Set(tables.results.map(({ name }) => name));
  const dependents = new Set(deleteFirst);
  const ordered = [
    ...deleteFirst.filter((name) => tableNames.has(name)),
    ...tables.results.map(({ name }) => name).filter((name) => !dependents.has(name)),
  ];
  await env.DB.batch(ordered.map((name) => env.DB.prepare(`DELETE FROM "${name}"`)));
});
