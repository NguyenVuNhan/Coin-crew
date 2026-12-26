import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidBranchName, validatePrePushStdin } from './check-branch-name.mjs';

test('accepts main and lowercase kebab-case branches with allowed prefixes', () => {
  for (const name of [
    'main',
    'feat/saving-goal-payday',
    'fix/wallet-amount-input',
    'chore/core-allocation-tests',
    'ci/improve-test-pipeline',
    'docs/update-readme',
    'refactor/split-form',
    'test/e2e-shards',
    'perf/faster-vitest',
    'fix/p2-123',
  ]) {
    assert.equal(isValidBranchName(name), true, `expected valid: ${name}`);
  }
});

test('rejects uppercase, missing prefix, unknown prefix, underscores, or trailing hyphens', () => {
  for (const name of [
    'Improve-Test-pipeline',
    'improve-test-pipeline',
    'feat/Improve-Test',
    'feat/my_branch',
    'feat/',
    'feat/-leading',
    'feat/trailing-',
    'feat/double--dash',
    'feature/something',
    'bugfix/something',
    'feat/nested/slash',
  ]) {
    assert.equal(isValidBranchName(name), false, `expected invalid: ${name}`);
  }
});

test('validatePrePushStdin rejects invalid remote branch names and allows deletions and tags', () => {
  const zero = '0'.repeat(40);
  const sha = 'a'.repeat(40);

  // Invalid push
  const bad = validatePrePushStdin(`refs/heads/Improve-Test-pipeline ${sha} refs/heads/Improve-Test-pipeline ${zero}\n`);
  assert.deepEqual(bad, ['Improve-Test-pipeline']);

  // Valid push (including pushing local invalid branch to valid remote branch)
  const good = validatePrePushStdin(`refs/heads/Improve-Test-pipeline ${sha} refs/heads/ci/improve-test-pipeline ${zero}\n`);
  assert.deepEqual(good, []);

  // Deleting an invalid remote branch is allowed
  const del = validatePrePushStdin(`(delete) ${zero} refs/heads/Improve-Test-pipeline ${sha}\n`);
  assert.deepEqual(del, []);

  // Pushing a tag is ignored
  const tag = validatePrePushStdin(`refs/tags/v1.0.0 ${sha} refs/tags/v1.0.0 ${zero}\n`);
  assert.deepEqual(tag, []);
});
