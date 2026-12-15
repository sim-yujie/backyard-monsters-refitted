import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  basesaveidField,
  buildAttackData,
  loadAttack,
  loadAttackOn,
  saveAttack,
  viewBase,
} from "./base";
import type { AttackData, BaseLoadResponse } from "./types";
import { RULES_STAMP } from "./rulesStamp";
import { ATTACK_STATS_STAMP } from "@/game/attack/attackStatsVersion";
import manifest from "@/game/combat/rules/MANIFEST.json";
import type { AttackRoster } from "@/game/attack/attackTarget";
import { currentSeason, setSeason } from "@/game/season";
import { ATTACK_CHAMPION_PROPS, ATTACK_MONSTER_PROPS } from "@/game/attack/attackStats";
import { forgetOwnShield, noteOwnShield, ownShieldLeft } from "@/game/attack/ownShield";
import { runAutoAttack } from "./autoAttack";

/** A real own-yard load of the sandbox account, captured from the dev server. */
const sandbox = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../test/fixtures/baseload-sandbox-yard.json", import.meta.url)),
    "utf8",
  ),
) as BaseLoadResponse;

/**
 * What the server was actually sent.
 *
 * The three calls are form posts, so the thing worth testing is the thing the
 * server has to agree with: the path, the `type`, and structure
 * JSON-stringified into a single form field rather than sent as nested JSON.
 */
const sent: { url: string; body: URLSearchParams }[] = [];

