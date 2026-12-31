/**
 * Regenerates the building cost tables from the Flash client's props table.
 *
 *   cd web && node tools/gen-building-costs.mjs
 *
 * The source of truth is `client/scripts/YARD_PROPS.as`, where every building
 * entry carries a `costs` array: one step per *upgrade*, so `costs[k]` is what
 * it takes to go from level `k` to level `k + 1` and `costs[0]` is the initial
 * build (`client/scripts/BFOUNDATION.as:2668-2700`). A step holds the four
 * resource amounts `r1`..`r4`, a build `time` in seconds, and `re`, the
 * prerequisite list, whose entries are `[type, count, level]`: at least `count`
 * buildings of `type` at `level` or above (`client/scripts/BASE.as:3884-3932`).
 *
 * The entry's `quantity` array caps how many of that type a yard may hold,
 * indexed by Town Hall level (`docs/specs/base-building.md:400`).
 *
 * Five entries also carry the economy ladders the server needs to derive
 * production and storage: the four harvesters' `produce`, `cycleTime` and
 * `capacity` (`client/scripts/YARD_PROPS.as:151-153` and the three parallel
 * entries) and the Storage Silo's `capacity` (`:869`). See `readStats`.
 *
 * Display names come from the game's own English string table
 * (`server/public/gamestage/assets/archived/en.v612.txt`), because the props
 * table stores a `#b_key#` placeholder rather than a name — the same lookup
 * `gen-building-art.mjs` makes.
 *
 * Outposts have a props table of their own, `client/scripts/OUTPOST_YARD_PROPS.as`,
 * which `GLOBAL.SetBuildingProps` swaps in wholesale for an outpost yard, for the
 * owner and an attacker alike (`client/scripts/GLOBAL.as:716-723`). It is read
 * the same way into a second table, `OUTPOST_COST_ROWS`, with none of the Map
 * Room 2 overrides below, which apply to the main table only (`:724-747`). Each
 * outpost row also gets a trait row in `OUTPOST_TRAIT_ROWS`. See "Outposts"
 * below.
 *
 * Two files are written, with identical rows:
 *
 *   web/src/game/yard/buildingCostData.ts   -> web/src/game/yard/buildingCosts.ts
 *   server/src/game-data/buildingCosts.ts   -> server/src/services/yardplanner/costs.ts
 *
 * The server copy carries a few lookup helpers on top of the rows and imports
 * nothing, so `bun` can load it without a build step.
 *
 * Nothing here runs in the browser and nothing in the client imports it.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { SPURTZ_ONE_LEVEL_TYPES } from "./lib/spurtz.mjs";
import * as INFERNO_YARD from "./lib/infernoYard.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lineCounter, matchBrace, readIntArray, readPropsSource } from "./lib/props.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

const PROPS = resolve(repo, "client/scripts/YARD_PROPS.as");
const OUTPOST_PROPS = resolve(repo, "client/scripts/OUTPOST_YARD_PROPS.as");
const STRINGS = resolve(repo, "server/public/gamestage/assets/archived/en.v612.txt");
const WEB_OUT = resolve(here, "../src/game/yard/buildingCostData.ts");
const SERVER_OUT = resolve(repo, "server/src/game-data/buildingCosts.ts");

// The comment-stripped read, `matchBrace`, `readIntArray` and `lineCounter`
// live in `lib/props.mjs`, shared with `gen-combat-stats.mjs`
// (`docs/design/server-combat.md` §3.3). Their behaviour is unchanged.
const language = JSON.parse(readFileSync(STRINGS, "utf8"));

/**
 * One `"rN": new SecNum(1000)` or `"time": new SecNum(5)` field.
 *
 * Every amount in the table is wrapped in `SecNum`, the client's tamper-checked
 * integer, but a bare number is accepted too so a hand-edited table does not
 * silently read as zero. A missing field is zero, which is how the entries that
 * omit `r4` are meant to read.
 */
const readAmount = (step, key) => {
  const hit = new RegExp(
    `"${key}"\\s*:\\s*(?:new SecNum\\(\\s*(-?\\d+)\\s*\\)|(-?\\d+))`,
  ).exec(step);
  if (!hit) return 0;
  return Number(hit[1] ?? hit[2]);
};

/**
 * The class constants a `re` entry may name instead of a type number. The
 * main table's Inferno buildings (the Quake and Magma Towers, the Siege Lab and
 * Factory, the Spurtz Cannons) require `INFERNOQUAKETOWER.UNDERHALL_ID`, 999: not
 * a building on the yard but the player's Inferno Under Hall level
 * (`client/scripts/INFERNOQUAKETOWER.as:15`, read at `BASE.as:3757-3788`); the
 * Siege Factory also requires the Siege Lab (`com/monsters/siege/SiegeLab.as:7`).
 */
const REQUIREMENT_IDS = { "INFERNOQUAKETOWER.UNDERHALL_ID": 999, "SiegeLab.ID": 134 };

