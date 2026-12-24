# Development helpers

Run these commands from the repository root. The tooling tests require Python 3 and PyYAML.

## Fast local checks

```sh
python3 tools/dev/focused_tests.py
python3 tools/dev/focused_tests.py --base origin/main
python3 tools/dev/focused_tests.py --run web/src/game/yard/planner/draft.ts
python3 -m unittest discover -s tools/dev
```

The default compares against the merge base with local `origin/revamp` and
includes staged, unstaged and untracked files. Specify the actual base for
patches. Explicit paths replace the diff. This first pass uses adjacent tests
and selected rules, raid, crystal, planner and release-note checks. It falls
back to both unit suites on unmapped changes. Run the normal checks before
merging. Browser tests and opt-in database checks still need their own setup.

## Reproducing a shard

From `web/`, run `npx vitest run --shard=1/2` or `npx vitest run --shard=2/2`.
The web summary checks both reports against the tracked test paths. Running
`bun run test` still runs the entire suite.

For layout checks, follow the throwaway database and browser setup in
`web/e2e/layout/playwright.config.ts`. Set `LAYOUT_PROFILES` to a screen
or a pair from the job name. Set `LAYOUT_PART=windows` for the windows
through the move tray or `LAYOUT_PART=yard` for the remaining windows,
chat, HUD and attacks. Leave it unset to run both parts on a single page.
CI runs Android taps once alongside the windows for the iPad Pro and
upright phone. The other jobs use `--project webkit`.

## Reuse CI

Use `python3 tools/dev/ci_guard.py pr` after opening a pull request. Wait
for the PR checks if they are still starting. Inspect failures before retrying.

For a candidate, use `python3 tools/dev/ci_guard.py candidate --branch revamp`
or specify the patch branch. This reads the local branch tip and queries the
repository selected by GitHub CLI. Check the repository and remote tip first.
Follow a `watch` link, inspect an `inspect` result, and verify the tested tree,
run ID and artifacts for `review-full`. Only successful jobs from a single run
count. The server compatibility job is skipped on full runs with all three server shards.
No result authorizes merging or deploying.

Only the designated lead should add `--request-full` when a full run is needed
and authorized. It can dispatch CI for `no-run` or `coverage-gap`. It verifies
the remote branch, reserves the commit under the shared Git directory in
`bymr-ci/<sha>` and checks again. It cannot serialize other machines, direct
GitHub actions or branch updates. Recheck the resulting run's SHA. If dispatch
returns an ambiguous error, inspect Actions before manually retiring that
specific reservation. Never blindly repeat a dispatch.

For a read-only release check, run
`python3 tools/dev/ci_guard.py candidate --branch revamp --require-full "$(git rev-parse origin/revamp)"`
after fetching. For a patch, substitute the patch branch and its remote
commit. This exits successfully only when the remote tip matches and
one full run passed, including both web shards, three server shards, production game and site builds, all
twelve layout shards and both tutorial jobs. Patches on recognized
older workflows still require their original complete job sets. Pull
request runs cannot qualify. Record the run URL and verify that the final merge tree matches this commit before tagging.


## Local browser checks

Use a comma-separated list of IDs from `web/e2e/layout/windows.ts` for a
single dialog or a few related cases. For example, from `web/` with an
initialized throwaway database and WebKit installed, run

```sh
LAYOUT_DB_NAME=bym_layout LAYOUT_PROFILES=desktop LAYOUT_WINDOWS=build,shop npm run test:layout -- --project webkit
```

The selection runs each window and its tabs in suite order. It excludes the
later chat, HUD and attack steps. Invalid IDs, a conflicting partition or CI
with this setting fail. Omit it to restore the full partition.

On Linux, `python3 tools/dev/lease.py -- bash` reserves three loopback ports,
a unique database name and a Redis slot for a shell and its foreground work.
Run either layout or tutorial at a time in it. Use a local test Redis instance
on port 6379 with slots 2–11 and 14–15 reserved for these leases. The lock
coordinates linked checkouts using this helper only. Check manual users first.
It sets DB_NAME and the corresponding layout and tutorial variables. Create,
initialize and drop that throwaway database inside the shell. The helper
never modifies databases. Exit the shell after stopping its servers.

## CI maintenance

From `server/`, run `bun test --isolate --shard=1/3 --timings=test-timings.json`
for one partition. CI checks Bun's output against the tracked paths. To refresh
weights, capture at least three complete successful Actions logs for the same
test set with `gh run view ID --log`. From the root, run
`python3 tools/dev/server_timings.py log1 log2 log3 > /tmp/timings.json`
and inspect the result before replacing `server/test-timings.json`.

Only changes confined to UI TypeScript and CSS use the smaller compatibility
selection. Recheck the four exclusions if their fixture dependencies change.
For repeated failures use `python3 tools/dev/failures.py OWNER/REPO RUN_ID RUN_ID`.
It groups matching annotations by path, case and message. Inspect jobs with
no actionable annotations directly. Reproduce shared failures on the base
before retrying branches.

## Release preparation

Run `python3 tools/dev/readiness.py OWNER/REPO revamp v2.0.0-beta.N` with
the actual branch and tag after fetching. The report checks the remote tips,
production steps, CI, release notes and window sheet artifact. It exits
nonzero for missing evidence. Review pictures from the reported run using
`bash tools/win-sheet-fetch.sh --run ID`. Confirm migrations, environment,
rollback and owner approval separately. Earlier workflows without production
builds require separate build verification.

A push to main reuses checks only for a single release merge with the same
tree as its second parent, a verified revamp or patch tip, and complete current
CI including production builds. Other main pushes run the full matrix. A reused
run cannot serve as fresh candidate evidence for the merge commit.

For a local transfer rehearsal with Python 3.12+ and rsync, run
`python3 tools/dev/stage_release.py OLD_TAG /tmp/old-stage` followed by
`python3 tools/dev/stage_release.py NEW_TAG /tmp/new-stage --previous /tmp/old-stage`.
Use new, private output paths. This exports committed files, including the
release stamp and page pictures, and verifies file contents and modes.
Unchanged files are copied from the previous stage. Removed files are absent
from the new one. On failure discard the incomplete output and retry with a
fresh path without `--previous`. Only an output with a verified manifest is
complete. This is local staging only. Preserve the approved deployment,
backups, local environment files, health checks and rollback procedure.
