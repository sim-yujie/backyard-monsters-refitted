import { describe, expect, mock, test } from "bun:test";

import { Save } from "../../../database/models/save.model.js";
import type { User } from "../../../database/models/user.model.js";
import { BaseType } from "../../../enums/Base.js";
import { withClock } from "../../../testing/clockSwitches.js";
import { mapSaveData } from "../../base/mapSaveData.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import { changesSince, markOf, marksOf, nextLook, visitorYard } from "./visitorYard.js";

/** What is pushed to a visit is what its load shows, to the letter: otherwise every visit would be sent its yard twice. */

const NOW = Math.floor(Date.now() / 1000);

const yard = (over: Partial<Save> = {}): Save =>
  Object.assign(new Save(), {
    basesaveid: 900,
    baseid: "2000100100",
    userid: 7,
    saveuserid: 7,
    type: BaseType.MAIN,
    mapversion: 2,
    savetime: NOW - 100,
    createtime: NOW - 90_000,
    attackid: 0,
    attacks: [],
    aiattacks: {},
    buildingdata: {
      "1": { id: 1, t: 14, X: 0, Y: 0, l: 6 },
      "2": { id: 2, t: 1, X: 90, Y: 0, l: 3, st: 5, cP: 3, pr: 1 },
      "3": { id: 3, t: 20, X: 180, Y: 0, l: 4, cU: 400, cL: 4_000 },
      "4": { id: 4, t: 20, X: 270, Y: 0, l: 2, cU: 50, cL: 4_000 },
      "5": { id: 5, t: 21, X: 0, Y: 90, l: 2, rE: 1 },
      "9": { id: 9, t: 24, X: 0, Y: 180, l: 1 },
    },
    buildinghealthdata: { "5": 100 },
    monsters: {},
    resources: {},
    ...over,
  });

const redis = memoryRedis();
mock.module("../../../server.js", () => ({ redis }));
const { redeemYardTicket, yardLive } = await import("./yardTicket.js");

/** The live socket's server is not always the one that served the visit, nor switched as it is (review 2, no. 12). */
describe("a server with visits or live visits switched off", () => {
  test("still says only what is busy, never until when", async () => {
    await withClock([], () => {
      const seen = visitorYard(yard({ buildingdata: { ...yard().buildingdata, "7": { id: 7, t: 20, X: 0, Y: 270, cB: 500, prefab: 3 } as never } }), NOW);
      expect(seen.buildings["3"]).toMatchObject({ busy: "upgrade" });
      expect(seen.buildings["7"]).toMatchObject({ busy: "build", l: 0 });
      expect(JSON.stringify(seen)).not.toMatch(/"(c[BUFRL]|prefab)"/);
    });
  });

  test("takes no ticket another gave out", async () => {
    const host = process.env.CHAT_WS_HOST;
    process.env.CHAT_WS_HOST = "chat.test";
    try {
      const ticket = () => withClock(["visits", "push"], async () => (await yardLive(yard(), 8, {})).yardlive!.ticket);
      await withClock(["visits", "push"], async () => expect(await redeemYardTicket(await ticket())).toMatchObject({ viewer: 8, yard: 900 }));
      for (const on of [[], ["push"], ["visits"]] as Parameters<typeof withClock>[0][]) {
        const given = await ticket();
        await withClock(on, async () => expect(await redeemYardTicket(given)).toBeNull());
      }
    } finally {
      if (host === undefined) delete process.env.CHAT_WS_HOST;
      else process.env.CHAT_WS_HOST = host;
    }
  });
});

describe("a yard as its visitors see it", () => {
  test("is what the visit's load sent", async () => {
    await withClock(["visits"], async () => {
      const load = await mapSaveData(yard(), { userid: 8 } as User);
      const seen = visitorYard(yard());
      expect(seen).toEqual({ buildings: load.buildingdata, health: load.buildinghealthdata } as never);
      expect(markOf(marksOf(seen))).toBe(markOf(marksOf({ buildings: load.buildingdata!, health: load.buildinghealthdata! })));
      expect(seen.buildings["3"]).toMatchObject({ busy: "upgrade" });
      expect(seen.buildings["4"]).not.toHaveProperty("busy");
      expect(JSON.stringify(seen)).not.toMatch(/"c[BUFRL]"/);
      expect(Object.values(seen.buildings).map((one) => one.t)).not.toContain(24);
    });
  });

  test("changes when a job ends, and not while a harvester fills", async () => {
    await withClock(["visits"], () => {
      const before = marksOf(visitorYard(yard(), NOW));
      const steady = visitorYard(yard(), NOW + 60);
      expect(changesSince(before, steady, marksOf(steady)).filter(([key]) => key !== "5")).toEqual([]);
      const next = NOW + 300;
      const done = visitorYard(yard(), next);
      expect(changesSince(before, done, marksOf(done)).map(([key]) => key)).toContain("3");
      expect(nextLook(yard({ buildinghealthdata: {}, buildingdata: { "3": yard().buildingdata!["3"]! } }), NOW)).toBe(next);
    });
  });
});
