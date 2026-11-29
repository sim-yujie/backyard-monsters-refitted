import { describe, expect, test } from "bun:test";

import { Reward } from "../../enums/Rewards.js";
import { MONSTER_MADNESS_GOAL } from "../../game-data/events/monsterMadness.js";
import { settleMonsterMadnessClaims } from "./monsterMadnessClaims.js";
import { memoryProgressStore } from "./progressStore.js";

/**
 * Claim stays (owner, 29 Nov 2026): a Monster Madness clear left unclaimed
 * when its claims close is paid on the next main-yard load, once, never lost.
 */

const DAY = 86_400;
const START = Date.UTC(2030, 0, 1) / 1000;
const RUN = { startsAt: START, endsAt: START + 7 * DAY };
const ID = `monster-madness-${START}`;
/** The run's claims close 7 days after it ends. */
const CLOSED = RUN.endsAt + 7 * DAY;
const em = {} as never;

const crystals = (held: number) => ({ [Reward.MM_CRYSTALS]: { id: Reward.MM_CRYSTALS, value: held } });

describe("an unclaimed Monster Madness clear", () => {
  test("waits for its claim while the claims are open, then is paid on the next load, once", async () => {
    const store = memoryProgressStore();
    await store.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    const save: { userid: number; rewards?: unknown } = { userid: 7, rewards: crystals(2) };

    expect(await settleMonsterMadnessClaims(em, store, save, CLOSED - 1, [RUN])).toEqual([]);
    expect(save.rewards).toEqual(crystals(2));

    expect(await settleMonsterMadnessClaims(em, store, save, CLOSED, [RUN])).toEqual([{ event: ID, count: 1, held: 3 }]);
    expect(save.rewards).toEqual({ ...crystals(3), [Reward.MM_SETTLED]: { id: Reward.MM_SETTLED, value: CLOSED } });
    expect((await store.read(em, 7, [ID])).get(ID)?.claimedTiers).toEqual([0]);

    // The next load reads nothing and pays nothing more.
    expect(await settleMonsterMadnessClaims(em, store, save, CLOSED + DAY, [RUN])).toEqual([]);
    expect(save.rewards).toMatchObject(crystals(3));
  });

  test("pays nothing for a clear already claimed, or a goal not reached", async () => {
    const claimed = memoryProgressStore();
    await claimed.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    expect(await claimed.claimTier(em, 7, ID, 0, MONSTER_MADNESS_GOAL)).toBe(true);
    const save: { userid: number; rewards?: unknown } = { userid: 7, rewards: crystals(1) };
    expect(await settleMonsterMadnessClaims(em, claimed, save, CLOSED, [RUN])).toEqual([]);
    expect(save.rewards).toMatchObject(crystals(1));

    const short = memoryProgressStore();
    await short.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL - 1);
    expect(await settleMonsterMadnessClaims(em, short, { userid: 7, rewards: {} }, CLOSED, [RUN])).toEqual([]);
  });

  test("a player who never loaded since gets every closed run's crystal", async () => {
    const store = memoryProgressStore();
    const second = { startsAt: START + 30 * DAY, endsAt: START + 37 * DAY };
    const secondId = `monster-madness-${second.startsAt}`;
    await store.addTakeover(em, 7, ID, "900", MONSTER_MADNESS_GOAL);
    await store.addTakeover(em, 7, secondId, "901", MONSTER_MADNESS_GOAL);
    const save: { userid: number; rewards?: unknown } = { userid: 7 };
    const paid = await settleMonsterMadnessClaims(em, store, save, second.endsAt + 8 * DAY, [RUN, second]);
    expect(paid.map((one) => [one.event, one.held])).toEqual([
      [ID, 1],
      [secondId, 2],
    ]);
  });
});
