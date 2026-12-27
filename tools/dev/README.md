# Development helpers

Run from the repository root. Use one lead per feature. Before work starts,
list the affected screens, the shared files and who will check the combined
result. Give each helper a small, independently testable change. Include
decisions, tests, pictures and unresolved issues when handing it back. Check
the combined change against that screen list before reporting it ready.
Keep visible changes on the Review Desk and get explicit release approval.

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
The Python tooling tests and local desk use PyYAML.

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

## Local coordination

`python3 tools/dev/worktree_review.py` prints a CSV of local helper worktrees.
Refresh the remote tracking ref separately when needed. Check owners, tracked
edits, untracked art, ignored files, package links and references before any
cleanup. The command never removes a checkout.

`python3 tools/dev/desk_queue.py --json` reconciles the two private desk
feeds into `review-desk/local-desk/state/follow-up.json` in the main checkout.
It does not edit the desk. First use baselines existing archived and marked
answers. A new save reopens the item even if its text is unchanged. The source
keeps only the last save per card, so overwritten answers between checks
cannot be recovered. Missing or re-asked cards need manual verification.
To record a verified assignment or outcome, use the returned key and revision.

```sh
python3 tools/dev/desk_queue.py --record CARD REV assigned OWNER "Next step"
python3 tools/dev/desk_queue.py --record CARD REV done OWNER "Evidence for every requested row"
```

Use `blocked` for an obstacle or `review` for unresolved decisions. Inspect
completed entries with `--all`. Neither queue status nor a hook notification
constitutes approval. Keep credentials and private feedback out of details.

## Local bug triage

```sh
python3 tools/dev/bug_triage.py --help
python3 tools/dev/bug_triage.py --state /path/to/triage.sqlite ingest /path/to/reports.json
python3 tools/dev/bug_triage.py --state /path/to/triage.sqlite report
python3 tools/dev/bug_triage.py --state /path/to/triage.sqlite queue --json
```

Use private local storage and sanitized input. The help text includes a full
example. Give reports about one issue the same `issue_key`. Repeating the
same report does not create a duplicate. A reproducible critical or medium
report must include steps, environment, distinct expected and observed
outcomes, and an explicit indication that the evidence agrees. A later
conflict moves the case back to research. The ready list is a handoff to
the lead for isolated branch preparation. It never runs supplied commands,
contacts players, opens branches, merges changes or deploys.

## Offline Frostmaw extension check

From `server/`, run the following with a local ScheduleDoc snapshot and
the expected occurrence identity. Both time arguments are Unix seconds.

```sh
bun --no-env-file src/scripts/planFrostmawExtension.ts <schedule.json> <run-ref> <game-id> <expected-old-end> <as-of>
```

The proposed exclusive end is midnight Singapore time on 1 January 2027.
Review other overlapping events, the current frozen occurrence and its
game ID before considering the forward or inverse patch. Keep snapshots
and patch output private. The check cannot write to the schedule or refresh
the live cache. A future rollback also needs a fresh comparison, especially
if the original end has passed.
