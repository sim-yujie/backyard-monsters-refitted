import { afterEach, beforeEach, describe, expect, test, jest } from "bun:test";

import {
  AWAY_MARGIN_MS,
  closeLive,
  fanOutOwn,
  fanOutSight,
  fanOutZones,
  initLiveGateway,
  liveStats,
  MAX_WATCHED,
  SIGHT_GATHER_MS,
  resetLiveGateway,
  routeLive,
  type LiveIdentity,
  type LogRead,
} from "./liveGateway.js";
import type { LiveSight } from "../services/maproom/live/liveFog.js";
import type { CellsMessage } from "../services/maproom/live/liveZones.js";

/** The live map's socket side (beta 9): sign-in, watched zones, pushes only to watchers. */

const identities: Record<string, LiveIdentity> = {
  a: { userId: 1, allianceId: 7, world: "w" },
  b: { userId: 2, allianceId: null, world: "w" },
  c: { userId: 3, allianceId: null, world: "other" },
};
let alliances = new Map<number, number | null>();
let versions = new Map<number, number>();

const socket = () => {
  const sent: Record<string, unknown>[] = [];
  const ws = {
    data: { userId: null, displayName: "", lastMsgAt: 0, loginDeadline: null } as Record<string, unknown>,
    readyState: 1,
    closed: null as null | number,
    send: (text: string) => {
      sent.push(JSON.parse(text));
      return text.length;
    },
    close(code: number) {
      this.closed = code;
    },
  };
  return { ws, sent, frame: (message: unknown) => routeLive(ws as never, JSON.stringify(message)) };
};

beforeEach(() => {
  alliances = new Map();
  versions = new Map();
  initLiveGateway({
    authenticate: async (token) => identities[token] ?? null,
    versions: async (_world, ids) => ids.map((id) => versions.get(id) ?? 0),
    alliancesOf: async (ids) => new Map(ids.map((id) => [id, alliances.get(id) ?? null])),
    // Stage 1's checks: no fog (every zone visible).
    sight: async () => null,
    shape: () => "flat",
    warn: () => {},
  });
});
afterEach(resetLiveGateway);

const signedIn = async (token: string) => {
  const s = socket();
  await s.frame({ type: "live.auth", token });
  return s;
};

