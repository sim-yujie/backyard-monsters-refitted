# Lab-effects filming rig

This rig films any Monster Lab ability in a real attack, in the local game, so the owner can see each ability's effect
as "Today | New". It has its own database copy, ports and Redis slot, so it never touches the owner's game (3001, 3021,
5173, db `bym`). The style rules are in [docs/labfx-style-b.md](../../docs/labfx-style-b.md).

## Settings

`env.sh` holds every setting. Each one has a default, and you can override any of them from the environment.

| Variable | Default | What it is |
|---|---|---|
| `LABFX_PORT` | 3631 | game server |
| `LABFX_CHAT_PORT` | 3632 | chat socket |
| `LABFX_VITE_PORT` | 5631 | game page |
| `LABFX_DB` | labfx_pilot_db | this helper's own database copy (refuses `bym`) |
| `LABFX_SOURCE_DB` | inferno_mon | copied from (has yardtester); never `bym` |
| `LABFX_REDIS_SLOT` | 15 | this helper's own Redis slot (only its keys are ever deleted, never FLUSHDB) |
| `LABFX_SHOTS` | `<worktree>/shots/labfx` | where films and clips go (`raw/` inside) |
| `LABFX_LOGS` | `<main checkout>/archive/logs` | server and page logs |
| `LABFX_ATTACKER`, `LABFX_TARGET` | 2503, 2526 | yardtester's save (attacks) and agenttester's (the target) |
| `LABFX_CHROME` | newest `~/.cache/ms-playwright/chromium_headless_shell-*` | headless browser |
| `LABFX_EMAIL`, `LABFX_PASSWORD` | yardtester's dev login | |

Give each batch helper its own ports, database and slot. For example:

```bash
export LABFX_PORT=3641 LABFX_CHAT_PORT=3642 LABFX_VITE_PORT=5641 LABFX_DB=labfx_b1_db LABFX_REDIS_SLOT=14
```

## Up and down

```bash
tools/labfx/rig.sh up      # copies the database if it is missing, doctors the target yard, starts server + page
tools/labfx/rig.sh yard    # doctors the target yard again (setrank.sh does this before every fight)
tools/labfx/rig.sh down    # stops this rig's server and page (by its ports) and clears its Redis slot
tools/labfx/rig.sh drop    # down, then drops the database copy: do this when you are done
```

### What `rig.sh yard` changes in the target yard

The target is LABFX_TARGET, agenttester (no real person). Its yard becomes a copy of yardtester's own yard, unprotected and undamaged, and then:

- **No traps.** Traps (type 24) and type 117 are removed, so a fight films the ability, not a trap going off.
- **A clear path.** Buildings 53, 34, 31 and 36 are removed, so the army reaches the block quickly.
- **Defenders.** Its four bunkers (83 to 86) are filled with 20 Pokeys each. They come out as defenders, for abilities that hit or are hit by monsters.
- **A block to hit.** A tight block of six level-5 harvesters sits at the drop corner (yard -720..-640, 0..40; `yard.sql`), so splash moves always have several buildings in reach.
- **One more bunker.** Bunker 9201 (at -560, 110) holds 20 Pokeys.

Say this in your report when you show its pictures.

## Filming one fight

`film.sh` runs one fight: `film.sh <out> <monster id> <lab rank> [film.mjs flags]`. Before filming, it runs `setrank.sh`:

- sets yardtester's Lab rank for that monster
- fills its army with that monster
- clears any bot check
- makes the target whole again

```bash
tools/labfx/film.sh new-fang-r3 C8 3 --labfx b --look classic --zoom 100 --count 8 --at -770,20 --secs 6
```

### The flags

| Flag | Default | What it does |
|---|---|---|
| `--labfx off\|b\|none` | off | `off` is today's look (`?labfx=off`); `b` is take B (`?labfx=b`); `none` sends no `?labfx=` at all, so it films what every player sees (take B from beta 10). `a` and `c` are the pilot's other takes, Fink and Bandito only. |
| `--look modern\|classic` | modern | which look the game uses |
| `--zoom 100\|200` | 200 | in-game zoom |
| `--quality full\|low` | full | effects quality |
| `--count N` | 8 | how many of the monster are flung |
| `--at x,y` | -770,20 | the drop point in yard units. The default is beside the harvester block. Use -480,40 for the open ground near bunker 9201 (a crowd, or monster-vs-monster fights). |
| `--secs N` | 6 | how long to film |
| `--video 0` | | stills only, no video |
| `--map x,y` | 858,345 | where the target's hex is on the map screen |

