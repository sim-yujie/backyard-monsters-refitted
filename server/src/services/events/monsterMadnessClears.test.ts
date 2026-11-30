import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { Reward } from "../../enums/Rewards.js";
import { MONSTER_MADNESS_GOAL, monsterMadnessRun } from "../../game-data/events/monsterMadness.js";
import { memoryClearStore, useClearStore, type EventClearStore } from "./eventClears.js";
import { clearReachedTiers, settleMonsterMadnessClears } from "./monsterMadnessClears.js";
import { memoryProgressStore } from "./progressStore.js";

/**
 * Monster Madness clears (owner, 30 Nov 2026): the goal clears the run, its
 * prize waits for the player's pick, recorded once; a clear the takeover
 * failed to record is recorded on the first load after the run's claims
 * close, never lost. A tier claimed under the old rules (its crystal paid)
 * is left alone.
 */

const DAY = 86_400;
const START = Date.UTC(2030, 0, 1) / 1000;
const RUN = { startsAt: START, endsAt: START + 7 * DAY };
const EVENT = monsterMadnessRun(START);
const ID = EVENT.id;
/** The run's claims close 7 days after it ends. */
const CLOSED = RUN.endsAt + 7 * DAY;
const em = {} as never;

let clears = memoryClearStore();
let before: EventClearStore;
beforeEach(() => {
  clears = memoryClearStore();
  before = useClearStore(clears);
});
afterEach(() => {
  useClearStore(before);
});

const waiting = async () => (await clears.read(em, 7)).waiting.map((one) => [one.run, one.event]);

describe("a Monster Madness clear", () => {
  test("is recorded the moment the points reach the goal, and the tier ticked, once", async () => {
    const store = memoryProgressStore();
    expect(await clearReachedTiers(em, store, 7, EVENT, MONSTER_MADNESS_GOAL - 1, START + DAY)).toBe(false);
    expect(await waiting()).toEqual([]);
    await store.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    expect(await clearReachedTiers(em, store, 7, EVENT, MONSTER_MADNESS_GOAL, START + DAY)).toBe(true);
    expect(await waiting()).toEqual([[ID, "monster-madness"]]);
    expect((await store.read(em, 7, [ID])).get(ID)?.claimedTiers).toEqual([0]);
    expect(await clearReachedTiers(em, store, 7, EVENT, MONSTER_MADNESS_GOAL + 5, START + DAY)).toBe(false);
    expect((await clears.read(em, 7)).total).toBe(1);
  });

  test("the takeover's miss is recorded on the first load after the claims close, then nothing is read again", async () => {
    const store = memoryProgressStore();
    await store.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    const save: { userid: number; rewards?: unknown } = { userid: 7, rewards: {} };

    expect(await settleMonsterMadnessClears(em, store, save, CLOSED - 1, [RUN])).toEqual([]);
    expect(await waiting()).toEqual([]);

    expect(await settleMonsterMadnessClears(em, store, save, CLOSED, [RUN])).toEqual([ID]);
    expect(await waiting()).toEqual([[ID, "monster-madness"]]);
    expect(save.rewards).toEqual({ [Reward.MM_SETTLED]: { id: Reward.MM_SETTLED, value: CLOSED } });
    expect((await store.read(em, 7, [ID])).get(ID)?.claimedTiers).toEqual([0]);
    // No crystal any more: the pick pays it, or the cannon.
    expect(save.rewards).not.toHaveProperty(Reward.MM_CRYSTALS);

    expect(await settleMonsterMadnessClears(em, store, save, CLOSED + DAY, [RUN])).toEqual([]);
    expect((await clears.read(em, 7)).total).toBe(1);
  });

  test("a tier claimed under the old rules, or a goal not reached, records nothing", async () => {
    const claimed = memoryProgressStore();
    await claimed.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    expect(await claimed.claimTier(em, 7, ID, 0, MONSTER_MADNESS_GOAL)).toBe(true);
    expect(await settleMonsterMadnessClears(em, claimed, { userid: 7, rewards: {} }, CLOSED, [RUN])).toEqual([]);

    const short = memoryProgressStore();
    await short.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL - 1);
    expect(await settleMonsterMadnessClears(em, short, { userid: 7, rewards: {} }, CLOSED, [RUN])).toEqual([]);
    expect(await waiting()).toEqual([]);
  });

  test("a player who never loaded since gets every closed run's clear, each its own pick", async () => {
    const store = memoryProgressStore();
    const second = { startsAt: START + 30 * DAY, endsAt: START + 37 * DAY };
    const secondId = `monster-madness-${second.startsAt}`;
    await store.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    await store.addTakeover(em, 7, secondId, "901", MONSTER_MADNESS_GOAL);
    const recorded = await settleMonsterMadnessClears(em, store, { userid: 7 }, second.endsAt + 8 * DAY, [RUN, second]);
    expect(recorded).toEqual([ID, secondId]);
    expect((await clears.read(em, 7)).waiting).toHaveLength(2);
  });
});
