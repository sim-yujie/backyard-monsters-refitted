import { expect, it } from "vitest";
import type { PracticeCell, PracticeView } from "@/api/dominionTypes";
import { attackRefusal, attackShortcut } from "./attackAccess";

const wild: PracticeCell = {
  id: 0, x: 0, y: 0, kind: "wild", name: "Kozu", mine: false, inRange: true, damage: 0,
  shieldUntil: 0, repairAt: 0, captureCost: 500_000, canCapture: false, kit: 0,
};
const trainer = { ...wild, id: 1, x: 1, name: "Legionnaire · Training camp" };
const state = { cells: [wild, trainer], now: 50, day: 1, endsAt: 100, attacksLeft: 3 } as PracticeView;

it("offers no shortcut to a camp or a rival", () => {
  expect(attackShortcut(state)).toBeUndefined();
  expect(attackShortcut({ ...state, day: 5, cells: [wild, { ...wild, id: 2, kind: "main" }] })).toBeUndefined();
});

it("lets a disconnected player recover the last reserved attack even with no budget remaining", () => {
  const view = { ...state, attacksLeft: 0, attack: { cell: 0, yard: wild, events: [], tick: 0 } } as unknown as PracticeView;
  expect(attackShortcut(view)?.label).toBe("Return to battle");
  expect(attackRefusal(view, { ...wild, battleEndsAt: 60 })).toBeNull();
  expect(attackRefusal(view, trainer)).toContain("current battle");
});
