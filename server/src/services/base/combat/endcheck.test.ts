import { terminalSnapshot } from "./endcheck.snapshots.js";
import { expect, test } from "bun:test";
import { replayAbandonedAttack, type AbandonedInput } from "./abandonedAttack.js";
import { replayAbandonedAttack as frozen } from "./abandonedAttack.frozen.js";
import { goldenCases, randomCase } from "./endcheck.cases.js";

/**
 * The battle without `harvesterLoss` and `felled`, notes on it the frozen copy never made
 * (which producer gave what of the loss, how many buildings fell): everything
 * the battle did must still be the frozen one's.
 */
const replayed = (input: AbandonedInput) => {
  const { harvesterLoss: _note, felled: _felled, ...battle } = replayAbandonedAttack(input);
  return battle;
};

for (const { name, input, fixture } of goldenCases) {
  if (fixture.raid) continue;
  test(`Repeat end differential: golden ${name}`, () => {
    expect(replayed(input)).toEqual(frozen(input));
    expect(terminalSnapshot(input, false)).toEqual(
      terminalSnapshot(input, true),
    );
  }, 120000);
}
test("Repeat end differential: 128 seeded battles, whole and legacy HP", () => {
  for (let seed = 1; seed <= 128; seed++) {
    const input = randomCase(seed);
    expect(replayed(input)).toEqual(frozen(input));
    expect(terminalSnapshot(input, false)).toEqual(
      terminalSnapshot(input, true),
    );
  }
}, 120000);
test("Repeat end differential: empty log reaches the 33,600 cap", () => {
  const input = { ...randomCase(16), declareWar: true };
  const result = replayed(input);
  expect(result.tick).toBe(33600);
  expect(result).toEqual(frozen(input));
});
for (const legacy of [true, false])
  for (const split of [true, false]) {
    test(`Repeat full outcome: ${split ? "split births" : "zombie raises"}, legacy=${legacy}`, () => {
      const input = randomCase(2);
      input.defender.buildingdata = {
        "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
        "2": { id: 2, t: 20, l: 6, X: 100, Y: 0 },
        "3": { id: 3, t: 20, l: 6, X: 0, Y: 100 },
        "5": { id: 5, t: 20, l: 6, X: 100, Y: 100 },
        "4": { id: 4, t: 1, l: 1, X: 150, Y: 150 },
      };
      input.defender.buildinghealthdata = {};
      input.attacker.academy = {
        C6: { level: 6 },
        C16: { level: 4 },
        C19: { level: 2 },
        C17: { level: 3 },
      };
      input.log = {
        v: 1,
        seed: split ? 3 : 2,
        events: [
          {
            kind: "fling",
            t: 0,
            x: 150,
            y: 150,
            r: 0,
            monsters: split ? { C17: 1 } : { C6: 8, C16: 6, C19: 1 },
          },
        ],
      };
      input.wholeHealth = !legacy;
      input.wholeZombieHealth = !legacy;
      expect(replayed(input)).toEqual(frozen(input));
      expect(terminalSnapshot(input, false)).toEqual(
        terminalSnapshot(input, true),
      );
    });
  }
