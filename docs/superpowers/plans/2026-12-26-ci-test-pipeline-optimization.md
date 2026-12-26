# CI Test Pipeline Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut PR CI wall-clock time from ~20–33 minutes to ~4–6 minutes (well under the 15-minute target) with zero affected tests skipped, affected E2E as a required PR check, and 8×/day scheduled full E2E with deduplicated GitHub Issue creation on failure.

**Architecture:** Split `ci.yml` into a lightweight `plan` job that runs `nx-set-shas` and computes affected targets once, fanning out unit/integration tests and affected/sharded E2E across parallel GitHub Actions runners behind thin gate jobs that preserve the exact required status check names (`Typecheck and tests` and `End-to-end golden path`). Lift the Windows-only `maxWorkers: 2` cap on Linux CI, and add a dedicated `e2e-scheduled.yml` workflow running full 4-shard E2E every 3 hours with a tested Node script that opens or updates a single `e2e-failure` GitHub Issue on failure.

**Tech Stack:** GitHub Actions, Nx (`nx show projects --affected`, `nx affected`, `nx run-many`), Vitest 4 (`--shard`), Playwright 1.64 (`--shard`, JSON reporter), Node 24 (`node:test`, built-in `fetch`), `nrwl/nx-set-shas@v4`.

**Spec:** `docs/superpowers/specs/2026-12-26-ci-test-pipeline-optimization-design.md`

## Global Constraints

- PR CI wall-clock time must be under 15 minutes (target: 4–6 minutes).
- Zero affected unit/integration tests may be skipped on any PR.
- Worst-case concurrent jobs per PR must stay well under GitHub's 20-job limit (design max: 12).
- Required status check names must remain verbatim: `Typecheck and tests` and `End-to-end golden path`.
- `ci.yml` must continue running on both `pull_request` and `push` to `main` (for `nrwl/nx-set-shas@v4` base tracking).
- All 14 `libs/web/*/vitest.config.ts` files must keep `maxWorkers: 2` when `process.platform === 'win32'`.
- Do not change `jsdom` or `@cc/api` Miniflare internals.
- Do not auto-close open `e2e-failure` issues when a later scheduled run passes.

## Review Focus

