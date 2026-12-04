import { describe, expect, it, vi } from "vitest";
import { Container, Sprite, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { TICKS_PER_SECOND, type BattleVisualEvent, type MonsterRanks } from "@/game/combat/rules";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures, type BattleYardHost } from "./AttackBattleLayer";
import { AttackSession, type FlingInput } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";
import { FLASH_UNIT_GAP_MS, type LabFxTakeId } from "./labFx/kit";
import { LAB_FX_ABILITIES } from "./labFx/abilities";
import { LOW_ABILITY_BITS, MAX_ABILITY_BITS } from "./abilityBits";
import { REDUCE_EFFECTS_KEY, type JuiceLevel } from "./juice";
import { BANDITO_B, whirlPieces } from "./labFx/abilities/C7";

/**
 * The Lab effects pilot (`?labfx=`) over the real engine: Fink's strikes are
 * as many as the targets his splash really reached (1, 2, 3 at Lab levels
 * 1, 2, 3), Bandito's whirl comes every swing, the struck flash within their
 * caps, the rings go, and with the switch off nothing of it is made or
 * fetched. The battle comes out the same either way.
 */

type BuildingRow = { id: number; t: number; l: number; X: number; Y: number };

const yardOf = (buildings: BuildingRow[]): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: Object.fromEntries(buildings.map((row) => [String(row.id), row])),
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
    storedata: {},
  }) as unknown as BaseLoadResponse;

const targetOf = (monsters: Record<string, number>, ranks: MonsterRanks): AttackTarget => ({
  baseid: "3502",
  kind: "wild",
  cell: { col: 241, row: 208 },
  name: "Kozu",
  roster: {
    monsters,
    levels: {},
    ranks,
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: null,
  },
});

const blankSheet = (url: string): Promise<Texture> => {
  const sheet = Object.values(MONSTER_SPRITES).find((candidate) => url === sheetUrl(candidate));
  if (!sheet) throw new Error(`no sheet at ${url}`);
  return Promise.resolve(new Texture({ source: new TextureSource({ width: sheet.width, height: sheet.height }) }));
};

const labSheet = vi.fn((_url: string) =>
  Promise.resolve(new Texture({ source: new TextureSource({ width: 1152, height: 384 }) })),
);

const hostOf = (flashes: number[]): BattleYardHost => {
  const depth = new Container();
  depth.sortableChildren = true;
  return {
    depthSortedLayer: () => depth,
    centreOf: () => ({ x: 400, y: 400 }),
    setBuildingDamage: () => {},
    setConcealed: () => {},
    setAnimFrame: () => {},
    flashBuilding: (id, on) => {
      if (on) flashes.push(id);
    },
    zoom: 1,
  };
};

interface Scene {
  readonly buildings: BuildingRow[];
  readonly monsters: Record<string, number>;
  readonly ranks: MonsterRanks;
  readonly fling: FlingInput;
  readonly bunkers?: Record<number, Record<string, number>>;
}

const setUp = (
  scene: Scene,
  labFx: LabFxTakeId | null,
  more: {
    classic?: boolean;
    low?: boolean;
    juice?: JuiceLevel;
    sheet?: (url: string) => Promise<Texture>;
    depth?: Container;
  } = {},
) => {
  const session = new AttackSession({ target: targetOf(scene.monsters, scene.ranks), seed: 1 });
  const response = {
    ...yardOf(scene.buildings),
    ...(scene.bunkers
      ? { defenderforces: { bunkers: scene.bunkers, defenderLevels: {}, defenderChampions: [], defenderRanks: { C4: 3 } } }
      : {}),
  } as BaseLoadResponse;
  session.load(response);
  const overlay = new Container();
  let wall = 0;
  const flashes: number[] = [];
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(response),
    host: more.depth ? { ...hostOf(flashes), depthSortedLayer: () => more.depth! } : hostOf(flashes),
    overlay,
    reducedMotion: false,
    textures: new MonsterSheetTextures(blankSheet),
    now: () => wall,
    juice: more.juice ?? "full",
    classic: more.classic ?? false,
    effectsQuality: more.low ? "low" : "full",
    labFx,
    labFxSheet: more.sheet ?? labSheet,
  });
  session.appendFling(scene.fling);
  return { session, layer, overlay, flashes, tickWall: (ms: number) => (wall += ms) };
};

