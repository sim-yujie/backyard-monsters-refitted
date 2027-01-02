import { afterAll, describe, expect, mock, setSystemTime, test } from "bun:test";

import { BaseType } from "../../../enums/Base.js";
import { AllianceType } from "../../../enums/Alliance.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";
import { attackerBasesLike } from "../../../testing/attackerBases.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import { MAP_HEIGHT, MAP_WIDTH, withExtraReach, type HexShape } from "../../../game-rules/maproom/range.js";
import { isVisible, type RevealedCell, type SightSource } from "../../../game-rules/maproom/sight.js";

/**
 * The equivalence check for the in-memory alliance sight (server lag fix,
 * 15 Dec 2026): random alliances, random writes (takeovers, lost bases,
 * Flinger changes, moves, members joining, leaving and changing world,
 * Flingers finishing on their own clock, the alliance's extra reach, an
 * offline tool), each announced the way the server announces it. After every
 * step, every cell around the alliance and a sample of the rest of the world
 * must answer exactly as the old full rebuild of the union would have
 * (`isVisible` over every member's circles and cells read fresh), the
 * `/sight` lists must hold the same circles and cells, and `sv` must move
 * exactly when a cell the player sees, one of their own bases or an
 * attacker's does. Three maps follow along on nothing but what they are sent
 * (`since`), asking after every write, now and then, and never before the
 * end: each must light exactly the same cells.
 */

type Row = Record<string, unknown>;
const tables = new Map<unknown, Row[]>([[User, []], [Save, []], [AttackLogs, []], [WorldMapCell, []]]);
let bonusRows: Row[] = [];
const strings = new Map<string, string>();
const redis = memoryRedis(strings);
const em = {
  find: async (entity: unknown, where: Row) => (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where)),
  findOne: async (entity: unknown, where: Row) => (tables.get(entity) ?? []).find((row) => matchesWhere(row, where)) ?? null,
  populate: async () => {},
  // The attackers' bases (`ATTACKER_BASES_SQL`), else the alliance bonuses' query.
  execute: async (sql: string, params: unknown[] = []) =>
    sql.includes("FROM bym.world_map_cell")
      ? attackerBasesLike(tables.get(AttackLogs) ?? [], tables.get(WorldMapCell) ?? [], params)
      : bonusRows,
};
mock.module("../../../server.js", () => ({ postgres: { em }, redis }));

const { getPlayerSight, getPlayerSightView, invalidateAllianceSight, invalidatePlayerSight, invalidateSight } =
  await import("./sightService.js");
const { resetSightHistory } = await import("./sightHistory.js");
const { SightCopy } = await import("../../../testing/sightCopy.js");
const { resetAllianceSights } = await import("./allianceSight.js");
const { allianceSightGenerationKey } = await import("./sightCacheKeys.js");
const { flingerLevelsNow } = await import("../../yard/flingerLevelsNow.js");
const { ownRevealedCells, ownSources } = await import("./sightBuilder.js");

const WORLD = "w1";
const ALLIANCE = 9;
const START = 1_900_000_000;

/** mulberry32: the same steps on every run. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** The old full rebuild: every member's circles and cells, read fresh, widened, plus the looker's own half. */
const reference = async (looker: number, now: number) => {
  setSystemTime(new Date(now * 1000));
  const users = tables.get(User)!.filter((u) => u.alliance_id === ALLIANCE);
  const saves = tables.get(Save)!.filter((s) => s.type === BaseType.MAIN && s.worldid === WORLD && users.some((u) => u.userid === s.userid));
  const baseids = saves.flatMap((s) => [s.baseid as string, ...((s.outposts as [number, number, string][]) ?? []).map(([, , b]) => b)]);
  const levels = await flingerLevelsNow(baseids);
  const extra = bonusRows.length ? 1 : 0;
  const widen = (source: SightSource) => ({ ...source, reach: withExtraReach(source.reach, extra) });
  const asOwn = (s: Row) => ({
    homebase: s.homebase as string[],
    flinger: levels.has(s.baseid as string) ? levels.get(s.baseid as string) : (s.flinger as number),
    outposts: (s.outposts as [number, number, string][]) ?? [],
  });
  const allySources: SightSource[] = [];
  const allyRevealed: RevealedCell[] = [];
  for (const save of saves) {
    allySources.push(...ownSources(asOwn(save), levels).map(widen));
    allyRevealed.push(...ownRevealedCells(asOwn(save)));
  }
  const own = saves.find((s) => s.userid === looker)!;
  const sources = [...ownSources(asOwn(own), levels).map(widen), ...allySources];
  const revealed = [...ownRevealedCells(asOwn(own)), ...allyRevealed];
  const mine = [...ownSources(asOwn(own), levels).map(widen), ...ownRevealedCells(asOwn(own))];
  return { sources, revealed, mine };
};

const sortedKey = (list: readonly { x: number; y: number; reach?: number }[]) =>
  list.map((c) => `${c.x},${c.y},${c.reach ?? ""}`).sort().join(";");

