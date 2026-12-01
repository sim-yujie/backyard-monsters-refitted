import { describe, expect, test } from "bun:test";

import {
  EVEN_RUN_GAPS,
  EvenRunTracker,
  bigClimbs,
  biggestGains,
  deviceKind,
  evenTimingFlags,
  heaviestAccounts,
  helpGroups,
  hourBit,
  hourRanges,
  hoursIn,
  isEven,
  isFeedingGroup,
  isScriptAgent,
  lockstepPairs,
  longHoursFlags,
  longestGapHours,
  networkOf,
  newInTop,
  noHousekeepingFlags,
  requestKind,
  scriptedAgentFlags,
  sharedGroups,
  pathWords,
  shortPath,
  signedOutLoops,
  togetherCount,
  type BoardPoint,
  type EvenRun,
  type LinkRow,
  type PlayDay,
} from "./detectors.js";

/** A seeded random number generator, so the "human" timings are the same on every run. */
const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
  return seed / 2 ** 31;
};

const mask = (...hours: number[]): number => hours.reduce((m, h) => m | hourBit(h), 0);
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const day = (userid: number, over: Partial<PlayDay> = {}): PlayDay => ({
  userid,
  requests: 1_000,
  actions: 200,
  work: 300,
  housekeeping: 60,
  scripted: 0,
  busyMs: 20_000,
  reqHours: mask(...range(8, 16)),
  actHours: mask(...range(8, 15)),
  evenRuns: 0,
  evenBest: null,
  ...over,
});

/** Feeds a tracker actions at the given gaps and returns the longest run it reported. */
const longestRun = (gapsMs: readonly number[], route = "POST /api/:apiVersion/bm/yard/bank"): EvenRun | null => {
  const tracker = new EvenRunTracker();
  let at = Date.UTC(2026, 10, 30, 11, 18);
  let best: EvenRun | null = null;
  tracker.observe(1, at, route);
  for (const gap of gapsMs) {
    at += gap;
    const seen = tracker.observe(1, at, route);
    if (seen && (!best || seen.run.gaps >= best.gaps)) best = seen.run;
  }
  return best;
};

describe("even timing (section 1)", () => {
  test("an autoclicker on the collect button, ~10 s apart (ZxCristian, 30 Nov), is flagged", () => {
    const random = seeded(7);
    // About 35 collects, gaps 9.2-10.7 s.
    const gaps = Array.from({ length: 35 }, () => 9_200 + random() * 1_500);
    const run = longestRun(gaps);
    expect(run).not.toBeNull();
    expect(run!.gaps).toBeGreaterThanOrEqual(EVEN_RUN_GAPS);
    expect(run!.meanMs).toBeGreaterThan(9_200);
    expect(run!.meanMs).toBeLessThan(10_700);
    expect(run!.spread).toBeLessThanOrEqual(0.1);
    const flags = evenTimingFlags([day(3159, { evenRuns: 1, evenBest: run })]);
    expect(flags).toHaveLength(1);
    expect(flags[0]!.why).toContain("s apart");
    expect(flags[0]!.why).toContain("last: banking");
  });

  test("normal uneven human play (gaps 0.9-3.1 s mixed with longer pauses) is not", () => {
    const random = seeded(11);
    const gaps = Array.from({ length: 400 }, () => (random() < 0.85 ? 900 + random() * 2_200 : 4_000 + random() * 60_000));
    expect(longestRun(gaps)).toBeNull();
  });

  test("fast even taps under the 2 s floor are not a run (a hand going down a row of buildings)", () => {
    expect(longestRun(Array.from({ length: 60 }, () => 1_000))).toBeNull();
  });

  test("19 even gaps are not enough; 20 are", () => {
    expect(longestRun(Array.from({ length: 19 }, () => 5_000))).toBeNull();
    expect(longestRun(Array.from({ length: 20 }, () => 5_000))?.gaps).toBe(20);
  });

  test("one long pause ends the run, and the run's length counts every even gap", () => {
    const run = longestRun([...Array.from({ length: 30 }, () => 6_000), 120_000, ...Array.from({ length: 5 }, () => 6_000)]);
    expect(run!.gaps).toBe(30);
    expect(run!.endAt - run!.startAt).toBe(30 * 6_000);
  });

  test("a script steady all day keeps one run in constant memory", () => {
    const run = longestRun(Array.from({ length: 200_000 }, (_, i) => 10_000 + (i % 5) * 100));
    expect(run!.gaps).toBe(200_000);
    expect(run!.meanMs).toBe(10_200);
    expect(run!.spread).toBeCloseTo(200 / 10_200, 6);
  });

  test("isEven wants every gap within 10% of the mean", () => {
    expect(isEven([10_000, 10_900, 9_100])).toBe(true);
    expect(isEven([10_000, 12_000, 8_000])).toBe(false);
  });

  test("the tracker forgets idle accounts", () => {
    const tracker = new EvenRunTracker();
    tracker.observe(1, 1_000, "r");
    tracker.observe(2, 50_000, "r");
    tracker.sweep(10_000);
    expect(tracker.size).toBe(1);
  });
});

