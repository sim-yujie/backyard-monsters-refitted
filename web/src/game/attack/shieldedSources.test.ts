import { describe, expect, it } from "vitest";
import type { AttackRoster, RosterSource } from "./attackTarget";
import { rosterKeepingShields, shieldedSources, shieldsField } from "./shieldedSources";

/** Desk card pvp-war1 (owner, 15 Dec 2026): the shielded outposts in reach sit out when they can. */

const shield = { ends: 9_000, col: 1, row: 2 };
const source = (baseid: string, housed: Record<string, number>, shielded = false): RosterSource => ({
  baseid,
  m: { housed },
  ...(shielded ? { shield } : {}),
});

const roster = (sources: RosterSource[]): AttackRoster => ({
  monsters: {},
  levels: {},
  champions: [],
  flingerLevel: 4,
  catapultLevel: 0,
  sources,
  siege: null,
  resources: null,
});

describe("shieldedSources", () => {
  it("lists the shielded outposts that hold monsters, not empty ones nor unshielded yards", () => {
    const all = roster([source("m", { C1: 3 }), source("s1", { C1: 2 }, true), source("s2", { C1: 0 }, true)]);
    expect(shieldedSources(all).map((one) => one.baseid)).toEqual(["s1"]);
  });
});

describe("rosterKeepingShields", () => {
  it("drops the shielded outposts and sums the rest again, marked to keep the shields", () => {
    const kept = rosterKeepingShields(roster([source("m", { C1: 3 }), source("s1", { C1: 2, C4: 1 }, true)]));
    expect(kept.sources.map((one) => one.baseid)).toEqual(["m"]);
    expect(kept.monsters).toEqual({ C1: 3 });
    expect(kept.keepShields).toBe(true);
  });

  it("a roster with no shielded outpost comes back as it was", () => {
    const plain = roster([source("m", { C1: 3 })]);
    expect(rosterKeepingShields(plain)).toBe(plain);
  });
});

describe("shieldsField", () => {
  it("keep for a kept roster, use when a shielded outpost may fling, nothing otherwise", () => {
    const withShielded = roster([source("m", { C1: 3 }), source("s1", { C1: 2 }, true)]);
    expect(shieldsField(rosterKeepingShields(withShielded))).toBe("keep");
    expect(shieldsField(withShielded)).toBe("use");
    expect(shieldsField(roster([source("m", { C1: 3 })]))).toBeUndefined();
  });
});
