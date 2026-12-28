import { describe, expect, test } from "bun:test";

import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import {
  NO_FROST_CHAIN,
  chainClosing,
  chainDone,
  chainGapSeconds,
  chainInRun,
  chainStepThreat,
  frostChainDueCheck,
  frostChainPausesWildRaids,
  isRaidStep,
  nextStepAt,
  type FrostChainFacts,
  type FrostChainRecord,
} from "./frostChain.js";
import { RAID_THREAT_MAX } from "../../config/RaidThreatConfig.js";
import { landRaid, type RaidLandingSave } from "./raidLanding.js";
import type { RaidFightOutcome } from "./raidFight.js";

/**
 * Frostmaw's Christmas chain (owner's grilling, 8 Dec 2026): the due rule one
 * gate at a time, the order of the steps, the threat of each raid step, the
 * stop at the run's end, the pause on wild raids, and the reveal at step 5.
 */

const HOUR = 3600;
const START = 1_797_609_600;
const RUN: FrostWindow = { startsAt: START, endsAt: START + 14 * 24 * HOUR, chance: 50, gapHours: 23, ringDays: [5, 6, 7, 8, 9], lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000], helperShiny: 5, helpsPerDay: 5, helperMinDamage: 20 };
const NOW = START + 2 * HOUR;
/** Empire points for level 30 (`experiencePoints.ts`) and for level 29, one point short. */
const LEVEL_30 = "33749097";
const LEVEL_29 = "33749096";

const yard = (): BuildingDataMap => ({
  "1": { id: 1, t: 14, l: 3, x: 0, y: 0 } as BuildingData,
  "2": { id: 2, t: 6, l: 1, x: 100, y: 0 } as BuildingData,
});

const chainAt = (step: number, lastAt: number | null): FrostChainRecord => ({
  ...NO_FROST_CHAIN,
  runStart: START,
  step,
  lastAt,
});

const facts = (extra: Partial<FrostChainFacts> = {}, save: Partial<FrostChainFacts["save"]> = {}): FrostChainFacts => ({
  window: RUN,
  save: { type: "main", mapversion: 2, buildingdata: yard(), buildinghealthdata: {}, tutorialstage: 205, points: LEVEL_30, basevalue: "0", ...save },
  chain: chainInRun(NO_FROST_CHAIN, RUN),
  now: NOW,
  screen: "yard",
  underAttack: false,
  raidOpen: false,
  skipTutorial: false,
  ...extra,
});

