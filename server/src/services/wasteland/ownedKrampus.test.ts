import { describe, expect, test } from "bun:test";

import { championEntry } from "../../game-data/championCatalogue.js";
import { OWNED_KRAMPUS_READY, OWNED_KRAMPUS_TYPE } from "../../game-data/events/wastelandNumbers.js";
import { championStats } from "../../game-data/stats/championStats.js";
import { WILD_CHAMPION_PROPS } from "../../game-rules/combat/wildChampions.js";
import { cagedChampions } from "../../game-rules/combat/defence.js";
import { activeChampionIndex, CHAMPION_CHAMBER_TYPE } from "../yard/champion.js";
import { planChampionThaw } from "../yard/chamber.js";
import { grantOwnedKrampus } from "./ownedKrampus.js";

const NOW = 1_797_609_600;
const GORGO = { t: 1, l: 3, hp: 100, ft: 0, fd: 0, pl: 1, status: 0 };
const CHAMBER = { "7": { id: 7, t: CHAMPION_CHAMBER_TYPE, X: 0, Y: 0, x: 0, y: 0, l: 1, cB: 0 } };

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

  test("goes into an empty cage at level 1, full health, fed for a day; once ever", () => {
    const first = grantOwnedKrampus({ champion: [] }, NOW);
    expect(first).toMatchObject({ added: true, into: "cage" });
    expect(first.buildingdata).toBeUndefined();
    expect(first.champions).toEqual([
      { t: OWNED_KRAMPUS_TYPE, hp: 30_000, l: 1, ft: NOW + 82_800, fd: 0, fb: 0, pl: 0, status: 0 },
    ]);
    // He is the cage's basic champion, and he defends from it.
    expect(activeChampionIndex(first.champions)).toBe(0);
    expect(cagedChampions(first.champions).map((one) => one.t)).toEqual([OWNED_KRAMPUS_TYPE]);

    const again = grantOwnedKrampus({ champion: first.champions }, NOW + 10);
    expect(again).toMatchObject({ added: false, into: null });
    expect(again.champions).toHaveLength(1);
  });

  test("goes in beside Krallen, who lives outside the cage's one-champion rule", () => {
    const granted = grantOwnedKrampus({ champion: [{ t: 5, l: 2, hp: 52_000, ft: 0, status: 0 }] }, NOW);
    expect(granted.into).toBe("cage");
  });

  test("waits frozen in a finished Chamber when the cage holds another champion, then thaws once there is room", () => {
    const save = { champion: [GORGO], buildingdata: CHAMBER };
    const granted = grantOwnedKrampus(save, NOW);
    expect(granted).toMatchObject({ added: true, into: "chamber" });
    const krampus = granted.champions.find((one) => one.t === OWNED_KRAMPUS_TYPE)!;
    // A freeze's relative feed time and status 1, and the chamber's `fz` says so.
    expect(krampus).toMatchObject({ l: 1, hp: 30_000, ft: 82_800, status: 1 });
    const blob = JSON.parse(String(granted.buildingdata?.["7"]?.fz)) as { t: number; status: number }[];
    expect(blob).toEqual([expect.objectContaining({ t: OWNED_KRAMPUS_TYPE, status: 1 })]);
    // Gorgo still defends; a frozen Krampus does not.
    expect(cagedChampions(granted.champions).map((one) => one.t)).toEqual([1]);

    // The player makes room (Gorgo frozen too), then thaws Krampus into the cage.
    const roomy = granted.champions.map((one) => (one.t === 1 ? { ...one, status: 1, ft: 1_000 } : one));
    const thawed = planChampionThaw(
      { champion: roomy, buildingdata: { ...granted.buildingdata, "8": { id: 8, t: 114, X: 50, Y: 50, x: 50, y: 50, l: 1 } } },
      OWNED_KRAMPUS_TYPE,
      NOW,
    );
    expect(thawed.slices.champion.find((one) => one.t === OWNED_KRAMPUS_TYPE)).toMatchObject({ status: 0, ft: NOW + 82_800 });
  });

  test("is refused (claim kept) when the cage is full and there is no finished Chamber", () => {
    expect(refusalOf(() => grantOwnedKrampus({ champion: [GORGO] }, NOW))).toBe("krampusNoRoom");
    const building = { "7": { ...CHAMBER["7"], cB: 1 } };
    expect(refusalOf(() => grantOwnedKrampus({ champion: [GORGO], buildingdata: building }, NOW))).toBe("krampusNoRoom");
  });
});
