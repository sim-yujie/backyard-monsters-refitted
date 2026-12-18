/**
 * The 17 Dec 2026 15:04 UTC pile-up, on this PC (desk card replay-pileup1):
 * Repeat attacks keep both battle workers busy while players' attack saves
 * time out at 5 s and are sent again every 5-10 s. Runs the server's own
 * replay modules (the warm pool of 2, the door for attacks started at will)
 * in one Bun process, as the server does, and drives them the way the routes
 * do; no HTTP, no database: the pile-up is all in the pool.
 *
 * - `old`: a save's replay as before the fix, `replayAbandonedInWorker(input, 5 s)`,
 *   stopped (its worker replaced) at 5 s.
 * - `new`: `replayForSave`, the battle fights on to the 20 s hard limit and a
 *   resend of the same save joins it or takes its kept answer.
 *
 * Repeat players loop: the door (`reserveReplaySlot`, 15 s), the plan check
 * (10 s) and the landing (20 s), as `autoAttack.ts` does. Savers come in one
 * after another; a timed-out save is sent again after 4 s (the client's
 * resend), then on "Try again" every 1-6 s more, up to 2 minutes.
 *
 * The live box's battles took 2-14 s (17 Dec logs: Repeat "land" 0.4-13.7 s),
 * many times this PC's: pin the run to one core (`taskset -c 0`) and keep the
 * main thread busy a share of the time (`busy`), as the server's requests do;
 * the workers run at nice +10 under it, as on the live box.
 *
 *   DB_NAME=replay_pileup_db REDIS_URL=redis://localhost:6379/7 \
 *     taskset -c 0 bun scripts/replayPileupLoad.ts <old|new> [seconds=120] [repeaters=4] [savers=7] [busy=0.5]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AbandonedInput } from "../src/services/base/combat/abandonedAttack.js";
import * as runner from "../src/services/base/combat/replayRunner.js";
import { goldenRepeats, realStyleRepeat } from "../src/testing/repeatBattles.js";

const mode = process.argv[2];
if (mode !== "old" && mode !== "new") throw new Error("mode: old or new");
const seconds = Number(process.argv[3] ?? 120);
const repeaters = Number(process.argv[4] ?? 4);
const savers = Number(process.argv[5] ?? 7);
const busy = Number(process.argv[6] ?? 0.5);

const PLAN_CHECK_DEADLINE_MS = 10_000;
const LANDING_DEADLINE_MS = runner.FINALISE_REPLAY_DEADLINE_MS;
const CLIENT_RESEND_MS = 4_000;
const GIVE_UP_MS = 120_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let seed = 20261217;
const random = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

/** The server's requests: the main thread busy `busy` of the time, in 20 ms slices. */
const burn = (): void => {
  if (busy <= 0) return;
  const until = performance.now() + 20;
  while (performance.now() < until) {
    /* a request's work */
  }
  setTimeout(burn, (20 * (1 - busy)) / busy);
};

// Battles. Repeat: real-style camps and the heaviest golden replays, fought on.
const golden = goldenRepeats();
const heavyGolden = golden.filter((battle) => /mixed-waves|pokey-rush|maze|korath-and-krallen|abilities/.test(battle.name));
const repeatBattle = (n: number): AbandonedInput => {
  const base = n % 2 === 0 ? realStyleRepeat(n).input : heavyGolden[n % heavyGolden.length]!.input;
  return { ...base, log: { ...base.log, seed: 900_000 + n } };
};

