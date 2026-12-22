import { expect, it } from "vitest";
import type { PracticeView, PracticeYard, YardArmy } from "@/api/dominionTypes";
import { maxHp } from "@/game/combat/rules/stats";
import { readWork } from "@/game/yard/buildingWork";
import { eventYardLoad, eventYardWork } from "./eventYardLoad";

const now = 1_800_000_000;
const home: PracticeYard = {
  id: 132, x: 4, y: 4, kind: "main", name: "Amber Bat", mine: true, inRange: true,
  damage: 0, shieldUntil: 0, repairAt: 0, captureCost: 0, canCapture: false, kit: 0,
  buildingdata: Object.fromEntries([44, 42, 41, 40, 43, 49, 7].map(id => [
    String(id), { id, t: id === 49 ? 16 : id === 7 ? 1 : 13, l: 3, x: 0, y: 0 },
  ])),
  buildinghealthdata: {}, champion: [],
};

type Line = YardArmy["hatcheries"][number];
const line = (id: number, hatching: Line["hatching"] = null, working = true): Line =>
  ({ id, level: 3, working, hatching, queue: [], stacks: 4, size: 20 });

function fixture(): PracticeView {
  return {
    now, revision: 1, startsAt: now, endsAt: now + 86400, day: 1, attacksLeft: 100, switchesLeft: 1,
    army: { housed: {}, capacity: 2160, used: 0, champions: [], queue: [] },
    armies: [{
      cell: home.id, kind: "main", housed: {}, capacity: 2160, used: 0, flinger: 4, range: 10, shieldUntil: 0, underAttack: false,
      hatcheries: [
        line(40), line(41, { id: "C1", readyAt: 0 }, false), line(42, { id: "C12", readyAt: now + 240 }),
        line(43, { id: "C3", readyAt: now, stalled: true }), line(44),
      ],
      hcc: { level: 3, working: true, queue: [], stacks: 10, size: 30, presets: 6 },
    }],
    alias: home.name, home: home.id, yard: home, cells: [home], size: 32, cap: 1000,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 }, standings: [], log: [], message: "", repeatCell: null,
  };
}

it("matches the working hatchery to its building and stops at the accelerated server deadline", () => {
  const state = fixture();
  let local = 50;
  const source = eventYardWork(state, eventYardLoad(state, home), () => local)!;
  const work = readWork(source.save());
  expect(source.save().monsters?.hid).toEqual([40, 41, 42, 43, 44]);
  expect(source.save().monsters?.hstage).toEqual([0, 0, 1, 2, 0]);
  expect(work.get(42)).toBe(now + 240);
  expect(work.get(49)).toBe(now + 240);
  expect(work.get(7)).toBe(state.endsAt);
  for (const id of [40, 41, 43, 44]) expect(work.has(id)).toBe(false);
  local += 240;
  expect(source.now()).toBe(work.get(42));
});

it("stops a busy line at its deadline until a snapshot assigns the next queued monster", () => {
  const state = fixture();
  state.armies[0]!.hcc!.queue.push({ id: "C12", count: 4 });
  let local = 0;
  const source = eventYardWork(state, eventYardLoad(state, home), () => local)!;
  const work = readWork(source.save());
  expect(work.get(42)).toBe(now + 240);
  expect(work.has(41)).toBe(false);
  expect(work.has(43)).toBe(false);
  local += 240;
  expect(work.get(42)).toBe(source.now());

  const updated = { ...state, now: now + 240, armies: [{ ...state.armies[0]!, hatcheries: [
    line(40, { id: "C12", readyAt: now + 480 }), line(42),
  ] }] };
  const refreshed = readWork(eventYardWork(updated, eventYardLoad(updated, home), () => local)!.save());
  expect(refreshed.get(40)).toBe(now + 480);
  expect(refreshed.has(42)).toBe(false);
  expect(refreshed.get(49)).toBe(now + 480);
});

it("automatically collects independent of the local buffer and uses the appropriate damage threshold", () => {
  const state = fixture();
  const snapper = { ...home.buildingdata["7"]!, st: Number.MAX_SAFE_INTEGER, hp: 0 };
  const tile = { ...home, buildingdata: { "7": snapper } };
  const half = maxHp(snapper.t, snapper.l ?? 1) / 2;
  const load = (kind: "main" | "outpost", hp: number) =>
    eventYardLoad(state, { ...tile, kind, buildinghealthdata: { "7": hp } });
  const work = (kind: "main" | "outpost", hp: number) => readWork(eventYardWork(state, load(kind, hp))!.save());

  expect(work("main", half).get(7)).toBe(state.endsAt);
  expect(work("main", half - 1).has(7)).toBe(false);
  expect(work("outpost", 1).get(7)).toBe(state.endsAt);
  expect(work("outpost", 0).has(7)).toBe(false);
  const native = eventYardLoad(state, { ...tile, buildingdata: { "7": { ...snapper, hp: undefined } } });
  expect(readWork(native).has(7)).toBe(false);
});

it("paints an outpost's own Hatcheries, and nobody's outside active play", () => {
  const state = fixture();
  const post = { ...home, id: 8, kind: "outpost" } as const;
  state.armies.push({ ...state.armies[0]!, cell: 8, kind: "outpost", hcc: null, hatcheries: [line(42, { id: "C1", readyAt: now + 9 })] });
  expect(readWork(eventYardLoad(state, post)).get(42)).toBe(now + 9);
  for (const load of [
    eventYardLoad(state, { ...home, mine: false }),
    eventYardLoad(state, { ...home, id: 9, kind: "outpost" }),
    eventYardLoad({ ...state, preparing: true }, home),
    eventYardLoad({ ...state, now: state.endsAt }, home),
  ]) {
    expect(load.monsters?.h).toBeUndefined();
    expect(readWork(load).has(42)).toBe(false);
  }
  for (const stopped of [{ ...state, preparing: true }, { ...state, now: state.endsAt }]) {
    expect(eventYardWork(stopped, eventYardLoad(stopped, home))).toBeNull();
  }
});
