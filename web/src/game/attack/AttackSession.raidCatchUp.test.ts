import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { TICKS_PER_SECOND, type RaidEvent } from "@/game/combat/rules";
import { AttackSession, CATCH_UP_SLICE_TICKS } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";
import { BattleWallClock, drivenByWallClock, PUMP_INTERVAL_MS } from "./battleWallClock";

/**
 * A raid played back does not pause in a hidden tab (owner, 30 Nov 2026):
 * the server fought it long ago, so the raid scene runs the playback on the
 * wall clock as it runs a battle the player fights (`battleWallClock.ts`),
 * in budgeted slices (`AttackSession.catchUp`). A replay the player chose
 * to watch still waits, as a video does.
 */

/** Two Cannon Towers and a Town Hall on the player's own yard (`AttackSession.raid.test.ts`). */
const yard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "1000241208",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 20, l: 1, X: 200, Y: 200 },
      "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
    },
    buildinghealthdata: {},
    resources: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 },
  }) as unknown as BaseLoadResponse;

const SEED = 22601;

/** A raid whose groups land over its first half minute, as beta 10's timed groups do. */
const WAVES: RaidEvent[] = [
  { kind: "raid", t: 0, x: 900, y: -700, r: 80, monsters: { C2: 8 } },
  { kind: "raid", t: 10 * TICKS_PER_SECOND, x: 925, y: -725, r: 60, monsters: { C4: 4 } },
  { kind: "raid", t: 30 * TICKS_PER_SECOND, x: -900, y: 700, r: 60, monsters: { C2: 6 } },
];

/** Where the server stopped the fight: a minute and a half in. */
const END_TICK = 90 * TICKS_PER_SECOND;

const target = (): AttackTarget => ({
  baseid: "1000241208",
  kind: "main",
  name: "Kozu raid",
  load: yard(),
  roster: {
    monsters: {},
    levels: {},
    champions: [],
    flingerLevel: 0,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: null,
  },
});

/** A fake wall clock in ms; `step` is added on every read, as engine work would. */
const fakeClock = (step = 0) => {
  let at = 0;
  return {
    now: () => {
      at += step;
      return at;
    },
    wait: (ms: number) => {
      at += ms;
    },
  };
};

const raidSession = (now?: () => number): AttackSession => {
  const session = new AttackSession({ target: target(), seed: SEED, raid: true, ...(now ? { now } : {}) });
  session.playScript(WAVES, END_TICK);
  session.start();
  return session;
};

/** A replay the player chose to watch: a playback that is not a raid. */
const replaySession = (): AttackSession => {
  const session = new AttackSession({ target: { ...target(), kind: "wild", cell: { col: 1, row: 1 } }, seed: SEED });
  session.playScript([], END_TICK);
  session.start();
  return session;
};

/** Today's way to the end: every frame drawn, 1/60 s each, at 1x. */
const watchedToEnd = (): AttackSession => {
  const session = raidSession();
  for (let frame = 0; frame < 200 * 60 && !session.ended; frame += 1) session.advance(1 / 60);
  return session;
};

/**
 * The scene's wiring (`AttackScene`): a wall clock that drives the session
 * whenever {@link drivenByWallClock} says so; its background timer is kept
 * so the test can fire it.
 */
const wired = (session: AttackSession, clock: ReturnType<typeof fakeClock>) => {
  const timer: { run: (() => void) | null } = { run: null };
  const wall = new BattleWallClock(
    (seconds, budgetMs) => {
      if (drivenByWallClock(session)) session.advance(seconds, budgetMs);
    },
    {
      now: clock.now,
      every: (run) => {
        timer.run = run;
        return () => {
          timer.run = null;
        };
      },
    },
  );
  wall.start();
  /** A drawn frame, as `AttackScene.update` hands it. */
  const frame = (deltaSeconds: number): void => {
    clock.wait(deltaSeconds * 1000);
    if (drivenByWallClock(session)) wall.frame();
    else session.advance(deltaSeconds);
  };
  /** The tab hidden for `seconds`: no frames, the background timer once a second. */
  const hide = (seconds: number): void => {
    for (let waited = 0; waited < seconds * 1000; waited += PUMP_INTERVAL_MS) {
      clock.wait(PUMP_INTERVAL_MS);
      timer.run?.();
    }
  };
  /** The tab frozen for `seconds` (a phone's lock screen): no frames and no timers. */
  const freeze = (seconds: number): void => clock.wait(seconds * 1000);
  return { wall, frame, hide, freeze };
};

describe("drivenByWallClock", () => {
  it("drives a battle the player fights and a raid's playback, never a replay's", () => {
    expect(drivenByWallClock({ playback: false, raiding: false })).toBe(true);
    expect(drivenByWallClock({ playback: true, raiding: true })).toBe(true);
    // A raid's Trojan banner: no script yet, as before.
    expect(drivenByWallClock({ playback: false, raiding: true })).toBe(true);
    expect(drivenByWallClock({ playback: true, raiding: false })).toBe(false);
  });
});

