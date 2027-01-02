import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, PlayerCell, WildMonsterCell } from "@/api/types";
import { campVerdict, verdictUntil, type CampFactsHeld } from "./campVerdict";
import { PlanBook } from "./planBook";
import { REPEAT_WINDOW_SECONDS } from "./rules/cap";
import type { SavedPlan } from "./rules/verdict";

/** What the map says by itself; that the rule is the server's is held by the server's own test (`autoAttack.test.ts`). */

const NOW = 1_800_000_000;
const HOME = "10000000240208";
const NEAR = "10000000242208";
const FAR = "10000000270208";
const CELL = { col: 241, row: 208 };

const PLAN: SavedPlan = {
  tribe: "Kozu",
  level: 35,
  recordedOn: { baseid: HOME, x: 240, y: 208 },
  recordedAt: 100,
  monsters: { C1: 50 },
  champions: [],
  bombs: [],
  siege: false,
  flings: [{ m: { C1: 50 } }],
};

const bookWith = async (plans: SavedPlan[], starts: number[] = []): Promise<PlanBook> => {
  const book = new PlanBook({ userId: 1, fetcher: async () => ({ error: 0, plans, starts, stamp: [100, 0] }) });
  await book.load();
  return book;
};

const own = (bid: string, col: number, housed: Record<string, number>, more: Partial<PlayerCell> = {}) => ({
  col,
  row: 208,
  cell: { bid, b: bid === HOME ? 2 : 3, mine: 1, f: 4, p: 0, m: { housed }, ...more } as PlayerCell,
});

const camp = (more: Partial<WildMonsterCell> = {}): WildMonsterCell => ({ uid: 0, b: 1, i: 120, bid: "10000000241208", n: "Kozu", l: 35, dm: 0, d: 0, ...more });

const held = async (more: Partial<CampFactsHeld> = {}): Promise<CampFactsHeld> => ({
  cell: CELL,
  camp: camp(),
  book: await bookWith([PLAN]),
  ownCells: [own(HOME, 240, { C1: 60 })],
  ownSave: { baseid: HOME, outposts: [], academy: {}, champion: [], catapult: 0 } as unknown as BaseLoadResponse,
  pool: { r1: 0, r2: 0, r3: 5_000_000, r4: 0 },
  now: NOW,
  settled: true,
  ...more,
});

const withOutposts = (...ids: [number, string][]) =>
  ({ baseid: HOME, outposts: ids.map(([x, id]) => [x, 208, id]), academy: {}, champion: [], catapult: 0 }) as unknown as BaseLoadResponse;

const answerOf = async (more: Partial<CampFactsHeld> = {}) => {
  const verdict = campVerdict(await held(more));
  if (verdict.kind !== "answer") throw new Error(`no answer: ${verdict.kind}`);
  return verdict.answer;
};

describe("campVerdict", () => {
  it("ready: the army, the fee and the count, from what the map holds", async () => {
    const answer = await answerOf({ book: await bookWith([PLAN], [NOW - 10]) });
    expect(answer).toMatchObject({ missing: [], moves: [], outOfRange: false, underAttack: false, fresh: true, fee: 2_000_000, overRoom: null });
    expect(answer.plan).toMatchObject({ tribe: "Kozu", level: 35, recordedAt: 100, monsters: { C1: 50 } });
    expect(answer.repeats).toEqual({ left: 99, cap: 100, nextBackAt: NOW - 10 + REPEAT_WINDOW_SECONDS });
  });

  it("says what is short, of monsters and of putty", async () => {
    const answer = await answerOf({ ownCells: [own(HOME, 240, { C1: 20 })], pool: { r3: 1 } });
    expect(answer.missing).toEqual([
      { kind: "monster", id: "C1", need: 50, have: 20 },
      { kind: "fee", need: 2_000_000, have: 1 },
    ]);
  });

  it("tells a scratched camp, one under attack, and one out of range", async () => {
    expect(await answerOf({ camp: camp({ sc: 1 }) })).toMatchObject({ damage: 0, fresh: false });
    expect(await answerOf({ camp: camp({ ca: NOW + 5 }) })).toMatchObject({ underAttack: true });
    expect(await answerOf({ camp: camp({ ca: NOW - 5 }) })).toMatchObject({ underAttack: false });
    expect(await answerOf({ cell: { col: 300, row: 208 } })).toMatchObject({ outOfRange: true, missing: [] });
  });

  it("names a shielded outpost when only it could give the army", async () => {
    const shielded = own(NEAR, 242, { C1: 60 }, { p: 1, pe: NOW + 60, atk: NOW + 60 });
    const answer = await answerOf({ ownCells: [own(HOME, 240, {}), shielded], ownSave: withOutposts([242, NEAR]) });
    expect(answer.shielded).toEqual([{ baseid: NEAR, x: 242, y: 208, ends: NOW + 60 }]);
  });

  it("no plan: answered without the yards", async () => {
    const answer = await answerOf({ book: await bookWith([]), ownCells: [], ownSave: null });
    expect(answer).toMatchObject({ plan: null, missing: [], outOfRange: false });
  });

  it("asks only when monsters must move in or a yard is not held, with one key for the same facts", async () => {
    const far = (count: number, c9 = 0) => ({
      ownCells: [own(HOME, 240, {}), own(FAR, 270, { C1: count, C9: c9 }, { f: 1 })],
      ownSave: withOutposts([270, FAR]),
    });
    const moves = campVerdict(await held(far(60)));
    expect(moves.kind).toBe("ask");
    // A monster the plan does not use hatched out of range: nothing to ask again about.
    expect(campVerdict(await held(far(60, 5)))).toEqual(moves);
    expect(campVerdict(await held(far(70)))).not.toEqual(moves);
    expect(campVerdict(await held({ ownSave: withOutposts([270, FAR]) })).kind).toBe("ask");
    // Refused for the putty anyway: nothing would move, so nothing is asked.
    expect(campVerdict(await held({ ...far(60), pool: { r3: 0 } })).kind).toBe("answer");
  });

  it("waits for the book, and asks the server camp by camp when it could not be had", async () => {
    expect(campVerdict(await held({ book: new PlanBook({ userId: 1, fetcher: () => new Promise(() => undefined) }) })).kind).toBe("wait");
    const broken = new PlanBook({ userId: 1, fetcher: () => Promise.reject(new Error("offline")) });
    await broken.load();
    expect(campVerdict(await held({ book: broken })).kind).toBe("ask");
  });

  it("knows when the clock next changes it", async () => {
    expect(verdictUntil(await held())).toBe(Infinity);
    const facts = await held({ camp: camp({ ca: NOW + 90 }), ownCells: [own(NEAR, 242, {}, { pe: NOW + 30 })], book: await bookWith([PLAN], [NOW - REPEAT_WINDOW_SECONDS + 20]) });
    expect(verdictUntil(facts)).toBe(NOW + 20);
  });
});
