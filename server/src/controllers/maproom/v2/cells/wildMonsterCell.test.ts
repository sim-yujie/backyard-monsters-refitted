import { describe, expect, test } from "bun:test";

import { wildMonsterCell } from "./wildMonsterCell.js";
import { WILD_MONSTER_EXPIRATION } from "../../../../services/maproom/wildMonsterExpiry.js";

/** A damaged camp says when it grows back (`rg`), so the live map needs no timed re-ask (beta 9). */
const now = () => Math.floor(Date.now() / 1000);
const camp = (save: Record<string, unknown> | undefined) =>
  ({ x: 12, y: 34, terrainHeight: 100, save }) as unknown as Parameters<typeof wildMonsterCell>[0];

describe("wildMonsterCell regrowth", () => {
  test("a damaged camp sends when it grows back", async () => {
    const savetime = now() - 60;
    const cell = await wildMonsterCell(camp({ wmid: 3, damage: 40, destroyed: 0, savetime }), "w");
    expect(cell).toMatchObject({ dm: 40, rg: savetime + WILD_MONSTER_EXPIRATION });
  });

  test("an untouched or already grown back camp sends none", async () => {
    expect(await wildMonsterCell(camp(undefined), "w")).not.toHaveProperty("rg");
    expect(await wildMonsterCell(camp({ wmid: 3, damage: 0, destroyed: 0, savetime: now() }), "w")).not.toHaveProperty("rg");
    const old = await wildMonsterCell(camp({ wmid: 3, damage: 40, destroyed: 1, savetime: now() - WILD_MONSTER_EXPIRATION - 5 }), "w");
    expect(old).toMatchObject({ dm: 0, d: 0 });
    expect(old).not.toHaveProperty("rg");
  });
});

describe("what a camp's Repeat attack turns on", () => {
  const row = (save: Record<string, unknown>) => camp({ basesaveid: 5, wmid: 3, damage: 0, destroyed: 0, savetime: now() - 60, attackid: 0, attacks: [], ...save });

  test("a camp damaged below 1% says so, and when it grows back", async () => {
    const cell = await wildMonsterCell(row({}), "w", new Set([5]));
    expect(cell).toMatchObject({ dm: 0, sc: 1 });
    expect(cell.rg).toBeGreaterThan(now());
    expect(await wildMonsterCell(row({}), "w", new Set())).not.toHaveProperty("sc");
    expect(await wildMonsterCell(row({ savetime: now() - WILD_MONSTER_EXPIRATION - 5 }), "w", new Set([5]))).not.toHaveProperty("sc");
  });

  test("a camp under attack says until when", async () => {
    const starttime = now() - 10;
    const cell = await wildMonsterCell(row({ attackid: 9, attacks: [{ starttime }] }), "w");
    expect(cell.ca).toBe(starttime + 480);
    expect(await wildMonsterCell(row({ attackid: 9, attacks: [{ starttime: now() - 5_000 }] }), "w")).not.toHaveProperty("ca");
  });
});
