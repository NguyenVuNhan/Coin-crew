import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASELINE_SPEC, FEATURE_SPECS, selectE2e } from './select-e2e.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('skips when neither @cc/web nor @cc/api is affected and no e2e or playwright config changed', () => {
  const docsOnly = selectE2e({
    affectedProjects: [],
    changedFiles: ['README.md'],
  });
  assert.equal(docsOnly.mode, 'skip');
  assert.deepEqual(docsOnly.specs, []);

  const zaloOnly = selectE2e({
    affectedProjects: ['@cc/zalo'],
    changedFiles: ['apps/zalo/src/main.tsx'],
  });
  assert.equal(zaloOnly.mode, 'skip');
  assert.deepEqual(zaloOnly.specs, []);
});

test('runs affected specs plus golden-path for an isolated feature package', () => {
  const result = selectE2e({
    affectedProjects: ['@cc/web-loans', '@cc/web-screens', '@cc/web'],
    changedFiles: ['libs/web/loans/src/screens/LoanScreen.tsx'],
  });
  assert.equal(result.mode, 'affected');
  assert.deepEqual(result.specs, ['e2e/golden-path.spec.ts', 'e2e/loans.spec.ts']);
});

test('ignores non-runtime docs alongside isolated feature changes', () => {
  const result = selectE2e({
    affectedProjects: ['@cc/web-budgets', '@cc/web-screens', '@cc/web'],
    changedFiles: ['libs/web/budgets/src/foo.tsx', 'docs/manual-testing/budgets.md'],
  });
  assert.equal(result.mode, 'affected');
  assert.deepEqual(result.specs, [
    'e2e/budgets-discovery.spec.ts',
    'e2e/budgets.spec.ts',
    'e2e/golden-path.spec.ts',
  ]);
});

test('runs directly modified e2e specs plus golden-path and omits deleted specs', () => {
  const result = selectE2e({
    affectedProjects: [],
    changedFiles: ['e2e/wallets.spec.ts', 'e2e/deleted.spec.ts'],
    existingSpecFiles: new Set(['e2e/golden-path.spec.ts', 'e2e/wallets.spec.ts']),
  });
  assert.equal(result.mode, 'affected');
  assert.deepEqual(result.specs, ['e2e/golden-path.spec.ts', 'e2e/wallets.spec.ts']);
});

test('falls back to full for shared, api, screens, root config, ci, or shared e2e helper changes', () => {
  const fullTriggers = [
    { affectedProjects: ['@cc/api'], changedFiles: ['apps/api/src/index.ts'] },
    { affectedProjects: ['@cc/core', '@cc/web'], changedFiles: ['libs/shared/core/src/a.ts'] },
    { affectedProjects: ['@cc/web-ui', '@cc/web'], changedFiles: ['libs/web/ui/src/Button.tsx'] },
    { affectedProjects: ['@cc/web-screens', '@cc/web'], changedFiles: ['libs/web/screens/src/App.tsx'] },
    { affectedProjects: ['@cc/web'], changedFiles: ['package.json'] },
    { affectedProjects: [], changedFiles: ['.github/workflows/ci.yml'] },
    { affectedProjects: [], changedFiles: ['.github/workflows/e2e-scheduled.yml'] },
    { affectedProjects: [], changedFiles: ['scripts/select-e2e.mjs'] },
    { affectedProjects: [], changedFiles: ['e2e/group-shares-helpers.ts'] },
    { affectedProjects: [], changedFiles: ['playwright.config.ts'] },
  ];

  for (const trigger of fullTriggers) {
    const result = selectE2e(trigger);
    assert.equal(
      result.mode,
      'full',
      `expected full for ${trigger.changedFiles.join(', ')}, got ${result.mode} (${result.reason})`,
    );
  }
});

test('upgrades to full when selected specs exceed maxAffectedSpecs (12)', () => {
  const result = selectE2e({
    affectedProjects: ['@cc/web-groups', '@cc/web-screens', '@cc/web'],
    changedFiles: ['libs/web/groups/src/foo.tsx'],
  });
  assert.equal(result.mode, 'full');
  assert.deepEqual(result.specs, []);
});

test('falls back to full when changedFiles is empty but @cc/web or @cc/api is affected', () => {
  const webResult = selectE2e({
    affectedProjects: ['@cc/web'],
    changedFiles: [],
  });
  assert.equal(webResult.mode, 'full');

  const apiResult = selectE2e({
    affectedProjects: ['@cc/api'],
    changedFiles: [],
  });
  assert.equal(apiResult.mode, 'full');
});

test('normalizes Windows backslashes and leading ./ in changedFiles', () => {
  const result = selectE2e({
    affectedProjects: ['@cc/web-events', '@cc/web-screens', '@cc/web'],
    changedFiles: ['.\\libs\\web\\events\\src\\EventScreen.tsx'],
  });
  assert.equal(result.mode, 'affected');
  assert.deepEqual(result.specs, ['e2e/events.spec.ts', 'e2e/golden-path.spec.ts']);
});

test('every spec in FEATURE_SPECS and BASELINE_SPEC exists on disk under e2e/', () => {
  const allSpecs = new Set([BASELINE_SPEC]);
  for (const specs of Object.values(FEATURE_SPECS)) {
    for (const spec of specs) {
      allSpecs.add(spec);
    }
  }

  for (const spec of allSpecs) {
    const fullPath = path.join(REPO_ROOT, spec);
    assert.equal(fs.existsSync(fullPath), true, `missing spec file on disk: ${spec}`);
  }
});