describe("the chain's due rule", () => {
  test("step 1 is due on the first yard load of the run, with no wait", () => {
    expect(frostChainDueCheck(facts())).toBeNull();
  });

  test("off: no run, before it, and from its end on (players mid-chain simply stop)", () => {
    expect(frostChainDueCheck(facts({ window: null }))).toBe("off");
    expect(frostChainDueCheck(facts({ now: START - 1 }))).toBe("off");
    expect(frostChainDueCheck(facts({ now: RUN.endsAt }))).toBe("off");
    expect(frostChainDueCheck(facts({ now: RUN.endsAt, chain: chainAt(3, START) }))).toBe("off");
  });

  test("closing: in the run's last four days no step plays, begun or not, and wild raids come again", () => {
    const last = RUN.endsAt - 4 * 24 * HOUR;
    const main = { type: "main", mapversion: 2, points: LEVEL_30, tutorialstage: 205 } as never;
    for (const step of [0, 1, 2, 3, 4]) {
      const chain = chainAt(step, step ? START : null);
      expect(frostChainDueCheck(facts({ now: last - 1, chain }))).toBeNull();
      expect(frostChainDueCheck(facts({ now: last, chain }))).toBe("closing");
      expect(frostChainPausesWildRaids(RUN, main, chain, last - 1)).toBe(true);
      expect(frostChainPausesWildRaids(RUN, main, chain, last)).toBe(false);
    }
    expect(chainClosing(RUN, last - 1)).toBe(false);
    // A finished chain is only done: its rift stays open.
    expect(frostChainDueCheck(facts({ now: last, chain: chainAt(5, START) }))).toBe("done");
  });

  test("notMainYard and mapRoom: the main yard on Map Room 1 or 2 only", () => {
    expect(frostChainDueCheck(facts({}, { type: "outpost" }))).toBe("notMainYard");
    expect(frostChainDueCheck(facts({}, { mapversion: 3 }))).toBe("mapRoom");
    expect(frostChainDueCheck(facts({}, { mapversion: 1 }))).toBeNull();
  });

  test("tutorial: every player once the guided start is over, at any yard level", () => {
    expect(frostChainDueCheck(facts({}, { tutorialstage: 100 }))).toBe("tutorial");
    // Bob's guided start holds the chain even where the dev config skips Flash's tutorial (owner, 11 Dec 2026).
    const inGuide = { tutorialstage: 205, onboarding: { v: 1, guide: { state: "active", step: "raid" } } };
    expect(frostChainDueCheck({ ...facts({}, inGuide as never), skipTutorial: true })).toBe("tutorial");
    expect(frostChainDueCheck(facts({}, { tutorialstage: 205, onboarding: { v: 1, guide: { state: "pending" } } } as never))).toBe("tutorial");
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, points: LEVEL_30, ...inGuide } as never, NO_FROST_CHAIN, NOW, true)).toBe(false);
    expect(frostChainDueCheck(facts({}, { tutorialstage: 201, buildingdata: { "1": { id: 1, t: 14, l: 1 } as BuildingData } }))).toBeNull();
  });

  test("screen: a map's load of the own yard plays nothing", () => {
    expect(frostChainDueCheck(facts({ screen: "map" }))).toBe("screen");
    expect(frostChainDueCheck(facts({ screen: "unknown" }))).toBeNull();
  });

  test("tooSoon: each step waits the run's gap (23 h) after the last", () => {
    expect(frostChainDueCheck(facts({ chain: chainAt(1, NOW - 22 * HOUR) }))).toBe("tooSoon");
    expect(frostChainDueCheck(facts({ chain: chainAt(1, NOW - 23 * HOUR) }))).toBeNull();
    expect(frostChainDueCheck(facts({ window: { ...RUN, gapHours: 2 }, chain: chainAt(1, NOW - 2 * HOUR) }))).toBeNull();
  });

  test("done: never a sixth step", () => {
    expect(frostChainDueCheck(facts({ chain: chainAt(5, START) }))).toBe("done");
  });

  test("underAttack and raidOpen: one raid at a time, and no storm over another raid", () => {
    expect(frostChainDueCheck(facts({ underAttack: true }))).toBe("underAttack");
    expect(frostChainDueCheck(facts({ raidOpen: true }))).toBe("raidOpen");
  });

  test("damaged: a raid step waits for a mended yard (never skipped); steps 1 and 2 do not wait", () => {
    const hurt = { buildinghealthdata: { "2": Math.floor(maxHp(6, 1) / 2) } };
    expect(frostChainDueCheck(facts({}, hurt))).toBeNull();
    expect(frostChainDueCheck(facts({ chain: chainAt(1, NOW - 24 * HOUR) }, hurt))).toBeNull();
    expect(frostChainDueCheck(facts({ chain: chainAt(2, NOW - 24 * HOUR) }, hurt))).toBe("damaged");
    expect(frostChainDueCheck(facts({ chain: chainAt(2, NOW - 24 * HOUR) }))).toBeNull();
  });

  test("protected: a raid step waits out protection the player bought", () => {
    const bought = { protected: NOW + HOUR, storedata: { PRO1: { e: NOW + HOUR } } };
    expect(frostChainDueCheck(facts({ chain: chainAt(2, NOW - 24 * HOUR) }, bought))).toBe("protected");
    expect(frostChainDueCheck(facts({ chain: chainAt(1, NOW - 24 * HOUR) }, bought))).toBeNull();
  });
});

describe("on a dev server's fast clock (FROSTMAW_DEV_DAY_SECONDS)", () => {
  const FAST: FrostWindow = { ...RUN, daySeconds: 900 };

  test("the 23-hour gap is 23/24 of the fast day; real days keep 23 hours", () => {
    expect(chainGapSeconds(FAST)).toBe(863);
    expect(chainGapSeconds(RUN)).toBe(23 * HOUR);
    expect(chainGapSeconds({ gapHours: 1, daySeconds: 900 })).toBe(38);
  });

  test("step 1 plays on the first load; step 2 about 15 minutes after it, not before", () => {
    expect(frostChainDueCheck(facts({ window: FAST, now: START + 5 }))).toBeNull();
    const after1 = chainAt(1, START + 5);
    expect(nextStepAt(after1, FAST)).toBe(START + 5 + 863);
    expect(frostChainDueCheck(facts({ window: FAST, chain: after1, now: START + 5 + 862 }))).toBe("tooSoon");
    expect(frostChainDueCheck(facts({ window: FAST, chain: after1, now: START + 5 + 863 }))).toBeNull();
    // The same chain on real days still waits.
    expect(frostChainDueCheck(facts({ chain: after1, now: START + 5 + 863 }))).toBe("tooSoon");
  });
});

