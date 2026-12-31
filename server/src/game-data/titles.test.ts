import { describe, expect, test } from "bun:test";

import { AVAILABLE_ACHIEVEMENTS } from "./achievements.js";
import {
  DOMINION_CHAMPION_TITLE_ID,
  FOUNDER_JOINED_BEFORE,
  GIVEN_TITLES,
  STAFF_TITLES,
  TITLE_ID_MAX,
  TITLES,
  titleById,
  titlesInPlay,
} from "./titles.js";
import { founderSource, ladderTops, ruleSql } from "../services/titles/titles.js";

/** The title catalogue (beta 12) and the SQL each rule asks. */
describe("titles", () => {
  test("thirty-nine titles, ids unique, short and lower-case", () => {
    expect(TITLES).toHaveLength(39);
    const ids = TITLES.map((title) => title.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id.length).toBeLessThanOrEqual(TITLE_ID_MAX);
      expect(id).toMatch(/^[a-z0-9-]+$/);
    }
    expect(titleById("deep-diver")?.name).toBe("Fireproof");
    expect(titleById("gm")).toBeUndefined();
  });

  test("with INFERNO_NEXT off, the Pit's titles are out of play; on, every title is in", () => {
    const off = titlesInPlay(false).map((title) => title.id);
    expect(off).not.toContain("pit-boss");
    // Every title proved by the Cinder Pit is tied to the switch, and only those.
    for (const title of TITLES) expect(off.includes(title.id)).toBe(title.rule.kind !== "pitFloor");
    expect(TITLES.filter((title) => title.infernoNext).map((title) => title.id)).toEqual(["pit-boss"]);
    expect(off).toHaveLength(TITLES.length - 1);
    expect(titlesInPlay(true)).toEqual(TITLES);
  });

  test("names and how-to-earn words are short enough for a phone row", () => {
    for (const title of TITLES) {
      expect(title.name.length).toBeLessThanOrEqual(18);
      expect(title.how.length).toBeLessThanOrEqual(50);
    }
  });

  test("every achievement title names an achievement the Achievements window counts", () => {
    const known = new Set(AVAILABLE_ACHIEVEMENTS.map((entry) => entry.id));
    for (const title of TITLES) {
      if (title.rule.kind === "achievement") expect(known.has(title.rule.id)).toBe(true);
    }
  });

  test("seasonal ladders' top steps come from the event config", () => {
    expect(ladderTops("halloween-")).toEqual([{ id: "halloween-2026", need: 100 }]);
    expect(ladderTops("thanksgiving-")).toEqual([{ id: "thanksgiving-2026", need: 200 }]);
    expect(ladderTops("christmas-")).toEqual([{ id: "christmas-2026", need: 200 }]);
    expect(ladderTops("nothing-")).toEqual([]);
  });

  test("each rule's SQL has one placeholder for the player and one per parameter", () => {
    for (const title of TITLES) {
      const test = ruleSql(title.rule);
      if (title.rule.kind === "achievement" || title.rule.kind === "awarded") {
        expect(test).toBeNull();
        continue;
      }
      expect(test).not.toBeNull();
      const placeholders = (test!.sql.match(/\?/g) ?? []).length;
      expect(placeholders).toBe(1 + test!.params.length);
    }
  });

  test("Dominion Champion is a direct award and cannot be earned by opening the picker", () => {
    const title = titleById(DOMINION_CHAMPION_TITLE_ID)!;
    expect(title).toMatchObject({ name: "Dominion Champion", group: "event", rule: { kind: "awarded" } });
    expect(ruleSql(title.rule)).toBeNull();
  });

  test("wave titles look at wave event runs, bonus waves as 31 and 32", () => {
    const bonus2 = ruleSql(titleById("last-one-standing")!.rule)!;
    expect(bonus2.params).toEqual(["{wmi1-%,wmi2-%}", 32]);
    const clear = ruleSql(titleById("wave-breaker")!.rule)!;
    expect(clear.params).toEqual(["{wmi1,wmi2}"]);
    const pit = ruleSql(titleById("pit-boss")!.rule)!;
    expect(pit.params).toEqual([9]);
  });

  test("beta 13's titles and the achievement behind each", () => {
    const added = TITLES.slice(21).map((title) => `${title.name} ${title.rule.kind === "achievement" ? title.rule.id : title.rule.kind}`);
    expect(added).toEqual([
      "Night Watch 28",
      "Warpath 31",
      "Raider 32",
      "Warlord 33",
      "Veteran 35",
      "Gold Cap 37",
      "Moneybags 38",
      "Zookeeper 40",
      "Mad Scientist 41",
      "Yard Saint 43",
      "Gift Machine 44",
      "Always On 47",
      "Nosy 23",
      "Kozu's Bane 26",
      "Helping Hand fame",
      "Backyard Friend fame",
      "Backyard Hero fame",
      "Founder founder",
    ]);
  });

  test("Founder: 1.0 is not out, so everybody; with a cut-off, main yards made before it", () => {
    expect(FOUNDER_JOINED_BEFORE).toBeNull();
    expect(founderSource(null)).toEqual({ table: `bym."user"`, where: "true", params: [] });
    expect(founderSource("2027-06-01T00:00:00Z")).toMatchObject({ params: ["2027-06-01T00:00:00Z"] });
  });

  test("staff titles are apart: never in the catalogue a player earns from", () => {
    expect(STAFF_TITLES.map((title) => `${title.name}: ${title.role}`)).toEqual(["The Architect: owner", "Warden: moderator"]);
    for (const title of STAFF_TITLES) {
      expect(titleById(title.id)).toBeUndefined();
      expect(title.id.length).toBeLessThanOrEqual(TITLE_ID_MAX);
    }
  });

  test("given titles are apart too, with ids of their own", () => {
    for (const title of GIVEN_TITLES) {
      expect(titleById(title.id)).toBeUndefined();
      expect(STAFF_TITLES.some((staff) => staff.id === title.id)).toBe(false);
      expect(title.id.length).toBeLessThanOrEqual(TITLE_ID_MAX);
    }
  });

  test("a ladder with no event in the config is never earned", () => {
    const test = ruleSql({ kind: "ladderTop", prefix: "easter-" })!;
    expect(test.sql).toBe("EXISTS (SELECT 1 FROM bym.event_progress WHERE userid = ? AND false)");
    expect(test.params).toEqual([]);
  });
});
