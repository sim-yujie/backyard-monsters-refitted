import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FlingLog } from "../../../game-rules/combat/index.js";
import { RULES_VERSION } from "../../defences/rulesVersion.js";
import { checkpointSession, newCheckpoint } from "../attackCheckpoint.js";
import { brainsOf, newAttackSession, type AttackSession } from "../attackSession.js";
import { replayAbandonedAttack } from "./abandonedAttack.js";
import { battleReplayInput, type BattleDefender } from "./battle.js";

/**
 * Krallen has no Mode (owner, 25 Nov 2026, patch 8.7): the attack screen
 * offered Offensive, Defensive and Hybrid on her row, and the pick changed
 * whom she went for. She now always fights as Flash's Krallen did, unlooted
 * buildings first, then the nearest. The engine is unchanged: the server
 * fights a new attack's log with no Mode and no learned brain for her
 * (`withFrozenBrain`, `brainsOf`), and an attack started under older rules
 * (its session's `rules`) replays with the Mode and brain it was fought with.
 */

const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));

const REPLAY_TIMEOUT_MS = 60_000;
/** 8.5's rules, live before this patch. */
const OLD_RULES = "2b60802884bcf7e6";
const HOME = "2000241207";
/** A brain that sends Krallen at towers, as an old one could. */
const BRAIN = { tower: 150, loot: -150, finish: 0, focus: 0, threat: 0 };

const defender: BattleDefender = {
  type: "main",
  buildingdata: sandbox.buildingdata,
  buildinghealthdata: sandbox.buildinghealthdata,
  resources: sandbox.resources,
};

const attacker = {
  academy: {},
  champion: [
    { t: 5, l: 5, hp: 62000, pl: 2 },
    { t: 3, l: 6, hp: 42200, pl: 3, fb: 2 },
  ],
  catapult: 0,
  buildingdata: {},
};

type Flung = { t: number; l: number; s?: string; b?: unknown };

const logOf = (...champions: Flung[]): FlingLog =>
  ({
    v: 1,
    seed: 4242,
    events: champions.map((champion, index) => ({
      kind: "fling",
      t: 10 + index * 5,
      x: 380,
      y: 380,
      r: 100,
      monsters: {},
      champion,
    })),
  }) as FlingLog;

const sessionOf = (rules: string | undefined, championBrains?: AttackSession["championBrains"]): AttackSession => ({
  attackerid: 2505,
  attackid: 7,
  startedat: 0,
  entryHoused: { [HOME]: {} },
  ...(rules !== undefined && { rules }),
  ...(championBrains && { championBrains }),
});

const inputOf = (log: FlingLog, session: AttackSession) =>
  battleReplayInput({ flinglog: log, session, defender, attacker, tick: 1_800 })!;

const flungOf = (log: FlingLog, session: AttackSession) =>
  inputOf(log, session).log.events.map((event) => (event.kind === "fling" ? event.champion : undefined));

/** What the battle did to the yard: each building's health, and the loot. */
const outcomeOf = (log: FlingLog, session: AttackSession) => {
  const outcome = replayAbandonedAttack(inputOf(log, session));
  return { health: outcome.buildinghealthdata, loot: outcome.attackloot, damage: outcome.damage };
};

