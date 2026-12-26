#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ZERO_SHA = '0'.repeat(40);
export const BRANCH_PATTERN = /^(main|(feat|fix|chore|ci|docs|refactor|test|perf)\/[a-z0-9]+(-[a-z0-9]+)*)$/;

export function isValidBranchName(name) {
  return typeof name === 'string' && BRANCH_PATTERN.test(name);
}

/**
 * Parses git pre-push stdin lines (`<local_ref> <local_sha> <remote_ref> <remote_sha>`)
 * and returns any invalid remote branch names being pushed (ignoring deletions and tags).
 */
export function validatePrePushStdin(stdinText) {
  const invalid = [];
  for (const rawLine of String(stdinText ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const [localRef, localSha, remoteRef] = line.split(/\s+/);
    if (!remoteRef || localRef === '(delete)' || localSha === ZERO_SHA) continue;
    if (!remoteRef.startsWith('refs/heads/')) continue;
    const branch = remoteRef.slice('refs/heads/'.length);
    if (!isValidBranchName(branch)) {
      invalid.push(branch);
    }
  }
  return invalid;
}

function main() {
  const stdin = fs.readFileSync(0, 'utf8');
  const invalid = validatePrePushStdin(stdin);
  if (invalid.length > 0) {
    console.error(`\n✖ Push blocked: invalid branch name(s): ${invalid.join(', ')}`);
    console.error(`  Expected: <type>/<lowercase-kebab-case> (or "main")`);
    console.error(`  Allowed types: feat, fix, chore, ci, docs, refactor, test, perf`);
    console.error(`  Examples: feat/saving-goal-payday, fix/wallet-labels, ci/improve-test-pipeline`);
    console.error(`  Rename with: git branch -m <new-name>\n`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