/** `"re": [[14, 1, 2], [8, 1, 1]]` -> `[[14, 1, 2], [8, 1, 1]]`. */
const readRequirements = (step) => {
  const hit = /"re"\s*:\s*\[/.exec(step);
  if (!hit) return [];
  const open = hit.index + hit[0].length - 1;
  const body = step.slice(open, matchBrace(step, open) + 1);
  return [...body.matchAll(/\[\s*(-?\d+|[A-Za-z_.]+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\]/g)].map((one) => {
    const type = /^-?\d+$/.test(one[1]) ? Number(one[1]) : REQUIREMENT_IDS[one[1]];
    if (type === undefined) throw new Error(`Unknown requirement id ${one[1]}; add it to REQUIREMENT_IDS.`);
    return [type, Number(one[2]), Number(one[3])];
  });
};

/** The `{ ... }` steps of a `costs` array, in order. */
const readSteps = (costs) => {
  const steps = [];
  for (let i = 0; i < costs.length; i++) {
    if (costs[i] !== "{") continue;
    const close = matchBrace(costs, i);
    const step = costs.slice(i, close + 1);
    i = close;
    steps.push({
      r1: readAmount(step, "r1"),
      r2: readAmount(step, "r2"),
      r3: readAmount(step, "r3"),
      r4: readAmount(step, "r4"),
      time: readAmount(step, "time"),
      re: readRequirements(step),
    });
  }
  return steps;
};

/**
 * The Storage Silo.
 *
 * Its `capacity` ladder is the only non-harvester one this table carries,
 * because `BASE.CalcResources` sums exactly it and nothing else when it works
 * out the pool cap (`client/scripts/BASE.as:4705-4828`; spec
 * `docs/specs/base-building.md:655-679`).
 */
const STORAGE_SILO = 6;

/**
 * The `produce`, `cycleTime` and `capacity` ladders of one entry, or null.
 *
 * Only the four harvesters and the Storage Silo get them. Several other
 * entries spell `capacity` too — the Flinger's payload (`:709`), Monster
 * Housing's monster room (`:1659`), the Monster Bunker's (`:2483`) — and the
 * Wild Monster Baiter has a `produce` array of monsters rather than resources
 * (`:1961`). None of those is a resource amount, so pricing an economy rule
 * from them would be a category error; they stay out of the table, as the Map
 * Room 2 override notes below already say for two of them.
 *
 * The silo produces nothing, so its `produce` and `cycleTime` come back empty
 * and `productionOf` reads that as "not a harvester".
 *
 * Every ladder is indexed by level minus one — `produce[l - 1]` is what a
 * level `l` harvester banks per cycle (`client/scripts/BRESOURCE.as:425`,
 * `:385`, `:444`) — so each must be exactly as long as the cost ladder. A
 * short one would silently price a top-level harvester at zero, which is why
 * the length mismatch throws rather than warns.
 */
const readStats = (entry, after, file) => {
  const harvester = entry.kind === "resource";
  if (!harvester && entry.id !== STORAGE_SILO) return null;

  const stats = {
    produce: harvester ? readIntArray(after, "produce") : [],
    cycleTime: harvester ? readIntArray(after, "cycleTime") : [],
    capacity: readIntArray(after, "capacity"),
  };

  const levels = entry.steps.length;
  for (const key of harvester ? ["produce", "cycleTime", "capacity"] : ["capacity"]) {
    if (stats[key].length !== levels) {
      throw new Error(
        `${file}:${entry.line}: id ${entry.id} has ${stats[key].length} ` +
          `"${key}" entries for ${levels} cost steps; re-read the entry.`,
      );
    }
  }

  return stats;
};

/* ── Parse ────────────────────────────────────────────────────────────────── */

/**
 * Every entry of one props file that has a `costs` array, sorted by id.
 *
 * `file` is the name citations use and `names` turns a props `"name"` into a
 * display name. Each entry also carries four fields only the outpost table
 * emits (see "Outposts" below): `blocked`, `hp`, `fortify` and `capacity`.
 */
const readTable = (path, file, names) => {
  const { source } = readPropsSource(path);
  const lineOf = lineCounter(source);
  const entries = [];
  const seen = new Set();

  // `"fortify_costs"` is a different key and does not match: the pattern requires
  // a quote immediately before `costs`.
  const marker = /"costs"\s*:\s*\[/g;
  for (let hit = marker.exec(source); hit; hit = marker.exec(source)) {
    const open = hit.index + hit[0].length - 1;
    const close = matchBrace(source, open);
    const costs = source.slice(open, close + 1);
    marker.lastIndex = close;

    // The owning entry's `id`, `group`, `type` and `name` all precede `costs`;
    // the nearest earlier occurrence of each is therefore this entry's.
    const before = source.slice(0, hit.index);
    const idHit = [...before.matchAll(/"id"\s*:\s*(\d+)/g)].pop();
    if (!idHit) continue;

    const id = Number(idHit[1]);

    // Each props table lives in its own file, but were an id to appear twice
    // inside one the first would win, matching `_buildingProps[id - 1]`.
    if (seen.has(id)) continue;
    seen.add(id);

    const nameHit = [...before.matchAll(/"name"\s*:\s*"([^"]*)"/g)].pop();
    const kindHit = [...before.matchAll(/"type"\s*:\s*"([^"]*)"/g)].pop();
    const groupHit = [...before.matchAll(/"group"\s*:\s*(\d+)/g)].pop();

    // `"block": true` keeps a type out of the build menu
    // (`client/scripts/BUILDINGSPOPUP.as:132`); it sits between the entry's
    // `id` and its `costs`.
    const head = source.slice(idHit.index, hit.index);

    // `quantity` follows `costs` in every entry, so it is read forwards from
    // here, stopping at the next entry's `"id":` so an entry without one cannot
    // borrow the next building's cap. `produce`, `cycleTime`, `capacity`, `hp`
    // and `fortify_costs` sit in the same span, beside `quantity`.
    const nextId = source.indexOf('"id"', close);
    const after = source.slice(close, nextId < 0 ? source.length : nextId);

    const fortifyHit = /"fortify_costs"\s*:\s*\[/.exec(after);
    const fortifyOpen = fortifyHit ? fortifyHit.index + fortifyHit[0].length - 1 : -1;

    const key = nameHit?.[1] ?? "";
    const entry = {
      id,
      name: names(key),
      kind: kindHit?.[1] ?? "",
      group: groupHit ? Number(groupHit[1]) : 0,
      steps: readSteps(costs),
      quantity: readIntArray(after, "quantity"),
      line: lineOf(hit.index),
      blocked: /"block"\s*:\s*true/.test(head),
      hp: readIntArray(after, "hp"),
      // `BASE.CanFortify` refuses an entry without `can_fortify`, whatever its
      // `fortify_costs` say (`client/scripts/BASE.as:4015-4017`), so a ladder
      // without the flag reads as none.
      fortify:
        fortifyHit && /"can_fortify"\s*:\s*true/.test(head + after)
          ? readSteps(after.slice(fortifyOpen, matchBrace(after, fortifyOpen) + 1))
          : [],
      capacity: readIntArray(after, "capacity"),
    };
    entry.stats = readStats(entry, after, file);
    entries.push(entry);
  }

  return entries.sort((a, b) => a.id - b.id);
};

// The main table has always named from the `core` section only; a type it
// misses keeps its key, hashes stripped.
const entries = readTable(
  PROPS,
  "YARD_PROPS.as",
  (key) => language.core[key] ?? key.replaceAll("#", ""),
);

/* ── Map Room 2 overrides ─────────────────────────────────────────────────────
 *
 * This project runs Map Room 2 as the default overworld, and Map Room 2 prices
 * four buildings differently from the props table. `GLOBAL.SetBuildingProps`
 * shallow-copies `_yardProps` and calls `changeNotMaproom3SpecificBuildings()`
 * over the copy whenever the account is not in Map Room 3
 * (`client/scripts/GLOBAL.as:716-746`; spec `docs/specs/base-building.md:379-388`).
 *
 * `_buildingProps` is indexed by `id - 1`, so the four indexes that function
 * touches — 4, 8, 14 and 21 — are ids 5, 9, 15 and 22.
 *
 * The replacements are transcribed by hand rather than parsed, because they are
 * AS3 statements rather than table entries and there are only four of them.
 * Each is cited by line. `verify` below re-reads the cited lines from GLOBAL.as
 * and fails the build if the source moved, so a stale transcription cannot ship
 * quietly.
 *
 * Walls (17, 18) and traps (24, 117) are untouched by any of this.
 */
const re14 = (level) => [[14, 1, level]];

const MR2_OVERRIDES = [
  {
    id: 9, // Monster Juicer, `GLOBAL.as:616-638` (`_buildingProps[8]`)
    from: 616,
    to: 638,
    costs: [
      { r1: 1000000, r2: 1000000, r3: 1000000, r4: 0, time: 43200, re: [[14, 1, 3], [15, 1, 1]] },
      { r1: 250000, r2: 250000, r3: 0, r4: 0, time: 21600, re: [[14, 1, 3], [15, 1, 1]] },
      { r1: 500000, r2: 500000, r3: 0, r4: 0, time: 43200, re: [[14, 1, 3], [15, 1, 1]] },
    ],
    quantity: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  {
    id: 15, // Monster Housing, `GLOBAL.as:639-681` (`_buildingProps[14]`)
    from: 639,
    to: 681,
    costs: [
      { r1: 2160, r2: 2160, r3: 0, r4: 0, time: 300, re: re14(1) },
      { r1: 8640, r2: 8640, r3: 0, r4: 0, time: 4500, re: [[14, 1, 3], [8, 1, 1]] },
      { r1: 34560, r2: 34560, r3: 0, r4: 0, time: 10800, re: [[14, 1, 4], [8, 1, 1]] },
      { r1: 138240, r2: 138240, r3: 0, r4: 0, time: 28800, re: [[14, 1, 5], [8, 1, 1]] },
      { r1: 552960, r2: 552960, r3: 0, r4: 0, time: 72000, re: [[14, 1, 6], [8, 1, 1]] },
      { r1: 2211840, r2: 2211840, r3: 0, r4: 0, time: 144000, re: [[14, 1, 6], [8, 1, 1]] },
    ],
    // `_buildingProps[14].capacity` at `:682` is the monster housing capacity,
    // which this table does not carry.
    quantity: null,
  },
  {
    id: 5, // Flinger, `GLOBAL.as:684-712` (`_buildingProps[4]`)
    from: 684,
    to: 712,
    costs: [
      { r1: 1000, r2: 1000, r3: 500, r4: 0, time: 900, re: re14(1) },
      { r1: 64300, r2: 64300, r3: 32150, r4: 0, time: 10800, re: [[14, 1, 3], [11, 1, 1]] },
      { r1: 283600, r2: 283600, r3: 141800, r4: 0, time: 32400, re: [[14, 1, 4], [11, 1, 1]] },
      { r1: 1247840, r2: 1247840, r3: 623920, r4: 0, time: 97200, re: [[14, 1, 4], [11, 1, 1]] },
    ],
    // `_buildingProps[4].capacity` at `:713` is the Flinger's payload capacity.
    quantity: null,
  },
  {
    id: 22, // Monster Bunker, `GLOBAL.as:683` (`_buildingProps[21]`)
    from: 683,
    to: 683,
    // Map Room 2 changes the Bunker's `capacity` only — `[380, 450, 540, 660,
    // 800]` — and neither its costs nor its quantity. It is listed here so the
    // set of overridden ids matches `changeNotMaproom3SpecificBuildings()` and
    // so the line check below notices if a future edit gives it a cost change.
    costs: null,
    quantity: null,
  },
];

const globalSource = readFileSync(resolve(repo, "client/scripts/GLOBAL.as"), "utf8");
const globalLines = globalSource.split("\n");

/**
 * The cited GLOBAL.as span still assigns to the index it claims to.
 *
 * A cheap tripwire, not a parse: it checks the first cited line assigns to
 * `_buildingProps[id - 1]` and that the span mentions `costs` whenever this
 * block carries replacement costs.
 */
for (const override of MR2_OVERRIDES) {
  const first = globalLines[override.from - 1] ?? "";
  const span = globalLines.slice(override.from - 1, override.to).join("\n");
  const index = override.id - 1;
  if (!first.includes(`_buildingProps[${index}]`)) {
    throw new Error(
      `GLOBAL.as:${override.from} no longer assigns _buildingProps[${index}] ` +
        `(id ${override.id}); re-read changeNotMaproom3SpecificBuildings().`,
    );
  }
  if (override.costs && !span.includes(`_buildingProps[${index}].costs`)) {
    throw new Error(`GLOBAL.as:${override.from}-${override.to} no longer sets .costs`);
  }
  if (override.quantity && !span.includes(`_buildingProps[${index}].quantity`)) {
    throw new Error(`GLOBAL.as:${override.from}-${override.to} no longer sets .quantity`);
  }

  const entry = entries.find((one) => one.id === override.id);
  if (!entry) throw new Error(`Map Room 2 override for id ${override.id}, which has no props entry`);
  if (override.costs) entry.steps = override.costs;
  if (override.quantity) entry.quantity = override.quantity;
  if (override.costs || override.quantity) {
    entry.mr2 =
      override.from === override.to
        ? `GLOBAL.as:${override.from}`
        : `GLOBAL.as:${override.from}-${override.to}`;
  }
}

/* ── Project decisions ────────────────────────────────────────────────────────
 *
 * Two rows this project changes on purpose, not because the Flash client did
 * (`docs/design/yard-buildings.md` §5.7, decisions D15 and D16):
 *
 * - The Map Room (11) stops at level 2. Its level is the map version, and Map
 *   Room 3 is not offered, so its third step (`YARD_PROPS.as:1122`, the L2 to
 *   L3 upgrade) is cut. Its L1 to L2 step is the move to Map Room 2.
 * - The Radio Tower (113) needs Town Hall 2 (owner, 28 Dec 2026), where
 *   `YARD_PROPS.as` has 1: one a yard, none before Town Hall 2. Its price and
 *   time are the original's. It sends alerts to Discord
 *   (`docs/design/radio-tower.md`).
 */
const MAP_ROOM = 11;
const MAP_ROOM_MAX_LEVEL = 2;
const RADIO_TOWER = 113;

const mapRoom = entries.find((one) => one.id === MAP_ROOM);
if (!mapRoom || mapRoom.steps.length < MAP_ROOM_MAX_LEVEL) {
  throw new Error(`YARD_PROPS.as: the Map Room (${MAP_ROOM}) has fewer than ${MAP_ROOM_MAX_LEVEL} steps`);
}
mapRoom.steps = mapRoom.steps.slice(0, MAP_ROOM_MAX_LEVEL);
mapRoom.capped = MAP_ROOM_MAX_LEVEL;

const radio = entries.find((one) => one.id === RADIO_TOWER);
if (!radio) throw new Error(`YARD_PROPS.as: no Radio Tower (${RADIO_TOWER}) entry`);
radio.steps = [{ ...radio.steps[0], re: re14(2) }];
radio.quantity = radio.quantity.map((allowed, hall) => (hall < 2 ? 0 : allowed));

/** A fourth Laser Tower and a fourth Tesla Tower at Town Hall 10 (owner, 31 Dec 2026); Flash stops at three. */
const TOP_HALL = 10;
for (const type of [23, 25]) {
  const tower = entries.find((one) => one.id === type);
  if (tower?.quantity[TOP_HALL] !== 3) throw new Error(`YARD_PROPS.as: tower ${type} does not stop at three`);
  tower.quantity[TOP_HALL] = 4;
}

/* ── This project's own decorations ───────────────────────────────────────────
 *
 * Decorations Flash never had (owner, 10 Nov 2026: the six autumn ones, "merge
 * into decoration shop"), from type 201 so they stay clear of Flash's ids. Each
 * row is a Flash decoration's: free to build, uncapped, in the Decorations tab
 * (group 4). Their names, footprints, art and event-coin prices live in
 * `web/src/game/yard/revampDecorations.ts` and
 * `server/src/game-data/revampDecorations.ts`, whose tests check every one has
 * a row here.
 */
const REVAMP_DECORATIONS = [
  [201, "bdg_leafpilerake"],
  [202, "bdg_applebarrel"],
  [203, "bdg_piestump"],
  [204, "bdg_harvestwheelbarrow"],
  [205, "bdg_turkeytopiary"],
  [206, "bdg_autumnmaple"],
  // New decorations (owner, 24 Nov 2026, not yet released: the owner keeps or drops each and sets the prices).
  // Batch 1: the Cambodian flag and six yard props.
  [207, "bdg_flagcambodia"],
  [208, "bdg_firepit"],
  [209, "bdg_picnictable"],
  [210, "bdg_wishingwell"],
  [211, "bdg_monstereggnest"],
  [212, "bdg_goocauldron"],
  [213, "bdg_gardenwindmill"],
  // Batch 2: nine wonders (Premium) and ten plants.
  [214, "bdg_rizalmonument"],
  [215, "bdg_paoaychurch"],
  [216, "bdg_fortsantiago"],
  [217, "bdg_magellanscross"],
  [218, "bdg_mayonvolcano"],
  [219, "bdg_chocolatehills"],
  [220, "bdg_banaueterraces"],
  [221, "bdg_tajmahal"],
  [222, "bdg_pyramids"],
  [223, "bdg_mangotree"],
  [224, "bdg_coconutpalm"],
  [225, "bdg_bananaplant"],
  [226, "bdg_bambooclump"],
  [227, "bdg_oaktree"],
  [228, "bdg_kalamansitree"],
  [229, "bdg_hibiscus"],
  [230, "bdg_bougainvillea"],
  [231, "bdg_trimmedhedge"],
  [232, "bdg_rosebush"],
  // Christmas 2026's winter decorations (owner, 27 Nov 2026): event prizes, not for sale.
  [233, "bdg_snowman"],
  [234, "bdg_presentpile"],
  [235, "bdg_lamppostlights"],
  [236, "bdg_christmastree"],
  // Frostmaw's trophy (owner's pick, 8 Dec 2026, desk card frost-trophy): the prize for beating the
  // Christmas chain's step 5, never sold.
  [237, "bdg_krampusskullshrine"],
  // Glimmer landmarks (beta 12, owner desk 12 Dec 2026): Premium, from OpenStreetMap building shapes.
  [238, "bdg_colosseum"],
  [239, "bdg_stonehenge"],
  [240, "bdg_stbasils"],
  [241, "bdg_angkorwat"],
  [242, "bdg_pisa"],
  [243, "bdg_parthenon"],
  [244, "bdg_himeji"],
  [245, "bdg_templeofheaven"],
];
for (const [id, name] of REVAMP_DECORATIONS) {
  if (entries.some((one) => one.id === id)) throw new Error(`YARD_PROPS.as already has a type ${id}`);
  entries.push({
    id,
    name,
    kind: "decoration",
    group: 4,
    steps: [{ r1: 0, r2: 0, r3: 0, r4: 0, time: 0, re: [] }],
    quantity: [0],
    line: 0,
    source: "this project's own decoration (gen-building-costs.mjs)",
    blocked: false,
    hp: [100],
    fortify: [],
    capacity: [],
    stats: undefined,
  });
}

/* ── This project's own buildings ─────────────────────────────────────────────
 *
 * Buildings Flash never had, from type 150 so they stay clear of Flash's ids
 * (which end at 140) and of this project's decorations (201 and up).
 *
 * 150, the Observatory (beta 7 alliances, owner 10 Nov 2026): the one building
 * a player needs, besides Map Room 2, to join or found an alliance. One per
 * main yard at every Town Hall level (no Town Hall rule), one level only, 4M
 * Twigs, Pebbles and Putty and 36 hours, needing the Map Room at level 2. The
 * server's gate is `services/alliance/joinGate.ts`; its numbers are repeated
 * for readers in `server/src/config/AllianceConfig.ts` (OBSERVATORY).
 */
const REVAMP_BUILDINGS = [
  {
    id: 150,
    name: "Observatory",
    kind: "special",
    group: 2,
    steps: [{ r1: 4000000, r2: 4000000, r3: 4000000, r4: 0, time: 36 * 3600, re: [[11, 1, 2]] }],
    quantity: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
];
for (const building of REVAMP_BUILDINGS) {
  if (entries.some((one) => one.id === building.id)) throw new Error(`YARD_PROPS.as already has a type ${building.id}`);
  entries.push({
    ...building,
    line: 0,
    source: "this project's own building (gen-building-costs.mjs)",
    blocked: false,
    hp: [],
    fortify: [],
    capacity: [],
    stats: undefined,
  });
}

/*
 * 151, the Gold Spurtz Cannon (beta 10, owner 30 Nov 2026): the middle tier
 * of the Spurtz Cannons a battle event clear pays and upgrades (two at most),
 * plain (136) -> Gold -> Black (137) (`server/src/config/SpurtzConfig.ts`). Flash never had it, so
 * it is the plain cannon's entry under a new id: the same five levels, costs,
 * times, Under Hall rule and quota, and the same `block` that keeps it off the
 * build menu unless the player's tier opens it. Plain and Black cost the same
 * in Flash; so does Gold. Its fight is the combat table's
 * (`gen-combat-stats.mjs`, GOLD_SPURTZ).
 */
const PLAIN_SPURTZ = entries.find((one) => one.id === 136);
if (!PLAIN_SPURTZ) throw new Error("YARD_PROPS.as has no Spurtz Cannon (136) for the Gold one to copy");
if (entries.some((one) => one.id === 151)) throw new Error("YARD_PROPS.as already has a type 151");
entries.push({
  ...structuredClone(PLAIN_SPURTZ),
  id: 151,
  name: "bi_goldspurtzcannon",
  line: 0,
  source: "this project's own building, the Spurtz Cannon's copy (gen-building-costs.mjs)",
});
// The Spurtz Cannons have one level, built free (`lib/spurtz.mjs`): no upgrades.
for (const entry of entries) {
  if (SPURTZ_ONE_LEVEL_TYPES.includes(entry.id)) entry.steps = entry.steps.slice(0, 1);
}
entries.sort((a, b) => a.id - b.id);

/* ── Outposts ─────────────────────────────────────────────────────────────────
 *
 * An outpost yard runs on `OUTPOST_YARD_PROPS._outpostProps` in place of the
 * main table (`client/scripts/GLOBAL.as:716-723`). The Map Room 2 overrides
 * above are applied only on the `default:` branch of that switch (`:724-747`),
 * so none of them reach this table, and neither project decision above has a
 * row to act on: the outpost Map Room and Radio carry no `costs` at all.
 *
 * The core (112) stands in for the Town Hall: it registers itself as
 * `GLOBAL.townHall` (`client/scripts/BUILDING112.as:66-74`) and is always level
 * 1, so `quantity[1]` is every type's cap in an outpost. Every step requires
 * `[112, 1, 1]`, and a few also name another outpost building: the Juicer,
 * Hatchery and Bunker need a Housing (`OUTPOST_YARD_PROPS.as:751`, `:885`,
 * `:1846`), and the Hatchery Control Center two Hatcheries (`:1212`).
 *
 * Beside the cost row, each outpost type gets a trait row:
 *
 * - `blocked`: the entry's `"block": true`, which keeps it out of the build
 *   menu whatever its `quantity` says (`client/scripts/BUILDINGSPOPUP.as:132`).
 *   The Catapult is the case that matters: `quantity[1]` is 1 but it is
 *   blocked (`OUTPOST_YARD_PROPS.as:3118`, `:3190`).
 * - `hp`: the entry's `hp` ladder, `hp[level - 1]`. The laser, tesla, flak,
 *   railgun and bunker ladders are the outpost's own, and the core's is its
 *   200,000. Read verbatim: the railgun's level 6 is 13,200 below a level 5 of
 *   75,500, which looks like a typo for 132,000 but is what Flash ran.
 * - `fortify`: the `fortify_costs` ladder, for entries with `can_fortify`.
 *   `fortify[k]` is the step that takes fortification `k` to `k + 1`
 *   (`client/scripts/BFOUNDATION.as:2099-2102`, `BASE.as:4018-4040`).
 * - `capacity`: the entry's `capacity` ladder when it is not an economy one
 *   (the harvesters' is in `stats`): the Flinger's payload, Housing's and the
 *   Bunker's monster room.
 */
const OUTPOST_CORE = 112;

/**
 * Whether the outpost build menu can offer a type: filed under one of the four
 * menu tabs (`group` 1 to 4, `client/scripts/BUILDINGSPOPUP.as:28-35`), not
 * `block`ed (`:132`), and allowed at least one at core level 1.
 */
const inOutpostMenu = (entry) =>
  entry.group >= 1 && entry.group <= 4 && !entry.blocked && (entry.quantity[1] ?? 0) > 0;

const outposts = readTable(
  OUTPOST_PROPS,
  "OUTPOST_YARD_PROPS.as",
  (key) => language.core[key] ?? language.game[key] ?? key.replaceAll("#", ""),
);

{
  const core = outposts.find((one) => one.id === OUTPOST_CORE);
  if (!core) throw new Error(`OUTPOST_YARD_PROPS.as: no outpost core (${OUTPOST_CORE}) entry`);
  if (core.steps.length !== 1) {
    throw new Error(`OUTPOST_YARD_PROPS.as:${core.line}: the core has ${core.steps.length} cost steps, not 1`);
  }
  if (core.fortify.length === 0 || core.hp.length === 0) {
    throw new Error(`OUTPOST_YARD_PROPS.as:${core.line}: the core has lost its fortify or hp ladder`);
  }
  // A buildable type may only require the core or another buildable type;
  // anything else could never be met in an outpost.
  const buildable = new Set(
    outposts.filter(inOutpostMenu).map((one) => one.id),
  );
  for (const entry of outposts) {
    if (!buildable.has(entry.id)) continue;
    for (const one of [...entry.steps, ...entry.fortify]) {
      for (const [type] of one.re) {
        if (type !== OUTPOST_CORE && !buildable.has(type)) {
          throw new Error(
            `OUTPOST_YARD_PROPS.as:${entry.line}: id ${entry.id} requires type ${type}, ` +
              "which an outpost cannot hold",
          );
        }
      }
    }
  }
}

/* ── Inferno ──────────────────────────────────────────────────────────────────
 *
 * The Inferno yard runs on `INFERNOYARDPROPS._infernoYardProps` in place of the
 * main table (`client/scripts/GLOBAL.as:718-719`), wholesale, as an outpost
 * does, and with none of the Map Room 2 overrides (`:724-747`). The same two
 * readings are made: a cost row and a trait row per entry with `costs`.
 *
 * The Under Hall is type 14, as the Town Hall is, so every `re` names `[14, 1,
 * level]` and `quantity[level]` is read at the Under Hall's level, 0 to 6
 * (`docs/design/inferno.md` §2.5). It is `block`ed: never built, only upgraded,
 * because the server places it with the Flash start layout
 * (`client/scripts/BASE.as:1616-1656`).
 *
 * The Flinger (5), Monster Housing (15) and the mushroom are present but
 * blocked; the Housing Bunker (128) stands in for both Housing and the
 * Flinger (`docs/design/inferno.md` §2.5, owner decision R11).
 */
const INFERNO_PROPS = resolve(repo, "client/scripts/INFERNOYARDPROPS.as");
const UNDER_HALL = 14;

/**
 * Whether the Inferno build menu can offer a type: filed under one of the four
 * menu tabs, not `block`ed, and allowed at least one at some Under Hall level.
 */
const inInfernoMenu = (entry) =>
  entry.group >= 1 && entry.group <= 4 && !entry.blocked && entry.quantity.some((one) => one > 0);

const infernos = readTable(
  INFERNO_PROPS,
  "INFERNOYARDPROPS.as",
  (key) => language.core[key] ?? language.game[key] ?? key.replaceAll("#", ""),
);

/**
 * The Yard Planner (10) is buildable in the Inferno: owner decision
 * 2026-10-29, overriding Flash, which `block`ed it there
 * (`INFERNOYARDPROPS.as:890`) and had no planner in the Inferno
 * (`client/scripts/BASE.as:1072`). Its row is Flash's own and matches the main
 * yard's: 250,000 Bone and 250,000 Coal, 12 hours, one from Under Hall 3.
 */
const INFERNO_YARD_PLANNER = 10;
{
  const planner = infernos.find((one) => one.id === INFERNO_YARD_PLANNER);
  if (!planner) throw new Error(`INFERNOYARDPROPS.as: no Yard Planner (${INFERNO_YARD_PLANNER}) entry`);
  planner.blocked = false;
}

/**
 * The General Store (12) is buildable in the Inferno: owner, 20 Nov 2026
 * (patch 8.1), so the Inferno has a way into the Shop, whose Open Shop button
 * is the Store's. Flash `block`ed it there (`INFERNOYARDPROPS.as:978`); its
 * row is kept as it is: 1,080 Bone and 720 Coal, 10 seconds, Under Hall 1,
 * one at every Under Hall level.
 */
const INFERNO_GENERAL_STORE = 12;
{
  const store = infernos.find((one) => one.id === INFERNO_GENERAL_STORE);
  if (!store) throw new Error(`INFERNOYARDPROPS.as: no General Store (${INFERNO_GENERAL_STORE}) entry`);
  store.blocked = false;
}

/**
 * The Incubator Control Centre (16) is buildable in the Inferno: owner,
 * 2 Nov 2026 ("put it in game first for me to make a judgement call"). Flash
 * has an unused, `block`ed row for it (`INFERNOYARDPROPS.as:1289-1330`, the
 * Hatchery Control Center's art and type): 4,000,000 Bone, Coal and Sulfur,
 * 25 hours, 64,000 health, kept as it is. Proposed (`docs/design/inferno.md`
 * §2.5): one from Under Hall 4, which needs Under Hall 4 and two Incubators at
 * level 3 (`re` is `[type, count, level]`; Flash's was `[[14,1,3],[13,3,2]]`,
 * Under Hall 3 and three level 2 Incubators, but the Inferno cannot store
 * 4,000,000 of anything before Under Hall 4).
 */
const INFERNO_CONTROL_CENTRE = 16;
{
  const centre = infernos.find((one) => one.id === INFERNO_CONTROL_CENTRE);
  if (!centre) throw new Error(`INFERNOYARDPROPS.as: no Hatchery Control Center (${INFERNO_CONTROL_CENTRE}) entry`);
  if (centre.steps.length !== 1) {
    throw new Error(`INFERNOYARDPROPS.as:${centre.line}: the Hatchery Control Center has ${centre.steps.length} steps`);
  }
  centre.blocked = false;
  centre.name = "Incubator Control Centre";
  centre.quantity = [0, 0, 0, 0, 1, 1, 1];
  centre.steps[0].re = [
    [UNDER_HALL, 1, 4],
    [13, 2, 3],
  ];
}

/**
 * The Monster Lab (116) is buildable in the Inferno as the Infernal Monster
 * Lab: owner, 21 Nov 2026 (beta 9 grilling rounds 4-5: "same rules as the
 * surface Lab"; numbers card b9-num-lab, 21 Nov: OK). Flash has an unused,
 * `block`ed Inferno row for it (`INFERNOYARDPROPS.as:5520`), kept as it is:
 * 100,000 / 300,000 / 600,000 Bone and Coal, 3 h / 12 h / 1 day, each level
 * needing the Strongbox (8) and the Academy (26) at Flash's levels. Two
 * changes: one from Under Hall 5 (Flash's `quantity` is all 0), and level 3
 * needs Under Hall 6, the Inferno's top, where Flash's row says 7.
 */
const INFERNO_MONSTER_LAB = 116;
{
  const lab = infernos.find((one) => one.id === INFERNO_MONSTER_LAB);
  if (!lab) throw new Error(`INFERNOYARDPROPS.as: no Monster Lab (${INFERNO_MONSTER_LAB}) entry`);
  if (lab.steps.length !== 3) {
    throw new Error(`INFERNOYARDPROPS.as:${lab.line}: the Monster Lab has ${lab.steps.length} steps, not 3`);
  }
  lab.blocked = false;
  lab.name = "Infernal Lab";
  lab.quantity = [0, 0, 0, 0, 0, 1, 1];
  for (const one of lab.steps) {
    one.re = one.re.map(([type, count, level]) => (type === UNDER_HALL ? [type, count, Math.min(level, 6)] : [type, count, level]));
  }
}

{
  const hall = infernos.find((one) => one.id === UNDER_HALL);
  if (!hall) throw new Error(`INFERNOYARDPROPS.as: no Under Hall (${UNDER_HALL}) entry`);
  if (hall.steps.length !== 6) {
    throw new Error(`INFERNOYARDPROPS.as:${hall.line}: the Under Hall has ${hall.steps.length} steps, not 6`);
  }
  if (!hall.blocked) throw new Error(`INFERNOYARDPROPS.as:${hall.line}: the Under Hall is no longer blocked`);
  // A buildable type may only require the Under Hall or another buildable type;
  // anything else could never be met in the Inferno.
  const buildable = new Set(infernos.filter(inInfernoMenu).map((one) => one.id));
  for (const entry of infernos) {
    if (!buildable.has(entry.id)) continue;
    for (const one of [...entry.steps, ...entry.fortify]) {
      for (const [type] of one.re) {
        if (type !== UNDER_HALL && !buildable.has(type)) {
          throw new Error(
            `INFERNOYARDPROPS.as:${entry.line}: id ${entry.id} requires type ${type}, ` +
              "which the Inferno cannot hold",
          );
        }
      }
    }
  }
}

/* ── Block upgrades need no hall (owner, 17 Nov 2026, beta 8) ─────────────────
 *
 * "Any block can be upgraded any time, not just once town hall 3." Flash held
 * each Block upgrade behind the Town Hall: Stone at 3, Metal 4, Gold 5, Black
 * Diamond 6 (`YARD_PROPS.as:1722`, `re [[14,1,N]]`), and the Inferno's Granite
 * and Forged Steel behind the Under Hall at 3 and 4 (`INFERNOYARDPROPS.as:1343`).
 * Those hall entries are dropped from every upgrade step (step 1 and up); the
 * build step keeps its Town Hall 2 and the Block's count ladder is unchanged,
 * as are the costs and times. An outpost's Block steps name only the core
 * (`[112, 1, 1]`), which an outpost always has, so its table is left alone.
 */
const BLOCK = 17;
for (const [table, hall, file] of [
  [entries, 14, "YARD_PROPS.as"],
  [infernos, UNDER_HALL, "INFERNOYARDPROPS.as"],
]) {
  const block = table.find((one) => one.id === BLOCK);
  if (!block || block.steps.length < 2) throw new Error(`${file}: the Block (${BLOCK}) has no upgrade steps`);
  for (const one of block.steps.slice(1)) one.re = one.re.filter(([type]) => type !== hall);
  block.anyHall = true;
}

/* ── Hatchery Control Center levels 2 and 3 (owner, 21-22 Nov 2026, beta 9) ───
 *
 * Flash's HCC had one level (`YARD_PROPS.as:1676`, `OUTPOST_YARD_PROPS.as:1206`).
 * Beta 9 adds two on the main yard and one on an outpost (desk card
 * b9-num-hcc, 21 Nov): level 2 costs 8M Twigs, Pebbles and Putty and 2 days (raised to 25M, and level 3 to 75M, 25 Nov),
 * needing Town Hall 6 and four Hatcheries at level 3; level 3 costs 16M of each
 * and 4 days, needing Town Hall 8. An outpost's HCC goes to level 2 for 1M of
 * each and 2 days, needing two Hatcheries at level 3 (and the core, as every
 * outpost step). What a level brings is the server's (`services/yard/hatchery.ts`:
 * the queue's stacks and their size, presets, running outposts from home). The
 * building looks the same at every level, and its health stays Flash's. The
 * Inferno's Incubator Control Centre keeps its one level (owner, 22 Nov).
 */
const HCC = 16;
for (const [table, file, steps] of [
  [
    entries,
    "YARD_PROPS.as",
    [
      { r1: 25000000, r2: 25000000, r3: 25000000, r4: 0, time: 2 * 86400, re: [[14, 1, 6], [13, 4, 3]] },
      { r1: 75000000, r2: 75000000, r3: 75000000, r4: 0, time: 4 * 86400, re: [[14, 1, 8]] },
    ],
  ],
  [
    outposts,
    "OUTPOST_YARD_PROPS.as",
    [{ r1: 1000000, r2: 1000000, r3: 1000000, r4: 0, time: 2 * 86400, re: [[112, 1, 1], [13, 2, 3]] }],
  ],
]) {
  const centre = table.find((one) => one.id === HCC);
  if (!centre || centre.steps.length !== 1) throw new Error(`${file}: the Hatchery Control Center no longer has one step`);
  centre.steps.push(...steps);
  centre.hccLevels = centre.steps.length === 3 ? "levels 2-3 beta 9" : "level 2 beta 9";
}

/* ── The bigger Inferno yard (owner, 5 Dec 2026, beta 12) ─────────────────────
 *
 * Under Hall 7-10, up to three Compounds at 1,500 each, a 6th and 7th Resource
 * Pod, and 260-320 Blocks with levels 4 and 5. The numbers and the reasons are
 * in `tools/lib/infernoYard.mjs`, which the combat and art generators read too.
 * Added after the Block's hall entries are dropped above: Block levels 4 and 5
 * keep their Under Hall, or an Under Hall 3 yard could buy them.
 */
{
  const hall = infernos.find((one) => one.id === UNDER_HALL);
  for (const one of INFERNO_YARD.UNDER_HALL_7_10) {
    hall.steps.push({ r1: one.cost, r2: one.cost, r3: 0, r4: 0, time: one.time, re: [[UNDER_HALL, 1, one.level - 1]] });
  }
  hall.hp = INFERNO_YARD.underHallHp(hall.hp, `INFERNOYARDPROPS.as:${hall.line}`);
  hall.biggerYard = "levels 7-10 beta 12";

  const compound = infernos.find((one) => one.id === INFERNO_YARD.COMPOUND);
  if (!compound || compound.steps.length !== 6) throw new Error("INFERNOYARDPROPS.as: the Compound (128) no longer has 6 levels");
  compound.quantity = [...INFERNO_YARD.COMPOUND_QUANTITY];
  compound.capacity = INFERNO_YARD.compoundCapacity(compound.capacity, `INFERNOYARDPROPS.as:${compound.line}`);
  compound.biggerYard = "2 from Under Hall 4, 3 from 7, 4 from 9; one room for every Compound (beta 14)";

  const pod = infernos.find((one) => one.id === INFERNO_YARD.RESOURCE_POD);
  if (!pod || !pod.stats) throw new Error("INFERNOYARDPROPS.as: the Resource Pod (6) has no capacity ladder");
  pod.quantity = [...INFERNO_YARD.RESOURCE_POD_QUANTITY];
  pod.biggerYard = "7 from Under Hall 9 (beta 12)";

  const block = infernos.find((one) => one.id === INFERNO_YARD.BLOCK);
  if (block.steps.length !== 3 || block.hp.length !== 5) {
    throw new Error(`INFERNOYARDPROPS.as:${block.line}: the Block no longer has 3 steps and 5 health levels`);
  }
  block.quantity = [...INFERNO_YARD.BLOCK_QUANTITY];
  for (const one of INFERNO_YARD.BLOCK_4_5) {
    block.steps.push({ r1: one.cost, r2: one.cost, r3: 0, r4: 0, time: one.time, re: [[UNDER_HALL, 1, one.hall]] });
  }
  block.biggerYard = "levels 4-5 and 320 Blocks beta 12";
}

/* ── Brimstone runes (owner, 5 Dec 2026, beta 12) ─────────────────────────────
 *
 * The Inferno's own ladder in place of the surface's Fortify (desk
 * inferno-numbers, "runes=health"): four rune levels on the Under Hall, the
 * Resource Pods and the Sharpshooter, Blast, Quake and Magma Towers, each
 * needing Under Hall 7, 8, 9 and 10 in turn. They ride the fortify ladder
 * (`fortify` here, `fort` and its `cF` countdown on the building), so the
 * worker, cancel, speed-up and catch-up rules are Fortify's; what a rune does
 * in a fight is the combat rules' (`runeHealthPercent`, `runeSlowPercent`,
 * `stats.ts`). Prices are the draft's (review-desk/drafts/inferno-numbers.md
 * §5): rune 1 below, rune 2 x2.5, rune 3 x5, rune 4 x10, Bone / Coal /
 * Sulfur / Magma; times per row. Flash's Inferno had no fortify ladder at all
 * (no `can_fortify` in `INFERNOYARDPROPS.as`).
 */
const RUNE_SCALE = [1, 2.5, 5, 10];
const RUNE_HALLS = [7, 8, 9, 10];
const RUNE_LADDERS = [
  // [types, rune 1 price, times]
  [[21, 130], [250000, 250000, 125000, 125000], [21600, 43200, 86400, 172800]],
  [[129, 132], [400000, 400000, 200000, 200000], [21600, 43200, 86400, 172800]],
  [[UNDER_HALL], [500000, 500000, 250000, 250000], [43200, 86400, 172800, 345600]],
  [[6], [100000, 100000, 0, 50000], [10800, 21600, 43200, 86400]],
];
for (const [types, price, times] of RUNE_LADDERS) {
  for (const type of types) {
    const entry = infernos.find((one) => one.id === type);
    if (!entry) throw new Error(`INFERNOYARDPROPS.as: no entry ${type} for a Brimstone rune`);
    if (entry.fortify.length > 0) throw new Error(`INFERNOYARDPROPS.as:${entry.line}: id ${type} already fortifies`);
    entry.fortify = RUNE_SCALE.map((scale, k) => ({
      r1: price[0] * scale,
      r2: price[1] * scale,
      r3: price[2] * scale,
      r4: price[3] * scale,
      time: times[k],
      re: [[UNDER_HALL, 1, RUNE_HALLS[k]]],
    }));
  }
}

/* ── Emit ─────────────────────────────────────────────────────────────────── */

const re = (list) => `[${list.map((one) => `[${one.join(",")}]`).join(",")}]`;

const step = (one) => `[${one.r1},${one.r2},${one.r3},${one.r4},${one.time},${re(one.re)}]`;

/** The trailing `, { produce, cycleTime, capacity }`, or nothing at all. */
const stats = (one) =>
  one
    ? `, {\n` +
      `    produce: [${one.produce.join(",")}],\n` +
      `    cycleTime: [${one.cycleTime.join(",")}],\n` +
      `    capacity: [${one.capacity.join(",")}],\n` +
      `  }`
    : "";

/** One cost row per entry, each under a comment citing `file`. */
const costRows = (list, file) =>
  list
    .map(
      (entry) =>
        `  // ${entry.id} ${entry.name}${entry.kind ? ` (${entry.kind})` : ""} ` +
        `— ${entry.source ?? `${file}:${entry.line}`}${entry.mr2 ? `, Map Room 2 override ${entry.mr2}` : ""}` +
        `${entry.capped ? `, capped at level ${entry.capped} (D16)` : ""}` +
        `${entry.anyHall ? ", upgrades need no hall (beta 8)" : ""}` +
        `${entry.hccLevels ? `, ${entry.hccLevels}` : ""}` +
        `${entry.biggerYard ? `, ${entry.biggerYard}` : ""}\n` +
        `  [${entry.id}, ${JSON.stringify(entry.name)}, ${JSON.stringify(entry.kind)}, ` +
        `${entry.group}, [\n` +
        entry.steps.map((one) => `    ${step(one)},`).join("\n") +
        `\n  ], [${entry.quantity.join(",")}]${stats(entry.stats)}],`,
    )
    .join("\n");

const rows = costRows(entries, "YARD_PROPS.as");

/** `[type, blocked, hp, fortify, capacity]`, one line unless it fortifies. */
const traitRows = (list) =>
  list
    .map((entry) => {
      const fortify =
        entry.fortify.length === 0
          ? "[]"
          : `[\n${entry.fortify.map((one) => `    ${step(one)},`).join("\n")}\n  ]`;
      const capacity = entry.stats ? [] : entry.capacity;
      return (
        `  [${entry.id}, ${entry.blocked}, [${entry.hp.join(",")}], ${fortify}, ` +
        `[${capacity.join(",")}]],`
      );
    })
    .join("\n");

const OUTPOST_SECTION = `
/* ── Outposts ───────────────────────────────────────────────────────────────── */

/**
 * Which props table a yard builds from: a player's main yard, one of their
 * Map Room 2 outposts, which swaps in \`OUTPOST_YARD_PROPS._outpostProps\` for the
 * whole table (\`client/scripts/GLOBAL.as:716-723\`), or their Inferno yard, which
 * swaps in \`INFERNOYARDPROPS._infernoYardProps\` the same way (\`:718-719\`).
 */
export type YardKind = "main" | "outpost" | "inferno";

/**
 * The kind a yard's pictures are picked by: a {@link YardKind}, or a
 * Frostmaw yard of the Frozen Wasteland (\`"frost"\`), which fights and reads
 * the props as a main yard but has looks of its own where it has them
 * (\`buildingArtTiers.ts\` \`FROST_YARD_ART\`).
 */
export type ArtYardKind = YardKind | "frost";

/**
 * The outpost core, the outpost's Town Hall.
 *
 * It registers itself as \`GLOBAL.townHall\` (\`client/scripts/BUILDING112.as:66-74\`)
 * and never leaves level 1, so an outpost's caps are every row's \`quantity[1]\`.
 * It cannot be built, upgraded or recycled; the server places it when an empty
 * outpost loads (\`client/scripts/BASE.as:1605-1614\`).
 */
export const OUTPOST_CORE_TYPE = ${OUTPOST_CORE};

/**
 * The outpost yard's rows, in the same shape as {@link BUILDING_COST_ROWS}.
 *
 * Source: \`client/scripts/OUTPOST_YARD_PROPS.as\`, read exactly as the main
 * table is, with none of the Map Room 2 overrides: \`GLOBAL.SetBuildingProps\`
 * applies those to the main table only (\`client/scripts/GLOBAL.as:724-747\`).
 * Types the outpost table has no \`costs\` for, such as the Storage Silo, the
 * Map Room and the Radio, have no row.
 *
 * Not every row is buildable: see {@link OUTPOST_TRAIT_ROWS} for \`blocked\`.
 */
export const OUTPOST_COST_ROWS: readonly CostRow[] = [
${costRows(outposts, "OUTPOST_YARD_PROPS.as")}
];

/**
 * \`[type, blocked, hp, fortify, capacity]\`, one per outpost row.
 *
 * - \`blocked\` is the props \`"block": true\`, which keeps a type out of the build
 *   menu whatever its \`quantity\` says (\`client/scripts/BUILDINGSPOPUP.as:132\`).
 *   The Catapult has \`quantity[1]\` 1 and is blocked.
 * - \`hp[level - 1]\` is the maximum health, the outpost's own ladder. The
 *   railgun's level 6 reads 13,200, below its level 5's 75,500; it looks like a
 *   typo for 132,000, and is kept as Flash ran it.
 * - \`fortify[k]\` is the step that takes fortification \`k\` to \`k + 1\`
 *   (\`client/scripts/BFOUNDATION.as:2099-2102\`), present only on entries with
 *   \`can_fortify\` (\`client/scripts/BASE.as:4015-4017\`).
 * - \`capacity[level - 1]\` is the Flinger's payload or the monster room of
 *   Housing or a Bunker; empty on the harvesters, whose buffer is in \`stats\`.
 */
export type OutpostTraitRow = readonly [
  type: number,
  blocked: boolean,
  hp: readonly number[],
  fortify: readonly CostStep[],
  capacity: readonly number[],
];

export const OUTPOST_TRAIT_ROWS: readonly OutpostTraitRow[] = [
${traitRows(outposts)}
];

/**
 * The main yard's fortify ladders, \`[type, steps]\`: the Storage Silo, the Town
 * Hall and the cannon, sniper, laser, tesla, flak and railgun towers
 * (\`client/scripts/YARD_PROPS.as\`, entries with \`can_fortify\`). Every step
 * requires a Town Hall of level 5, 6, 7 and 8 in turn. The Map Room 2 overrides
 * leave them alone (\`client/scripts/GLOBAL.as:615-712\`).
 */
export const MAIN_FORTIFY_ROWS: readonly (readonly [type: number, steps: readonly CostStep[]])[] = [
${entries
  .filter((one) => one.fortify.length > 0)
  .map((one) => `  [${one.id}, [\n${one.fortify.map((one) => `    ${step(one)},`).join("\n")}\n  ]],`)
  .join("\n")}
];
`;

const INFERNO_SECTION = `
/* ── Inferno ────────────────────────────────────────────────────────────────── */

/**
 * The Under Hall, the Inferno yard's Town Hall. It shares the Town Hall's type
 * id, so every \`re\` names \`[14, 1, level]\` and \`quantity[level]\` is read at
 * its level, 0 to 10 (levels 7-10 are beta 12's, \`tools/lib/infernoYard.mjs\`).
 * It is never built, only upgraded: the server places it with the Flash start
 * layout (\`client/scripts/BASE.as:1616-1656\`).
 */
export const UNDER_HALL_TYPE = ${UNDER_HALL};

/**
 * The Inferno yard's rows, in the same shape as {@link BUILDING_COST_ROWS}.
 *
 * Source: \`client/scripts/INFERNOYARDPROPS.as\`, read exactly as the main table
 * is, with none of the Map Room 2 overrides: \`GLOBAL.SetBuildingProps\` swaps
 * this table in wholesale for an Inferno yard (\`client/scripts/GLOBAL.as:718-719\`).
 * Prices and times are Flash's, the Juicer's 1M/1M/1M included (owner
 * decisions I16, R1-R4, \`docs/design/inferno.md\` §2.1). \`r1\`..\`r4\` are Bone,
 * Coal, Sulfur and Magma here.
 *
 * Not every row is buildable: see {@link INFERNO_BUILDABLE_TYPES}.
 */
export const INFERNO_COST_ROWS: readonly CostRow[] = [
${costRows(infernos, "INFERNOYARDPROPS.as")}
];

/**
 * \`[type, blocked, hp, fortify, capacity]\`, one per Inferno row, in the shape of
 * {@link OUTPOST_TRAIT_ROWS}. \`capacity\` is the Housing Bunker's (the
 * Compound's) monster room (\`[200, 300, 520, 640, 900, 1200]\`, level 6 cut from
 * Flash's 1,820 in beta 12) and the blocked Flinger's and Housing's.
 */
export const INFERNO_TRAIT_ROWS: readonly OutpostTraitRow[] = [
${traitRows(infernos)}
];

/**
 * The highest level each capped type reaches while the server's
 * \`INFERNO_NEXT\` switch is off (owner, 18 Dec 2026, desk inferno-hide1:
 * beta 12 ships the bigger yard hidden): the Under Hall at 6 and the Block at
 * 3, as in beta 11 (\`tools/lib/infernoYard.mjs\`).
 */
export const INFERNO_TOPS_BEFORE_NEXT: Readonly<Record<number, number>> = { ${Object.entries(INFERNO_YARD.TOPS_BEFORE_NEXT)
  .map(([type, top]) => `${type}: ${top}`)
  .join(", ")} };

/**
 * The Compound's room by level before beta 14, Flash's: what a Compound from
 * before the change keeps (\`bunkerRoom\`, transferRules.ts).
 */
export const COMPOUND_CAPACITY_BEFORE_NEXT: readonly number[] = [${INFERNO_YARD.COMPOUND_FLASH_CAPACITY.join(", ")}];

/**
 * The types the Inferno build menu may offer: filed under one of the four menu
 * tabs (\`client/scripts/BUILDINGSPOPUP.as:28-35\`), not \`block\`ed (\`:132\`), and
 * allowed at least one at some Under Hall level. Everything else in
 * {@link INFERNO_COST_ROWS} (the Under Hall, Flinger, Housing, …) is blocked.
 */
export const INFERNO_BUILDABLE_TYPES: readonly number[] = [${infernos
  .filter(inInfernoMenu)
  .map((one) => one.id)
  .join(", ")}];
`;

const header = `/**
 * Building costs, one row per building type. GENERATED — do not edit by hand.
 *
 * Source: \`client/scripts/YARD_PROPS.as\`, the \`costs\` and \`quantity\` fields of
 * each entry in \`_yardProps\` (declared at :9), with the Map Room 2 price
 * changes from \`GLOBAL.changeNotMaproom3SpecificBuildings()\`
 * (\`client/scripts/GLOBAL.as:615-714\`) applied on top, because this project
 * runs Map Room 2 as the default overworld. Four rows are this project's own
 * decisions: the Map Room (11) stops at level 2, the Radio Tower (113)
 * needs Town Hall 2 (\`docs/design/yard-buildings.md\` §5.7), and Town Hall 10
 * allows a fourth Laser Tower (23) and Tesla Tower (25). Types 201 and up are this
 * project's own decorations, which Flash never had. Regenerate with
 * \`node tools/gen-building-costs.mjs\` from \`web/\`.
 *
 * A row is \`[type, name, kind, group, costs, quantity]\`, with a seventh
 * element, \`stats\`, on the five types that carry an economy ladder.
 *
 * \`costs[k]\` is the step that *leaves* level \`k\`: \`costs[0]\` is the initial
 * build, \`costs[1]\` the level 1 to 2 upgrade, and so on, so a type's maximum
 * level is \`costs.length\` (\`client/scripts/BFOUNDATION.as:2668-2700\`; spec
 * \`docs/specs/base-building.md:412-413\`). \`kind\` is the props \`type\` string —
 * \`wall\`, \`trap\`, \`tower\`, \`resource\`, \`special\`, \`decoration\` and a few
 * others — and \`group\` is the build-menu tab.
 *
 * \`quantity[hall]\` is how many of this type a yard may hold at Town Hall level
 * \`hall\` (spec \`:400\`); it is empty for a type the props table does not cap.
 *
 * \`stats\` is present only on the four harvesters (types 1 to 4) and the
 * Storage Silo (type 6), the types whose numbers the economy audit derives
 * from (spec \`:484-526\`). Other entries in the props file spell \`capacity\`
 * and \`produce\` for monsters, Flinger payloads and bunker room, none of which
 * is a resource amount, so they carry no \`stats\` here.
 *
 * The two copies of this table, here and in the other of
 * \`web/src/game/yard/buildingCostData.ts\` and
 * \`server/src/game-data/buildingCosts.ts\`, hold identical rows on purpose: the
 * client shows a price and the server charges it, and a disagreement between
 * them is a bug the player pays for.
 */

/**
 * One prerequisite: at least \`count\` buildings of \`type\` at \`level\` or above.
 *
 * The middle element is the count, not a spare
 * (\`client/scripts/BASE.as:3884-3932\`).
 */
export type CostRequirement = readonly [type: number, count: number, level: number];

/**
 * One cost step: \`[r1, r2, r3, r4, time, re]\`.
 *
 * \`r1\`..\`r4\` are twigs, pebbles, putty and goo; \`time\` is the build or upgrade
 * countdown in seconds, which is free to finish at 300 or below
 * (\`client/scripts/BFOUNDATION.as:2063-2083\`).
 */
export type CostStep = readonly [
  r1: number,
  r2: number,
  r3: number,
  r4: number,
  time: number,
  re: readonly CostRequirement[],
];

/**
 * A harvester's or silo's economy ladder, indexed by level minus one.
 *
 * \`produce[l - 1]\` is what a level \`l\` harvester adds to its buffer each
 * cycle, \`cycleTime[l - 1]\` is how many seconds that cycle takes at full
 * health, and \`capacity[l - 1]\` is the buffer it fills
 * (\`client/scripts/BRESOURCE.as:425\`, \`:385\`, \`:444\`). For the Storage Silo
 * \`capacity[l - 1]\` is instead what a finished silo adds to every resource
 * pool's cap (\`client/scripts/BASE.as:4705-4828\`), and \`produce\` and
 * \`cycleTime\` are empty because a silo produces nothing.
 */
export interface BuildingStats {
  readonly produce: readonly number[];
  readonly cycleTime: readonly number[];
  readonly capacity: readonly number[];
}

export type CostRow = readonly [
  type: number,
  name: string,
  /** The props \`type\` string: \`wall\`, \`trap\`, \`tower\`, \`decoration\`, … */
  kind: string,
  /** The build-menu group the props table files this type under. */
  group: number,
  costs: readonly CostStep[],
  /** Cap on how many of this type a yard may hold, indexed by Town Hall level. */
  quantity: readonly number[],
  /** Present on the harvesters (1 to 4) and the Storage Silo (6) only. */
  stats?: BuildingStats,
];

export const BUILDING_COST_ROWS: readonly CostRow[] = [
`;

const SERVER_FOOTER = `
/** One building type's costs, keyed lookups over {@link BUILDING_COST_ROWS}. */
export interface BuildingCost {
  readonly name: string;
  readonly kind: string;
  readonly group: number;
  readonly costs: readonly CostStep[];
  readonly quantity: readonly number[];
  /** Undefined for every type but the harvesters (1 to 4) and the Storage Silo (6). */
  readonly stats: BuildingStats | undefined;
}

/** Every row above, keyed by type id. */
export const COSTS: Record<number, BuildingCost> = Object.fromEntries(
  BUILDING_COST_ROWS.map(([type, name, kind, group, costs, quantity, stats]) => [
    type,
    { name, kind, group, costs, quantity, stats },
  ])
);

/** Every row of {@link OUTPOST_COST_ROWS}, keyed by type id. */
export const OUTPOST_COSTS: Record<number, BuildingCost> = Object.fromEntries(
  OUTPOST_COST_ROWS.map(([type, name, kind, group, costs, quantity, stats]) => [
    type,
    { name, kind, group, costs, quantity, stats },
  ])
);

/** Every row of {@link INFERNO_COST_ROWS}, keyed by type id. */
export const INFERNO_COSTS: Record<number, BuildingCost> = Object.fromEntries(
  INFERNO_COST_ROWS.map(([type, name, kind, group, costs, quantity, stats]) => [
    type,
    { name, kind, group, costs, quantity, stats },
  ])
);

/** One outpost type's {@link OutpostTraitRow}, keyed. */
export interface OutpostTraits {
  /** Kept out of the build menu whatever \`quantity\` says. */
  readonly blocked: boolean;
  /** Maximum health, \`hp[level - 1]\`. */
  readonly hp: readonly number[];
  /** \`fortify[k]\` takes fortification \`k\` to \`k + 1\`; empty when it cannot fortify. */
  readonly fortify: readonly CostStep[];
  /** Flinger payload or monster room, \`capacity[level - 1]\`; empty for everything else. */
  readonly capacity: readonly number[];
}

/** Every row of {@link OUTPOST_TRAIT_ROWS}, keyed by type id. */
export const OUTPOST_TRAITS: Record<number, OutpostTraits> = Object.fromEntries(
  OUTPOST_TRAIT_ROWS.map(([type, blocked, hp, fortify, capacity]) => [
    type,
    { blocked, hp, fortify, capacity },
  ])
);

/** Every row of {@link INFERNO_TRAIT_ROWS}, keyed by type id. */
export const INFERNO_TRAITS: Record<number, OutpostTraits> = Object.fromEntries(
  INFERNO_TRAIT_ROWS.map(([type, blocked, hp, fortify, capacity]) => [
    type,
    { blocked, hp, fortify, capacity },
  ])
);

/** The highest Under Hall while \`INFERNO_NEXT\` is off. */
const HALLS_BEFORE_NEXT = INFERNO_TOPS_BEFORE_NEXT[14] ?? 6;

/**
 * {@link INFERNO_COSTS} cut at {@link INFERNO_TOPS_BEFORE_NEXT}: the Inferno's
 * table while the server's \`INFERNO_NEXT\` switch is off (beta 12 ships the
 * bigger yard hidden, owner 18 Dec 2026). No Under Hall 7 and no Block 4, so
 * every path that prices a step (upgrade, Shiny, walls, planner, catch-up)
 * refuses them; the counts stop there too, so no refusal names a hidden hall.
 */
export const INFERNO_COSTS_BEFORE_NEXT: Record<number, BuildingCost> = Object.fromEntries(
  Object.entries(INFERNO_COSTS).map(([type, row]) => {
    const top = INFERNO_TOPS_BEFORE_NEXT[Number(type)];
    const quantity = row.quantity.slice(0, HALLS_BEFORE_NEXT + 1);
    return [type, { ...row, quantity, ...(top === undefined ? {} : { costs: row.costs.slice(0, top) }) }];
  })
);

/**
 * The cost table a yard of \`kind\` builds from: the main yard's, the outpost's or
 * the Inferno's, each of which replaces the main one wholesale
 * (\`client/scripts/GLOBAL.as:716-723\`). The Inferno's is cut while
 * \`INFERNO_NEXT\` is off ({@link INFERNO_COSTS_BEFORE_NEXT}).
 */
export const propsFor = (kind: YardKind): Record<number, BuildingCost> =>
  kind === "outpost"
    ? OUTPOST_COSTS
    : kind === "inferno"
      ? infernoConfig.next
        ? INFERNO_COSTS
        : INFERNO_COSTS_BEFORE_NEXT
      : COSTS;

/** The costs for a building type, or undefined for a type this table has no row for. */
export const costOf = (type: number, kind: YardKind = "main"): BuildingCost | undefined =>
  propsFor(kind)[type];

/** The Storage Silo, the only building that raises a resource pool's cap. */
export const STORAGE_SILO_TYPE = 6;

/**
 * A harvester's production ladder, or undefined for anything that is not one.
 *
 * The four harvester types are the resource ids: type 1 banks \`r1\`, type 2
 * \`r2\`, and so on (spec \`docs/specs/base-building.md:578-590\`). The Storage
 * Silo carries a \`capacity\` ladder but produces nothing, so it reads as
 * undefined here and through {@link siloCapacity} instead. An outpost's
 * harvesters have their own ladder in the outpost table.
 */
export const productionOf = (type: number, kind: YardKind = "main"): BuildingStats | undefined => {
  const stats = propsFor(kind)[type]?.stats;
  return stats && stats.produce.length > 0 ? stats : undefined;
};

/**
 * What one finished Storage Silo at \`level\` adds to every resource pool's cap.
 *
 * \`level\` is the building's own level, 1 to 10, matching the \`capacity[l - 1]\`
 * lookup the client makes (\`client/scripts/BASE.as:4705-4828\`). A silo still
 * counting its initial build down is level 0 and adds nothing, which is what
 * the 0 for an out-of-range level says. The Inferno silo has a ladder of its own.
 */
export const siloCapacity = (level: number, kind: YardKind = "main"): number =>
  (kind === "inferno" ? INFERNO_COSTS : COSTS)[STORAGE_SILO_TYPE]?.stats?.capacity[level - 1] ?? 0;

/**
 * The highest level a type can reach, which is the number of cost steps it has
 * (spec \`docs/specs/base-building.md:412-413\`). 0 for an unknown type. The
 * outpost table caps several types lower: a Flinger at 4, a Hatchery at 3,
 * Housing and the laser, tesla, flak and railgun at 6.
 */
export const maxLevel = (type: number, kind: YardKind = "main"): number =>
  propsFor(kind)[type]?.costs.length ?? 0;

/**
* The fortify ladder of a type in a yard of \`kind\`, empty when it has none.
 *
 * The main yard's (Storage Silo, Town Hall, six towers) is {@link MAIN_FORTIFY_ROWS};
 * an outpost's and the Inferno's are their trait rows'. Walls, harvesters, housing
 * and the bunker have none.
 */
export const fortifyStepsOf = (type: number, kind: YardKind): readonly CostStep[] =>
  kind === "outpost"
    ? (OUTPOST_TRAITS[type]?.fortify ?? [])
    : kind === "inferno"
      ? // Brimstone runes (beta 12) only while \`INFERNO_NEXT\` is on.
        infernoConfig.next
        ? (INFERNO_TRAITS[type]?.fortify ?? [])
        : []
      : (MAIN_FORTIFY_ROWS.find(([one]) => one === type)?.[1] ?? []);

/**
 * The hall type of a yard: the Town Hall, the core on an outpost, or the Under
 * Hall in the Inferno, which shares the Town Hall's id.
 */
export const hallTypeOf = (kind: YardKind): number =>
  kind === "outpost" ? OUTPOST_CORE_TYPE : kind === "inferno" ? UNDER_HALL_TYPE : 14;

/**
 * The wall types.
 *
 * 18 is a legacy entry the Flash client rewrites to \`t: 17, l: 2\` on load
 * (\`client/scripts/BASE.as:1523-1526\`), so it shares type 17's cost ladder and
 * has none of its own.
 */
export const WALL_TYPES: readonly number[] = [17, 18];

/** The trap types: Booby Trap and Heavy Trap. Both have a single level. */
export const TRAP_TYPES: readonly number[] = [24, 117];
`;

const body = `${header}${rows}\n];\n${OUTPOST_SECTION}${INFERNO_SECTION}`;

writeFileSync(WEB_OUT, body, "utf8");
// The server's lookups read the Inferno switch (\`INFERNO_NEXT\`); the client's read \`flags.infernoNext\`.
const SERVER_IMPORTS = `import { infernoConfig } from "../config/InfernoConfig.js";\n\n`;
writeFileSync(SERVER_OUT, `${SERVER_IMPORTS}${body}${SERVER_FOOTER}`, "utf8");

const steps = entries.reduce((total, one) => total + one.steps.length, 0);
const statted = entries.filter((one) => one.stats).map((one) => one.id);
console.log(
  `${entries.length} building types, ${steps} cost steps, ` +
    `stats on ${statted.length} (${statted.join(", ")})`,
);
console.log(`-> ${WEB_OUT}`);
console.log(`-> ${SERVER_OUT}`);
console.log(
  entries
    .map(
      (one) =>
        `${one.id}\t${one.name}\t${one.kind}\tg${one.group}\t` +
        `${one.steps.length} steps\tquantity ${one.quantity.length}` +
        `${one.stats ? "\tstats" : ""}${one.mr2 ? `\tMR2 ${one.mr2}` : ""}`,
    )
    .join("\n"),
);
console.log(
  `outposts: ${outposts.length} types, ` +
    `buildable ${outposts
      .filter(inOutpostMenu)
      .map((one) => `${one.id}x${one.quantity[1]}/L${one.steps.length}`)
      .join(" ")}, ` +
    `fortify on ${outposts
      .filter((one) => one.fortify.length > 0)
      .map((one) => one.id)
      .join(", ")}`,
);
console.log(
  `inferno: ${infernos.length} types, ` +
    `buildable ${infernos
      .filter(inInfernoMenu)
      .map((one) => `${one.id}x[${one.quantity}]/L${one.steps.length}`)
      .join(" ")}, ` +
    `fortify on ${infernos
      .filter((one) => one.fortify.length > 0)
      .map((one) => one.id)
      .join(", ")}`,
);
