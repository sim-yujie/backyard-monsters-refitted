import { describe, expect, it } from "vitest";
import { AMBIENT_SOUND_KEY, AmbientSound, ambientMasterGain, savedAmbientSoundOn, setAmbientSoundOn } from "./ambientSound";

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
    const player = new AmbientSound(null);
    const loop = { ogg: "/a.ogg", mp3: "/a.mp3", volume: 0.5 };
    expect(() => player.set({ rain: loop, wind: loop, night: loop }, { rain: 1, wind: 1, night: 1 })).not.toThrow();
    expect(player.current.rain).toBe(1);
    player.silence();
    expect(player.current.rain).toBe(0);
    player.destroy();
  });
});
