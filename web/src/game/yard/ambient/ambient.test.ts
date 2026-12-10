import { afterEach, describe, expect, it } from "vitest";
import { daylightAt, localMinutes, SUNRISE, SUNSET } from "./dayClock";
import { yardMinutes } from "./yardChoice";
import { devAmbientOff, devClock, devLookId, devWeather, parseDevClock } from "./devOverrides";
import {
  autoWeather,
  AUTO_SLOT_MINUTES,
  easeMix,
  monthSeason,
  resetWeatherForTests,
  savedWeatherChoice,
  SEASON_MIX,
  setWeatherChoice,
  snowyGround,
  WEATHER_KEY,
  WEATHER_MIX,
  weatherFor,
  type Weather,
  WEATHERS,
} from "./weather";
import {
  ambientAllowed,
  ambientDetail,
  countAt,
  gradeColour,
  grassyGround,
  lifeFor,
  lightsLevel,
  mixColour,
  multiplyColour,
} from "./ambientRules";
import { PLACEHOLDER_TAKE } from "./takes/placeholder";
import { TAKE_A } from "./takes/a";
import { TAKE_B } from "./takes/b";
import { TAKE_D } from "./takes/d";

const memoryStore = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

describe("day clock", () => {
  it("is full day at noon and full night at midnight", () => {
    expect(daylightAt(12 * 60)).toEqual({ night: 0, warmth: 0 });
    expect(daylightAt(0).night).toBe(1);
    expect(daylightAt(0).warmth).toBe(0);
  });

  it("blends smoothly over dusk and dawn, warmest at the sun's time", () => {
    const dusk = [SUNSET - 30, SUNSET - 15, SUNSET, SUNSET + 30, SUNSET + 60].map((m) => daylightAt(m).night);
    expect(dusk[0]).toBe(0);
    for (let index = 1; index < dusk.length; index++) expect(dusk[index]!).toBeGreaterThan(dusk[index - 1]!);
    expect(dusk[4]).toBe(1);
    const dawn = [SUNRISE - 60, SUNRISE - 30, SUNRISE, SUNRISE + 30].map((m) => daylightAt(m).night);
    expect(dawn[0]).toBe(1);
    expect(dawn[3]).toBe(0);
    for (let index = 1; index < dawn.length; index++) expect(dawn[index]!).toBeLessThan(dawn[index - 1]!);
    expect(daylightAt(SUNSET).warmth).toBe(1);
    expect(daylightAt(SUNRISE).warmth).toBe(1);
    expect(daylightAt(SUNSET + 30).warmth).toBeGreaterThan(0);
    expect(daylightAt(SUNSET + 61).warmth).toBe(0);
  });

  it("never jumps by more than a little per minute", () => {
    for (let minute = 0; minute < 1440; minute++) {
      const step = Math.abs(daylightAt(minute + 1).night - daylightAt(minute).night);
      expect(step).toBeLessThan(0.03);
    }
  });

  it("reads the device's local clock, or the dev clock held or sped up", () => {
    expect(localMinutes(new Date(2026, 11, 5, 21, 30, 30))).toBeCloseTo(21 * 60 + 30.5);
    const now = Date.now();
    expect(yardMinutes(now, { minutes: 21 * 60 + 30, speed: 0 })).toBeCloseTo(21 * 60 + 30);
    expect(yardMinutes(now + 60_000, { minutes: 0, speed: 60, from: now })).toBeCloseTo(60);
    expect(yardMinutes(now, null, { choice: "real" }, true)).toBeCloseTo(localMinutes(new Date(now)));
  });
});

