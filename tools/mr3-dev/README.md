# Vanilla MR3 playtest

This local comparison build runs the [Refitted 1.9.9 beta release](https://github.com/bym-refitted/backyard-monsters-refitted/releases/tag/v1.9.9-beta) inside a Revamped development scene. The original client runs in self-hosted Ruffle with its matching server, PostgreSQL and Redis. It has its own sign-in and territory. It never upgrades an MR2 account. The [MR3 proposal](../../docs/design/map-room-3.md) is separate from this baseline.

## Play

Open [the local trial](http://localhost:5304/?mr3=1) on the development PC. The trial signs in as **Scout**. Dismiss any first-visit popup. Choose **Map** at bottom right. Select an adjacent Defender, choose the crosshair, scout the yard and press **Attack**. Add Teratorns with **+**, then click a legal deployment spot well outside the buildings. A red landing circle is blocked. After a win choose **Open Map**. Use **Back to Revamped** to leave, preferably after the battle result has saved.

The same trial is available from **Try vanilla MR3** on the development sign-in screen or in MR2’s **Find** panel on port 5304. Port 5173 is unchanged. For testing use [Lookout](http://localhost:5304/?mr3=1&qa=1) so the owner's Scout session stays open. The two accounts are in one private world alongside computer-controlled tribes. They start with a prepared test yard, Town Hall 10, troops, Shiny and resources. They do not represent initial progression.

## Start and stop

Run `tools/mr3-dev/start.sh` from this checkout with the usual web dependencies installed, Docker Compose, Bun, Python 3, Git and curl. For the regular Revamped game on this port, the normal local API needs to be running on port 3001. The trial’s own API stays on the private Docker network.

- The first run downloads the pinned local SWF, server source and Ruffle. The preparer checks digests, mounts matching art read-only, and downloads only missing or different art. It keeps binaries and secrets out of Git. Keep the runtime directory and its private `.env` together with the database volume. The script discovers a previous runtime from the trial’s Docker Compose label. On a new installation it uses `$XDG_CACHE_HOME/bymr-mr3/vanilla` (defaulting to `~/.cache`) or a directory selected with `MR3_RUNTIME`.
- Stop the trial Vite process with Ctrl+C in its terminal. Run `tools/mr3-dev/start.sh stop` to stop only the trial containers. The volume remains. Use `server-only` to refresh the isolated services without starting a second Vite process.
- The local stage uses ports 5303 and 5304 on loopback only. Never forward these ports or deploy the trial launcher. It automatically grants access to disposable accounts. Never mount Revamped’s server environment, database or credentials.

## Compatibility and scope

The launcher changes the local SWF’s embedded asset port from 3001 to 5303, supplies the empty 500 × 500 map header that the original fallback generates, and relays Flash chat to the private chat listener. Real map cells, battles and saves come from Refitted. Fresh fixtures mark old news with missing pictures as read. Some original Flash dialogs can still be slow or render differently in Ruffle.

A production MR3 port would need native rendering and controls, verified battle results, full economy and healing support, and an explicit migration and recovery design. The release build omits this development entry. Revamped’s normal server continues to refuse V3 entry and attacks.

## Verification

Run the scene, sign-in, map routing, navigation and scene manager tests with Vitest in `web/`. Check that a production Vite build with the development flag set still omits the trial origin and entry. In the browser, use Lookout to capture a Defender and verify the same owner after a reload in `/worldmapv3/getcells`. The initial home list alone excludes Defender Cells in this release. Verify **Back to Revamped** returns to the ordinary client without passing a trial token.
