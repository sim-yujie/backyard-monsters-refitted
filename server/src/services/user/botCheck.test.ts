import { afterEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Context } from "koa";

import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The in-game check (#273): the patterns that ask for it, the check the
 * server makes and marks, the wait after wrong answers, the player reading as
 * offline while it waits, and the review log.
 *
 * Runs the real middleware, controllers and services over an in-memory Redis
 * whose keys age with the clock, moved by hand.
 */

const redis = memoryRedis();

// `populate` for the stay tap that carries a Yard Planner plan: the tests hand the save in.
mock.module("../../server.js", () => ({ postgres: { em: { populate: async () => {} } }, redis }));

const { realActionTracker } = await import("../../middleware/realAction.js");
const { presence, stayProtected } = await import("../../controllers/maproom/presence.js");
const { botCheck, botCheckAnswer, botCheckForce, devCheckEnabled } = await import(
  "../../controllers/maproom/botCheck.js"
);
const patterns = await import("./botPatterns.js");
const challenge = await import("./botChallenge.js");
const { BOT_CHECK_LOG_KEY, BOT_CHECK_LOG_MAX, BOT_CHECK_LOG_TTL_SECONDS, readBotCheckLog } = await import(
  "./botCheckLog.js"
);
const { ATTACK_ONLINE_SECONDS, CHALLENGE_PENDING_TTL_SECONDS, challengeKey, isPlayerOnline } = await import(
  "./online.js"
);
const { PICTURE_HEIGHT, PICTURE_WIDTH } = await import("./botPicture.js");
const { decodePng } = await import("../../utils/png.js");
const { monsterEntry } = await import("../../game-data/monsterCatalogue.js");

const {
  REGULAR_MIN_GAP_MS,
  REGULAR_RUN_ACTIONS,
  SAME_ROUTE_LIMIT,
  STAY_STREAK_LIMIT,
  regularRun,
} = patterns;
const { COOLDOWN_SECONDS, WRONG_ANSWER_LIMIT, WRONG_ANSWER_WINDOW_SECONDS } = challenge;

const USER = 2505;
const T0 = 1_900_000_000;
/** The clock, milliseconds. */
let clockMs = T0 * 1000;
const atMs = (ms: number) => {
  clockMs = ms;
  setSystemTime(new Date(ms));
};
const after = (ms: number) => atMs(clockMs + ms);
const nowSeconds = () => Math.floor(clockMs / 1000);
const track = realActionTracker();

type Body = Record<string, unknown>;

/** One request through the tracker and a controller; returns the answer's body. */
const call = async (route: string, controller: (ctx: Context) => Promise<void> | void, body: Body = {}) => {
  const ctx = {
    method: "POST",
    _matchedRoute: route,
    request: { body },
    authUser: { userid: USER },
  } as unknown as Context;
  await track(ctx, async () => {
    await controller(ctx);
  });
  return ctx.body as Body;
};

const action = (path: string) =>
  call(`/api/:apiVersion/bm/yard/${path}`, (ctx) => {
    ctx.status = 200;
    ctx.body = { error: 0 };
  });
const ping = () => call("/api/:apiVersion/bm/presence", (ctx) => presence(ctx, async () => {}));
const stay = () => call("/api/:apiVersion/bm/presence/stay", (ctx) => stayProtected(ctx, async () => {}));
const readCheck = () => call("/api/:apiVersion/bm/presence/check", (ctx) => botCheck(ctx, async () => {}));
const answer = (challengeId: string, taps: unknown) =>
  call("/api/:apiVersion/bm/presence/check/answer", (ctx) => botCheckAnswer(ctx, async () => {}), {
    challenge: challengeId,
    taps,
  });
const online = () => isPlayerOnline(USER, nowSeconds(), ATTACK_ONLINE_SECONDS);
const pending = async () => (await redis.get(challengeKey(USER))) !== null;

interface Check {
  id: string;
  prompt: string;
  reference: string;
  picture: string;
  width: number;
  height: number;
}
interface Spot {
  x: number;
  y: number;
  r: number;
}
/** The stored check, as only the server sees it. */
const stored = async (): Promise<{ id: string; target: string; count: number; seed: string; spots: Spot[] }> =>
  JSON.parse((await redis.get(`bot-check:challenge:${USER}`))!);
/** A tap on the middle of every target. */
const rightTaps = async () => (await stored()).spots.map(({ x, y }) => [x, y]);
/** Every target but the first: one missed. */
const aWrongAnswer = async () => (await stored()).spots.slice(1).map(({ x, y }) => [x, y]);

/** A small deterministic random, so the human-like runs are the same every time. */
const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

afterEach(() => {
  redis.clear();
  setSystemTime();
  clockMs = T0 * 1000;
});

describe("regularRun", () => {
  const evenly = (count: number, gapMs: number, jitter = () => 0) =>
    Array.from({ length: count }, (_, i) => T0 * 1000 + i * gapMs + jitter());

  test(`fires on ${REGULAR_RUN_ACTIONS} actions with identical gaps of at least two seconds`, () => {
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, 5_000))).toMatchObject({ meanGapMs: 5_000, cv: 0 });
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, REGULAR_MIN_GAP_MS))).not.toBeNull();
    // A script acting every nine minutes, just inside the ten-minute protection.
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, 9 * 60_000))).not.toBeNull();
  });

  test("not on one action fewer", () => {
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS - 1, 5_000))).toBeNull();
  });

  test("not on fast play, however even: gaps under two seconds", () => {
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, REGULAR_MIN_GAP_MS - 1))).toBeNull();
    const times = evenly(REGULAR_RUN_ACTIONS, 5_000);
    times[times.length - 1] = times[times.length - 2]! + 1_000;
    expect(regularRun(times)).toBeNull();
  });

  test("not on a hand's timing: gaps a few percent apart and more", () => {
    const random = seeded(7);
    // Up to a quarter of a second either way on five seconds.
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, 5_000, () => (random() - 0.5) * 500))).toBeNull();
    // A timer with a little noise is still caught: 1% of the gap.
    expect(regularRun(evenly(REGULAR_RUN_ACTIONS, 5_000, () => (random() - 0.5) * 100))).not.toBeNull();
  });
});

