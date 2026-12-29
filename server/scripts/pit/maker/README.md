# The yard maker for Moloch's Pit

Makes one pit floor from a floor number, an idea and a seed. Run from `server/`:

```sh
bun scripts/pit/maker/make.ts --ideas
bun scripts/pit/maker/make.ts --floor 14 [--idea <name>] [--harder <-2..2>] [--seed <n>] --out <file.json> [--save]
bun scripts/pit/maker/make.ts --ladder 1-5 --out <folder> [--save]
```

`--save` also writes the game's file, `gauntlet/yard-NN.ts`. `--ladder` makes the saved floors again (`ladder.ts`).
The same command gives the same yard on every machine: one seeded generator, no clock.

## How it works

1. **The board** (`board.ts`): a design draws walls and marks places in blocks of 20, one motif repeated under turns and
   mirrors. It never says which building stands where, only what a place is for: a gun, a Pod, a harvester, a line for the town.
   `size` (0 to 4) grows the drawing with the floors and `pick` lets the seed choose between shapes.
2. **The build** (`build.ts`): arms the gun places rank by rank, a whole symmetric ring at a time, and turns the rest into
   harvesters. The town stands in straight rows along its lines. Then come levels, traps, defenders, and one of eight ways to face.
   `power` (0 to 1) moves the number and level of guns, wall levels, traps and defenders, never a wall.
3. **The tuning** (`tune.ts`): finds the least power that holds against the floor's strength (`strengthFor`), then checks the rules,
   the number of attacks (`attacksFor`) and the likeness to players' yards. What fails is refused with the reason; try another seed.

## Difficulty

`strengthOf` (`../fight.ts`) measures every floor with one yardstick: the army space one fling of level 3 monsters needs to
destroy 90%. `strengthFor` is the ladder of targets, and it only rises. It is a search over real battles, so a yard can
measure up to about a third above its target; compare a new floor with its neighbours.

## Adding an idea

One file in `ideas/`, listed in `ideas/index.ts`. Mark enough town lines: the build names what found no room. The test draws
every design on every size of floor with several seeds.

## Checks

```sh
bun scripts/pit/check.ts <files> --players scripts/pit/player-yards.local.json --map
bun test --isolate ./scripts/pit
```
