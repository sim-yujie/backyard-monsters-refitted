import { describe, expect, it } from "vitest";
import { CATALOGUE, NOW, busySchedule } from "./eventsFixture";
import {
  bigNumber,
  defaultNewStart,
  draftFromRun,
  draftToChange,
  fmt,
  isoDay,
  lengthWords,
  madnessLine,
  players,
  withDay,
  withTime,
} from "./eventsModel";

describe("Singapore time", () => {
  it("reads unix seconds as Singapore wall-clock time, whatever the browser's zone", () => {
    // Mon 30 Nov 2026, 12:00 UTC = 20:00 Singapore.
    expect(fmt.when(NOW, NOW)).toBe("Mon 30 Nov, 20:00");
    expect(fmt.whenY(NOW)).toBe("Mon 30 Nov 2026, 20:00");
    // 00:00 UTC is 08:00 Singapore, when the game's day turns.
    expect(fmt.when(1796083200, NOW)).toBe("Tue 1 Dec, 08:00");
    expect(fmt.inDays(1796083200, NOW)).toBe("tomorrow");
    // The year only when it is not this year.
    expect(fmt.day(1798761600, NOW)).toBe("Fri 1 Jan 2027");
    expect(fmt.left(1796385600, NOW)).toBe("4 days");
  });

  it("moves a start to another date or time, keeping the rest", () => {
    expect(isoDay(NOW)).toBe("2026-11-30");
    expect(fmt.when(withDay(NOW, "2026-12-07")!, NOW)).toBe("Mon 7 Dec, 20:00");
    expect(fmt.when(withTime(NOW, "08:30")!, NOW)).toBe("Mon 30 Nov, 08:30");
    // A new run starts at 08:00 on the first day at least an hour away.
    expect(fmt.when(defaultNewStart(NOW, 3600), NOW)).toBe("Tue 1 Dec, 08:00");
  });
});

describe("numbers for 40,000 daily players", () => {
  it("stay short", () => {
    expect(players(97)).toBe("97");
    expect(players(1284)).toBe("1,284");
    expect(players(18_420)).toBe("18.4k");
    expect(players(40_000)).toBe("40k");
    expect(bigNumber(61_200_000)).toBe("61.2M");
    expect(bigNumber(100_000_000)).toBe("100M");
    expect(bigNumber(2_950_000_000)).toBe("2.95B");
    expect(lengthWords(48, true)).toBe("48 hours");
    expect(lengthWords(384)).toBe("16 days");
    expect(lengthWords(388)).toBe("16 days 4 hours");
  });

  it("words Monster Madness as each player's own goal", () => {
    expect(madnessLine({ goal: 100_000_000, reached: 12, best: 61_200_000 })).toBe("12 players reached 100M · best 61.2M");
    expect(madnessLine({ goal: 100_000_000, reached: 1, best: 140_000_000 })).toBe("1 player reached 100M · best 140M");
  });
});

describe("the edit sheet's change", () => {
  it("sends only what the owner changed, raw numbers, never the series' usual length", () => {
    const run = busySchedule().upcoming.find((r) => r.ref === "krallen.1")!;
    const krallen = CATALOGUE.find((e) => e.event === "krallen")!;
    const draft = draftFromRun({ ...run, hours: 384 }, krallen);
    expect(draftToChange(draft)).toEqual({ action: "edit", ref: "krallen.1", scope: "this" });
    draft.numbers["goals"] = [60_000_000, 90_000_000, 150_000_000, 250_000_000, 320_000_000];
    expect(draftToChange(draft)).toEqual({
      action: "edit",
      ref: "krallen.1",
      scope: "this",
      numbers: { goals: [60_000_000, 90_000_000, 150_000_000, 250_000_000, 320_000_000] },
    });
    // A repeat change is always "this run and all later runs".
    draft.repeat = "once";
    expect(draftToChange(draft)).toMatchObject({ scope: "later", repeat: "once" });
  });
});
