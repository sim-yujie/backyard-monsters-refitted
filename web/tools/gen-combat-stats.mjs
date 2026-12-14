/**
 * Regenerates the combat stats table for the shared rules module.
 *
 *   cd web && bun tools/gen-combat-stats.mjs
 *
 * Bun rather than Node, because this one imports the server's TypeScript stat
 * tables directly (`server/src/game-data/stats/`) so the monster and champion
 * props are re-emitted from the file that is already authoritative rather than
 * transcribed a second time. The other two generators stay on Node.
 *
 * Output is `web/src/game/combat/rules/combatStatsData.ts`, the source of truth
 * for the shared rules module; `tools/sync-combat-rules.mjs` copies it to
 * `server/src/game-rules/combat/` byte for byte
 * (`docs/design/server-combat.md` §3.2, §3.3).
 *
 * What it reads, and from where:
 *
 * | Table          | Source                                                   |
 * |----------------|----------------------------------------------------------|
 * | `TOWER_STATS`  | `YARD_PROPS.as`, the `"stats": [` block of 13 entries,    |
 * |                | and the Housing Bunker's from `INFERNOYARDPROPS.as`        |
 * | `BUILDING_HP`  | `YARD_PROPS.as`, the `"hp"` array of 137 of 140 entries,   |
 * |                | and the Housing Bunker's from `INFERNOYARDPROPS.as`        |
 * | `TRAP_STATS`   | `YARD_PROPS.as`, `damage[0]`, `size` and `hp[0]` of traps  |
 * | `MR2_CAPACITY` | `GLOBAL.as:682-683`, `:713`, the Map Room 2 overrides      |
 * | `OUTPOST_*`    | `OUTPOST_YARD_PROPS.as`: hp and capacity through the cost |
 * |                | generator's outpost rows (`server/src/game-data/          |
 * |                | buildingCosts.ts`), tower stats read here                 |
 * | `INFERNO_*`    | `INFERNOYARDPROPS.as`, the same way, through the cost     |
 * |                | generator's Inferno rows                                  |
 * | `FLYER_MODE`   | `client/scripts/BTOWER.as:25-35`                           |
 * | `GRID_COST`    | The `_gridCost = [...]` of each entry's `cls`, with        |
 * |                | `extends` followed until one is found                      |
 * | `MONSTER_PROPS`| `server/src/game-data/stats/monsterStats.ts`               |
 * | `CHAMPION_PROPS`| `server/src/game-data/stats/championStats.ts`             |
 *
 * Nothing here runs in the browser and nothing in `src/` imports it.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lineCounter, matchBrace, readIntArray, readPropsSource } from "./lib/props.mjs";
import { spurtzLadder } from "./lib/spurtz.mjs";
import { UNDER_HALL, underHallHp } from "./lib/infernoYard.mjs";
import { monsterStats } from "../../server/src/game-data/stats/monsterStats.ts";
import { championStats } from "../../server/src/game-data/stats/championStats.ts";
import {
  INFERNO_TRAIT_ROWS,
  OUTPOST_COST_ROWS,
  OUTPOST_TRAIT_ROWS,
} from "../../server/src/game-data/buildingCosts.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

const PROPS = resolve(repo, "client/scripts/YARD_PROPS.as");
const INFERNO_PROPS = resolve(repo, "client/scripts/INFERNOYARDPROPS.as");
const OUTPOST_PROPS = resolve(repo, "client/scripts/OUTPOST_YARD_PROPS.as");
const GLOBAL = resolve(repo, "client/scripts/GLOBAL.as");
const BTOWER = resolve(repo, "client/scripts/BTOWER.as");
const STRINGS = resolve(repo, "server/public/gamestage/assets/archived/en.v612.txt");
const SCRIPTS = resolve(repo, "client/scripts");
const OUT = resolve(here, "../src/game/combat/rules/combatStatsData.ts");

const { source } = readPropsSource(PROPS);
const lineOf = lineCounter(source);
const strings = JSON.parse(readFileSync(STRINGS, "utf8")).core;

/* ── The props entries ────────────────────────────────────────────────────── */

/**
 * Every `_yardProps` entry, in file order, keyed by the `"id"` that opens it.
 *
 * `gen-building-costs.mjs` anchors on `"costs"` because that is the field it
 * wants; this table needs entries that have no `costs` at all, so it anchors on
 * `"id"` instead and takes the span to the next one. No nested object in the
 * file spells `"id"`, so the two walks see the same 140 entries — an assertion
 * below keeps that true.
 *
 * As in the cost generator, an id that appears twice keeps its first entry,
 * matching the client's `_buildingProps[id - 1]` lookup.
 */
const readEntries = (source, lineOf) => {
  const hits = [...source.matchAll(/"id"\s*:\s*(\d+)/g)];
  const entries = [];
  const seen = new Set();
  for (let k = 0; k < hits.length; k++) {
    const id = Number(hits[k][1]);
    if (seen.has(id)) continue;
    seen.add(id);
    const start = hits[k].index;
    const end = k + 1 < hits.length ? hits[k + 1].index : source.length;
    const text = source.slice(start, end);
    const nameKey = /"name"\s*:\s*"([^"]*)"/.exec(text)?.[1] ?? "";
    entries.push({
      id,
      start,
      text,
      line: lineOf(start),
      lineOf,
      name: strings[nameKey] ?? nameKey.replaceAll("#", ""),
      kind: /"type"\s*:\s*"([^"]*)"/.exec(text)?.[1] ?? "",
      cls: /"cls"\s*:\s*([A-Za-z0-9_]+)/.exec(text)?.[1] ?? null,
      size: Number(/"size"\s*:\s*(\d+)/.exec(text)?.[1] ?? 0),
    });
  }
  return entries;
};

const entries = readEntries(source, lineOf);
if (entries.length !== 140) {
  throw new Error(`YARD_PROPS.as holds ${entries.length} entries, not the 140 this table expects`);
}

/* ── This project's own buildings ─────────────────────────────────────────── */

/**
 * Buildings Flash never had, from type 150 (`gen-building-costs.mjs`, "This
 * project's own buildings"). No props file holds them, so each is written here
 * in the props entry's own spelling and read by the same code as the rest.
 *
 * 150, the Observatory (beta 7 alliances; owner 10 Nov 2026: a normal building
 * in a battle, like the Map Room). A `special`, so a creep chooses it like any
 * other building, it counts towards the damage percentage, and it holds no
 * loot (it is not a harvester or a storage type). One level. Its health is the
 * Map Room's at level 2, the level it needs, 10,000 (`YARD_PROPS.as:1110`), a
 * placeholder the owner tunes later. Its props `size` is 120 and its pathing
 * rectangles those of the other 100 x 100 specials, the Monster Locker's
 * (`BUILDING8`), Yard Planner's and Hatchery's: a cost-10 outline with a
 * cost-200 middle, which a creep routes around. The yard's art row
 * (`web/src/game/yard/revampBuildings.ts`) carries the same health and size.
 */
