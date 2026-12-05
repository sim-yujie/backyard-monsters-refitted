import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The account's sound switches: effects on at half volume (so the yard is heard).
vi.mock("./soundSwitches", () => ({
  soundSwitches: () => ({ music: true, effects: true, musicVolume: 70, effectsVolume: 50 }),
  onSoundSwitches: () => () => {},
}));

import { AMBIENT_SET, BED_NAMES, type AmbientSoundSet } from "./ambientSet";
import { SILENT_SCENE, type AmbientScene } from "./ambientScene";
import {
  AMBIENT_SOUND_KEY,
  AmbientSound,
  CROSSFADE,
  STRETCH,
  ambientMasterGain,
  clearAmbientBuffers,
  loopRegion,
  savedAmbientSoundOn,
  setAmbientSoundOn,
} from "./ambientSound";

const store = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: () => null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

/* ── A small stand-in for Web Audio: records what was made and started. ── */

class Param {
  value = 0;
  setTargetAtTime(value: number): void {
    this.value = value;
  }
  setValueAtTime(value: number): void {
    this.value = value;
  }
  linearRampToValueAtTime(value: number): void {
    this.value = value;
  }
  setValueCurveAtTime(values: Float32Array): void {
    this.value = values[values.length - 1]!;
  }
  cancelScheduledValues(): void {}
}

class Node {
  connect(): void {}
  disconnect(): void {}
}

class Source extends Node {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new Param();
  onended: (() => void) | null = null;
  started: [number, number, number | undefined] | null = null;
  stopped: number | null = null;
  start(when: number, offset: number, duration?: number): void {
    this.started = [when, offset, duration];
  }
  stop(when: number): void {
    this.stopped = when;
  }
}

class FakeContext {
  currentTime = 0;
  state = "running";
  readonly destination = new Node();
  readonly sources: Source[] = [];
  createGain() {
    return Object.assign(new Node(), { gain: new Param() });
  }
  createBufferSource() {
    const source = new Source();
    this.sources.push(source);
    return source;
  }
  createBiquadFilter() {
    return Object.assign(new Node(), { type: "", frequency: new Param() });
  }
  createStereoPanner() {
    return Object.assign(new Node(), { pan: new Param() });
  }
  decodeAudioData() {
    const samples = new Float32Array(32000 * 4).fill(0.1);
    return Promise.resolve({ duration: 4, sampleRate: 32000, length: samples.length, getChannelData: () => samples });
  }
  resume() {
    return Promise.resolve();
  }
}

const scene = (beds: Partial<AmbientScene["beds"]>, calls: Partial<AmbientScene["calls"]> = {}): AmbientScene => ({
  beds: { ...SILENT_SCENE.beds, ...beds },
  calls: { ...SILENT_SCENE.calls, ...calls },
  season: "summer",
});

