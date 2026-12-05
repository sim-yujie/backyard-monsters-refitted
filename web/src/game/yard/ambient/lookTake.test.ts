import { describe, expect, it } from "vitest";
import { lightKind, takeProblems } from "./lookTake";
import { pickTake } from "./activeTake";
import { DEFAULT_TAKE_ID, takeById, YARD_LOOK_TAKES } from "./takes";
import { PLACEHOLDER_TAKE } from "./takes/placeholder";

describe("look takes", () => {
  it.each(YARD_LOOK_TAKES.map((take) => [take.id, take] as const))("take %s has every part in shape", (_id, take) => {
    expect(takeProblems(take)).toEqual([]);
  });

  it("has unique ids and the default is listed", () => {
    const ids = YARD_LOOK_TAKES.map((take) => take.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(takeById(DEFAULT_TAKE_ID)).not.toBeNull();
  });

  it("picks the asked take, else the default", () => {
    expect(pickTake("placeholder").id).toBe("placeholder");
    expect(pickTake("nope").id).toBe(DEFAULT_TAKE_ID);
    expect(pickTake(null).id).toBe(DEFAULT_TAKE_ID);
  });

  it("flags a bad art path and a bad sound path", () => {
    const bad = {
      ...PLACEHOLDER_TAKE,
      rain: { ...PLACEHOLDER_TAKE.rain, streak: "rain.png" },
      sounds: {
        ...PLACEHOLDER_TAKE.sounds,
        beds: { ...PLACEHOLDER_TAKE.sounds.beds, rain: { ogg: "/x.ogg", mp3: "/assets/sounds/ambient/a/rain.mp3", volume: 0.5 } },
      },
    };
    const problems = takeProblems(bad);
    expect(problems.some((line) => line.startsWith("rain.streak"))).toBe(true);
    expect(problems.some((line) => line.startsWith("sounds.beds.rain.ogg"))).toBe(true);
    expect(takeProblems({ ...PLACEHOLDER_TAKE, rain: { ...PLACEHOLDER_TAKE.rain, streak: "https://cdn.example.com" + "/assets/yard-ambient/a/rain@2x.png?v=2" } })).toEqual([]);
  });

  it("sorts buildings into light kinds", () => {
    expect(lightKind(1)).toBe("harvester");
    expect(lightKind(14)).toBe("townHall");
    expect(lightKind(15)).toBe("house");
    expect(lightKind(20)).toBe("tower");
    expect(lightKind(71)).toBe("torch");
    expect(lightKind(17)).toBe("dark");
  });

  it("lights a house but not a wall", () => {
    const building = (type: number) => ({
      type,
      level: 1,
      footprint: [4, 4] as const,
      box: { x: 0, y: 0, width: 80, height: 90 },
      centreX: 40,
      centreY: 80,
      kind: lightKind(type),
    });
    expect(PLACEHOLDER_TAKE.lights.spots(building(15)).length).toBeGreaterThan(0);
    expect(PLACEHOLDER_TAKE.lights.spots(building(17))).toEqual([]);
  });
});
