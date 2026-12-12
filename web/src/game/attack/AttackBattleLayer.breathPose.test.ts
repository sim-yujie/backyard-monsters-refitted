import { describe, expect, it } from "vitest";
import { Container, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { TICKS_PER_SECOND, type BattleVisualEvent } from "@/game/combat/rules";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures, type BattleYardHost } from "./AttackBattleLayer";
import { AttackSession } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { BREATH_BEAT_TICKS, BREATH_POSES } from "./breath/breathPose";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";

/**
 * Korath keeps his arms down whenever he breathes fire at a flyer (owner, 1 Dec 2026), over a real session and
 * the real layer, including his first breath: a flyer that leaves its cage in the same drawn frame as he turns on
 * it has no view yet when he is placed, and reading its view there drew one punch frame, arms raised (jet-final).
 */

/** A blank sheet the size the table says; a sheet not in the table (a 3D one) big enough for any cell. */
const blankSheet = (url: string): Promise<Texture> => {
  const sheet = Object.values(MONSTER_SPRITES).find((one) => url === sheetUrl(one));
  return Promise.resolve(
    new Texture({ source: new TextureSource({ width: sheet?.width ?? 16384, height: sheet?.height ?? 16384 }) }),
  );
};

const hostOf = (): BattleYardHost => {
  const depth = new Container();
  depth.sortableChildren = true;
  return {
    depthSortedLayer: () => depth,
    centreOf: () => ({ x: 400, y: 400 }),
    setBuildingDamage: () => {},
    setConcealed: () => {},
    setAnimFrame: () => {},
  };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface ViewPeek {
  cellKey: string;
  sheet: { animations: { attack?: { first: number; count: number } } } | null;
}

/**
 * Korath 6 (with the breath) dropped beside a cage holding Fomor 6, drawn `ticksPerFrame` battle ticks a frame.
 * With `late`, no frame is drawn from Fomor's coming out until Korath has turned on it, so both land in one frame.
 * Returns his breaths at the flyer, whether the late case happened, and every drawn frame that was not his
 * breath pose while he was on the flyer or a breath was out.
 */
const watch = async (classic: boolean, seed: number, ticksPerFrame: number, late: boolean) => {
  const target: AttackTarget = {
    baseid: "3502",
    kind: "wild",
    cell: { col: 241, row: 208 },
    name: "Kozu",
    roster: {
      monsters: {},
      levels: {},
      champions: [{ t: 4, l: 6, pl: 3, hp: 400_000, ft: 0, fd: 0, fb: 0, status: 0 }],
      flingerLevel: 4,
      catapultLevel: 0,
      sources: [],
      siege: null,
      resources: null,
    },
  };
  const session = new AttackSession({ target, seed, devWildChampions: true });
  const response = {
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: { "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 }, "2": { id: 2, t: 1, l: 1, X: 150, Y: 150 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
    storedata: {},
    defenderforces: { defenderChampions: [{ t: 3, l: 6, pl: 0, hp: 400_000 }] },
  } as unknown as BaseLoadResponse;
  let wall = 0;
  session.load(response);
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(response),
    host: hostOf(),
    overlay: new Container(),
    reducedMotion: false,
    classic,
    textures: new MonsterSheetTextures(blankSheet, 1 << 16),
    now: () => wall,
  });
  session.appendFling({ x: 140, y: 140, monsters: {}, champion: { t: 4, l: 6 } });
  const views = (layer as unknown as { views: Map<number, ViewPeek> }).views;
  const pose = BREATH_POSES[classic ? "classic" : "modern"];
  const allowed = new Set([pose.rest, pose.beat, ...pose.recover]);
  let breaths = 0;
  let lastBreath = Number.NEGATIVE_INFINITY;
  let lateHappened = false;
  const wrong: string[] = [];
  let drawnBefore = session.battle()?.tick ?? 0;
  for (let frame = 0; frame < 30 * TICKS_PER_SECOND; frame += ticksPerFrame) {
    wall += (1000 * ticksPerFrame) / TICKS_PER_SECOND;
    session.advance(ticksPerFrame / TICKS_PER_SECOND);
    const battle = session.battle();
    if (!battle) continue;
    const creeps = battle.creeps();
    const flyer = creeps.find((one) => one.flying);
    const korath = creeps.find((one) => one.monsterId === "G4");
    const onIt = korath?.state === "attacking" && flyer !== undefined && korath.targetCreep === flyer.id;
    if (late && flyer && !views.has(flyer.id)) {
      if (!onIt) continue;
      lateHappened = true;
    }
    layer.update();
    // Let the sheets arrive in the first frames, so the bodies are drawn from them.
    if (frame < 8 * ticksPerFrame) await flush();
    const byId = new Map(creeps.map((one) => [one.id, one]));
    for (const event of battle.recentEvents(drawnBefore) as BattleVisualEvent[]) {
      if (event.kind !== "hit" || event.creepTargetId < 0) continue;
      if (byId.get(event.creepId)?.monsterId === "G4" && byId.get(event.creepTargetId)?.flying) {
        breaths += 1;
        lastBreath = event.tick;
      }
    }
    drawnBefore = battle.tick;
    if (!korath) continue;
    const view = views.get(korath.id);
    const attack = view?.sheet?.animations.attack;
    if (!view || !attack || view.cellKey === "") continue;
    const row = Number(view.cellKey.split(":")[2]);
    const swinging = korath.state === "attacking" && !korath.quaking;
    const onFlyer = swinging && korath.targetCreep >= 0 && byId.get(korath.targetCreep)?.flying === true;
    const jetOut = swinging && battle.tick - lastBreath < BREATH_BEAT_TICKS;
    if ((onFlyer || jetOut) && !allowed.has(row - attack.first)) wrong.push(`tick ${battle.tick}: frame ${row - attack.first}`);
  }
  layer.destroy();
  return { breaths, lateHappened, wrong };
};