- **Deleted `e2e/*.spec.ts` files in `git diff`:** If a PR deletes an E2E spec, `select-e2e.mjs` must not pass a nonexistent path to `playwright test` (which crashes Playwright before running anything); it must omit deleted specs and still run `e2e/golden-path.spec.ts` (pinned in Task 2).
- **Empty `changedFiles` when `@cc/web` or `@cc/api` is affected (e.g., `workflow_dispatch` or fallback SHA):** `select-e2e.mjs` must fail-safe to `full`, never `affected` with only `golden-path.spec.ts` (pinned in Task 2).
- **Windows path separators (`\`) or leading `./` in `changedFiles`:** `select-e2e.mjs` must normalize paths before matching prefixes so local tests on Windows and CI on Linux behave identically (pinned in Task 2).
- **Scheduled E2E shard crash before writing JSON report (timeout / OOM / `wrangler dev` startup failure):** `report-e2e-failure.mjs` must detect missing expected shard reports (`expectedShards: 4`) and still open/update the `e2e-failure` issue naming the crashed shard(s), rather than seeing 0 parsed failures and staying silent (pinned in Task 3).
- **Gate job bypass when `plan` fails or is cancelled:** Both gate jobs (`Typecheck and tests` and `End-to-end golden path`) use `if: always()`; they must explicitly fail unless `needs.plan.result == 'success'` and every downstream job is `success` or `skipped` (pinned in Task 4).

---

### File Structure

- Modify: `libs/web/{allocation,budgets,capture,data-access,events,groups,i18n,loans,platform,reports,screens,shared,ui,util}/vitest.config.ts` — lift `maxWorkers: 2` on non-Windows (`process.platform === 'win32' ? 2 : undefined`).
- Create: `scripts/select-e2e.mjs` — deterministic, fail-safe E2E router (`skip` | `affected` | `full`) with CLI entrypoint for GitHub Actions `GITHUB_OUTPUT`.
- Create: `scripts/select-e2e.test.mjs` — `node:test` suite verifying routing rules, edge cases, and that every mapped spec exists on disk.
- Create: `scripts/report-e2e-failure.mjs` — Playwright JSON report parser + deduplicated GitHub Issue creator/commenter for scheduled E2E.
- Create: `scripts/report-e2e-failure.test.mjs` — `node:test` suite verifying failure extraction, crashed-shard detection, and issue deduplication via mocked `fetch`.
- Modify: `.github/workflows/ci.yml` — `plan` job + parallel sharded unit/integration jobs + affected/sharded E2E jobs + preserved gate jobs.
- Create: `.github/workflows/e2e-scheduled.yml` — 8×/day (`0 */3 * * *`) 4-shard full E2E workflow + `report` job invoking `scripts/report-e2e-failure.mjs`.

---

### Task 1: Lift `maxWorkers: 2` on Linux CI across all 14 web Vitest configs

**Files:**
- Modify:
  - `libs/web/allocation/vitest.config.ts`
  - `libs/web/budgets/vitest.config.ts`
  - `libs/web/capture/vitest.config.ts`
  - `libs/web/data-access/vitest.config.ts`
  - `libs/web/events/vitest.config.ts`
  - `libs/web/groups/vitest.config.ts`
  - `libs/web/i18n/vitest.config.ts`
  - `libs/web/loans/vitest.config.ts`
  - `libs/web/platform/vitest.config.ts`
  - `libs/web/reports/vitest.config.ts`
  - `libs/web/screens/vitest.config.ts`
  - `libs/web/shared/vitest.config.ts`
  - `libs/web/ui/vitest.config.ts`
  - `libs/web/util/vitest.config.ts`

**Interfaces:**
- Consumes: none.
- Produces: Vitest configs that keep `maxWorkers: 2` on `win32` and leave `maxWorkers` unset (`undefined`) on Linux/macOS.

- [ ] **Step 1: Update `maxWorkers` in all 14 `libs/web/*/vitest.config.ts` files**

Replace `maxWorkers: 2,` with:
```ts
maxWorkers: process.platform === 'win32' ? 2 : undefined,
```
Keep the existing Windows Node 24 explanatory comment intact above it.

- [ ] **Step 2: Verify every web Vitest config was updated and no hardcoded `maxWorkers: 2` remains**

Run: `Get-ChildItem -Path libs/web -Recurse -Filter "vitest.config.ts" | Select-String -Pattern "maxWorkers"` (PowerShell) or `grep -rn "maxWorkers" libs/web/` (Linux)
Expected: All 14 files show `maxWorkers: process.platform === 'win32' ? 2 : undefined,`.

- [ ] **Step 3: Run a fast web test suite to verify config syntax and execution**

Run: `npx nx run @cc/web-util:test`
Expected: PASS (exit code 0).

- [ ] **Step 4: Commit**

```bash
git add libs/web/*/vitest.config.ts
git commit -m "chore(ci): lift maxWorkers cap on non-Windows in web vitest configs"
```

---

### Task 2: Build and test the affected E2E router (`scripts/select-e2e.mjs`)

**Files:**
- Create: `scripts/select-e2e.mjs`
- Test: `scripts/select-e2e.test.mjs`

**Interfaces:**
- Consumes: none (standalone ESM script using only Node built-ins `node:fs`, `node:path`).
- Produces:
  - Named exports from `scripts/select-e2e.mjs`:
    - `FEATURE_SPECS`: `Record<string, string[]>` mapping workspace directory prefixes (`libs/web/loans/`, `libs/shared/loans/`, `libs/web/budgets/`, `libs/web/allocation/`, `libs/shared/allocation/`, `libs/web/groups/`, `libs/shared/groups/`, `libs/web/capture/`, `libs/shared/capture/`, `libs/web/events/`, `libs/web/reports/`) to `e2e/*.spec.ts` paths.
    - `BASELINE_SPEC = 'e2e/golden-path.spec.ts'`.
    - `selectE2e({ affectedProjects, changedFiles, maxAffectedSpecs = 12, existingSpecFiles }) -> { mode: 'skip' | 'affected' | 'full', specs: string[], reason: string }`.
  - CLI entrypoint (`node scripts/select-e2e.mjs`): reads `AFFECTED_PROJECTS` (comma/newline-separated) and `CHANGED_FILES` (newline-separated) from env (or `--affected` / `--changed` flags), writes `e2e_mode` and `e2e_specs` (space-separated) to `GITHUB_OUTPUT` if set, and prints JSON summary to stdout.

- [ ] **Step 1: Write the failing test suite in `scripts/select-e2e.test.mjs`**

Use `node:test` and `node:assert/strict` (matching `scripts/tunnel.test.mjs`). Include tests for:
1. `skips when neither @cc/web nor @cc/api is affected and no e2e files changed` (docs-only `README.md`, `@cc/zalo`-only `apps/zalo/src/main.tsx` → `mode === 'skip'`, `specs` empty).
2. `runs affected specs plus golden-path for isolated feature package` (`affectedProjects: ['@cc/web-loans', '@cc/web-screens', '@cc/web']`, `changedFiles: ['libs/web/loans/src/screens/LoanScreen.tsx']` → `mode === 'affected'`, `specs` equals `['e2e/golden-path.spec.ts', 'e2e/loans.spec.ts']`).
3. `ignores non-runtime docs alongside isolated feature changes` (`changedFiles: ['libs/web/budgets/src/foo.tsx', 'docs/manual-testing/budgets.md']` → `mode === 'affected'`, `specs` includes `e2e/budgets.spec.ts`, `e2e/budgets-discovery.spec.ts`, `e2e/golden-path.spec.ts`).
4. `runs directly modified e2e spec plus golden-path, omitting deleted specs` (`existingSpecFiles: new Set(['e2e/golden-path.spec.ts', 'e2e/wallets.spec.ts'])`, `changedFiles: ['e2e/wallets.spec.ts', 'e2e/deleted.spec.ts']` → `mode === 'affected'`, `specs` equals `['e2e/golden-path.spec.ts', 'e2e/wallets.spec.ts']`).
5. `falls back to full for shared, API, screens, root config, CI, or shared e2e helper changes` (check each individually: `apps/api/src/index.ts`, `libs/shared/core/src/a.ts`, `libs/web/ui/src/Button.tsx`, `libs/web/screens/src/App.tsx`, `package.json`, `.github/workflows/ci.yml`, `scripts/select-e2e.mjs`, `e2e/group-shares-helpers.ts`, `playwright.config.ts` → all produce `mode === 'full'`).
6. `upgrades to full when selected specs exceed maxAffectedSpecs (12)` (`changedFiles: ['libs/web/groups/src/foo.tsx']` → `mode === 'full'`).
7. `falls back to full when changedFiles is empty but @cc/web or @cc/api is affected` (`affectedProjects: ['@cc/web']`, `changedFiles: []` → `mode === 'full'`).
8. `normalizes Windows backslashes and leading ./ in changedFiles` (`changedFiles: ['.\\libs\\web\\events\\src\\EventScreen.tsx']` → `mode === 'affected'`, `specs` equals `['e2e/events.spec.ts', 'e2e/golden-path.spec.ts']`).
9. `every spec in FEATURE_SPECS and BASELINE_SPEC exists on disk under e2e/`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scripts/select-e2e.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `./select-e2e.mjs`.

- [ ] **Step 3: Implement `scripts/select-e2e.mjs`**

Lock in the exact `FEATURE_SPECS` mapping:
- `libs/web/loans/`, `libs/shared/loans/` → `['e2e/loans.spec.ts']`
- `libs/web/budgets/` → `['e2e/budgets.spec.ts', 'e2e/budgets-discovery.spec.ts']`
- `libs/web/allocation/`, `libs/shared/allocation/` → `['e2e/allocation.spec.ts', 'e2e/saving-goal.spec.ts', 'e2e/assets-holdings.spec.ts']`
- `libs/web/groups/`, `libs/shared/groups/` → `['e2e/add-people.spec.ts', 'e2e/adding-people.spec.ts', 'e2e/crew-awards.spec.ts', 'e2e/entry-group-split.spec.ts', 'e2e/entry-with-person.spec.ts', 'e2e/expense-rollback.spec.ts', 'e2e/group-archive-delete.spec.ts', 'e2e/group-fund.spec.ts', 'e2e/group-fx.spec.ts', 'e2e/group-rename.spec.ts', 'e2e/group-shares-changes.spec.ts', 'e2e/group-shares-extras.spec.ts', 'e2e/group-shares-guard.spec.ts', 'e2e/group-shares-list.spec.ts', 'e2e/join-group-link.spec.ts', 'e2e/payment-share.spec.ts', 'e2e/person-history.spec.ts', 'e2e/quick-expense.spec.ts', 'e2e/ratings.spec.ts', 'e2e/request-share.spec.ts']`
- `libs/web/capture/`, `libs/shared/capture/` → `['e2e/android-capture.spec.ts', 'e2e/inbox.spec.ts', 'e2e/spreadsheet-import.spec.ts']`
- `libs/web/events/` → `['e2e/events.spec.ts']`
- `libs/web/reports/` → `['e2e/activity-feed.spec.ts', 'e2e/spending-book.spec.ts', 'e2e/transactions.spec.ts']`

Implement `selectE2e`:
1. Normalize every path in `changedFiles` (`replace(/\\/g, '/').replace(/^\.\//, '')`), drop blanks.
2. Check `skip`: if neither `@cc/web` nor `@cc/api` is in `affectedProjects` AND no changed file starts with `e2e/` or equals `playwright.config.ts` → return `{ mode: 'skip', specs: [], reason: 'no web/api/e2e impact' }`.
3. If `changedFiles.length === 0` → return `{ mode: 'full', specs: [], reason: 'no diff available' }`.
4. Build `selected = new Set([BASELINE_SPEC])`. Resolve `existingSpecFiles` (defaulting to reading `e2e/*.spec.ts` from disk relative to repo root).
5. For each changed file:
   - If matches `^docs/` or `\.md$` → continue.
   - If matches `^e2e/[^/]+\.spec\.ts$` → add to `selected` only if present in `existingSpecFiles`; continue.
   - If starts with a key in `FEATURE_SPECS` → add all mapped specs; continue.
   - Otherwise → return `{ mode: 'full', specs: [], reason: \`shared or unmapped file: \${file}\` }`.
6. If `selected.size > maxAffectedSpecs` → return `{ mode: 'full', specs: [], reason: \`\${selected.size} affected specs exceeds threshold \${maxAffectedSpecs}\` }`.
7. Return `{ mode: 'affected', specs: [...selected].sort(), reason: 'isolated feature/e2e changes' }`.

Guard the CLI entrypoint with `import.meta.url === pathToFileURL(process.argv[1]).href` so importing in tests never executes CLI I/O.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test scripts/select-e2e.test.mjs`
Expected: PASS (all 9 tests green).

- [ ] **Step 5: Commit**

```bash
git add scripts/select-e2e.mjs scripts/select-e2e.test.mjs
git commit -m "feat(ci): add fail-safe affected E2E router script with tests"
```

---

### Task 3: Build and test the scheduled E2E failure reporter (`scripts/report-e2e-failure.mjs`)

**Files:**
- Create: `scripts/report-e2e-failure.mjs`
- Test: `scripts/report-e2e-failure.test.mjs`

**Interfaces:**
- Consumes: Playwright JSON reporter output files (`results-shard-*.json`) produced by Task 5.
- Produces:
  - Named exports from `scripts/report-e2e-failure.mjs`:
    - `ISSUE_LABEL = 'e2e-failure'`
    - `parsePlaywrightFailures(reportsByShard: Map<number, object | null>, expectedShards: number) -> { failures: Array<{ shard: number, file: string, title: string, error: string }>, missingShards: number[] }`
    - `buildIssueContent({ failures, missingShards, runUrl, sha, date }) -> { title: string, body: string }`
    - `reportE2eFailure({ failures, missingShards, runUrl, sha, date, repo, token, fetchImpl = fetch }) -> Promise<{ action: 'none' | 'created' | 'commented', issueNumber: number | null }>`
  - CLI entrypoint (`node scripts/report-e2e-failure.mjs --results-dir <dir> --shards 4`): reads `results-shard-1.json`..`results-shard-N.json`, reads `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_SERVER_URL`, `GITHUB_SHA`, and runs `reportE2eFailure`.

- [ ] **Step 1: Write the failing test suite in `scripts/report-e2e-failure.test.mjs`**

Use `node:test` and `node:assert/strict`. Include tests for:
1. `parsePlaywrightFailures extracts nested suite failures and ignores passing/flaky specs` (builds a realistic Playwright JSON object with nested `suites` → `specs` → `tests` → `results` where one test has `status: 'unexpected'` and one has `status: 'expected'` / `'flaky'`).
2. `parsePlaywrightFailures flags missing or malformed shard reports in missingShards` (`reportsByShard` missing shard 3 out of 4 → `missingShards` equals `[3]`).
3. `reportE2eFailure is a no-op when there are zero failures and zero missingShards` (verifies `fetchImpl` is never called and returns `{ action: 'none', issueNumber: null }`).
4. `reportE2eFailure creates e2e-failure label if missing and opens a new issue when none is open` (mock `fetchImpl` returns 404 on label GET, 201 on label POST, `[]` on open issues GET, `{ number: 301 }` on issue POST; asserts POST body has `labels: ['bug', 'e2e-failure']`, title `Scheduled E2E failure (2026-12-26)`, failing test names, commit SHA, and run URL).
5. `reportE2eFailure comments on existing open e2e-failure issue instead of creating a duplicate` (mock `fetchImpl` returns `[{ number: 301 }]` on open issues GET; asserts POST goes to `/issues/301/comments` and NOT `/issues`, returning `{ action: 'commented', issueNumber: 301 }`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test scripts/report-e2e-failure.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `./report-e2e-failure.mjs`.

- [ ] **Step 3: Implement `scripts/report-e2e-failure.mjs`**

Implement `parsePlaywrightFailures` (recursively walk `suites`, collect any `spec` whose `tests` contain a test with `status === 'unexpected'` or `results.at(-1)?.status === 'failed' | 'timedOut'`), `buildIssueContent` (cap displayed failure list at 50 items with a "...and N more" note if larger; list `missingShards` prominently if any), and `reportE2eFailure` using GitHub REST API v3 (`https://api.github.com/repos/${repo}/...` with `Authorization: Bearer ${token}` and `Accept: application/vnd.github+json`). Never close an existing issue. Guard CLI entrypoint with `import.meta.url === pathToFileURL(process.argv[1]).href`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test scripts/report-e2e-failure.test.mjs`
Expected: PASS (all 5 tests green).

- [ ] **Step 5: Commit**

```bash
git add scripts/report-e2e-failure.mjs scripts/report-e2e-failure.test.mjs
git commit -m "feat(ci): add scheduled E2E failure reporter with issue deduplication"
```

---

### Task 4: Refactor `.github/workflows/ci.yml` into parallel sharded pipeline

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `scripts/select-e2e.mjs` (Task 2), `scripts/select-e2e.test.mjs` (Task 2), `scripts/report-e2e-failure.test.mjs` (Task 3), Linux `maxWorkers` configs (Task 1).
- Produces: GitHub Actions workflow preserving exact status check names `Typecheck and tests` and `End-to-end golden path`.

- [ ] **Step 1: Rewrite `.github/workflows/ci.yml`**

*(Verified: `apps/api` with `@cloudflare/vitest-plugin` natively supports `npx vitest run --shard=i/3`.)*

Implement the exact job DAG from the spec:
1. **`plan`** (`runs-on: ubuntu-latest`):
   - `actions/checkout@v7` (`fetch-depth: 0`), `actions/setup-node@v7` (`node-version: 24`, `cache: npm`), `npm ci`.
   - `nrwl/nx-set-shas@v4`.
   - Run `node --test scripts/select-e2e.test.mjs scripts/report-e2e-failure.test.mjs` so CI always validates the pipeline scripts.
   - Query Nx:
     - `affected_all=$(npx nx show projects --affected)`
     - Check whether any affected project has `lint`, `typecheck`, or `build` target → `run_lint_typecheck_build`
     - `affected_test=$(npx nx show projects --affected --with-target=test)` → split into `run_api`, `run_web_screens`, `run_web_groups`, and `other_test_projects` (comma-separated, excluding those 3).
   - Compute `changed_files=$(git diff --name-only "$NX_BASE" "$NX_HEAD" || true)` and run `node scripts/select-e2e.mjs` with `AFFECTED_PROJECTS` and `CHANGED_FILES` to write `e2e_mode` and `e2e_specs` to `$GITHUB_OUTPUT`.
   - Export `nx_base`, `nx_head`, `run_lint_typecheck_build`, `run_api`, `run_web_screens`, `run_web_groups`, `other_test_projects`, `e2e_mode`, `e2e_specs`.
2. **`lint-typecheck-build`** (`needs: plan`, `if: needs.plan.outputs.run_lint_typecheck_build == 'true'`):
   - `VITE_API_ORIGIN: https://example.invalid`, `actions/checkout@v7` (`fetch-depth: 0`), `setup-node`, `npm ci`.
   - `npx nx affected -t lint typecheck build --base=${{ needs.plan.outputs.nx_base }} --head=${{ needs.plan.outputs.nx_head }}`.
3. **`test-api`** (`needs: plan`, `if: needs.plan.outputs.run_api == 'true'`, `strategy: { fail-fast: false, matrix: { shard: [1, 2, 3] } }`):
   - Runs `npx vitest run --shard=${{ matrix.shard }}/3` in `apps/api`.
4. **`test-web-screens`** (`needs: plan`, `if: needs.plan.outputs.run_web_screens == 'true'`, `strategy: { fail-fast: false, matrix: { shard: [1, 2] } }`):
   - Runs `npx vitest run --shard=${{ matrix.shard }}/2` in `libs/web/screens`.
5. **`test-web-groups`** (`needs: plan`, `if: needs.plan.outputs.run_web_groups == 'true'`):
   - Runs `npx nx run @cc/web-groups:test`.
6. **`test-other`** (`needs: plan`, `if: needs.plan.outputs.other_test_projects != ''`):
   - Runs `npx nx run-many -t test --projects=${{ needs.plan.outputs.other_test_projects }} --parallel=3`.
7. **`check`** (`name: Typecheck and tests`, `needs: [plan, lint-typecheck-build, test-api, test-web-screens, test-web-groups, test-other]`, `if: always()`):
   - Shell check: fail unless `needs.plan.result == 'success'` and every other job's result is `success` or `skipped`.
8. **`e2e-affected`** (`needs: plan`, `if: needs.plan.outputs.e2e_mode == 'affected'`):
   - Builds `@cc/web` (`npm run build -w @cc/web`) and runs `npx playwright test ${{ needs.plan.outputs.e2e_specs }}`.
   - Uploads `test-results/` as `playwright-traces-affected` on `failure()`.
9. **`e2e-full`** (`needs: plan`, `if: needs.plan.outputs.e2e_mode == 'full'`, `strategy: { fail-fast: false, matrix: { shard: [1, 2, 3, 4] } }`):
   - Builds `@cc/web` and runs `npx playwright test --shard=${{ matrix.shard }}/4`.
   - Uploads `test-results/` as `playwright-traces-shard-${{ matrix.shard }}` on `failure()`.
10. **`e2e`** (`name: End-to-end golden path`, `needs: [plan, e2e-affected, e2e-full]`, `if: always()`):
    - Shell check: fail unless `needs.plan.result == 'success'` and both `e2e-affected` and `e2e-full` are `success` or `skipped`.

- [ ] **Step 2: Validate YAML syntax and test the `plan` discovery commands locally**

Run:
```bash
node -e "const fs = require('fs'); const y = fs.readFileSync('.github/workflows/ci.yml', 'utf8'); console.log('lines:', y.split('\n').length);"
npx nx show projects --affected --base=main --head=HEAD --with-target=test
```
Expected: Valid workflow file with both required check names (`name: Typecheck and tests` and `name: End-to-end golden path`), and `nx show projects` outputs cleanly without errors.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "feat(ci): parallelize affected unit tests and route/shard PR E2E"
```

---

### Task 5: Add 8×/day scheduled full E2E workflow (`.github/workflows/e2e-scheduled.yml`)

**Files:**
- Create: `.github/workflows/e2e-scheduled.yml`

**Interfaces:**
- Consumes: `scripts/report-e2e-failure.mjs` (Task 3).
- Produces: Scheduled GitHub Actions workflow running every 3 hours UTC (`0 */3 * * *`) + manual `workflow_dispatch`, creating/updating an `e2e-failure` GitHub Issue on any failure.

- [ ] **Step 1: Create `.github/workflows/e2e-scheduled.yml`**

Configure:
- `name: Scheduled full E2E`
- `on`: `schedule: [{ cron: '0 */3 * * *' }]` and `workflow_dispatch:`
- `concurrency`: `group: e2e-scheduled`, `cancel-in-progress: false`
- `permissions`: `contents: read`, `actions: read`
- `env`: `WRANGLER_SEND_METRICS: 'false'`
- Job `e2e` (`runs-on: ubuntu-latest`, `strategy: { fail-fast: false, matrix: { shard: [1, 2, 3, 4] } }`):
  - `actions/checkout@v7`, `actions/setup-node@v7` (`node-version: 24`, `cache: npm`), `npm ci`.
  - `npm run build -w @cc/web`.
  - Run `npx playwright test --shard=${{ matrix.shard }}/4 --reporter=list,json` with `PLAYWRIGHT_JSON_OUTPUT_NAME: test-results/results-shard-${{ matrix.shard }}.json`.
  - `actions/upload-artifact@v7` (`if: always()`, `name: e2e-results-shard-${{ matrix.shard }}`, `path: test-results/results-shard-${{ matrix.shard }}.json`, `if-no-files-found: ignore`, `retention-days: 7`).
  - `actions/upload-artifact@v7` (`if: failure()`, `name: playwright-traces-shard-${{ matrix.shard }}`, `path: test-results/`, `retention-days: 7`).
- Job `report` (`needs: [e2e]`, `if: always()`, `runs-on: ubuntu-latest`, `permissions: { contents: read, issues: write, actions: read }`):
  - Only runs reporting steps if `needs.e2e.result != 'success'`:
    - `actions/checkout@v7`
    - `actions/download-artifact@v7` (`pattern: e2e-results-shard-*`, `path: e2e-results`, `merge-multiple: true`)
    - `node scripts/report-e2e-failure.mjs --results-dir e2e-results --shards 4` with `GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_SERVER_URL`, `GITHUB_SHA`.

- [ ] **Step 2: Run full script test suite and verify workflow files**

Run:
```bash
node --test scripts/select-e2e.test.mjs scripts/report-e2e-failure.test.mjs
```
Expected: PASS (all tests green).

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/e2e-scheduled.yml
git commit -m "feat(ci): add 8x/day scheduled full E2E workflow with auto-issue reporting"
```