/** One random alliance of `members` players around the world's corner seam, and the writes that change it. */
const world = (rand: () => number, members: number) => {
  let next = 1;
  const cellNear = (): [number, number] => [wrap(780 + Math.floor(rand() * 50), MAP_WIDTH), wrap(780 + Math.floor(rand() * 50), MAP_HEIGHT)];
  const flingerRow = (baseid: string, now: number): Row => {
    const level = Math.floor(rand() * 5);
    if (rand() < 0.15) return { baseid, flinger: level }; // a row written without its buildings
    const upgrading = level < 4 && rand() < 0.3;
    return {
      baseid,
      flinger: level,
      savetime: now,
      buildingdata: { "9": { id: 9, t: 5, l: level, X: 0, Y: 0, ...(upgrading ? { cU: 10 + Math.floor(rand() * 200), cL: 32_400 } : {}) } },
      buildinghealthdata: {},
    };
  };
  const users: Row[] = [];
  const saves: Row[] = [];
  for (let u = 1; u <= members + 2; u++) {
    users.push({ userid: u, alliance_id: u <= members ? ALLIANCE : null });
    const [x, y] = cellNear();
    const outposts: [number, number, string][] = [];
    const count = Math.floor(rand() * 8);
    for (let i = 0; i < count; i++) {
      const [ox, oy] = cellNear();
      const baseid = `o${next++}`;
      outposts.push([ox, oy, baseid]);
      // Now and then an outpost whose save row is gone: its cell shows, it has no circle.
      if (rand() > 0.1) saves.push(flingerRow(baseid, START));
    }
    saves.push({ ...flingerRow(`m${u}`, START), type: BaseType.MAIN, userid: u, worldid: WORLD, homebase: [String(x), String(y)], outposts });
  }
  tables.set(User, users);
  tables.set(Save, saves);

  const mainOf = (u: number) => saves.find((s) => s.type === BaseType.MAIN && s.userid === u)!;
  const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)]!;
  const others = () => users.map((u) => u.userid as number).filter((u) => u !== 1);
  let now = START;

  /** Each write as the server makes it, announced as the server announces it. Returns its name. */
  const steps: (() => Promise<string>)[] = [
    async () => {
      // Takeover: an outpost changes hands between two players (either may be outside the alliance).
      const from = mainOf(pick(others()));
      const to = mainOf(pick(others()));
      const list = from.outposts as [number, number, string][];
      if (!list.length || from === to) return "takeover (none)";
      const taken = list.splice(Math.floor(rand() * list.length), 1)[0]!;
      (to.outposts as unknown[]).push(taken);
      await invalidateSight(to.userid as number, "bases");
      await invalidateSight(from.userid as number, "bases");
      return "takeover";
    },
    async () => {
      // A camp taken: a new outpost save.
      const to = mainOf(pick(others()));
      const [x, y] = cellNear();
      const baseid = `o${next++}`;
      saves.push(flingerRow(baseid, now));
      (to.outposts as unknown[]).push([x, y, baseid]);
      await invalidateSight(to.userid as number, "bases");
      return "camp taken";
    },
    async () => {
      // A Flinger built, upgraded, destroyed or its upgrade started or sped up, on a written yard.
      const owner = mainOf(pick(others()));
      const yards = [owner.baseid as string, ...(owner.outposts as [number, number, string][]).map(([, , b]) => b)];
      const row = saves.find((s) => s.baseid === pick(yards));
      if (!row) return "flinger (row gone)";
      Object.assign(row, flingerRow(row.baseid as string, now), row.type ? { type: row.type } : {});
      // Most writes name their yard (a yard action, a load, an attack's landing); a few do not.
      if (rand() < 0.7) await invalidateSight(owner.userid as number, { yards: [row.baseid as string] });
      else await invalidateSight(owner.userid as number);
      return "flinger write";
    },
    async () => {
      // A main yard moved.
      const owner = mainOf(pick(others()));
      const [x, y] = cellNear();
      owner.homebase = [String(x), String(y)];
      await invalidateSight(owner.userid as number);
      return "move";
    },
    async () => {
      // Someone leaves or joins.
      const who = pick(others());
      const u = users.find((row) => row.userid === who)!;
      const was = u.alliance_id as number | null;
      u.alliance_id = was ? null : ALLIANCE;
      await invalidatePlayerSight(u.userid as number);
      await invalidateAllianceSight(ALLIANCE);
      return was ? "leave" : "join";
    },
    async () => {
      // A member moves to another world and back.
      const owner = mainOf(pick(others()));
      owner.worldid = owner.worldid === WORLD ? "w2" : WORLD;
      await invalidateSight(owner.userid as number);
      return "world change";
    },
    async () => {
      // Time passes: Flingers finish on their own clock, nothing is written.
      now += Math.floor(rand() * 120);
      return "time";
    },
    async () => {
      // Conquest's Teratorn lit or put out.
      bonusRows = bonusRows.length ? [] : [{ type: AllianceType.CONQUEST, stars: { teratorn: 10 } }];
      return "extra reach";
    },
    async () => {
      // An offline tool takes a member's outpost away and drops the generation key.
      const owner = mainOf(pick(others()));
      (owner.outposts as unknown[]).splice(0, 1);
      await redis.del(allianceSightGenerationKey(ALLIANCE));
      return "offline tool";
    },
  ];
  return { steps, now: () => now };
};