describe("live map gateway", () => {
  test("signs in with the game token, and refuses a bad one", async () => {
    const good = await signedIn("a");
    expect(good.sent).toEqual([{ type: "live.ok" }]);
    const bad = await signedIn("nope");
    expect(bad.sent).toEqual([{ type: "live.fail" }]);
    expect(bad.ws.closed).toBe(1008);
  });

  test("chat frames, and frames on a chat socket, are left to chat", async () => {
    const s = socket();
    expect(await routeLive(s.ws as never, JSON.stringify({ type: "auth", userId: 1, token: "x" }))).toBe(false);
    s.ws.data.userId = 5;
    expect(await routeLive(s.ws as never, JSON.stringify({ type: "live.auth", token: "a" }))).toBe(false);
  });

  test("a sign-in frame over 512 bytes closes the socket", async () => {
    const s = socket();
    await s.frame({ type: "live.auth", token: "x".repeat(600) });
    expect(s.ws.closed).toBe(1009);
  });

  test("a watch is answered with every watched zone's version, and bad ids are dropped", async () => {
    const s = await signedIn("a");
    versions.set(120034, 5);
    await s.frame({ type: "live.watch", z: [120034, 99999999, "x", 10001] });
    expect(s.sent.at(-1)).toEqual({ type: "live.zones", all: 1, z: [[120034, 5], [10001, 0]] });
  });

  test("a watch is capped at MAX_WATCHED zones", async () => {
    const s = await signedIn("a");
    const many = Array.from({ length: 400 }, (_, i) => Math.floor(i / 80) * 10000 + (i % 80));
    await s.frame({ type: "live.watch", z: many });
    expect((s.sent.at(-1)!.z as unknown[]).length).toBe(MAX_WATCHED);
  });

  test("a change goes only to sockets watching that zone on that world, one frame each", async () => {
    const a = await signedIn("a");
    const b = await signedIn("b");
    const c = await signedIn("c");
    await a.frame({ type: "live.watch", z: [1, 2] });
    await b.frame({ type: "live.watch", z: [3] });
    await c.frame({ type: "live.watch", z: [1] });
    for (const s of [a, b, c]) s.sent.length = 0;

    fanOutZones(JSON.stringify({ w: "w", z: { 1: 4, 2: 9, 50: 1 } }));
    expect(a.sent).toEqual([{ type: "live.zones", z: [[1, 4], [2, 9]] }]);
    expect(b.sent).toEqual([]);
    expect(c.sent).toEqual([]);
  });

  test("a second watch inside the gap still applies, and is answered once the gap is over", async () => {
    const a = await signedIn("a");
    await a.frame({ type: "live.watch", z: [1] });
    await a.frame({ type: "live.watch", z: [2] });
    a.sent.length = 0;
    fanOutZones(JSON.stringify({ w: "w", z: { 1: 5, 2: 6 } }));
    expect(a.sent).toEqual([{ type: "live.zones", z: [[2, 6]] }]);
    await Bun.sleep(250);
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", all: 1, z: [[2, 0]] });
  });

  test("a new watch replaces the old one; a closed socket gets nothing more", async () => {
    const a = await signedIn("a");
    await a.frame({ type: "live.watch", z: [1] });
    await Bun.sleep(210);
    await a.frame({ type: "live.watch", z: [2] });
    a.sent.length = 0;
    fanOutZones(JSON.stringify({ w: "w", z: { 1: 2 } }));
    expect(a.sent).toEqual([]);
    expect(closeLive(a.ws as never)).toBe(true);
    fanOutZones(JSON.stringify({ w: "w", z: { 2: 2 } }));
    expect(a.sent).toEqual([]);
    expect(liveStats()).toEqual({ sockets: 0, zones: 0 });
  });

  test("a changed sight reaches the player and their alliance's members, following an alliance change", async () => {
    let sv = "s0";
    initLiveGateway({
      authenticate: async (token) => identities[token] ?? null,
      versions: async () => [],
      alliancesOf: async (ids) => new Map(ids.map((id) => [id, alliances.get(id) ?? null])),
      sight: async () => ({ sv }),
      shape: () => "flat",
      warn: () => {},
    });
    const a = await signedIn("a");
    const b = await signedIn("b");
    a.sent.length = 0;
    b.sent.length = 0;
    sv = "s1";
    await fanOutSight(JSON.stringify({ u: [], a: [7] }));
    expect(a.sent).toEqual([{ type: "live.sight", sv: "s1" }]);
    expect(b.sent).toEqual([]);

    // b joins alliance 7: their own nudge re-reads it, and the next alliance nudge reaches them.
    alliances.set(2, 7);
    await fanOutSight(JSON.stringify({ u: [2], a: [] }));
    expect(b.sent).toEqual([{ type: "live.sight", sv: "s1" }]);
    // Nothing of the sight changed: nobody is told.
    await fanOutSight(JSON.stringify({ u: [2], a: [7] }));
    expect(b.sent).toHaveLength(1);
    sv = "s2";
    await fanOutSight(JSON.stringify({ u: [], a: [7] }));
    expect(b.sent).toHaveLength(2);
  });

  test("a fifth tab pushes out the player's oldest live socket", async () => {
    const tabs = [];
    for (let i = 0; i < 5; i++) tabs.push(await signedIn("a"));
    expect(tabs[0]!.ws.closed).toBe(1000);
    expect(liveStats().sockets).toBe(4);
  });
});

