import { describe, expect, test } from "bun:test";
import { DAY, HOUR, dominionEndsAt } from "./rules.js";
import { dominionSampleTimes, rankDominionFinale } from "./scoring.js";

const START = Date.UTC(2027, 1, 1, 12) / 1_000;
const END = dominionEndsAt(START);
const HOURS = dominionSampleTimes(START);

const scores = (alias: string, value: number, times = HOURS) => ({
  alias,
  samples: times.map((at) => ({ at, empirePoints: value })),
});

describe("Monster Dominion finale", () => {
  test("there are 72 hourly closing samples including the event close", () => {
    expect(HOURS).toHaveLength(72);
    expect(HOURS[0]).toBe(END - 3 * DAY + HOUR);
    expect(HOURS[71]).toBe(END);
    for (let hour = 1; hour < HOURS.length; hour++) expect(HOURS[hour]! - HOURS[hour - 1]!).toBe(HOUR);
  });

  test("a last-hour outpost loss counts for one reading out of 72", () => {
    const leader = scores("Yard 02", 11_000_000_000);
    leader.samples[71]!.empirePoints -= 3_000_000_000;
    const challenger = scores("Yard 01", 10_000_000_000);
    challenger.samples[71]!.empirePoints += 3_000_000_000;
    const board = rankDominionFinale(START, END, [leader, challenger], leader.alias);

    expect(board?.readings).toBe(72);
    expect(board?.rows[0]).toEqual({
      rank: 1, alias: "Yard 02", you: true, averageEmpirePoints: 11_000_000_000 - 3_000_000_000 / 72,
    });
    expect(board?.rows[1]?.alias).toBe("Yard 01");
  });

  test("a live board uses completed hours only, and hides a board still waiting for data", () => {
    const [first, second] = HOURS;
    expect(rankDominionFinale(START, first! - 1, [], "Yard 01")).toEqual({ readings: 0, rows: [] });
    expect(rankDominionFinale(START, first!, [scores("Yard 01", 42, [first!])], "Yard 01")).toEqual({
      readings: 1, rows: [{ rank: 1, alias: "Yard 01", you: true, averageEmpirePoints: 42 }],
    });
    expect(rankDominionFinale(START, second!, [scores("Yard 01", 42, [first!])], "Yard 01")).toBeNull();
    expect(rankDominionFinale(START, second!, [scores("Yard 01", 42, [first!, first!])], "Yard 01")).toBeNull();
    expect(rankDominionFinale(START, first!, [scores("Yard 01", 42)], "Yard 01")).toBeNull();
    expect(rankDominionFinale(START, END, [scores("Yard 01", -1)], "Yard 01")).toBeNull();
  });

  test("ties share rank and the board publishes only the participant aliases and scores", () => {
    const a = { ...scores("Yard 01", 999), userid: 313, username: "personal" };
    const b = scores("Yard 02", 999);
    const c = scores("Yard 03", 995);
    expect(rankDominionFinale(START, END, [c, b, a], b.alias)).toEqual({
      readings: 72,
      rows: [
        { rank: 1, alias: "Yard 01", you: false, averageEmpirePoints: 999 },
        { rank: 1, alias: "Yard 02", you: true, averageEmpirePoints: 999 },
        { rank: 3, alias: "Yard 03", you: false, averageEmpirePoints: 995 },
      ],
    });
    expect(rankDominionFinale(START, END, [c, b, a], "Yard 04")).toBeNull();
  });

  test("whole-point rankings stay exact even when the displayed averages round to the same number", () => {
    const lower = scores("Yard 01", Number.MAX_SAFE_INTEGER - 1);
    const higher = scores("Yard 02", Number.MAX_SAFE_INTEGER - 1);
    higher.samples[71]!.empirePoints += 1;
    const board = rankDominionFinale(START, END, [lower, higher], lower.alias);
    expect(board?.rows.map(({ rank, alias }) => [rank, alias])).toEqual([[1, "Yard 02"], [2, "Yard 01"]]);
  });
});