describe("dev overrides", () => {
  it("parse HH:MM and HH:MM+speed", () => {
    expect(parseDevClock("21:30")).toEqual({ minutes: 1290, speed: 0 });
    expect(parseDevClock("6:05+60")).toEqual({ minutes: 365, speed: 60 });
    expect(parseDevClock("25:00")).toBeNull();
    expect(parseDevClock("noon")).toBeNull();
    expect(parseDevClock(null)).toBeNull();
  });

  it("are ignored outside a development build", () => {
    const search = "?yardlook=a&yardtime=21:30&yardweather=rain&yardambient=0";
    expect(devLookId(search, false)).toBeNull();
    expect(devClock(search, false)).toBeNull();
    expect(devWeather(search, false)).toBeNull();
    expect(devAmbientOff(search, false)).toBe(false);
    expect(devLookId(search, true)).toBe("a");
    expect(devClock(search, true)).toMatchObject({ minutes: 1290, speed: 0 });
    expect(devWeather(search, true)).toBe("rain");
    expect(devAmbientOff(search, true)).toBe(true);
  });
});

describe("weather pick", () => {
  afterEach(() => resetWeatherForTests());

  it("starts on Auto and keeps a pick in this browser", () => {
    const store = memoryStore();
    expect(savedWeatherChoice(store)).toBe("auto");
    expect(setWeatherChoice("rain", store)).toBe(true);
    expect(store.getItem(WEATHER_KEY)).toBe("rain");
    expect(savedWeatherChoice(store)).toBe("rain");
    setWeatherChoice("auto", store);
    expect(store.getItem(WEATHER_KEY)).toBeNull();
    store.setItem(WEATHER_KEY, "hail");
    expect(savedWeatherChoice(store)).toBe("auto");
  });

  it("survives blocked site data", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(savedWeatherChoice(blocked)).toBe("auto");
    expect(setWeatherChoice("snow", blocked)).toBe(false);
  });
});

