# The yard maker for Moloch's Pit

Makes one pit floor from a floor number, an idea and a seed. Run from `server/`:

```sh
bun scripts/pit/maker/make.ts --ideas
bun scripts/pit/maker/make.ts --floor 14 [--idea <name>] [--harder <-2..2>] [--seed <n>] --out <file.json> [--nearest] [--magma] [--save]
bun scripts/pit/maker/make.ts --ladder 1-5 --out <folder> [--save]
```

`--save` also writes the game's file, `gauntlet/yard-NN.ts`. `--ladder` makes the saved floors again (`ladder.ts`).
One floor takes 10 seconds to half an hour (later floors are slower), nearly all of it test battles.
The same command gives the same yard on every machine: one seeded generator, no clock.

## The table

`../table.ts` is the pit from the top down (owner, 31 Dec 2026). One row for every few floors says what gets stronger: tower level
and rune, tower types, the Compounds' levels, defender level and Lab abilities. The rows are exact and no column ever goes
down. A yard that differs from its row fails the checker and the tests. Nothing else in the maker sets a level. New floors start with new
rows, agreed with the owner first.

The maker may tune only the number of towers and which posts they stand on, the mix of the row's tower types (at least one of each),
the walls' level, traps, and how full the Compounds are. When that is not enough, it refuses the floor. `--nearest` makes the closest
yard anyway: tell the owner how far off it is, and which cell of the table would have to change.

## The healthy mix

The floors in `HEALTHY_FLOORS` (`table.ts`) follow the newer `HEALTHY` rows: at most so many towers, exactly so many resource
buildings, always fewer towers than resource buildings, the four resource types evenly, no tower type over 40% (Magma 25%; a floor
with only two types shares half and half). Spare gun posts inside the walls get resource buildings. The checker and the tests refuse
anything else. Difficulty comes from the towers' level first, then the number of towers (from half the row's up), how full the
Compounds are, traps and the walls' level. To make more floors from these rows, add them to `HEALTHY_FLOORS` and run
`make.ts --ladder <from-to> --out <folder> --save`; a drawing that no longer fits asks for another seed or idea in `ladder.ts`.

## How it works

1. **The board** (`board.ts`): a design draws walls and marks places in blocks of 20, one motif repeated under turns and
   mirrors. It never says which building stands where, only what a place is for: a gun, a Pod, a harvester, a line for the town.
   `size` (0 to 4) grows the drawing with the floors and `pick` lets the seed choose between shapes.
2. **The build** (`build.ts`): arms the gun places rank by rank, a whole symmetric ring at a time, and turns the rest into
   harvesters. The town stands in straight rows along its lines. Then come traps, defenders, and one of eight ways to face.
   Guns beyond the drawing's posts take its harvester places, then stand among the houses. A Compound the drawing has no place for
   stands there too; `guards` tells a design how many to place. The `Knobs` tune it, and none moves a wall or changes a level of the table: `power` (guns
   from 4 to 32, traps, how full the Compounds are), `ground` (the share of the drawing's Quake and Blast Towers that stay; the others
   become Magma Towers and Sharpshooters), `magma` (Magma Towers for the Sharpshooters too) and `walls` (their level).
3. **The tuning** (`tune.ts`): finds the least power at which the floor takes its player as many attacks as `../plan.ts` asks for,
   then checks the player without flyers (it lowers the walls, then `ground`, until they get through),
   the rules and the likeness to players' yards. What fails is refused with the reason; try another seed.

## Difficulty

`../plan.ts` holds the owner's plan: forty floors for each Under Hall from 4 to 10 (1-40 hall 4, 41-80 hall 5, and so on; from 41 it is
a draft). The hall is a guide, not a lock. For each forty it names two players, with real players' monster
levels: the one the floors are measured on, and one without Balthazar, who may need about 10 attacks (12 by floor 40) but must never get stuck.
Floors 1 to 5 are measured on a player of Under Hall 3, who has just opened the pit. Floors 1 to 20 are as
hard as the owner found good on 30 Dec 2026; floors 21 to 40 climb evenly from 4 to 6 attacks. The wanted number of attacks is changed
there and nowhere else. The maker stops where the table does, at floor 40.

`effortOf` (`../player.ts`) is the yardstick: attacks in parts, so 0.5 is half an army and 2.3 needs a third attack. Damage and
lost defenders carry over between attacks. It is the mean of three fights and can still be half an attack off. The test player takes
the strongest attack it can find each time and never aims, so a good player needs fewer.

Why `ground` exists: Quake and Blast Towers cannot shoot up. Many of them side by side, each covering the next, killed everyone
who walked before the last ones fell, while Balthazars passed over untouched. Making a floor harder for flyers made it a dead end for everyone else.

## Adding an idea

One file in `ideas/`, listed in `ideas/index.ts`. Mark enough town lines: the build names what found no room. The test draws
every design on every size of floor with several seeds.

## Checks

```sh
bun scripts/pit/check.ts <files> --players scripts/pit/player-yards.local.json --map
bun test --isolate ./scripts/pit
```
