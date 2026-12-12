import { describe, expect, it, vi } from "vitest";
import { Assets, Container, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import type { BattleVisualEvent } from "@/game/combat/rules";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures, type BattleYardHost } from "./AttackBattleLayer";
import { AttackSession } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import {
  KORATH_BREATH_HIT_TICKS,
  KRAMPUS_SHARD_HIT_TICKS,
  korathBreathDamage,
  krampusShardDamage,
} from "@/game/combat/rules/champions";
import { championStat } from "@/game/combat/rules/stats";
import { FLYER_SHOT_LOOKS } from "./creepFx";
import { iceShardLook } from "./iceShard/iceShardFx";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";

/**
 * A champion's shot at a flyer over a real session (owner, 1 Dec 2026):
 * Korath at a caged Fomor throws his Breath of Fire from his head with no
 * lunge, and Fomor's number shows when it lands, not on the swing; at a
 * walker he lunges as ever; without the fireball he never swings at the
 * flyer; Krampus's Ice Shards are the ice spikes in the Modern look and the
 * painted Glacier Volley in the Classic look (the volley also stands in for the
 * spikes, and today's shard or its plain frostball for the volley, while art
 * loads or if it fails).
 */

/** A sheet the size the table says, with nothing behind it; any other picture (a 3D sheet) a small blank. */
const blankSheet = (url: string): Promise<Texture> => {
  const sheet = Object.values(MONSTER_SPRITES).find((one) => url === sheetUrl(one));
  return Promise.resolve(
    new Texture({ source: new TextureSource({ width: sheet?.width ?? 64, height: sheet?.height ?? 64 }) }),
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

interface Fighter {
  readonly t: number;
  readonly l: number;
  readonly pl: number;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An attacking champion dropped beside a cage holding `caged`; every event the layer was shown. */
const fight = async (
  attacker: Fighter,
  caged: Fighter,
  attackerHp?: number,
  extra: Record<string, unknown> = {},
  classic = false,
) => {
  const target: AttackTarget = {
    baseid: "3502",
    kind: "wild",
    cell: { col: 241, row: 208 },
    name: "Kozu",
    roster: {
      monsters: {},
      levels: {},
      champions: [{ ...attacker, hp: 400_000, ft: 0, fd: 0, fb: 0, status: 0 }],
      flingerLevel: 4,
      catapultLevel: 0,
      sources: [],
      siege: null,
      resources: null,
    },
  };
  // Wild champions on, so Krampus can be flung as the Arena does.
  const session = new AttackSession({ target, seed: 7, devWildChampions: true });
  const response = {
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    // A Champion Cage, and two harvesters past it for the attacker to walk to.
    buildingdata: {
      "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 1, l: 1, X: 150, Y: 150 },
      "3": { id: 3, t: 1, l: 1, X: 300, Y: 300 },
      ...extra,
    },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
    storedata: {},
    defenderforces: { defenderChampions: [{ ...caged, hp: 400_000 }] },
    ...(attackerHp ? { attackerhealth: { [attacker.t]: attackerHp } } : {}),
  } as unknown as BaseLoadResponse;
  // The wall clock, moved by hand: the shown clock goes on with it once the attack has ended.
  let wall = 0;
  session.load(response);
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(response),
    host: hostOf(),
    overlay: new Container(),
    reducedMotion: false,
    textures: new MonsterSheetTextures(blankSheet),
    now: () => wall,
    classic,
  });
  const shots = vi.spyOn(layer.creepEffects, "projectile");
  const numbers = vi.spyOn(layer.creepEffects, "number");
  const seen: BattleVisualEvent[] = [];
  session.appendFling({ x: 140, y: 140, monsters: {}, champion: { t: attacker.t, l: attacker.l } });
  await flush();
  /** Plays until `done` or `seconds` run out, keeping what each frame brought. */
  const play = (seconds: number, done: () => boolean): void => {
    for (let frame = 0; frame < seconds * 60; frame += 1) {
      const before = session.battle()?.tick ?? 0;
      wall += 1000 / 60;
      session.advance(1 / 60);
      layer.update();
      seen.push(...(session.battle()?.recentEvents(before) ?? []));
      if (done()) return;
    }
  };
  const swingsAt = (id: string) => {
    const creeps = session.battle()?.creeps() ?? [];
    const caster = new Set(creeps.filter((one) => one.monsterId === id).map((one) => one.id));
    return seen.filter(
      (event): event is Extract<BattleVisualEvent, { kind: "hit" }> =>
        event.kind === "hit" && caster.has(event.creepId) && event.creepTargetId >= 0,
    );
  };
  const view = (id: number) =>
    (layer as unknown as { views: Map<number, { lungeTick: number }> }).views.get(id);
  return { session, layer, shots, numbers, play, swingsAt, view, seen };
};

describe("a champion's shot at a flyer", () => {
  it("Korath throws his Breath of Fire at a caged Fomor from his head: no lunge, the number when it lands", async () => {
    const { layer, shots, numbers, play, swingsAt, view } = await fight({ t: 4, l: 6, pl: 3 }, { t: 3, l: 6, pl: 0 });
    play(40, () => swingsAt("G4").length >= 2);
    // The Modern look's 3D plume (Take C) cannot load its sheet in a test, nor the painted jet it falls back to,
    // so the placeholder ball is what is drawn (`breath/breath3dC.ts`, `breath/breathJet.ts`).
    const plume = (layer as unknown as { breath3d: { failed: boolean; take: string } | null }).breath3d;
    expect(plume?.take).toBe("c");
    expect(plume?.failed).toBe(true);
    const swings = swingsAt("G4");
    expect(swings.length).toBeGreaterThanOrEqual(1);
    const swing = swings[0]!;
    // The magma placeholder, at a creep (no building), straight from his head (no arc), landing as the engine's
    // hit does, 22 ticks after the breath (owner, 5 Dec 2026).
    expect(FLYER_SHOT_LOOKS.breathOfFire.lands).toBe(KORATH_BREATH_HIT_TICKS);
    const thrown = shots.mock.calls.find((args) => args[0] === swing.tick && args[3] === -1);
    expect(thrown).toBeDefined();
    expect(thrown![7]).toBe("fireball");
    expect(thrown![6]).toBe(KORATH_BREATH_HIT_TICKS);
    expect(thrown![9]).toBe(0);
    // No lunge on that swing.
    expect(view(swing.creepId)?.lungeTick).not.toBe(swing.tick);
    // The breath itself deals nothing: its damage (2608 at level 6) lands later, and the number with it.
    expect(swing.amount).toBe(0);
    const breath = korathBreathDamage(championStat("G4", "damage", 6), 130, 81);
    const fomorNumbers = numbers.mock.calls.filter((args) => args[1] === `creep:${swing.creepTargetId}` && Math.round(args[3]) === breath);
    expect(fomorNumbers.length).toBeGreaterThanOrEqual(1);
    // On the first frame at or after the landing (a frame here is 1.33 ticks).
    expect(fomorNumbers[0]![0]).toBeGreaterThanOrEqual(swing.tick + KORATH_BREATH_HIT_TICKS);
    expect(fomorNumbers[0]![0]).toBeLessThan(swing.tick + KORATH_BREATH_HIT_TICKS + 2);
    layer.destroy();
  });

  it("Korath at a walker (a caged Drull) lunges, as ever", async () => {
    const { layer, shots, play, swingsAt, view } = await fight({ t: 4, l: 6, pl: 3 }, { t: 2, l: 6, pl: 0 });
    let lunged = false;
    play(40, () => {
      const swing = swingsAt("G4")[0];
      if (swing && view(swing.creepId)?.lungeTick === swing.tick) lunged = true;
      return lunged;
    });
    expect(lunged).toBe(true);
    expect(shots.mock.calls.some((args) => args[3] === -1)).toBe(false);
    layer.destroy();
  });

  it("a Korath without his fireball never swings at the flyer", async () => {
    const { layer, shots, play, swingsAt } = await fight({ t: 4, l: 6, pl: 1 }, { t: 3, l: 6, pl: 0 });
    play(20, () => false);
    // Fomor came out and shot him; he never swung back at it.
    expect(swingsAt("G3").length).toBeGreaterThan(0);
    expect(swingsAt("G4").filter((swing) => swing.creepTargetId >= 0)).toHaveLength(0);
    expect(shots.mock.calls.some((args) => args[7] === "fireball" && args[3] === -1)).toBe(false);
    layer.destroy();
  });

  // The painted volley's art: failed to load (today's shard and its timing), or on its way (the volley's timing).
  for (const art of ["failed", "loading"] as const) {
    it(`Krampus's Ice Shards at a caged Fomor, the volley's art ${art}: today's shard or its frostball, no lunge, the number when it lands`, async () => {
      const { layer, shots, numbers, play, swingsAt, view } = await fight({ t: 6, l: 6, pl: 0 }, { t: 3, l: 6, pl: 0 });
      const frost = (layer as unknown as { frostBake: { shard: (...args: unknown[]) => void; failed: boolean } }).frostBake;
      const volley = (layer as unknown as { iceShard: { failed: boolean } }).iceShard;
      Object.defineProperty(volley, "failed", { get: () => art === "failed", set: () => {} });
      // The engine lands the hit 40 ticks after the shot (owner, 2 Dec 2026); both looks land with it.
      const lands = art === "failed" ? FLYER_SHOT_LOOKS.iceShards.lands : iceShardLook(6).lands;
      expect(lands).toBe(KRAMPUS_SHARD_HIT_TICKS);
      const baked = vi.spyOn(frost, "shard");
      play(40, () => swingsAt("G6").length >= 2);
      const swing = swingsAt("G6")[0];
      expect(swing).toBeDefined();
      const plain = shots.mock.calls.find((args) => args[0] === swing!.tick && args[3] === -1 && args[7] === "frostball");
      const neon = baked.mock.calls.find((args) => args[0] === swing!.tick);
      // One or the other, by whether today's atlas loaded (in a test it does not), flying as long as the look says.
      expect(Boolean(plain) || Boolean(neon)).toBe(true);
      if (plain) expect(plain[6]).toBe(lands);
      expect(view(swing!.creepId)?.lungeTick).not.toBe(swing!.tick);
      // The shot itself deals nothing: its shard (2336 at level 6) lands later.
      expect(swing!.amount).toBe(0);
      const shard = krampusShardDamage(championStat("G6", "damage", 6));
      const shown = numbers.mock.calls.find((args) => args[1] === `creep:${swing!.creepTargetId}` && Math.round(args[3]) === shard);
      expect(shown?.[0]).toBeGreaterThanOrEqual(swing!.tick + lands);
      expect(shown?.[0]).toBeLessThan(swing!.tick + lands + 2);
      layer.destroy();
    });
  }

  // Krampus's Ice Shards in each look (owner, 3 Dec 2026: the spikes ship in beta 10 for the Modern look).
  for (const classic of [false, true]) {
    it(`Krampus's Ice Shards in the ${classic ? "Classic look stay the Glacier Volley" : "Modern look are the ice spikes, their sheet asked for before his first shot"}`, async () => {
      const asked: string[] = [];
      const load = vi.spyOn(Assets, "load").mockImplementation(((what: string | { src: string }) => {
        const url = typeof what === "string" ? what : what.src;
        asked.push(url);
        return url.includes("/fx/krampusspikes/") ? Promise.resolve(Texture.WHITE) : Promise.reject(new Error("no art in a test"));
      }) as unknown as typeof Assets.load);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { layer, play, swingsAt } = await fight({ t: 6, l: 6, pl: 0 }, { t: 3, l: 6, pl: 0 }, undefined, {}, classic);
        const spikes = (layer as unknown as { krampusSpikes: { live: number } }).krampusSpikes;
        const volley = (layer as unknown as { iceShard: { shoot: (...args: unknown[]) => void } }).iceShard;
        const volleyShots = vi.spyOn(volley, "shoot");
        // Asked for as the battle opened (he is in the roster), before any swing.
        const ridge = asked.filter((url) => url.includes("/fx/krampusspikes/ridge.modern"));
        expect(ridge).toHaveLength(classic ? 0 : 1);
        let drawn = 0;
        play(40, () => {
          drawn = Math.max(drawn, spikes.live);
          return swingsAt("G6").length >= 1;
        });
        play(0.1, () => {
          drawn = Math.max(drawn, spikes.live);
          return false;
        });
        expect(swingsAt("G6").length).toBeGreaterThanOrEqual(1);
        if (classic) {
          expect(drawn).toBe(0);
        } else {
          // The very first shot is the spikes, not the volley standing in.
          expect(drawn).toBeGreaterThanOrEqual(1);
          expect(volleyShots).not.toHaveBeenCalled();
        }
        layer.destroy();
      } finally {
        load.mockRestore();
        vi.restoreAllMocks();
      }
    });
  }

  it("a killing shot that ends the attack still lands: the flyer falls and nothing stays held", async () => {
    // A worn-out Fomor at a caged Korath: his second Breath of Fire kills it, and with it the attack ends.
    // A Town Hall beside the cage, so the yard outlasts the fight.
    const hall = { "4": { id: 4, t: 14, l: 6, X: 140, Y: -60 } };
    const { session, layer, play, swingsAt, seen } = await fight({ t: 3, l: 6, pl: 0 }, { t: 4, l: 6, pl: 3 }, 3000, hall);
    play(60, () => session.ended);

    expect(session.ended).toBe(true);
    const killing = swingsAt("G4").at(-1);
    expect(killing).toBeDefined();
    expect(seen.some((event) => event.kind === "death" && event.creepId === killing!.creepTargetId)).toBe(true);
    // The battle's clock has stopped; the shown one carries the shot in.
    play(1, () => false);
    expect(layer.heldShots).toBe(0);
    expect(layer.splatCount).toBeGreaterThan(0);
    layer.destroy();
  });
});
