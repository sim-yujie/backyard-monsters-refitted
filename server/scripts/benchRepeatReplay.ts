/**
 * A Repeat attack's server time, patch 9.4's end check against patch 9.5's
 * (`cheapWatch`), and the same battle with no end check at all ("plain", the
 * floor: what 9.3 paid). Prints ms per 1,000 battle ticks over real-style
 * Repeat battles and over the ones that run to the 33,600-tick cap, and
 * checks every outcome is the same both ways.
 *
 *   bun scripts/benchRepeatReplay.ts [battles=30] [runs=3]
 */
import { deepStrictEqual } from "node:assert";
import { cheapWatch, replayAbandonedAttack } from "../src/services/base/combat/abandonedAttack.js";
import { frozen94Watch, realStyleRepeat } from "../src/testing/repeatBattles.js";

/** The engine's own end: the 300 s countdown and the 120 s grace after it, in ticks. */
const HARD_RETREAT = (300 + 120) * 80;

const battles = Number(process.argv[2] ?? 30);
const runs = Number(process.argv[3] ?? 3);

const fastest = <T>(run: () => T): [number, T] => {
  let best = Infinity;
  let out: T | undefined;
  for (let at = 0; at < runs; at++) {
    const started = performance.now();
    out = run();
    best = Math.min(best, performance.now() - started);
  }
  return [best, out as T];
};

type Totals = { ticks: number; v94: number; v95: number; plain: number };
const all: Totals = { ticks: 0, v94: 0, v95: 0, plain: 0 };
const capped: Totals = { ticks: 0, v94: 0, v95: 0, plain: 0 };

for (let index = 0; index < battles; index++) {
  const { name, input } = realStyleRepeat(index);
  const [v94, before] = fastest(() => replayAbandonedAttack(input, frozen94Watch));
  const [v95, after] = fastest(() => replayAbandonedAttack(input, cheapWatch));
  deepStrictEqual(after, before, `${name}: the outcome changed`);
  const [plain] = fastest(() => replayAbandonedAttack({ ...input, fightOn: false, tick: before.tick }));
  for (const totals of before.tick === HARD_RETREAT ? [all, capped] : [all]) {
    totals.ticks += before.tick;
    totals.v94 += v94;
    totals.v95 += v95;
    totals.plain += plain;
  }
  console.log(
    `${name.padEnd(40)} tick ${String(before.tick).padStart(6)}  9.4 ${v94.toFixed(0).padStart(5)} ms  9.5 ${v95
      .toFixed(0)
      .padStart(5)} ms  plain ${plain.toFixed(0).padStart(5)} ms`
  );
}

const line = (label: string, totals: Totals) =>
  console.log(
    `${label}: ms per 1k ticks  9.4 ${((totals.v94 / totals.ticks) * 1000).toFixed(2)}  9.5 ${(
      (totals.v95 / totals.ticks) *
      1000
    ).toFixed(2)}  plain ${((totals.plain / totals.ticks) * 1000).toFixed(2)}`
  );
line(`all ${battles} battles, outcomes identical`, all);
if (capped.ticks > 0) line(`the ${capped.ticks / HARD_RETREAT} that ran to the 33,600-tick cap`, capped);
