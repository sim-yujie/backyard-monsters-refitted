import { describe, expect, it } from "vitest";
import { Container, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { TICKS_PER_SECOND } from "@/game/combat/rules";
import { VISUAL_MEMORY_TICKS } from "@/game/combat/rules/engine";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures, type BattleYardHost } from "./AttackBattleLayer";
import { AttackSession } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";

/**
 * Live bug #110 (18 Dec 2026, Tonioinks, Android phone at 2x): "my fomor
 * suddenly quits on its own, it has 99% hp still and so much time".
 *
 * The battle layer reads deaths from the engine's recent events, which keep
 * only {@link VISUAL_MEMORY_TICKS} (two battle seconds, one wall second at
 * 2x). When the battle runs further than that between two drawn frames (the
 * wall clock's background pump after a stalled frame, a tab or app switch, a
 * slow phone), a monster that died in the gap has no death event left to
 * read, and `settleGone` takes its last drawn picture (health still high)
 * for one that left alive: it walks it off the field as if it retreated.
 */

type BuildingRow = { id: number; t: number; l: number; X: number; Y: number };

/** A Town Hall ringed by cannon towers: a level 1 Fomor with 1,000 health dies here. */
const FORT: BuildingRow[] = [
  { id: 1, t: 14, l: 1, X: 0, Y: 0 },
  { id: 2, t: 21, l: 5, X: -120, Y: -60 },
  { id: 3, t: 21, l: 5, X: -60, Y: -120 },
  { id: 4, t: 20, l: 5, X: -140, Y: -140 },
  { id: 5, t: 21, l: 5, X: 60, Y: -120 },
  // Far off, out of the towers' reach: a Town Hall a few Pokeys keep busy, so the attack goes on.
  { id: 6, t: 14, l: 5, X: 600, Y: 600 },
];

const yardOf = (buildings: BuildingRow[]): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [1600, 1600],
    currenttime: 1_700_000_000,
    buildingdata: Object.fromEntries(buildings.map((row) => [String(row.id), row])),
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
    storedata: {},
  }) as unknown as BaseLoadResponse;

const target: AttackTarget = {
  baseid: "3502",
  kind: "wild",
  cell: { col: 241, row: 208 },
  name: "Abunakki",
  roster: {
    monsters: { C1: 3 },
    levels: {},
    champions: [{ t: 3, hp: 1000, l: 1, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 }],
    flingerLevel: 4,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: null,
  },
};

const blankSheet = (url: string): Promise<Texture> => {
  const sheet = Object.values(MONSTER_SPRITES).find((candidate) => url === sheetUrl(candidate));
  if (!sheet) throw new Error(`no sheet at ${url}`);
  return Promise.resolve(new Texture({ source: new TextureSource({ width: sheet.width, height: sheet.height }) }));
};

/** Where the Fomor lands: by default among the towers, where it dies. */
const AMONG_TOWERS = { x: -260, y: -260 };

const setUp = (championAt: { x: number; y: number } = AMONG_TOWERS) => {
  const session = new AttackSession({ target, seed: 1 });
  session.load(yardOf(FORT));
  session.setSpeed(2);
  const depth = new Container();
  depth.sortableChildren = true;
  const host: BattleYardHost = {
    depthSortedLayer: () => depth,
    centreOf: () => ({ x: 400, y: 400 }),
    setBuildingDamage: () => {},
    setConcealed: () => {},
    setAnimFrame: () => {},
  };
  const clock = { ms: 0 };
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(yardOf(FORT)),
    host,
    overlay: new Container(),
    reducedMotion: false,
    textures: new MonsterSheetTextures(blankSheet),
    now: () => clock.ms,
  });
  session.appendFling({ x: 700, y: 700, monsters: { C1: 3 } });
  session.appendFling({ ...championAt, monsters: {}, champion: { t: 3, l: 1 } });
  return { session, layer, clock };
};

const fomorOf = (session: AttackSession) => session.battle()!.creeps().find((creep) => creep.champion);

/** One drawn frame of `ticks` battle ticks. */
const frame = (session: AttackSession, layer: AttackBattleLayer, clock: { ms: number }, ticks: number): void => {
  session.advance(ticks / TICKS_PER_SECOND / session.speed);
  clock.ms += (ticks / TICKS_PER_SECOND / session.speed) * 1000;
  layer.update();
};

/** The tick Fomor dies on in this fight, drawn every tick. */
const deathTick = (): number => {
  const { session, layer, clock } = setUp();
  for (let step = 0; step < 60 * TICKS_PER_SECOND; step += 1) {
    frame(session, layer, clock, 1);
    if (!fomorOf(session)) {
      layer.destroy();
      return session.battle()!.tick;
    }
  }
  throw new Error("Fomor never died");
};

describe("bug #110: a champion that dies between two drawn frames", () => {
  it("the fight: Fomor dies to the towers, and drawn every tick it is shown dying, not leaving", () => {
    const { session, layer, clock } = setUp();
    let walked = 0;
    for (let step = 0; step < 60 * TICKS_PER_SECOND && fomorOf(session); step += 1) {
      frame(session, layer, clock, 1);
      walked = Math.max(walked, layer.walkingOffCount);
    }
    expect(fomorOf(session)).toBeUndefined();
    expect(session.battle()!.state().championsHp["G3"]).toBe(0);
    expect(walked).toBe(0);
    layer.destroy();
  });

  it("is shown dying, not walking off, when the battle ran past the events' memory between frames", () => {
    const dies = deathTick();
    const { session, layer, clock } = setUp();
    // Drawn every tick until it has taken its first hits, its bar still high.
    while (session.battle()!.tick < dies - 40) frame(session, layer, clock, 1);
    const seen = fomorOf(session)!;
    expect(seen.hp).toBeGreaterThan(0);
    // One stalled frame: the wall clock hands the battle more than the
    // events remember (a background pump, a tab or app switch, a slow phone).
    frame(session, layer, clock, 40 + VISUAL_MEMORY_TICKS + 40);
    expect(fomorOf(session)).toBeUndefined();
    expect(session.battle()!.state().championsHp["G3"]).toBe(0);
    // The engine says it died; the screen must not fly it off as a retreat.
    expect(layer.walkingOffCount).toBe(0);
    layer.destroy();
  });

  it("splats it where it fell, as a death read on time", () => {
    const dies = deathTick();
    const { session, layer, clock } = setUp();
    while (session.battle()!.tick < dies - 40) frame(session, layer, clock, 1);
    const splats = layer.splatCount;
    frame(session, layer, clock, 40 + VISUAL_MEMORY_TICKS + 40);
    expect(fomorOf(session)).toBeUndefined();
    expect(layer.splatCount).toBe(splats + 1);
    expect(layer.walkingOffCount).toBe(0);
    layer.destroy();
  });

  it("still walks off one called back alive during the gap", () => {
    // Out by the far Town Hall, out of the towers' reach: nothing hurts it.
    const { session, layer, clock } = setUp({ x: 700, y: 640 });
    for (let step = 0; step < 40; step += 1) frame(session, layer, clock, 1);
    expect(fomorOf(session)).toBeDefined();
    expect(session.retreatChampion(3)).toBe(true);
    const splats = layer.splatCount;
    frame(session, layer, clock, VISUAL_MEMORY_TICKS * 3);
    expect(fomorOf(session)).toBeUndefined();
    expect(session.battle()!.state().championsHp["G3"]).toBeGreaterThan(0);
    expect(layer.walkingOffCount).toBe(1);
    expect(layer.splatCount).toBe(splats);
    layer.destroy();
  });
});