type Copy = InstanceType<typeof SightCopy>;

const compare = async (shape: HexShape, at: number, label: string, copies: readonly Copy[] = []) => {
  process.env.MR2_HEX_SHAPE = shape;
  const looker = { userid: 1, alliance_id: ALLIANCE, save: tables.get(Save)!.find((s) => s.type === BaseType.MAIN && s.userid === 1) } as unknown as User;
  // The looker's own half fresh (its 30-second cache is today's behaviour, not what is checked here).
  await invalidatePlayerSight(1);
  const expected = await reference(1, at);
  const view = await getPlayerSightView(looker);
  const lists = await getPlayerSight(looker);

  for (const copy of copies) copy.apply(view.since(copy.sv));

  let checked = 0;
  /** Every lit cell looked at, for telling whether the sight moved. */
  const lit: string[] = [];
  // Every cell of the alliance's corner (across both seams), in 11 x 11 zones as getarea asks them.
  for (let zx = 760; zx < 860; zx += 11) {
    for (let zy = 760; zy < 860; zy += 11) {
      const zone = view.zone(zx, zy, 10, 10, shape);
      for (const [key, seen] of zone) {
        const [x, y] = key.split(",").map(Number);
        const cell = { x: wrap(x!, MAP_WIDTH), y: wrap(y!, MAP_HEIGHT) };
        const want = isVisible(cell, expected.sources, expected.revealed, shape);
        if (seen !== want) throw new Error(`${label}: cell ${cell.x},${cell.y} is ${seen}, the full rebuild says ${want}`);
        for (const copy of copies) {
          if (copy.lit(cell.x, cell.y, shape) !== want) throw new Error(`${label}: a map shows ${cell.x},${cell.y} ${want ? "dark" : "lit"}`);
        }
        if (want) lit.push(key);
        checked++;
      }
    }
  }
  // A sample of the rest of the world.
  for (let i = 0; i < 300; i++) {
    const x = (i * 263) % MAP_WIDTH;
    const y = (i * 151 + 7) % MAP_HEIGHT;
    const seen = view.zone(x, y, 0, 0, shape).get(`${x},${y}`);
    const want = isVisible({ x, y }, expected.sources, expected.revealed, shape);
    expect(seen).toBe(want);
    for (const copy of copies) expect(copy.lit(x, y, shape)).toBe(want);
  }
  // The `/sight` lists hold the same circles and cells, and `sv` agrees with the view's.
  expect(sortedKey(lists.sources.map(({ x, y, reach }) => ({ x, y, reach })))).toBe(sortedKey(expected.sources));
  expect(sortedKey(lists.revealed)).toBe(sortedKey(expected.revealed));
  expect(lists.sv).toBe(view.sv);
  return { checked, sv: view.sv, content: `${lit.join(";")}|${sortedKey(expected.mine)}` };
};

afterAll(() => {
  setSystemTime();
  delete process.env.MR2_HEX_SHAPE;
});

describe.each<HexShape>(["flat", "pointy"])("the in-memory alliance sight equals the full rebuild (%s)", (shape) => {
  // 10 alliances in CI (~6 s); SIGHT_EQUIV_SEEDS=200 for a longer run.
  const seeds = Number(process.env.SIGHT_EQUIV_SEEDS ?? 10);
  test(`${seeds} random alliances, 40 random writes each`, async () => {
    let cells = 0;
    let svChecks = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      resetAllianceSights();
      resetSightHistory();
      strings.clear();
      bonusRows = [];
      const rand = random(seed * 7919 + (shape === "flat" ? 0 : 1));
      const { steps, now } = world(rand, 3 + Math.floor(rand() * 6));
      setSystemTime(new Date(START * 1000));
      const [every, some, late] = [new SightCopy(), new SightCopy(), new SightCopy()];
      let last = await compare(shape, START, `seed ${seed} start`, [every, some, late]);
      for (let i = 0; i < 40; i++) {
        const label = await steps[Math.floor(rand() * steps.length)]!();
        const result = await compare(shape, now(), `seed ${seed} step ${i} (${label})`, i % 7 === 6 ? [every, some] : [every]);
        // `sv` moves exactly when the sight does.
        expect({ label, svMoved: result.sv !== last.sv }).toEqual({ label, svMoved: result.content !== last.content });
        cells += result.checked;
        svChecks++;
        last = result;
      }
      await compare(shape, now(), `seed ${seed} end`, [late]);
      // A restart: read whole again, the same answer and the same `sv`, and a map that holds it is sent nothing.
      resetAllianceSights();
      resetSightHistory();
      const wholes = every.wholes;
      const again = await compare(shape, now(), `seed ${seed} after restart`, [every]);
      expect(again.sv).toBe(last.sv);
      expect(every.wholes).toBe(wholes);
    }
    expect(cells).toBeGreaterThan(seeds * 40 * 10_000);
    expect(svChecks).toBe(seeds * 40);
  }, 600_000);
});