/** A player's sight as it changes: theirs at once, their mates' gathered, each as what changed. */
describe("live map gateway: the sight itself", () => {
  let sv = "";
  let dueAt: number | undefined;
  let reads = 0;
  /** The change from any sight to now, with the ally set whole when `whole`. */
  let whole = false;

  beforeEach(() => {
    jest.useFakeTimers();
    sv = "a.0.x";
    dueAt = undefined;
    reads = 0;
    whole = false;
    initLiveGateway({
      authenticate: async (token) => identities[token] ?? null,
      versions: async () => [],
      alliancesOf: async (ids) => new Map(ids.map((id) => [id, 7])),
      sight: async () => {
        reads += 1;
        return { sv, dueAt, since: () => ({ sv, ally: { ...(whole && { w: 1 as const }), d: "AQE=" } }) };
      },
      shape: () => "flat",
      warn: () => {},
    });
  });
  afterEach(() => jest.useRealTimers());

  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const mates = () => fanOutSight(JSON.stringify({ u: [], a: [7] }));

  test("sign-in and a watch's answer name the sight", async () => {
    const a = await signedIn("a");
    expect(a.sent).toEqual([{ type: "live.ok", sv: "a.0.x" }]);
    await a.frame({ type: "live.watch", z: [] });
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", all: 1, sv: "a.0.x", z: [] });
  });

  test("mates' changes are gathered and sent as one, from the sight last told", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    sv = "a.0.y";
    await mates();
    jest.advanceTimersByTime(SIGHT_GATHER_MS - 1_000);
    sv = "a.0.z";
    await mates();
    expect(a.sent).toEqual([]);
    // Counted from the first of them, so nothing waits longer than the gathering.
    jest.advanceTimersByTime(1_000);
    expect(a.sent).toEqual([{ type: "live.sight", from: "a.0.x", sv: "a.0.z", ally: { d: "AQE=" } }]);
    jest.advanceTimersByTime(60_000);
    expect(a.sent).toHaveLength(1);
  });

  test("the player's own change goes at once, and takes what was gathered with it", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    sv = "a.0.y";
    await mates();
    sv = "b.0.y";
    await fanOutSight(JSON.stringify({ u: [1], a: [7] }));
    expect(a.sent).toEqual([{ type: "live.sight", from: "a.0.x", sv: "b.0.y", ally: { d: "AQE=" } }]);
    jest.advanceTimersByTime(60_000);
    expect(a.sent).toHaveLength(1);
  });

  test("an alliance joined or left goes at once", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    sv = "a.0.-";
    await fanOutSight(JSON.stringify({ u: [1], a: [] }));
    expect(a.sent).toHaveLength(1);
  });

  test("changes that undo each other, and ones that change nothing, are never sent", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    await mates();
    sv = "a.0.y";
    await mates();
    sv = "a.0.x";
    await mates();
    jest.advanceTimersByTime(60_000);
    expect(a.sent).toEqual([]);
  });

  test("a whole set is not pushed: the map is told to ask", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    whole = true;
    sv = "b.0.y";
    await mates();
    expect(a.sent).toEqual([{ type: "live.sight", sv: "b.0.y" }]);
  });

  test("a Flinger finishing by its clock is read at its second, with nothing written", async () => {
    dueAt = Math.ceil(Date.now() / 1000) + 90;
    const a = await signedIn("a");
    a.sent.length = 0;
    const before = reads;
    jest.advanceTimersByTime(80_000);
    await settle();
    expect(reads).toBe(before);
    sv = "b.0.y";
    dueAt = undefined;
    jest.advanceTimersByTime(12_000);
    await settle();
    expect(reads).toBe(before + 1);
    expect(a.sent).toHaveLength(1);
  });

  test("a finish that stays due after its read is not read every second", async () => {
    dueAt = Math.floor(Date.now() / 1000) - 5;
    await signedIn("a");
    for (let second = 0; second < 60; second += 1) {
      jest.advanceTimersByTime(1_000);
      await settle();
    }
    expect(reads).toBe(2);
  });

  test("a closed socket is told nothing more", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    sv = "a.0.y";
    await mates();
    closeLive(a.ws as never);
    jest.advanceTimersByTime(60_000);
    expect(a.sent).toEqual([]);
  });
});

/**
 * Stage 2: the cells themselves, cut to each watcher's fog of war on the server. Player 1 ("a")
 * sees only the cell (15, 15) (a revealed cell), player 2 ("b") everything.
 */
