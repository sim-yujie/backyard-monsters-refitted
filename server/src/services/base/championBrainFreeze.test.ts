import { describe, expect, test } from "bun:test";
import { HABITS_VERSION } from "../../game-rules/combat/habits.js";
import type { FlingLog } from "../../game-rules/combat/index.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { YardChampionStanceSchema } from "../../schemas/YardSchemas.js";
import { planChampionEvolve, planChampionForget, planChampionStance, type ChampionSave } from "../yard/champion.js";
import { checkpointSession, newCheckpoint, parseFlingLog, parseStoredCheckpoint, serialiseCheckpoint } from "./attackCheckpoint.js";
import { brainsOf, frozenBrainsOf, newAttackSession, parseAttackSession, serialiseAttackSession } from "./attackSession.js";
import { fightableLog, withFrozenChampions } from "./combat/attackLoot.js";
import { battleReplayInput } from "./combat/battle.js";

/**
 * A champion's brain is frozen into its attack at launch (issue #219): the
 * session keeps it, each checkpoint keeps a copy, and every replay fights the
 * log's champions with that copy and never with what the log or the live
 * save says. And no yard route takes a brain from the client.
 */

const BRAIN = { tower: 40, loot: -80, finish: 0, focus: 120, threat: 10 };
const ZERO = { tower: 0, loot: 0, finish: 0, focus: 0, threat: 0 };
const FORGED = { tower: 200, loot: 200, finish: 200, focus: 200, threat: 200 };
const HOME = "1000239208";

const champion = (t: number, extra: Partial<ChampionData> = {}): ChampionData => ({
  t,
  hp: 10_000,
  l: 4,
  ft: 0,
  fd: 0,
  fb: 0,
  pl: 0,
  status: 0,
  ...extra,
});

const log = (b?: unknown): FlingLog =>
  ({
    v: 1,
    seed: 7,
    events: [
      { kind: "fling", t: 100, x: 0, y: 0, r: 300, monsters: { C1: 5 }, champion: { t: 1, l: 4, ...(b !== undefined && { b }) } },
    ],
  }) as FlingLog;