describe("the patterns, through the real-action middleware", () => {
  test("ordinary play for two hours asks for nothing", async () => {
    const random = seeded(42);
    const routes = ["bank", "upgrade", "build", "hatchery/add", "mushroom/pick", "repair", "locker/start"];
    atMs(T0 * 1000);
    for (let i = 0; i < 600; i += 1) {
      // Bursts of quick taps (collecting a row of buildings), then a pause to look around.
      const burst = random() < 0.3;
      after(burst ? 300 + random() * 1_500 : 2_000 + random() * 25_000);
      const body = await action(routes[Math.floor(random() * routes.length)]!);
      expect(body.checkPending).toBeUndefined();
    }
    // A "Stay protected" tap now and then, between real play.
    for (let i = 0; i < 10; i += 1) {
      after(9 * 60_000);
      await stay();
      after(30_000);
      await action("upgrade");
    }
    expect(await pending()).toBe(false);
    expect(await readBotCheckLog()).toEqual([]);
  });

  test(`regular: ${REGULAR_RUN_ACTIONS} actions on a timer ask for the check on the last one`, async () => {
    atMs(T0 * 1000);
    for (let i = 1; i < REGULAR_RUN_ACTIONS; i += 1) {
      expect((await action(i % 2 ? "upgrade" : "bank")).checkPending).toBeUndefined();
      after(4_000 + (i % 3) * 10);
    }
    expect(await pending()).toBe(false);
    const body = await action("upgrade");
    expect(body.checkPending).toBe(true);
    expect(body.lastAction).toBe(nowSeconds());
    expect(await pending()).toBe(true);
    const [row] = await readBotCheckLog();
    expect(row).toMatchObject({ userid: USER, event: "trigger", rule: "regular", at: nowSeconds() });
    expect(row!.detail).toContain("4.01 s apart");
  });

  test(`repeat: one route ${SAME_ROUTE_LIMIT} times in an hour, at no steady pace`, async () => {
    const random = seeded(3);
    atMs(T0 * 1000);
    for (let i = 1; i < SAME_ROUTE_LIMIT; i += 1) {
      expect((await action("bank")).checkPending).toBeUndefined();
      after(500 + random() * 20_000);
    }
    expect((await action("bank")).checkPending).toBe(true);
    const [row] = await readBotCheckLog();
    expect(row).toMatchObject({ event: "trigger", rule: "repeat" });
    expect(row!.detail).toBe(`POST /api/:apiVersion/bm/yard/bank ${SAME_ROUTE_LIMIT} times in the last hour`);
  });

  test("repeat: counts only the last hour, and each route on its own", async () => {
    const random = seeded(5);
    atMs(T0 * 1000);
    for (let i = 0; i < 150; i += 1) {
      await action("bank");
      after(100 + random() * 500);
    }
    // Over an hour later: the first 150 no longer count.
    after(70 * 60_000);
    for (let i = 0; i < 150; i += 1) {
      await action("bank");
      await action("upgrade");
      after(100 + random() * 500);
    }
    expect(await pending()).toBe(false);
  });

  test(`stay: the "Stay protected" tap ${STAY_STREAK_LIMIT} times running, nothing else`, async () => {
    atMs(T0 * 1000);
    for (let i = 1; i < STAY_STREAK_LIMIT; i += 1) {
      expect((await stay()).checkPending).toBe(false);
      after(9 * 60_000 + i * 7_000);
    }
    // Another real action breaks the streak.
    await action("upgrade");
    for (let i = 1; i < STAY_STREAK_LIMIT; i += 1) {
      after(9 * 60_000 + i * 7_000);
      await stay();
    }
    expect(await pending()).toBe(false);
    after(9 * 60_000);
    const body = await stay();
    expect(body.checkPending).toBe(true);
    expect((await readBotCheckLog())[0]).toMatchObject({ event: "trigger", rule: "stay" });
  });

  describe("stay taps carrying Yard Planner work", () => {
    /** The player's yard: three buildings. */
    const buildingdata = {
      "1": { t: 14, X: 0, Y: 0 },
      "2": { t: 21, X: 40, Y: 0 },
      "3": { t: 21, X: 80, Y: 0 },
    };
    /** A plan with building 2 at `x`, the others where they stand. */
    const planWith2At = (x: number, ids: readonly number[] = [1, 2, 3]) =>
      JSON.stringify({
        version: 2,
        expansion: 0,
        nodes: ids.map((id) => {
          const building = buildingdata[String(id) as keyof typeof buildingdata] ?? { t: 21, X: 0, Y: 0 };
          return { id, t: building.t, x: id === 2 ? x : building.X, y: building.Y };
        }),
      });
    const plannerStay = (plan: string) =>
      call(
        "/api/:apiVersion/bm/presence/stay",
        (ctx) => {
          (ctx as unknown as { authUser: unknown }).authUser = { userid: USER, save: { buildingdata } };
          return stayProtected(ctx, async () => {});
        },
        { plan }
      );

    test("new work on every tap: the streak never builds, however long", async () => {
      atMs(T0 * 1000);
      for (let i = 1; i <= STAY_STREAK_LIMIT * 3; i += 1) {
        expect((await plannerStay(planWith2At(40 + i * 4))).checkPending).toBe(false);
        after(9 * 60_000 + i * 7_000);
      }
      expect(await pending()).toBe(false);
    });

    test("the same plan again is a plain tap", async () => {
      atMs(T0 * 1000);
      // The first moved building 2 from where the yard has it: work.
      for (let i = 1; i < STAY_STREAK_LIMIT; i += 1) {
        expect((await plannerStay(planWith2At(44))).checkPending).toBe(false);
        after(9 * 60_000);
      }
      expect((await plannerStay(planWith2At(44))).checkPending).toBe(true);
      expect((await readBotCheckLog())[0]).toMatchObject({ event: "trigger", rule: "stay" });
    });

    test("a plan that is the yard as it stands is no work", async () => {
      atMs(T0 * 1000);
      for (let i = 1; i < STAY_STREAK_LIMIT; i += 1) {
        await plannerStay(planWith2At(40));
        after(9 * 60_000);
      }
      expect((await plannerStay(planWith2At(40))).checkPending).toBe(true);
    });

    test("a plan of buildings the player does not have, or one that cannot be read, is a plain tap", async () => {
      atMs(T0 * 1000);
      const plans = [
        planWith2At(44, [1, 2, 9]),
        planWith2At(48, [1, 2, 10]),
        "{not json",
        JSON.stringify({ version: 2, expansion: 0, nodes: [] }),
        planWith2At(52, [1, 2, 11]),
      ];
      for (const plan of plans) {
        expect((await plannerStay(plan)).checkPending).toBe(false);
        after(9 * 60_000);
      }
      expect((await plannerStay(planWith2At(56, [1, 2, 12]))).checkPending).toBe(true);
    });

    test("work breaks a run of plain taps, which then starts again from that tap", async () => {
      atMs(T0 * 1000);
      for (let i = 1; i < STAY_STREAK_LIMIT; i += 1) {
        await stay();
        after(9 * 60_000);
      }
      expect((await plannerStay(planWith2At(44))).checkPending).toBe(false);
      for (let i = 1; i < STAY_STREAK_LIMIT - 1; i += 1) {
        after(9 * 60_000);
        expect((await stay()).checkPending).toBe(false);
      }
      after(9 * 60_000);
      expect((await stay()).checkPending).toBe(true);
    });

    test("the last plan heard has a life, and a solved check forgets it", async () => {
      atMs(T0 * 1000);
      await plannerStay(planWith2At(44));
      expect(await redis.ttl(`bot-check:plan:${USER}`)).toBeGreaterThan(0);
      await patterns.resetPatterns(USER, clockMs);
      expect(await redis.get(`bot-check:plan:${USER}`)).toBeNull();
    });
  });

  test("every key the patterns keep has a life", async () => {
    atMs(T0 * 1000);
    await action("bank");
    await stay();
    await stay();
    const keys = [
      `bot-check:times:${USER}`,
      `bot-check:stay:${USER}`,
      `bot-check:routes:${USER}:${Math.floor(T0 / 600)}`,
    ];
    for (const key of keys) {
      const ttl = await redis.ttl(key);
      expect([key, ttl > 0]).toEqual([key, true]);
    }
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    await readCheck();
    const kept = challenge.pictureKey((await stored()).id);
    for (const key of [challengeKey(USER), `bot-check:challenge:${USER}`, kept, BOT_CHECK_LOG_KEY]) {
      const ttl = await redis.ttl(key);
      expect([key, ttl > 0]).toEqual([key, true]);
    }
    expect(await redis.ttl(challengeKey(USER))).toBe(CHALLENGE_PENDING_TTL_SECONDS);
    expect(await redis.ttl(BOT_CHECK_LOG_KEY)).toBe(BOT_CHECK_LOG_TTL_SECONDS);
  });
});

