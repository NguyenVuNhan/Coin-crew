# CI Test Pipeline Optimization Design

**Date:** 2026-12-26
**Status:** Approved

## Why

Recent PRs (#228, #229) burn ~33 minutes of CI compute per run (~20 min for `Typecheck and tests` + ~13 min for `End-to-end golden path`), and another ~28 minutes again on merge to `main`—roughly an hour of CI time per PR.

Profiling the recent GitHub Actions logs shows why:

1. **Sequential unit/integration tests on one runner:** `npx nx affected -t test --parallel=1` runs every affected package one by one. Even though `nx affected` is already enabled and working, three large suites dominate:
   - `@cc/api` (325 test files): **5–7 min**
   - `@cc/web-screens` (233 test files): **5m 24s**
   - `@cc/web-groups` (163 test files): **2m 44s**
2. **Windows-only worker cap applied on Linux CI:** All 14 `libs/web/*/vitest.config.ts` files hardcode `maxWorkers: 2` to avoid a Windows Node 24 native crash, throttling Linux CI runners too.
3. **Unsharded, always-full E2E:** `npm run e2e` runs all 155 Playwright tests across 45 spec files serially (`workers: 1`) on one runner (**11+ min**) on every PR and every push to `main`, regardless of what changed.

Because this is a **public GitHub repository**, GitHub Actions provides free unlimited minutes and up to 20 concurrent `ubuntu-latest` runners.

## Goals, Non-Goals, and Anti-Goals

### Goals
- **PR CI wall-clock time under 15 minutes** (target: **4–6 minutes**, even on `@cc/core` changes that affect all 21 test projects).
- **Zero affected unit/integration tests skipped** on any PR.
- **Affected E2E as a required PR check**, failing fast on feature regressions without running the full 155-test suite on isolated feature changes.
- **Full E2E running 8 times per day** against `main`, automatically creating a GitHub Issue whenever any E2E test fails.
- **Preserve required status check names** (`Typecheck and tests` and `End-to-end golden path`) so branch protection / merge checks keep working without reconfiguration.

### Non-Goals
- Changing test runtime internals (`jsdom` → `happy-dom`, rewriting Miniflare/D1 test setup, or refactoring test files).
- Removing the `maxWorkers: 2` workaround on Windows (local Windows stability stays protected).
- Adopting paid CI services (e.g., Nx Cloud).

### Anti-Goals (Failure Conditions)
- **Letting regressions escape** because an affected unit, integration, or E2E test was mistakenly skipped.
- **Issue spam** from the 8×/day scheduled E2E workflow (e.g., opening 8 identical tickets if `main` stays broken overnight).
- **Breaking local workflows** (`npm test`, `npm run e2e`, `npm run lint`, `npm run typecheck`).

## Constraints

- **Concurrency budget:** GitHub Actions public repo limit is 20 concurrent jobs. A worst-case PR (touching `@cc/core`) must stay well under this limit (this design uses at most **12 concurrent jobs** on a worst-case PR: 1 lint/typecheck/build + 3 API shards + 2 web-screens shards + 1 web-groups + 1 other tests + 4 E2E shards).
- **Required check names:** Final gate jobs must be named `Typecheck and tests` and `End-to-end golden path`.
- **`nx-set-shas` base tracking:** `nrwl/nx-set-shas@v4` relies on CI runs on `push` to `main` to track the last successful commit. `ci.yml` continues to run on both `pull_request` and `push` to `main`.
- **E2E isolation:** Playwright runs with `workers: 1` per runner against a fresh local `wrangler dev` + D1 instance (`e2e/reset-state.mjs`). Each E2E test signs in with its own `e2e-*` user, so sharding across separate CI runners (`playwright test --shard=i/4`) has zero shared-state conflict.
- **Windows Node 24 stability:** `libs/web/*/vitest.config.ts` must keep `maxWorkers: 2` when `process.platform === 'win32'`.

## Design

### 1. Affected Discovery (`plan` job in `ci.yml`)

A lightweight setup job runs once at the start of `ci.yml` (~1.5 min including `npm ci`, or faster with npm cache):

1. Checks out with `fetch-depth: 0` and runs `nrwl/nx-set-shas@v4` to determine `NX_BASE` and `NX_HEAD`.
2. Queries Nx for affected projects:
   - Affected projects with `lint`, `typecheck`, or `build` targets → boolean `run_lint_typecheck_build`.
   - Affected projects with `test` target → split into:
     - `run_api` (boolean: `@cc/api` in affected)
     - `run_web_screens` (boolean: `@cc/web-screens` in affected)
     - `run_web_groups` (boolean: `@cc/web-groups` in affected)
     - `other_test_projects` (comma-separated list of all remaining affected test projects)
3. Runs `scripts/select-e2e.mjs` with the affected project list and changed file list (`git diff --name-only $NX_BASE $NX_HEAD`) to output:
   - `e2e_mode`: `skip` | `affected` | `full`
   - `e2e_specs`: space-separated list of `e2e/*.spec.ts` paths (when `e2e_mode == 'affected'`).
4. Exports `nx_base` and `nx_head` as job outputs so downstream jobs don't need to re-run `nx-set-shas`.

### 2. Parallel Unit & Integration Tests (`ci.yml`)

All downstream jobs depend on `plan` and run in parallel:

- **`lint-typecheck-build`** (if `run_lint_typecheck_build == 'true'`):
  - Runs `npx nx affected -t lint typecheck build --base=$NX_BASE --head=$NX_HEAD` (~1 min).
- **`test-api`** (if `run_api == 'true'`):
  - Matrix of **3 shards** (`1/3`, `2/3`, `3/3`), running `@cc/api` tests in parallel (~2–2.5 min per shard).
  - *Builder note:* Verify `@cloudflare/vitest-plugin` works cleanly with Vitest's native `--shard=i/3`. If the plugin has any issue with `--shard`, pass an explicit deterministic 1/3 slice of `test/**/*.test.ts` files to `vitest run` instead.
- **`test-web-screens`** (if `run_web_screens == 'true'`):
  - Matrix of **2 shards** (`1/2`, `2/2`), running `vitest run --shard=i/2` in `libs/web/screens` (~1.5–2 min per shard with Linux workers lifted).
- **`test-web-groups`** (if `run_web_groups == 'true'`):
  - Single job running `@cc/web-groups:test` (~1.5 min with Linux workers lifted).
- **`test-other`** (if `other_test_projects != ''`):
  - Single job running `npx nx run-many -t test --projects=$OTHER_PROJECTS --parallel=3` (~1–1.5 min).
- **Gate job: `Typecheck and tests`** (`needs: [plan, lint-typecheck-build, test-api, test-web-screens, test-web-groups, test-other]`, `if: always()`):
  - Succeeds if `plan` succeeded and every other needed job is either `success` or `skipped`. Fails if any job failed or was cancelled.

### 3. Lift `maxWorkers: 2` on Linux CI (Design Call)

In all 14 `libs/web/*/vitest.config.ts` files, replace:
```ts
maxWorkers: 2,
```
with:
```ts
maxWorkers: process.platform === 'win32' ? 2 : undefined,
```
This keeps Windows local runs safe from the Node 24 crash while letting Linux CI runners use all available vCPUs. *(Our call: leave `jsdom` and `@cc/api` Miniflare configs unchanged to avoid subtle test-behavior drift.)*

### 4. Affected E2E Routing & Sharding (`ci.yml` + `scripts/select-e2e.mjs`)

`scripts/select-e2e.mjs` uses **both** Nx's transitive affected graph (for `skip`) and the **directly modified file paths** from `git diff --name-only $NX_BASE $NX_HEAD` (for `affected` vs `full`). Using directly modified paths for Step 2 is essential because `@cc/web-screens`, `@cc/web`, and `@cc/api` transitively depend on the feature libraries—checking Nx's transitive graph for them would force `full` on every feature change.

Routing is fail-safe—**whenever in doubt, it falls back to `full`**:

1. **`skip` (via Nx transitive affected graph):** Neither `@cc/web` nor `@cc/api` is in Nx's affected graph AND no files under `e2e/` or `playwright.config.ts` changed (e.g., docs-only, `@cc/zalo`-only, or `@cc/zalo-relay`-only PRs).
2. **`affected` vs `full` (via directly modified file paths):** Classify every changed file from `git diff`:
   - **Isolated feature packages** → add their mapped `e2e/*.spec.ts` files:
     `libs/web/loans/**`, `libs/shared/loans/**`, `libs/web/budgets/**`, `libs/web/allocation/**`, `libs/shared/allocation/**`, `libs/web/groups/**`, `libs/shared/groups/**`, `libs/web/capture/**`, `libs/shared/capture/**`, `libs/web/events/**`, `libs/web/reports/**`.
   - **Individual E2E spec files** (`e2e/*.spec.ts`) → add that spec file directly.
   - **Non-runtime docs** (`docs/**`, `*.md`) → ignored when classifying `affected` vs `full` (if *only* docs changed, Step 1 already returned `skip`).
   - **Everything else forces `full`** (sharded across 4 parallel runners, ~3.5 min wall-clock): any directly modified file in `apps/api/**`, `apps/web/**`, `libs/shared/core/**`, `libs/api/**`, `libs/web/{ui,shared,data-access,platform,i18n,util,screens}/**`, shared E2E infrastructure (`playwright.config.ts`, `e2e/reset-state.mjs`, `e2e/group-shares-helpers.ts`, or other non-`.spec.ts` files in `e2e/`), root configs (`package.json`, `package-lock.json`, `tsconfig.base.json`, `nx.json`), or CI routing files (`.github/workflows/ci.yml`, `scripts/select-e2e.mjs`).
3. **When every changed file is in isolated feature packages, individual `e2e/*.spec.ts` files, or non-runtime docs → `affected` (single runner, ~1–3 min):**
   - Runs the union of mapped specs + directly modified specs + `e2e/golden-path.spec.ts` as a baseline smoke test.
   - If the selected set exceeds 12 spec files, upgrades to `full` (4 shards) so a single runner never bottlenecks.

*Note on `@cc/web` build in E2E:* `npm run build -w @cc/web` takes ~4 seconds in CI, so each E2E runner builds `@cc/web` locally rather than uploading/downloading build artifacts.

**Safety guard:** Add a Vitest unit test for `scripts/select-e2e.mjs` that verifies:
- Every mapped spec path actually exists on disk under `e2e/`.
- Shared/core/API changes always resolve to `full`.
- Docs-only / `@cc/zalo`-only changes resolve to `skip`.
- Feature-only changes resolve to `affected` and always include `e2e/golden-path.spec.ts`.

**E2E jobs in `ci.yml`:**
- **`e2e-affected`** (if `e2e_mode == 'affected'`): builds `@cc/web` and runs `npx playwright test <e2e_specs>`. Uploads `playwright-traces` on failure.
- **`e2e-full`** (if `e2e_mode == 'full'`): matrix of **4 shards** (`1/4` .. `4/4`), builds `@cc/web` and runs `npx playwright test --shard=i/4`. Uploads `playwright-traces-shard-i` on failure.
- **Gate job: `End-to-end golden path`** (`needs: [plan, e2e-affected, e2e-full]`, `if: always()`): succeeds if `plan` succeeded and both E2E jobs are `success` or `skipped`.

*(Our call: on `push` to `main`, `ci.yml` uses the same affected E2E routing as PRs because full E2E runs independently 8 times a day on `main`.)*

### 5. Scheduled Full E2E & Auto-Ticket (`.github/workflows/e2e-scheduled.yml`)

A dedicated workflow runs full E2E against `main` 8 times a day:

- **Triggers:** `schedule: [{ cron: '0 */3 * * *' }]` (every 3 hours UTC: 00:00, 03:00, ..., 21:00) and `workflow_dispatch` (for manual runs/testing).
- **Concurrency:** `group: e2e-scheduled`, `cancel-in-progress: false` (don't cancel a running scheduled check).
- **Execution (`e2e` job):**
  - Matrix of **4 shards** (`1/4` .. `4/4`) with `fail-fast: false` so every shard completes and all failing tests are captured.
  - Runs Playwright with both the default list reporter and a JSON reporter (`test-results/results-shard-i.json`), uploaded as an artifact (along with `playwright-traces-shard-i` on failure).
- **Ticket reporting (`report` job, `needs: [e2e]`, `if: always()`):**
  - `permissions: { issues: write, actions: read }`.
  - If all 4 shards succeeded: exits cleanly (does **not** auto-close an open failure issue, so flaky failures aren't hidden before a human looks—*our call*).
  - If any shard failed:
    - Downloads the JSON result artifacts to extract the failing spec file(s) and test title(s).
    - Ensures the `e2e-failure` label exists (or uses `bug` + `e2e-failure`—*our call*).
    - Searches for an existing **open** GitHub Issue with label `e2e-failure`:
      - **None open:** Creates a new issue titled `Scheduled E2E failure (YYYY-MM-DD)` containing the failing test list, commit SHA, and direct link to the failed GitHub Actions run & trace artifacts.
      - **Already open:** Posts a comment on the existing open issue with the new failed run link, commit SHA, and failing test list (preventing 8 duplicate tickets in a day).

## What's Left to the Builder

- Exact feature-to-spec mapping table in `scripts/select-e2e.mjs` (inspecting all 45 files in `e2e/` to map each feature's specs accurately).
- Verifying whether `@cloudflare/vitest-plugin` supports Vitest `--shard=i/3` natively or needs a file-slice wrapper script for `@cc/api`.
- Exact GitHub Actions YAML implementation details (caching `npm`, sharing `node_modules` vs `actions/setup-node` npm cache, artifact naming, `actions/github-script` vs `gh` CLI for issue creation).
- Measuring actual CI runtimes on the PR that introduces these changes and tuning shard counts (e.g., 3 vs 4 for `@cc/api`, 2 vs 3 for `@cc/web-screens`) if needed to stay well under 15 minutes.