// Saves: a final save's battle (stops at the save's tick), each a different attack (seed).
const SANDBOX = fileURLToPath(new URL("../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
const sandboxSave = (n: number): AbandonedInput => ({
  defender: { type: "tribe", buildingdata: sandbox.buildingdata, buildinghealthdata: {}, resources: sandbox.resources },
  attacker: { academy: { C1: { level: 3 } }, champion: [{ t: 5, l: 5, hp: 62000, status: 0 }] as never, siege: null },
  log: {
    v: 1,
    seed: 1_834_027_731 + n,
    events: [
      { kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 300 }, champion: { t: 5, l: 5 } },
      { kind: "bomb", t: 800, x: 180, y: -480, id: "pb1" },
    ],
  } as never,
  tick: 20_000,
  declareWar: false,
  playerLevel: 40,
  left: false,
});
const saveBattle = (n: number): AbandonedInput => {
  if (n % 2 === 0) return sandboxSave(n);
  const base = heavyGolden[n % heavyGolden.length]!.input;
  const lastT = Math.max(...base.log.events.map((event) => event.t));
  return { ...base, fightOn: false, tick: lastT + 4_000, log: { ...base.log, seed: 700_000 + n } };
};

const save = async (input: AbandonedInput): Promise<string> => {
  if (mode === "old") {
    await runner.replayAbandonedInWorker(input, runner.SAVE_REPLAY_DEADLINE_MS);
    return "fresh";
  }
  const { claim } = await runner.replayForSave(input, runner.SAVE_REPLAY_DEADLINE_MS, (deadlineMs) =>
    runner.replayAbandonedInWorker(input, deadlineMs)
  );
  return claim;
};

const isTimeout = (err: unknown) => err instanceof Error && err.name === "ReplayTimeoutError";

const repeatStats = { landed: 0, busy: 0, timeouts: 0, ms: [] as number[] };
const saverStats: {
  n: number;
  attempts: number;
  timeouts: number;
  ms: number | null;
  claim: string | null;
}[] = [];

const repeatLoop = async (who: number, end: number): Promise<void> => {
  let n = who * 1000;
  while (Date.now() < end) {
    const asked = Date.now();
    const release = await runner.reserveReplaySlot(runner.REPEAT_QUEUE_WAIT_MS, { kind: "repeat", who });
    if (!release) {
      repeatStats.busy++;
      await sleep(2_000);
      continue;
    }
    try {
      n++;
      await runner.replayAbandonedInWorker(repeatBattle(n), PLAN_CHECK_DEADLINE_MS);
      await runner.replayAbandonedInWorker(repeatBattle(n + 500), LANDING_DEADLINE_MS);
      repeatStats.landed++;
      repeatStats.ms.push(Date.now() - asked);
    } catch (err) {
      if (!isTimeout(err)) throw err;
      repeatStats.timeouts++;
    } finally {
      release();
    }
    // The page asks for the next one.
    await sleep(300 + random() * 700);
  }
};

const saverRun = async (n: number): Promise<void> => {
  const input = saveBattle(n);
  const stats = { n, attempts: 0, timeouts: 0, ms: null as number | null, claim: null as string | null };
  saverStats.push(stats);
  const started = Date.now();
  while (Date.now() - started < GIVE_UP_MS) {
    stats.attempts++;
    try {
      stats.claim = await save(input);
      stats.ms = Date.now() - started;
      return;
    } catch (err) {
      if (!isTimeout(err)) throw err;
      stats.timeouts++;
    }
    await sleep(stats.attempts === 1 ? CLIENT_RESEND_MS : 1_000 + random() * 5_000);
  }
};

const main = async (): Promise<void> => {
  runner.warmReplayPool();
  await sleep(2_000);
  burn();
  const before = runner.replayLoad();
  const started = Date.now();
  const end = started + seconds * 1_000;
  const loops = Array.from({ length: repeaters }, (_, at) => repeatLoop(5_000 + at, end));
  // Savers come in through the busy minutes, one every few seconds.
  const saves: Promise<void>[] = [];
  const gap = Math.max(1, Math.floor((seconds * 1_000 * 0.6) / Math.max(1, savers)));
  for (let at = 0; at < savers; at++) {
    await sleep(at === 0 ? 3_000 : gap);
    saves.push(saverRun(at));
  }
  await Promise.all([...loops, ...saves]);
  const after = runner.replayLoad();
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
  };
  const saved = saverStats.filter((stats) => stats.ms !== null).map((stats) => stats.ms!);
  const summary = {
    mode,
    seconds,
    repeaters,
    savers,
    busy,
    wallS: Math.round((Date.now() - started) / 1000),
    workerRestarts: after.replaced.timeout - before.replaced.timeout,
    workersSpawned: after.spawned - before.spawned,
    saveTimeouts: saverStats.reduce((sum, stats) => sum + stats.timeouts, 0),
    saveAttempts: saverStats.reduce((sum, stats) => sum + stats.attempts, 0),
    saved: saved.length,
    gaveUp: saverStats.length - saved.length,
    timeToSaveMs: { median: median(saved), max: saved.length ? Math.max(...saved) : null },
    repeat: {
      landed: repeatStats.landed,
      busy: repeatStats.busy,
      timeouts: repeatStats.timeouts,
      medianMs: median(repeatStats.ms),
    },
    ...(mode === "new" && { shared: after.saves }),
  };
  for (const stats of saverStats.sort((a, b) => a.n - b.n))
    console.log(
      `saver ${stats.n}: ${stats.attempts} sends, ${stats.timeouts} timeouts, ${
        stats.ms === null ? "gave up" : `saved after ${(stats.ms / 1000).toFixed(1)} s (${stats.claim})`
      }`
    );
  console.log(JSON.stringify(summary));
  process.exit(0);
};

await main();