/** One frame of one battle tick, the wall clock at 1x; that tick's events. */
const frame = (setup: ReturnType<typeof setUp>): readonly BattleVisualEvent[] => {
  const { session, layer } = setup;
  const before = session.battle()?.tick ?? 0;
  if (!session.ended) session.advance(1 / TICKS_PER_SECOND);
  setup.tickWall(1000 / TICKS_PER_SECOND);
  layer.update();
  return session.battle()?.recentEvents(before) ?? [];
};

/** Harvesters in a tight block (as `specialMovesLab.test.ts`): a Fink always has more in reach than his rank. */
const block = (id: number, X: number, Y: number): BuildingRow => ({ id, t: 1, l: 5, X, Y });
const BLOCK: BuildingRow[] = [
  block(1, 0, 0),
  block(2, 20, 0),
  block(3, 0, 20),
  block(4, 20, 20),
  block(5, 10, 10),
  block(6, 300, 300),
];

const finkScene = (rank: number): Scene => ({
  buildings: BLOCK,
  monsters: { C4: 3 },
  ranks: { C4: rank },
  fling: { x: 0, y: 0, monsters: { C4: 3 } },
});

/** The sheet's promise settles: the effects are ready to draw. */
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

const run = (setup: ReturnType<typeof setUp>, seconds: number) => {
  const splashes: Extract<BattleVisualEvent, { kind: "splash" }>[] = [];
  for (let step = 0; step < TICKS_PER_SECOND * seconds && !setup.session.ended; step += 1) {
    for (const event of frame(setup)) if (event.kind === "splash") splashes.push(event);
  }
  return splashes;
};

