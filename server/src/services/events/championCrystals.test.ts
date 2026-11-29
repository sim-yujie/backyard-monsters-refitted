import { describe, expect, test } from "bun:test";

import { Reward } from "../../enums/Rewards.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { spendCrystal } from "./championCrystals.js";

/**
 * Spending a Monster Madness crystal (`POST /bm/yard/champion/crystal`):
 * only a yard with a Champion Cage or a Champion Chamber can (owner,
 * 29 Nov 2026). Without one the crystals stay banked; with one, a crystal
 * may go on a champion the player has not hatched yet.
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

  test("spends with a Champion Cage, on a champion not hatched yet too", () => {
    const spent = spendCrystal({ buildingdata: { "1": HALL, "3": CAGE }, champion: [], rewards: rewards(2) }, 2);
    expect(spent).toMatchObject({ type: 2, abilities: 1, crystals: 1, hasChampion: false });
  });

  test("spends with a Champion Chamber alone, as the Champion tab opens for one", () => {
    const spent = spendCrystal({ buildingdata: { "4": CHAMBER }, champion: [], rewards: rewards(1) }, 1);
    expect(spent).toMatchObject({ type: 1, abilities: 1, crystals: 0 });
  });

  test("still says Krallen first, and no crystal, with a cage", () => {
    expect(refusalOf(() => spendCrystal({ buildingdata: {}, rewards: rewards(1) }, 5))?.reason).toBe(
      "notCrystalChampion",
    );
    expect(refusalOf(() => spendCrystal({ buildingdata: { "3": CAGE }, rewards: rewards(0) }, 1))?.reason).toBe(
      "noCrystal",
    );
  });
});
