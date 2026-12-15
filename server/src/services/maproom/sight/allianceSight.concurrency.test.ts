import { describe, expect, mock, setSystemTime, test } from "bun:test";

import { BaseType } from "../../../enums/Base.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import type { RevealedCell, SightSource } from "../../../game-rules/maproom/sight.js";

/**
 * The in-memory alliance sight never loses a mark (review of PR #735): a
 * write, with its announcement, lands at every await point of a first read
 * (`build`) and of a look that catches up (`catchUp`): just before the read
 * there takes its snapshot, or just after (the read missed the write, and the
 * mark arrives before the code goes on). The look after must then hold
 * exactly what a full rebuild from the rows holds. Also: a failed member-list
 * read keeps the membership change, and a disbanded alliance's state is
 * dropped.
 */

type Row = Record<string, unknown>;
const tables = new Map<unknown, Row[]>([[User, []], [Save, []]]);

/** The write fired at one await point (by count), or none. */
let fireAt = 0;
let calls = 0;
let fired = false;
let write: (() => void) | undefined;
let failUserFind = false;

/** One await point: the write lands before or after the read's snapshot. */
let when: "before" | "after" = "after";
const point = async <T>(read: () => T): Promise<T> => {
  calls += 1;
  const hit = calls === fireAt && write;
  if (hit && when === "before") {
    fired = true;
    write!();
  }
  const value = read();
  await Promise.resolve();
  if (hit && when === "after") {
    fired = true;
    write!();
  }
  return value;
};

const copy = (row: Row): Row => structuredClone(row);
const em = {
  find: (entity: unknown, where: Row) =>
    point(() => {
      if (entity === User && failUserFind) {
        failUserFind = false;
        throw new Error("Postgres went away");
      }
      return (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where)).map(copy);
    }),
  findOne: (entity: unknown, where: Row) =>
    point(() => {
      const row = (tables.get(entity) ?? []).find((r) => matchesWhere(r, where));
      return row ? copy(row) : null;
    }),
};
const strings = new Map<string, string>();
const memory = memoryRedis(strings);
const redis = {
  ...memory,
  get: (key: string) => point(() => strings.get(key) ?? null),
  set: (...args: Parameters<typeof memory.set>) => point(() => memory.set(...args)),
};
mock.module("../../../server.js", () => ({ postgres: { em }, redis }));

const { allianceSight, allianceSightMemory, noteMemberChanged, noteMembershipChanged, resetAllianceSights } = await import(
  "./allianceSight.js"
);
const { applySightNotice } = await import("./sightNotices.js");
const { flingerLevelsNow } = await import("../../yard/flingerLevelsNow.js");
const { ownRevealedCells, ownSources } = await import("./sightBuilder.js");

const WORLD = "w1";
const ALLIANCE = 7;
const NOW = 1_900_000_000;

const flingerRow = (baseid: string, level: number, upgrading = false): Row => ({
  baseid,
  flinger: level,
  savetime: NOW,
  buildingdata: { "9": { id: 9, t: 5, l: level, X: 0, Y: 0, ...(upgrading ? { cU: 50, cL: 32_400 } : {}) } },
  buildinghealthdata: {},
});

const mainRow = (userid: number, x: number, y: number, outposts: [number, number, string][], level: number): Row => ({
  ...flingerRow(`m${userid}`, level),
  type: BaseType.MAIN,
  userid,
  worldid: WORLD,
  homebase: [String(x), String(y)],
  outposts,
});

/** Three members (1-3), a player outside (4), a player not yet in (5). */
const seed = () => {
  tables.set(User, [
    { userid: 1, alliance_id: ALLIANCE },
    { userid: 2, alliance_id: ALLIANCE },
    { userid: 3, alliance_id: ALLIANCE },
    { userid: 4, alliance_id: null },
    { userid: 5, alliance_id: null },
  ]);
  tables.set(Save, [
    mainRow(1, 100, 100, [[110, 100, "o1"], [120, 100, "o2"]], 2),
    flingerRow("o1", 1),
    flingerRow("o2", 3, true),
    mainRow(2, 200, 200, [[210, 200, "o3"]], 1),
    flingerRow("o3", 2),
    mainRow(3, 300, 300, [], 4),
    mainRow(4, 400, 400, [[410, 400, "o4"]], 2),
    flingerRow("o4", 2),
    mainRow(5, 500, 500, [], 3),
  ]);
};

const users = () => tables.get(User)!;
const saves = () => tables.get(Save)!;
const mainOf = (userid: number) => saves().find((s) => s.type === BaseType.MAIN && s.userid === userid)!;
const yardOf = (baseid: string) => saves().find((s) => s.baseid === baseid)!;

