import { describe, expect, test } from "bun:test";
import { BRUKWAR_TALK_AFTER, BRUKWAR_WAVES } from "./data/brukwarWaves.js";
import { champ, creep } from "./waveTypes.js";
import { harderGroup, isWaveAnswer, nextIsHarder, openTalk, readTalk, talkAfterLoss, talkAnswered, talkAtStart } from "./waveTalk.js";

/** Brukkarg's talk between his waves (owner, 24 Dec 2026): when one is open, what an answer does, and the harder strength. */

const WAR = { talkAfter: BRUKWAR_TALK_AFTER };

describe("when he talks", () => {
  test("after waves 5, 10, 15 and 20 are beaten, once each; never before, between or after the last", () => {
    const open = Array.from({ length: 26 }, (_, beaten) => openTalk(WAR, { beaten })).filter((talk) => talk !== null);
    expect(open).toEqual([5, 10, 15, 20].map((wave) => ({ kind: "beaten", wave })));
    expect(openTalk(WAR, { beaten: 5, talk: { at: 5, harder: true } })).toBeNull();
    expect(openTalk(WAR, { beaten: 5, talk: { at: 5, harder: false } })).toBeNull();
  });

  test("an event without talks never has one, whatever is stored", () => {
    expect(openTalk({}, { beaten: 5 })).toBeNull();
    expect(nextIsHarder({}, { beaten: 5, talk: { at: 5, harder: true } })).toBe(false);
    expect(talkAfterLoss({}, { beaten: 5 }, 6)).toBeNull();
  });
});

describe("the answer", () => {
  test("trash talk holds until the next talk, where the waves are normal again until answered", () => {
    const talk = talkAnswered(WAR, { beaten: 5 }, 5, "trash")!;
    expect(talk).toEqual({ at: 5, harder: true });
    for (const beaten of [5, 6, 7, 8, 9]) expect(nextIsHarder(WAR, { beaten, talk })).toBe(true);
    expect(nextIsHarder(WAR, { beaten: 10, talk })).toBe(false);
    expect(openTalk(WAR, { beaten: 10, talk })).toEqual({ kind: "beaten", wave: 10 });
    expect(talkAnswered(WAR, { beaten: 10, talk }, 10, "trash")).toEqual({ at: 10, harder: true });
  });

  test("polite: normal waves; a repeat, or a wave with no talk open, is not taken", () => {
    expect(talkAnswered(WAR, { beaten: 5 }, 5, "polite")).toEqual({ at: 5, harder: false });
    expect(talkAnswered(WAR, { beaten: 5, talk: { at: 5, harder: false } }, 5, "trash")).toBeNull();
    expect(talkAnswered(WAR, { beaten: 5 }, 10, "trash")).toBeNull();
    expect(talkAnswered(WAR, { beaten: 4 }, 5, "trash")).toBeNull();
    expect(talkAnswered(WAR, { beaten: 6 }, 6, "trash")).toBeNull();
  });

  test("passed by: the next start shuts it at normal, so a late answer is not taken", () => {
    const shut = talkAtStart(WAR, { beaten: 5 })!;
    expect(shut).toEqual({ at: 5, harder: false });
    expect(talkAnswered(WAR, { beaten: 5, talk: shut }, 5, "trash")).toBeNull();
    expect(talkAtStart(WAR, { beaten: 5, talk: { at: 5, harder: true } })).toBeNull();
  });

  test("a harder wave lost: normal until 'Bring it on!'; one talk per loss", () => {
    const talk = talkAfterLoss(WAR, { beaten: 6, talk: { at: 5, harder: true } }, 7)!;
    expect(talk).toEqual({ at: 5, harder: false, lost: 7 });
    expect(openTalk(WAR, { beaten: 6, talk })).toEqual({ kind: "lost", wave: 7 });
    expect(nextIsHarder(WAR, { beaten: 6, talk })).toBe(false);
    expect(talkAnswered(WAR, { beaten: 6, talk }, 7, "trash")).toEqual({ at: 5, harder: true });
    const easy = talkAnswered(WAR, { beaten: 6, talk }, 7, "polite")!;
    expect(easy).toEqual({ at: 5, harder: false });
    expect(talkAnswered(WAR, { beaten: 6, talk: easy }, 7, "trash")).toBeNull();
    expect(talkAtStart(WAR, { beaten: 6, talk })).toEqual({ at: 5, harder: false });
  });

  test("only the two answers, and a stored state that is one, are read", () => {
    expect(["trash", "polite", "easy", "", null, 1].map(isWaveAnswer)).toEqual([true, true, false, false, false, false]);
    expect(readTalk({ at: 5, harder: true, lost: 7 })).toEqual({ at: 5, harder: true, lost: 7 });
    expect(readTalk({ at: 5, harder: "yes" })).toEqual({ at: 5, harder: false });
    for (const raw of [undefined, null, "x", {}, { at: 0 }, { at: "5" }]) expect(readTalk(raw)).toBeUndefined();
  });
});

describe("the harder strength", () => {
  test("a monster +1 level and +1 rank, a champion +1 level, each held to its top", () => {
    expect(harderGroup(creep(0, "C2", 5, 0, 2, 0))).toMatchObject({ level: 3, rank: 1, count: 5 });
    expect(harderGroup(creep(0, "C2", 5, 0, 6, 3))).toMatchObject({ level: 6, rank: 3 });
    expect(harderGroup(champ(0, 1, 6, 0, 1))).toMatchObject({ level: 6 });
    expect(harderGroup(champ(0, 4, 5, 0, 1))).toMatchObject({ level: 6 });
    // Krallen's own top is 5.
    expect(harderGroup(champ(0, 5, 5, 0, 1))).toMatchObject({ level: 5 });
    expect(harderGroup(champ(0, 5, 4, 0, 1))).toMatchObject({ level: 5 });
  });

  test("Balthazar and King Wormzer step up from Moloch's fixed ranks, never below them", () => {
    expect(harderGroup(creep(0, "IC5", 5, 0, 4, 0))).toMatchObject({ rank: 3 });
    expect(harderGroup(creep(0, "IC8", 5, 0, 5, 0))).toMatchObject({ rank: 3 });
  });

  test("every Brukkarg War group is exactly one level up, in the same place and number", () => {
    for (const group of BRUKWAR_WAVES.flat()) {
      const harder = harderGroup(group);
      expect(harder.level - group.level).toBe(1);
      expect({ ...harder, level: group.level, ...(group.kind === "creep" ? { rank: group.rank } : {}) }).toEqual(group);
    }
  });
});
