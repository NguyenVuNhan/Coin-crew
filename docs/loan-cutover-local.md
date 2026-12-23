# Rehearse the loan cutover on local D1

Run the built-in fixture rehearsal from the repository root.

```sh
rtk node scripts/rehearse-loan-migration.mjs --local
```

To inspect existing loans, stop the local worker and scheduled jobs, then
take a copy of the Wrangler persistence directory. The copy must contain the
`d1` directory for the checked-in `fsl` binding and already include the loan
schema migrations. Use a copy of local development data and keep it paused
through validation.

Run the dry run with the intended local calendar date.

```sh
rtk node scripts/rehearse-loan-migration.mjs --local --persist-from LOCAL_COPY --as-of YYYY-MM-DD
```

Review principal, linked payment counts, figure conflicts, missing estimates
and affected allocation plans. Confirm that the cutover date covers the
intended opening balance. The dry run leaves the source copy untouched.

Use the same input and date to create a verified copy in a new directory.

```sh
rtk node scripts/rehearse-loan-migration.mjs --local --persist-from LOCAL_COPY --as-of YYYY-MM-DD --output NEW_DIR
```

The tool repeats the dry run, applies cutover twice on an isolated copy and
checks ledger rows, wallet balances, annual reports and the principal timeline
at and after the baseline. It verifies restoration from the pre-write backup
before exporting the migrated D1 directory. A mismatch aborts the export.
The export contains D1 only. Keep the original if you point a separate local
worker's persistence directory at the result.

## Loans converted by migration 0054

`0054_convert_legacy_loans.sql` converts existing loans that have no payments,
draws or bank figures, and marks them for review. Loans with activity are left
unconverted and still need the reconciliation above. Until then their detail and
edit pages answer 404.

## API behavior during cutover

- Use `PATCH /api/me/personal/loans/:id/manual` for revisioned edits and
  `POST /api/me/personal/loans/:id/settle` for closure.
- The payment, draw and bank-figure paths accept revisioned commands for
  manual and migrated loans. Refresh stale clients before recording or undoing
  those movements.
- `GET /api/me/personal/loans/:id/history` exposes `reviewReasons` and
  `affectedPlanIds` for migrated loans. Existing allocation links remain
  visible for review.
- Legacy loan creation and edits on unmigrated loans support existing
  fixtures. Keep writers and scheduled jobs paused while moving any
  unmigrated loan onto the new paths.

This rehearsal produces local evidence for a later rollout. During a rollout,
keep code and data rollback together while writes are paused. After writes
resume, reconcile any new movements before restoring earlier data.