describe("Auto weather by season", () => {
  const sample = (month: number): Map<Weather, number> => {
    const seen = new Map<Weather, number>();
    const start = new Date(2026, month, 1).getTime();
    for (let slot = 0; slot < 600; slot++) {
      const weather = autoWeather(new Date(start + slot * AUTO_SLOT_MINUTES * 60_000 + 60_000));
      seen.set(weather, (seen.get(weather) ?? 0) + 1);
    }
    return seen;
  };

  it("snows (and storms) only in the winter months, the storm rarer than the snow", () => {
    for (const month of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const seen = sample(month);
      expect(seen.get("snow") ?? 0).toBe(0);
      expect(seen.get("snowstorm") ?? 0).toBe(0);
    }
    for (const month of [11, 0, 1]) {
      const seen = sample(month);
      expect(seen.get("snow") ?? 0).toBeGreaterThan(80);
      expect(seen.get("snowstorm") ?? 0).toBeGreaterThan(15);
      expect(seen.get("snowstorm") ?? 0).toBeLessThan(seen.get("snow") ?? 0);
    }
    for (const mix of Object.values(SEASON_MIX)) expect(mix.snowstorm).toBeLessThan(Math.max(1, mix.snow));
  });

  it("rolls every kind in its season: Sunny most in summer, Windy and the wet ones spread", () => {
    const year = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(sample);
    for (const weather of WEATHERS) expect(year.some((seen) => (seen.get(weather) ?? 0) > 0)).toBe(true);
    const share = (seen: Map<Weather, number>, weather: Weather): number => (seen.get(weather) ?? 0) / 600;
    expect(share(year[6]!, "sunny")).toBeGreaterThan(share(year[0]!, "sunny"));
    expect(share(year[6]!, "sunny")).toBeGreaterThan(share(year[9]!, "sunny"));
    for (const seen of year) {
      for (const weather of ["windy", "drizzle", "rain"] as const) expect(share(seen, weather)).toBeGreaterThan(0.02);
    }
  });

  it("follows the season's mix roughly and changes now and then", () => {
    const summer = sample(6);
    expect(((summer.get("clear") ?? 0) + (summer.get("sunny") ?? 0)) / 600).toBeGreaterThan(0.5);
    expect((summer.get("rain") ?? 0) / 600).toBeLessThan(0.22);
    expect(monthSeason(11)).toBe("winter");
    expect(monthSeason(4)).toBe("spring");
    expect(monthSeason(7)).toBe("summer");
    expect(monthSeason(9)).toBe("autumn");
    for (const mix of Object.values(SEASON_MIX)) expect(Object.values(mix).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("is the same through one slot and the same on every reload", () => {
    const base = new Date(2026, 3, 10, 9, 0).getTime();
    const slotStart = Math.floor(base / 60_000 / AUTO_SLOT_MINUTES) * AUTO_SLOT_MINUTES * 60_000;
    const first = autoWeather(new Date(slotStart));
    expect(autoWeather(new Date(slotStart + (AUTO_SLOT_MINUTES - 1) * 60_000))).toBe(first);
    expect(autoWeather(new Date(slotStart))).toBe(first);
  });
});

describe("Christmas and frost raids", () => {
  const now = new Date(2026, 6, 1, 12);
  it("snows on Auto at Christmas, and in every frost raid", () => {
    expect(weatherFor({ choice: "auto", now, christmas: true, frost: false })).toBe("snow");
    expect(weatherFor({ choice: "rain", now, christmas: false, frost: true })).toBe("snow");
    expect(weatherFor({ choice: "clear", now, christmas: true, frost: true })).toBe("snow");
  });

  it("keeps a picked falling weather at Christmas", () => {
    expect(weatherFor({ choice: "rain", now, christmas: true, frost: false })).toBe("rain");
    expect(weatherFor({ choice: "clear", now, christmas: true, frost: false })).toBe("clear");
    expect(weatherFor({ choice: "cloudy", now, christmas: true, frost: false })).toBe("cloudy");
  });

  it("follows the pick otherwise, and Auto by the clock", () => {
    expect(weatherFor({ choice: "snow", now, christmas: false, frost: false })).toBe("snow");
    expect(weatherFor({ choice: "auto", now, christmas: false, frost: false })).toBe(autoWeather(now));
  });

  it("keeps the ground snowy at Christmas, in a frost raid and on the Snow ground", () => {
    expect(snowyGround(true, false, false)).toBe(true);
    expect(snowyGround(false, true, false)).toBe(true);
    expect(snowyGround(false, false, true)).toBe(true);
    expect(snowyGround(false, false, false)).toBe(false);
  });

  it("puts no tufts, butterflies, fireflies, leaves or puddles on snowy ground", () => {
    const day = { night: 0, warmth: 0 };
    const life = lifeFor(day, WEATHER_MIX.rain, true, true);
    expect(life.tufts).toBe(0);
    expect(life.butterflies).toBe(0);
    expect(life.fireflies).toBe(0);
    expect(life.leaves).toBe(0);
    expect(life.puddles).toBe(false);
    const night = lifeFor({ night: 1, warmth: 0 }, WEATHER_MIX.clear, true, true);
    expect(night.fireflies).toBe(0);
  });

  it("brings butterflies by fine day, fireflies by fine night, none in rain", () => {
    expect(lifeFor({ night: 0, warmth: 0 }, WEATHER_MIX.clear, false, true).butterflies).toBeGreaterThan(0.5);
    expect(lifeFor({ night: 1, warmth: 0 }, WEATHER_MIX.clear, false, true).butterflies).toBe(0);
    expect(lifeFor({ night: 1, warmth: 0 }, WEATHER_MIX.clear, false, true).fireflies).toBe(1);
    expect(lifeFor({ night: 1, warmth: 0 }, WEATHER_MIX.rain, false, true).fireflies).toBe(0);
    expect(lifeFor({ night: 0, warmth: 0 }, WEATHER_MIX.rain, false, true).butterflies).toBe(0);
    // Tufts only on a grassy ground.
    expect(lifeFor({ night: 0, warmth: 0 }, WEATHER_MIX.clear, false, false).tufts).toBe(0);
    expect(grassyGround("meadow")).toBe(true);
    expect(grassyGround("desert")).toBe(false);
  });

  it("casts cloud shadows as overcast as each weather is, except the Snowstorm: none (owner, 10 Dec 2026)", () => {
    for (const weather of WEATHERS) {
      const mix = WEATHER_MIX[weather];
      expect(mix.shade, weather).toBe(weather === "snowstorm" ? 0 : mix.cloud);
    }
    // Still fully overcast: the storm's grade stays dark.
    expect(WEATHER_MIX.snowstorm.cloud).toBe(1);
  });

  it("eases from one weather to the next instead of cutting", () => {
    const half = easeMix(WEATHER_MIX.clear, WEATHER_MIX.rain, 1);
    expect(half.rain).toBeGreaterThan(0);
    expect(half.rain).toBeLessThan(0.2);
    let mix = WEATHER_MIX.clear;
    for (let second = 0; second < 120; second++) mix = easeMix(mix, WEATHER_MIX.rain, 1);
    expect(mix).toEqual(WEATHER_MIX.rain);
  });
});

describe("where the yard lives, and how much", () => {
  it("lives only on the player's own Modern main yard", () => {
    expect(ambientAllowed({ classic: false, kind: "main", own: true })).toBe(true);
    expect(ambientAllowed({ classic: true, kind: "main", own: true })).toBe(false);
    expect(ambientAllowed({ classic: false, kind: "inferno", own: true })).toBe(false);
    expect(ambientAllowed({ classic: false, kind: "outpost", own: true })).toBe(false);
    expect(ambientAllowed({ classic: false, kind: "main", own: false })).toBe(false);
  });

  it("is full on High, half on Medium, still on Low and with less motion", () => {
    expect(ambientDetail("high", false, false)).toBe("full");
    expect(ambientDetail("medium", false, false)).toBe("half");
    expect(ambientDetail("low", false, false)).toBe("still");
    expect(ambientDetail("high", true, false)).toBe("still");
    expect(ambientDetail("high", false, true)).toBe("still");
    expect(countAt(26, "full")).toBe(26);
    expect(countAt(26, "half")).toBe(13);
    expect(countAt(26, "still")).toBe(0);
  });

  it("grades the yard: white at clear noon, blue at night, warm at sunset, grey in rain", () => {
    const grade = PLACEHOLDER_TAKE.grade;
    expect(gradeColour(grade, { night: 0, warmth: 0 }, WEATHER_MIX.clear)).toBe(0xffffff);
    const night = gradeColour(grade, { night: 1, warmth: 0 }, WEATHER_MIX.clear);
    expect(night & 0xff).toBeGreaterThan((night >> 16) & 0xff);
    const dusk = gradeColour(grade, { night: 0.2, warmth: 1 }, WEATHER_MIX.clear);
    expect((dusk >> 16) & 0xff).toBeGreaterThan(dusk & 0xff);
    const rain = gradeColour(grade, { night: 0, warmth: 0 }, WEATHER_MIX.rain);
    expect(rain).not.toBe(0xffffff);
    expect(mixColour(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(multiplyColour(0xffffff, 0x123456)).toBe(0x123456);
  });

  it("keeps a rainy day a day in every look; Bluebell's no darker than Buttercup's (owner, 9 Dec 2026)", () => {
    const light = (colour: number): number =>
      (0.2126 * ((colour >> 16) & 0xff) + 0.7152 * ((colour >> 8) & 0xff) + 0.0722 * (colour & 0xff)) / 255;
    const dayRain = (take: { grade: Parameters<typeof gradeColour>[0] }): number =>
      light(gradeColour(take.grade, { night: 0, warmth: 0 }, WEATHER_MIX.rain));
    for (const take of [PLACEHOLDER_TAKE, TAKE_A, TAKE_B, TAKE_D]) expect(dayRain(take)).toBeGreaterThan(0.58);
    expect(dayRain(TAKE_B)).toBeGreaterThanOrEqual(dayRain(TAKE_A));
  });

  it("lights the windows from dusk, and dimly on a rainy day", () => {
    expect(lightsLevel({ night: 0, warmth: 0 }, WEATHER_MIX.clear)).toBe(0);
    expect(lightsLevel({ night: 1, warmth: 0 }, WEATHER_MIX.clear)).toBe(1);
    expect(lightsLevel({ night: 0, warmth: 0 }, WEATHER_MIX.rain)).toBeGreaterThan(0);
  });
});
