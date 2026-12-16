import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { WastelandAttackStart, WastelandLanded } from "@/api/wastelandAttack";
import { handToRoom, roomOpening, takeRoomEntry } from "./roomEntry";
import { noteWastelandLanded, takeWastelandReturn, wastelandAttacker, wastelandReturnEntry } from "./wastelandAttack";

/**
 * A player sees only their OWN Frozen Wasteland, plus the yard a friend
 * called them to help on (owner, 16 Dec 2026: "Don't let players see other
 * players' Frozen Wasteland. They currently can see by clicking help,
 * exiting, which then points to the helpee's yard"). Home from a help, won,
 * lost or left, the room opens on the helper's own map; back from a friend's
 * called yard's View, on the own map with that one yard's card.
 */

/** An own main yard that can attack: a ready Flinger and monsters housed. */
const ownYard = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "1",
    basesaveid: 1,
    buildingdata: { "8": { X: 210, Y: 375, l: 3, t: 5, id: 8 } },
    buildinghealthdata: {},
    monsters: { housed: { C12: 20 } },
    academy: { C12: { level: 5 } },
  }) as unknown as BaseLoadResponse;

const startOf = (owner: number | null, ownerName?: string): WastelandAttackStart =>
  ({
    error: 0,
    kind: "wasteland",
    attackid: 77,
    base: { baseid: "305", worldsize: [800, 800], buildingdata: {}, buildinghealthdata: {}, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } },
    defenderforces: {},
    attackeracademy: {},
    currenttime: 1_700_000_000,
    owner,
    ...(ownerName && { ownerName }),
    throne: false,
  }) as unknown as WastelandAttackStart;

const landedOf = (change: Partial<WastelandLanded> = {}): WastelandLanded =>
  ({ baseid: "305", owner: 7, damage: 89, capped: true, cleared: false, throneCleared: false, helperShiny: 5, ...change }) as WastelandLanded;

const attack = async (owner: number | null, ownerName?: string): Promise<void> => {
  await wastelandAttacker({
    save: ownYard,
    notice: vi.fn(),
    openAttack: vi.fn(),
    start: async () => startOf(owner, ownerName),
  })("305", owner);
};

afterEach(() => {
  takeWastelandReturn();
  takeRoomEntry();
});

describe("home from a Wasteland attack: always the player's own map", () => {
  it("a help on a friend's yard that landed: the own map, the landing's word naming the friend", async () => {
    await attack(7, "pal");
    noteWastelandLanded(landedOf());
    const back = takeWastelandReturn();
    expect(back).toMatchObject({ help: true, ownerName: "pal" });
    const save = ownYard();
    const entry = wastelandReturnEntry(save, back!);
    expect(entry.owner).toBeNull();
    expect(entry.save).toBe(save);
    expect(entry.notice).toContain("pal");
    expect(entry.notice).toContain("+5 Shiny for helping.");
  });

  it("a help that dealt a little: the own map, the word naming whose yard it was", async () => {
    await attack(7, "pal");
    noteWastelandLanded(landedOf({ capped: false, damage: 6, helperShiny: 0 }));
    expect(wastelandReturnEntry(null, takeWastelandReturn()!).notice).toBe("pal's yard 6% destroyed. The damage stays.");
    await attack(7);
    noteWastelandLanded(landedOf({ capped: false, damage: 30, helperShiny: 5 }));
    expect(wastelandReturnEntry(null, takeWastelandReturn()!).notice).toBe("Your friend's yard 30% destroyed. +5 Shiny for helping.");
  });

  it("a help retreated or left before anything landed: the own map, no word", async () => {
    await attack(7, "pal");
    const back = takeWastelandReturn();
    expect(wastelandReturnEntry(null, back!)).toEqual({ save: null, notice: null, owner: null });
  });

  it("an attack on the own map: the own map again", async () => {
    await attack(null);
    noteWastelandLanded(landedOf({ owner: null, capped: false, damage: 40, helperShiny: 0 }));
    const back = takeWastelandReturn();
    expect(back?.help).toBe(false);
    const entry = wastelandReturnEntry(null, back!);
    expect(entry.owner).toBeNull();
    expect(entry.notice).toBe("Yard 40% destroyed. The damage stays.");
  });

  it("is taken once: nothing after any other attack", async () => {
    await attack(7, "pal");
    expect(takeWastelandReturn()).not.toBeNull();
    expect(takeWastelandReturn()).toBeNull();
  });
});

describe("what the map room opens on", () => {
  it("the own map, nothing picked, from the portal", () => {
    expect(roomOpening({ save: null, notice: null, owner: null })).toEqual({ pick: null, friend: null });
    expect(roomOpening(null)).toEqual({ pick: null, friend: null });
  });

  it("back from an own yard's View: the own map, that yard's card", () => {
    expect(roomOpening({ save: null, notice: null, owner: null, pick: "304" })).toEqual({ pick: "304", friend: null });
  });

  it("back from a friend's called yard's View: the own map with that one yard's card, never their map", () => {
    handToRoom({ save: null, notice: null, owner: 7, pick: "305" });
    // The friend's baseid is of their map: it picks nothing on the own one.
    expect(roomOpening(takeRoomEntry())).toEqual({ pick: null, friend: 7 });
  });
});
