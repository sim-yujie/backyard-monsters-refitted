import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { replayAbandonedAttack } from "./abandonedAttack.js";
import { ReplayTimeoutError } from "./replayErrors.js";
import { ReplayPool } from "./replayPool.js";
import { REPLAY_HARD_LIMIT_MS, replayAbandonedInWorker, replayForSave, replayLoad, type ReplayJob } from "./replayRunner.js";
import { SharedReplays, replayKeyOf } from "./sharedReplay.js";

/**
 * A slow save's battle fights on past the save's wait, and a resend of the
 * same save takes its answer (desk card replay-pileup1, 17 Dec 2026).
 */

const later = <T>(ms: number, value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe("SharedReplays", () => {
  const shared = () => new SharedReplays<{ n: number }>({ keepMs: 1_000, maxKept: 2 });

  test("a battle past the save's wait goes on, and the resend takes its answer instead of fighting again", async () => {
    const replays = shared();
    let fought = 0;
    const start = () => {
      fought++;
      return later(150, { n: fought });
    };
    const caught = await replays.run("save-a", start, 50).catch((err: unknown) => err);
    expect(caught).toBeInstanceOf(ReplayTimeoutError);
    expect((caught as ReplayTimeoutError).deadlineMs).toBe(50);
    expect(replays.fighting).toBe(1);
    // Resent while it still fights: joins it.
    expect(await replays.run("save-a", start, 1_000)).toEqual({ value: { n: 1 }, claim: "joined" });
    // Resent again after it ended: the kept answer, at once.
    expect(await replays.run("save-a", start, 1)).toEqual({ value: { n: 1 }, claim: "kept" });
    expect(fought).toBe(1);
    expect(replays.counts).toMatchObject({ fresh: 1, joined: 1, kept: 1, gaveUp: 1, failed: 0 });
  });

  test("copies of one save at once start one battle", async () => {
    const replays = shared();
    let fought = 0;
    const start = () => {
      fought++;
      return later(50, { n: fought });
    };
    const answers = await Promise.all([1, 2, 3].map(() => replays.run("save-a", start, 1_000)));
    expect(fought).toBe(1);
    expect(answers.map((answer) => answer.claim).sort()).toEqual(["fresh", "joined", "joined"]);
    expect(answers.every((answer) => answer.value.n === 1)).toBe(true);
  });

  test("another save never gets this one's answer", async () => {
    const replays = shared();
    let fought = 0;
    const start = () => {
      fought++;
      return later(10, { n: fought });
    };
    expect((await replays.run("save-a", start, 1_000)).value.n).toBe(1);
    expect(await replays.run("save-b", start, 1_000)).toEqual({ value: { n: 2 }, claim: "fresh" });
    expect(fought).toBe(2);
  });

  test("a failed battle is not kept: the next copy fights it afresh", async () => {
    const replays = shared();
    let fought = 0;
    const start = () => {
      fought++;
      return fought === 1 ? Promise.reject(new ReplayTimeoutError(REPLAY_HARD_LIMIT_MS)) : later(10, { n: fought });
    };
    expect(await replays.run("save-a", start, 1_000).catch((err: unknown) => err)).toBeInstanceOf(ReplayTimeoutError);
    expect(replays.counts.failed).toBe(1);
    expect(await replays.run("save-a", start, 1_000)).toEqual({ value: { n: 2 }, claim: "fresh" });
  });

  test("a battle nobody waits on any more that fails is heard by no one, and is forgotten", async () => {
    const replays = shared();
    const caught = await replays
      .run("save-a", () => sleep(80).then(() => Promise.reject(new Error("worker crashed"))), 10)
      .catch((err: unknown) => err);
    expect(caught).toBeInstanceOf(ReplayTimeoutError);
    await sleep(120);
    expect(replays.fighting).toBe(0);
    expect(replays.kept).toBe(0);
  });

  test("an answer is kept for keepMs, and only the newest maxKept", async () => {
    const replays = new SharedReplays<{ n: number }>({ keepMs: 60, maxKept: 2 });
    let fought = 0;
    const start = () => later(1, { n: ++fought });
    for (const key of ["a", "b", "c"]) await replays.run(key, start, 1_000);
    await sleep(5);
    expect(replays.kept).toBe(2);
    // "a" was the oldest: dropped; "c" is kept.
    expect((await replays.run("a", start, 1_000)).claim).toBe("fresh");
    expect((await replays.run("c", start, 1_000)).claim).toBe("kept");
    await sleep(120);
    expect(replays.kept).toBe(0);
    expect((await replays.run("c", start, 1_000)).claim).toBe("fresh");
  });
});

describe("replayKeyOf", () => {
  test("the same input, built twice, has the same key; any difference the worker would see, another", () => {
    const input = () => ({ kind: "abandoned", input: { tick: 900, log: { seed: 7, events: [{ t: 1 }] }, left: false } });
    expect(replayKeyOf(input())).toBe(replayKeyOf(input()));
    const left = input();
    left.input.left = true;
    expect(replayKeyOf(left)).not.toBe(replayKeyOf(input()));
    const event = input();
    event.input.log.events[0]!.t = 2;
    expect(replayKeyOf(event)).not.toBe(replayKeyOf(input()));
    // What JSON would blur, the structured clone the worker gets does not.
    expect(replayKeyOf({ a: undefined })).not.toBe(replayKeyOf({}));
    expect(replayKeyOf({ a: Number.NaN })).not.toBe(replayKeyOf({ a: null }));
  });
});

/**
 * A worker module written at test time (as `replayRunner.test.ts` does): it
 * busy-waits `input.ms`, then answers how many battles it has fought, so a
 * test can tell a kept worker from a replaced one.
 */
const WORKER_DIR = mkdtempSync(join(tmpdir(), "bymr-shared-replay-"));
const SLOW_WORKER = pathToFileURL(join(WORKER_DIR, "slow.js"));
writeFileSync(
  fileURLToPath(SLOW_WORKER),
  [
    "let fought = 0;",
    "self.onmessage = (event) => {",
    "  const { id, job } = event.data;",
    "  const until = Date.now() + job.input.ms;",
    "  while (Date.now() < until) {}",
    "  fought++;",
    "  self.postMessage({ ok: true, kind: 'abandoned', result: { ms: job.input.ms, fought }, id, heap: 0 });",
    "};",
    "self.postMessage({ ready: true });",
  ].join("\n")
);

describe("a save's battle on a real worker pool", () => {
  const HARD_LIMIT = 600;
  const WAIT = 100;
  const setup = () => {
    const pool = new ReplayPool({ workerUrl: SLOW_WORKER, size: 1, maxJobs: 1_000, maxHeapBytes: 1e12 });
    pool.warm();
    const replays = new SharedReplays<{ ms: number; fought: number }>({ keepMs: 5_000, maxKept: 8 });
    const save = (ms: number) => {
      const job = { kind: "abandoned", input: { ms } } as unknown as ReplayJob;
      return replays.run(
        replayKeyOf(job),
        () => pool.run(job, Math.max(WAIT, HARD_LIMIT)).then((reply) => reply.result as unknown as { ms: number; fought: number }),
        WAIT
      );
    };
    return { pool, save };
  };

  test(
    "past the save's wait the battle finishes on the same worker, and the resend takes it",
    async () => {
      const { pool, save } = setup();
      try {
        expect(await save(300).catch((err: unknown) => err)).toBeInstanceOf(ReplayTimeoutError);
        // Not stopped at the save's wait.
        expect(pool.replaced.timeout).toBe(0);
        expect(pool.fighting).toBe(1);
        await sleep(400);
        const resend = await save(300);
        expect(resend.claim).toBe("kept");
        expect(resend.value).toEqual({ ms: 300, fought: 1 });
        expect(pool.replaced.timeout).toBe(0);
        expect(pool.spawned).toBe(1);
      } finally {
        pool.close();
      }
    },
    10_000
  );

  test(
    "a battle past the hard limit has its worker replaced, and is not kept",
    async () => {
      const { pool, save } = setup();
      try {
        expect(await save(1_500).catch((err: unknown) => err)).toBeInstanceOf(ReplayTimeoutError);
        await sleep(HARD_LIMIT + 100);
        expect(pool.replaced.timeout).toBe(1);
        expect(pool.spawned).toBe(2);
        // The next copy fights it afresh on the new worker.
        const again = await save(50).catch((err: unknown) => err);
        expect(again).toEqual({ value: { ms: 50, fought: 1 }, claim: "fresh" });
      } finally {
        pool.close();
      }
    },
    10_000
  );
});

const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
/** Three hundred Pokeys and a champion on the sandbox yard (as `replayRunner.test.ts`): a heavy battle. */
const heavyInput = () => ({
  defender: {
    type: "tribe",
    buildingdata: sandbox.buildingdata,
    buildinghealthdata: {},
    resources: { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 },
  },
  attacker: { academy: { C1: { level: 3 } }, champion: [{ t: 5, l: 5, hp: 62000, status: 0 }] as never, siege: null },
  log: {
    v: 1,
    seed: 1834027731,
    events: [
      { kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 300 }, champion: { t: 5, l: 5 } },
      { kind: "bomb", t: 800, x: 180, y: -480, id: "pb1" },
    ],
  } as never,
  tick: 20_000,
  declareWar: false,
  playerLevel: 40,
});

describe("replayForSave on the server's own pool", () => {
  test(
    "a save that gave up leaves its battle fighting; the resend gets the same outcome the replay gives inline, from one battle",
    async () => {
      const before = replayLoad();
      let fights = 0;
      const fight = (deadlineMs: number) => {
        fights++;
        return replayAbandonedInWorker(heavyInput(), deadlineMs);
      };
      expect(await replayForSave(heavyInput(), 20, fight).catch((err: unknown) => err)).toBeInstanceOf(ReplayTimeoutError);
      const resend = await replayForSave(heavyInput(), 60_000, fight);
      expect(["joined", "kept"]).toContain(resend.claim);
      expect(resend.outcome).toEqual(replayAbandonedAttack(heavyInput()));
      expect(fights).toBe(1);
      const after = replayLoad();
      expect(after.replaced.timeout).toBe(before.replaced.timeout);
      // Each caller has its own copy: changing one leaves the kept answer as it was.
      resend.outcome.damage = -1;
      const third = await replayForSave(heavyInput(), 1, fight);
      expect(third.claim).toBe("kept");
      expect(third.outcome.damage).not.toBe(-1);
    },
    60_000
  );
});