const PROJECT_BUILDINGS = [
  {
    id: 150,
    name: "Observatory",
    kind: "special",
    size: 120,
    hp: [10000],
    gridCost: [
      [0, 0, 100, 100, 10],
      [10, 10, 80, 80, 200],
    ],
    gridLike: "BUILDING8",
  },
];
for (const building of PROJECT_BUILDINGS) {
  if (entries.some((one) => one.id === building.id)) {
    throw new Error(`YARD_PROPS.as already has a type ${building.id}`);
  }
  const text = `"id": ${building.id}, "type": "${building.kind}", "hp": [${building.hp.join(", ")}]`;
  entries.push({
    id: building.id,
    start: 0,
    text,
    line: 0,
    lineOf: () => 0,
    name: building.name,
    kind: building.kind,
    cls: null,
    size: building.size,
    project: building,
  });
}

/**
 * 151, the Gold Spurtz Cannon (beta 10, owner 30 Nov 2026): the middle tier of
 * the Spurtz Cannons a battle event clear pays and upgrades, plain (136) -> Gold
 * -> Black (137), between the two in strength. Flash never had it, so it is the plain
 * cannon's props entry under a new id (its class, `SpurtzCannon`, so the same
 * footprint, pathing and shells), with its own `stats` damage and shots and
 * its own `hp`, {@link GOLD_SPURTZ}. Range, rate, speed and splash are the
 * plain one's: Flash's Black differs from it only in damage (+50), shots (+5)
 * and health (+10%). The costs are `gen-building-costs.mjs`'s, the plain one's.
 *
 * GOLD_SPURTZ: the owner's pick a2 (desk event-reward-numbers, 30 Nov 2026),
 * halfway: damage +25, shots +3, health +5% over plain.
 */
const GOLD_SPURTZ = {
  id: 151,
  name: "Gold Spurtz Cannon",
  from: 136,
  damage: [305, 325, 345, 365, 385],
  shots: [13, 23, 33, 43, 53],
  hp: [15750, 23100, 31500, 50400, 63000],
};
{
  const plain = entries.find((one) => one.id === GOLD_SPURTZ.from);
  if (!plain || plain.cls !== "SpurtzCannon") throw new Error("YARD_PROPS.as has no Spurtz Cannon (136) for the Gold one to copy");
  if (entries.some((one) => one.id === GOLD_SPURTZ.id)) throw new Error(`YARD_PROPS.as already has a type ${GOLD_SPURTZ.id}`);
  let level = 0;
  const statsHit = /"stats"\s*:\s*\[/.exec(plain.text);
  const open = statsHit.index + statsHit[0].length - 1;
  const close = matchBrace(plain.text, open);
  const stats = plain.text.slice(open, close + 1).replace(/\{[^{}]*\}/g, (one) => {
    const at = level++;
    if (at >= GOLD_SPURTZ.damage.length) throw new Error("The Spurtz Cannon has more levels than GOLD_SPURTZ");
    return one
      .replace(/"damage"\s*:\s*\d+/, `"damage": ${GOLD_SPURTZ.damage[at]}`)
      .replace(/"shots"\s*:\s*\d+/, `"shots": ${GOLD_SPURTZ.shots[at]}`);
  });
  if (level !== GOLD_SPURTZ.damage.length) throw new Error("The Spurtz Cannon has fewer levels than GOLD_SPURTZ");
  const text = (plain.text.slice(0, open) + stats + plain.text.slice(close + 1))
    .replace(/"id"\s*:\s*136/, `"id": ${GOLD_SPURTZ.id}`)
    .replace(/"hp"\s*:\s*\[[^\]]*\]/, `"hp": [${GOLD_SPURTZ.hp.join(", ")}]`);
  // Line numbers cite the plain entry's: the text before its stats is the same length.
  const lineOf = (offset) => plain.lineOf(plain.start + offset);
  entries.push({ ...plain, id: GOLD_SPURTZ.id, start: 0, text, line: 0, lineOf, name: GOLD_SPURTZ.name, derived: plain });
}

const byId = new Map(entries.map((one) => [one.id, one]));

/* ── Inferno-only entries ─────────────────────────────────────────────────── */

/**
 * Types whose numbers live in the Inferno props table, not the main one.
 *
 * The Housing Bunker, 128, is an Inferno building. `YARD_PROPS.as:6857` keeps
 * only a stub for it, with `quantity: [0]` and no `stats` or `hp`, yet
 * `HOUSINGBUNKER` reads its dispatch range from
 * `GLOBAL._buildingProps[127].stats[level - 1].range` (`HOUSINGBUNKER.as:87`,
 * `:156`) and takes damage like any building. The table in force wherever one
 * stands is `INFERNOYARDPROPS.as`, whose entry carries both. Without them the
 * engine saw a bunker with no range and no health, which never sent a defender
 * (issue #143). Name, class and footprint still come from the main entry.
 *
 * The Inferno Cannon, 130, is the same case: `YARD_PROPS.as` keeps a stub with
 * `quantity: [0]` and no `stats` or `hp`, on which `BTOWER.Props` would throw
 * (`client/scripts/BTOWER.as:89-106`), yet 106 of them stand in the Descent and
 * Moloch yards (`server/src/game-data/tribes/inferno/molochTribes.ts`). Its
 * numbers are the Inferno entry's (`INFERNOYARDPROPS.as`, "Blast Tower").
 */
const INFERNO_ONLY = [128, 130];

const inferno = readPropsSource(INFERNO_PROPS).source;
const infernoById = new Map(
  readEntries(inferno, lineCounter(inferno)).map((one) => [one.id, one]),
);

/** Where an entry's `stats` and `hp` are read: its Inferno twin for {@link INFERNO_ONLY}. */
const numbersOf = (entry) => {
  if (!INFERNO_ONLY.includes(entry.id)) return entry;
  if (/"(stats|hp)"\s*:/.test(entry.text)) {
    throw new Error(`YARD_PROPS.as:${entry.line}: ${entry.id} now carries its own stats or hp`);
  }
  const twin = infernoById.get(entry.id);
  if (!twin) throw new Error(`INFERNOYARDPROPS.as has no entry ${entry.id}`);
  return { ...twin, file: "INFERNOYARDPROPS.as" };
};

/* ── Tower stats ──────────────────────────────────────────────────────────── */

/**
 * The `"stats": [ ... ]` block of one entry, one object per level.
 *
 * The keys are not the same across the fourteen entries that have one: the
 * two bunkers carry `range` alone, the Quake Tower and the Stronghold have
 * no `speed` or `splash`, the two Spurtz Cannons add `shots`, and the Siege
 * Works has `duration` and `radius` instead of a weapon at all. Rather than
 * fixing a shape, every numeric key present is emitted and the reader decides
 * what it needs, so a field the plan has not traced yet is still in the table.
 */
const readTowerStats = (entry, from = numbersOf(entry)) => {
  const hit = /"stats"\s*:\s*\[/.exec(from.text);
  if (!hit) return null;
  const open = hit.index + hit[0].length - 1;
  const body = from.text.slice(open, matchBrace(from.text, open) + 1);
  const levels = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "{") continue;
    const close = matchBrace(body, i);
    const one = body.slice(i, close + 1);
    i = close;
    const level = {};
    for (const field of one.matchAll(/"([a-zA-Z]+)"\s*:\s*(-?[\d.]+)/g)) {
      level[field[1]] = Number(field[2]);
    }
    levels.push(level);
  }
  if (levels.length === 0) throw new Error(`id ${entry.id}: empty "stats" block`);
  return { levels, line: from.lineOf(from.start + hit.index), file: from.file ?? "" };
};

