import { describe, expect, it, vi } from "vitest";
import { Container, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { TICKS_PER_SECOND, type RaidEvent } from "@/game/combat/rules";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures, type BattleYardHost } from "./AttackBattleLayer";
import { AttackSession } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";

/**
 * A raid's playback came back from a hidden tab (owner, 30 Nov 2026): the
 * battle ran on meanwhile (`battleWallClock.ts`), and none of it was drawn.
 * The layer picks the battle up as it now stands, quietly: no burst of the
 * shots, deaths and falls it missed, no sounds after the fact, and the
 * raiders that died meanwhile do not get up and walk off.
 */

const BATTLE_TIMEOUT_MS = 30_000;

/** Three level 5 Cannon Towers and a Town Hall on the player's own yard. */
const BUILDINGS = {
  "1": { id: 1, t: 20, l: 5, X: 0, Y: 0 },
  "2": { id: 2, t: 20, l: 5, X: 200, Y: 200 },
  "4": { id: 4, t: 20, l: 5, X: 200, Y: -100 },
  "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
};
/** A Booby Trap on the raiders' way in, so it goes off under them a little after they land. */
const TRAP_ID = 5;
const TRAP = { id: TRAP_ID, t: 24, l: 1, X: 250, Y: -200 };

const yard = (buildingdata: Record<string, object> = BUILDINGS): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "1000241208",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata,
    buildinghealthdata: {},
    resources: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 },
  }) as unknown as BaseLoadResponse;

const SEED = 22601;
/** Thirty raiders: the towers start killing them some 15 s in, the last about 30 s in. */
const WAVES: RaidEvent[] = [{ kind: "raid", t: 0, x: 300, y: -300, r: 80, monsters: { C2: 30 } }];
const END_TICK = 120 * TICKS_PER_SECOND;

