import { describe, expect, it } from "vitest";
import { Container, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { ATTACK_EFFECTS, EffectsPlayer, type Effect, type EffectsBackend } from "@/game/sound/EffectsPlayer";
import { readYard } from "@/game/yard/yardModel";
import { AttackBattleLayer, MonsterSheetTextures } from "./AttackBattleLayer";
import { AttackSession, type AttackSpeed } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { MONSTER_SPRITES } from "./monsterSpriteData";
import { sheetUrl } from "./monsterSprites";

/**
 * 2x is the same battle, only sooner (player report, Dec 2026: "2x speeds up
 * the towers' attacks and not the troops'"). The engine runs on the battle
 * tick, so it already was; what was not were the pieces of the picture and
 * the sound that ran on the wall clock: the sound player's gaps (a family of
 * monster hits at most ten a second however fast the battle ran, while each
 * tower's shot, its own sound, doubled) and the juiced hit-stops. Here one
 * Inferno attack is run at 1x and at 2x for the same battle seconds, with the
 * real sound player on the same wall clock as the frames, and what is heard
 * must be the same. (The battle itself: `AttackSession.speed.test.ts`.)
 */

const BATTLE_TIMEOUT_MS = 30_000;

/** Four level 6 towers and a Silo: enough to fight a swarm for a while. */
const yard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "219",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
      "2": { id: 2, t: 21, l: 6, X: 160, Y: 0 },
      "3": { id: 3, t: 20, l: 6, X: 0, Y: 160 },
      "4": { id: 4, t: 21, l: 6, X: 160, Y: 160 },
      "5": { id: 5, t: 6, l: 2, X: -120, Y: -120 },
    },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const ARMY = { IC2: 14, IC4: 8, IC7: 6 };

const target = (): AttackTarget => ({
  baseid: "219",
  kind: "wild",
  name: "Moloch's Minions",
  infernoTribe: true,
  roster: {
    monsters: { ...ARMY },
    levels: {},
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

/** A sound card that is open and has every file at once. */
const openCard = (): EffectsBackend => ({
  running: true,
  resume: () => Promise.resolve(),
  load: (url) => Promise.resolve(url),
  start: () => {},
});

const TOWER_SOUNDS = new Set<string>(["splash1", "snipe1", "isniper", "icannon", "laser", "railgun1", "magma1", "magma2"]);
const isTowerSound = (effect: Effect): boolean => TOWER_SOUNDS.has(effect) || effect.startsWith("lightning");
const isMonsterHit = (effect: Effect): boolean => /^i?hit\d$/.test(effect);

/**
 * The attack at `speed` for `seconds` of battle time, a frame each 1/60 s of
 * wall time; what the sound player let out, and how many frames stood still.
 */
const fight = async (speed: AttackSpeed, seconds: number, juice: "full" | "off" = "off") => {
  const clock = { ms: 0 };
  const effects = new EffectsPlayer({ createBackend: openCard, now: () => clock.ms });
  effects.setEnabled(true);
  effects.setVolume(1);
  const session = new AttackSession({ target: target(), seed: 7 });
  session.load(yard());
  const heard: Effect[] = [];
  const layer = new AttackBattleLayer({
    session,
    yard: readYard(yard()),
    host: {
      depthSortedLayer: () => new Container(),
      centreOf: () => ({ x: 400, y: 400 }),
      setBuildingDamage: () => {},
      setConcealed: () => {},
      setAnimFrame: () => {},
    },
    overlay: new Container(),
    reducedMotion: juice === "off",
    juice,
    classic: false,
    textures: new MonsterSheetTextures(blankSheet),
    now: () => clock.ms,
    random: () => 0.5,
    playSound: (effect, volume, pace) => {
      if (effects.play(effect, volume, pace)) heard.push(effect);
    },
  });
  // Every attack sound decoded before the fight, as a player's would be a moment in.
  effects.preload(ATTACK_EFFECTS);
  await new Promise((resolve) => setTimeout(resolve, 0));

  session.start();
  session.setSpeed(speed);
  session.appendFling({ x: -260, y: -260, monsters: { ...ARMY } });
  const frames = Math.round((seconds * 60) / speed);
  // The hit-stop's end, read off the layer: a frame before it draws nothing new.
  const held = (): boolean => clock.ms < (layer as unknown as { holdUntil: number }).holdUntil;
  let stood = 0;
  for (let frame = 0; frame < frames && !session.ended; frame += 1) {
    session.advance(1 / 60);
    clock.ms += 1000 / 60;
    if (held()) stood += 1;
    layer.update();
  }
  layer.destroy();
  return {
    tick: session.state().tick,
    towers: heard.filter(isTowerSound).length,
    hits: heard.filter(isMonsterHit).length,
    /** Battle seconds the picture stood still for. */
    stoodSeconds: (stood / 60) * speed,
  };
};

describe("2x is the same battle, only sooner", { timeout: BATTLE_TIMEOUT_MS }, () => {
  it("lets out as many monster hits and tower shots per battle second at 2x as at 1x", async () => {
    const one = await fight(1, 20);
    const two = await fight(2, 20);
    expect(two.tick).toBe(one.tick);
    // A swarm: the hits were held to the family's gap at 1x already.
    expect(one.hits).toBeGreaterThan(50);
    expect(one.towers).toBeGreaterThan(10);
    expect(two.towers).toBe(one.towers);
    // Frames fall on the gaps a little differently at each speed; before the
    // fix 2x let out 46 of 1x's 64 hits here, the towers' 22 of 22.
    expect(Math.abs(two.hits - one.hits)).toBeLessThanOrEqual(one.hits * 0.1);
  });

  it("holds the picture still for as much of the battle at 2x as at 1x (juiced hit-stops)", async () => {
    const one = await fight(1, 20, "full");
    const two = await fight(2, 20, "full");
    expect(one.stoodSeconds).toBeGreaterThan(0);
    expect(Math.abs(two.stoodSeconds - one.stoodSeconds)).toBeLessThanOrEqual(one.stoodSeconds * 0.25);
  });
});