### Output

Everything lands in `$LABFX_SHOTS/raw/<out>`:

- `.webm`: the whole page, from login
- `.json`: the drop's time in the video, the zoom, the filmed monsters' screen points every 350 ms, what the Lab effects drew (`drawn`, `flashes`, `failed`), and the frame rate
- `-N.png`: stills

### Cases that need more set-up

- **A crowd.** Use `--count 30 --at -480,40` (rank 3).
- **On-death moves** (Octo-ooze, Project X, Slimeattikus). These need the monster to die. Drop it by the bunkers with `--at -480,40` (the Pokeys come out and kill it) and film for `--secs 10`.
- **Statuses on towers** (Octo-ooze's weaken, Ichi's thorns). Drop the monster where a tower shoots it.
- **Defender-side abilities** (a defending Fink, for example). These need the monster in the target's bunkers. Edit the bunker's `m` in `rig.sh yard` (for example `{"C4":4}`) and the target's academy rank (`academy` is copied from yardtester, so `setrank.sh` before `rig.sh yard` sets both).
- **Inferno monsters** (IC1 to IC8). These film the same way. `setrank.sh` puts them in yardtester's army, and the surface attack takes them: 8 rank-3 Sabnox were flung and fought on 1 Dec.

### The standard set for one ability

`matrix.sh` films 12 fights:

- ranks 1 to 3
- Modern and Classic
- zoom 100 and 200

```bash
tools/labfx/matrix.sh today-fang C8 --labfx off --count 8
tools/labfx/matrix.sh new-fang C8 --labfx b --count 8
RANKS=3 LOOKS=modern ZOOMS="100 200" tools/labfx/matrix.sh crowd-new-bandito C7 --labfx b --count 30 --at -480,40
```

## Clips and pictures

```bash
cd tools/labfx
# Today | New (2 panels), or 3 panels; every panel cropped to the same window round the monsters
python3 -I panels.py "$LABFX_SHOTS/fang-r3-classic-z100.mp4" "Fang L3, Classic, zoom 100%" \
  today-fang-r3-classic-z100=Today new-fang-r3-classic-z100=New
# a clip's frames in a grid (for neon's critique, or a quick look)
python3 -I panels.py --tile "$LABFX_SHOTS/fang-r3-classic-z100.mp4" "$LABFX_SHOTS/fang-r3-classic-z100.png" --fps 3 --frames 12
# the near-white share in crowd fights (take B's crowd rule)
python3 -I whiteout.py today-crowd-r3 new-crowd-r3
```

Real fights vary from run to run. The panels are separate fights, synced at the drop: say so in the clip's title.
The sync is exact to the frame: `film.mjs` shows a magenta mark in the page's top-left corner for half a second from the fling, and `panels.py` starts each panel on the first frame that shows it. Runs filmed before 1 Dec have no mark; they fall back to a wall-clock guess that can be a second out, so film them again.

## Cutting a sheet

`python3 -I tools/labfx/build_sheet.py art-samples/labfx/b/<id>/cut.json [--preview out.png]` writes the ability's sheet into `server/public/assets/fx/labfx/b/` and prints its `sheet` block, ready to paste. The game serves it at once; reload the page.

## Rules

- **Before you film.** Run `playwright-cli list` and `pgrep -af chrome-headless-shell | grep -vc -- '--type='`. At most three test browsers may run on the PC at once. `film.mjs` opens one muted headless browser and closes it after each fight.
- **Never start a browser from `agent-handoffs/`.**
- **Every server command** goes through `env.sh`, which carries its own `DB_NAME` and `REDIS_URL`.
- **`docker exec`** runs only to copy and drop the database. `rig.sh` checks over localhost:5432 first, and never in a loop.
- **When done:** run `rig.sh drop`, and never leave a server running.
