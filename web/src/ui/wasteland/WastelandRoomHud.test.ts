// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { WastelandState, WastelandYard } from "@/api/wasteland";
import {
  armYards,
  clearedCount,
  goalWords,
  nextRing,
  readyYards,
  ringDay,
  timeLeft,
  yardLine,
  yardName,
  yardPoint,
  nearestYard,
  branchStem,
  SNOWFLAKE_LAYOUTS,
  type SnowflakeLayoutName,
} from "@/game/wasteland/wastelandMap";
import { closingWords, frostTowerWords, lootAmounts, WastelandRoomHud, type RoomHudActions } from "./WastelandRoomHud";

/** The Frozen Wasteland's map: its geometry and words, and the map room's HTML (its top bar, the yard's card) (one interface for both looks). */

const DAY = 86_400;
const START = 1_797_609_600;
const NOW = START + 6 * DAY + 3600;

const RING_SIZES = [18, 6, 12, 6, 1];
const PER_ARM = [3, 1, 2, 1];

/** The 43 yards as the server lists them (`wastelandView.ts`), all fresh and waiting. */
const yards = (): WastelandYard[] => {
  const list: WastelandYard[] = [];
  // Only the gate's feeders matter here.
  let index = 0;
  for (let ring = 0; ring < 5; ring++) {
    for (let offset = 0; offset < RING_SIZES[ring]!; offset++) {
      const per = PER_ARM[ring] ?? 1;
      list.push({
        baseid: String(301 + index),
        ring,
        arm: ring === 4 ? null : Math.floor(offset / per),
        place: ring === 4 ? 0 : offset % per,
        kind: ring === 4 ? "throne" : ring % 2 === 1 ? "junction" : "leaf",
        toughness: ring + 1,
        status: "waiting",
        fedBy: [],
      });
      index++;
    }
  }
  return list.map((one) => (one.baseid === "319" ? { ...one, fedBy: ["301", "302", "303"] } : one));
};

const state = (change: (list: WastelandYard[]) => WastelandYard[] = (list) => list, extra: Partial<WastelandState> = {}): WastelandState => {
  const list = change(yards());
  return {
    error: 0,
    on: true,
    riftOpen: true,
    now: NOW,
    startsAt: START,
    endsAt: START + 14 * DAY,
    rings: ["Outer leaves", "Outer junctions", "Inner leaves", "Inner junctions", "Ice Throne"].map((name, ring) => ({
      ring,
      name,
      opensAt: START + (4 + ring) * DAY,
    })),
    yards: list,
    call: null,
    owner: null,
    friendCalls: [],
    throne: { cleared: false, claimed: false, claimable: false },
    helperShiny: 5,
    helperMinDamage: 20,
    ...extra,
  } as WastelandState;
};

/** Day 7: the outer leaves and junctions and the inner leaves open; 301-303 cleared, 304 damaged. */
const busy = (): WastelandState =>
  state((list) =>
    list.map((yard) => {
      if (["301", "302", "303"].includes(yard.baseid)) return { ...yard, status: "cleared" };
      if (yard.baseid === "304") return { ...yard, status: "open", damage: 42 };
      if (yard.ring === 0 || yard.baseid === "319") return { ...yard, status: "open" };
      if (yard.ring <= 2) return { ...yard, status: "locked" };
      return yard;
    }),
  );

/** A friend's call as the server answers it (owner, 16 Dec 2026): their called yard alone, never their whole map. */
const friendCall = (baseid = "305"): WastelandState => {
  const map = busy();
  return { ...map, owner: { userid: 7, username: "pal" }, call: { baseid, at: NOW }, yards: map.yards.filter((yard) => yard.baseid === baseid) };
};

const actions = (): RoomHudActions & {
  attack: Mock;
  callForHelp: Mock;
  select: Mock;
  view: Mock;
  viewCall: Mock;
} => ({
  back: vi.fn(),
  select: vi.fn(),
  zoom: vi.fn(),
  attack: vi.fn(),
  callForHelp: vi.fn(async () => null),
  openFriend: vi.fn(async () => null),
  claimKrampus: vi.fn(),
  view: vi.fn(),
  viewCall: vi.fn(),
});