describe("brainsOf", () => {
  test("freezes each champion's habit book with any habit, made safe, by type; never Krallen's old brain (patch 8.7)", () => {
    expect(
      brainsOf([
        // Gorgo's old brain is not frozen: its habits started fresh (champion modes round 2).
        champion(1, { b: BRAIN }),
        // An old book is migrated as B (owner, 19 Nov): 2+ pips fight at the
        // fixed weight, the rest at 0.
        champion(2, { h: { off: { gun: -500, guard: 40, hall: 90 } } }),
        champion(3),
        champion(4, { h: { def: {} } }),
        champion(5, { b: { tower: 1e9, loot: Number.NaN } as never }),
        { t: 9, b: BRAIN },
        null,
      ])
    ).toEqual({ "2": { v: HABITS_VERSION, off: { gun: -50 } } });
    // Krallen has no Mode: she fights as Flash's Krallen, so her brain stays home.
    expect(brainsOf([champion(5, { b: BRAIN })])).toBeUndefined();
    // A champion with B's learning freezes its Active habits, whatever `h` says.
    expect(
      brainsOf([champion(1, { h: { hyb: { tower: 150 } }, hl: { v: 1, hyb: { loot: { o: 8, d: -1 }, hall: { o: 8 } } } })])
    ).toEqual({ "1": { v: HABITS_VERSION, hyb: { loot: -75 } } });
    expect(brainsOf([champion(1)])).toBeUndefined();
    expect(brainsOf(null)).toBeUndefined();
  });

  test("a session minted before habits keeps its old brains; a book stays a book", () => {
    const raw = { "1": BRAIN, "2": { v: 1, hyb: { tower: -90, near: 5 } }, "5": { v: 1, off: { guard: 50 } } };
    // Drull has no "Stays close"; Krallen has no habits at all.
    expect(frozenBrainsOf(raw)).toEqual({ "1": BRAIN, "2": { v: 1, hyb: { tower: -90 } } });
  });

  test("a Korath session minted before patch 9.3 keeps his old row; a new one freezes today's", () => {
    // hv 1 read Korath's quake row: Offensive had no guard (patch 9.3, `habits.ts`).
    const raw = { "4": { v: 1, off: { quake: 100, guard: 50, gun: 50 }, def: { near: 50 } } };
    expect(frozenBrainsOf(raw)).toEqual({ "4": { v: 1, off: { quake: 100, gun: 50 } } });
    expect(
      brainsOf([champion(4, { h: { off: { quake: 100, guard: 50 } }, hl: { v: 1, off: { guard: { o: 8, d: 1 } } } })])
    ).toEqual({ "4": { v: HABITS_VERSION, off: { guard: 50 } } });
  });

  test("a frozen book stamps the flung Mode's habits with their version, and nothing else", () => {
    const attacker = { champion: [champion(2)] };
    const housed = { [HOME]: { C1: 5 } };
    const book = { "2": { v: 1, off: { gun: 80 }, hyb: { loot: -30 } } };
    const flung = (s: string | undefined) => {
      const sent = {
        v: 1,
        seed: 7,
        events: [
          {
            kind: "fling",
            t: 100,
            x: 0,
            y: 0,
            r: 300,
            monsters: { C1: 5 },
            champion: { t: 2, l: 4, ...(s && { s }), b: FORGED, hv: 1, h: { gun: -100 } },
          },
        ],
      } as FlingLog;
      const event = fightableLog(sent, { ...attacker, brains: book }, housed).events[0]!;
      return event.kind === "fling" ? event.champion : undefined;
    };
    expect(flung("offensive")).toEqual({ t: 2, l: 4, s: "offensive", hv: 1, h: { gun: 80 } });
    expect(flung(undefined)).toEqual({ t: 2, l: 4, hv: 1, h: { loot: -30 } });
    // No habit in that Mode: nothing stamped, which is today's champion.
    expect(flung("defensive")).toEqual({ t: 2, l: 4, s: "defensive" });
  });
});

describe("the frozen brains ride the session and the checkpoint", () => {
  const session = newAttackSession(2, 4242, { [HOME]: { C1: 5 } }, undefined, 30, undefined, undefined, { "1": BRAIN });

  test("a session keeps them through Redis", () => {
    expect(parseAttackSession(serialiseAttackSession(session))?.championBrains).toEqual({ "1": BRAIN });
    // A tampered key is made safe like any other brain.
    const raw = JSON.parse(serialiseAttackSession(session));
    raw.championBrains = { "1": FORGED, "2": "junk", "x": BRAIN };
    expect(parseAttackSession(JSON.stringify(raw))?.championBrains).toEqual({ "1": FORGED });
  });

  test("a session minted before brains has none", () => {
    expect(parseAttackSession(serialiseAttackSession(newAttackSession(2, 4242)))?.championBrains).toBeUndefined();
  });

  test("a checkpoint keeps its own copy for the finaliser", () => {
    const checkpoint = newCheckpoint(session, 9, { tick: 200, flinglog: log(), sources: [HOME] }, 1);
    const stored = parseStoredCheckpoint(serialiseCheckpoint(checkpoint))!;
    expect(checkpointSession(stored).championBrains).toEqual({ "1": BRAIN });
  });
});