describe("level 30 and up (owner, 20 Dec 2026, desk frostlvl1)", () => {
  const low = { points: LEVEL_29, basevalue: "0" };
  test("a chain not begun waits below level 30: no step at all", () => {
    expect(frostChainDueCheck(facts({}, low))).toBe("level");
    expect(frostChainDueCheck(facts({}, { points: "0", basevalue: "0" }))).toBe("level");
    expect(frostChainDueCheck(facts({}, { points: null, basevalue: null }))).toBe("level");
    // After the guided start's gate: a player still in it is told "tutorial".
    expect(frostChainDueCheck(facts({}, { ...low, tutorialstage: 100 }))).toBe("tutorial");
  });

  test("and holds none of their wild raids back", () => {
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, tutorialstage: 205, ...low }, NO_FROST_CHAIN, NOW, false)).toBe(false);
  });

  test("a chain begun carries on below level 30, wild raids still paused", () => {
    expect(frostChainDueCheck(facts({ chain: chainAt(2, NOW - 23 * HOUR) }, low))).toBeNull();
    expect(frostChainDueCheck(facts({ chain: chainAt(1, NOW - 23 * HOUR) }, low))).toBeNull();
    expect(frostChainDueCheck(facts({ chain: chainAt(4, NOW - 23 * HOUR) }, low))).toBeNull();
    expect(frostChainDueCheck(facts({ chain: chainAt(2, NOW - HOUR) }, low))).toBe("tooSoon");
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, tutorialstage: 205, ...low }, chainAt(2, NOW), NOW, false)).toBe(true);
    // Done is done, at any level.
    expect(frostChainDueCheck(facts({ chain: chainAt(5, NOW) }, low))).toBe("done");
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, tutorialstage: 205, ...low }, chainAt(5, NOW), NOW, false)).toBe(false);
  });

  test("level 30 and up at step 0: step 1 is due", () => {
    expect(frostChainDueCheck(facts({}, { points: LEVEL_30, basevalue: "0" }))).toBeNull();
    // Points and base value add up (the profile's level).
    expect(frostChainDueCheck(facts({}, { points: "33000000", basevalue: "749097" }))).toBeNull();
    expect(frostChainDueCheck(facts({}, { points: "500000000", basevalue: "0" }))).toBeNull();
  });

  test("reaching level 30 while the run is on starts the chain on the next load", () => {
    const record = chainInRun(NO_FROST_CHAIN, RUN);
    expect(frostChainDueCheck(facts({ chain: record }, low))).toBe("level");
    expect(frostChainDueCheck(facts({ chain: record, now: NOW + 3 * 24 * HOUR }, { points: LEVEL_30, basevalue: "0" }))).toBeNull();
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, tutorialstage: 205, points: LEVEL_30, basevalue: "0" }, NO_FROST_CHAIN, NOW, false)).toBe(true);
  });

  test("a chain of last year's run at step 3 counts as not begun in this run", () => {
    const lastYear: FrostChainRecord = { ...chainAt(3, START - 400 * 24 * HOUR), runStart: START - 365 * 24 * HOUR };
    expect(frostChainDueCheck(facts({ chain: chainInRun(lastYear, RUN) }, low))).toBe("level");
    expect(frostChainPausesWildRaids(RUN, { type: "main", mapversion: 2, tutorialstage: 205, ...low }, lastYear, NOW, false)).toBe(false);
    expect(frostChainDueCheck(facts({ chain: chainInRun(lastYear, RUN) }))).toBeNull();
  });
});

