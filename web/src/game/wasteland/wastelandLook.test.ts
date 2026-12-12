import { describe, expect, it } from "vitest";
import type { WastelandState, WastelandYard } from "@/api/wasteland";
import { wastelandLookLoad } from "@/api/wasteland";
import { calledYard, lookGo, lookMode, lookTarget, lookTitle, mayLook } from "./wastelandLook";

/** A Frozen Wasteland yard's View (owner, 12 Dec 2026): which yards, which buttons, its title. */

const NOW = 1_797_609_600 + 6 * 86_400;

const yard = (baseid: string, extra: Partial<WastelandYard> = {}): WastelandYard => ({
  baseid,
  ring: 0,
  arm: 0,
  place: Number(baseid) - 301,
  kind: "leaf",
  toughness: 1,
  status: "open",
  fedBy: [],
  ...extra,
});

const YARDS = [
  yard("301", { status: "cleared" }),
  yard("302", { status: "cleared" }),
  yard("303", { damage: 45 }),
  yard("319", { ring: 1, place: 0, kind: "junction", status: "locked", fedBy: ["301", "302", "303"] }),
  yard("343", { ring: 4, arm: null, place: 0, kind: "throne", status: "waiting" }),
];

const map = (extra: Partial<WastelandState> = {}): WastelandState =>
  ({
    error: 0,
    on: true,
    riftOpen: true,
    now: NOW,
    startsAt: NOW - 6 * 86_400,
    endsAt: NOW + 8 * 86_400,
    rings: [0, 1, 2, 3, 4].map((ring) => ({ ring, name: "", opensAt: NOW - 6 * 86_400 + (4 + ring) * 86_400 })),
    yards: YARDS,
    call: null,
    owner: null,
    friendCalls: [],
    throne: { cleared: false, claimed: false, claimable: false },
    helperShiny: 5,
    helperMinDamage: 20,
    ...extra,
  }) as WastelandState;

const at = (baseid: string) => YARDS.find((one) => one.baseid === baseid)!;
const FRIEND = { owner: { userid: 3259, username: "FriendTest1" }, call: { baseid: "303", at: NOW } };

describe("the View's title", () => {
  it("names the yard and its damage", () => {
    expect(lookTitle(at("303"))).toBe("Drift 3 · 45% destroyed");
    expect(lookTitle(at("319"))).toBe("Gate 1 · 0% destroyed");
    expect(lookTitle(at("343"))).toBe("Ice Throne · 0% destroyed");
  });
});

describe("which yards may be looked at", () => {
  it("every yard of the own map but a cleared one, locked and waiting too", () => {
    expect(mayLook(map(), at("303"))).toBe(true);
    expect(mayLook(map(), at("319"))).toBe(true);
    expect(mayLook(map(), at("343"))).toBe(true);
    expect(mayLook(map(), at("301"))).toBe(false);
  });

  it("a friend's map: only the yard they called on", () => {
    expect(mayLook(map(FRIEND), at("303"))).toBe(true);
    expect(mayLook(map(FRIEND), at("319"))).toBe(false);
    expect(mayLook(map(FRIEND), at("343"))).toBe(false);
  });
});

describe("the View's buttons", () => {
  it("Attack on the own map's open yard; Back to map only on a locked or waiting one", () => {
    expect(lookGo(map(), at("303"))).toBe("Attack");
    expect(lookGo(map(), at("319"))).toBeNull();
    expect(lookGo(map(), at("343"))).toBeNull();
  });

  it("Help attack on the friend's called yard, nothing on any other", () => {
    expect(lookGo(map(FRIEND), at("303"))).toBe("Help attack");
    expect(lookGo(map({ ...FRIEND, call: { baseid: "304", at: NOW } }), at("303"))).toBeNull();
  });
});

describe("the yard scene's target", () => {
  it("an open own yard: its name, damage, Attack; the own pool for the top bar", () => {
    const own = { resources: { r1: 5, r2: 6, r3: 7, r4: 8 } as never, credits: 9 };
    expect(lookTarget(map(), at("303"), own)).toEqual({
      baseid: "303",
      kind: "wild",
      name: "Drift 3",
      attack: null,
      refusal: null,
      own,
      wastelandLook: { owner: null, ownerName: null, title: "Drift 3 · 45% destroyed", line: null, go: "Attack" },
    });
  });

  it("a locked yard says what it waits for, and offers no attack", () => {
    expect(lookTarget(map(), at("319")).wastelandLook).toEqual({
      owner: null,
      ownerName: null,
      title: "Gate 1 · 0% destroyed",
      line: "Clear Drift 3 first.",
      go: null,
    });
    expect(lookTarget(map(), at("343")).wastelandLook?.line).toMatch(/^Opens in /);
  });

  it("a friend's called yard names whose map", () => {
    expect(lookTarget(map(FRIEND), at("303")).wastelandLook).toMatchObject({ owner: 3259, ownerName: "FriendTest1", go: "Help attack" });
    expect(lookMode("FriendTest1")).toBe("Viewing only · FriendTest1's yard");
    expect(lookMode(null)).toBe("Viewing only");
  });

  it("a friend's call row finds the called yard on their map, or none once it is cleared or the call moved", () => {
    expect(calledYard(map(FRIEND), { baseid: "303" })?.baseid).toBe("303");
    expect(calledYard(map(FRIEND), { baseid: "301" })).toBeNull();
    expect(calledYard(map({ ...FRIEND, call: null }), { baseid: "303" })).toBeNull();
  });
});

describe("the View's load", () => {
  it("is drawn with the frost looks", () => {
    const load = wastelandLookLoad({ error: 0, kind: "wastelandView", base: { baseid: "303" }, owner: null, throne: false, status: "open", damage: 45 } as never);
    expect(load).toMatchObject({ baseid: "303", frostmaw: true });
  });
});