const host = (): HTMLElement => {
  const node = document.createElement("div");
  document.body.append(node);
  return node;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("a camp card's loot and frost towers (owner, 9 Dec 2026)", () => {
  it("names the ring's payout, each of Twigs, Pebbles, Putty and Goo", () => {
    expect(lootAmounts({ each: 3_000_000, goo: 1_200_000 })).toEqual([["r1", "3M"], ["r2", "3M"], ["r3", "3M"], ["r4", "1.2M"]]);
    expect(lootAmounts({ each: 8_000_000, goo: 3_200_000 })[3]).toEqual(["r4", "3.2M"]);
    expect(lootAmounts(undefined)).toEqual([]);
  });

  it("names the arm's frost tower, the walls-and-traps arm, and the throne's five", () => {
    expect(frostTowerWords([162])).toBe("Icicle Lance");
    expect(frostTowerWords([160, 161])).toBe("Frost Spire and Aurora Beacon");
    expect(frostTowerWords([])).toBe("Rime Walls and Ice Spike Traps");
    expect(frostTowerWords([160, 161, 162, 163, 164])).toBe("All five frost towers");
  });
});

describe("the map's geometry and words", () => {
  it("puts the throne in the middle and every yard inside the square", () => {
    expect(yardPoint({ ring: 4, arm: null, place: 0 })).toEqual({ x: 0, y: 0 });
    for (const yard of yards()) {
      const point = yardPoint(yard);
      expect(Math.abs(point.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(point.y)).toBeLessThanOrEqual(1);
    }
    // Arm 0 points up: its tip leaf is straight above the throne.
    expect(yardPoint({ ring: 0, arm: 0, place: 1 }).x).toBeCloseTo(0);
    expect(yardPoint({ ring: 0, arm: 0, place: 1 }).y).toBeLessThan(-0.8);
  });

  it("never draws two yards on the same spot", () => {
    const seen = new Set(yards().map((yard) => JSON.stringify(yardPoint(yard))));
    expect(seen.size).toBe(43);
  });

  it("names yards round the snowflake", () => {
    expect(yardName({ ring: 0, arm: 0, place: 0 })).toBe("Drift 1");
    expect(yardName({ ring: 0, arm: 5, place: 2 })).toBe("Drift 18");
    expect(yardName({ ring: 1, arm: 2, place: 0 })).toBe("Gate 3");
    expect(yardName({ ring: 2, arm: 5, place: 1 })).toBe("Hollow 12");
    expect(yardName({ ring: 3, arm: 0, place: 0 })).toBe("Keep 1");
    expect(yardName({ ring: 4, arm: null, place: 0 })).toBe("Ice Throne");
  });

  it("counts a dev server's fast Frostmaw days (daySeconds) when naming a ring's day", () => {
    const fast = { startsAt: START, daySeconds: 900, rings: [0, 1, 2, 3, 4].map((ring) => ({ ring, name: "", opensAt: START + (4 + ring) * 900 })) };
    expect(ringDay(fast, 0)).toBe(5);
    expect(ringDay(fast, 4)).toBe(9);
  });

  it("reads the calendar, the progress and what is ready", () => {
    const now = busy();
    expect(ringDay(now, 0)).toBe(5);
    expect(ringDay(now, 4)).toBe(9);
    expect(nextRing(now)).toEqual({ name: "Inner junctions", at: START + 7 * DAY });
    expect(clearedCount(now)).toBe(3);
    expect(readyYards(now)[0]!.baseid).toBe("304");
    expect(armYards(now, 0).map((yard) => yard.baseid)).toEqual(["301", "302", "303", "319", "325", "326", "337"]);
    expect(timeLeft(NOW + 90_000, NOW)).toBe("1d 1h");
    expect(timeLeft(NOW + 125 * 60, NOW)).toBe("2h 5m");
  });

  it("says why a yard waits", () => {
    const now = busy();
    const gate = { ...now.yards.find((yard) => yard.baseid === "319")!, status: "locked" as const };
    const locked = { ...now, yards: now.yards.map((yard) => (yard.baseid === "302" ? { ...yard, status: "open" as const } : yard)) };
    expect(yardLine(locked, gate)).toBe("Clear Drift 2 first.");
    expect(yardLine(now, now.yards.find((yard) => yard.ring === 3)!)).toBe("Opens in 23h 0m.");
    expect(yardLine(now, now.yards.find((yard) => yard.baseid === "304")!)).toContain("42% damaged");
  });
});


describe("the map room's HTML", () => {
  it("draws a tag for each of the 43 yards and attacks an open one from its card", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    hud.setState(busy());
    expect(document.querySelectorAll(".wl-room__tags .wl-tag")).toHaveLength(43);
    expect(document.querySelector(".wl-room__goal")!.textContent).toContain("3/43 cleared");
    hud.select("304");
    const card = document.querySelector(".wl-room__card")!;
    expect(card.textContent).toContain("Drift 4");
    // The damage is the kit's bar with its number on it; the sentence rides on its label (batch 5).
    expect(card.querySelector(".wl-meter")!.getAttribute("aria-label")).toContain("42% destroyed (saved)");
    expect(card.querySelector(".wl-meter")!.textContent).toContain("42%");
    const go = card.querySelector<HTMLButtonElement>("[data-attack='304']")!;
    expect(go.disabled).toBe(false);
    go.click();
    expect(run.attack).toHaveBeenCalledWith(expect.objectContaining({ baseid: "304" }), null);
    hud.destroy();
  });

  it("offers no attack on a cleared or waiting yard", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(busy());
    hud.select("301");
    expect(document.querySelector(".wl-room__card [data-attack]")).toBeNull();
    hud.select("343");
    expect(document.querySelector(".wl-room__card")!.textContent).toContain("Opens in");
    expect(document.querySelector(".wl-room__card [data-attack]")).toBeNull();
    hud.destroy();
  });

  it("calls for help on an open yard of the player's own map", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    hud.setState(busy());
    hud.select("305");
    document.querySelector<HTMLButtonElement>(".wl-card__help")!.click();
    expect(run.callForHelp).toHaveBeenCalledWith("305");
    hud.destroy();
  });

  it("everyday: the player's alone, with no calls, no trophy and its own closed words (owner, 27 Dec 2026)", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(busy());
    expect(document.querySelector(".wl-room__friends")).not.toBeNull();
    expect(document.querySelector(".wl-room")!.textContent).toContain("Called");
    const everyday = { ...busy(), everyday: true as const, endsAt: null };
    hud.setState(everyday);
    hud.select("305");
    expect(document.querySelector(".wl-room__card [data-attack='305']")).not.toBeNull();
    expect(document.querySelector(".wl-room__friends")).toBeNull();
    expect(document.querySelector(".wl-card__help")).toBeNull();
    hud.select("343");
    const words = document.querySelector(".wl-room")!.textContent!;
    expect(words).toContain("Your own Krampus");
    expect(words).not.toMatch(/Skull Shrine|Called|friend|event/i);
    hud.setState({ ...everyday, on: false, riftOpen: false, gone: true });
    expect(document.querySelector(".wl-room__goal")!.textContent).toBe("The Frozen Wasteland is gone, buried in the snow.");
    hud.destroy();
  });

  it("tells the owner what a helper earns on the called yard, and that only they clear it (owner, 12-13 Dec 2026)", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState({ ...busy(), call: { baseid: "305", at: NOW } });
    hud.select("305");
    expect(document.querySelector(".wl-card__note")!.getAttribute("aria-label")).toBe(
      "Called: a friend who deals 20% damage earns 5 Shiny. Only you can clear it.",
    );
    expect(document.querySelector(".wl-meter")!.getAttribute("aria-label")).toContain("Clears at 90%");
    hud.destroy();
  });

  it("names the friends paid for helping on the yard, with the damage each added (patch 11.9), own map only", () => {
    const helped = [
      { username: "Shiro", baseid: "305", damage: 34, at: NOW, seen: false },
      { username: "Kuro", baseid: "305", damage: 21, at: NOW - 60, seen: true },
      { username: "Mika", baseid: "306", damage: 25, at: NOW - 90, seen: true },
    ];
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState({ ...busy(), call: { baseid: "305", at: NOW }, helped });
    hud.select("305");
    expect(document.querySelector(".wl-card__helped")!.textContent).toBe("Helped by Shiro (+34%) and Kuro (+21%)");
    // The note about what a helper earns stays.
    expect(document.querySelector(".wl-card__note")!.getAttribute("aria-label")).toContain("Only you can clear it.");
    hud.select("304");
    expect(document.querySelector(".wl-card__helped")).toBeNull();
    // A friend's call, and a server before the patch: no names.
    hud.showFriendCall({ ...friendCall(), helped });
    expect(document.querySelector(".wl-card__helped")).toBeNull();
    hud.setState({ ...busy(), call: { baseid: "305", at: NOW } });
    hud.select("305");
    expect(document.querySelector(".wl-card__helped")).toBeNull();
    hud.destroy();
  });

  it("the helper's Help card: they weaken the yard, their friend lands the final blow (owner, 13 Dec 2026)", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(busy());
    hud.showFriendCall(friendCall());
    expect(document.querySelector(".wl-card__note")!.getAttribute("aria-label")).toBe("Weaken it: pal lands the final blow. Deal 20% for 5 Shiny.");
    expect(document.querySelector(".wl-meter")!.getAttribute("aria-label")).toContain("Helpers stop at 89%");
    // A tap on the own map: the own yard's card, the own words.
    hud.select("304");
    expect(document.querySelector(".wl-meter")!.getAttribute("aria-label")).toContain("Clears at 90%");
    hud.destroy();
  });

  it("with the day's paid helps used up, the card and the row say so instead of the Shiny (report 128)", () => {
    const hud = new WastelandRoomHud(host(), actions());
    const used = { helpsPaidToday: 3, helpsPerDay: 3 };
    hud.setState({ ...busy(), ...used, friendCalls: [{ userid: 7, username: "pal", baseid: "305", at: NOW }] });
    document.querySelector<HTMLButtonElement>(".wl-room__friends")!.click();
    expect(document.querySelector(".wl-call__line")!.textContent).toBe("3 of 3 paid today");
    hud.showFriendCall({ ...friendCall(), ...used });
    const note = document.querySelector(".wl-card__note")!;
    expect(note.textContent).toContain("3 of 3 paid today");
    expect(note.getAttribute("aria-label")).toBe(
      "Weaken it: pal lands the final blow. 3 of 3 paid today. Helps pay Shiny again from midnight UTC.",
    );
    hud.showFriendCall({ ...friendCall(), helpsPaidToday: 2, helpsPerDay: 3 });
    expect(document.querySelector(".wl-card__note")!.textContent).not.toContain("paid today");
    hud.destroy();
  });

  it("a friend's call: their called yard's card over the OWN map, Help attack with their id, no Call for help (owner, 16 Dec 2026)", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    hud.setState(busy());
    expect(hud.showFriendCall(friendCall())).toBe(true);
    // The map stays the player's own: its title, and no own yard picked under the friend's card.
    expect(document.querySelector(".wl-room__title")!.textContent).toBe("Frozen Wasteland");
    expect(document.querySelector(".wl-room__mine")).toBeNull();
    expect(hud.picked).toBeNull();
    expect(hud.friendShown).toBe(7);
    const card = document.querySelector(".wl-room__card--friend")!;
    expect(card.querySelector(".panel__title")!.textContent).toMatch(/^pal's /);
    expect(document.querySelector(".wl-card__help")).toBeNull();
    const go = document.querySelector<HTMLButtonElement>(".wl-room__card [data-attack='305']")!;
    expect(go.textContent).toBe("Help attack");
    expect(go.disabled).toBe(false);
    go.click();
    expect(run.attack).toHaveBeenCalledWith(expect.objectContaining({ baseid: "305" }), 7);
    hud.destroy();
  });

  it("a friend's called yard's card closes back to the friends' calls; a gone call is said", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState({ ...busy(), friendCalls: [{ userid: 7, username: "pal", baseid: "305", at: NOW }] });
    hud.showFriendCall(friendCall());
    document.querySelector<HTMLButtonElement>(".wl-room__card--friend [aria-label='Close']")!.click();
    expect(document.querySelector(".wl-room__card--friend")).toBeNull();
    expect(document.querySelector(".wl-room__calls")).not.toBeNull();
    expect(hud.friendShown).toBeNull();
    // The call ended (no call, or its yard gone from the answer): no card, a word instead.
    expect(hud.showFriendCall({ ...friendCall(), call: null })).toBe(false);
    expect(hud.showFriendCall({ ...friendCall(), yards: [] })).toBe(false);
    expect(document.querySelector(".wl-room__card--friend")).toBeNull();
    expect(document.querySelector(".wl-room__toast")!.textContent).toBe("pal no longer needs help there.");
    hud.destroy();
  });

  it("offers View on every yard of the own map but a cleared one, next to Attack (owner, 12 Dec 2026)", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    const own = busy();
    hud.setState(own);
    // Open (damaged), locked and waiting: View; Attack only on the open one.
    for (const [baseid, attack] of [["304", true], ["325", false], ["343", false]] as const) {
      hud.select(baseid);
      const card = document.querySelector(".wl-room__card")!;
      const view = card.querySelector<HTMLButtonElement>(`[data-view='${baseid}']`)!;
      expect(view.textContent).toBe("View");
      expect(view.disabled).toBe(false);
      expect(card.querySelector("[data-attack]") !== null).toBe(attack);
      view.click();
      expect(run.view).toHaveBeenLastCalledWith(expect.objectContaining({ baseid }), expect.objectContaining({ owner: null, yards: own.yards }));
    }
    // Cleared: nothing kept to show.
    hud.select("301");
    expect(document.querySelector(".wl-room__card [data-view]")).toBeNull();
    hud.destroy();
  });

  it("a friend's called yard's card has View, on their call's answer", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    hud.setState(busy());
    const friend = friendCall();
    hud.showFriendCall(friend);
    document.querySelector<HTMLButtonElement>(".wl-room__card [data-view='305']")!.click();
    expect(run.view).toHaveBeenLastCalledWith(expect.objectContaining({ baseid: "305" }), friend);
    hud.destroy();
  });

  it("a friend's call row's Help opens their called yard's card, not their map", async () => {
    const run = { ...actions(), openFriend: vi.fn(async () => friendCall()) };
    const hud = new WastelandRoomHud(host(), run);
    const call = { userid: 7, username: "pal", baseid: "305", at: NOW };
    hud.setState({ ...busy(), friendCalls: [call] });
    document.querySelector<HTMLButtonElement>(".wl-room__friends")!.click();
    document.querySelector<HTMLButtonElement>(".wl-call__go")!.click();
    await vi.waitFor(() => expect(document.querySelector(".wl-room__card--friend")).not.toBeNull());
    expect(run.openFriend).toHaveBeenCalledWith(call);
    expect(document.querySelector(".wl-room__title")!.textContent).toBe("Frozen Wasteland");
    hud.destroy();
  });

  it("a friend's call row has View beside Help", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    const call = { userid: 3259, username: "FriendTest1", baseid: "319", at: NOW };
    hud.setState({ ...busy(), friendCalls: [call] });
    document.querySelector<HTMLButtonElement>(".wl-room__friends")!.click();
    const row = document.querySelector(".wl-call")!;
    const [view, help] = [...row.querySelectorAll<HTMLButtonElement>("button")];
    expect([view!.textContent, help!.textContent]).toEqual(["View", "Help"]);
    expect(view!.getAttribute("aria-label")).toBe("View FriendTest1's called yard");
    expect(row.querySelector<HTMLElement>(".wl-call__line")!.title).toBe("Weaken their yard · +5 Shiny");
    view!.click();
    expect(run.viewCall).toHaveBeenCalledWith(call);
    hud.destroy();
  });

  it("says so when the event is over", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(state(() => [], { on: false, riftOpen: false, rings: [] }));
    expect(document.querySelector(".wl-room__goal")!.textContent).toContain("event is over");
    expect(document.querySelector(".wl-room__card")).toBeNull();
    hud.destroy();
  });

  it("says what the Ice Throne holds and what it waits for", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(busy());
    hud.select("343");
    const card = document.querySelector(".wl-room__card")!;
    expect(card.textContent).toContain("Ice Throne");
    expect(card.textContent).toContain("Your own Krampus + Krampus Skull Shrine");
    expect(card.querySelector(".wl-chip")!.textContent).toContain("Opens in");
    hud.destroy();
  });

  it("names only the picked yard on the map till zoomed in, and closes its card from the card", () => {
    const run = actions();
    const hud = new WastelandRoomHud(host(), run);
    hud.setState(busy());
    hud.place(() => ({ x: 10, y: 10, foot: 30 }), false, 0.8);
    expect(document.querySelector(".wl-room__tags--names")).toBeNull();
    hud.select("304");
    expect([...document.querySelectorAll(".wl-tag--picked")].map((tag) => (tag as HTMLElement).dataset["baseid"])).toEqual(["304"]);
    document.querySelector<HTMLButtonElement>(".wl-room__card [aria-label^='Close']")!.click();
    expect(run.select).toHaveBeenCalledWith(null);
    hud.place(() => ({ x: 10, y: 10, foot: 30 }), true, 1);
    expect(document.querySelector(".wl-room__tags--names")).not.toBeNull();
    hud.destroy();
  });

  it("has no look of its own: the same HUD in both looks (owner, 17 Dec 2026)", () => {
    const hud = new WastelandRoomHud(host(), actions());
    expect(document.querySelector(".wl-room")).not.toBeNull();
    expect(document.querySelector(".wl-room--classic, .wl-room--modern")).toBeNull();
    hud.destroy();
  });
});