const towers = [];
for (const entry of entries) {
  const stats = readTowerStats(entry);
  // A Spurtz Cannon fights at one fixed strength (`lib/spurtz.mjs`).
  if (stats) towers.push({ entry, ...stats, levels: spurtzLadder(entry.id, stats.levels) });
}

/* ── Health ladders ───────────────────────────────────────────────────────── */

const hp = [];
for (const entry of entries) {
  const from = numbersOf(entry);
  const values = readIntArray(from.text, "hp");
  if (values.length === 0) continue;
  const cite = from.file
    ? `, hp ${from.file}:${from.lineOf(from.start + /"hp"\s*:/.exec(from.text).index)}`
    : "";
  hp.push({ entry, values: spurtzLadder(entry.id, values), cite });
}

/* ── Traps ────────────────────────────────────────────────────────────────── */

/**
 * The two traps.
 *
 * `damage[0]` is the full-strength hit, `size` is the blast radius the client
 * passes to `Targeting.getCreepsInRange` and the denominator of its linear
 * falloff, `damage / size * (size - dist * 0.5)` (`client/scripts/BTRAP.as:98`,
 * `:106`), and `hp[0]` is what it takes to destroy one before it fires. A trap
 * has a single level, so each is a scalar rather than a ladder.
 */
const traps = entries
  .filter((entry) => entry.kind === "trap")
  .map((entry) => {
    const damage = readIntArray(entry.text, "damage");
    const health = readIntArray(entry.text, "hp");
    if (damage.length === 0 || health.length === 0 || !entry.size) {
      throw new Error(`YARD_PROPS.as:${entry.line}: trap ${entry.id} is missing damage, hp or size`);
    }
    return { entry, damage: damage[0], size: entry.size, hp: health[0] };
  });

if (traps.length !== 2) throw new Error(`Expected 2 trap entries, found ${traps.length}`);

/* ── Map Room 2 capacity overrides ────────────────────────────────────────── */

/**
 * Three `capacity` ladders Map Room 2 replaces.
 *
 * `GLOBAL.changeNotMaproom3SpecificBuildings()` shallow-copies the props table
 * and overwrites these whenever the account is not in Map Room 3
 * (`client/scripts/GLOBAL.as:716-746`), and this project runs Map Room 2 as the
 * default overworld. `gen-building-costs.mjs` reads the same function for the
 * cost changes and explicitly leaves these three out, because a bunker's room
 * and a flinger's payload are not resource amounts
 * (`gen-building-costs.mjs:158-167`); combat is where they belong.
 *
 * `_buildingProps` is indexed by `id - 1`, so indexes 4, 14 and 21 are ids 5,
 * 15 and 22. The values are transcribed rather than parsed — three AS3
 * statements, not table entries — and `verify` below re-reads the cited line
 * and fails the build if it moved or now says something else.
 */
const MR2_CAPACITY = [
  { id: 5, index: 4, line: 713, values: [500, 1000, 1750, 2250, 3000, 4000] }, // Flinger payload
  { id: 15, index: 14, line: 682, values: [200, 260, 320, 380, 450, 540] }, //     Monster Housing
  { id: 22, index: 21, line: 683, values: [380, 450, 540, 660, 800] }, //          Monster Bunker
];

const globalLines = readFileSync(GLOBAL, "utf8").split("\n");
for (const override of MR2_CAPACITY) {
  const text = globalLines[override.line - 1] ?? "";
  const expected = `_buildingProps[${override.index}].capacity = [${override.values.join(", ")}];`;
  if (!text.includes(expected)) {
    throw new Error(
      `GLOBAL.as:${override.line} no longer reads "${expected}" (id ${override.id}); ` +
        `re-read changeNotMaproom3SpecificBuildings().`,
    );
  }
}

/* ── Outposts ────────────────────────────────────────────────────────────── */

/**
 * The numbers an attack on a player's Map Room 2 outpost reads instead.
 *
 * `GLOBAL.SetBuildingProps` swaps the whole props table for
 * `OUTPOST_YARD_PROPS._outpostProps` whenever the yard is an outpost, for an
 * attacker as much as for the owner (`client/scripts/GLOBAL.as:716-723`); a
 * wild monster camp loads as a main yard (`MR2/PopupAttackA.as:122-123`) and
 * keeps the main table. The Map Room 2 overrides above apply on the main
 * branch only (`:724-747`).
 *
 * The health and capacity ladders are the cost generator's: `OUTPOST_TRAIT_ROWS`
 * and `OUTPOST_COST_ROWS` in `server/src/game-data/buildingCosts.ts`, which
 * `gen-building-costs.mjs` reads out of the same file, so the two tables cannot
 * drift apart. The tower `stats` blocks are not in that table and are read here.
 * Each ladder is re-read from the props file as well, and the build fails if
 * the two readings disagree.
 *
 * Only what differs from the main table is emitted for health and stats: the
 * core (200,000 health), and the laser, tesla, flak, railgun and bunker, whose
 * ladders stop at level 6 (the bunker at 4) with outpost-only top levels. A
 * type the outpost table leaves alone reads the main one. Capacity is emitted
 * whole, because the harvesters' buffers are a combat number only on an
 * outpost (`client/scripts/BRESOURCE.as:504-518`).
 */
const outpostSource = readPropsSource(OUTPOST_PROPS).source;
const outpostEntries = new Map(
  readEntries(outpostSource, lineCounter(outpostSource)).map((one) => [one.id, one]),
);

const mainHp = new Map(hp.map((one) => [one.entry.id, one.values]));
const mainStats = new Map(towers.map((one) => [one.entry.id, one.levels]));
const same = (one, other) => JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

const outpostHp = [];
const outpostTowers = [];
const outpostCapacity = [];
for (const [type, , ladder, , room] of OUTPOST_TRAIT_ROWS) {
  const entry = outpostEntries.get(type);
  const main = byId.get(type);
  if (!entry || !main) {
    throw new Error(`OUTPOST_YARD_PROPS.as: no entry ${type} to match its trait row`);
  }
  const read = readIntArray(entry.text, "hp");
  if (!same(read, ladder)) {
    throw new Error(
      `OUTPOST_YARD_PROPS.as:${entry.line}: hp reads [${read}] here, [${ladder}] in buildingCosts.ts`,
    );
  }
  if (ladder.length > 0 && !same(ladder, mainHp.get(type))) {
    outpostHp.push({ entry, main, values: ladder });
  }
  const stats = readTowerStats(entry, { ...entry, file: "OUTPOST_YARD_PROPS.as" });
  if (stats && !same(stats.levels, mainStats.get(type))) {
    outpostTowers.push({ entry, main, ...stats });
  }
  if (room.length > 0) outpostCapacity.push({ entry, main, values: room });
}
for (const [type, , , , , , stats] of OUTPOST_COST_ROWS) {
  if (!stats) continue;
  const entry = outpostEntries.get(type);
  const main = byId.get(type);
  if (!entry || !main) {
    throw new Error(`OUTPOST_YARD_PROPS.as: no entry ${type} to match its cost row`);
  }
  const read = readIntArray(entry.text, "capacity");
  if (!same(read, stats.capacity)) {
    throw new Error(
      `OUTPOST_YARD_PROPS.as:${entry.line}: capacity reads [${read}] here, ` +
        `[${stats.capacity}] in buildingCosts.ts`,
    );
  }
  outpostCapacity.push({ entry, main, values: stats.capacity });
}
outpostCapacity.sort((one, other) => one.entry.id - other.entry.id);

