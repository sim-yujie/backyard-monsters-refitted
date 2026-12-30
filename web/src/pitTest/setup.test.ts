import { describe, expect, it } from "vitest";
import { compoundRoom, HALLS } from "./players";
import {
  armyOf, clearArmy, fillArmy, fillRest, freshSetup, loadSetup, mostOf, pickHall, refusalOf, roomOf, roomUsed,
  saveSetup, setCompoundCount, setCompoundLevel, setCount, setMonster, typeRoom,
} from "./setup";

const memory = (): Storage => {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } as Storage;
};

describe("The Pit test page's player", () => {
  it("holds the biggest Compound in full and the extra ones by their own row", () => {
    expect(compoundRoom([4])).toBe(780);
    expect(compoundRoom([4, 4])).toBe(1280);
    expect(compoundRoom([2, 5])).toBe(1140 + 300);
    expect(compoundRoom([6, 6, 6, 6])).toBe(1820 + 3 * 900);
  });

  it("fills in each hall's Compounds: 1 at UH3, 2 at UH4-6, 3 at UH7-8, 4 at UH9-10", () => {
    expect(HALLS.map((hall) => freshSetup(1, hall).compounds.length)).toEqual([1, 2, 2, 2, 3, 3, 4, 4]);
  });

  it("starts every hall with an army that fits, and never Gobbard by himself", () => {
    for (const hall of HALLS) {
      for (const kind of ["usual", "noBalthazar", "strongest"] as const) {
        const setup = fillArmy(freshSetup(1, hall), kind);
        expect(refusalOf(setup)).toBeNull();
        expect(armyOf(setup).IC9).toBeUndefined();
        if (kind === "noBalthazar") expect(armyOf(setup).IC5).toBeUndefined();
      }
    }
  });

  it("takes a typed room, and goes back to the Compounds' own when they change or it is emptied", () => {
    const typed = typeRoom(freshSetup(), 900);
    expect(roomOf(typed)).toBe(900);
    expect(roomUsed(typed)).toBeLessThanOrEqual(900);
    expect(roomOf(typeRoom(typed, null))).toBe(1280);
    expect(roomOf(setCompoundCount(typed, 3))).toBe(780 + 500 + 500);
    expect(roomOf(setCompoundLevel(typed, 1, 1))).toBe(780 + 200);
  });

  it("never picks more than fits, fills the rest, clears, and drops a monster that is locked again", () => {
    let setup = setCount(clearArmy(freshSetup()), "IC5", 10);
    expect(roomUsed(setup)).toBe(400);
    setup = fillRest(setup, "IC1");
    expect(setup.army.IC1).toBe(Math.floor(880 / 15));
    expect(mostOf(setup, "IC2")).toBe(0);
    expect(setCount(setup, "IC5", 9999).army.IC5).toBe(10);
    expect(armyOf(setMonster(setup, "IC5", { on: false }))).toEqual({ IC1: 58 });
    expect(refusalOf(clearArmy(setup))).toBe("Pick some monsters");
  });

  it("switches Gobbard on by hand", () => {
    const setup = fillRest(setMonster(clearArmy(freshSetup()), "IC9", { on: true }), "IC9");
    expect(armyOf(setup)).toEqual({ IC9: 16 });
  });

  it("remembers the last setup, and shrugs off a broken one", () => {
    const store = memory();
    const setup = setCount(clearArmy({ ...pickHall(freshSetup(), 7), floor: 14 }), "IC7", 3);
    saveSetup(setup, store);
    const back = loadSetup(store);
    expect(back.floor).toBe(14);
    expect(back.hall).toBe(7);
    expect(armyOf(back)).toEqual({ IC7: 3 });
    store.setItem("bymr.pitTest.setup", "{oops");
    expect(loadSetup(store)).toEqual(freshSetup());
  });
});
