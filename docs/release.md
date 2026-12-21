# Releases

Everyday work goes on `revamp`. Pushing `revamp` never changes anything live:
neither Vercel project (`bymrevamped` = game page, `bymrevamped-site` = info
site) is connected to GitHub, and the game server is a hand-made copy. Things
go live only by hand, only at a release, and only from the `main` branch (the live branch; it was called `release` until 2 Nov 2026).

A release happens only when the owner says "release". Versions are tagged
`v2.0.0-beta.1`, `v2.0.0-beta.2`, ... (`v2.0.0-beta.1` = what was live on
2026-10-12, commit `6393b43f`).

## Making a release (version N)

1. Commit the player-facing notes in `docs/releases/v2.0.0-beta.N.md`
   on the candidate branch and update `GAME_VERSION` before testing.
2. Verify full CI and the matching window sheet for that exact commit.
   See [release preparation](../tools/dev/README.md#release-preparation).
   Review the images and check login, the base and an attack locally.
3. After explicit release approval, use the existing `worktrees/release-hotfix`
   checkout on `main`. Fast-forward to `origin/main` and merge the verified
   candidate SHA with `git merge --no-ff`.
4. Verify that the merged tree equals the tested tree before tagging.
   If it differs, test the combined change first.
5. Tag and push (never force-push):
   `git tag -a v2.0.0-beta.N -m "Release N"`
   `git push origin main v2.0.0-beta.N`
6. Go live, all from this `main` checkout at the tag:
   - **Game server**: follow "Updating without GitHub" in `docs/deploy.md`
     (backup, copy the code with `git archive ... <tag>`, rebuild), then,
     once every container is healthy, clear Docker's build cache down to
     5 GB (`server/deploy/prune-build-cache.sh`; `release.sh` runs it at the
     end of its step 7 and only warns if it fails).
   - **Vercel deploys** (game page and info site) run from the
     `worktrees/release-hotfix` worktree (on `main`), because both Vercel
     links live there. Keep that worktree; do not delete it. First
     fast-forward it to the tag (`git merge --ff-only v2.0.0-beta.N`).
   - **Game page**: from `worktrees/release-hotfix/web`,
     `vercel deploy --prod` (project `bymrevamped`, scope
     `sim-yujies-projects`).
   - **Info site**: from `worktrees/release-hotfix/site`,
     `vercel deploy --prod` (project `bymrevamped-site`). The site's
     `.vercel` folder (the link) is git-ignored, so a fresh checkout is not
     linked; run `vercel link` there if it is ever lost.
7. Merge `main` back into `revamp` so the two do not drift:
   `git merge --no-ff main` on `revamp`, push.
8. Read the new errors one hour and one day after it went live (owner,
   19 Nov 2026), every release and patch:
   `bash .claude/scripts/post-release-errors.sh` (read-only: the live
   `bym.app_error` and `bym.bug_report` tables and the server log, compared
   with the same length of time before the release). The release skill
   schedules both checks; `release.sh` prints the reminder at the end.

Never deploy by hand from `revamp` or a feature branch.

## Old tabs after a release (beta 10)

A tab left open across a release is told "New version, reload", never banned:

- Its attack start is refused with "New version" when its battle rules
  (`rules`, the combat MANIFEST version) or its monster and champion numbers
  (`stats`, `server/src/game-data/stats/attackStatsVersion.ts`; training,
  hatching and feeding costs included) are not the server's.
- A page from before a stamp existed is caught by the stat check itself
  (`validateAttack.ts`): a stat the battle does not read, or one that a
  shipped table held, is refused with "New version". Only a combat stat that
  no table ever held bans.
- **Shipped tables are kept in `server/src/game-data/stats/pastAttackStats/`.**
  There is no release step for them: whenever `monsterStats.ts` or
  `championStats.ts` changes, CI fails (`pastAttackStats.test.ts`) until
  `bun run stats:snapshot "<branch or release>"` is run in `server/` and the
  new file is committed with the change. So the live table is always kept
  when the next release goes out. Files older than about a month may be
  deleted; keep the newest few.
- An attack in flight across the restart is landed as usual; its save skips
  the private anticheat (`baseSave.ts`, `save-old-page` in the log).

Count old tabs after a release from the server log: `attack-start-old-page`
(refused starts) and the `pageBuild` field on every request record (the
page's bundle hash; pages from before beta 10 send none).