describe("Krallen has no Mode in a new attack (patch 8.7)", () => {
  const fresh = sessionOf(RULES_VERSION);

  test("her log is fought with no Mode, whatever was sent; Fomor beside her keeps his", () => {
    expect(flungOf(logOf({ t: 5, l: 5, s: "offensive" }, { t: 3, l: 6, s: "offensive" }), fresh)).toEqual([
      { t: 5, l: 5 },
      expect.objectContaining({ t: 3, l: 6, s: "offensive" }),
    ]);
  });

  test(
    "she goes for the same buildings in every Mode a client sends",
    () => {
      const flash = outcomeOf(logOf({ t: 5, l: 5 }), fresh);
      expect(outcomeOf(logOf({ t: 5, l: 5, s: "offensive" }), fresh)).toEqual(flash);
      expect(outcomeOf(logOf({ t: 5, l: 5, s: "defensive" }), fresh)).toEqual(flash);
      expect(outcomeOf(logOf({ t: 5, l: 5, s: "hybrid" }), fresh)).toEqual(flash);
      // A brain sent in the log never counts, as before.
      expect(outcomeOf(logOf({ t: 5, l: 5, s: "offensive", b: BRAIN }), fresh)).toEqual(flash);
    },
    REPLAY_TIMEOUT_MS
  );

  test("a new session freezes no brain for her, so none is fought with", () => {
    expect(brainsOf([{ t: 5, l: 5, b: BRAIN }])).toBeUndefined();
  });

  test("a checkpointed attack keeps its rules, so the finaliser fights her the same", () => {
    const session = newAttackSession(2505, 7, { [HOME]: {} });
    expect(session.rules).toBe(RULES_VERSION);
    const checkpoint = newCheckpoint(session, 77, { tick: 100, flinglog: logOf({ t: 5, l: 5 }), sources: [HOME] }, 1);
    expect(checkpointSession(checkpoint).rules).toBe(RULES_VERSION);
    expect(flungOf(logOf({ t: 5, l: 5, s: "offensive" }), checkpointSession(checkpoint))).toEqual([
      { t: 5, l: 5 },
    ]);
  });
});