describe("while a check waits", () => {
  test("the player reads as offline, and the game keeps working", async () => {
    atMs(T0 * 1000);
    await action("upgrade");
    await ping();
    expect(await online()).toBe(true);
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, nowSeconds());
    expect(await online()).toBe(false);

    // Real actions still go through and still count, but protect nothing.
    after(5_000);
    const body = await action("build");
    expect(body).toMatchObject({ error: 0, lastAction: nowSeconds(), checkPending: true });
    expect((await ping()).checkPending).toBe(true);
    expect((await stay()).checkPending).toBe(true);
    expect(await online()).toBe(false);
  });

  test("no further pattern is noted", async () => {
    atMs(T0 * 1000);
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, nowSeconds());
    for (let i = 0; i < REGULAR_RUN_ACTIONS + 5; i += 1) {
      await action("upgrade");
      after(3_000);
    }
    expect((await readBotCheckLog()).map(({ event }) => event)).toEqual(["trigger"]);
    expect(await redis.lrange(`bot-check:times:${USER}`, 0, -1)).toEqual([]);
  });
});

describe("the check", () => {
  test("nothing waits until something asks for it", async () => {
    expect(await readCheck()).toMatchObject({ error: 0, checkPending: false });
    expect((await ping()).checkPending).toBe(false);
  });

  test("is a picture and a portrait, and never says which monster, how many or where", async () => {
    const counts = new Set<number>();
    const targets = new Set<string>();
    const pictures = new Set<string>();
    for (let i = 0; i < 30; i += 1) {
      redis.clear();
      await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
      const body = await readCheck();
      expect(Object.keys(body).sort()).toEqual(["challenge", "checkPending", "error", "now"]);
      const check = body.challenge as Check;
      expect(Object.keys(check).sort()).toEqual(["height", "id", "picture", "prompt", "reference", "width"]);
      expect(check.id).toMatch(/^[0-9a-f]{16}$/);
      expect(check.prompt).toBe("Tap every one of these in the picture, even if turned or walking, then press Done.");
      expect([check.width, check.height]).toEqual([PICTURE_WIDTH, PICTURE_HEIGHT]);

      const secret = await stored();
      expect(challenge.CHALLENGE_TARGETS).toContain(secret.target);
      expect(secret.count).toBeGreaterThanOrEqual(challenge.CHALLENGE_COUNT_MIN);
      expect(secret.count).toBeLessThanOrEqual(challenge.CHALLENGE_COUNT_MAX);
      expect(secret.spots.length).toBe(secret.count);

      // The pictures are image bytes and nothing else; the portrait is drawn for this check, never the public file.
      expect(check.reference).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
      const portrait = Buffer.from(check.reference.slice(check.reference.indexOf(",") + 1), "base64");
      expect(portrait.equals(readFileSync(new URL(`../../../public/assets/monsters/${secret.target}-150.png`, import.meta.url)))).toBe(false);
      expect(check.picture).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
      const png = decodePng(Buffer.from(check.picture.slice(check.picture.indexOf(",") + 1), "base64"));
      expect([png.width, png.height]).toEqual([PICTURE_WIDTH, PICTURE_HEIGHT]);

      // Outside the image bytes: no count, no monster id, no seed, no position.
      const words = JSON.stringify({ ...body, challenge: { ...check, picture: "", reference: "" } });
      expect(words).not.toMatch(/\bC\d+\b/);
      expect(words).not.toContain(secret.seed);
      expect(words).not.toContain(monsterEntry(secret.target)!.name);
      expect(words).not.toMatch(/count|target|seed|monster|options|answer|spots|"x"|"y"|"r"/);
      expect(
        words
          .replace(/"now":\d+/, "")
          .replace('"error":0', "")
          .replace(check.id, "")
          .replace(`"width":${PICTURE_WIDTH}`, "")
          .replace(`"height":${PICTURE_HEIGHT}`, "")
      ).not.toMatch(/\d/);
      counts.add(secret.count);
      targets.add(secret.target);
      pictures.add(check.picture);
    }
    expect(counts.size).toBeGreaterThan(3);
    expect(targets.size).toBeGreaterThan(3);
    expect(pictures.size).toBe(30);
  });

  test("asking again shows the same check", async () => {
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    const first = (await readCheck()).challenge as Check;
    expect((await readCheck()).challenge).toEqual(first);
  });

  test("the picture is drawn once, when the check is made, and kept as long as the check", async () => {
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    const first = (await readCheck()).challenge as Check;
    const key = challenge.pictureKey(first.id);
    expect(key).toBe(`bot-check:picture:${first.id}`);
    const kept = () => redis.get(key).then((raw) => (raw === null ? null : (JSON.parse(raw) as { picture: string; reference: string })));
    expect(await kept()).toEqual({ picture: first.picture, reference: first.reference });
    expect(await redis.ttl(key)).toBe(challenge.CHALLENGE_TTL_SECONDS);

    // Asking again sends what is kept: a stand-in there comes back as it is, so nothing drew it again.
    const standIn = "data:image/png;base64,S0VQVA==";
    await redis.setex(key, challenge.CHALLENGE_TTL_SECONDS, JSON.stringify({ picture: standIn, reference: standIn }));
    for (let i = 0; i < 3; i += 1) expect(((await readCheck()).challenge as Check).picture).toBe(standIn);

    // Gone from the store (evicted, or kept by an older server): the picture drawn again from the seed, the same, and kept.
    await redis.del(key);
    expect(((await readCheck()).challenge as Check).picture).toBe(first.picture);
    expect((await kept())!.picture).toBe(first.picture);
  });

  test("the right answer clears it, is a real action and protects the player again", async () => {
    atMs(T0 * 1000);
    await ping();
    // Some pattern state from before, which a solved check forgets.
    await action("bank");
    await stay();
    await challenge.raiseCheck(USER, { rule: "regular", detail: "test" }, nowSeconds());
    const check = (await readCheck()).challenge as Check;
    expect(await online()).toBe(false);

    after(2_000);
    const right = await rightTaps();
    const body = await answer(check.id, right);
    expect(body).toMatchObject({ error: 0, solved: true, checkPending: false, lastAction: nowSeconds() });
    expect(body.challenge).toBeUndefined();
    expect(await redis.get(challenge.pictureKey(check.id))).toBeNull();
    expect(await pending()).toBe(false);
    expect(await online()).toBe(true);
    expect(await redis.lrange(`bot-check:times:${USER}`, 0, -1)).toEqual([]);
    expect(await redis.get(`bot-check:stay:${USER}`)).toBeNull();

    const rows = await readBotCheckLog();
    expect(rows.map(({ event }) => event)).toEqual(["solved", "trigger"]);
    expect(rows[0]!.detail).toMatch(/^tapped all \d (Pokey|Octo-ooze|Bolt|Fink|Eye-ra|Ichi|Bandito|Fang)s?$/);
    // Used once: the same answer again is nothing.
    expect(await answer(check.id, right)).toMatchObject({
      solved: false,
      checkPending: false,
    });
  });

  test("a wrong answer is no real action, and gets a new check", async () => {
    atMs(T0 * 1000);
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, nowSeconds());
    const check = (await readCheck()).challenge as Check;
    const body = await answer(check.id, await aWrongAnswer());
    expect(body).toMatchObject({ error: 0, solved: false, checkPending: true });
    expect(body.lastAction).toBeUndefined();
    const next = body.challenge as Check;
    expect(next.id).not.toBe(check.id);
    // The old picture goes with its check; the new one is kept.
    expect(await redis.get(challenge.pictureKey(check.id))).toBeNull();
    expect(JSON.parse((await redis.get(challenge.pictureKey(next.id)))!).picture).toBe(next.picture);
    expect(await pending()).toBe(true);
    const [row] = await readBotCheckLog();
    expect(row).toMatchObject({ event: "wrong", userid: USER });
    expect(row!.detail).toMatch(/^tapped \d+ of \d .+, 0 extra taps, wrong answer 1 of 3 in a row$/);

    // An answer to the old check is not counted: it gets the one that stands.
    const stale = await answer(check.id, [[1, 1]]);
    expect(stale).toMatchObject({ solved: false, checkPending: true, challenge: next });
    expect((await readBotCheckLog()).length).toBe(2);
  });

  test(`${WRONG_ANSWER_LIMIT} wrong answers in a row: a ${COOLDOWN_SECONDS / 60}-minute wait with actions paused, "failed check", then a new check`, async () => {
    atMs(T0 * 1000);
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, nowSeconds());
    let check = (await readCheck()).challenge as Check;
    let body: Body = {};
    for (let i = 1; i <= WRONG_ANSWER_LIMIT; i += 1) {
      after(20_000);
      body = await answer(check.id, await aWrongAnswer());
      if (i < WRONG_ANSWER_LIMIT) check = body.challenge as Check;
    }
    const until = nowSeconds() + COOLDOWN_SECONDS;
    expect(COOLDOWN_SECONDS).toBe(600);
    expect(WRONG_ANSWER_LIMIT).toBe(3);
    expect(body).toMatchObject({ solved: false, checkPending: true, cooldownUntil: until });
    expect(body.challenge).toBeUndefined();
    const [failed, wrong] = await readBotCheckLog();
    expect([failed!.event, wrong!.event]).toEqual(["failed", "wrong"]);
    expect(failed).toMatchObject({ userid: USER, at: nowSeconds() });
    expect(failed!.detail).toStartWith("failed check: 3 wrong answers in a row; the next check in 10 min");
    // Still waiting: real actions stay paused, and the player still reads as away.
    expect(await pending()).toBe(true);
    expect(await online()).toBe(false);

    // During the wait: no check, and an answer is not even tried.
    after(30_000);
    expect(await readCheck()).toMatchObject({ checkPending: true, cooldownUntil: until });
    expect(await answer(check.id, [[5, 5]])).toMatchObject({ solved: false, cooldownUntil: until });
    expect((await readBotCheckLog()).length).toBe(1 + WRONG_ANSWER_LIMIT + 1);

    // After it: a new check, and the count starts again.
    atMs(until * 1000);
    const fresh = (await readCheck()).challenge as Check;
    expect(fresh.picture).toStartWith("data:image/png;base64,");
    const again = await answer(fresh.id, await aWrongAnswer());
    expect(again.challenge).toBeDefined();
    expect((await readBotCheckLog())[0]!.detail).toContain(`wrong answer 1 of ${WRONG_ANSWER_LIMIT}`);
  });

  test("wrong answers further apart than the window do not add up", async () => {
    atMs(T0 * 1000);
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, nowSeconds());
    let check = (await readCheck()).challenge as Check;
    for (let i = 1; i < WRONG_ANSWER_LIMIT; i += 1) {
      check = (await answer(check.id, await aWrongAnswer())).challenge as Check;
    }
    after((WRONG_ANSWER_WINDOW_SECONDS + 1) * 1000);
    // The check itself ran out meanwhile; the next read makes another.
    check = (await readCheck()).challenge as Check;
    const body = await answer(check.id, await aWrongAnswer());
    expect(body.cooldownUntil).toBeUndefined();
    expect(body.challenge).toBeDefined();
  });

  test("an answer with no check waiting does nothing", async () => {
    expect(await answer("abc", "def")).toMatchObject({ solved: false, checkPending: false });
    expect(await readBotCheckLog()).toEqual([]);
  });

  test("an answer that is no taps is a wrong answer", async () => {
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    for (const taps of ["many", [[1, 2, 3]], [["a", 1]], Array.from({ length: 21 }, () => [1, 1]), undefined]) {
      const check = (await readCheck()).challenge as Check;
      expect(await answer(check.id, taps)).toMatchObject({ error: 0, solved: false });
      expect((await readBotCheckLog())[0]!.detail).toStartWith("sent no taps");
      redis.clear();
      await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    }
  });

  test("only every target tapped once passes: a stray tap, a second tap on a target, a missed target or a tap off by more than the reach fail", async () => {
    const spots = [
      { x: 100, y: 100, r: 30 },
      { x: 200, y: 100, r: 30 },
      { x: 300, y: 200, r: 24 },
    ];
    const all = spots.map(({ x, y }) => [x, y] as const);
    expect(challenge.EXTRA_TAPS_ALLOWED).toBe(0);
    expect(challenge.scoreTaps(spots, all)).toEqual({ hit: 3, missed: 0, extra: 0, passed: true });
    // Near the edge of the reach still counts.
    expect(challenge.scoreTaps(spots, [[125, 110], [200, 72], [300, 224]]).passed).toBe(true);
    // Every target plus one tap on grass or a decoy is wrong (owner, 12 Dec 2026).
    expect(challenge.scoreTaps(spots, [...all, [400, 50]])).toEqual({ hit: 3, missed: 0, extra: 1, passed: false });
    expect(challenge.scoreTaps(spots, [...all, [400, 50], [450, 280]])).toMatchObject({ extra: 2, passed: false });
    // Tapping one target twice counts the second as extra, and is wrong too.
    expect(challenge.scoreTaps(spots, [...all, [101, 99]])).toMatchObject({ hit: 3, extra: 1, passed: false });
    expect(challenge.scoreTaps(spots, [...all, [101, 99], [99, 101]])).toMatchObject({ hit: 3, extra: 2, passed: false });
    // A missed target fails, however few the extras.
    expect(challenge.scoreTaps(spots, all.slice(0, 2))).toEqual({ hit: 2, missed: 1, extra: 0, passed: false });
    // Just past the reach is a miss and an extra.
    expect(challenge.scoreTaps(spots, [[100, 100], [200, 100], [300, 225]])).toMatchObject({ hit: 2, missed: 1, passed: false });
    // Two targets side by side: one tap between them takes only one.
    const pair = [
      { x: 100, y: 100, r: 40 },
      { x: 140, y: 100, r: 40 },
    ];
    expect(challenge.scoreTaps(pair, [[120, 100]])).toMatchObject({ hit: 1, missed: 1, passed: false });
    expect(challenge.scoreTaps(pair, [[118, 100], [125, 100]]).passed).toBe(true);
    // Tapping everywhere is no answer.
    const carpet = Array.from({ length: 20 }, (_, i) => [(i % 5) * 96 + 48, Math.floor(i / 5) * 75 + 37] as const);
    expect(challenge.scoreTaps(spots, carpet).passed).toBe(false);
  });

  test("the server's own check: the right taps pass, every target plus one stray tap fails", async () => {
    await challenge.raiseCheck(USER, { rule: "dev", detail: "test" }, T0);
    let check = (await readCheck()).challenge as Check;
    const spots = (await stored()).spots;
    const off = [
      [0, 0],
      [PICTURE_WIDTH - 1, PICTURE_HEIGHT - 1],
      [0, PICTURE_HEIGHT - 1],
      [PICTURE_WIDTH - 1, 0],
    ].find(([x, y]) => spots.every((s) => Math.hypot(x! - s.x, y! - s.y) > s.r));
    expect(off).toBeDefined();
    const body = await answer(check.id, [...spots.map(({ x, y }) => [x, y]), off!]);
    expect(body).toMatchObject({ solved: false, checkPending: true });
    expect((await readBotCheckLog())[0]!.detail).toContain("1 extra tap,");
    check = body.challenge as Check;
    // As a JSON body arrives after `jsonBody.ts`: the array as its JSON text.
    const right = JSON.stringify((await stored()).spots.map(({ x, y }) => [x + 3, y - 2]));
    expect(await answer(check.id, right)).toMatchObject({ solved: true, checkPending: false });
  });
});

