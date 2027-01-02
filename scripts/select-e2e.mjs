import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BASELINE_SPEC = 'e2e/golden-path.spec.ts';

const GROUPS_SPECS = [
  'e2e/add-people.spec.ts',
  'e2e/adding-people.spec.ts',
  'e2e/crew-awards.spec.ts',
  'e2e/entry-group-split.spec.ts',
  'e2e/entry-with-person.spec.ts',
  'e2e/expense-rollback.spec.ts',
  'e2e/group-archive-delete.spec.ts',
  'e2e/group-fund.spec.ts',
  'e2e/group-fx.spec.ts',
  'e2e/group-rename.spec.ts',
  'e2e/group-shares-changes.spec.ts',
  'e2e/group-shares-extras.spec.ts',
  'e2e/group-shares-guard.spec.ts',
  'e2e/group-shares-list.spec.ts',
  'e2e/join-group-link.spec.ts',
  'e2e/payment-share.spec.ts',
  'e2e/person-history.spec.ts',
  'e2e/quick-expense.spec.ts',
  'e2e/ratings.spec.ts',
  'e2e/request-share.spec.ts',
];

const ALLOCATION_SPECS = [
  'e2e/allocation.spec.ts',
  'e2e/saving-goal.spec.ts',
  'e2e/assets-holdings.spec.ts',
];

const CAPTURE_SPECS = [
  'e2e/android-capture.spec.ts',
  'e2e/import-menu.spec.ts',
  'e2e/inbox.spec.ts',
  'e2e/picture-import-privacy.spec.ts',
  'e2e/picture-import.spec.ts',
  'e2e/recurring.spec.ts',
  'e2e/spreadsheet-import.spec.ts',
];

export const FEATURE_SPECS = {
  'libs/web/loans/': ['e2e/loans.spec.ts'],
  'libs/shared/loans/': ['e2e/loans.spec.ts'],
  'libs/web/budgets/': ['e2e/budgets.spec.ts', 'e2e/budgets-discovery.spec.ts'],
  'libs/web/allocation/': ALLOCATION_SPECS,
  'libs/shared/allocation/': ALLOCATION_SPECS,
  'libs/web/groups/': GROUPS_SPECS,
  'libs/shared/groups/': GROUPS_SPECS,
  'libs/web/capture/': CAPTURE_SPECS,
  'libs/shared/capture/': CAPTURE_SPECS,
  'libs/web/reader/': CAPTURE_SPECS,
  'libs/web/events/': ['e2e/events.spec.ts'],
  'libs/web/reports/': [
    'e2e/activity-feed.spec.ts',
    'e2e/spending-book.spec.ts',
    'e2e/transactions.spec.ts',
  ],
};

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CI_E2E_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/e2e-scheduled.yml',
  'scripts/select-e2e.mjs',
]);

function normalizePath(value) {
  return value.replace(/\\/g, '/').trim().replace(/^\.\//, '');
}

function loadExistingSpecFiles() {
  const e2eDir = path.join(REPO_ROOT, 'e2e');
  if (!fs.existsSync(e2eDir)) return new Set();
  const entries = fs.readdirSync(e2eDir, { withFileTypes: true });
  return new Set(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.spec.ts'))
      .map((entry) => `e2e/${entry.name}`),
  );
}

function matchFeaturePrefix(file) {
  for (const [prefix, specs] of Object.entries(FEATURE_SPECS)) {
    if (file.startsWith(prefix)) return specs;
  }
  return null;
}

export function selectE2e({
  affectedProjects = [],
  changedFiles = [],
  maxAffectedSpecs = 12,
  existingSpecFiles,
} = {}) {
  const affected = new Set(affectedProjects.map((project) => project.trim()).filter(Boolean));
  const files = changedFiles.map(normalizePath).filter(Boolean);

  const hasWebOrApi = affected.has('@cc/web') || affected.has('@cc/api');
  const hasE2eOrPlaywright = files.some(
    (file) => file.startsWith('e2e/') || file === 'playwright.config.ts' || CI_E2E_FILES.has(file),
  );

  if (!hasWebOrApi && !hasE2eOrPlaywright) {
    return { mode: 'skip', specs: [], reason: 'no web/api/e2e impact' };
  }

  if (files.length === 0) {
    return { mode: 'full', specs: [], reason: 'no diff available' };
  }

  const selected = new Set([BASELINE_SPEC]);
  const existing = existingSpecFiles ?? loadExistingSpecFiles();

  for (const file of files) {
    if (/^docs\//.test(file) || /\.md$/.test(file)) {
      continue;
    }

    if (/^e2e\/[A-Za-z0-9._-]+\.spec\.ts$/.test(file)) {
      if (existing.has(file)) {
        selected.add(file);
      }
      continue;
    }

    const mappedSpecs = matchFeaturePrefix(file);
    if (mappedSpecs) {
      for (const spec of mappedSpecs) {
        selected.add(spec);
      }
      continue;
    }

    return { mode: 'full', specs: [], reason: `shared or unmapped file: ${file}` };
  }

  if (selected.size > maxAffectedSpecs) {
    return {
      mode: 'full',
      specs: [],
      reason: `${selected.size} affected specs exceeds threshold ${maxAffectedSpecs}`,
    };
  }

  return {
    mode: 'affected',
    specs: [...selected].sort(),
    reason: 'isolated feature/e2e changes',
  };
}

function parseList(raw, pattern) {
  if (!raw) return [];
  return raw
    .split(pattern)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  let affectedRaw = process.env.AFFECTED_PROJECTS ?? '';
  let changedRaw = process.env.CHANGED_FILES ?? '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--affected' && i + 1 < argv.length) {
      affectedRaw = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--affected=')) {
      affectedRaw = arg.slice('--affected='.length);
    } else if (arg === '--changed' && i + 1 < argv.length) {
      changedRaw = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--changed=')) {
      changedRaw = arg.slice('--changed='.length);
    }
  }

  return {
    affectedProjects: parseList(affectedRaw, /[,\r\n]+/),
    changedFiles: parseList(changedRaw, /[\r\n]+/),
  };
}

function main() {
  const { affectedProjects, changedFiles } = parseArgs(process.argv.slice(2));
  const result = selectE2e({ affectedProjects, changedFiles });

  if (process.env.GITHUB_OUTPUT) {
    const lines = [
      `e2e_mode=${result.mode}`,
      `e2e_specs=${result.specs.join(' ')}`,
      '',
    ].join('\n');
    fs.appendFileSync(process.env.GITHUB_OUTPUT, lines, 'utf8');
  }

  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
