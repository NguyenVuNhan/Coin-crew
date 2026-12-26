import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ISSUE_LABEL,
  parsePlaywrightFailures,
  buildIssueContent,
  reportE2eFailure,
} from './report-e2e-failure.mjs';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

test('parsePlaywrightFailures extracts nested suite failures and ignores passing/flaky specs', () => {
  const report = {
    suites: [
      {
        title: 'expenses.spec.ts',
        file: 'e2e/expenses.spec.ts',
        suites: [
          {
            title: 'Expenses flow',
            file: 'e2e/expenses.spec.ts',
            specs: [
              {
                title: 'adds a shared expense',
                file: 'e2e/expenses.spec.ts',
                tests: [
                  {
                    status: 'unexpected',
                    results: [
                      {
                        status: 'failed',
                        error: { message: 'Expected balance to equal 50000' },
                      },
                    ],
                  },
                ],
              },
              {
                title: 'shows empty state',
                file: 'e2e/expenses.spec.ts',
                tests: [
                  {
                    status: 'expected',
                    results: [{ status: 'passed' }],
                  },
                ],
              },
              {
                title: 'retries transient timeout',
                file: 'e2e/expenses.spec.ts',
                tests: [
                  {
                    status: 'flaky',
                    results: [
                      { status: 'failed', error: { message: 'Timed out once' } },
                      { status: 'passed' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const reportsByShard = new Map([[1, report]]);
  const result = parsePlaywrightFailures(reportsByShard, 1);

  assert.deepEqual(result.missingShards, []);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].shard, 1);
  assert.equal(result.failures[0].file, 'e2e/expenses.spec.ts');
  assert.match(result.failures[0].title, /adds a shared expense/);
  assert.match(result.failures[0].error, /Expected balance to equal 50000/);
});

test('parsePlaywrightFailures flags missing or malformed shard reports in missingShards', () => {
  const emptyReport = { suites: [] };

  const missingShardMap = new Map([
    [1, emptyReport],
    [2, emptyReport],
    [4, emptyReport],
  ]);
  assert.deepEqual(parsePlaywrightFailures(missingShardMap, 4).missingShards, [3]);

  const nullShardMap = new Map([
    [1, emptyReport],
    [2, emptyReport],
    [3, null],
    [4, emptyReport],
  ]);
  assert.deepEqual(parsePlaywrightFailures(nullShardMap, 4).missingShards, [3]);
});

test('reportE2eFailure is a no-op when there are zero failures and zero missingShards', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    throw new Error('fetch should not be called');
  };

  const result = await reportE2eFailure({
    failures: [],
    missingShards: [],
    runUrl: 'https://github.com/org/repo/actions/runs/123',
    sha: 'abc1234',
    date: '2026-12-26',
    repo: 'org/repo',
    token: 'ghs_test',
    fetchImpl,
  });

  assert.equal(called, false);
  assert.deepEqual(result, { action: 'none', issueNumber: null });
});

test('reportE2eFailure creates e2e-failure label if missing and opens a new issue when none is open', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });

    if (url.endsWith(`/labels/${ISSUE_LABEL}`) && (!init.method || init.method === 'GET')) {
      return jsonResponse({ message: 'Not Found' }, 404);
    }
    if (url.endsWith('/labels') && init.method === 'POST') {
      return jsonResponse({ name: ISSUE_LABEL }, 201);
    }
    if (url.includes('/issues?state=open&labels=e2e-failure&per_page=10') && (!init.method || init.method === 'GET')) {
      return jsonResponse([], 200);
    }
    if (url.endsWith('/issues') && init.method === 'POST') {
      return jsonResponse({ number: 301 }, 201);
    }
    throw new Error(`Unexpected call: ${init.method ?? 'GET'} ${url}`);
  };

  const failures = [
    {
      shard: 2,
      file: 'e2e/groups.spec.ts',
      title: 'Groups › creates a group',
      error: 'Locator not found: [data-testid="create-group"]',
    },
  ];

  const result = await reportE2eFailure({
    failures,
    missingShards: [],
    runUrl: 'https://github.com/org/repo/actions/runs/456',
    sha: 'deadbeef1234',
    date: '2026-12-26',
    repo: 'org/repo',
    token: 'ghs_test',
    fetchImpl,
  });

  assert.deepEqual(result, { action: 'created', issueNumber: 301 });

  const labelPost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/labels'));
  assert.ok(labelPost, 'expected POST to create label');
  assert.deepEqual(labelPost.body, {
    name: 'e2e-failure',
    color: 'b60205',
    description: 'Scheduled E2E test failure',
  });

  const issuePost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'));
  assert.ok(issuePost, 'expected POST to create issue');
  assert.deepEqual(issuePost.body.labels, ['bug', 'e2e-failure']);
  assert.equal(issuePost.body.title, 'Scheduled E2E failure (2026-12-26)');
  assert.match(issuePost.body.body, /Groups › creates a group/);
  assert.match(issuePost.body.body, /deadbeef1234/);
  assert.match(issuePost.body.body, /https:\/\/github\.com\/org\/repo\/actions\/runs\/456/);
});

test('reportE2eFailure comments on existing open e2e-failure issue instead of creating a duplicate', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });

    if (url.endsWith(`/labels/${ISSUE_LABEL}`) && (!init.method || init.method === 'GET')) {
      return jsonResponse({ name: ISSUE_LABEL }, 200);
    }
    if (url.includes('/issues?state=open&labels=e2e-failure&per_page=10') && (!init.method || init.method === 'GET')) {
      return jsonResponse([
        { number: 300, pull_request: { url: 'https://api.github.com/repos/org/repo/pulls/300' } },
        { number: 301 },
      ], 200);
    }
    if (url.endsWith('/issues/301/comments') && init.method === 'POST') {
      return jsonResponse({ id: 1 }, 201);
    }
    throw new Error(`Unexpected call: ${init.method ?? 'GET'} ${url}`);
  };

  const result = await reportE2eFailure({
    failures: [
      {
        shard: 1,
        file: 'e2e/auth.spec.ts',
        title: 'Auth › signs in',
        error: '500 Internal Server Error',
      },
    ],
    missingShards: [4],
    runUrl: 'https://github.com/org/repo/actions/runs/789',
    sha: 'cafebabe5678',
    date: '2026-12-26',
    repo: 'org/repo',
    token: 'ghs_test',
    fetchImpl,
  });

  assert.deepEqual(result, { action: 'commented', issueNumber: 301 });

  const commentPost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues/301/comments'));
  assert.ok(commentPost, 'expected POST to /issues/301/comments');
  const issuePost = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'));
  assert.equal(issuePost, undefined, 'must not create a duplicate issue');
});

