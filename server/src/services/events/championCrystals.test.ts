import { describe, expect, test } from "bun:test";

import { Reward } from "../../enums/Rewards.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { grantOwnedKrampus } from "../wasteland/ownedKrampus.js";
import {
  CRYSTAL_CHAMPION_TYPES,
  MAX_CRYSTALS,
  abilitiesOf,
  abilityCountsOf,
  powerLevelFor,
  spendCrystal,
} from "./championCrystals.js";

/**
 * Spending a Monster Madness crystal (`POST /bm/yard/champion/crystal`):
 * only a yard with a Champion Cage or a Champion Chamber can (owner,
 * 29 Nov 2026), and only on a champion the player owns. Without one the
 * crystals stay banked.
 */

const CAGE = { id: 3, t: 114, x: 0, y: 0, l: 1 };
const CHAMBER = { id: 4, t: 119, x: 100, y: 0, l: 1 };
const HALL = { id: 1, t: 14, x: 200, y: 0, l: 6 };

const rewards = (crystals: number) => ({ [Reward.MM_CRYSTALS]: { id: Reward.MM_CRYSTALS, value: crystals } });

/** What `spend` threw: its status, reason and message, or null if it spent. */
const refusalOf = (spend: () => unknown) => {
  try {
    spend();
    return null;
  } catch (err) {
    expect(err).toBeInstanceOf(ClientSafeError);
    const safe = err as ClientSafeError;
    return { status: safe.status, reason: (safe.data as { reason?: unknown }).reason, message: safe.message };
  }
};

describe("spending a crystal", () => {
  test("refuses plainly, a 409 not a 500, on a yard with no Champion Cage or Chamber; the crystals stay", () => {
    const save = { buildingdata: { "1": HALL }, champion: [], rewards: rewards(3) };
    expect(refusalOf(() => spendCrystal(save, 1))).toEqual({
      status: Status.CONFLICT,
      reason: "noCage",
      message: "Build a Champion Cage to spend crystals.",
    });
    expect(refusalOf(() => spendCrystal({ ...save, buildingdata: null }, 2))?.reason).toBe("noCage");
    expect(save.rewards[Reward.MM_CRYSTALS].value).toBe(3);
  });

  const drull = (status: number) => ({ t: 2, l: 3, hp: 12_000, fb: 0, fd: 0, ft: 0, pl: 1, status });
  const gorgo = (status: number, l = 3) => ({ t: 1, l, hp: 4_000, fb: 0, fd: 0, ft: 0, pl: 1, status });

  test("spends with a Champion Cage on a champion in it", () => {
    const spent = spendCrystal({ buildingdata: { "1": HALL, "3": CAGE }, champion: [drull(0)], rewards: rewards(2) }, 2);
    expect(spent).toMatchObject({ type: 2, abilities: 1, crystals: 1, hasChampion: true });
  });

  test("spends with a Champion Chamber alone, as the Champion tab opens for one", () => {
    const spent = spendCrystal({ buildingdata: { "4": CHAMBER }, champion: [gorgo(1)], rewards: rewards(1) }, 1);
    expect(spent).toMatchObject({ type: 1, abilities: 1, crystals: 0 });
  });

  test("only on a champion the player owns: in the cage or frozen, not juiced or never had (owner, 29 Nov 2026)", () => {
    const yard = { buildingdata: { "3": CAGE, "4": CHAMBER }, rewards: rewards(3) };
    expect(spendCrystal({ ...yard, champion: [drull(0)] }, 2).crystals).toBe(2);
    expect(spendCrystal({ ...yard, champion: [drull(1)] }, 2).crystals).toBe(2);
    for (const champion of [[], [drull(2)], [gorgo(0)]]) {
      expect(refusalOf(() => spendCrystal({ ...yard, champion }, 2))).toEqual({
        status: Status.CONFLICT,
        reason: "notOwned",
        message: "Crystals unlock abilities for champions you own.",
      });
    }
    // Korath too: his crystals are his Flash powers, for a Korath the player has.
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [] }, 4))?.reason).toBe("notOwned");
  });

  test("each ability waits for his level: 3, 4, 5, for all four champions (owner, 29 Nov 2026)", () => {
    const yard = { buildingdata: { "3": CAGE } };
    const counts = (n: number) => ({
      ...rewards(3),
      [Reward.CHAMPION_ABILITIES]: { id: Reward.CHAMPION_ABILITIES, value: { "1": n } },
    });
    // Ability n+1 needs level 3+n: one level short is refused, the level itself spends.
    for (const [have, need] of [[0, 3], [1, 4], [2, 5]] as const) {
      expect(refusalOf(() => spendCrystal({ ...yard, champion: [gorgo(0, need - 1)], rewards: counts(have) }, 1))).toEqual({
        status: Status.CONFLICT,
        reason: "needsLevel",
        message: `Gorgo needs level ${need} for this ability.`,
      });
      expect(spendCrystal({ ...yard, champion: [gorgo(0, need)], rewards: counts(have) }, 1).abilities).toBe(have + 1);
    }
    // Korath's first (Burn) needs level 3 now too; his 4 and 5 stay.
    const korath = (l: number) => ({ t: 4, l, hp: 28_000, fb: 0, fd: 0, ft: 0, pl: 0, status: 0 });
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [korath(2)], rewards: rewards(1) }, 4))?.reason).toBe("needsLevel");
    expect(spendCrystal({ ...yard, champion: [korath(3)], rewards: rewards(1) }, 4).abilities).toBe(1);
  });

  test("still says Krallen first, and no crystal, with a cage", () => {
    expect(refusalOf(() => spendCrystal({ buildingdata: {}, rewards: rewards(1) }, 5))?.reason).toBe(
      "notCrystalChampion",
    );
    expect(
      refusalOf(() => spendCrystal({ buildingdata: { "3": CAGE }, champion: [gorgo(0)], rewards: rewards(0) }, 1))?.reason,
    ).toBe("noCrystal");
  });
});

