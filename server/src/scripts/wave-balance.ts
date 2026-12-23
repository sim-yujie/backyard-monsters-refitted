/**
 * Wave balance check (beta 12, brukkarg-play): fights a wave event's waves
 * against real yards, offline, with the server's own wave fight
 * (`planWave` + `fightRaid`, as "Next wave" does), and prints how far each
 * yard gets. A wave counts as beaten when any of `--tries` fights (each a
 * different quarter turn and seed) wins; the yard is whole before each wave.
 *
 *   bun src/scripts/wave-balance.ts <yards.jsonl> [--event brukwar] [--tries 4] [--shard 0/4] [--out file.json]
 *
 * `yards.jsonl`: one JSON object per line with `userid`, `th`, `buildingdata`,
 * `academy`, `champion`, `storedata`, `resources` (a main yard as saved).
 * `--waves 10,15,25`: only these waves, each on its own, lost ones before them or not.
 * `--no-catapult`: Brukkarg War's waves without his catapult, for before/after.
 * Touches no database: a tuning aid only.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { defenderForcesOf } from "../game-rules/combat/index.js";
import { fightRaid } from "../services/raids/raidFight.js";
import { waveEventByKey } from "../services/events/waves/waveEvents.js";
import { planWave, waveBeaten } from "../services/events/waves/wavePlan.js";
import type { WaveEventDefinition } from "../services/events/waves/waveTypes.js";

interface YardLine {
  userid: number;
  th: number;
  buildingdata: Record<string, unknown>;
  academy?: unknown;
  champion?: unknown;
  storedata?: unknown;
  resources?: Record<string, number>;
  [key: string]: unknown;
}

const arg = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : fallback;
};

/** Whether the waves come with their catapult shots. */
const CATAPULT = !process.argv.includes("--no-catapult");

/** How far one yard gets: waves beaten in a row, and the share of tries won on each wave fought. */
export const runYard = (event: WaveEventDefinition, yard: YardLine, tries: number, now: number, only: readonly number[] = []) => {
  const defence = defenderForcesOf({ buildingdata: yard.buildingdata, academy: yard.academy, champion: yard.champion, storedata: yard.storedata, now });
  const wins: number[] = [];
  let beaten = 0;
  for (let wave = 1; wave <= event.waves.length; wave += 1) {
    if (only.length > 0 && !only.includes(wave)) continue;
    let won = 0;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const plan = planWave({ event, wave, quarter: attempt % 4, ...(CATAPULT ? { townHall: yard.th } : {}) });
      if (!plan) break;
      const outcome = fightRaid({
        buildingdata: yard.buildingdata as never,
        buildinghealthdata: {},
        resources: (yard.resources ?? {}) as never,
        log: { v: 1, seed: 1_000 + wave * 31 + attempt * 7, events: plan.events },
        defence,
        raidSpawnsUntil: plan.lastSpawnTick,
      });
      if (waveBeaten(outcome)) won += 1;
    }
    wins.push(won / tries);
    if (won === 0 && only.length === 0) break;
    if (won > 0) beaten = wave;
  }
  return { beaten, wins };
};

/**
 * `--probe`: each wave alone at each level 1-6 (rank 0, champions at the
 * same level, Flash's counts), and whether the yard holds it in any of the
 * tries: one line per yard, `pass[wave][level - 1]` 0 or 1. The tuning aid
 * behind `BRUKWAR_STRENGTH` (`data/brukwarWaves.ts`).
 */
const PROBE_SHARES = [100, 70, 50, 35];

const probeYard = (
  event: WaveEventDefinition,
  yard: YardLine,
  tries: number,
  now: number,
  flash: WaveEventDefinition["waves"],
  strength: readonly (readonly number[])[] | null
) => {
  const defence = defenderForcesOf({ buildingdata: yard.buildingdata, academy: yard.academy, champion: yard.champion, storedata: yard.storedata, now });
  return flash.map((groups, index) =>
    (strength ? PROBE_SHARES : [1, 2, 3, 4, 5, 6]).map((step) => {
      // By level (rank 0), or with `--share` at the wave's own strength by share of its counts.
      const [level, rank, champion] = strength ? (strength[index] as [number, number, number]) : [step, 0, step];
      const share = strength ? step : 100;
      const at: WaveEventDefinition = {
        ...event,
        waves: [
          groups.map((group) =>
            group.kind === "creep"
              ? { ...group, level, rank, count: Math.max(1, Math.round((group.count * share) / 100)) }
              : { ...group, level: champion }
          ),
        ],
      };
      for (let attempt = 0; attempt < tries; attempt += 1) {
        const plan = planWave({ event: at, wave: 1, quarter: attempt % 4 })!;
        const outcome = fightRaid({
          buildingdata: yard.buildingdata as never,
          buildinghealthdata: {},
          resources: (yard.resources ?? {}) as never,
          log: { v: 1, seed: 1_000 + index * 31 + attempt * 7, events: plan.events },
          defence,
          raidSpawnsUntil: plan.lastSpawnTick,
        });
        if (waveBeaten(outcome)) return 1;
      }
      return 0;
    })
  );
};

if (import.meta.main && process.argv.includes("--probe")) {
  const { BRUKWAR_FLASH_WAVES, BRUKWAR_STRENGTH } = await import("../services/events/waves/data/brukwarWaves.js");
  const event = waveEventByKey("brukwar")!;
  const strength = process.argv.includes("--share") ? BRUKWAR_STRENGTH : null;
  const [shard, shards] = arg("shard", "0/1").split("/").map(Number);
  const now = Math.floor(Date.now() / 1000);
  readFileSync(process.argv[2], "utf8")
    .split("\n")
    .filter(Boolean)
    .forEach((line, index) => {
      if (index % shards !== shard) return;
      const yard = JSON.parse(line) as YardLine;
      console.log(JSON.stringify({ userid: yard.userid, th: yard.th, pass: probeYard(event, yard, Number(arg("tries", "2")), now, BRUKWAR_FLASH_WAVES, strength) }));
    });
} else if (import.meta.main) {
  const file = process.argv[2];
  const known = waveEventByKey(arg("event", "brukwar"));
  // `--flash`: Brukkarg War's waves as beta 10 shipped them (every wave level 6, rank 3), for before/after.
  const { BRUKWAR_FLASH_WAVES } = await import("../services/events/waves/data/brukwarWaves.js");
  const event = known && process.argv.includes("--flash") ? { ...known, waves: BRUKWAR_FLASH_WAVES } : known;
  if (!file || !event) throw new Error("usage: wave-balance.ts <yards.jsonl> --event <key>");
  const tries = Number(arg("tries", "4"));
  const only = arg("waves", "").split(",").filter(Boolean).map(Number);
  const [shard, shards] = arg("shard", "0/1").split("/").map(Number);
  const now = Math.floor(Date.now() / 1000);
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const results: unknown[] = [];
  lines.forEach((line, index) => {
    if (index % shards !== shard) return;
    const yard = JSON.parse(line) as YardLine;
    const started = Date.now();
    const { beaten, wins } = runYard(event, yard, tries, now, only);
    const row = { userid: yard.userid, th: yard.th, real: yard.wmi1 ?? null, beaten, wins, ms: Date.now() - started };
    results.push(row);
    console.log(JSON.stringify(row));
  });
  const out = arg("out", "");
  if (out) writeFileSync(out, JSON.stringify(results));
}
