import { describe, expect, it } from "vitest";
import type { WastelandHelp, WastelandState, WastelandYard } from "@/api/wasteland";
import { helpedByWords, helpedNoteFame, helpedNoteLines, newestAt, newHelps, newThanks, thanksNoteLines, yardHelps } from "./helped";

/** Who helped (patch 11.9, owner 16 Dec 2026): the card's line and the one-time note's. */

const yard = (baseid: string, ring: number, arm: number, place: number): WastelandYard => ({
  baseid,
  ring,
  arm,
  place,
  kind: "leaf",
  toughness: 1,
  status: "open",
  fedBy: [],
});

const help = (username: string, baseid: string, damage: number, at: number, seen = false): WastelandHelp => ({ username, baseid, damage, at, seen });

const SHIRO = help("Shiro", "303", 34, 1_000);
const KURO = help("Kuro", "303", 21, 900, true);
const MIKA = help("Mika", "319", 25, 950);

const state = (extra: Partial<WastelandState> = {}): WastelandState =>
  ({
    error: 0,
    on: true,
    riftOpen: true,
    now: 2_000,
    startsAt: 0,
    endsAt: 10_000,
    rings: [],
    yards: [yard("303", 0, 0, 2), yard("319", 1, 0, 0)],
    call: { baseid: "303", at: 500 },
    owner: null,
    friendCalls: [],
    helped: [SHIRO, MIKA, KURO],
    throne: { cleared: false, claimed: false, claimable: false },
    helperShiny: 5,
    helperMinDamage: 20,
    ...extra,
  }) as WastelandState;

describe("who helped", () => {
  it("lists a yard's paid helps, newest first, on the own map only", () => {
    expect(yardHelps(state(), "303")).toEqual([SHIRO, KURO]);
    expect(yardHelps(state(), "304")).toEqual([]);
    expect(yardHelps(state({ owner: { userid: 7, username: "pal" } }), "303")).toEqual([]);
    expect(yardHelps(state({ on: false }), "303")).toEqual([]);
  });

  it("copes with a server before patch 11.9 that sends no helps", () => {
    const old = state();
    delete (old as { helped?: unknown }).helped;
    expect(yardHelps(old, "303")).toEqual([]);
    expect(newHelps(old)).toEqual([]);
  });

  it("names each friend with the damage their attack added, compact past three", () => {
    expect(helpedByWords([])).toBeNull();
    expect(helpedByWords([SHIRO])).toBe("Helped by Shiro (+34%)");
    expect(helpedByWords([SHIRO, KURO])).toBe("Helped by Shiro (+34%) and Kuro (+21%)");
    expect(helpedByWords([SHIRO, KURO, MIKA])).toBe("Helped by Shiro (+34%), Kuro (+21%) and Mika (+25%)");
    expect(helpedByWords([SHIRO, KURO, MIKA, help("Ren", "303", 40, 1)])).toBe("Helped by Shiro (+34%), Kuro (+21%), Mika (+25%) and 1 more");
  });

  it("the note: the helps not seen yet, one line each with the yard's name, marked up to the newest", () => {
    const fresh = newHelps(state());
    expect(fresh).toEqual([SHIRO, MIKA]);
    expect(newestAt(fresh)).toBe(1_000);
    expect(helpedNoteLines(state(), fresh)).toEqual(["Shiro helped on Drift 3 (+34%)", "Mika helped on Gate 1 (+25%)"]);
    expect(newHelps(state({ owner: { userid: 7, username: "pal" } }))).toEqual([]);
  });

  it("the note keeps short: three lines and \"and N more\" past four", () => {
    const many = Array.from({ length: 6 }, (_, i) => help(`F${i}`, "303", 20 + i, 1_000 - i));
    expect(helpedNoteLines(state(), many)).toEqual([
      "F0 helped on Drift 3 (+20%)",
      "F1 helped on Drift 3 (+21%)",
      "F2 helped on Drift 3 (+22%)",
      "and 3 more helps",
    ]);
    expect(helpedNoteLines(state(), many.slice(0, 4))).toHaveLength(4);
  });
});

describe("the helper's thank-you (patch 11.10)", () => {
  const OWED = help("uwupeasant", "319", 34, 1_200);
  const OWED2 = help("Kuro", "303", 27, 1_100);

  it("the player's own helps not thanked yet, on the own map while the run is on", () => {
    expect(newThanks(state({ thanks: [OWED, OWED2] }))).toEqual([OWED, OWED2]);
    expect(newThanks(state({ thanks: [OWED], owner: { userid: 7, username: "uwupeasant" } }))).toEqual([]);
    expect(newThanks(state({ thanks: [OWED], on: false }))).toEqual([]);
    expect(newThanks(state())).toEqual([]);
  });

  it("says whose yard and what the help did", () => {
    expect(thanksNoteLines(state(), [OWED, OWED2])).toEqual(["Your help on uwupeasant's Gate 1 did +34%", "Your help on Kuro's Drift 3 did +27%"]);
    expect(thanksNoteLines(state(), [help("Ren", "399", 21, 1)])).toEqual(["Your help on Ren's yard did +21%"]);
  });
});

describe("Give fame in the note (beta 13)", () => {
  const can = (one: WastelandHelp, userid: number): WastelandHelp => ({ ...one, userid, fame: true });

  it("offers each friend once, beside their name and what they did", () => {
    const again = { ...can(SHIRO, 7), baseid: "319", damage: 22 };
    expect(helpedNoteFame(state(), [can(SHIRO, 7), MIKA, again])).toEqual([
      { name: "Shiro", detail: expect.stringMatching(/ · \+34%$/), to: { userid: 7, username: "Shiro" } },
      { name: "Mika", detail: expect.stringMatching(/ · \+25%$/), to: null },
      { name: "Shiro", detail: expect.stringMatching(/ · \+22%$/), to: null },
    ]);
  });

  it("offers nothing when no friend can get it now, and stays beside the lines shown", () => {
    expect(helpedNoteFame(state(), [SHIRO, MIKA])).toEqual([]);
    const five = [1, 2, 3, 4, 5].map((id) => can(help(`p${id}`, "303", 30, id), id));
    expect(helpedNoteFame(state(), five)).toHaveLength(helpedNoteLines(state(), five).length - 1);
  });
});
