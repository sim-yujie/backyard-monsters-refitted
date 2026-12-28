import { describe, expect, it } from "vitest";

import type { BaseLoadResponse, BuildingData } from "@/api/types";
import { helpAllOf } from "@/api/friends";
import { speedupText, timeLeft, withoutSpeedups } from "@/game/friends/helpModel";
import fixture from "../../../test/fixtures/baseload-sandbox-yard.json";
import { withVisitChanges } from "./visitChanges";
import { readYard } from "./yardModel";

/** A visit while its yard is built in: busy without a time, then finished. */

const building = (id: number, more: Partial<BuildingData> = {}): BuildingData => ({ id, t: 20, X: id * 50, Y: 0, l: 1, ...more });

const visit = {
  ...(fixture as unknown as BaseLoadResponse),
  buildingdata: { "5": building(5, { busy: "build", l: 0 }), "6": building(6, { l: 4, busy: "upgrade" }), "7": building(7, { hp: 10, rE: 1, busy: "repair" }) },
  buildinghealthdata: { "7": 10 },
} as unknown as BaseLoadResponse;

const read = (save: BaseLoadResponse) => new Map(readYard(save, { foreign: true }).buildings.map((one) => [one.id, one]));

describe("a visited yard", () => {
  it("shows a busy building as busy, with no time to read", () => {
    const yard = read(visit);
    expect(yard.get(5)).toMatchObject({ level: 0, countdown: { kind: "build", untold: true } });
    expect(yard.get(6)).toMatchObject({ level: 4, countdown: { kind: "upgrade", untold: true } });
    expect(yard.get(7)!.countdown).toBeNull();
    expect(timeLeft(yard.get(6)!, 0)).toBeNull();
    expect(speedupText(yard.get(6)!, 0)).toMatch(/by 5% of the time left\.$/);
  });

  it("changes only what was pushed, and all of it with a whole yard", () => {
    const next = withVisitChanges(visit, [["5", building(5), null], ["7", building(7), null], ["6", null, null]], false);
    const yard = read(next);
    expect(yard.get(5)).toMatchObject({ level: 1, countdown: null });
    expect(yard.has(6)).toBe(false);
    expect(next.buildinghealthdata).toEqual({});
    expect(visit.buildinghealthdata).toEqual({ "7": 10 });
    expect([...read(withVisitChanges(visit, [["8", building(8), 3]], true)).keys()]).toEqual([8]);
  });

  it("offers no speed-up on a building that is done, and keeps its repair", () => {
    const block = { buildings: { "5": { speedup: true as const }, "6": { speedup: true as const }, "7": { speedup: true as const, repair: true as const } } };
    expect(withoutSpeedups(block, (id) => id !== "6").buildings).toEqual({ "6": { speedup: true }, "7": { repair: true } });
  });

  it("reads a help's answer without the seconds it saved", () => {
    const [help] = helpAllOf({ helps: [{ buildingId: 6, kind: "speedup", ok: true, reward: {}, rewardsLeft: 1 }] }).helps;
    expect(help).toMatchObject({ ok: true });
    expect(help!.ok && help!.result.secondsSaved).toBeFalsy();
  });
});