describe("the snowflake's spread (owner, 9 Dec 2026: \"too clumped\")", () => {
  it.each(Object.keys(SNOWFLAKE_LAYOUTS) as SnowflakeLayoutName[])("keeps every two yards at least 0.2 of the radius apart (%s)", (layout) => {
    const points = yards().map((yard) => yardPoint(yard, layout));
    let closest = Infinity;
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) closest = Math.min(closest, Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y));
    }
    expect(closest).toBeGreaterThanOrEqual(0.2);
  });

  it("picks the yard nearest a tap, within reach, else none", () => {
    const list = yards();
    expect(nearestYard(list, { x: 0.01, y: -0.02 }, 0.11)?.baseid).toBe("343");
    expect(nearestYard(list, yardPoint({ ring: 0, arm: 0, place: 1 }), 0.11)?.baseid).toBe("302");
    expect(nearestYard(list, { x: 1.1, y: 1.1 }, 0.11)).toBeNull();
  });

  it("branches each side leaf off its arm's spine, outwards", () => {
    const stem = branchStem({ ring: 2, arm: 0, place: 0 })!;
    const leaf = yardPoint({ ring: 2, arm: 0, place: 0 });
    expect(stem.x).toBeCloseTo(0);
    // Arm 0 points up (y down the screen): the leaf is further out than where its branch leaves the spine.
    expect(leaf.y).toBeLessThan(stem.y);
    expect(branchStem({ ring: 1, arm: 0, place: 0 })).toBeNull();
  });
});