describe("live map gateway: pushed cells and the fog (stage 2)", () => {
  const ZONE = 10001; // cells 10..20 x 10..20
  const FAR = 50005; // cells 50..60: nothing of player 1's sight reaches it
  let sights: Map<number, LiveSight | null>;
  let sightDelay = 0;
  let log: LogRead = { entries: [], complete: true };
  let logAsked: string[] = [];
  let missed: number[] = [];
  let relationsAsked: [number, number][] = [];

  const cell = (x: number, y: number, uid: number, extra: Record<string, unknown> = {}) =>
    [x, y, { uid, b: 2, n: `p${uid}`, bid: `b${x}${y}`, l: 20, dm: 0, ...extra }] as [number, number, unknown];
  const push = (message: Partial<CellsMessage>) => fanOutZones(JSON.stringify({ w: "w", z: { [ZONE]: 5 }, id: "100-0", ...message }));
  const cellsOf = (frame: Record<string, unknown> | undefined) => ((frame?.c ?? []) as [number, number][]).map(([x, y]) => `${x},${y}`);

  beforeEach(() => {
    sights = new Map([
      [1, { sv: "s1", sources: [], revealed: [{ x: 15, y: 15 }] }],
      [2, null],
    ]);
    sightDelay = 0;
    log = { entries: [], complete: true };
    logAsked = [];
    missed = [];
    relationsAsked = [];
    initLiveGateway({
      authenticate: async (token) => identities[token] ?? null,
      versions: async (_world, ids) => ids.map(() => 5),
      alliancesOf: async (ids) => new Map(ids.map((id) => [id, null])),
      sight: async (userId) => {
        if (sightDelay) await Bun.sleep(sightDelay);
        return sights.has(userId) ? sights.get(userId)! : { sv: "", sources: [], revealed: [] };
      },
      shape: () => "flat",
      readLog: async (since) => {
        logAsked.push(since);
        return log;
      },
      ownCells: async (userId, world) => (world === "w" ? [[3, 4, { uid: userId, mine: 1 }]] : []),
      relationsSince: async (userId, from) => {
        relationsAsked.push([userId, from]);
        return missed;
      },
      warn: () => {},
    });
  });

  const watching = async (token: string, zones: number[], since?: string) => {
    const s = await signedIn(token);
    await s.frame({ type: "live.watch", z: zones, ...(since && { since }) });
    return s;
  };

  test("a map that was away is told whose relation to the player changed meanwhile, before the versions", async () => {
    missed = [2, 3];
    const before = Date.now();
    const a = await signedIn("a");
    await a.frame({ type: "live.watch", z: [ZONE], away: 10_000 });
    expect(a.sent.slice(-2)).toEqual([{ type: "live.redo", u: [2, 3] }, { type: "live.zones", all: 1, z: [[ZONE, 5]], sv: "s1" }]);
    expect(relationsAsked[0]![0]).toBe(1);
    expect(Math.abs(relationsAsked[0]![1] - (before - 10_000 - AWAY_MARGIN_MS))).toBeLessThan(1_000);
    // None missed, no `away`, or nonsense in it: nothing said.
    missed = [];
    a.sent.length = 0;
    await a.frame({ type: "live.watch", z: [ZONE], away: 5 });
    await a.frame({ type: "live.watch", z: [ZONE], away: "x" });
    await a.frame({ type: "live.watch", z: [ZONE] });
    expect(a.sent.some((message) => message.type === "live.redo")).toBe(false);
    expect(relationsAsked.length).toBe(2);
  });

  test("a map opened again is sent every cell the player owns, once a socket", async () => {
    const a = await signedIn("a");
    a.sent.length = 0;
    await a.frame({ type: "live.watch", z: [ZONE], own: 1 });
    await a.frame({ type: "live.watch", z: [ZONE], own: 1 });
    await Bun.sleep(0);
    expect(a.sent.filter((message) => message.type === "live.own")).toEqual([{ type: "live.own", c: [[3, 4, { uid: 1, mine: 1 }]], all: 1 }]);
  });

  test("a zone the watcher's fog hides entirely is refused: never watched, no version", async () => {
    const a = await watching("a", [ZONE, FAR]);
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", all: 1, sv: "s1", z: [[ZONE, 5]] });
    a.sent.length = 0;
    fanOutZones(JSON.stringify({ w: "w", z: { [FAR]: 9 }, c: [cell(55, 55, 8, { atk: 1234 })] }));
    expect(a.sent).toEqual([]);
  });

  test("a fogged watcher never receives a cell its getarea would hide, `atk` included", async () => {
    const a = await watching("a", [ZONE]);
    const b = await watching("b", [ZONE]);
    a.sent.length = 0;
    b.sent.length = 0;
    push({ c: [cell(15, 15, 7, { atk: 1111 }), cell(16, 16, 8, { atk: 2222, n: "hidden" })] });
    expect(cellsOf(a.sent[0])).toEqual(["15,15"]);
    const text = JSON.stringify(a.sent);
    expect(text).not.toContain("2222");
    expect(text).not.toContain("hidden");
    expect(text).toContain("1111");
    // No fog for player 2: both.
    expect(cellsOf(b.sent[0])).toEqual(["15,15", "16,16"]);
  });

  test("a change only to cells the watcher cannot see still moves its version, with no cells", async () => {
    const a = await watching("a", [ZONE]);
    a.sent.length = 0;
    push({ c: [cell(16, 16, 8, { atk: 2222 })] });
    expect(a.sent).toEqual([{ type: "live.cells", id: "100-0", z: [[ZONE, 5]], c: [] }]);
  });

  test("the player's own cell is left out when its full copy went on their own channel, else the zone is asked again", async () => {
    const b = await watching("b", [ZONE]);
    b.sent.length = 0;
    push({ c: [cell(15, 15, 2), cell(16, 16, 8)], ow: [2] });
    expect(cellsOf(b.sent[0])).toEqual(["16,16"]);
    expect(b.sent[0]!.rz).toBeUndefined();
    b.sent.length = 0;
    push({ c: [cell(15, 15, 2), cell(16, 16, 8)] });
    expect(cellsOf(b.sent[0])).toEqual(["16,16"]);
    expect(b.sent[0]!.rz).toEqual([ZONE]);
  });

  test("the own channel reaches only that player's sockets, and never the public", async () => {
    const a = await watching("a", [ZONE]);
    const b = await watching("b", [ZONE]);
    a.sent.length = 0;
    b.sent.length = 0;
    const own = [cell(15, 15, 2, { mine: 1, r: { r1: 5 }, m: { C1: 3 } })];
    fanOutOwn(JSON.stringify({ u: 2, w: "w", c: own }));
    expect(b.sent).toEqual([{ type: "live.own", c: JSON.parse(JSON.stringify(own)) }]);
    expect(a.sent).toEqual([]);
  });

  test("a saved Repeat plan is told to this player's sockets only", async () => {
    const a = await watching("a", [ZONE]);
    const b = await watching("b", [ZONE]);
    a.sent.length = 0;
    b.sent.length = 0;
    fanOutOwn(JSON.stringify({ u: 1, pl: 1 }));
    expect(a.sent).toEqual([{ type: "live.plans" }]);
    expect(b.sent).toEqual([]);
  });

  test("a relation change names the other player to this player's sockets only", async () => {
    const a = await watching("a", [ZONE]);
    const b = await watching("b", [ZONE]);
    a.sent.length = 0;
    b.sent.length = 0;
    fanOutOwn(JSON.stringify({ u: 1, ro: [2] }));
    expect(a.sent).toEqual([{ type: "live.redo", u: [2] }]);
    expect(b.sent).toEqual([]);
  });

  test("a push that comes while a sight change is being read waits for it, then is cut to the new sight", async () => {
    const a = await watching("a", [ZONE]);
    a.sent.length = 0;
    sightDelay = 30;
    sights.set(1, { sv: "s2", sources: [], revealed: [{ x: 16, y: 16 }] });
    const reading = fanOutSight(JSON.stringify({ u: [1], a: [] }));
    await Bun.sleep(5);
    push({ c: [cell(15, 15, 7, { atk: 1111 }), cell(16, 16, 8)] });
    // Nothing yet: not the old sight's cut, and no "ask again".
    expect(a.sent).toEqual([]);
    await reading;
    expect(a.sent).toHaveLength(2);
    expect(a.sent[0]).toEqual({ type: "live.sight", sv: "s2" });
    expect(cellsOf(a.sent[1])).toEqual(["16,16"]);
    expect(JSON.stringify(a.sent)).not.toContain("1111");
  });

  test("a sight that cannot be read sends the held pushes, and later ones, as versions only, then is read again", async () => {
    const a = await watching("a", [ZONE]);
    a.sent.length = 0;
    let fail = true;
    let reads = 0;
    initLiveGateway({
      authenticate: async (token) => identities[token] ?? null,
      versions: async (_world, ids) => ids.map(() => 5),
      alliancesOf: async (ids) => new Map(ids.map((id) => [id, null])),
      sight: async () => {
        reads += 1;
        await Bun.sleep(20);
        if (fail) throw new Error("db down");
        return { sv: "s3", sources: [], revealed: [{ x: 15, y: 15 }] };
      },
      shape: () => "flat",
      warn: () => {},
    });
    const reading = fanOutSight(JSON.stringify({ u: [1], a: [] }));
    await Bun.sleep(5);
    push({ c: [cell(15, 15, 7, { atk: 1111 })] });
    await reading;
    expect(a.sent).toEqual([{ type: "live.zones", z: [[ZONE, 5]] }]);
    // Not held for ever: a push after the failure goes out at once, as versions.
    push({ c: [cell(15, 15, 7, { atk: 1111 })] });
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", z: [[ZONE, 5]] });
    // ... and the sight is tried again after a few seconds.
    fail = false;
    const before = reads;
    await Bun.sleep(5_300);
    expect(reads).toBe(before + 1);
    expect(a.sent.at(-1)).toEqual({ type: "live.sight", sv: "s3" });
    push({ c: [cell(15, 15, 7, { atk: 1111 })] });
    expect(cellsOf(a.sent.at(-1))).toEqual(["15,15"]);
  }, 10_000);

  test("a sight change heard while the sign-in reads the sight makes it read again", async () => {
    sightDelay = 30;
    const signing = signedIn("a");
    await Bun.sleep(10);
    sights.set(1, { sv: "s2", sources: [], revealed: [{ x: 16, y: 16 }] });
    await fanOutSight(JSON.stringify({ u: [1], a: [] }));
    const a = await signing;
    await a.frame({ type: "live.watch", z: [ZONE] });
    a.sent.length = 0;
    push({ c: [cell(15, 15, 7), cell(16, 16, 8)] });
    expect(cellsOf(a.sent[0])).toEqual(["16,16"]);
  });

  test("a sign-in whose sight cannot be read sees nothing (fail closed)", async () => {
    sights.set(1, { sv: "", sources: [], revealed: [] });
    const a = await watching("a", [ZONE]);
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", all: 1, z: [] });
  });

  test("replay after a short break: each cell's latest copy since the last id, cut to the fog, before the versions", async () => {
    log = {
      complete: true,
      entries: [
        { id: "101-0", w: "w", z: { [ZONE]: 3 }, c: [cell(15, 15, 7, { dm: 10 }), cell(16, 16, 8, { atk: 2222 })] },
        { id: "102-0", w: "other", z: { [ZONE]: 9 }, c: [cell(15, 15, 99)] },
        { id: "103-0", w: "w", z: { [ZONE]: 4 }, c: [cell(15, 15, 7, { dm: 40 })] },
      ],
    };
    const a = await watching("a", [ZONE], "100-0");
    expect(logAsked).toEqual(["100-0"]);
    const [replay, versions] = a.sent.slice(-2);
    expect(replay).toEqual({ type: "live.cells", rp: 1, id: "103-0", z: [[ZONE, 4, 3]], c: [cell(15, 15, 7, { dm: 40 })] });
    expect(JSON.stringify(replay)).not.toContain("2222");
    expect(versions).toEqual({ type: "live.zones", all: 1, sv: "s1", z: [[ZONE, 5]] });
  });

  test("a log that no longer reaches back sends no replay: the versions catch up alone", async () => {
    log = { complete: false, entries: [] };
    const a = await watching("a", [ZONE], "100-0");
    expect(a.sent.filter((frame) => frame.type === "live.cells")).toEqual([]);
    expect(a.sent.at(-1)).toEqual({ type: "live.zones", all: 1, sv: "s1", z: [[ZONE, 5]] });
  });

  test("replay asks again a zone holding the player's own cell, or a push that came without cells", async () => {
    log = {
      complete: true,
      entries: [
        { id: "101-0", w: "w", z: { [ZONE]: 3 }, c: [cell(15, 15, 1)] },
        { id: "102-0", w: "w", z: { [ZONE + 1]: 7 }, x: 1 },
      ],
    };
    const a = await watching("a", [ZONE], "100-0");
    const replay = a.sent.find((frame) => frame.type === "live.cells");
    expect(replay).toMatchObject({ z: [[ZONE, 3, 3]], c: [], rz: [ZONE] });
  });
});