const stubFetch = (payload: Record<string, unknown> = {}): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      sent.push({ url, body: new URLSearchParams(String(init.body)) });
      return Promise.resolve(
        new Response(JSON.stringify({ error: 0, ...payload }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
  sent.length = 0;
});

/**
 * The sandbox yard's own roster, as the map would gather it: its housed
 * monsters (`monsters.housed`) at its academy levels, and both its champions.
 */
const sandboxRoster = (): AttackRoster => {
  const housed = (sandbox.monsters?.housed ?? {}) as Record<string, number>;
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(sandbox.academy ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }
  return {
    monsters: housed,
    levels,
    champions: sandbox.champion ?? [],
    flingerLevel: 4,
    catapultLevel: 1,
    resources: null,
    sources: [{ baseid: sandbox.baseid, m: sandbox.monsters ?? {} }],
    siege: null,
  };
};

describe("buildAttackData", () => {
  it("declares every housed monster type with its count and full stat block", () => {
    const data = buildAttackData(sandboxRoster());

    expect(data.monsters.map((monster) => [monster.id, monster.count])).toEqual([
      ["C14", 25],
      ["C15", 2],
    ]);
    // The whole block, not the combat subset: the server compares every key
    // of its own `props`, including the hatching and training ladders.
    expect(data.monsters[0]!.stats).toEqual(ATTACK_MONSTER_PROPS["C14"]);
    for (const key of ["speed", "health", "damage", "cTime", "cResource", "cStorage", "bucket", "targetGroup", "hTime", "hResource"]) {
      expect(data.monsters[0]!.stats).toHaveProperty(key);
    }
  });

  it("declares every owned champion as G<t> with its full prop block", () => {
    const data = buildAttackData(sandboxRoster());

    expect(data.champions.map((champion) => champion.type)).toEqual(["G5", "G3"]);
    expect(data.champions[0]!.stats).toEqual(ATTACK_CHAMPION_PROPS["G5"]!.props);
    for (const key of ["healtime", "feedShiny", "offset_x", "bonusFeedTime", "movement", "attack"]) {
      expect(data.champions[0]!.stats).toHaveProperty(key);
    }
  });

  it("leaves out an id the stat table does not know rather than sending it", () => {
    const roster: AttackRoster = {
      monsters: { C1: 3, XX: 9 },
      levels: {},
      champions: [{ t: 9, hp: 1, l: 1, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 }],
      flingerLevel: 1,
      catapultLevel: 0,
      resources: null,
      sources: [],
      siege: null,
    };
    const data = buildAttackData(roster);
    expect(data.monsters.map((monster) => monster.id)).toEqual(["C1"]);
    expect(data.champions).toEqual([]);
  });

  it("skips a zero count", () => {
    const data = buildAttackData({ ...sandboxRoster(), monsters: { C1: 0, C2: 4 } });
    expect(data.monsters.map((monster) => monster.id)).toEqual(["C2"]);
  });
});

describe("loadAttack", () => {
  it("posts wmattack for a wild monster camp with attackData as one JSON field", async () => {
    stubFetch({ attackid: 4711, basesaveid: 9, buildingdata: {} });
    const response = await loadAttack("21970243208", "wild", sandboxRoster());

    const call = sent[0]!;
    expect(call.url).toContain("/base/load");
    expect(call.body.get("type")).toBe("wmattack");
    expect(call.body.get("baseid")).toBe("21970243208");
    expect(call.body.get("mapversion")).toBe("2");

    const data = JSON.parse(String(call.body.get("attackData"))) as AttackData;
    expect(data).toEqual(buildAttackData(sandboxRoster()));
    expect(response.attackid).toBe(4711);
  });

  it("posts attack for a player's main yard and for an outpost", async () => {
    stubFetch();
    await loadAttack("1000", "main", sandboxRoster());
    await loadAttack("1001", "outpost", sandboxRoster());
    expect(sent.map((call) => call.body.get("type"))).toEqual(["attack", "attack"]);
  });

  it("carries this page's battle rules, the combat MANIFEST's version (owner's fix 1, 23 Nov 2026)", async () => {
    stubFetch();
    await loadAttack("1000", "main", sandboxRoster());
    expect(sent[0]!.body.get("rules")).toBe(manifest.version);
    expect(RULES_STAMP).toMatch(/^[0-9a-f]{16}$/);
  });

  it("says what to do with the shielded outposts in reach (desk card pvp-war1)", async () => {
    stubFetch();
    const roster = sandboxRoster();
    const shielded = { ...roster, sources: [...roster.sources, { baseid: "9", m: { housed: { C1: 1 } }, shield: { ends: 1, col: 1, row: 1 } }] };
    await loadAttack("1000", "main", roster);
    await loadAttack("1000", "main", shielded);
    await loadAttack("1000", "main", { ...roster, keepShields: true });
    await loadAttack("1000", "wild", roster, { smartMoves: "k", shields: "keep" });
    expect(sent.map((call) => call.body.get("shields"))).toEqual([null, "use", "keep", "keep"]);
  });

  it("carries this page's attack-stats stamp beside it (beta 10)", async () => {
    stubFetch();
    await loadAttack("1000", "main", sandboxRoster());
    expect(sent[0]!.body.get("stats")).toBe(ATTACK_STATS_STAMP);
    expect(ATTACK_STATS_STAMP).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("saveAttack's battle rules", () => {
  it("carries the same stamp as the start", async () => {
    stubFetch({ basesaveid: 9 });
    await saveAttack({ baseid: "1000", basesaveid: 9, attackid: 1 });
    expect(sent[0]!.body.get("rules")).toBe(RULES_STAMP);
  });
});

describe("loadAttackOn (Map Room 1, #132)", () => {
  it("names Map Room 1 on a Map Room 1 target and the default on a Map Room 2 one", async () => {
    stubFetch();
    await loadAttackOn({ baseid: "11", kind: "wild", roster: sandboxRoster(), mapversion: 1 });
    await loadAttackOn({ baseid: "1000", kind: "main", roster: sandboxRoster(), mapversion: 1 });
    await loadAttackOn({ baseid: "21970243208", kind: "wild", roster: sandboxRoster() });
    const sentAs = sent.map((call) => [
      call.body.get("type"),
      call.body.get("baseid"),
      call.body.get("mapversion"),
    ]);
    expect(sentAs).toEqual([
      ["wmattack", "11", "1"],
      ["attack", "1000", "1"],
      ["wmattack", "21970243208", "2"],
    ]);
  });
});

describe("viewBase", () => {
  it("sends view for a player cell with no attackData", async () => {
    stubFetch();
    await viewBase("1000", "main");

    const call = sent[0]!;
    expect(call.url).toContain("/base/load");
    expect(call.body.get("type")).toBe("view");
    expect(call.body.get("baseid")).toBe("1000");
    expect(call.body.has("attackData")).toBe(false);
  });

  it("sends wmview for a wild monster camp with no attackData", async () => {
    stubFetch();
    await viewBase("21970243208", "wild");
    expect(sent[0]!.body.get("type")).toBe("wmview");
    expect(sent[0]!.body.has("attackData")).toBe(false);
  });
});

describe("saveAttack", () => {
  it("posts each structured field as its own JSON string and the scalars as strings", async () => {
    stubFetch({ basesaveid: 9 });
    await saveAttack({
      baseid: "21970243208",
      basesaveid: 9,
      attackid: 4711,
      over: true,
      buildinghealthdata: { "3": 120 },
      damage: 42,
      destroyed: 0,
      attackloot: { r1: 10, r2: 0, r3: 0, r4: 0 },
      resources: { r1: -10, r2: 0, r3: 0, r4: 0 },
      attackreport: "Flung 25 C14",
      flinglog: { v: 1, seed: 7, events: [] },
    });

    const call = sent[0]!;
    expect(call.url).toContain("/base/save");
    expect(call.body.get("baseid")).toBe("21970243208");
    expect(call.body.get("basesaveid")).toBe("9");
    expect(call.body.get("attackid")).toBe("4711");
    expect(call.body.get("over")).toBe("1");
    expect(call.body.get("buildinghealthdata")).toBe('{"3":120}');
    expect(call.body.get("damage")).toBe("42");
    expect(call.body.get("destroyed")).toBe("0");
    expect(call.body.get("attackloot")).toBe('{"r1":10,"r2":0,"r3":0,"r4":0}');
    expect(call.body.get("resources")).toBe('{"r1":-10,"r2":0,"r3":0,"r4":0}');
    expect(call.body.get("attackreport")).toBe("Flung 25 C14");
    expect(JSON.parse(String(call.body.get("flinglog")))).toEqual({ v: 1, seed: 7, events: [] });
  });

  it('sends basesaveid "0" for a Map Room 1 tribe, whose load carries none (#161)', async () => {
    stubFetch();
    const tribe = { baseid: "11", attackid: 5, over: true } as const;
    await saveAttack({ ...tribe, basesaveid: undefined as unknown as number });
    await saveAttack({ ...tribe, basesaveid: 0 });
    await saveAttack({ ...tribe, basesaveid: 9 });
    expect(sent.map((call) => call.body.get("basesaveid"))).toEqual(["0", "0", "9"]);
    expect(basesaveidField(Number.NaN)).toBe("0");
  });

  it("sends nothing for a field that was not given", async () => {
    stubFetch({ basesaveid: 9 });
    await saveAttack({ baseid: "1000", basesaveid: 9, attackid: 1 });

    const call = sent[0]!;
    expect([...call.body.keys()].sort()).toEqual(["attackid", "baseid", "basesaveid", "rules"]);
  });

  it("sends over as 0 when the attack continues", async () => {
    stubFetch({ basesaveid: 9 });
    await saveAttack({ baseid: "1000", basesaveid: 9, attackid: 1, over: false });
    expect(sent[0]!.body.get("over")).toBe("0");
  });

  it("sends the save that outlives the page as a keepalive JSON body with the token it was given (#138)", async () => {
    const init: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, request: RequestInit) => {
        init.push(request);
        return Promise.resolve(new Response(JSON.stringify({ error: 0 }), { status: 200 }));
      }),
    );
    await saveAttack(
      { baseid: "1000", basesaveid: 9, attackid: 1, over: true, tick: 2400, left: true, attackloot: { r1: 5, r2: 0, r3: 0, r4: 0 } },
      { keepalive: true, token: "t0k" },
    );

    const request = init[0]!;
    expect(request.keepalive).toBe(true);
    const headers = new Headers(request.headers);
    expect(headers.get("Authorization")).toBe("Bearer t0k");
    expect(headers.get("Content-Type")).toBe("application/json");
    // The same string fields the form carries, so the server reads one body either way.
    expect(JSON.parse(String(request.body))).toEqual({
      baseid: "1000",
      basesaveid: "9",
      attackid: "1",
      over: "1",
      tick: "2400",
      left: "1",
      attackloot: '{"r1":5,"r2":0,"r3":0,"r4":0}',
      rules: RULES_STAMP,
    });
  });
});

describe("the season off a base load", () => {
  afterEach(() => setSeason("normal"));

  it("dresses the yard for Halloween while the load says it is on, and back after", async () => {
    stubFetch({ basesaveid: 9, buildingdata: {}, activeevents: ["halloween"] });
    await viewBase("21970243208", "wild");
    expect(currentSeason()).toBe("halloween");

    stubFetch({ basesaveid: 9, buildingdata: {} });
    await viewBase("21970243208", "wild");
    expect(currentSeason()).toBe("normal");
  });
});

describe("an attack start forgets the player's own shield where the server ends it (owner, 15 Dec 2026)", () => {
  const shielded = (): void => noteOwnShield({ protected: Date.now() / 1000 + 86_400, currenttime: Date.now() / 1000 });
  afterEach(() => forgetOwnShield());

  it("a Map Room 2 camp, a player's yard and a Repeat attack end it", async () => {
    stubFetch();
    shielded();
    await loadAttackOn({ baseid: "21970243208", kind: "wild", roster: sandboxRoster() });
    expect(ownShieldLeft()).toBe(0);
    shielded();
    await loadAttackOn({ baseid: "1000", kind: "main", roster: sandboxRoster(), mapversion: 1 });
    expect(ownShieldLeft()).toBe(0);
    shielded();
    await runAutoAttack("21970243208");
    expect(ownShieldLeft()).toBe(0);
  });

  it("a Map Room 1 tribe keeps it", async () => {
    stubFetch();
    shielded();
    await loadAttackOn({ baseid: "11", kind: "wild", roster: sandboxRoster(), mapversion: 1 });
    expect(ownShieldLeft()).toBeGreaterThan(0);
  });
});
