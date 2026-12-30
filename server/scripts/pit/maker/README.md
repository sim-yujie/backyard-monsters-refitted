# The yard maker for Moloch's Pit

Makes one pit floor from a floor number, an idea and a seed. Run from `server/`:

```sh
bun scripts/pit/maker/make.ts --ideas
bun scripts/pit/maker/make.ts --floor 14 [--idea <name>] [--harder <-2..2>] [--seed <n>] --out <file.json> [--save]
bun scripts/pit/maker/make.ts --ladder 1-5 --out <folder> [--save]
```

`--save` also writes the game's file, `gauntlet/yard-NN.ts`. `--ladder` makes the saved floors again (`ladder.ts`).
One floor takes 10 seconds to 10 minutes (later floors are slower), nearly all of it test battles.
The same command gives the same yard on every machine: one seeded generator, no clock.

## How it works

1. **The board** (`board.ts`): a design draws walls and marks places in blocks of 20, one motif repeated under turns and
   mirrors. It never says which building stands where, only what a place is for: a gun, a Pod, a harvester, a line for the town.
   `size` (0 to 4) grows the drawing with the floors and `pick` lets the seed choose between shapes.
2. **The build** (`build.ts`): arms the gun places rank by rank, a whole symmetric ring at a time, and turns the rest into
   harvesters. The town stands in straight rows along its lines. Then come levels, traps, defenders, and one of eight ways to face.
   `power` (0 to 1) moves the number and level of guns, wall levels, traps and defenders. `ground` (0 to 1) is the share of the
   drawing's Quake and Blast Towers that stay; the others become Magma Towers and Sharpshooters. Neither moves a wall.
3. **The tuning** (`tune.ts`): finds the least power at which the floor takes its player as many attacks as `../plan.ts` asks for,
   then checks the player without flyers (it lowers `ground` until they get through), the rules and the likeness to players' yards.
   What fails is refused with the reason; try another seed.

## Difficulty

`../plan.ts` holds the owner's plan: twenty floors for each Under Hall from 4 up (1-20 hall 4, 21-40 hall 5, 41-60 hall 6,
61-80 hall 7, 81-100 hall 8). The hall is a guide, not a lock. For each twenty it names two players, with real players' monster
levels: the one the floors are measured on, and one without Balthazar, who may need about 10 attacks but must never get stuck.
Floors 1 to 5 are measured on a player of Under Hall 3, who has just opened the pit. A Compound's size and the wanted number of
attacks are changed there and nowhere else. Above floor 40 the plan stands but the maker stops: a yard needs Under Hall 7 and runes.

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
