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
count. The server compatibility job is skipped on full runs with both shards.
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
one full run passed, including both web shards, both server shards, all
twelve layout shards and both tutorial jobs. Patches on the two recognized
older workflows still require their original complete job sets. Pull
request runs cannot qualify. Record the run URL and verify that the final merge tree matches this commit before tagging.
