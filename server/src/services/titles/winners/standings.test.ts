import { describe, expect, test } from "bun:test";

import { TITLES, TITLE_ID_MAX } from "../../../game-data/titles.js";
import { WINNER_TITLES, winnerTitleOfRun } from "../../../game-data/winnerTitles.js";
import type { EventDefinition } from "../../../game-data/events/events.js";
import { dueRuns, LAST_FIGHTS_SECONDS, LAST_THRONE_FIGHTS_SECONDS } from "./settleWinners.js";
import { counterReached, rankStandings, type CounterRow, type Standing } from "./standings.js";

const at = (userid: number, score: number, reachedAt: number, exact = true): Standing => ({ userid, score, reachedAt, exact });
const places = (standings: Standing[]) => rankStandings(standings, 5).map((one) => [one.place, one.userid, one.proven]);

describe("winner titles: places", () => {
  test("the best five win, the sixth does not", () => {
    expect(places([at(6, 10, 1), at(1, 60, 9), at(2, 50, 9), at(3, 40, 9), at(4, 30, 9), at(5, 20, 9)])).toEqual([
      [1, 1, true],
      [2, 2, true],
      [3, 3, true],
      [4, 4, true],
      [5, 5, true],
    ]);
  });

  test("a tie goes to whoever got there first", () => {
    expect(places([at(1, 50, 300), at(2, 50, 100), at(3, 50, 200)])).toEqual([
      [1, 2, true],
      [2, 3, true],
      [3, 1, true],
    ]);
  });

  test("fewer than five players: only those with a score win", () => {
    expect(places([at(1, 3, 1), at(2, 0, 1), at(3, 7, 1)])).toEqual([
      [1, 3, true],
      [2, 1, true],
    ]);
    expect(places([])).toEqual([]);
  });

  test("a tie is proven only when the later player's time is a real one", () => {
    // 2 was there by 200 at the latest, so perhaps before 1.
    expect(places([at(1, 50, 100), at(2, 50, 200, false)])).toEqual([
      [1, 1, false],
      [2, 2, false],
    ]);
    // 1 was there by 100 at the latest, 2 at 200: 1 was first either way.
    expect(places([at(1, 50, 100, false), at(2, 50, 200)])).toEqual([
      [1, 1, true],
      [2, 2, true],
    ]);
    // The same moment: the lower account number, not proven.
    expect(places([at(2, 50, 100), at(1, 50, 100)])).toEqual([
      [1, 1, false],
      [2, 2, false],
    ]);
  });

  test("a tie across fifth and sixth place leaves fifth unproven when it is", () => {
    const four = [at(1, 90, 1), at(2, 80, 1), at(3, 70, 1), at(4, 60, 1)];
    expect(places([...four, at(5, 50, 100), at(6, 50, 200, false)]).at(-1)).toEqual([5, 5, false]);
    expect(places([...four, at(5, 50, 100), at(6, 50, 200)]).at(-1)).toEqual([5, 5, true]);
  });
});

describe("winner titles: when a score was reached", () => {
  const row = (over: Partial<CounterRow> = {}): CounterRow => ({
    userid: 1,
    score: 5,
    counterAt: null,
    updatedAt: 100,
    waveAt: null,
    claims: false,
    claimsLogged: false,
    claimedLast: false,
    otherMoves: false,
    ...over,
  });
  const reached = (over: Partial<CounterRow>) => counterReached(row(over), 1_000);

  test("the recorded moment, then the wave's prize, say it exactly", () => {
    expect(reached({ counterAt: 40, waveAt: 50 })).toEqual({ reachedAt: 40, exact: true });
    expect(reached({ waveAt: 50, otherMoves: true })).toEqual({ reachedAt: 50, exact: true });
  });

  test("otherwise the last change, exact only when it was no claim, lost wave or late change", () => {
    expect(reached({})).toEqual({ reachedAt: 100, exact: true });
    expect(reached({ claims: true, claimsLogged: true })).toEqual({ reachedAt: 100, exact: true });
    expect(reached({ claims: true, claimsLogged: true, claimedLast: true })).toEqual({ reachedAt: 100, exact: false });
    // Claims made before event coins existed left no trace.
    expect(reached({ claims: true })).toEqual({ reachedAt: 100, exact: false });
    expect(reached({ otherMoves: true })).toEqual({ reachedAt: 100, exact: false });
    expect(reached({ updatedAt: 1_000 })).toEqual({ reachedAt: 1_000, exact: false });
  });
});

