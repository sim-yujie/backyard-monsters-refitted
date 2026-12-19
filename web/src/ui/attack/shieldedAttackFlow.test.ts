// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AttackRoster, AttackTarget, RosterSource } from "@/game/attack/attackTarget";
import type { AttackWindowChoice } from "./AttackWindow";
import { attackWindowWithShields, type ShieldedAttackDeps } from "./shieldedAttackFlow";

/** Desk card pvp-war1 (owner, 15 Dec 2026): the Attack window with shielded outposts in reach. */

const shielded = (baseid: string, housed: Record<string, number>): RosterSource => ({
  baseid,
  m: { housed },
  shield: { ends: 9_000, col: 242, row: 208 },
});

const attack = (sources: RosterSource[], champions: AttackRoster["champions"] = []): AttackTarget => ({
  baseid: "2000241208",
  kind: "main",
  name: "rival",
  cell: { col: 241, row: 208 },
  roster: {
    monsters: {},
    levels: {},
    champions,
    flingerLevel: 4,
    catapultLevel: 0,
    sources,
    siege: null,
    resources: null,
  },
});

const deps = (choices: AttackWindowChoice[], answers: boolean[]) => {
  const window = vi.fn(async () => choices.shift() ?? "cancel");
  const warn = vi.fn(async () => answers.shift() ?? false);
  return { window, warn, deps: { window, warn } as ShieldedAttackDeps };
};

const modal = document.createElement("div");
const MAIN = { baseid: "m", m: { housed: { C1: 5 } } };

describe("attackWindowWithShields", () => {
  it("no shielded outpost holding monsters: the window as before, nothing warned", async () => {
    const target = attack([MAIN, shielded("s", {})]);
    const { window, warn, deps: d } = deps(["attack"], []);
    expect(await attackWindowWithShields(modal, target, {}, d)).toBe(target);
    expect(window).toHaveBeenCalledWith(modal, target, {});
    expect(warn).not.toHaveBeenCalled();
  });

  it("other yards have monsters: the window without the shielded outposts and their line; Attack keeps the shields", async () => {
    const target = attack([MAIN, shielded("s", { C1: 9 })]);
    const { window, warn, deps: d } = deps(["attack"], []);
    const chosen = await attackWindowWithShields(modal, target, {}, d);
    expect(chosen?.roster.keepShields).toBe(true);
    expect(chosen?.roster.sources.map((one) => one.baseid)).toEqual(["m"]);
    expect(chosen?.roster.monsters).toEqual({ C1: 5 });
    expect(window).toHaveBeenCalledWith(modal, chosen, { shieldsKept: 1 });
    expect(warn).not.toHaveBeenCalled();
  });

  it("Use them: the warning names the outposts; yes starts with every yard, Cancel goes back to the window", async () => {
    const target = attack([MAIN, shielded("s", { C1: 9 })]);
    const { window, warn, deps: d } = deps(["useShielded", "useShielded"], [false, true]);
    expect(await attackWindowWithShields(modal, target, {}, d)).toBe(target);
    expect(window).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(modal, [{ baseid: "s", col: 242, row: 208, ends: 9_000 }]);
  });

  it("only the shielded outposts hold anything: the window with them all, then the warning before the attack", async () => {
    const target = attack([shielded("s", { C1: 9 })]);
    const yes = deps(["attack"], [true]);
    expect(await attackWindowWithShields(modal, target, {}, yes.deps)).toBe(target);
    expect(yes.window).toHaveBeenCalledWith(modal, target, {});
    expect(yes.warn).toHaveBeenCalledTimes(1);

    const no = deps(["attack"], [false]);
    expect(await attackWindowWithShields(modal, target, {}, no.deps)).toBeNull();
  });

  it("a healthy champion counts as something to send: the shielded outposts still sit out", async () => {
    const champion = { t: 5, hp: 100, l: 5, ft: 0, fd: 0, fb: 0, pl: 2, status: 0 };
    const target = attack([shielded("s", { C1: 9 })], [champion]);
    const { warn, deps: d } = deps(["attack"], []);
    const chosen = await attackWindowWithShields(modal, target, {}, d);
    expect(chosen?.roster.keepShields).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});
