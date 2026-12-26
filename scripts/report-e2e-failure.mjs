#!/usr/bin/env node
// Parses Playwright JSON shard reports from scheduled E2E runs and opens or
// comments on a single deduplicated `e2e-failure` GitHub Issue.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ISSUE_LABEL = 'e2e-failure';
const MAX_DISPLAYED_FAILURES = 50;
const GITHUB_API_BASE = 'https://api.github.com';

function extractErrorMessage(test) {
  const results = Array.isArray(test.results) ? test.results : [];
  for (let i = results.length - 1; i >= 0; i -= 1) {
    const result = results[i];
    if (result?.error?.message) return String(result.error.message);
    if (Array.isArray(result?.errors) && result.errors[0]?.message) {
      return String(result.errors[0].message);
    }
  }
  return 'Test failed without an error message';
}

function walkSuites(suites, shard, parentTitles, parentFile, failures) {
  for (const suite of suites) {
    const suiteFile = suite?.file || parentFile || '';
    const nextTitles = suite?.title ? [...parentTitles, suite.title] : parentTitles;

    if (Array.isArray(suite?.specs)) {
      for (const spec of suite.specs) {
        const specFile = spec?.file || suiteFile;
        const tests = Array.isArray(spec?.tests) ? spec.tests : [];
        for (const testCase of tests) {
          if (testCase?.status !== 'unexpected') continue;
          const title = [...nextTitles, spec.title].filter(Boolean).join(' › ');
          failures.push({
            shard,
            file: specFile,
            title,
            error: extractErrorMessage(testCase),
          });
        }
      }
    }

    if (Array.isArray(suite?.suites)) {
      walkSuites(suite.suites, shard, nextTitles, suiteFile, failures);
    }
  }
}

export function parsePlaywrightFailures(reportsByShard, expectedShards) {
  const failures = [];
  const missingShards = [];

  for (let shard = 1; shard <= expectedShards; shard += 1) {
    const report = reportsByShard.get(shard);
    if (!report || typeof report !== 'object' || !Array.isArray(report.suites)) {
      missingShards.push(shard);
      continue;
    }
    walkSuites(report.suites, shard, [], '', failures);
    if (Array.isArray(report.errors) && report.errors.length > 0) {
      for (const err of report.errors) {
        failures.push({
          shard,
          file: err?.location?.file ?? '',
          title: 'Global / setup error',
          error: err?.message ?? String(err),
        });
      }
    }
  }

  return { failures, missingShards };
}