describe("the steps", () => {
  test("in order: 1 and 2 have no raid, 3-5 are raids", () => {
    expect([1, 2, 3, 4, 5].map(isRaidStep)).toEqual([false, false, true, true, true]);
  });

  test("the next step's time: at once for the first, the gap after the last, none once done", () => {
    expect(nextStepAt(chainAt(0, null), RUN)).toBe(0);
    expect(nextStepAt(chainAt(3, NOW), RUN)).toBe(NOW + 23 * HOUR);
    expect(nextStepAt(chainAt(5, NOW), RUN)).toBeNull();
    expect(chainGapSeconds({})).toBe(23 * HOUR);
  });

  test("a chain of another run starts again at 0; the rift stays open", () => {
    const old: FrostChainRecord = { runStart: START - 365 * 24 * HOUR, step: 5, lastAt: START - 300 * 24 * HOUR, riftOpenAt: 1, prizeAt: 2 };
    const fresh = chainInRun(old, RUN);
    expect(fresh).toMatchObject({ runStart: START, step: 0, lastAt: null, riftOpenAt: 1, prizeAt: 2 });
    expect(chainDone(fresh)).toBe(false);
    expect(chainInRun(chainAt(4, NOW), RUN).step).toBe(4);
  });

  test("raid threats: step 3 one below the player's, 4 theirs, 5 one above, held to the table", () => {
    expect([3, 4, 5].map((step) => chainStepThreat(step, 7))).toEqual([6, 7, 8]);
    expect([3, 4, 5].map((step) => chainStepThreat(step, 0))).toEqual([0, 0, 1]);
    expect(chainStepThreat(5, RAID_THREAT_MAX)).toBe(RAID_THREAT_MAX);
  });
});

describe("the pause on wild raids", () => {
  const save = { type: "main", mapversion: 2, tutorialstage: 205, points: LEVEL_30, basevalue: "0" } as const;
  test("from the run's start until step 5 is done; none outside a run", () => {
    expect(frostChainPausesWildRaids(RUN, save, NO_FROST_CHAIN, NOW, false)).toBe(true);
    expect(frostChainPausesWildRaids(RUN, save, chainAt(4, NOW), NOW, false)).toBe(true);
    expect(frostChainPausesWildRaids(RUN, save, chainAt(5, NOW), NOW, false)).toBe(false);
    expect(frostChainPausesWildRaids(null, save, chainAt(2, NOW), NOW, false)).toBe(false);
    expect(frostChainPausesWildRaids(RUN, save, chainAt(2, NOW), RUN.endsAt, false)).toBe(false);
  });

  test("not during the guided start, and a chain of last year's run does not count as done", () => {
    expect(frostChainPausesWildRaids(RUN, { ...save, tutorialstage: 50 }, NO_FROST_CHAIN, NOW, false)).toBe(false);
    const lastYear: FrostChainRecord = { ...chainAt(5, START - 400 * 24 * HOUR), runStart: START - 365 * 24 * HOUR };
    expect(frostChainPausesWildRaids(RUN, save, lastYear, NOW, false)).toBe(true);
  });
});

describe("the reveal (landRaid)", () => {
  const outcome = (health: number): RaidFightOutcome =>
    ({
      healthShare: health,
      health: {},
      bankLoss: { r1: 0, r2: 0, r3: 0, r4: 0 },
      harvesterLoss: {},
      firedTraps: [],
      bunkerGarrisons: {},
      defenderChampions: [],
      creepsKilled: 0,
      damage: 0,
      ticks: 100,
      digest: "x",
    }) as unknown as RaidFightOutcome;
  const save = (): RaidLandingSave =>
    ({ type: "main", buildingdata: yard(), buildinghealthdata: {}, resources: {}, aiattacks: {}, credits: 0 }) as unknown as RaidLandingSave;

  test("steps 3 and 4 never reveal Frostmaw; step 5 does, won or lost", () => {
    for (const step of [3, 4]) {
      const result = landRaid(save(), { id: `r${step}`, tribe: "Frost", startedAt: NOW, outcome: outcome(1), chainStep: step }, NOW);
      expect(result.reveal).toBeUndefined();
      expect(result.chainStep).toBe(step);
    }
    for (const health of [1, 0.2]) {
      const landed = save();
      const result = landRaid(landed, { id: "r5", tribe: "Frost", startedAt: NOW, outcome: outcome(health), chainStep: 5 }, NOW);
      expect(result.reveal).toBe(true);
      expect((landed.aiattacks as { frostmaw?: { raidId: string } }).frostmaw?.raidId).toBe("r5");
    }
  });

  test("a chain raid pays the wild raid's prize at 90%+ and leaves the threat", () => {
    const result = landRaid(save(), { id: "r3", tribe: "Frost", startedAt: NOW, outcome: outcome(0.95), threat: 4, chainStep: 3 }, NOW);
    expect(result.shiny).toBe(10);
    // The player's own threat (0 on this empty schedule) is not moved by a 90%+ defence.
    expect(result.nextThreat).toBe(0);
  });
});
