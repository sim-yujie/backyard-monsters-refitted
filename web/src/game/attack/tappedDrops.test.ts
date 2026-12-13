import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import { readYard, type Yard } from "@/game/yard/yardModel";
import { AttackInput, clampDropPoint } from "./AttackInput";
import { AttackSession } from "./AttackSession";
import { buildAttackSave } from "./attackSave";
import type { AttackTarget } from "./attackTarget";
import { Bucket } from "./bucket";

/**
 * Drops as the attack screen takes them, for the server's drop check
 * (patch 11.4, owner's fix 1 on desk card sec-audit, 13 Dec 2026).
 *
 * The server now refuses a fling whose drop zone overlaps a building standing
 * at the fling's tick (`server/.../abandonedAttack.ts` `refusedDropOf`). It
 * must never refuse one the game itself took. The honest saves
 * (`honestSaves.test.ts`) cannot show it: they call `AttackSession.appendFling`
 * straight, past the tap rule, so their drops sit where the golden fixtures
 * put them. Here every drop goes through {@link AttackInput.tapAt}, the tap
 * path itself (clamped to the grid, judged by `judgeDrop` against the yard
 * model and the live battle's fallen buildings, then logged), on a real
 * {@link AttackSession} driven at 60 frames a second:
 *
 * - "edge" drops: from a building's centre outwards along a random bearing,
 *   the first spot the tap rule takes, found to a millionth of a yard unit,
 *   so each lands as close to a standing building as the game allows;
 * - "freed" drops: on the very spot of a building the battle has flattened,
 *   which the game takes once nothing else around it stands.
 *
 * Each scenario's log, the yard and the client's own figures are written to
 * `test/fixtures/tapped-drops/`; the server's
 * `services/base/combat/tappedDrops.test.ts` replays each one and must refuse
 * no drop and land the same battle. Regenerate with
 * `UPDATE_TAPPED_DROPS=1 npx vitest run src/game/attack/tappedDrops.test.ts`.
 */

