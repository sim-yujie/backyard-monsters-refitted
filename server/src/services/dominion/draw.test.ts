import { describe, expect, test } from "bun:test";
import { drawWorlds, type DominionAssignment, type DominionEntrant } from "./draw.js";

const TWO_WORD_ALIAS = /^[A-Z][a-z]+ [A-Z][a-z]+$/;

const entrants = (count: number): DominionEntrant[] =>
  Array.from({ length: count }, (_, index) => ({ entryId: index + 1, groupKey: null }));

const roomSizes = (assignments: readonly DominionAssignment[]): number[] => {
  const sizes = new Map<number, number>();
  for (const { world } of assignments) sizes.set(world, (sizes.get(world) ?? 0) + 1);
  return [...sizes.values()].sort((a, b) => a - b);
};

describe("Monster Dominion world draw", () => {
  test("handles empty and single-player draws", () => {
    expect(drawWorlds([])).toEqual([]);
    expect(drawWorlds(entrants(1))).toEqual([{ entryId: 1, world: 1, alias: expect.stringMatching(TWO_WORD_ALIAS) }]);
  });

  test("splits 50 players evenly across four worlds with unique aliases", () => {
    const entries = entrants(50);
    const assignments = drawWorlds(entries);
    expect(roomSizes(assignments)).toEqual([12, 12, 13, 13]);
    expect(new Set(assignments.map(({ world }) => world))).toEqual(new Set([1, 2, 3, 4]));
    expect(new Set(assignments.map(({ alias }) => alias)).size).toBe(entries.length);
    expect(new Set(assignments.map(({ entryId }) => entryId))).toEqual(new Set(entries.map(({ entryId }) => entryId)));
    expect(assignments.every(({ alias }) => TWO_WORD_ALIAS.test(alias))).toBe(true);
  });

  test("keeps aliases unique when the draw needs more than the first set of names", () => {
    const assignments = drawWorlds(entrants(430));
    expect(new Set(assignments.map(({ alias }) => alias)).size).toBe(430);
    expect(assignments.filter(({ alias }) => alias.endsWith(" 2"))).toHaveLength(30);
  });

  test("keeps each confirmed group apart while balancing world sizes", () => {
    const entries = entrants(50).map((entry, index) => ({
      ...entry,
      groupKey: index < 36 ? `linked-${Math.floor(index / 3)}` : null,
    }));
    const assignments = drawWorlds(entries);
    expect(roomSizes(assignments)).toEqual([12, 12, 13, 13]);
    const byEntry = new Map(assignments.map((assignment) => [assignment.entryId, assignment.world]));
    for (let index = 0; index < 36; index += 3) {
      expect(new Set(entries.slice(index, index + 3).map(({ entryId }) => byEntry.get(entryId))).size).toBe(3);
    }
  });

  test("opens more worlds when needed without dropping a linked entrant", () => {
    const assignments = drawWorlds(entrants(16).map((entry, index) => ({
      ...entry,
      groupKey: index < 4 ? "linked" : null,
    })));
    expect(roomSizes(assignments)).toEqual([4, 4, 4, 4]);
    expect(new Set(assignments.filter(({ entryId }) => entryId !== null && entryId <= 4).map(({ world }) => world)).size).toBe(4);
  });

  test("fills a local draw to the room target with independent aliases for practice seats", () => {
    expect(drawWorlds([], true)).toEqual([]);
    const entries = entrants(4).map((entry) => ({ ...entry, groupKey: entry.entryId <= 2 ? "linked" : null }));
    const assignments = drawWorlds(entries, true);
    const players = assignments.filter(({ entryId }) => entryId !== null);
    const bots = assignments.filter(({ entryId }) => entryId === null);
    expect(roomSizes(assignments)).toEqual([16, 16]);
    expect(players).toHaveLength(4);
    expect(bots).toHaveLength(28);
    expect(new Set(players.filter(({ entryId }) => entryId !== null && entryId <= 2).map(({ world }) => world)).size).toBe(2);
    expect(new Set(assignments.map(({ alias }) => alias)).size).toBe(32);
  });

  test("never places two players on the same spawn when filling worlds", () => {
    const assignments = drawWorlds(entrants(50), true);
    expect(roomSizes(assignments)).toEqual([16, 16, 16, 16]);
    expect(assignments.filter(({ entryId }) => entryId !== null)).toHaveLength(50);
  });

  test("rejects duplicate accounts rather than assigning one player twice", () => {
    expect(() => drawWorlds([
      { entryId: 1, groupKey: "linked" },
      { entryId: 1, groupKey: null },
    ])).toThrow("Duplicate Monster Dominion entrant");
  });
});