const target = (load: BaseLoadResponse = yard()): AttackTarget => ({
  baseid: "1000241208",
  kind: "main",
  name: "Kozu raid",
  load,
  roster: {
    monsters: {},
    levels: {},
    champions: [],
    flingerLevel: 0,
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

interface Host extends BattleYardHost {
  readonly depth: Container;
  readonly concealed: Set<number>;
}

const hostOf = (): Host => {
  const depth = new Container();
  depth.sortableChildren = true;
  const concealed = new Set<number>();
  return {
    depth,
    concealed,
    depthSortedLayer: () => depth,
    centreOf: () => ({ x: 400, y: 400 }),
    setBuildingDamage: () => {},
    setConcealed: (id, hidden) => {
      if (hidden) concealed.add(id);
      else concealed.delete(id);
    },
    setAnimFrame: () => {},
  };
};

/** The Modern look's full effects, for the trap's blast. */
const JUICED = { juice: "full", screenShake: false, effectsQuality: "full" } as const;

const raidOf = (now?: () => number, buildingdata?: Record<string, object>, juiced = false) => {
  const load = yard(buildingdata);
  const session = new AttackSession({ target: target(load), seed: SEED, raid: true, ...(now ? { now } : {}) });
  session.playScript(WAVES, END_TICK);
  session.start();
  const host = hostOf();
  const clock = { ms: 0 };
  const heard: string[] = [];
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(load),
    host,
    overlay: new Container(),
    reducedMotion: false,
    textures: new MonsterSheetTextures(blankSheet),
    now: () => clock.ms,
    playSound: (effect) => heard.push(effect),
    ...(juiced ? JUICED : {}),
  });
  /** One drawn frame of 1/60 s. */
  const frame = (): void => {
    session.advance(1 / 60);
    clock.ms += 1000 / 60;
    layer.update();
  };
  return { session, layer, host, clock, heard, frame };
};

const bodies = (host: Host) =>
  host.depth.children.filter((child) => child.visible).map((child) => ({ x: child.x, y: child.y, alpha: child.alpha }));

/** The raiders the engine still has on the field. */
const onField = (session: AttackSession): number =>
  session
    .battle()!
    .creeps()
    .filter((creep) => !creep.friendly).length;

describe("a raid's playback back from a hidden tab", { timeout: BATTLE_TIMEOUT_MS }, () => {
  it("shows the battle as it stands, with no burst and nobody walking off", () => {
    const { session, layer, clock, heard, frame } = raidOf();
    for (let step = 0; step < 12 * 60; step += 1) frame();
    expect(layer.creepCount).toBeGreaterThan(0);
    const killedBefore = session.battle()!.state().creepsKilled;

    // Hidden: the background timer ran the battle on, nothing was drawn.
    session.advance(10);
    clock.ms += 10_000;
    expect(session.ended).toBe(false);
    // Raiders died meanwhile, unseen.
    expect(session.battle()!.state().creepsKilled).toBeGreaterThan(killedBefore);

    heard.length = 0;
    const poofs = layer.creepEffects.poofsMade;
    layer.update();
    expect(heard).toEqual([]);
    expect(layer.walkingOffCount).toBe(0);
    expect(layer.creepCount).toBe(onField(session));
    expect(layer.isSettled).toBe(false);
    // No numbers, shots or puffs for what happened unseen.
    expect(layer.creepEffects.labelCount).toBe(0);
    expect(layer.creepEffects.projectileCount).toBe(0);
    expect(layer.creepEffects.poofsMade).toBe(poofs);

    // And it carries on drawing from there as usual.
    for (let step = 0; step < 60; step += 1) frame();
    expect(layer.walkingOffCount).toBe(0);
    layer.destroy();
  });

  it("ended while hidden, shows the yard at rest, silently", () => {
    const { session, layer, host, clock, heard, frame } = raidOf();
    for (let step = 0; step < 12 * 60; step += 1) frame();
    session.advance(10 * 60);
    clock.ms += 600_000;
    expect(session.ended).toBe(true);

    heard.length = 0;
    layer.update();
    expect(heard).toEqual([]);
    expect(layer.isSettled).toBe(true);
    expect(layer.creepCount).toBe(0);
    expect(layer.walkingOffCount).toBe(0);
    expect(layer.settling).toBe(false);
    expect(bodies(host)).toHaveLength(0);
    const state = session.battle()!.state();
    expect(layer.shownDamage()).toBe(session.damageFor(state.health, state.firedTraps));
    layer.destroy();
  });

  it("frozen, draws nothing while it catches up, then the battle as it stands", () => {
    let wall = 0;
    // Every look at the session's clock costs 3 ms, so a frame's budget runs a few slices.
    const { session, layer, host, clock, heard, frame } = raidOf(() => (wall += 3));
    for (let step = 0; step < 12 * 60; step += 1) frame();
    const drawn = bodies(host);
    const drawnCount = layer.creepCount;

    // Back from a freeze: the whole gap is owed at once, run 8 ms a frame.
    clock.ms += 10_000;
    session.advance(10, 8);
    heard.length = 0;
    let quiet = 0;
    while (session.owedTicks > 40 && quiet < 1000) {
      layer.update();
      expect(layer.creepCount).toBe(drawnCount);
      expect(bodies(host)).toEqual(drawn);
      session.advance(1 / 60, 8);
      clock.ms += 1000 / 60;
      quiet += 1;
    }
    expect(quiet).toBeGreaterThan(1);
    layer.update();
    expect(heard).toEqual([]);
    expect(layer.walkingOffCount).toBe(0);
    expect(layer.creepCount).toBe(onField(session));
    layer.destroy();
  });

  it("a trap that went off unseen is shown gone off, with no blast or sound", () => {
    const { session, layer, host, clock, heard, frame } = raidOf(undefined, { ...BUILDINGS, [TRAP_ID]: TRAP }, true);
    host.concealed.add(TRAP_ID);
    const blasts = vi.spyOn(layer.blasts, "trap");
    // The first frame only: the raiders land, the trap has not gone off yet.
    frame();
    expect(session.battle()!.state().firedTraps).toEqual([]);
    session.advance(20);
    clock.ms += 20_000;
    expect(session.battle()!.state().firedTraps).toEqual([TRAP_ID]);

    heard.length = 0;
    layer.update();
    expect(host.concealed.has(TRAP_ID)).toBe(false);
    expect(heard).toEqual([]);
    expect(blasts).not.toHaveBeenCalled();
    layer.destroy();
  });

  it("drawn frame by frame, the same trap blows up with its sound", () => {
    const { session, layer, host, heard, frame } = raidOf(undefined, { ...BUILDINGS, [TRAP_ID]: TRAP }, true);
    host.concealed.add(TRAP_ID);
    const blasts = vi.spyOn(layer.blasts, "trap");
    for (let step = 0; step < 20 * 60 && session.battle()!.state().firedTraps.length === 0; step += 1) frame();
    for (let step = 0; step < 30; step += 1) frame();
    expect(host.concealed.has(TRAP_ID)).toBe(false);
    expect(blasts).toHaveBeenCalledTimes(1);
    expect(heard.length).toBeGreaterThan(0);
    layer.destroy();
  });

  it("a normal frame draws as before: no quiet pick-up", () => {
    const { layer, heard, frame } = raidOf();
    for (let step = 0; step < 20 * 60; step += 1) frame();
    // The towers' shots were heard as they happened.
    expect(heard.length).toBeGreaterThan(0);
    layer.destroy();
  });
});