describe("the review log", () => {
  test("keeps the newest rows, capped", async () => {
    const { logBotCheck } = await import("./botCheckLog.js");
    for (let i = 0; i < 3; i += 1) await logBotCheck({ at: T0 + i, userid: USER, event: "wrong", detail: `row ${i}` });
    expect((await readBotCheckLog(2)).map(({ detail }) => detail)).toEqual(["row 2", "row 1"]);
    expect(BOT_CHECK_LOG_MAX).toBeGreaterThanOrEqual(1_000);
  });
});

describe("the DEV trigger", () => {
  test("is on only for a local server", () => {
    expect(devCheckEnabled("local")).toBe(true);
    expect(devCheckEnabled("production")).toBe(false);
    expect(devCheckEnabled("staging")).toBe(false);
  });

  test("is off when nothing is set", () => {
    // `devCheckEnabled(undefined)` would not exercise this: an explicit
    // `undefined` argument still falls through to the default parameter.
    const saved = process.env.ENV;
    delete process.env.ENV;
    try {
      expect(devCheckEnabled()).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.ENV;
      else process.env.ENV = saved;
    }
  });

  test("is mounted only behind that switch", () => {
    const routes = readFileSync(new URL("../../app.routes.ts", import.meta.url), "utf8");
    const lines = routes.split(/\r?\n/);
    const line = lines.findIndex((text) => text.includes('"/api/:apiVersion/bm/presence/check/dev"'));
    expect(line).toBeGreaterThan(0);
    expect(lines[line - 1]).toBe("if (devCheckEnabled()) {");
  });

  test("refuses on any other server, and asks for a check on a local one", async () => {
    const saved = process.env.ENV;
    try {
      process.env.ENV = "production";
      const refused = { request: { body: {} }, authUser: { userid: USER } } as unknown as Context;
      await botCheckForce(refused, async () => {});
      expect(refused.status).toBe(404);
      expect(await pending()).toBe(false);

      process.env.ENV = "local";
      const ctx = { request: { body: {} }, authUser: { userid: USER } } as unknown as Context;
      await botCheckForce(ctx, async () => {});
      expect(ctx.body).toMatchObject({ error: 0, checkPending: true });
      expect(await pending()).toBe(true);
      expect((await readBotCheckLog())[0]).toMatchObject({ event: "trigger", rule: "dev" });
    } finally {
      // `process.env.ENV = undefined` would store the string "undefined".
      if (saved === undefined) delete process.env.ENV;
      else process.env.ENV = saved;
    }
  });
});