describe("an attack started under older rules replays exactly as it was fought", () => {
  const sent = logOf({ t: 5, l: 5, s: "offensive" });

  test("its log keeps her Mode and the brain its session froze", () => {
    for (const old of [sessionOf(OLD_RULES, { "5": BRAIN }), sessionOf(undefined, { "5": BRAIN })]) {
      expect(flungOf(sent, old)).toEqual([{ t: 5, l: 5, s: "offensive", b: BRAIN }]);
    }
    expect(flungOf(sent, sessionOf(OLD_RULES))).toEqual([{ t: 5, l: 5, s: "offensive" }]);
  });

  test(
    "and is fought with them: it is not the battle a new attack's Krallen fights",
    () => {
      const old = outcomeOf(sent, sessionOf(OLD_RULES, { "5": BRAIN }));
      expect(outcomeOf(sent, sessionOf(OLD_RULES, { "5": BRAIN }))).toEqual(old);
      // At 1,800 ticks both have hurt the same walls since the footprint
      // cells (owner, 9 Dec 2026); by 2,400 they part.
      const later = (session: AttackSession) =>
        replayAbandonedAttack(battleReplayInput({ flinglog: sent, session, defender, attacker, tick: 2_400 })!).damage;
      expect(later(sessionOf(OLD_RULES, { "5": BRAIN }))).not.toBe(later(sessionOf(RULES_VERSION)));
    },
    REPLAY_TIMEOUT_MS
  );

  // Patch 8.6 (owner, 25 Nov 2026): she keeps her route on her walking look
  // and turns only on a defender that reaches or hits her, by Flash's rules
  // (`BattleOptions.flashKrallen`), in an attack started under these rules only.
  test("fights her by patch 8.6's Flash rules only when the session's rules are these", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).flashKrallen).toBe(true);
    expect(inputOf(sent, sessionOf(OLD_RULES)).flashKrallen).toBe(false);
    expect(inputOf(sent, sessionOf(undefined)).flashKrallen).toBe(false);
  });

  // Whole health (player report, Reii, 25 Nov 2026): a monster's health stays
  // whole, as Flash's does, only in an attack started under these rules.
  test("keeps monsters' health whole only when the session's rules are these", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).wholeHealth).toBe(true);
    expect(inputOf(sent, sessionOf(OLD_RULES)).wholeHealth).toBe(false);
    expect(inputOf(sent, sessionOf(undefined)).wholeHealth).toBe(false);
  });

  test("an attack started on 8.6's rules keeps its 8.6 Krallen, without whole health", () => {
    const input = inputOf(sent, sessionOf("cf287596a22ae2e0"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(false);
  });

  test("an attack started on beta 9's rules before whole health keeps its 8.6 Krallen too", () => {
    const input = inputOf(sent, sessionOf("22d6196bc811ac42"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(false);
  });

  test("an attack started on 8.7's rules keeps its 8.6 Krallen and whole health", () => {
    const input = inputOf(sent, sessionOf("92ea2dbbfe06531c"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on beta 9's rules before 8.7 was merged back keeps both too", () => {
    const input = inputOf(sent, sessionOf("723a6cab98c42278"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on beta 9 as it went live, landed after patch 9.1, keeps both too", () => {
    const input = inputOf(sent, sessionOf("15bf255b01aafabc"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on 9.1 or 9.2, landed after patch 9.3 or beta 10, keeps both too", () => {
    const input = inputOf(sent, sessionOf("90eed38ba0369a60"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on beta 10's rules before 9.1 was merged back keeps both too", () => {
    const input = inputOf(sent, sessionOf("a332754d0da35501"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on 9.3, landed after patch 9.4 or beta 10, keeps both too, without whole zombie health", () => {
    const input = inputOf(sent, sessionOf("01545754b36f7e91"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(false);
  });

  test("an attack started on beta 10's rules before 9.3 was merged back keeps both too", () => {
    const input = inputOf(sent, sessionOf("0ef5e733bb9791ac"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
  });

  test("an attack started on beta 10's rules before 9.4 was merged back keeps both, without whole zombie health", () => {
    const input = inputOf(sent, sessionOf("1fcca3d9e14dafab"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(false);
  });

  test("an attack started on patch 9.4 as it went live, landed after beta 10, keeps both and whole zombie health", () => {
    const input = inputOf(sent, sessionOf("d84f0083e522b278"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
  });

  test("an attack started on beta 10's rules after 9.4 was merged back keeps both and whole zombie health", () => {
    const input = inputOf(sent, sessionOf("ec7a25ee8ac7348a"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
  });

  test("an attack started on beta 10's rules before the champion pentagon keeps both and whole zombie health", () => {
    const input = inputOf(sent, sessionOf("ab679a9211344ade"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
  });

  test("an attack started on beta 10's rules before the longer flyer reach keeps both and whole zombie health", () => {
    const input = inputOf(sent, sessionOf("82b85d011f8e0b63"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
  });

  test("an attack started on beta 10's rules after 9.6 was merged back keeps both and whole zombie health", () => {
    const input = inputOf(sent, sessionOf("3f7ffb103a0aa6d9"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
  });

  test.each([
    ["beta 10", "340b93ee964833b5"],
    ["patch 10.1", "b084806ece6e0414"],
    ["the next release before main's 10.2 was merged back", "6239b6e68dbf2598"],
  ])(
    "an attack started on %s's rules and landed after Korath's breath pace and patch 10.2's wall rule keeps both and whole zombie health, walls off",
    (_name, rules) => {
      const input = inputOf(sent, sessionOf(rules));
      expect(input.flashKrallen).toBe(true);
      expect(input.wholeHealth).toBe(true);
      expect(input.wholeZombieHealth).toBe(true);
      expect(input.powerlessKorath).toBe(false);
      expect(input.wallStopsChase).toBe(false);
    }
  );

  test("an attack started on patch 10.2's live rules keeps both, whole zombie health and the wall rule", () => {
    const input = inputOf(sent, sessionOf("15009a6a1f6fa5ab"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
  });

  test("keeps attackers out of walls on a chase only when the session's rules are these or patch 10.2's (wall rule)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).wallStopsChase).toBe(true);
    expect(inputOf(sent, sessionOf("15009a6a1f6fa5ab")).wallStopsChase).toBe(true);
    expect(inputOf(sent, sessionOf("856092291f2922f3")).wallStopsChase).toBe(true);
    for (const old of ["6239b6e68dbf2598", "b084806ece6e0414", "340b93ee964833b5", "3f7ffb103a0aa6d9", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).wallStopsChase).toBe(false);
    }
  });

  test("an attack started on the next release's rules before the footprint-cells fix keeps both, whole zombie health and the wall rule, footprint cells off", () => {
    const input = inputOf(sent, sessionOf("856092291f2922f3"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(false);
  });

  test.each(["dfe1f6888b18c567", "cdae5a3832b6b6e9"])("an attack started on the next release's rules with the footprint-cells fix (%s; the second after the flood's speed-up), before the Frostmaw merge, keeps all of them", (version) => {
    const input = inputOf(sent, sessionOf(version));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
  });

  test("an attack started on the Frostmaw merge's rules (6c06b68b18898d29), before the Wasteland's frost bunkers, keeps all of them", () => {
    const input = inputOf(sent, sessionOf("6c06b68b18898d29"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
  });

  test("an attack started on patch 11.3's rules (3786c1502abf5f77), before Fomor's real Aerial Defense first and beta 12's Brimstone runes, keeps all of them but that", () => {
    const input = inputOf(sent, sessionOf("3786c1502abf5f77"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(false);
  });

  test("an attack started on patch 11.4's rules as it went live (e44cabcd987c9e9c), before beta 12 was merged with it, keeps all of them", () => {
    const input = inputOf(sent, sessionOf("e44cabcd987c9e9c"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(true);
  });

  test("an attack started on beta 12's rules before main's 11.4 was merged back (3337ce6a175ddb8c) keeps all of them but Fomor's real Aerial Defense first", () => {
    const input = inputOf(sent, sessionOf("3337ce6a175ddb8c"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(false);
  });

  test("makes Fomor's Aerial Defense first real only when the session's rules are these or patch 11.4's own or beta 12's with it (patch 11.4)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).fomorAerialFirst).toBe(true);
    expect(inputOf(sent, sessionOf("e44cabcd987c9e9c")).fomorAerialFirst).toBe(true);
    expect(inputOf(sent, sessionOf("70195a43d1495a5f")).fomorAerialFirst).toBe(true);
    expect(inputOf(sent, sessionOf("0f5a118e38298d87")).fomorAerialFirst).toBe(true);
    for (const old of ["860507092423084b", "e402ea236443c957", "3337ce6a175ddb8c", "3786c1502abf5f77", "6c06b68b18898d29", "dfe1f6888b18c567", "15009a6a1f6fa5ab", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).fomorAerialFirst).toBe(false);
    }
  });

  test("fights a player's own Krampus by his crystals only when the session's rules are exactly these (patch 12.4)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).krampusCrystals).toBe(true);
    // 12.3's rules stay compatible, but its attacks fought him by his level, and keep every other rule.
    const live = inputOf(sent, sessionOf("9f05c4c5b956e6fd"));
    expect(live.krampusCrystals).toBe(false);
    expect(live.fomorAerialFirst).toBe(true);
    expect(live.footprintCells).toBe(true);
    expect(live.wholeHealth).toBe(true);
    for (const old of ["0f5a118e38298d87", "3786c1502abf5f77", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).krampusCrystals).toBe(false);
    }
  });

  test("keeps a Housing Bunker's hurt defender hurt only when the session's rules are exactly these (bug #103)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).housedWounds).toBe(true);
    // 12.4's rules stay compatible and keep every other rule, Krampus's crystals too.
    const live = inputOf(sent, sessionOf("360e219400be7aa3"));
    expect(live.housedWounds).toBe(false);
    expect(live.krampusCrystals).toBe(true);
    expect(live.fomorAerialFirst).toBe(true);
    expect(live.footprintCells).toBe(true);
    expect(live.wholeHealth).toBe(true);
    for (const old of ["9f05c4c5b956e6fd", "0f5a118e38298d87", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).housedWounds).toBe(false);
    }
  });

  test("an outpost gives only what its owner's bank holds only when the session's rules are exactly these", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).outpostBank).toBe(true);
    for (const old of ["360e219400be7aa3", "9f05c4c5b956e6fd", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).outpostBank).toBe(false);
    }
  });

  test("a Defensive Fomor stays with his group only when the session's rules are exactly these (patch 13.3)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).fomorStays).toBe(true);
    for (const old of ["263b5454c9a18c59", "9a8915907a969c6d", "360e219400be7aa3", "9f05c4c5b956e6fd", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).fomorStays).toBe(false);
    }
  });

  test("an attack started on 13.3 to 13.12 lands under beta 14 with every rule as it was fought", () => {
    expect(inputOf(sent, sessionOf("a5846452f7f1bcf1"))).toEqual(inputOf(sent, sessionOf(RULES_VERSION)));
  });

  test("an attack started on beta 13 to 13.2 and landed after patch 13.3 keeps every other rule it was fought with", () => {
    const now = inputOf(sent, sessionOf(RULES_VERSION));
    const before = inputOf(sent, sessionOf("263b5454c9a18c59"));
    for (const rule of ["krampusCrystals", "housedWounds", "outpostBank", "fomorAerialFirst", "footprintCells", "wallStopsChase", "wholeZombieHealth", "wholeHealth", "flashKrallen"] as const) {
      expect(before[rule]).toBe(true);
      expect(now[rule]).toBe(true);
    }
    expect(before.powerlessKorath).toBe(now.powerlessKorath);
  });

  test("an attack started on 12.5 or 12.6 and landed after the Goo Jam (beta 13) keeps every rule it was fought with", () => {
    const now = inputOf(sent, sessionOf(RULES_VERSION));
    const before = inputOf(sent, sessionOf("9a8915907a969c6d"));
    for (const rule of ["krampusCrystals", "housedWounds", "outpostBank", "fomorAerialFirst", "footprintCells", "wallStopsChase", "wholeZombieHealth", "wholeHealth", "flashKrallen"] as const) {
      expect(before[rule]).toBe(true);
      expect(now[rule]).toBe(true);
    }
    expect(before.powerlessKorath).toBe(now.powerlessKorath);
  });

  test("an attack started on the Goo Jam's rules (beta 13) and landed after Brukkarg War's powers keeps every rule it was fought with, and gets none of the powers", () => {
    const powers = { twinTesla: true, mist: 0.05 };
    const at = (rules: string | undefined) => battleReplayInput({ flinglog: sent, session: sessionOf(rules), defender, attacker, tick: 1_800, brukkarg: powers })!;
    const now = at(RULES_VERSION);
    const before = at("6911a2cd02932ea0");
    for (const rule of ["krampusCrystals", "housedWounds", "outpostBank", "fomorAerialFirst", "footprintCells", "wallStopsChase", "wholeZombieHealth", "wholeHealth", "flashKrallen"] as const) {
      expect(before[rule]).toBe(true);
      expect(now[rule]).toBe(true);
    }
    expect(now.brukkarg).toEqual(powers);
    for (const old of ["6911a2cd02932ea0", "9a8915907a969c6d", undefined]) expect(at(old).brukkarg).toBeUndefined();
  });

  test("an attack started on 13.3 to 13.12 keeps Brukkarg's powers, but his traps hold nobody", () => {
    const powers = { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 };
    const at = (rules: string) => battleReplayInput({ flinglog: sent, session: sessionOf(rules), defender, attacker, tick: 1_800, brukkarg: powers })!;
    expect(at(RULES_VERSION).brukkarg).toEqual(powers);
    expect(at("a5846452f7f1bcf1").brukkarg).toEqual({ twinTesla: true, burningLaser: true, mist: 0.025 });
  });

  test("an attack started on Gobbard's first rules (e402ea236443c957), before his range cut, keeps all of them but Fomor's real Aerial Defense first", () => {
    const input = inputOf(sent, sessionOf("e402ea236443c957"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(false);
  });

  test("an attack started on Gobbard's rules with his range cut (860507092423084b), before main's 11.4 came in, keeps all of them but Fomor's real Aerial Defense first", () => {
    const input = inputOf(sent, sessionOf("860507092423084b"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(false);
  });

  test("an attack started on beta 12's rules after main's 11.4 was merged back (70195a43d1495a5f), before the Cinder Pit and Gobbard (IC9), keeps all of them", () => {
    const input = inputOf(sent, sessionOf("70195a43d1495a5f"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(true);
  });

  test("an attack started on beta 12's rules with the Pit and 11.4 together (0f5a118e38298d87), before the owner raised the version for Inferno Academy levels, keeps all of them", () => {
    const input = inputOf(sent, sessionOf("0f5a118e38298d87"));
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(false);
    expect(input.wallStopsChase).toBe(true);
    expect(input.footprintCells).toBe(true);
    expect(input.fomorAerialFirst).toBe(true);
  });

  test("lays the grid out by footprint and keeps creeps off wall corners only when the session's rules are these or the fix's own (owner, 9 Dec 2026)", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).footprintCells).toBe(true);
    expect(inputOf(sent, sessionOf("dfe1f6888b18c567")).footprintCells).toBe(true);
    expect(inputOf(sent, sessionOf("cdae5a3832b6b6e9")).footprintCells).toBe(true);
    for (const old of ["856092291f2922f3", "15009a6a1f6fa5ab", "6239b6e68dbf2598", "340b93ee964833b5", OLD_RULES, undefined]) {
      expect(inputOf(sent, sessionOf(old)).footprintCells).toBe(false);
    }
  });

  test("raises a Rezghul's zombie on a whole full health only when the session's rules are these", () => {
    expect(inputOf(sent, sessionOf(RULES_VERSION)).wholeZombieHealth).toBe(true);
    for (const old of [OLD_RULES, "cf287596a22ae2e0", "92ea2dbbfe06531c", "90eed38ba0369a60", undefined]) {
      expect(inputOf(sent, sessionOf(old)).wholeZombieHealth).toBe(false);
    }
  });

  test(
    "an old attack's Krallen in Hybrid, with no weights, still fights by the rules before",
    () => {
      // Hybrid with no brain gives her no weights, as a new attack's Krallen
      // has none: only the session's rules tell the two apart.
      const hybrid = logOf({ t: 5, l: 5, s: "hybrid" });
      const input = inputOf(hybrid, sessionOf(OLD_RULES));
      const fought = replayAbandonedAttack(input);
      const asNow = replayAbandonedAttack({ ...input, flashKrallen: true });
      expect(replayAbandonedAttack({ ...input, flashKrallen: false })).toEqual(fought);
      expect(asNow.buildinghealthdata).not.toEqual(fought.buildinghealthdata);
    },
    REPLAY_TIMEOUT_MS
  );
});

/**
 * A Rezghul's zombie rises on a whole full health (patch 9.4, owner's
 * option 1): a level 2 Rezghul raised an Ichi L6 on 3080.0000000000005 full
 * and 3080 health, and Vorgs kept healing it for nothing. The server fights an
 * attack started on these rules with the whole full health, and one started on
 * 9.3's (or older) with the fraction, as it was fought.
 */
describe("a Rezghul zombie's whole full health follows the session's rules (patch 9.4)", () => {
  const towers: BattleDefender = {
    type: "main",
    buildingdata: {
      "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
      "2": { id: 2, t: 20, l: 6, X: 100, Y: 0 },
      "3": { id: 3, t: 20, l: 6, X: 0, Y: 100 },
      "5": { id: 5, t: 20, l: 6, X: 100, Y: 100 },
      "4": { id: 4, t: 1, l: 1, X: 150, Y: 150 },
    },
    buildinghealthdata: {},
    resources: { r1: 100000, r2: 0, r3: 0, r4: 0 },
  };
  const army: FlingLog = {
    v: 1,
    seed: 2,
    events: [{ kind: "fling", t: 0, x: 150, y: 150, r: 0, monsters: { C6: 8, C16: 6, C19: 1 } }],
  } as FlingLog;
  const sessionOn = (rules: string): AttackSession => ({
    attackerid: 2505,
    attackid: 8,
    startedat: 0,
    attackerAcademy: { C6: 6, C16: 4, C19: 2 },
    rules,
  });
  const inputOn = (rules: string) =>
    battleReplayInput({ flinglog: army, session: sessionOn(rules), defender: towers, attacker, tick: 120 * 80 })!;

  test(
    "an attack on 9.3's rules replays as fought, with the fraction; one on these rules does not",
    () => {
      const now = replayAbandonedAttack(inputOn(RULES_VERSION));
      const old = inputOn("01545754b36f7e91");
      expect(old.wholeHealth).toBe(true);
      const fought = replayAbandonedAttack(old);
      expect(replayAbandonedAttack({ ...inputOn(RULES_VERSION), wholeZombieHealth: false })).toEqual(fought);
      expect(replayAbandonedAttack({ ...old, wholeZombieHealth: true })).toEqual(now);
      expect(now).not.toEqual(fought);
    },
    REPLAY_TIMEOUT_MS
  );
});

/**
 * Korath had no powers in beta 9 (patch 9.6, owner, 1 Dec 2026), and beta 10
 * gives them back, unlocked with event gems. The server fights an attack
 * started on 9.6's rules, `8021e5803bbdf2e4`, with none, whatever his power
 * level, as it was fought; one started on beta 10's rules (or on 9.5's and
 * older) with the powers his power level gives. A 9.6 attack keeps every
 * other rule 9.6 had.
 */
describe("Korath's powers follow the session's rules (main's 9.6 merged back)", () => {
  const RULES_9_6 = "8021e5803bbdf2e4";
  const RULES_9_4 = "d84f0083e522b278";
  const korathAttacker = {
    academy: {},
    champion: [{ t: 4, l: 6, hp: 175000, pl: 3, fb: 3 }],
    catapult: 0,
    buildingdata: {},
  };
  const korathLog: FlingLog = {
    v: 1,
    seed: 96001,
    events: [
      { kind: "fling", t: 10, x: 180, y: -480, r: 300, monsters: {}, champion: { t: 4, l: 6, pl: 3, fb: 3 } },
    ],
  } as FlingLog;
  const inputOn = (rules: string | undefined) =>
    battleReplayInput({
      flinglog: korathLog,
      session: sessionOf(rules),
      defender,
      attacker: korathAttacker,
      tick: 6_000,
    })!;

  test("an attack started on 9.6, landed after beta 10 went live, keeps every rule 9.6 had, Korath powerless too", () => {
    const input = inputOn(RULES_9_6);
    expect(input.flashKrallen).toBe(true);
    expect(input.wholeHealth).toBe(true);
    expect(input.wholeZombieHealth).toBe(true);
    expect(input.powerlessKorath).toBe(true);
  });

  test("fights Korath with no powers only when the session's rules are 9.6's", () => {
    for (const other of [RULES_VERSION, "b084806ece6e0414", "340b93ee964833b5", "3f7ffb103a0aa6d9", "82b85d011f8e0b63", RULES_9_4, "01545754b36f7e91", OLD_RULES, undefined]) {
      expect(inputOn(other).powerlessKorath).toBe(false);
    }
  });

  test(
    "a power level 3 Korath on 9.6's rules replays as fought, powerless; one on these rules fights with his powers",
    () => {
      const now = replayAbandonedAttack(inputOn(RULES_VERSION));
      const old = inputOn(RULES_9_6);
      const fought = replayAbandonedAttack(old);
      // 9.6's rules also came before the wall rule (10.2) and the footprint
      // cells (owner, 9 Dec 2026); only Korath's powers are this test's.
      const before = { wallStopsChase: false, footprintCells: false };
      const since = { wallStopsChase: true, footprintCells: true };
      expect(replayAbandonedAttack({ ...inputOn(RULES_VERSION), ...before, powerlessKorath: true })).toEqual(fought);
      expect(replayAbandonedAttack({ ...old, ...since, powerlessKorath: false })).toEqual(now);
      expect(now).not.toEqual(fought);
    },
    REPLAY_TIMEOUT_MS
  );
});