if (!outpostHp.some((one) => one.entry.id === 112)) {
  throw new Error("OUTPOST_YARD_PROPS.as: the outpost core (112) has no health ladder");
}
for (const type of [1, 2, 3, 4]) {
  if (!outpostCapacity.some((one) => one.entry.id === type)) {
    throw new Error(`OUTPOST_YARD_PROPS.as: harvester ${type} has no capacity ladder`);
  }
}

/* ── Inferno ─────────────────────────────────────────────────────────────── */

/**
 * The numbers a battle on an Inferno yard reads instead.
 *
 * `GLOBAL.SetBuildingProps` swaps the whole props table for
 * `INFERNOYARDPROPS._infernoYardProps` whenever the yard is an Inferno yard
 * (`client/scripts/GLOBAL.as:718-719`): a player's, or a Moloch tribe's on the
 * Inferno map, both of which load with `EnumYardType.INFERNO_YARD`
 * (`com/monsters/maproom_inferno/PlayerHandler.as:333`). The Descent is fought
 * from the main yard and keeps the main table, with the two Inferno-only stubs
 * above filled in.
 *
 * As for outposts, the health ladders and capacities are the cost generator's
 * (`INFERNO_TRAIT_ROWS`), re-read here and compared, and only what differs from
 * the main table is emitted for health and stats: the Quake Tower's level 6
 * (48,000 here, 34,000 on the main table), and the Inferno's own ladders for
 * the shared ids (the Under Hall, harvesters, walls, the Sharpshooter, ...).
 * Capacity is emitted for the Housing Bunker, the one unblocked type with a
 * monster room.
 */
const infernoHp = [];
const infernoTowers = [];
const infernoCapacity = [];
for (const [type, blocked, ladder, , room] of INFERNO_TRAIT_ROWS) {
  const entry = infernoById.get(type);
  const main = byId.get(type);
  if (!entry || !main) {
    throw new Error(`INFERNOYARDPROPS.as: no entry ${type} to match its trait row`);
  }
  // The Under Hall's levels 7-10 are beta 12's (`lib/infernoYard.mjs`), on top of Flash's six.
  const flashHp = readIntArray(entry.text, "hp");
  const read = type === UNDER_HALL ? underHallHp(flashHp, `INFERNOYARDPROPS.as:${entry.line}`) : flashHp;
  if (!same(read, ladder)) {
    throw new Error(
      `INFERNOYARDPROPS.as:${entry.line}: hp reads [${read}] here, [${ladder}] in buildingCosts.ts`,
    );
  }
  if (ladder.length > 0 && !same(ladder, mainHp.get(type))) {
    infernoHp.push({ entry, main, values: ladder });
  }
  const stats = readTowerStats(entry, { ...entry, file: "INFERNOYARDPROPS.as" });
  if (stats && !same(stats.levels, mainStats.get(type))) {
    infernoTowers.push({ entry, main, ...stats });
  }
  if (!blocked && room.length > 0) infernoCapacity.push({ entry, main, values: room });
}

for (const type of INFERNO_ONLY) {
  if (!mainStats.has(type) || !mainHp.has(type)) {
    throw new Error(`INFERNOYARDPROPS.as: Inferno-only type ${type} has no stats or hp`);
  }
}
if (!infernoCapacity.some((one) => one.entry.id === 128)) {
  throw new Error("INFERNOYARDPROPS.as: the Housing Bunker (128) has no capacity ladder");
}

/* ── Flyer mode ───────────────────────────────────────────────────────────── */

/**
 * `BTOWER._targetFlyerMode`: whether a tower can shoot at flying creeps.
 *
 * 0 is ground only, 1 is both, 2 is air only — the client tests it twice, once
 * to refuse a flying target outright and once to pick the firing animation
 * (`BTOWER.as:165`, `:390`). Parsed from the object literal rather than
 * transcribed, with the declaration line asserted so a move is noticed.
 */
const readFlyerMode = () => {
  const text = readFileSync(BTOWER, "utf8");
  const lines = text.split("\n");
  const DECLARED = 25; // BTOWER.as:25-35
  if (!(lines[DECLARED - 1] ?? "").includes("_targetFlyerMode:Object = {")) {
    throw new Error(`BTOWER.as:${DECLARED} no longer declares _targetFlyerMode; re-read the class.`);
  }
  const open = text.indexOf("{", text.indexOf("_targetFlyerMode"));
  const body = text.slice(open, matchBrace(text, open) + 1);
  const modes = [...body.matchAll(/"(\d+)"\s*:\s*([012])/g)].map((one) => [
    Number(one[1]),
    Number(one[2]),
  ]);
  if (modes.length === 0) throw new Error("BTOWER._targetFlyerMode parsed empty");
  return modes.sort((a, b) => a[0] - b[0]);
};

const flyerMode = readFlyerMode();

/* ── Grid costs ───────────────────────────────────────────────────────────── */

/**
 * The pathing cost rectangles a building stamps onto the grid.
 *
 * Every building class declares `_gridCost` as `[[new Rectangle(x, y, w, h),
 * cost], ...]` in its constructor and `PATHING.RegisterBuilding` adds each
 * rectangle's cost to the cells it covers (`client/scripts/BUILDING17.as:14`,
 * `BUILDING20.as:19`; `com/monsters/pathing/PATHING.as:158-159`). Three things
 * make reading them less than a one-line regex:
 *
 * 1. **The class is not named after the type.** A props entry names its class
 *    in `"cls"`, and thirteen of them are not `BUILDING<id>` — `HOUSINGBUNKER`,
 *    `SpurtzCannon`, `GuardTower`, `SiegeLab` and so on — so the `cls` field is
 *    the lookup, not the id.
 * 2. **Several classes inherit it.** `BUILDING13` and `BUILDING16` extend
 *    `HatcheryBase`, `BlackSpurtzCannon` extends `SpurtzCannon`, `SiegeFactory`
 *    and `SiegeLab` extend `SiegeBuilding`, `BTOTEM` extends `BDECORATION`, so
 *    the walk follows `extends` until an assignment turns up.
 * 3. **Two are not literals.** `BDECORATION` sizes its rectangle from the
 *    entry's own `size` prop (`BDECORATION.as:22-26`), and `BUILDING14` picks
 *    between an Inferno and a main-yard rectangle with a ternary
 *    (`BUILDING14.as:19`). The first is substituted per entry, the second takes
 *    the main-yard branch because this project runs Map Room 2.
 *
 * The traps resolve to nothing, which is correct: `BTRAP` declares no
 * `_gridCost`, so a trap is invisible to pathing and a creep walks over it.
 */
const classFile = (name) => {
  for (const candidate of [
    `${SCRIPTS}/${name}.as`,
    `${SCRIPTS}/com/monsters/siege/${name}.as`,
    `${SCRIPTS}/com/monsters/monsters/${name}.as`,
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
};

/** The `? a : b` branches of one expression, split at depth zero. */
const ternaryBranches = (text) => {
  let depth = 0;
  let question = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === "?" && depth === 0 && question < 0) question = i;
    else if (c === ":" && depth === 0 && question >= 0) {
      return [text.slice(question + 1, i), text.slice(i + 1)];
    }
  }
  return null;
};