const fetched: string[] = [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A player on the fake context; `random` steps through a fixed list so the test is repeatable. */
const player = () => {
  const context = new FakeContext();
  let i = 0;
  const randoms = [0.5, 0.1, 0.9, 0.3, 0.7];
  const sound = new AmbientSound(context as unknown as AudioContext, () => randoms[i++ % randoms.length]!);
  return { context, sound };
};

/** Calls `set` (as every frame does) and lets the fetches land. */
const frame = async (sound: AmbientSound, wanted: AmbientScene, set: AmbientSoundSet = AMBIENT_SET) => {
  sound.set(set, wanted);
  await settle();
  sound.set(set, wanted);
};

beforeEach(() => {
  fetched.length = 0;
  clearAmbientBuffers();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      fetched.push(url);
      return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("weather sounds", () => {
  it("are on unless turned off, kept in this browser", () => {
    const kept = store();
    expect(savedAmbientSoundOn(kept)).toBe(true);
    setAmbientSoundOn(false, kept);
    expect(kept.getItem(AMBIENT_SOUND_KEY)).toBe("0");
    expect(savedAmbientSoundOn(kept)).toBe(false);
    setAmbientSoundOn(true, kept);
    expect(kept.getItem(AMBIENT_SOUND_KEY)).toBeNull();
  });

  it("play at the sound-effects slider, silent until the switches are known or when switched off", () => {
    const switches = { music: true, effects: true, musicVolume: 70, effectsVolume: 50 };
    expect(ambientMasterGain(true, switches)).toBeCloseTo(0.25);
    expect(ambientMasterGain(true, { ...switches, effectsVolume: 0 })).toBe(0);
    expect(ambientMasterGain(false, switches)).toBe(0);
    expect(ambientMasterGain(true, null)).toBe(0);
    // The music's own switch does not silence them (Yard view stops the music).
    expect(ambientMasterGain(true, { ...switches, music: false })).toBeCloseTo(0.25);
  });

  it("do nothing, quietly, where the browser has no Web Audio", () => {
    const sound = new AmbientSound(null);
    expect(() => sound.set(AMBIENT_SET, scene({ rain: 1 }))).not.toThrow();
    expect(sound.current.beds.rain).toBe(1);
    sound.silence();
    expect(sound.current.beds.rain).toBe(0);
    sound.destroy();
  });

  it("fetch and start only the beds that are wanted", async () => {
    const { sound } = player();
    await frame(sound, scene({ rain: 1, breeze: 0.005 }));
    expect(fetched).toEqual([expect.stringMatching(/\/assets\/sounds\/ambient\/shared-asmr\/rain\.(ogg|mp3)$/)]);
    const shot = sound.snapshot();
    expect(shot.beds.rain.playing).toBe(true);
    expect(shot.beds.breeze.playing).toBe(false);
    expect(BED_NAMES.filter((name) => shot.beds[name].playing)).toEqual(["rain"]);
  });

  it("fetch nothing while the switch is off", async () => {
    setAmbientSoundOn(false, store());
    const { sound } = player();
    await frame(sound, scene({ rain: 1 }, { birds: 1 }));
    expect(fetched).toEqual([]);
    setAmbientSoundOn(true, store());
  });

  it("play a bed as stretches that cross-fade to another point, never a fixed cycle", async () => {
    const { context, sound } = player();
    await frame(sound, scene({ rain: 1 }));
    expect(context.sources).toHaveLength(1);
    const first = context.sources[0]!;
    expect(first.loop).toBe(true);
    // Before the shortest stretch is over, nothing moves.
    context.currentTime = STRETCH[0] - 1;
    sound.set(AMBIENT_SET, scene({ rain: 1 }));
    expect(context.sources).toHaveLength(1);
    // After the longest, it has moved: the old voice fades out over the cross-fade, a new one starts elsewhere.
    context.currentTime = STRETCH[1] + 1;
    sound.set(AMBIENT_SET, scene({ rain: 1 }));
    expect(context.sources).toHaveLength(2);
    expect(first.stopped).toBeCloseTo(context.currentTime + CROSSFADE, 0);
    const second = context.sources[1]!;
    expect(second.started![1]).not.toBeCloseTo(first.started![1] + context.currentTime, 1);
    expect(sound.snapshot().log.some((line) => line.endsWith("bed rain move"))).toBe(true);
  });

  it("let a bed's level glide when the weather changes, and stop its voice once long quiet", async () => {
    const { context, sound } = player();
    await frame(sound, scene({ rain: 1 }));
    sound.set(AMBIENT_SET, scene({ rain: 0, drizzle: 1 }));
    await settle();
    sound.set(AMBIENT_SET, scene({ rain: 0, drizzle: 1 }));
    expect(sound.snapshot().beds.rain.playing).toBe(true); // still fading out
    context.currentTime = 25;
    sound.set(AMBIENT_SET, scene({ rain: 0, drizzle: 1 }));
    const shot = sound.snapshot();
    expect(shot.beds.rain.playing).toBe(false);
    expect(shot.beds.drizzle.playing).toBe(true);
  });

  it("play rare calls at random gaps, faded in, never the same call twice running", async () => {
    const { context, sound } = player();
    const day = scene({ breeze: 0.6 }, { birds: 1 });
    await frame(sound, day);
    expect(fetched.some((url) => /birds\.(ogg|mp3)$/.test(url))).toBe(true);
    const played: string[] = [];
    for (let t = 0; t <= 3600; t += 1) {
      context.currentTime = t;
      sound.set(AMBIENT_SET, day);
    }
    for (const line of sound.snapshot().log) if (line.includes("call birds")) played.push(line.split(" ")[3]!);
    const calls = context.sources.filter((source) => source.started?.[2] !== undefined);
    // Summer birds: a call every 20-60 s, so 60-180 in an hour (the log keeps the latest 60 lines).
    expect(calls.length).toBeGreaterThanOrEqual(60);
    expect(calls.length).toBeLessThanOrEqual(180);
    for (let i = 1; i < played.length; i += 1) expect(played[i]).not.toBe(played[i - 1]);
  });

  it("play no calls where none are wanted (rain, night for birds)", async () => {
    const { context, sound } = player();
    const wet = scene({ rain: 1 });
    await frame(sound, wet);
    for (let t = 0; t <= 600; t += 1) {
      context.currentTime = t;
      sound.set(AMBIENT_SET, wet);
    }
    expect(context.sources.filter((source) => source.started?.[2] !== undefined)).toHaveLength(0);
    expect(fetched.some((url) => /birds|owl|frog|insects/.test(url))).toBe(false);
  });
});

describe("loopRegion", () => {
  it("skips a decoder's silent padding at either end", () => {
    const samples = new Float32Array(32000 * 3).fill(0.2);
    samples.fill(0, 0, 1105);
    samples.fill(0, samples.length - 600);
    const [start, end] = loopRegion(samples, 32000);
    expect(start).toBeCloseTo(1105 / 32000, 5);
    expect(end).toBeCloseTo((samples.length - 600) / 32000, 5);
  });

  it("keeps the whole loop when there is no padding", () => {
    expect(loopRegion(new Float32Array(32000 * 2).fill(0.3), 32000)).toEqual([0, 2]);
  });
});