describe("the Lab effects pilot over a real battle (?labfx=)", () => {
  it("Fink: a strike on each extra target the engine really hit, 1, 2, 3 at Lab levels 1, 2, 3, and no rings", async () => {
    for (const take of ["a", "b", "c"] as const) {
      for (const rank of [1, 2, 3]) {
        const setup = setUp(finkScene(rank), take);
        await settled();
        const rings = setup.layer.splatCount;
        const splashes = run(setup, 8).filter((event) => event.moveId === "C4");
        const drawn = setup.layer.labEffects!.drawn.filter((entry) => entry.move === "C4");
        expect(splashes.length).toBeGreaterThan(2);
        // Every splash drawn.
        expect(drawn.length).toBe(splashes.length);
        for (const entry of drawn) {
          expect(entry.rank).toBe(rank);
          expect(entry.hits).toBeLessThanOrEqual(rank);
          expect(entry.strikes).toBe(entry.hits);
          // Every strike landed on something really there: none placed by guesswork.
          expect(entry.placed).toBe(entry.hits);
        }
        // In this block he always has more in reach than his rank: the full count.
        expect(drawn.some((entry) => entry.hits === rank)).toBe(true);
        expect(setup.layer.splatCount).toBe(rings);
      }
    }
  });

  it("Fink: the extra buildings struck flash, within the caps", async () => {
    const setup = setUp(finkScene(3), "a");
    await settled();
    run(setup, 8);
    const lab = setup.layer.labEffects!;
    expect(lab.flashCount.buildings).toBeGreaterThan(0);
    // Each of the five buildings in reach no more than three times a second (the yard's own
    // hit flash on the building struck first is apart from these).
    expect(lab.flashCount.buildings).toBeLessThanOrEqual(5 * (Math.floor((8 * 1000) / FLASH_UNIT_GAP_MS) + 1));
  });

  it("Bandito: a whirl every swing at his rank, the monsters it hurt caught by their own hurts, and they flash", async () => {
    for (const rank of [1, 3]) {
      const setup = setUp(
        {
          // Between two bunkers of Pokeys (as `specialMovesLab.test.ts`).
          buildings: [{ id: 1, t: 22, l: 1, X: 0, Y: 0 }, block(2, 160, -130), { id: 3, t: 22, l: 1, X: 260, Y: -260 }],
          monsters: { C7: 3 },
          ranks: { C7: rank },
          fling: { x: 130, y: -130, monsters: { C7: 3 } },
          bunkers: { 1: { C1: 4 }, 3: { C1: 4 } },
        },
        "b",
      );
      await settled();
      const splashes = run(setup, 12).filter((event) => event.moveId === "C7");
      const drawn = setup.layer.labEffects!.drawn.filter((entry) => entry.move === "C7");
      const full = whirlPieces(BANDITO_B, rank, false).reduce((sum, { copies }) => sum + copies, 0);
      expect(splashes.length).toBeGreaterThan(3);
      expect(drawn.length).toBe(Math.min(200, splashes.length));
      for (const entry of drawn) {
        expect(entry.rank).toBe(rank);
        expect(entry.creeps).toBeLessThanOrEqual(entry.hits);
        // The full set at his rank, fewer when other whirls turn close by.
        expect(entry.pieces).toBeLessThanOrEqual(full);
        expect(entry.pieces).toBeGreaterThan(0);
      }
      expect(drawn[0]!.pieces).toBe(full);
      expect(drawn.reduce((sum, entry) => sum + entry.creeps, 0)).toBeGreaterThan(0);
      expect(setup.layer.labEffects!.flashCount.creeps).toBeGreaterThan(0);
    }
  });

  it("a defending Fink (a bunker's) strikes the attackers it hit, never a building of its own yard", async () => {
    const setup = setUp(
      {
        buildings: [...BLOCK, { id: 8, t: 22, l: 1, X: 60, Y: 60 }],
        monsters: { C1: 12 },
        ranks: {},
        fling: { x: 140, y: 140, monsters: { C1: 12 } },
        bunkers: { 8: { C4: 4 } },
      },
      "a",
    );
    // The defence's own Lab ranks (`defenderforces.defenderRanks`): a defender's
    // sheet is fetched when it first shows, so the fight settles once it has.
    await settled();
    for (let step = 0; step < TICKS_PER_SECOND * 12 && !setup.layer.labEffects!.abilities.includes("C4"); step += 1) frame(setup);
    expect(setup.layer.labEffects!.abilities).toEqual(["C4"]);
    await settled();
    run(setup, 12);
    const finks = setup.layer.labEffects!.drawn.filter((entry) => entry.move === "C4");
    expect(finks.length).toBeGreaterThan(0);
    expect(finks.some((entry) => entry.hits > 0)).toBe(true);
    for (const entry of finks) {
      expect(entry.strikes).toBe(entry.hits);
      expect(entry.creeps).toBe(entry.hits);
    }
    expect(setup.layer.labEffects!.flashCount.buildings).toBe(0);
  });

  it("Fink never strikes a hidden trap, though it stands nearest", async () => {
    // A bomb trap (type 24) in the middle of the block: the engine never splashes a trap.
    const setup = setUp({ ...finkScene(3), buildings: [...BLOCK, { id: 9, t: 24, l: 1, X: 10, Y: 0 }] }, "a");
    await settled();
    run(setup, 8);
    expect(setup.layer.labEffects!.drawn.length).toBeGreaterThan(0);
    expect(setup.flashes).not.toContain(9);
  });

  it("thirty level 3 Banditos keep the pieces in hand: under 160 alive on full effects, under 70 on low", async () => {
    for (const [take, low] of [["a", false], ["a", true], ["b", false], ["b", true]] as const) {
      const crowd = { C7: 30 };
      const setup = setUp(
        {
          buildings: [{ id: 1, t: 22, l: 1, X: 0, Y: 0 }, block(2, 160, -130), { id: 3, t: 22, l: 1, X: 260, Y: -260 }],
          monsters: crowd,
          ranks: { C7: 3 },
          fling: { x: 130, y: -130, monsters: crowd },
          bunkers: { 1: { C1: 10 }, 3: { C1: 10 } },
        },
        take,
        { low },
      );
      await settled();
      let most = 0;
      for (let step = 0; step < TICKS_PER_SECOND * 8 && !setup.session.ended; step += 1) {
        frame(setup);
        most = Math.max(most, setup.layer.labEffects!.pieceCount);
      }
      expect(setup.layer.labEffects!.drawn.length).toBeGreaterThan(30);
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThan(low ? 70 : 160);
    }
  });

  it('"Reduce effects" and low effects draw the low set in either look (Classic draws no juice, so it reads the switch itself)', () => {
    const lowOf = (classic: boolean, reduce: boolean, low: boolean): boolean => {
      if (reduce) {
        vi.stubGlobal("window", { localStorage: { getItem: (key: string) => (key === REDUCE_EFFECTS_KEY ? "1" : null) } });
      }
      try {
        const setup = setUp(finkScene(3), "b", { classic, low, juice: reduce ? "reduced" : "full" });
        return setup.layer.labEffects!["options"].low;
      } finally {
        vi.unstubAllGlobals();
      }
    };
    for (const classic of [false, true]) {
      const look = classic ? "Classic" : "Modern";
      expect(lowOf(classic, false, false), look).toBe(false);
      expect(lowOf(classic, true, false), look).toBe(true);
      expect(lowOf(classic, false, true), look).toBe(true);
    }
  });

  it("no hit flash in the Classic look, the effects themselves still drawn", async () => {
    const setup = setUp(finkScene(3), "c", { classic: true });
    await settled();
    run(setup, 6);
    const lab = setup.layer.labEffects!;
    expect(lab.drawn.length).toBeGreaterThan(0);
    expect(lab.flashCount.buildings + lab.flashCount.creeps).toBe(0);
  });

  it("fetches the sheets of the ranked monsters in the army only, never one left at home", async () => {
    labSheet.mockClear();
    const setup = setUp({ ...finkScene(3), ranks: { C4: 3, C7: 3, C13: 3 } }, "b");
    await settled();
    expect(setup.layer.labEffects!.abilities).toEqual(["C4"]);
    expect(new Set(labSheet.mock.calls.map(([url]) => url.replace(/^.*\/labfx\//, "")))).toEqual(new Set(["b/C4.webp"]));
  });

  it("switch off: nothing made or fetched, the rings as before", async () => {
    labSheet.mockClear();
    const setup = setUp(finkScene(2), null);
    const rings = setup.layer.splatCount;
    const splashes = run(setup, 6).filter((event) => event.moveId === "C4");
    expect(splashes.length).toBeGreaterThan(0);
    expect(setup.layer.labEffects).toBeNull();
    expect(labSheet).not.toHaveBeenCalled();
    expect(setup.layer.splatCount).toBeGreaterThan(rings);
  });

  it("a sheet that fails to load keeps the rings", async () => {
    const setup = (() => {
      const session = new AttackSession({ target: targetOf({ C4: 3 }, { C4: 2 }), seed: 1 });
      const response = yardOf(BLOCK);
      session.load(response);
      const layer = new AttackBattleLayer({
        session,
        yard: readYard(response),
        host: hostOf([]),
        overlay: new Container(),
        reducedMotion: false,
        textures: new MonsterSheetTextures(blankSheet),
        juice: "full",
        labFx: "a",
        labFxSheet: () => Promise.reject(new Error("gone")),
      });
      session.appendFling({ x: 0, y: 0, monsters: { C4: 3 } });
      let wall = 0;
      return { session, layer, flashes: [], tickWall: (ms: number) => (wall += ms) };
    })();
    await settled();
    const rings = setup.layer.splatCount;
    const splashes = run(setup as unknown as ReturnType<typeof setUp>, 6).filter((event) => event.moveId === "C4");
    expect(splashes.length).toBeGreaterThan(0);
    expect(setup.layer.labEffects!.failed).toBe(true);
    expect(setup.layer.labEffects!.drawn.length).toBe(0);
    expect(setup.layer.splatCount).toBeGreaterThan(rings);
  });

  it("the battle comes out the same with the effects on or off", async () => {
    const off = setUp(finkScene(3), null);
    const on = setUp(finkScene(3), "a", { low: true });
    await settled();
    run(off, 10);
    run(on, 10);
    expect(on.session.battle()!.state()).toEqual(off.session.battle()!.state());
  });
});

describe("every kept take-B ability at once (labfx-join, 1 Dec 2026)", () => {
  /** The owner's picks: 11 batch abilities plus the pilot's Fink and Bandito. */
  const KEPT = LAB_FX_ABILITIES.filter((entry) => entry.kit("b")).map((entry) => entry.id);

  /** Lab-effect sprites on screen: those cut from the lab sheets' own source, wherever they are laid. */
  const shownFrom = (source: TextureSource, roots: readonly Container[]): number => {
    let shown = 0;
    const walk = (node: Container, visible: boolean): void => {
      const on = visible && node.visible && node.alpha > 0;
      if (on && node instanceof Sprite && node.texture.source === source) shown += 1;
      for (const child of node.children) walk(child, on);
    };
    for (const root of roots) walk(root, true);
    return shown;
  };

  it.each([
    ["full effects, Modern", false, false],
    ["low effects, Modern", true, false],
    ["full effects, Classic", false, true],
  ] as const)("never shows more lab pieces than the cap: %s", async (_name, low, classic) => {
    expect(KEPT).toHaveLength(13);
    const army = Object.fromEntries(KEPT.map((id) => [id, 6]));
    const ranks = Object.fromEntries(KEPT.map((id) => [id, 3]));
    const walls = Array.from({ length: 8 }, (_, k): BuildingRow => ({ id: 40 + k, t: 17, l: 1, X: 60 + k * 10, Y: 60 }));
    // More harvesters round about, so the fight lasts.
    const more = Array.from({ length: 24 }, (_, k): BuildingRow => block(60 + k, Math.round(Math.cos(k / 3.8) * (90 + k * 6)), Math.round(Math.sin(k / 3.8) * (90 + k * 6))));
    const source = new TextureSource({ width: 2304, height: 2304 });
    const depth = new Container();
    depth.sortableChildren = true;
    const setup = setUp(
      {
        buildings: [...BLOCK, ...walls, ...more, { id: 20, t: 22, l: 1, X: 120, Y: -120 }, { id: 21, t: 22, l: 1, X: -120, Y: 120 }],
        monsters: army,
        ranks,
        fling: { x: 30, y: 30, monsters: army },
        bunkers: { 20: { C1: 20 }, 21: { C1: 20 } },
      },
      "b",
      { low, classic, depth, sheet: () => Promise.resolve(new Texture({ source })) },
    );
    await settled();
    const cap = low ? LOW_ABILITY_BITS : MAX_ABILITY_BITS;
    let most = 0;
    let mostAlive = 0;
    const moves = new Set<string>();
    for (let step = 0; step < TICKS_PER_SECOND * 12 && !setup.session.ended; step += 1) {
      frame(setup);
      most = Math.max(most, shownFrom(source, [setup.overlay, depth]));
      mostAlive = Math.max(mostAlive, setup.layer.labEffects!.pieceCount);
      for (const entry of setup.layer.labEffects!.drawn) moves.add(entry.move);
    }
    // Many abilities drew in the one fight, not one alone.
    expect(moves.size, `${low ? "low" : "full"} ${classic ? "Classic" : "Modern"}`).toBeGreaterThanOrEqual(8);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(cap);
    // The crowd really leans on the budget, so the cap is what holds it.
    expect(mostAlive).toBeGreaterThan(cap / 2);
    expect(mostAlive).toBeLessThanOrEqual(cap);
    setup.layer.destroy();
  }, 30_000);
});