const parseRects = (text, size) => {
  const pattern = /new Rectangle\(\s*([-\w]+)\s*,\s*([-\w]+)\s*,\s*([-\w]+)\s*,\s*([-\w]+)\s*\)\s*,\s*(-?\d+)/g;
  const rects = [];
  for (const hit of text.matchAll(pattern)) {
    const numbers = hit.slice(1, 5).map((one) => (/^-?\d+$/.test(one) ? Number(one) : size));
    if (numbers.some((one) => !Number.isFinite(one))) return null;
    rects.push([...numbers, Number(hit[5])]);
  }
  return rects.length > 0 ? rects : null;
};

const gridCostOf = (entry) => {
  const chain = [];
  let name = entry.cls;
  while (name && name !== "null" && chain.length < 8) {
    const path = classFile(name);
    if (!path) return { rects: null, chain };
    chain.push(name);
    const text = readFileSync(path, "utf8");
    const hit = /_gridCost\s*=\s*([^\n]+)/.exec(text);
    if (hit) {
      const branches = ternaryBranches(hit[1]);
      // The main-yard branch: this project runs Map Room 2, and the Inferno
      // yard has its own props file anyway (`BUILDING14.as:19`).
      const rhs = branches ? branches[1] : hit[1];
      return { rects: parseRects(rhs, entry.size), chain, ternary: Boolean(branches) };
    }
    name = /public class\s+\w+\s+extends\s+(\w+)/.exec(text)?.[1] ?? null;
  }
  return { rects: null, chain };
};

const gridCosts = [];
for (const entry of entries) {
  if (entry.project) {
    gridCosts.push({ entry, rects: entry.project.gridCost, cls: `${entry.project.gridLike}'s shape` });
    continue;
  }
  const { rects, chain, ternary } = gridCostOf(entry);
  if (rects) gridCosts.push({ entry, rects, cls: chain[chain.length - 1], ternary });
}

/**
 * A wall's inner rectangle is priced by its level, not by the table.
 *
 * `BFOUNDATION.SetProps` rewrites `_gridCost[1][1]` to `100 + level * 25` for
 * type 17 (`client/scripts/BFOUNDATION.as:3150-3152`), so the 200 the class
 * constructor sets is never what a placed wall costs. Type 18 never reaches
 * this: the loader rewrites it to `t: 17, l: 2` (`BASE.as:1523-1526`).
 */
const WALL_GRID_FORMULA = { id: 17, rect: 1, base: 100, perLevel: 25, line: 3151 };

const foundationLines = readFileSync(resolve(SCRIPTS, "BFOUNDATION.as"), "utf8").split("\n");
{
  const text = foundationLines[WALL_GRID_FORMULA.line - 1] ?? "";
  const expected = `this._gridCost[1][1] = 100 + this._lvl.Get() * 25;`;
  if (!text.includes(expected)) {
    throw new Error(
      `BFOUNDATION.as:${WALL_GRID_FORMULA.line} no longer reads "${expected}"; ` +
        `re-read SetProps() for the wall grid cost.`,
    );
  }
}

/* ── Monsters and champions ───────────────────────────────────────────────── */

/**
 * The combat-relevant half of the server's monster props, re-emitted.
 *
 * The server's `monsterStats.ts` is already authoritative — `validateAttack`
 * bans a client whose declared stats differ from it
 * (`server/src/services/maproom/validateAttack.ts:25-91`) — so the shared
 * module copies rather than re-derives, and `combatStatsData.test.ts` asserts
 * the copy still equals the source key for key. The training and hatching
 * ladders (`cTime`, `cResource`, `hTime`, `hResource`) are economy, not combat,
 * and stay out. `mr3MonsterStats` is not emitted: Map Room 3 is out of scope
 * (`docs/design/server-combat.md` §1.4).
 */
const MONSTER_KEYS = [
  "speed",
  "health",
  "damage",
  "range",
  "attackDelay",
  "targetGroup",
  "bucket",
  "cStorage",
  "explode",
  "splits",
  "zombieHealthMultiplier",
  "zombieSpeedMultiplier",
  "zombieDamageMultiplier",
  "resurrectCooldown",
];

/**
 * `movement` and `pathing` of one creature as `CREATURELOCKER.as` spells them,
 * read from the entry's head (everything before its `"props"` block).
 *
 * The server table is copied rather than re-derived, but these two strings are
 * what makes a creep fly, burrow or jump (`CreepBase.as:67`), and the server
 * copy once lacked them for every flyer, so Teratorns walked (issue #58). The
 * generator refuses to emit a table that disagrees with the Flash client.
 */
const LOCKER = readFileSync(resolve(SCRIPTS, "CREATURELOCKER.as"), "utf8");
const flashMovement = (id) => {
  const open = new RegExp(`"${id}"\\s*:\\s*\\{`).exec(LOCKER);
  if (!open) throw new Error(`CREATURELOCKER.as has no "${id}" entry`);
  const rest = LOCKER.slice(open.index);
  const head = rest.slice(0, rest.indexOf('"props"'));
  return {
    movement: /"movement"\s*:\s*"([^"]*)"/.exec(head)?.[1],
    pathing: /"pathing"\s*:\s*"([^"]*)"/.exec(head)?.[1],
  };
};

/**
 * The revamp's own monsters, with no `CREATURELOCKER.as` entry to check their
 * movement against (beta 12: Gobbard, IC9, a walking mortar).
 */
const REVAMP_MONSTERS = new Set(["IC9"]);

for (const [id, stat] of Object.entries(monsterStats)) {
  if (REVAMP_MONSTERS.has(id)) continue;
  const flash = flashMovement(id);
  if (flash.movement !== stat.movement || flash.pathing !== stat.pathing) {
    throw new Error(
      `monsterStats.${id} has movement ${stat.movement} / pathing ${stat.pathing}, ` +
        `CREATURELOCKER.as says ${flash.movement} / ${flash.pathing}`,
    );
  }
}

const monsters = Object.entries(monsterStats).map(([id, stat]) => {
  const props = {};
  for (const key of MONSTER_KEYS) {
    if (Array.isArray(stat.props[key])) props[key] = stat.props[key];
  }
  return { id, movement: stat.movement, pathing: stat.pathing, props };
});

/**
 * The champions, with the three power-level bonus tiers.
 *
 * `t` is the numeric type an `attackerchampion` entry carries, which is how the
 * audit matches a submitted champion to the stored one
 * (`docs/design/server-combat.md` §2.5). `bonusFeedShiny` and `bonusFeedTime`
 * are feeding economy and stay out; the other five bonus arrays are three
 * entries long, one per power level.
 */
const CHAMPION_KEYS = [
  "speed",
  "health",
  "damage",
  "range",
  "buffs",
  "buffRadius",
  "bucket",
  "targetGroup",
  "movement",
  "attack",
  "bonusSpeed",
  "bonusHealth",
  "bonusDamage",
  "bonusRange",
  "bonusBuffs",
];

const champions = Object.entries(championStats).map(([id, stat]) => {
  const props = {};
  for (const key of CHAMPION_KEYS) {
    if (Array.isArray(stat.props[key])) props[key] = stat.props[key];
  }
  return { id, t: stat.t, name: stat.name, props };
});

/* ── Emit ─────────────────────────────────────────────────────────────────── */

const LIMIT = 100;