test('buildIssueContent caps displayed failures at 50 and shows missingShards prominently', () => {
  const failures = Array.from({ length: 55 }, (_, i) => ({
    shard: (i % 4) + 1,
    file: `e2e/spec-${i + 1}.spec.ts`,
    title: `Suite ${i + 1} › test ${i + 1}`,
    error: `Failure ${i + 1}`,
  }));

  const { title, body } = buildIssueContent({
    failures,
    missingShards: [3],
    runUrl: 'https://github.com/org/repo/actions/runs/999',
    sha: '0123456789ab',
    date: '2026-12-26',
  });

  assert.equal(title, 'Scheduled E2E failure (2026-12-26)');
  assert.match(body, /Missing\/unreadable shards[\s\S]*\*\*3\*\*/i);
  assert.match(body, /test 50\b/);
  assert.doesNotMatch(body, /test 51\b/);
  assert.match(body, /\.\.\.and 5 more/);
});

test('parsePlaywrightFailures extracts top-level report.errors when suites is empty', () => {
  const report = {
    suites: [],
    errors: [{ message: 'Timed out waiting for webServer' }],
  };

  const result = parsePlaywrightFailures(new Map([[1, report]]), 1);
  assert.deepEqual(result.missingShards, []);
  assert.deepEqual(result.failures, [
    {
      shard: 1,
      file: '',
      title: 'Global / setup error',
      error: 'Timed out waiting for webServer',
    },
  ]);
});

test('buildIssueContent strips ANSI escapes and replaces backticks in error snippets', () => {
  const { body } = buildIssueContent({
    failures: [
      {
        shard: 1,
        file: 'e2e/golden-path.spec.ts',
        title: 'Golden path › loads',
        error: '\x1b[31mExpected `foo` to equal `bar`\x1b[0m',
      },
    ],
    missingShards: [],
    runUrl: 'https://github.com/org/repo/actions/runs/1000',
    sha: 'abcdef123456',
    date: '2026-12-26',
  });

  assert.doesNotMatch(body, /\x1b\[/);
  assert.match(body, /`Expected 'foo' to equal 'bar'`/);
});
