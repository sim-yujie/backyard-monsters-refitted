/** Run: NODE_OPTIONS=--no-webstorage bun src/services/base/combat/endcheck.bench.ts */
import { performance } from "node:perf_hooks";
import { replayAbandonedAttack as after } from "./abandonedAttack.js";
import { replayAbandonedAttack as before } from "./abandonedAttack.frozen.js";
import { goldenCases } from "./endcheck.cases.js";
const base = goldenCases.find((c) => c.name === "pokey-rush.json")!.input;
// A pending second event keeps the Repeat alive for all 33,600 ticks.
// The Pokey golden army fights the sandbox; both paths use the same engine
// to isolate end-check cost (including full reporting in the frozen path).
const input = {
  ...base,
  declareWar: true,
  fallenBefore: [],
  log: {
    ...base.log,
    events: [
      ...base.log.events,
      { kind: "retreat" as const, t: 33600 },
    ],
  },
};
const samples = { before: [] as number[], after: [] as number[] };
for (let run = 0; run < 6; run++) {
  for (const [name, replay] of run % 2
    ? ([
        ["after", after],
        ["before", before],
      ] as const)
    : ([
        ["before", before],
        ["after", after],
      ] as const)) {
    const start = performance.now();
    const result = replay(input);
    const elapsed = performance.now() - start;
    if (result.tick !== 33600) throw new Error(`Ended at ${result.tick}`);
    if (run) samples[name].push(elapsed / 33.6);
  }
}
for (const name of ["before", "after"] as const) {
  samples[name].sort((a, b) => a - b);
  console.log(
    `${name}: ${samples[name][2]!.toFixed(3)} ms / 1k ticks (median of 5; 33,600 ticks)`,
  );
}