/** Each write as the server makes it, announced as the server (or the database's notice) announces it. */
const writes: Record<string, () => void> = {
  "a member loses an outpost": () => {
    const list = mainOf(1).outposts as [number, number, string][];
    const lost = list.shift()!;
    (mainOf(4).outposts as unknown[]).push(lost);
    yardOf(lost[2]).userid = 4;
    noteMemberChanged(ALLIANCE, 1, "bases");
  },
  "a member wins an outpost": () => {
    const won = (mainOf(4).outposts as [number, number, string][]).shift()!;
    (mainOf(2).outposts as unknown[]).push(won);
    noteMemberChanged(ALLIANCE, 2, "bases");
  },
  "a Flinger level moves (database notice)": () => {
    const yard = yardOf("o3");
    yard.flinger = 4;
    yard.buildingdata = flingerRow("o3", 4).buildingdata;
    applySightNotice(`y:${ALLIANCE}:2:o3`);
  },
  "a member moves": () => {
    mainOf(3).homebase = ["350", "320"];
    noteMemberChanged(ALLIANCE, 3, "bases");
  },
  "a player joins": () => {
    users().find((u) => u.userid === 5)!.alliance_id = ALLIANCE;
    noteMembershipChanged(ALLIANCE);
  },
  "a member leaves (database notice)": () => {
    users().find((u) => u.userid === 3)!.alliance_id = null;
    applySightNotice(`m:${ALLIANCE}`);
  },
};

const key = (list: readonly { x: number; y: number; reach?: number }[]) =>
  list.map((c) => `${c.x},${c.y},${c.reach ?? ""}`).sort().join(";");

/** The full rebuild, read straight off the rows. */
const reference = async () => {
  const saved = fireAt;
  fireAt = 0;
  const members = users().filter((u) => u.alliance_id === ALLIANCE).map((u) => u.userid);
  const mains = saves().filter((s) => s.type === BaseType.MAIN && s.worldid === WORLD && members.includes(s.userid));
  const levels = await flingerLevelsNow(
    mains.flatMap((s) => [s.baseid as string, ...(s.outposts as [number, number, string][]).map(([, , b]) => b)]),
  );
  fireAt = saved;
  const sources: SightSource[] = [];
  const revealed: RevealedCell[] = [];
  for (const s of mains) {
    const own = {
      homebase: s.homebase as string[],
      flinger: levels.has(s.baseid as string) ? levels.get(s.baseid as string) : (s.flinger as number),
      outposts: s.outposts as [number, number, string][],
    };
    sources.push(...ownSources(own, levels));
    revealed.push(...ownRevealedCells(own));
  }
  return { sources: key(sources), revealed: key(revealed) };
};

const look = () => allianceSight(ALLIANCE, WORLD, 0, "flat");

const expectMatchesRebuild = async (label: string) => {
  fireAt = 0;
  const view = await look();
  const expected = await reference();
  expect({ label, sources: key(view.sources()), revealed: key(view.revealed()) }).toEqual({ label, ...expected });
  // And the same fingerprint as an alliance read whole from scratch.
  const fingerprint = view.fingerprint;
  resetAllianceSights();
  expect({ label, fingerprint: (await look()).fingerprint }).toEqual({ label, fingerprint });
};

const fresh = () => {
  setSystemTime(new Date(NOW * 1000));
  strings.clear();
  seed();
  resetAllianceSights();
  fireAt = 0;
  calls = 0;
  fired = false;
  write = undefined;
  failUserFind = false;
};

describe("a mark announced at any await point of a look is never lost", () => {
  for (const phase of ["the first read (build)", "a look that catches up (catchUp)"] as const) {
    for (const [name, change] of Object.entries(writes)) {
      for (const moment of ["before", "after"] as const) {
        test(`${phase}: ${name}, ${moment} the read`, async () => {
          let points = 0;
          for (let k = 1; k < 100; k++) {
            fresh();
            if (phase !== "the first read (build)") {
              await look();
              // Work for every part of the catch-up: the member list, a member, a Flinger.
              noteMembershipChanged(ALLIANCE);
              noteMemberChanged(ALLIANCE, 1, "all");
              noteMemberChanged(ALLIANCE, 2, { yards: ["o3"] });
            }
            when = moment;
            write = change;
            calls = 0;
            fired = false;
            fireAt = k;
            await look();
            if (!fired) break;
            points = k;
            await expectMatchesRebuild(`${phase} / ${name} / ${moment} / await point ${k}`);
          }
          // Every await point was tried (and there were some).
          expect(points).toBeGreaterThan(3);
        });
      }
    }
  }
});

describe("a failed member-list read keeps the membership change", () => {
  test("the next look reads the member list again", async () => {
    fresh();
    await look();
    users().find((u) => u.userid === 5)!.alliance_id = ALLIANCE;
    noteMembershipChanged(ALLIANCE);
    failUserFind = true;
    await expect(look()).rejects.toThrow("Postgres went away");
    const view = await look();
    const expected = await reference();
    expect(key(view.sources())).toEqual(expected.sources);
    expect(view.sources().some((s) => s.x === 500 && s.y === 500)).toBe(true);
  });
});

describe("a disbanded alliance", () => {
  test("is dropped once its member list comes back empty", async () => {
    fresh();
    await look();
    expect(allianceSightMemory().alliances).toBe(1);
    for (const user of users()) user.alliance_id = null;
    applySightNotice(`m:${ALLIANCE}`);
    const view = await look();
    expect(view.sources()).toEqual([]);
    expect(allianceSightMemory().alliances).toBe(0);
  });

  test("is not kept when read whole with nobody in it", async () => {
    fresh();
    for (const user of users()) user.alliance_id = null;
    await look();
    expect(allianceSightMemory().alliances).toBe(0);
  });
});
