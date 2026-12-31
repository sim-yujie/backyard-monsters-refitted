---
name: pit-yard
description: Use when the owner asks for a yard for the Cinder Pit (the Inferno gauntlet) in chat, for example "make floor 23, a maze, a bit harder" or "redo floor 8". Makes versions with the yard maker, checks them with test battles, takes real in-game pictures for the Review Desk and puts the chosen one in the game files.
---

# A yard for the Cinder Pit

**No hate symbols (owner, 31 Dec 2026):** follow notes/decisions/no-hate-symbols.md for every shape, mark and wall layout (swastika, SS or paired bolts, cross in a ring, rune letters...). Put the rule in every brief and prompt, and check the result large, at game size, mirrored, turned, and repeated side by side.

The maker is `server/scripts/pit/maker/` (its README explains it). Work in a worktree, from `server/`. One floor takes 10 seconds to half an hour (later floors are slower); run it in the background, at most eight at once.

## From the owner's words to a command

`bun scripts/pit/maker/make.ts --floor 23 --idea maze --harder 1 --seed 1 --out ../pit-shots/floor-23-v1.json`

- **Floor**: 1 to 40, the floors with a row in `server/scripts/pit/table.ts`. A later floor needs a new row first, and rows are the owner's: grill before adding one.
- **Idea**: `make.ts --ideas` lists them; `maze` lets the seed choose a design, `maze/lanes` names one. Nothing said: leave `--idea` out. An idea that is not there is new drawing work: add a design in `maker/ideas/`, do not bend another one.
- **Harder**: "a bit" = 1 (about an eighth more attacks), "much" = 2; easier = -1, -2.
- **Versions**: three, with `--seed 1`, `2`, `3`. If the owner named no idea, give each version another idea. When a command says it cannot make the floor, take the next seed.

## Rules (the checker holds most of them)

- The same yard for every player. One clear idea a floor; floors next to each other never share one.
- Inferno buildings only, no Map Room. No limit on numbers beyond what a phone can draw (`MOST` in `yard.ts`).
- The table comes first (owner, 31 Dec 2026: "top down, not bottom up"). Tower level and types, Compounds, defender level, Lab abilities and runes are exactly the floor's row in `table.ts`, and no column ever goes down. Difficulty is tuned only with the number and mix of towers, traps and how full the Compounds are.
- If a floor cannot be hard or easy enough that way, do not bend the row. Make it with `--nearest`, and tell the owner how far off it is and which cell would fix it.
- A full town on every floor.
- New yards, not copies: `scripts/pit/player-yards.local.json` (players' yards without names) must be there for the comparison. It never leaves this PC and is never committed. If the output says "NOT compared", the floor is not ready.
- Look at every wall outline for a shape nobody may see in the game (swastika, SS, a cross in a ring (Celtic cross), other hate symbols, rude shapes), also mirrored and turned by 45 and 90 degrees. Look at towers and town too, not only walls. The checker refuses four arms bent the same way (owner, 30 Dec: the old floor 4); your eyes do the rest.
- About 300 floors in the end, forty for each Under Hall (owner, 31 Dec 2026): 1-40 hall 4, 41-80 hall 5, up to 241-280 hall 10. A guide, never a lock. How hard each floor is: `server/scripts/pit/plan.ts`.
- A floor need not fall in one attack. Inside a forty the attacks only go up: after changing a floor, compare its attacks with both neighbours'.
- No dead ends: a player of that hall without Balthazar beats every floor, in about 10 attacks, 12 by floor 40. A new monster makes the next floors easier; it is never the only way.

## Check and show

1. `bun scripts/pit/check.ts <files> --players scripts/pit/player-yards.local.json --map` must say `rules: ok` and `difficulty: ok`.
2. Pictures (one test browser, 5 files at a time, about 10 s each): `cd ../web && node e2e/pit/shoot.ts ../pit-shots/floor-23-v*.json --width 1400`. `web/node_modules` must be the worktree's own, not a link.
3. Look at each one: straight rows, no lonely buildings, the idea readable at a glance. Drop what fails.
4. One Review Desk card (skill `review-desk`): the pictures, the idea and answer in plain words, and how many attacks each test player needed. Do not say which version you like until the owner has chosen.

## Into the game

Repeat the chosen command with `--save`. It writes `server/src/game-data/tribes/inferno/gauntlet/yard-NN.ts` and the index, in the Inferno yard editor's own format, so the owner can still change it there. `--save` overwrites: a floor the owner changed in the editor is lost, so ask first. Put the choice in `maker/ladder.ts` (idea, seed, harder, nearest), then run `bun test --isolate ./scripts/pit ./src/services/inferno/pit.test.ts ./src/services/inferno/pitFloors.test.ts`.

A new floor opens to players only when `PIT_FLOORS_OPEN` and its milestone in `server/src/config/PitConfig.ts` say so. Those numbers are the owner's (`review-desk/drafts/inferno-numbers.md`); never make them up.