describe("the log a client sends", () => {
  test("may carry a brain, which parses", () => {
    expect(parseFlingLog(log(BRAIN))).not.toBeNull();
    expect(parseFlingLog(log({ tower: "lots" }))).toBeNull();
    expect(parseFlingLog(log([1, 2]))).toBeNull();
  });

  test("never fights with its own: the session's frozen copy replaces it, or none", () => {
    const attacker = { champion: [champion(1, { b: { ...ZERO, loot: -200 } })] };
    const housed = { [HOME]: { C1: 5 } };
    const fought = (brains: Record<string, typeof BRAIN> | undefined, sent?: unknown) => {
      const event = fightableLog(log(sent), { ...attacker, brains }, housed).events[0]!;
      return event.kind === "fling" ? event.champion : undefined;
    };
    expect(fought({ "1": BRAIN }, FORGED)).toEqual({ t: 1, l: 4, b: BRAIN });
    expect(fought({ "1": BRAIN })).toEqual({ t: 1, l: 4, b: BRAIN });
    // No frozen brain: none at all, however the log or the live save reads.
    expect(fought(undefined, FORGED)).toEqual({ t: 1, l: 4 });
    expect(fought({ "2": BRAIN }, FORGED)).toEqual({ t: 1, l: 4 });
  });

  test("a replay that does not cut the log down is stamped all the same", () => {
    expect(withFrozenChampions(log(FORGED), { "1": BRAIN }).events[0]).toMatchObject({ champion: { b: BRAIN } });
    expect(withFrozenChampions(log(FORGED), undefined).events[0]).not.toHaveProperty("champion.b");
    const input = battleReplayInput({
      flinglog: log(FORGED),
      session: { attackerid: 2, attackid: 1, startedat: 0, championBrains: { "1": BRAIN } },
      defender: { type: "tribe", buildingdata: {}, buildinghealthdata: {}, resources: {} },
      attacker: { champion: [champion(1)] },
      tick: 200,
    })!;
    expect(input.log.events[0]).toMatchObject({ champion: { b: BRAIN } });
  });
});

describe("the yard routes keep the brain and never take one", () => {
  const CAGE = { "3": { id: 3, t: 114, x: 0, y: 0, l: 1 } };
  const yard = (champions: ChampionData[]): ChampionSave => ({
    buildingdata: { ...CAGE },
    buildinghealthdata: {},
    monsters: { housed: {} },
    champion: champions,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  });

  test("the Mode route's body has no brain in it, and keeps the stored one", () => {
    const body = YardChampionStanceSchema.parse({ type: 1, stance: "offensive", b: FORGED, bs: { n: 99 } });
    expect(body).toEqual({ type: 1, stance: "offensive" });
    const outcome = planChampionStance(yard([champion(1, { b: BRAIN, bs: { n: 3 } })]), body.type, body.stance);
    expect(outcome.slices.champion[0]).toMatchObject({ s: "offensive", b: BRAIN, bs: { n: 3 } });
  });

  test("the brain persists through a level-up", () => {
    const outcome = planChampionEvolve(yard([champion(1, { l: 2, hp: 60_000, b: BRAIN, bs: { n: 7, off: 0.4 } })]), 1_800_000_000);
    expect(outcome.slices.champion[0]).toMatchObject({ l: 3, b: BRAIN, bs: { n: 7, off: 0.4 } });
  });

  test("Forget wipes one Mode's habits and keeps the rest", () => {
    const stored = champion(1, { h: { off: { guard: 60 }, hyb: { loot: 90 } }, hs: { n: 9, off: { n: 4, u: { main: 0.5 } } } });
    const outcome = planChampionForget(yard([stored]), 1, "offensive");
    // Migrated to B on the way (owner, 19 Nov): Hybrid's loot is Active at 75.
    expect(outcome.slices.champion[0]).toMatchObject({
      h: { hyb: { loot: 75 } },
      hl: { v: 1, hyb: { loot: { o: 8, d: 1 } } },
      hs: { n: 9, off: { n: 4 } },
    });
    expect(outcome.slices.champion[0]!.hl).not.toHaveProperty("off");
    const all = planChampionForget(yard([champion(1, { h: { off: { guard: 60 } } })]), 1, "offensive");
    expect(all.slices.champion[0]).not.toHaveProperty("h");
    expect(all.slices.champion[0]!.hl).toEqual({ v: 1 });
    // Krallen has no habits to forget.
    expect(() => planChampionForget(yard([champion(5)]), 5, "hybrid")).toThrow();
  });
});