const COMBAT_DIR = fileURLToPath(new URL("../../../test/fixtures/combat/", import.meta.url));
const SANDBOX = fileURLToPath(new URL("../../../test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const OUT_DIR = fileURLToPath(new URL("../../../test/fixtures/tapped-drops/", import.meta.url));
const UPDATE = process.env["UPDATE_TAPPED_DROPS"] === "1";
const BATTLE_TIMEOUT_MS = 180_000;

type Kind = "main" | "outpost" | "wild";
const TYPE_OF: Record<Kind, string> = { main: "main", outpost: "outpost", wild: "tribe" };

interface Scenario {
  readonly name: string;
  /** The golden fixture whose yard and academy levels are fought. */
  readonly fixture: string;
  readonly kind: Kind;
  readonly seed: number;
  /** Ticks at which drops are made, a few each. */
  readonly at: readonly number[];
  /** Champions flung, in order, at the first ticks: one alone, then a pair with Krallen. */
  readonly champions?: boolean;
}

/** As `honestSaves.test.ts` gives them. */
const CHAMPIONS: readonly ChampionSaveEntry[] = [
  { t: 5, l: 5, hp: 62_000, pl: 2, fb: 0 },
  { t: 1, l: 6, hp: 190_000, pl: 4, fb: 3 },
  { t: 4, l: 6, hp: 179_000, pl: 3, fb: 3 },
].map((champion) => ({ ...champion, ft: 0, fd: 0, status: 0 }));

const ARMY: Record<string, number> = { C1: 400, C2: 200, C3: 120, C4: 80, C5: 120, C8: 40, C13: 60 };

const SCENARIOS: readonly Scenario[] = [
  { name: "sandbox-main", fixture: "maze", kind: "main", seed: 1301, at: [40, 400, 1200, 2400, 3600, 4800, 6400, 8000], champions: true },
  { name: "sandbox-wild-camp", fixture: "burrow-rush", kind: "wild", seed: 1302, at: [40, 800, 2000, 3200, 4400, 6000, 7600] },
  { name: "outpost-core", fixture: "outpost-core", kind: "outpost", seed: 1303, at: [40, 200, 400, 700, 1000, 1300, 1600, 1900] },
];

interface Fixture {
  yard: "sandbox" | Record<string, Record<string, number>>;
  health?: Record<string, number>;
  height?: number;
  resources?: Record<string, number>;
  levels: Record<string, number>;
  playerLevel: number;
}

/** What a tapped-drops file holds. */
export interface TappedDrops {
  name: string;
  kind: Kind;
  type: string;
  /** "sandbox" for `baseload-sandbox-yard.json`, else the yard's `buildingdata`. */
  yard: "sandbox" | Record<string, unknown>;
  health: Record<string, number>;
  height?: number;
  resources: Record<string, number>;
  academy: Record<string, number>;
  playerLevel: number;
  champion: ChampionSaveEntry[];
  taps: { edge: number; freed: number };
  /** The client's own figures, from its save. */
  save: { tick: number; damage: number; buildinghealthdata: Record<string, number>; flinglog: unknown };
}

const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8")) as BaseLoadResponse;

/** A small seeded random, so the drops are the same every run. */
const random = (seed: number) => {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const loadOf = (fixture: Fixture, kind: Kind): BaseLoadResponse => {
  const base: Record<string, unknown> =
    fixture.yard === "sandbox"
      ? { ...sandbox }
      : {
          error: 0,
          worldsize: [800, 800],
          currenttime: 1_700_000_000,
          buildingdata: fixture.yard,
          buildinghealthdata: fixture.health ?? {},
          resources: fixture.resources ?? {},
        };
  delete base["champion"];
  return {
    ...base,
    baseid: "9001",
    basesaveid: 9001,
    attackid: 4242,
    type: TYPE_OF[kind],
    attackerlevel: fixture.playerLevel,
    attackeracademy: fixture.levels,
    ...(fixture.height !== undefined && { cellheight: fixture.height }),
  } as unknown as BaseLoadResponse;
};

interface Rig {
  session: AttackSession;
  bucket: Bucket;
  input: AttackInput;
  yard: Yard;
  refused: string[];
}

const rigOf = (scenario: Scenario, fixture: Fixture, load: BaseLoadResponse): Rig => {
  const target: AttackTarget = {
    baseid: "9001",
    kind: scenario.kind,
    cell: { col: 1, row: 1 },
    name: scenario.name,
    roster: {
      monsters: ARMY,
      levels: fixture.levels,
      champions: scenario.champions ? [...CHAMPIONS] : [],
      flingerLevel: 4,
      catapultLevel: 0,
      sources: [{ baseid: "3502", m: { housed: ARMY } }],
      siege: null,
      resources: null,
    },
    load,
  };
  const session = new AttackSession({ target, seed: scenario.seed });
  session.start();
  const yard = readYard(load);
  const bucket = new Bucket(session, { storage: null });
  const refused: string[] = [];
  const input = new AttackInput({
    // Never attached: only the tap path is used.
    canvas: null as never,
    camera: null as never,
    renderer: { worldToYard: (x, y) => ({ x, y }) },
    yard,
    session,
    bucket,
    onPreview: () => {},
    onRefuse: (reason) => refused.push(reason),
  });
  return { session, bucket, input, yard, refused };
};

/** Whether the tap path would take a drop at `point` as it stands: on the grid and judged legal. */
const takes = (rig: Rig, point: { x: number; y: number }): boolean => {
  const landed = clampDropPoint(point, rig.input.zone().size / 2);
  return landed === point && rig.input.judge(point).legal;
};

/**
 * From `centre` outwards along `bearing`, the first spot the tap rule takes,
 * to a millionth of a yard unit; null when none within reach.
 */
const edgeFrom = (rig: Rig, centre: { x: number; y: number }, bearing: number): { x: number; y: number } | null => {
  const at = (d: number) => ({ x: centre.x + Math.cos(bearing) * d, y: centre.y + Math.sin(bearing) * d });
  let inside = 0;
  let outside = -1;
  for (let d = 5; d <= 1200; d += 5) {
    if (takes(rig, at(d))) {
      outside = d;
      break;
    }
    inside = d;
  }
  if (outside < 0) return null;
  while (outside - inside > 1e-6) {
    const mid = (inside + outside) / 2;
    if (takes(rig, at(mid))) outside = mid;
    else inside = mid;
  }
  return at(outside);
};

/** Loads the bucket: a few of one or two monster types, and maybe champions. */
const loadBucket = (rig: Rig, next: () => number, champions: readonly number[]): boolean => {
  const { bucket } = rig;
  bucket.clear();
  for (const t of champions) bucket.pickChampion(t);
  const ids = bucket.ids().filter((id) => bucket.remaining(id) > 0);
  if (ids.length === 0 && champions.length === 0) return false;
  const kinds = 1 + Math.floor(next() * 2);
  for (let k = 0; k < kinds && ids.length > 0; k += 1) {
    const id = ids[Math.floor(next() * ids.length)]!;
    // Mostly small drops, whose ring fits closest; now and then a big one.
    const n = next() < 0.75 ? 1 + Math.floor(next() * 4) : 10 + Math.floor(next() * 30);
    bucket.setCount(id, n);
  }
  return !bucket.isEmpty();
};

const play = (scenario: Scenario): TappedDrops => {
  const fixture = JSON.parse(readFileSync(`${COMBAT_DIR}${scenario.fixture}.json`, "utf8")) as Fixture;
  const load = loadOf(fixture, scenario.kind);
  const rig = rigOf(scenario, fixture, load);
  const { session, input } = rig;
  const next = random(scenario.seed);
  const centres = rig.yard.buildings.map((building) => ({ id: building.id, x: building.x, y: building.y }));
  const champions: number[][] = scenario.champions ? [[1], [4, 5]] : [];
  const taps = { edge: 0, freed: 0 };
  const queue = [...scenario.at];
  const leaveAt = scenario.at[scenario.at.length - 1]! + 3000;

  const tap = (point: { x: number; y: number }): boolean => {
    const before = session.flingLog().events.length;
    input.tapAt(point);
    expect(rig.refused, `${scenario.name}: a tap the search found legal was refused`).toEqual([]);
    return session.flingLog().events.length > before;
  };

  for (let frame = 0; frame < 200_000 && !session.ended; frame += 1) {
    const tick = session.battle()!.tick;
    if (queue.length > 0 && queue[0]! <= tick) {
      queue.shift();
      const fallen = new Set(session.battle()!.state().destroyedIds);
      // Edge drops beside standing buildings.
      for (let k = 0; k < 4; k += 1) {
        if (!loadBucket(rig, next, champions.shift() ?? [])) break;
        const standing = centres.filter((c) => !fallen.has(c.id));
        const centre = standing[Math.floor(next() * standing.length)];
        if (!centre) break;
        const spot = edgeFrom(rig, centre, next() * Math.PI * 2);
        if (spot && tap(spot)) taps.edge += 1;
      }
      // Freed drops on fallen buildings' own spots, where the rule takes them.
      for (const c of centres.filter((one) => fallen.has(one.id))) {
        if (taps.freed >= 40) break;
        rig.bucket.clear();
        const id = rig.bucket.ids().find((one) => rig.bucket.remaining(one) > 0);
        if (!id) break;
        rig.bucket.setCount(id, 1);
        if (takes(rig, { x: c.x, y: c.y }) && tap({ x: c.x, y: c.y })) taps.freed += 1;
      }
      rig.bucket.clear();
    }
    if (tick >= leaveAt) session.leave();
    else session.advance(1 / 60);
  }
  expect(session.ended).toBe(true);
  const payload = buildAttackSave(session, {});
  return {
    name: scenario.name,
    kind: scenario.kind,
    type: TYPE_OF[scenario.kind],
    yard: fixture.yard === "sandbox" ? "sandbox" : fixture.yard,
    health: fixture.yard === "sandbox" ? ((sandbox.buildinghealthdata ?? {}) as Record<string, number>) : (fixture.health ?? {}),
    ...(fixture.height !== undefined && { height: fixture.height }),
    resources: (load.resources ?? {}) as Record<string, number>,
    academy: fixture.levels,
    playerLevel: fixture.playerLevel,
    champion: scenario.champions ? [...CHAMPIONS] : [],
    taps,
    save: {
      tick: payload.tick ?? 0,
      damage: payload.damage ?? 0,
      buildinghealthdata: (payload.buildinghealthdata ?? {}) as Record<string, number>,
      flinglog: payload.flinglog,
    },
  };
};

const serialise = (drops: TappedDrops): string =>
  `{\n${Object.entries(drops)
    .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`)
    .join(",\n")}\n}\n`;

describe("drops the attack screen takes, for the server's drop check (patch 11.4)", () => {
  if (UPDATE) mkdirSync(OUT_DIR, { recursive: true });

  for (const scenario of SCENARIOS) {
    it(
      `${scenario.name}: edge and freed-ground drops, all through the tap path`,
      () => {
        const drops = JSON.parse(JSON.stringify(play(scenario))) as TappedDrops;
        // It tests what it says: drops hard by buildings, and on ground the battle freed.
        expect(drops.taps.edge).toBeGreaterThanOrEqual(15);
        expect(drops.taps.freed).toBeGreaterThanOrEqual(3);
        const path = `${OUT_DIR}${scenario.name}.json`;
        if (UPDATE) {
          writeFileSync(path, serialise(drops));
          return;
        }
        expect(existsSync(path), `${path} is missing: regenerate with UPDATE_TAPPED_DROPS=1`).toBe(true);
        expect(drops).toEqual(JSON.parse(readFileSync(path, "utf8")));
      },
      BATTLE_TIMEOUT_MS,
    );
  }
});