function formatErrorSnippet(error) {
  const firstLine = String(error ?? '').split('\n').find((line) => line.trim()) ?? '';
  const sanitized = firstLine.replace(/\x1b\[[0-9;]*m/g, '').replace(/`/g, "'");
  return sanitized.length > 240 ? `${sanitized.slice(0, 237)}...` : sanitized;
}

export function buildIssueContent({ failures, missingShards, runUrl, sha, date }) {
  const title = `Scheduled E2E failure (${date})`;
  const lines = [
    `Scheduled E2E run failed on **${date}**.`,
    '',
    `- **Commit:** \`${sha}\``,
    `- **Workflow run:** ${runUrl}`,
  ];

  if (missingShards.length > 0) {
    lines.push(
      '',
      '### Missing/unreadable shards',
      '',
      `The following shard report(s) were missing or could not be parsed (likely crashed or timed out): **${missingShards.join(', ')}**`,
    );
  }

  if (failures.length > 0) {
    lines.push('', `### Failing tests (${failures.length})`, '');
    const displayed = failures.slice(0, MAX_DISPLAYED_FAILURES);
    for (const failure of displayed) {
      const location = failure.file ? ` (\`${failure.file}\`)` : '';
      const errorSnippet = formatErrorSnippet(failure.error);
      lines.push(`- **[shard ${failure.shard}]** ${failure.title}${location}`);
      if (errorSnippet) {
        lines.push(`  - \`${errorSnippet}\``);
      }
    }
    if (failures.length > MAX_DISPLAYED_FAILURES) {
      lines.push('', `...and ${failures.length - MAX_DISPLAYED_FAILURES} more`);
    }
  }

  return { title, body: lines.join('\n') };
}

async function githubRequest(url, { token, method = 'GET', body, fetchImpl, allowNotFound = false }) {
  const res = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (allowNotFound && res.status === 404) {
    return { status: 404, data: null };
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub API ${method} ${url} failed with ${res.status}: ${text}`);
  }

  return { status: res.status, data: await res.json() };
}

export async function reportE2eFailure({
  failures,
  missingShards,
  runUrl,
  sha,
  date,
  repo,
  token,
  fetchImpl = fetch,
}) {
  if (failures.length === 0 && missingShards.length === 0) {
    return { action: 'none', issueNumber: null };
  }

  const labelRes = await githubRequest(`${GITHUB_API_BASE}/repos/${repo}/labels/${ISSUE_LABEL}`, {
    token,
    fetchImpl,
    allowNotFound: true,
  });

  if (labelRes.status === 404) {
    await githubRequest(`${GITHUB_API_BASE}/repos/${repo}/labels`, {
      token,
      method: 'POST',
      body: {
        name: ISSUE_LABEL,
        color: 'b60205',
        description: 'Scheduled E2E test failure',
      },
      fetchImpl,
    });
  }

  const { title, body } = buildIssueContent({ failures, missingShards, runUrl, sha, date });

  const openRes = await githubRequest(
    `${GITHUB_API_BASE}/repos/${repo}/issues?state=open&labels=${ISSUE_LABEL}&per_page=10`,
    { token, fetchImpl },
  );

  const existing = (Array.isArray(openRes.data) ? openRes.data : []).find((issue) => !issue.pull_request);

  if (existing) {
    await githubRequest(`${GITHUB_API_BASE}/repos/${repo}/issues/${existing.number}/comments`, {
      token,
      method: 'POST',
      body: { body },
      fetchImpl,
    });
    return { action: 'commented', issueNumber: existing.number };
  }

  const createdRes = await githubRequest(`${GITHUB_API_BASE}/repos/${repo}/issues`, {
    token,
    method: 'POST',
    body: {
      title,
      body,
      labels: ['bug', ISSUE_LABEL],
    },
    fetchImpl,
  });

  return { action: 'created', issueNumber: createdRes.data.number };
}

function parseCliArgs(argv) {
  let resultsDir = null;
  let shards = null;

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--results-dir' && i + 1 < argv.length) {
      resultsDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--shards' && i + 1 < argv.length) {
      shards = Number.parseInt(argv[i + 1], 10);
      i += 1;
    }
  }

  if (!resultsDir || !Number.isInteger(shards) || shards < 1) {
    throw new Error('Usage: node scripts/report-e2e-failure.mjs --results-dir <dir> --shards <count>');
  }

  return { resultsDir, shards };
}

function readShardReports(resultsDir, shards) {
  const reportsByShard = new Map();
  for (let shard = 1; shard <= shards; shard += 1) {
    const filePath = path.join(resultsDir, `results-shard-${shard}.json`);
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      reportsByShard.set(shard, JSON.parse(raw));
    } catch {
      reportsByShard.set(shard, null);
    }
  }
  return reportsByShard;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { resultsDir, shards } = parseCliArgs(process.argv.slice(2));
  const reportsByShard = readShardReports(resultsDir, shards);
  const { failures, missingShards } = parsePlaywrightFailures(reportsByShard, shards);

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  const runId = process.env.GITHUB_RUN_ID;
  const serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const sha = process.env.GITHUB_SHA || 'unknown';
  const runUrl = `${serverUrl}/${repo}/actions/runs/${runId}`;
  const date = new Date().toISOString().slice(0, 10);

  const result = await reportE2eFailure({
    failures,
    missingShards,
    runUrl,
    sha,
    date,
    repo,
    token,
  });

  console.log(JSON.stringify(result));
}
