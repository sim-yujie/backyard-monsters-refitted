import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ATTACK_EFFECTS,
  EFFECTS,
  EffectsPlayer,
  GROUP_GAP_MS,
  LOOT_GAP_MS,
  MIN_GAP_MS,
  type EffectsBackend,
} from "./EffectsPlayer";
import type { GestureTarget } from "./MusicPlayer";

/** A Web Audio stand-in: held back until a press resumes it, files loaded by hand. */
class FakeCard implements EffectsBackend {
  running = false;
  /** Whether `resume` lets sound out: only inside a press, on an iPhone. */
  resumeWorks = true;
  resumes = 0;
  readonly starts: { sound: unknown; volume: number }[] = [];
  readonly pending = new Map<string, { resolve: (sound: unknown) => void; reject: () => void }>();
  readonly loads: string[] = [];
  resume(): Promise<void> {
    this.resumes += 1;
    if (this.resumeWorks) this.running = true;
    return Promise.resolve();
  }
  load(url: string): Promise<unknown> {
    this.loads.push(url);
    return new Promise((resolve, reject) => this.pending.set(url, { resolve, reject: () => reject(new Error("404")) }));
  }
  start(sound: unknown, volume: number): void {
    this.starts.push({ sound, volume });
  }
  /** Finishes every file asked for. */
  async loadAll(): Promise<void> {
    for (const [url, { resolve }] of this.pending) resolve(`decoded ${url}`);
    this.pending.clear();
    await Promise.resolve();
  }
}