/**
 * A player's own Krampus (type 7, the Ice Throne's prize) takes crystals as
 * the other four do (owner, 20 Dec 2026, patch 12.4): Frostbite, Ice Shards,
 * Blizzard Stomp, at levels 3, 4 and 5, only owned, only with a cage. His
 * power level holds his count (he hatches at 0); the raid's Krampus (6) never
 * takes one.
 */
describe("Krampus's crystals", () => {
  const krampus = (l: number, status = 0, pl = 0) => ({ t: 7, l, hp: 30_000, fb: 0, fd: 0, ft: 0, pl, status });
  const counts = (crystals: number, n: number) => ({
    ...rewards(crystals),
    [Reward.CHAMPION_ABILITIES]: { id: Reward.CHAMPION_ABILITIES, value: { "1": 0, "7": n } },
  });
  const yard = { buildingdata: { "3": CAGE } };

  test("joins the crystal champions: 5 of them, 15 crystals for everything", () => {
    expect(CRYSTAL_CHAMPION_TYPES).toEqual([1, 2, 3, 4, 7]);
    expect(MAX_CRYSTALS).toBe(15);
    expect(abilitiesOf(counts(0, 2), 7)).toBe(2);
    expect(abilityCountsOf(counts(0, 2))).toEqual({ "1": 0, "2": 0, "3": 0, "4": 0, "7": 2 });
    // The raid's Krampus is no crystal champion.
    expect(abilitiesOf({ [Reward.CHAMPION_ABILITIES]: { value: { "6": 3 } } }, 6)).toBe(0);
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [], rewards: rewards(1) }, 6))?.reason).toBe(
      "notCrystalChampion",
    );
  });

  test("unlocks Frostbite, then Ice Shards, then Blizzard Stomp, lifting his power level to his count", () => {
    let save: { buildingdata: typeof yard.buildingdata; rewards: unknown; champion: unknown[] } = {
      ...yard,
      champion: [krampus(5)],
      rewards: rewards(4),
    };
    for (const n of [1, 2, 3]) {
      const spent = spendCrystal(save, 7);
      expect(spent).toMatchObject({ type: 7, abilities: n, crystals: 4 - n, hasChampion: true });
      expect(spent.champions?.[0]?.pl).toBe(n);
      save = { ...save, rewards: spent.rewards, champion: spent.champions ?? save.champion };
    }
    expect(refusalOf(() => spendCrystal(save, 7))).toEqual({
      status: Status.CONFLICT,
      reason: "allAbilities",
      message: "That champion has all three abilities already.",
    });
    // A frozen Krampus is lifted too, so he thaws with them.
    const frozen = spendCrystal({ buildingdata: { "4": CHAMBER }, champion: [krampus(3, 1)], rewards: rewards(1) }, 7);
    expect(frozen.champions?.[0]).toMatchObject({ pl: 1, status: 1 });
  });

  test("waits for his level: 3, 4, 5, as the others do", () => {
    for (const [have, need] of [[0, 3], [1, 4], [2, 5]] as const) {
      expect(refusalOf(() => spendCrystal({ ...yard, champion: [krampus(need - 1)], rewards: counts(1, have) }, 7))).toEqual({
        status: Status.CONFLICT,
        reason: "needsLevel",
        message: `Krampus needs level ${need} for this ability.`,
      });
      expect(spendCrystal({ ...yard, champion: [krampus(need)], rewards: counts(1, have) }, 7).abilities).toBe(have + 1);
    }
    // Every live owner's Krampus (level 1, power level 0) must grow first.
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [krampus(1)], rewards: rewards(5) }, 7))?.reason).toBe(
      "needsLevel",
    );
  });

  test("refuses one not owned, a yard with no cage, and no crystal; the crystals stay", () => {
    const held = rewards(2);
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [], rewards: held }, 7))?.reason).toBe("notOwned");
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [krampus(3, 2)], rewards: held }, 7))?.reason).toBe("notOwned");
    // An owned raid Krampus entry (type 6) is not his.
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [{ ...krampus(3), t: 6 }], rewards: held }, 7))?.reason).toBe(
      "notOwned",
    );
    expect(refusalOf(() => spendCrystal({ buildingdata: { "1": HALL }, champion: [krampus(3)], rewards: held }, 7))?.reason).toBe(
      "noCage",
    );
    expect(refusalOf(() => spendCrystal({ ...yard, champion: [krampus(3)], rewards: rewards(0) }, 7))?.reason).toBe(
      "noCrystal",
    );
    expect(held[Reward.MM_CRYSTALS].value).toBe(2);
  });

  test("hatches and is granted with his count: 0 with none, as every live Krampus holds", () => {
    expect(powerLevelFor(rewards(0), 7, 0)).toBe(0);
    expect(powerLevelFor(counts(0, 2), 7, 0)).toBe(2);
    expect(grantOwnedKrampus({ champion: [], buildingdata: yard.buildingdata }, 1_000).champions[0]?.pl).toBe(0);
    expect(
      grantOwnedKrampus({ champion: [], buildingdata: yard.buildingdata, rewards: counts(0, 1) }, 1_000).champions[0]?.pl,
    ).toBe(1);
  });
});