describe("winner titles: which runs are due", () => {
  const DAY = 86_400;
  const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
  const run = (id: string, startsAt: number, endsAt: number, claimDays?: number): EventDefinition => ({
    id,
    title: id,
    text: "",
    kind: "x",
    startsAt: iso(startsAt),
    endsAt: iso(endsAt),
    ...(claimDays !== undefined && { claimDays }),
  });
  const ids = (events: EventDefinition[], now: number, forced?: ReadonlySet<string>) => dueRuns(events, now, forced).map((one) => one.id);

  test("a running event, and one just over, are not; a day later it is", () => {
    const halloween = [run("halloween-2026", 0, 10 * DAY)];
    expect(ids(halloween, 5 * DAY)).toEqual([]);
    expect(ids(halloween, 10 * DAY)).toEqual([]);
    expect(ids(halloween, 10 * DAY + LAST_FIGHTS_SECONDS - 1)).toEqual([]);
    expect(ids(halloween, 10 * DAY + LAST_FIGHTS_SECONDS)).toEqual(["halloween-2026"]);
  });

  test("Monster Madness waits for its claims to close, Frostmaw only for his last fights", () => {
    const madness = [run("monster-madness-1", 1, 7 * DAY, 7)];
    expect(ids(madness, 14 * DAY - 1)).toEqual([]);
    expect(ids(madness, 14 * DAY)).toEqual(["monster-madness-1"]);
    expect(ids([run("frostmaw-1", 1, DAY)], DAY + LAST_THRONE_FIGHTS_SECONDS)).toEqual(["frostmaw-1"]);
  });

  test("events without a winner title, and runs forced on locally, never are", () => {
    const events = [run("krallen-2026-11", 0, DAY), run("carnage-1", 0, DAY), run("christmas-2026", 0, DAY), run("monster-madness", 0, DAY)];
    expect(ids(events, 100 * DAY)).toEqual(["christmas-2026"]);
    expect(ids(events, 100 * DAY, new Set(["christmas-2026"]))).toEqual([]);
  });

  test("a Frostmaw run is marked once a later one has begun", () => {
    const runs = [run("frostmaw-1", 1, DAY), run("frostmaw-864000", 10 * DAY, 20 * DAY)];
    expect(dueRuns(runs, 5 * DAY)[0]!.superseded).toBe(false);
    expect(dueRuns(runs, 11 * DAY)[0]!.superseded).toBe(true);
  });
});

describe("the winner titles' catalogue", () => {
  test("ids fit the columns and clash with no other title; the words fit a phone", () => {
    const ids = WINNER_TITLES.map((title) => title.id);
    expect(new Set([...ids, ...TITLES.map((title) => title.id)]).size).toBe(ids.length + TITLES.length);
    for (const title of WINNER_TITLES) {
      expect(title.id.length).toBeLessThanOrEqual(TITLE_ID_MAX);
      expect(title.name.length).toBeLessThanOrEqual(18);
      expect(title.how.length).toBeLessThanOrEqual(50);
    }
  });

  test("a run's id names its title and the words under it", () => {
    const of = (id: string) => {
      const won = winnerTitleOfRun(id);
      return won && [won.title.name, won.label];
    };
    expect(of("halloween-2026")).toEqual(["Nightmare", "Halloween 2026"]);
    expect(of("thanksgiving-2027")).toEqual(["Big Gobbler", "Thanksgiving 2027"]);
    expect(of("wmi2-1796428800")).toEqual(["Last Bastion", "Wild Monster Invasion"]);
    expect(of("monster-madness-1796428800")).toEqual(["Madness King", "Monster Madness"]);
    expect(of("brukwar-1796428800")).toEqual(["Warchief", "Brukkarg War"]);
    expect(of("frostmaw-1796428800")).toEqual(["Frostlord", "Frostmaw's Throne"]);
    expect(of("krallen-2026-12")).toBeNull();
  });
});