class FakePage implements GestureTarget {
  readonly listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  listening(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
  press(type = "pointerdown"): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

const setup = (opened = true) => {
  const page = new FakePage();
  const card = new FakeCard();
  card.running = opened;
  let made = 0;
  const clock = { now: 1_000 };
  const player = new EffectsPlayer({
    createBackend: () => {
      made += 1;
      return card;
    },
    gestures: page,
    now: () => clock.now,
  });
  return { page, card, clock, player, made: () => made };
};

/** A player with sound effects on and every file loaded. */
const ready = async () => {
  const world = setup();
  world.player.setEnabled(true);
  world.player.play("bankfire");
  await world.card.loadAll();
  return world;
};

describe("EffectsPlayer", () => {
  it("plays a collect pop at Flash's volume once its file is in", async () => {
    const { card, player } = await ready();
    expect(player.play("bankfire")).toBe(true);
    expect(card.starts).toEqual([{ sound: `decoded ${EFFECTS.bankfire.url}`, volume: 0.8 }]);
    // The game's own few sounds only: an attack's wait for the attack.
    expect(card.loads).toEqual(
      Object.values(EFFECTS)
        .filter((effect) => effect.attack !== true)
        .map((effect) => effect.url),
    );
  });

  it("fetches an attack's sounds only when an attack asks, each file once", async () => {
    const { card, player } = await ready();
    expect(card.loads).not.toContain(EFFECTS.laser.url);
    player.preload(ATTACK_EFFECTS);
    // The Heavy Trap's fall and a level 1 building's are one file, fetched once.
    expect(card.loads.filter((url) => url === EFFECTS.destroy1.url)).toHaveLength(1);
    expect(new Set(card.loads).size).toBe(card.loads.length);
    expect(card.loads).toContain(EFFECTS.laser.url);
    await card.loadAll();
    expect(player.play("laser")).toBe(true);
    expect(player.play("trapheavy")).toBe(true);
  });

  it("fetches nothing for an attack with sound effects off, and catches up when they come on", async () => {
    const { card, player, made } = setup();
    player.setEnabled(false);
    player.preload(ATTACK_EFFECTS);
    expect(made()).toBe(0);
    player.setEnabled(true);
    player.play("bankfire");
    expect(card.loads).toContain(EFFECTS.splash1.url);
    await card.loadAll();
    expect(player.play("splash1")).toBe(true);
  });

  it("plays at the volume asked for, a monster's swing at Flash's 0.1-0.2", async () => {
    const { card, player } = await ready();
    player.preload(["hit2"]);
    await card.loadAll();
    expect(player.play("hit2", 0.12)).toBe(true);
    expect(card.starts.at(-1)?.volume).toBe(0.12);
  });

  it("starts one of a family at most once in the family's gap, so fifty swings do not rattle", async () => {
    const { card, clock, player } = await ready();
    player.preload(ATTACK_EFFECTS);
    await card.loadAll();
    // Fifty monsters bite in the same frame, each with a take of its own.
    const takes = ["hit1", "hit2", "hit3", "hit4", "ihit1"] as const;
    const started = Array.from({ length: 50 }, (_, index) => player.play(takes[index % takes.length]!));
    expect(started.filter(Boolean)).toHaveLength(1);
    // Another family, and a sound of no family, keep their own gaps.
    expect(player.play("splat2")).toBe(true);
    expect(player.play("laser")).toBe(true);
    clock.now += MIN_GAP_MS;
    expect(player.play("hit3")).toBe(false);
    clock.now += GROUP_GAP_MS - MIN_GAP_MS;
    expect(player.play("hit3")).toBe(true);
  });

  it("stays silent, and opens no sound card, with sound effects off", () => {
    const { page, card, player, made } = setup();
    player.setEnabled(false);
    expect(player.play("bankfire")).toBe(false);
    expect(player.play("bankland")).toBe(false);
    page.press();
    expect(made()).toBe(0);
    expect(card.starts).toHaveLength(0);
    expect(page.listening()).toBe(0);
  });

  it("goes silent when sound effects are turned off, and plays again when back on", async () => {
    const { card, clock, player } = await ready();
    player.setEnabled(false);
    expect(player.play("bankland")).toBe(false);
    player.setEnabled(true);
    clock.now += MIN_GAP_MS;
    expect(player.play("bankland")).toBe(true);
    expect(card.starts).toHaveLength(1);
  });

  it("keeps the gaps on the battle's clock: at 2x a family and an effect may start twice as often", async () => {
    const { card, clock, player } = await ready();
    player.preload(ATTACK_EFFECTS);
    await card.loadAll();
    expect(player.play("hit1", undefined, 2)).toBe(true);
    expect(player.play("laser", undefined, 2)).toBe(true);
    clock.now += GROUP_GAP_MS / 2 - 1;
    expect(player.play("hit2", undefined, 2)).toBe(false);
    clock.now += 1;
    // Half the family's gap and half an effect's: both sound again at 2x, as they would a 1x gap later.
    expect(player.play("hit2", undefined, 2)).toBe(true);
    expect(player.play("laser", undefined, 2)).toBe(true);
    // At 1x the same wall time is too soon.
    clock.now += GROUP_GAP_MS / 2;
    expect(player.play("hit3")).toBe(false);
    // A pace that makes no sense counts as 1x.
    expect(player.play("hit3", undefined, 0)).toBe(false);
    expect(player.play("hit3", undefined, Number.NaN)).toBe(false);
  });

  it("does not start one effect again within the gap, so a big bank does not rattle", async () => {
    const { card, clock, player } = await ready();
    // Collect all on a big yard: forty balls leave in the same frame.
    const started = Array.from({ length: 40 }, () => player.play("bankfire"));
    expect(started.filter(Boolean)).toHaveLength(1);
    // Another effect has a gap of its own.
    expect(player.play("bankland")).toBe(true);
    clock.now += MIN_GAP_MS - 1;
    expect(player.play("bankfire")).toBe(false);
    clock.now += 1;
    expect(player.play("bankfire")).toBe(true);
    expect(card.starts).toHaveLength(3);
  });

  it("drops an effect asked for before its file is in, rather than playing it late", async () => {
    const { card, player } = setup();
    player.setEnabled(true);
    expect(player.play("bankland")).toBe(false);
    await card.loadAll();
    expect(card.starts).toHaveLength(0);
    expect(player.play("bankland")).toBe(true);
  });

  it("asks for a file again after it failed to load", async () => {
    const { card, player } = setup();
    player.setEnabled(true);
    player.play("bankfire");
    for (const { reject } of card.pending.values()) reject();
    card.pending.clear();
    await settle();
    expect(player.play("bankfire")).toBe(false);
    expect(card.loads.filter((url) => url === EFFECTS.bankfire.url)).toHaveLength(2);
    await card.loadAll();
    expect(player.play("bankfire")).toBe(true);
  });

  it("waits for the player's first press while the browser holds sound back, dropping what came before", async () => {
    const { page, card, player, made } = setup(false);
    card.resumeWorks = false;
    player.setEnabled(true);
    expect(player.blocked).toBe(true);
    expect(made()).toBe(0);
    // A pop from the frame loop: not a press, so the browser still says no.
    expect(player.play("bankfire")).toBe(false);
    await card.loadAll();
    await settle();
    expect(player.blocked).toBe(true);
    // The press opens it.
    card.resumeWorks = true;
    page.press("touchend");
    await settle();
    expect(player.blocked).toBe(false);
    expect(page.listening()).toBe(0);
    expect(card.starts).toHaveLength(0);
    expect(player.play("bankfire")).toBe(true);
  });

  it("opens the sound card inside the first press", async () => {
    const { page, card, made, player } = setup(false);
    player.setEnabled(true);
    expect(made()).toBe(0);
    page.press();
    expect(made()).toBe(1);
    expect(card.resumes).toBe(1);
    await settle();
    expect(player.blocked).toBe(false);
  });

  it("listens again when a phone takes sound away later, as a call does", async () => {
    const { page, card, player } = await ready();
    card.running = false;
    card.resumeWorks = false;
    expect(player.play("bankfire")).toBe(false);
    await settle();
    expect(player.blocked).toBe(true);
    card.resumeWorks = true;
    page.press();
    await settle();
    expect(player.play("bankfire")).toBe(true);
  });

  it("does nothing where the browser has no Web Audio", () => {
    const page = new FakePage();
    const player = new EffectsPlayer({ createBackend: () => null, gestures: page });
    player.setEnabled(true);
    page.press();
    expect(player.play("bankfire")).toBe(false);
    expect(page.listening()).toBe(0);
  });

  it("every effect's file is on the game server, the Inferno's ones too", () => {
    const serverPublic = fileURLToPath(new URL("../../../../server/public", import.meta.url));
    for (const { url } of Object.values(EFFECTS)) expect(existsSync(serverPublic + url), url).toBe(true);
    expect(EFFECTS.ibankfire.url).toBe("/assets/sounds/infernosounds/sound_ibankfire.mp3");
    expect(EFFECTS.ibankland.url).toBe("/assets/sounds/infernosounds/sound_ibankland.mp3");
  });
});

describe("EffectsPlayer volume and the loot plop", () => {
  it("plays every effect at its own volume times the slider's gain; 0 plays nothing", async () => {
    const { card, clock, player } = await ready();
    player.setVolume(0.25);
    clock.now += 1_000;
    expect(player.play("bankland")).toBe(true);
    expect(card.starts.at(-1)?.volume).toBeCloseTo(0.8 * 0.25);
    clock.now += 1_000;
    player.play("bankland", 0.4);
    expect(card.starts.at(-1)?.volume).toBeCloseTo(0.1);
    player.setVolume(0);
    clock.now += 1_000;
    expect(player.play("bankland")).toBe(false);
    player.setVolume(7);
    expect(player.volume).toBe(1);
  });

  it("plays the loot orb's plop, Flash's bankland, at most once in its gap", async () => {
    const { card, clock, player } = await ready();
    expect(EFFECTS.loot.url).toBe(EFFECTS.bankland.url);
    player.preload(["loot"]);
    await card.loadAll();
    // Twenty buildings looted in one frame: one plop.
    const started = Array.from({ length: 20 }, () => player.play("loot"));
    expect(started.filter(Boolean)).toHaveLength(1);
    clock.now += GROUP_GAP_MS;
    expect(player.play("loot")).toBe(false);
    clock.now += LOOT_GAP_MS - GROUP_GAP_MS;
    expect(player.play("loot")).toBe(true);
    // The yard's collect plop keeps its own, shorter gap.
    expect(player.play("bankland")).toBe(true);
  });
});