describe("the breath's art (Modern: the 3D plume, Take C; Classic: the jet)", () => {
  const layerFor = (champions: AttackTarget["roster"]["champions"], monsters: Record<string, number>, classic = false) => {
    const target = {
      baseid: "3502",
      kind: "wild",
      cell: { col: 241, row: 208 },
      name: "Kozu",
      roster: { monsters, levels: {}, champions, flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
    } as AttackTarget;
    const session = new AttackSession({ target, seed: 1 });
    const response = {
      error: 0,
      id: 1,
      baseid: "3502",
      basesaveid: 1,
      worldsize: [800, 800],
      currenttime: 1_700_000_000,
      buildingdata: { "1": { id: 1, t: 1, l: 1, X: 0, Y: 0 } },
      buildinghealthdata: {},
      resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
      attackid: 77,
      storedata: {},
    } as unknown as BaseLoadResponse;
    session.load(response);
    const layer = new AttackBattleLayer({
      session,
      yard: readYard(response),
      host: hostOf(),
      overlay: new Container(),
      reducedMotion: false,
      textures: new MonsterSheetTextures(blankSheet, 1 << 16),
      classic,
    });
    const jet = (layer as unknown as { breathJet: { loading: boolean } }).breathJet;
    const plume = (layer as unknown as { breath3d: { loading: boolean; take: string } | null }).breath3d;
    return { layer, jet, plume };
  };

  const korathRoster = [{ t: 4, l: 6, pl: 3, hp: 400_000, ft: 0, fd: 0, fb: 0, status: 0 }];

  it("is fetched only for a battle Korath can be in", () => {
    for (const classic of [false, true]) {
      const without = layerFor([], { C13: 1 }, classic);
      expect(without.jet.loading).toBe(false);
      expect(without.plume?.loading ?? false).toBe(false);
      without.layer.destroy();
    }
  });

  it("Modern: the plume's sheet is fetched early, not the jet's", () => {
    const korath = layerFor(korathRoster, {});
    expect(korath.plume?.take).toBe("c");
    expect(korath.plume?.loading).toBe(true);
    expect(korath.jet.loading).toBe(false);
    korath.layer.destroy();
  });

  it("Classic: the jet's atlas is fetched early, and there is no plume", () => {
    const korath = layerFor(korathRoster, {}, true);
    expect(korath.plume).toBeNull();
    expect(korath.jet.loading).toBe(true);
    korath.layer.destroy();
  });
});

describe("Korath's breath pose over a real fight", () => {
  for (const classic of [false, true]) {
    const look = classic ? "Classic" : "Modern";
    it(`${look}: only his arms-down breath frames, at every frame rate, first breath included`, async () => {
      for (const ticksPerFrame of [1, 3]) {
        const { breaths, wrong } = await watch(classic, 3, ticksPerFrame, false);
        expect(breaths).toBeGreaterThan(3);
        expect(wrong).toEqual([]);
      }
    }, 60_000);

    it(`${look}: no punch frame when Fomor leaves its cage and he turns on it in the same drawn frame`, async () => {
      for (const seed of [3, 5]) {
        const { breaths, lateHappened, wrong } = await watch(classic, seed, 3, true);
        expect(lateHappened).toBe(true);
        expect(breaths).toBeGreaterThan(3);
        expect(wrong).toEqual([]);
      }
    }, 60_000);
  }
});
