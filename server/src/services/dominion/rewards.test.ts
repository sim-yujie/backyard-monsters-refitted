import { expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { DOMINION_CHAMPION_TITLE_ID } from "../../game-data/titles.js";
import { awardDominionChampions } from "./rewards.js";
import { dominionEndsAt } from "./rules.js";
import { dominionSampleTimes } from "./scoring.js";
import { newWorld } from "./world.js";

const START = 1_900_000_000;
const END = dominionEndsAt(START);
const aliases = ["Iron Mantis", "Silver Tortoise", "Frost Heron"];

const fixture = (points: readonly number[]) => {
  const world = newWorld(START, aliases.map((alias, slot) => ({ alias, bot: slot === 2 })));
  world.now = END;
  world.seats.forEach((seat, slot) => {
    seat.samples = dominionSampleTimes(START).map((at) => ({ at, empirePoints: points[slot]! }));
  });
  const queries: { query: string; params: readonly unknown[] }[] = [];
  const em = { execute: async (query: string, params: readonly unknown[]) => {
    queries.push({ query, params });
    return [];
  } } as unknown as EntityManager;
  return { world, em, queries };
};

test("awards every human tied at rank 1 in the settled shared world", async () => {
  const { world, em, queries } = fixture([26, 26, 26]);
  await awardDominionChampions(em, 2, world);
  expect(queries).toHaveLength(1);
  const [{ query, params }] = queries;
  expect(query).toContain("INSERT INTO bym.player_title");
  expect(query).toContain("ON CONFLICT (userid, title_id) DO NOTHING");
  expect(query).not.toMatch(/player_profile|event_coin|credits/);
  expect(params).toEqual([DOMINION_CHAMPION_TITLE_ID, END, START, 2, JSON.stringify(aliases.slice(0, 2))]);
});

test("no award before the end, in private practice, or before the last reading", async () => {
  const { world, em, queries } = fixture([26, 12, 6]);
  world.now = END - 1;
  await awardDominionChampions(em, 1, world);
  world.now = END;
  world.shared = false;
  await awardDominionChampions(em, 1, world);
  world.shared = true;
  world.seats[0]!.samples.pop();
  await awardDominionChampions(em, 1, world);
  expect(queries).toEqual([]);
});

test("a bot's rank 1 does not promote the next human", async () => {
  const { world, em, queries } = fixture([25, 15, 26]);
  await awardDominionChampions(em, 1, world);
  expect(queries).toEqual([]);
});