describe("a raid's playback in a hidden tab", () => {
  it("is at the wall clock's tick on return, not where it was hidden", () => {
    const clock = fakeClock();
    const session = raidSession(clock.now);
    const { frame, hide } = wired(session, clock);
    for (let step = 0; step < 5 * 60; step += 1) frame(1 / 60);
    const hiddenAt = session.state().tick;
    expect(hiddenAt).toBeGreaterThanOrEqual(5 * TICKS_PER_SECOND - 2);

    hide(20);
    // Run in the background while hidden: twenty seconds further on.
    expect(session.state().tick).toBeGreaterThanOrEqual(hiddenAt + 20 * TICKS_PER_SECOND - 2);
    expect(session.ended).toBe(false);
    frame(1 / 60);
    expect(session.state().tick).toBeGreaterThanOrEqual(25 * TICKS_PER_SECOND - 2);
    expect(session.state().tick).toBeLessThanOrEqual(25 * TICKS_PER_SECOND + 4);
  });

  it("keeps the speed it was hidden at", () => {
    const clock = fakeClock();
    const session = raidSession(clock.now);
    const { frame, hide } = wired(session, clock);
    session.setSpeed(2);
    frame(1 / 60);
    hide(10);
    frame(1 / 60);
    expect(session.state().tick).toBeGreaterThanOrEqual(20 * TICKS_PER_SECOND - 2);
    expect(session.state().tick).toBeLessThanOrEqual(20 * TICKS_PER_SECOND + 8);
  });

  it("hidden past the server's end, has ended there, as the frames would have", () => {
    const clock = fakeClock();
    const session = raidSession(clock.now);
    const { frame, hide } = wired(session, clock);
    for (let step = 0; step < 3 * 60; step += 1) frame(1 / 60);
    hide(5 * 60);
    expect(session.ended).toBe(true);
    expect(session.endedBy).toBe("expired");

    const framed = watchedToEnd();
    expect(framed.ended).toBe(true);
    expect(session.state().tick).toBe(framed.state().tick);
    const caught = session.battle()!.state();
    const watched = framed.battle()!.state();
    expect(caught.health).toEqual(watched.health);
    expect(caught.loot).toEqual(watched.loot);
    expect(caught.creepsKilled).toBe(watched.creepsKilled);
    expect(caught.destroyedIds).toEqual(watched.destroyedIds);
    expect(session.state().damagePercent).toBe(framed.state().damagePercent);
  });

  it("frozen (no timers either), catches up in budgeted calls on return and ends the same", () => {
    // Every look at the clock costs 2 ms: a frame's budget runs only a few slices.
    const clock = fakeClock(2);
    const session = raidSession(clock.now);
    const { frame, freeze } = wired(session, clock);
    for (let step = 0; step < 2 * 60; step += 1) frame(1 / 60);
    freeze(5 * 60);

    expect(session.catchingUp).toBe(false);
    frame(1 / 60);
    // One frame does not run the whole gap: the page is not frozen by it.
    expect(session.ended).toBe(false);
    expect(session.owedTicks).toBeGreaterThan(CATCH_UP_SLICE_TICKS);
    expect(session.catchingUp).toBe(true);
    let frames = 1;
    while (!session.ended && frames < 10_000) {
      frame(1 / 60);
      frames += 1;
    }
    expect(frames).toBeGreaterThan(2);
    expect(session.endedBy).toBe("expired");
    expect(session.catchingUp).toBe(false);
    const framed = watchedToEnd();
    expect(session.state().tick).toBe(framed.state().tick);
    expect(session.battle()!.state().health).toEqual(framed.battle()!.state().health);
    expect(session.battle()!.state().loot).toEqual(framed.battle()!.state().loot);
  });

  it("is catching up only while a gap handed at once is not yet run", () => {
    const clock = fakeClock(5);
    const session = raidSession(clock.now);
    for (let step = 0; step < 60; step += 1) session.advance(1 / 60, 8);
    expect(session.catchingUp).toBe(false);
    session.advance(20, 8);
    expect(session.catchingUp).toBe(true);
    for (let calls = 0; calls < 1000 && session.catchingUp; calls += 1) session.advance(1 / 60, 8);
    expect(session.catchingUp).toBe(false);
    expect(session.owedTicks).toBeLessThanOrEqual(CATCH_UP_SLICE_TICKS);
  });

  it("says how far behind the wall clock it is", () => {
    const clock = fakeClock(5);
    const session = raidSession(clock.now);
    expect(session.owedTicks).toBe(0);
    session.advance(60, 1);
    expect(session.owedTicks).toBeGreaterThan(0);
    for (let calls = 0; calls < 1000 && session.owedTicks > 0; calls += 1) session.advance(0, 1);
    expect(session.owedTicks).toBe(0);
    expect(session.state().tick).toBe(60 * TICKS_PER_SECOND);
  });
});

describe("a replay the player watches in a hidden tab", () => {
  it("still waits where it was, as a video does", () => {
    const clock = fakeClock();
    const session = replaySession();
    const { frame, hide } = wired(session, clock);
    for (let step = 0; step < 5 * 60; step += 1) frame(1 / 60);
    const hiddenAt = session.state().tick;
    hide(30);
    expect(session.state().tick).toBe(hiddenAt);
    frame(1 / 60);
    expect(session.state().tick).toBeLessThanOrEqual(hiddenAt + 2);
  });

  it("runs a frame's delta whole, with no budget, as before", () => {
    const session = replaySession();
    session.advance(5, 0);
    expect(session.state().tick).toBe(5 * TICKS_PER_SECOND);
  });
});