describe("the map header's goal once the Ice Throne falls (patch 11.10, owner 16 Dec 2026)", () => {
  const allCleared = (list: WastelandYard[]): WastelandYard[] => list.map((yard) => ({ ...yard, status: "cleared" as const }));

  it("says to clear inward until the Throne falls, then to claim Krampus, then that it is done", () => {
    expect(goalWords(busy())).toBe("Clear inward to the Ice Throne");
    const throne = { cleared: true, claimed: false, claimable: true };
    expect(goalWords(state(allCleared, { throne }))).toBe("Claim Krampus at the Ice Throne");
    expect(goalWords(state(allCleared, { throne: { ...throne, claimed: true, claimable: false } }))).toBe("The Ice Throne has fallen");
    // A friend's map never asks the visitor to claim the owner's Krampus.
    expect(goalWords(state(allCleared, { throne, owner: { userid: 9, username: "Shiro" } }))).toBe("The Ice Throne has fallen");
  });

  it("no longer reads \"Clear inward to the Ice Throne\" at 43/43", () => {
    const hud = new WastelandRoomHud(host(), actions());
    hud.setState(state(allCleared, { throne: { cleared: true, claimed: true, claimable: false } }));
    const goal = document.querySelector(".wl-room__goal")?.textContent ?? "";
    expect(goal).toContain("43/43 cleared");
    expect(goal).not.toContain("Clear inward");
  });
});

describe("the event's last days (owner, 28 Dec 2026)", () => {
  it("the map says when it closes and what is lost, in the last week only", () => {
    const endsAt = START + 14 * DAY;
    expect(closingWords({ endsAt, now: endsAt - 7 * DAY - 1 })).toBeNull();
    expect(closingWords({ endsAt: null, now: endsAt })).toBeNull();
    const said = closingWords({ endsAt, now: endsAt - 3 * DAY })!;
    const end = new Date(endsAt * 1000);
    expect(said.when).toContain(String(end.getDate()));
    expect(said.when).toMatch(/^Closes \d+ \w+, \d\d:\d\d your time\.$/);
    expect(`${said.lost} ${said.kept} ${said.back}`).toBe("Progress on this map will be lost. You keep what you have won. The event will return soon.");
  });
});