describe("script tests (section 1)", () => {
  test("many work calls with no housekeeping polls is a script; a browser's mix is not", () => {
    const flags = noHousekeepingFlags([
      day(1, { requests: 5_000, work: 4_000, housekeeping: 10 }),
      day(2, { requests: 5_000, work: 4_000, housekeeping: 400 }),
      day(3, { requests: 1_500, work: 1_500, housekeeping: 0 }),
    ]);
    expect(flags.map((f) => f.userid)).toEqual([1]);
    expect(flags[0]!.why).toContain("4,000");
  });

  test("a signed-in account on a non-browser agent is flagged", () => {
    expect(scriptedAgentFlags([day(1, { scripted: 500 }), day(2, { scripted: 3 })]).map((f) => f.userid)).toEqual([1]);
  });

  test("agents: node, curl, headless and none are scripts; phones, tablets and PCs are told apart", () => {
    expect(isScriptAgent("node")).toBe(true);
    expect(isScriptAgent("curl/8.5.0")).toBe(true);
    expect(isScriptAgent("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0")).toBe(true);
    expect(isScriptAgent("")).toBe(true);
    expect(deviceKind("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("phone");
    expect(deviceKind("Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit Chrome/120 Mobile Safari")).toBe("phone");
    expect(deviceKind("Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit Chrome/120 Safari")).toBe("tablet");
    expect(deviceKind("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceKind("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Edg/120")).toBe("pc");
  });

  test("request kinds follow the hand-run scan's WORK and HK lists", () => {
    expect(requestKind("/api/v1.0.0/bm/yard/state")).toBe("work");
    expect(requestKind("/api/v1.0.0/player/mailstatus")).toBe("housekeeping");
    expect(requestKind("/api/v1.0.0/worldmapv2/getarea")).toBe("other");
    expect(shortPath("/api/v1.0.0/bm/yard/quests/state")).toBe("/bm/yard/quests/state");
    expect(shortPath("/api/v1.0.0/bugreports/12/image")).toBe("/bugreports/:n/image");
    // In the tab, paths read as words.
    expect(pathWords("POST /api/:apiVersion/bm/yard/bank")).toBe("banking");
    expect(pathWords("/bm/yard/quests/state")).toBe("quest checks");
    expect(pathWords("POST /api/:apiVersion/bm/yard/build")).toBe("yard build");
  });
});

describe("long hours (section 2)", () => {
  test("hour masks: counts, longest gap and ranges", () => {
    const m = mask(...range(0, 5), 7, ...range(9, 23));
    expect(hoursIn(m)).toBe(22);
    expect(longestGapHours(m)).toBe(1);
    expect(hourRanges(m)).toBe("00-05, 07, 09-23");
    expect(longestGapHours(mask(...range(0, 4)), 8)).toBe(3);
  });

  test("actions in 20 hours with no long break is long play with no break; 19 hours with a 5 h sleep is long play", () => {
    const { long } = longHoursFlags([
      day(1, { actHours: mask(...range(0, 19)), reqHours: mask(...range(0, 19)) }),
      day(2, { actHours: mask(...range(0, 8), ...range(14, 23)), reqHours: mask(...range(0, 23)) }),
      day(3),
    ]);
    expect(long.map((f) => [f.userid, f.check])).toEqual([
      [1, "long"],
      [2, "long"],
    ]);
    const nobreak = longHoursFlags([day(4, { actHours: mask(...range(0, 21), 23), reqHours: mask(...range(0, 23)) })]).long;
    expect(nobreak[0]!.check).toBe("nobreak");
  });

  test("a tab open all day with a few hours of play is a tab left open, not long play", () => {
    const { long, tabOpen } = longHoursFlags([day(1, { reqHours: mask(...range(0, 23)), actHours: mask(8, 9, 20, 21) })]);
    expect(long).toHaveLength(0);
    expect(tabOpen.map((f) => f.userid)).toEqual([1]);
    expect(tabOpen[0]!.why).toContain("open in 24 hours");
  });

  test("a part day (Scan now) is judged on the hours so far, and not at all before 6 hours", () => {
    const busy = day(1, { actHours: mask(...range(0, 9)), reqHours: mask(...range(0, 9)) });
    expect(longHoursFlags([busy], 10).long[0]!.why).toContain("of 10 so far");
    expect(longHoursFlags([busy], 5).long).toHaveLength(0);
  });
});

describe("shared networks and devices (section 3)", () => {
  const link = (userid: number, net: string, dev: string, secs: number[], device = "pc"): LinkRow => ({
    userid,
    net,
    dev,
    device,
    logins: secs.length,
    loginSecs: secs,
  });

  test("two accounts on one device are a group; three on one network are a group; two on one network are not", () => {
    const groups = sharedGroups([
      link(1, "netA", "devA", [100]),
      link(2, "netA", "devA", [200]),
      link(3, "netB", "devB", [100]),
      link(4, "netB", "devC", [100]),
      link(5, "netB", "devD", [100], "phone"),
      link(6, "netC", "devE", [100]),
      link(7, "netC", "devF", [100]),
    ]);
    expect(groups.map((g) => [g.kind, g.userids])).toEqual([
      ["network", [3, 4, 5]],
      ["device", [1, 2]],
    ]);
  });

  test("accounts signing in within seconds of each other most times are a lockstep pair; turn-taking is not", () => {
    // JcmElq + Nise: within 5 s of each other 10 of 11 times.
    const a = range(0, 10).map((i) => 3_600 + i * 4_000);
    const b = a.map((t, i) => (i === 10 ? t + 1_500 : t + 5));
    // Tako112 + kenkenpogiii-style turn-taking: an hour apart.
    const c = range(0, 10).map((i) => 3_600 + i * 4_000 + 1_800);
    const pairs = lockstepPairs([link(1, "net", "dev", a), link(2, "net", "dev", b), link(3, "net", "dev2", c)]);
    expect(pairs.map((p) => [p.a, p.b, p.together, p.of, p.sameDevice])).toEqual([[1, 2, 10, 11, true]]);
  });

  test("togetherCount counts each of mine with one of theirs inside the window", () => {
    expect(togetherCount([10, 100, 1_000], [5, 140, 1_020])).toBe(2);
  });
});

describe("help-feeding groups (section 3)", () => {
  test("a ring of new accounts giving nearly all their helps to each other is found", () => {
    const ring = [3394, 3400, 3401, 3402, 3403];
    const edges = ring.flatMap((helper) =>
      ring.filter((owner) => owner !== helper).map((owner) => ({ helper, owner, helps: 2 })),
    );
    // Outsiders: a normal player helping widely, and one ring member helping an outsider once.
    edges.push({ helper: 10, owner: 3394, helps: 1 }, { helper: 10, owner: 11, helps: 1 }, { helper: 10, owner: 12, helps: 1 });
    edges.push({ helper: 3394, owner: 12, helps: 1 });
    const groups = helpGroups(edges);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.userids).toEqual(ring);
    expect(groups[0]!.given).toBe(41);
    expect(groups[0]!.inside).toBe(40);
  });

  test("a chain of 30 accounts each helping the next is not a group (friends of friends)", () => {
    const edges = range(1, 29).map((i) => ({ helper: 100 + i, owner: 101 + i, helps: 4 }));
    edges.push(...range(1, 29).map((i) => ({ helper: 101 + i, owner: 100 + i, helps: 4 })));
    expect(helpGroups(edges)).toHaveLength(0);
  });

  test("two circles of old friends joined by one bridge are closed, but not feeding", () => {
    const circle = (ids: number[]) =>
      ids.flatMap((helper) => ids.filter((owner) => owner !== helper).map((owner) => ({ helper, owner, helps: 3 })));
    const a = [1, 2, 3, 4, 5];
    const b = [6, 7, 8, 9, 10];
    const groups = helpGroups([...circle(a), ...circle(b), { helper: 5, owner: 6, helps: 6 }]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.userids).toHaveLength(10);
    // No new accounts and no shared network: listed nowhere.
    expect(isFeedingGroup(10, 0, 0)).toBe(false);
    // Half new, or two on one network: feeding.
    expect(isFeedingGroup(4, 2, 0)).toBe(true);
    expect(isFeedingGroup(6, 0, 2)).toBe(true);
  });

  test("friends who help widely are not a group", () => {
    const edges = range(1, 6).flatMap((helper) => range(20, 30).map((owner) => ({ helper, owner, helps: 1 })));
    expect(helpGroups(edges)).toHaveLength(0);
  });
});

describe("empire growth (section 4)", () => {
  const before: BoardPoint[] = [
    { userid: 1, points: 10_000, rank: 1, outposts: 10 },
    { userid: 2, points: 5_000, rank: 2, outposts: 3 },
    { userid: 3, points: 100, rank: 80, outposts: 0 },
  ];
  const now: BoardPoint[] = [
    { userid: 3, points: 20_000, rank: 1, outposts: 40 },
    { userid: 1, points: 10_500, rank: 2, outposts: 10 },
    { userid: 2, points: 5_000, rank: 3, outposts: 3 },
    { userid: 4, points: 900, rank: 4, outposts: 0 },
  ];

  test("biggest gains first, new accounts counted from 0", () => {
    expect(biggestGains(now, before, (userid) => userid === 4).map((m) => [m.userid, m.gain])).toEqual([
      [3, 19_900],
      [4, 900],
      [1, 500],
    ]);
  });

  test("an older account missing from the earlier board (back from a break) is not a gain", () => {
    expect(biggestGains(now, before).map((m) => m.userid)).toEqual([3, 1]);
  });

  test("a climb of 20+ places into the top 50 is listed", () => {
    expect(bigClimbs(now, before).map((m) => [m.userid, m.rankBefore, m.rank])).toEqual([[3, 80, 1]]);
  });

  test("new accounts in the top 100", () => {
    expect(newInTop(now, (userid) => userid === 4).map((row) => row.userid)).toEqual([4]);
  });
});

describe("server load (section 5)", () => {
  test("a signed-out tab looping 100k requests a day is found; a normal visitor is not", () => {
    const loops = signedOutLoops(
      [
        { client: "c1", net: "n1", device: "pc", requests: 100_611, unauth: 98_920, hours: mask(...range(0, 13)), peakHour: 7_200, topPath: "/bm/yard/quests/state" },
        { client: "c2", net: "n2", device: "phone", requests: 600, unauth: 2, hours: mask(9), peakHour: 600, topPath: "/bm/yard/state" },
        { client: "c3", net: "n3", device: "pc", requests: 1_400, unauth: 1_300, hours: mask(1, 2), peakHour: 900, topPath: "/bm/yard/quests/state" },
      ],
      1_000_000,
    );
    expect(loops.map((l) => [l.client, l.kind])).toEqual([
      ["c1", "loop"],
      ["c3", "storm"],
    ]);
    expect(loops[0]!.why).toContain("100,611 requests signed out");
    expect(loops[0]!.why).toContain("00-13");
  });

  test("the heaviest accounts are listed with their share, flagged past 40,000", () => {
    const heavy = heaviestAccounts([day(1, { requests: 45_000 }), day(2, { requests: 3_000 })], 100_000);
    expect(heavy.map((h) => [h.userid, h.flagged])).toEqual([
      [1, true],
      [2, false],
    ]);
    expect(heavy[0]!.why).toContain("45.0%");
  });
});

describe("networks", () => {
  test("an IPv4 address is its own network; IPv6 goes by its /64", () => {
    expect(networkOf("203.0.113.9")).toBe("203.0.113.9");
    expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(networkOf("2001:db8:85a3:0042:1000:8a2e:0370:7334")).toBe("2001:db8:85a3:42::/64");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf(undefined)).toBe("-");
  });
});
