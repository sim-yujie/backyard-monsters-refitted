import { describe, expect, test } from "bun:test";

import { championEntry } from "../../game-data/championCatalogue.js";
import { OWNED_KRAMPUS_READY, OWNED_KRAMPUS_TYPE } from "../../game-data/events/wastelandNumbers.js";
import { championStats } from "../../game-data/stats/championStats.js";
import { WILD_CHAMPION_PROPS } from "../../game-rules/combat/wildChampions.js";
import { cagedChampions } from "../../game-rules/combat/defence.js";
import { activeChampionIndex, planChampionRaise, type ChampionSave } from "../yard/champion.js";

const NOW = 1_797_609_600;
const GORGO = { t: 1, l: 3, hp: 100, ft: 0, fd: 0, pl: 1, status: 0 };
const CAGE = { "8": { id: 8, t: 114, X: 50, Y: 50, l: 1 } };

const refusalOf = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return (error as { data?: { reason?: string } }).data?.reason;
  }
  return undefined;
};

describe("the throne's Krampus (G7)", () => {
  test("can be claimed: the fights know him", () => {
    expect(OWNED_KRAMPUS_READY).toBe(true);
  });

  test("is his own champion type, with his own numbers in one place, under the raid boss's", () => {
    expect(OWNED_KRAMPUS_TYPE).not.toBe(WILD_CHAMPION_PROPS.G6!.t);
    const stats = championStats.G7!;
    expect(stats.t).toBe(OWNED_KRAMPUS_TYPE);
    // The owner's level 1 (8 Dec 2026).
    expect([stats.props.health[0], stats.props.damage[0], stats.props.speed[0], stats.props.range[0], stats.props.buffs[0]]).toEqual([
      30_000, 1_500, 1.3, 35, 0.15,
    ]);
    // The cage's catalogue reads the same ladders.
    const entry = championEntry(OWNED_KRAMPUS_TYPE)!;
    expect(entry).toMatchObject({ id: "G7", name: "Krampus", kind: "basic", raisable: false, levels: 6 });
    expect(entry.health).toEqual(stats.props.health);
    expect(entry.damage).toEqual(stats.props.damage);
    expect(entry.buffs).toEqual(stats.props.buffs);
    const boss = WILD_CHAMPION_PROPS.G6!.props;
    stats.props.health.forEach((health, at) => expect(health).toBeLessThan(boss.health[at]!));
    stats.props.damage.forEach((damage, at) => expect(damage).toBeLessThan(boss.damage[at]!));
  });

  test("is raised in the cage once unlocked, like Korath: level 1, full health, fed for a day", () => {
    const raise = (champion: object[], unlocked?: { krampus: boolean }) =>
      planChampionRaise({ champion, buildingdata: CAGE } as unknown as ChampionSave, OWNED_KRAMPUS_TYPE, NOW, unlocked);
    expect(refusalOf(() => raise([]))).toBe("notRaisable");
    expect(refusalOf(() => raise([], { krampus: false }))).toBe("notRaisable");
    const { champion } = raise([], { krampus: true }).slices;
    expect(champion).toEqual([
      { t: OWNED_KRAMPUS_TYPE, hp: 30_000, l: 1, ft: NOW + 82_800, fd: 0, fb: 0, pl: 0, status: 0 },
    ]);
    // He is the cage's basic champion, and he defends from it.
    expect(activeChampionIndex(champion)).toBe(0);
    expect(cagedChampions(champion).map((one) => one.t)).toEqual([OWNED_KRAMPUS_TYPE]);
  });

  test("keeps the one-champion rule: refused beside another, or while he is frozen; Krallen is no matter", () => {
    const raise = (champion: object[]) =>
      planChampionRaise({ champion, buildingdata: CAGE } as unknown as ChampionSave, OWNED_KRAMPUS_TYPE, NOW, { krampus: true });
    expect(refusalOf(() => raise([GORGO]))).toBe("championInCage");
    expect(refusalOf(() => raise([{ ...GORGO, t: OWNED_KRAMPUS_TYPE, status: 1 }]))).toBe("frozen");
    expect(raise([{ t: 5, l: 2, hp: 52_000, ft: 0, status: 0 }]).slices.champion).toHaveLength(2);
  });
});