/** `items` joined onto as few lines of at most 100 columns as they fit on. */
const pack = (items, indent) => {
  const lines = [];
  let line = "";
  for (const item of items) {
    const next = line ? `${line} ${item}` : item;
    if (line && indent.length + next.length > LIMIT) {
      lines.push(indent + line);
      line = item;
    } else {
      line = next;
    }
  }
  if (line) lines.push(indent + line);
  return lines.join("\n");
};

/** `{ range: 160, damage: 20 }`, keys in the order the props file spells them. */
const object = (fields) =>
  `{ ${Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ")} }`;

const comment = (entry, extra = "") =>
  `  // ${entry.id} ${entry.name}${entry.kind ? ` (${entry.kind})` : ""} ` +
  `— ${
    entry.project
      ? "this project's own (gen-combat-stats.mjs)"
      : entry.derived
        ? `YARD_PROPS.as:${entry.derived.line}'s copy`
        : `YARD_PROPS.as:${entry.line}`
  }` +
  extra;

const towerRows = towers
  .map(
    (one) =>
      `${comment(one.entry, `, stats ${one.file}:${one.line}`)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.levels.map((level) => `${object(level)},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

const hpRows = hp
  .map(
    (one) =>
      `${comment(one.entry, one.cite)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.values.map((value) => `${value},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

const trapRows = traps
  .map(
    (one) =>
      `${comment(one.entry)}\n` +
      `  ${one.entry.id}: ${object({ damage: one.damage, size: one.size, hp: one.hp })},`,
  )
  .join("\n");

const capacityRows = MR2_CAPACITY.sort((a, b) => a.id - b.id)
  .map(
    (one) =>
      `${comment(byId.get(one.id), `, Map Room 2 override GLOBAL.as:${one.line}`)}\n` +
      `  ${one.id}: [${one.values.join(", ")}],`,
  )
  .join("\n");

/** A row comment for an outpost ladder: the main entry's name and class, the outpost line. */
const outpostComment = (one, extra = "") =>
  `  // ${one.entry.id} ${one.main.name}${one.main.kind ? ` (${one.main.kind})` : ""} ` +
  `— OUTPOST_YARD_PROPS.as:${one.entry.line}${extra}`;

const outpostHpRows = outpostHp
  .map(
    (one) =>
      `${outpostComment(one)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.values.map((value) => `${value},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

const outpostTowerRows = outpostTowers
  .map(
    (one) =>
      `${outpostComment(one, `, stats :${one.line}`)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.levels.map((level) => `${object(level)},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

/** A row comment for an Inferno ladder: the main entry's name and class, the Inferno line. */
const infernoComment = (one, extra = "") =>
  `  // ${one.entry.id} ${one.main.name}${one.main.kind ? ` (${one.main.kind})` : ""} ` +
  `— INFERNOYARDPROPS.as:${one.entry.line}${extra}`;

const infernoHpRows = infernoHp
  .map(
    (one) =>
      `${infernoComment(one)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.values.map((value) => `${value},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

const infernoTowerRows = infernoTowers
  .map(
    (one) =>
      `${infernoComment(one, `, stats :${one.line}`)}\n` +
      `  ${one.entry.id}: [\n` +
      pack(
        one.levels.map((level) => `${object(level)},`),
        "    ",
      ) +
      `\n  ],`,
  )
  .join("\n");

const infernoCapacityRows = infernoCapacity
  .map((one) => `${infernoComment(one)}\n  ${one.entry.id}: [${one.values.join(", ")}],`)
  .join("\n");

const outpostCapacityRows = outpostCapacity
  .map((one) => `${outpostComment(one)}\n  ${one.entry.id}: [${one.values.join(", ")}],`)
  .join("\n");

const flyerRows = pack(
  flyerMode.map(([type, mode]) => `${type}: ${mode},`),
  "  ",
);

const gridRows = gridCosts
  .map((one) => {
    const rects = one.rects.map((rect) => `[${rect.join(", ")}]`);
    const head = `${comment(one.entry, ` via ${one.cls}${one.ternary ? " (main-yard branch)" : ""}`)}\n`;
    const flat = `  ${one.entry.id}: [${rects.join(", ")}],`;
    if (flat.length <= LIMIT) return head + flat;
    return `${head}  ${one.entry.id}: [\n${pack(
      rects.map((rect) => `${rect},`),
      "    ",
    )}\n  ],`;
  })
  .join("\n");

const propsBlock = (props, indent) =>
  Object.entries(props)
    .map(([key, values]) => {
      const body = values.map((one) => JSON.stringify(one)).join(", ");
      const flat = `${indent}${key}: [${body}],`;
      if (flat.length <= LIMIT) return flat;
      return (
        `${indent}${key}: [\n` +
        pack(
          values.map((one) => `${JSON.stringify(one)},`),
          `${indent}  `,
        ) +
        `\n${indent}],`
      );
    })
    .join("\n");

const monsterRows = monsters
  .map((one) => {
    const root = [
      one.movement === undefined ? null : `    movement: ${JSON.stringify(one.movement)},`,
      one.pathing === undefined ? null : `    pathing: ${JSON.stringify(one.pathing)},`,
    ].filter(Boolean);
    return (
      `  ${one.id}: {\n` +
      (root.length > 0 ? `${root.join("\n")}\n` : "") +
      `    props: {\n${propsBlock(one.props, "      ")}\n    },\n` +
      `  },`
    );
  })
  .join("\n");

const championRows = champions
  .map(
    (one) =>
      `  // ${one.id} ${one.name}\n` +
      `  ${one.id}: {\n` +
      `    t: ${one.t},\n` +
      `    name: ${JSON.stringify(one.name)},\n` +
      `    props: {\n${propsBlock(one.props, "      ")}\n    },\n` +
      `  },`,
  )
  .join("\n");

const sizeRows = pack(
  entries
    .filter((entry) => entry.size > 0)
    .sort((a, b) => a.id - b.id)
    .map((entry) => `${entry.id}: ${entry.size},`),
  "  ",
);

const towerKeys = [...new Set(towers.flatMap((one) => one.levels.flatMap(Object.keys)))];

const body = `/**
 * Combat stats, one table per kind of number. GENERATED — do not edit by hand.
 *
 * Regenerate with \`bun tools/gen-combat-stats.mjs\` from \`web/\`, then
 * \`node tools/sync-combat-rules.mjs\` to copy this directory to
 * \`server/src/game-rules/combat/\`. Sources are cited per row: the Flash
 * client's \`client/scripts/YARD_PROPS.as\` for everything a building carries
 * (\`INFERNOYARDPROPS.as\` for the Housing Bunker's range and health),
 * \`BTOWER.as\` for the flyer table, each building class's \`_gridCost\` for the
 * pathing rectangles, the Map Room 2 overrides in \`GLOBAL.as\`, and the
 * server's own \`game-data/stats/\` for the monsters and champions.
 *
 * This file imports nothing, because the shared rules module may not
 * (\`docs/design/server-combat.md\` §3.2): the server loads it under Bun with no
 * build step and the web client bundles the same bytes for the Wild Monster
 * Baiter, so a disagreement between the two would be a battle the player
 * watched and the server refused.
 *
 * Every ladder is indexed by level minus one. Reading one is \`stats.ts\`'s job,
 * including the clamp the client applies to a level past the end of an array
 * (\`client/scripts/CREATURES.as:75-81\`); nothing here interprets a number.
 */

/**
 * One level of a tower's \`stats\` block.
 *
 * The fourteen entries that carry one do not agree on the keys: the two
 * bunkers have \`range\` alone, the Quake Tower and the Stronghold have no
 * \`speed\` or \`splash\`, the two Spurtz Cannons add \`shots\`, and the Siege
 * Works has \`duration\` and \`radius\` rather than a weapon. Every key the props
 * file spells is kept, so the fields are
 * ${towerKeys.map((key) => `\`${key}\``).join(", ")}.
 *
 * \`range\` is in yard units, \`damage\` is per shot before fortification and
 * armour (\`client/scripts/BFOUNDATION.as:508-512\`), \`rate\` is the re-arm in
 * slow ticks — the tower waits \`rate * 2\` fast ticks (\`BTOWER.as:179\`) —
 * \`speed\` is the projectile's, and \`splash\` is the blast radius on impact.
 */
export interface TowerLevelStats {
${towerKeys.map((key) => `  readonly ${key}?: number;`).join("\n")}
}

/**
 * Per tower type, one entry per level (\`YARD_PROPS.as\`, \`"stats"\`).
 *
 * The Housing Bunker, 128, is an Inferno building with only a stub in the main
 * table; its ranges are \`INFERNOYARDPROPS.as\`'s, which is the table
 * \`HOUSINGBUNKER.as:156\` reads from wherever one stands (issue #143).
 */
export const TOWER_STATS: Readonly<Record<number, readonly TowerLevelStats[]>> = {
${towerRows}
};

/**
 * Every type's health ladder, \`hp[level - 1]\` (\`YARD_PROPS.as\`, \`"hp"\`).
 *
 * ${hp.length} of the ${entries.length} entries have one; the rest are
 * placeholders and decorations that never take damage. The Housing Bunker's is
 * \`INFERNOYARDPROPS.as\`'s, as its range is. The Observatory, 150, is this
 * project's own building, with no props entry: its one level is the Map Room's
 * level 2 health, a placeholder (\`gen-combat-stats.mjs\`, "This project's own
 * buildings").
 */
export const BUILDING_HP: Readonly<Record<number, readonly number[]>> = {
${hpRows}
};

/** A trap's one-shot blast (\`client/scripts/BTRAP.as:98\`, \`:106\`). */
export interface TrapStats {
  /** Full-strength damage at the centre, \`YARD_PROPS.as\` \`"damage"[0]\`. */
  readonly damage: number;
  /** The blast radius, and the denominator of the linear falloff. */
  readonly size: number;
  /** What it takes to destroy the trap before it fires. */
  readonly hp: number;
}

/** The Booby Trap and the Heavy Trap. Both have a single level. */
export const TRAP_STATS: Readonly<Record<number, TrapStats>> = {
${trapRows}
};

/**
 * The three \`capacity\` ladders Map Room 2 replaces, \`capacity[level - 1]\`.
 *
 * \`GLOBAL.changeNotMaproom3SpecificBuildings()\` overwrites these whenever the
 * account is not in Map Room 3, and this project runs Map Room 2 as the default
 * overworld. The cost table deliberately carries none of them, because a
 * bunker's room and a flinger's payload are not resource amounts
 * (\`web/tools/gen-building-costs.mjs:158-167\`).
 */
export const MR2_CAPACITY: Readonly<Record<number, readonly number[]>> = {
${capacityRows}
};

/**
 * An outpost's own health ladders, \`hp[level - 1]\`, where they differ from
 * {@link BUILDING_HP}.
 *
 * \`GLOBAL.SetBuildingProps\` reads \`OUTPOST_YARD_PROPS.as\` for a player's Map
 * Room 2 outpost (\`client/scripts/GLOBAL.as:716-723\`), the attacker's view of
 * it included. The core (112) has health only here: the main table gives it
 * none, so without this row it could never be hit. The railgun's level 6 reads
 * 13,200, below its level 5; that is what Flash ran. A type with no row reads
 * the main ladder.
 */
export const OUTPOST_BUILDING_HP: Readonly<Record<number, readonly number[]>> = {
${outpostHpRows}
};

/**
 * An outpost's own tower \`stats\`, where they differ from {@link TOWER_STATS}.
 *
 * The laser, tesla, flak, railgun and bunker stop at level 6 (the bunker at 4),
 * and each top level is the outpost's own. A type with no row reads the main
 * block.
 */
export const OUTPOST_TOWER_STATS: Readonly<Record<number, readonly TowerLevelStats[]>> = {
${outpostTowerRows}
};

/**
 * Every \`capacity\` ladder of the outpost table a battle reads,
 * \`capacity[level - 1]\`.
 *
 * The four harvesters, whose buffer an attack on an outpost is given half of,
 * or a quarter when damaged (\`client/scripts/BRESOURCE.as:504-518\`), and the
 * Flinger, Housing and Bunker, which carry their own ladders in the outpost
 * table.
 */
export const OUTPOST_CAPACITY: Readonly<Record<number, readonly number[]>> = {
${outpostCapacityRows}
};

/**
 * An Inferno yard's own health ladders, \`hp[level - 1]\`, where they differ
 * from {@link BUILDING_HP}.
 *
 * \`GLOBAL.SetBuildingProps\` reads \`INFERNOYARDPROPS.as\` for an Inferno yard
 * (\`client/scripts/GLOBAL.as:718-719\`), a player's or a Moloch tribe's on the
 * Inferno map. A Descent yard is fought as an Inferno yard too, so it reads
 * this table (\`docs/design/inferno.md\` §2.4). A type with no row reads the
 * main ladder.
 */
export const INFERNO_BUILDING_HP: Readonly<Record<number, readonly number[]>> = {
${infernoHpRows}
};

/**
 * An Inferno yard's own tower \`stats\`, where they differ from
 * {@link TOWER_STATS}. A type with no row reads the main block.
 */
export const INFERNO_TOWER_STATS: Readonly<Record<number, readonly TowerLevelStats[]>> = {
${infernoTowerRows}
};

/**
 * The Housing Bunker's monster room on an Inferno yard, \`capacity[level - 1]\`
 * (\`INFERNOYARDPROPS.as\`; 780 at level 4, owner decision R11).
 */
export const INFERNO_CAPACITY: Readonly<Record<number, readonly number[]>> = {
${infernoCapacityRows}
};

/**
 * Which creeps a tower may shoot at: 0 ground only, 1 both, 2 air only.
 *
 * \`BTOWER._targetFlyerMode\` (\`client/scripts/BTOWER.as:25-35\`), read twice by
 * the client — once to refuse a flying target and once to pick the firing
 * animation (\`:165\`, \`:390\`). A tower type absent from this table is ground
 * only, which is what the client's truthiness test on a missing key means.
 */
export const FLYER_MODE: Readonly<Record<number, 0 | 1 | 2>> = {
${flyerRows}
};

/** One pathing cost rectangle: \`[x, y, w, h, cost]\` in yard units. */
export type GridCostRect = readonly [x: number, y: number, w: number, h: number, cost: number];

/**
 * What each type stamps onto the pathing grid.
 *
 * Read from the \`_gridCost\` of the class the props entry names in \`"cls"\`,
 * following \`extends\` when the class inherits it. \`PATHING.RegisterBuilding\`
 * adds each rectangle's cost to the cells it covers, so a creep routes around
 * the expensive middle of a building rather than through it
 * (\`client/scripts/com/monsters/pathing/PATHING.as:158-159\`).
 *
 * The traps have no row, which is correct: \`BTRAP\` declares no \`_gridCost\`,
 * so a trap is invisible to pathing and a creep walks straight over it.
 */
export const GRID_COST: Readonly<Record<number, readonly GridCostRect[]>> = {
${gridRows}
};

/** A rectangle whose cost is a function of the building's level, not a constant. */
export interface GridCostFormula {
  /** Index into this type's {@link GRID_COST} row. */
  readonly rect: number;
  readonly base: number;
  readonly perLevel: number;
}

/**
 * The wall, whose inner rectangle is priced by level.
 *
 * \`BFOUNDATION.SetProps\` rewrites \`_gridCost[1][1]\` to \`100 + level * 25\` for
 * type 17 (\`client/scripts/BFOUNDATION.as:${WALL_GRID_FORMULA.line}\`), so the ${
   gridCosts.find((one) => one.entry.id === 17)?.rects[1]?.[4]
 } the
 * class constructor sets is never what a placed wall costs. Type 18 never
 * reaches it: the loader rewrites type 18 to \`t: 17, l: 2\`
 * (\`client/scripts/BASE.as:1523-1526\`).
 */
export const GRID_COST_FORMULA: Readonly<Record<number, GridCostFormula>> = {
  ${WALL_GRID_FORMULA.id}: { rect: ${WALL_GRID_FORMULA.rect}, base: ${WALL_GRID_FORMULA.base}, perLevel: ${WALL_GRID_FORMULA.perLevel} },
};

/**
 * Every type's props \`size\`, which the client keeps as \`BFOUNDATION._size\`
 * (\`client/scripts/BFOUNDATION.as:659\`).
 *
 * A build-menu size class for most buildings, but also the width of the
 * ellipse the client stands in for a building's body whenever it asks whether
 * a blast reaches it: a resource bomb (\`ResourceBomb.as\`) and a drop zone's
 * overlap test (\`BASE.BuildingOverlap\`, \`BASE.as:4964-4993\`) both do. A type
 * absent from the table has no \`size\` in its props entry.
 */
export const PROPS_SIZE: Readonly<Record<number, number>> = {
${sizeRows}
};

/**
 * The combat half of a monster's props, indexed by level minus one.
 *
 * Copied from \`server/src/game-data/stats/monsterStats.ts\`, which is already
 * what the attack gate checks a client's declared stats against
 * (\`server/src/services/maproom/validateAttack.ts:25-91\`). The training and
 * hatching ladders are economy and stay out.
 */
export interface MonsterCombatProps {
  /** Yard units per slow tick, before the two halvings \`stats.ts\` applies. */
  readonly speed?: readonly number[];
  readonly health?: readonly number[];
  readonly damage?: readonly number[];
  /** Absent means melee, which the client reads as a range of 1 (\`CreepBase.as:112-114\`). */
  readonly range?: readonly number[];
  /** Fast ticks between swings; absent means 60 (\`CreepBase.as:108-111\`). */
  readonly attackDelay?: readonly number[];
  /** 1 all, 2 walls, 3 resources, 4 towers, 5 monsters, 6 champions. */
  readonly targetGroup?: readonly number[];
  /** Flinger payload units one of these costs. */
  readonly bucket?: readonly number[];
  /** Housing space one of these takes. */
  readonly cStorage?: readonly number[];
  /** Present and 1 on a creep that dies on its own blast (\`CreepBase.as:896-898\`). */
  readonly explode?: readonly number[];
  /** How many children a Slimeattikus leaves (\`creeps/Slimeattikus.as:11-13\`). */
  readonly splits?: readonly number[];
  readonly zombieHealthMultiplier?: readonly number[];
  readonly zombieSpeedMultiplier?: readonly number[];
  readonly zombieDamageMultiplier?: readonly number[];
  readonly resurrectCooldown?: readonly number[];
}

/** One monster: its root movement and pathing strings, and its props. */
export interface MonsterCombatStat {
  /** \`ground\`, \`fly\`, \`fly_low\`, \`burrow\`, … */
  readonly movement?: string;
  readonly pathing?: string;
  readonly props: MonsterCombatProps;
}

/** Every Map Room 2 monster, keyed by the id a roster spells (\`C1\`, \`IC7\`, …). */
export const MONSTER_PROPS: Readonly<Record<string, MonsterCombatStat>> = {
${monsterRows}
};

/**
 * The combat half of a champion's props.
 *
 * The five \`bonus*\` ladders are three entries long, one per power level, and
 * add to the level figure. Feeding economy (\`feedShiny\`, \`evolveShiny\`,
 * \`feedCount\`, \`feedTime\`, \`bonusFeedShiny\`, \`bonusFeedTime\`) and the render
 * offsets stay out.
 */
export interface ChampionCombatProps {
  readonly speed?: readonly number[];
  readonly health?: readonly number[];
  readonly damage?: readonly number[];
  readonly range?: readonly number[];
  readonly buffs?: readonly number[];
  readonly buffRadius?: readonly number[];
  readonly bucket?: readonly number[];
  readonly targetGroup?: readonly number[];
  readonly movement?: readonly string[];
  readonly attack?: readonly string[];
  readonly bonusSpeed?: readonly number[];
  readonly bonusHealth?: readonly number[];
  readonly bonusDamage?: readonly number[];
  readonly bonusRange?: readonly number[];
  readonly bonusBuffs?: readonly number[];
}

/** One champion, with the \`t\` an \`attackerchampion\` entry carries. */
export interface ChampionCombatStat {
  readonly t: number;
  readonly name: string;
  readonly props: ChampionCombatProps;
}

/** Every champion, keyed by the id the stat table spells (\`G1\`..\`G5\`). */
export const CHAMPION_PROPS: Readonly<Record<string, ChampionCombatStat>> = {
${championRows}
};
`;

writeFileSync(OUT, body, "utf8");

const over = body
  .split("\n")
  .map((line, index) => ({ line: index + 1, width: line.length }))
  .filter((one) => one.width > LIMIT);
if (over.length > 0) {
  throw new Error(
    `${OUT} has ${over.length} line(s) over ${LIMIT} columns, which boundary.test.ts refuses: ` +
      over
        .slice(0, 5)
        .map((one) => `:${one.line} (${one.width})`)
        .join(", "),
  );
}

console.log(
  `${towers.length} tower stat blocks, ${hp.length}/${entries.length} hp ladders, ` +
    `${traps.length} traps, ${MR2_CAPACITY.length} capacity overrides, ` +
    `${flyerMode.length} flyer modes, ${gridCosts.length} grid costs, ` +
    `${outpostHp.length} outpost hp, ${outpostTowers.length} outpost stats, ` +
    `${outpostCapacity.length} outpost capacities, ` +
    `${infernoHp.length} inferno hp, ${infernoTowers.length} inferno stats, ` +
    `${monsters.length} monsters, ${champions.length} champions`,
);
console.log(`-> ${OUT}`);
console.log(
  towers
    .map(
      (one) =>
        `${one.entry.id}\t${one.entry.name}\t${one.entry.kind}\t` +
        `${one.levels.length} levels\t${[...new Set(one.levels.flatMap(Object.keys))].join(",")}`,
    )
    .join("\n"),
);
