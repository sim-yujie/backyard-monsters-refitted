// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WastelandState, WastelandYard } from "@/api/wasteland";
import {
  armYards,
  clearedCount,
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
import { lootWords, WASTELAND_LOOKS, WastelandScreen, type WastelandActions } from "./WastelandScreen";

/** The Frozen Wasteland's map: its geometry and words, and the screen in each round-2 prototype look. */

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
        toughness: [1, 3, 2, 4, 5][ring]!,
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

const actions = (): WastelandActions & { attack: ReturnType<typeof vi.fn>; callForHelp: ReturnType<typeof vi.fn> } => ({
  attack: vi.fn(),
  callForHelp: vi.fn(async () => null),
  openFriend: vi.fn(async () => null),
  openOwn: vi.fn(async () => null),
  claimKrampus: vi.fn(),
});

const host = (): HTMLElement => {
  const node = document.createElement("div");
  document.body.append(node);
  return node;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("a yard card's loot line (owner, 9 Dec 2026: what a flattened yard pays)", () => {
  it("names the ring's payout, and the Krampus on the throne", () => {
    expect(lootWords({ each: 3_000_000, goo: 1_200_000 }, false)).toBe("3M each of Twigs, Pebbles, Putty · 1.2M Goo");
    expect(lootWords({ each: 8_000_000, goo: 3_200_000 }, true)).toBe("Your own Krampus, and 8M each of Twigs, Pebbles, Putty · 3.2M Goo");
    expect(lootWords(undefined, true)).toBe("Your own Krampus");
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

describe.each(WASTELAND_LOOKS)("the screen, look %s", (look) => {
  it("draws all 43 yards and attacks an open one from its card", () => {
    const run = actions();
    const screen = new WastelandScreen(host(), run, look);
    screen.setState(busy());
    expect(document.querySelectorAll(".wl-map .wl-mark")).toHaveLength(43);
    screen.select("304");
    const card = document.querySelector(".wl-card")!;
    expect(card.textContent).toContain("Drift 4");
    expect(card.textContent).toContain("Damage: 42% · Clears at 90%");
    const go = card.querySelector<HTMLButtonElement>("[data-attack='304']")!;
    expect(go.disabled).toBe(false);
    go.click();
    expect(run.attack).toHaveBeenCalledWith(expect.objectContaining({ baseid: "304" }), null);
  });

  it("offers no attack on a cleared or waiting yard", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    screen.setState(busy());
    screen.select("301");
    expect(document.querySelector(".wl-card [data-attack]")).toBeNull();
    screen.select("343");
    expect(document.querySelector(".wl-card")!.textContent).toContain("Opens in");
    expect(document.querySelector(".wl-card [data-attack]")).toBeNull();
  });

  it("calls for help on an open yard of the player's own map", () => {
    const run = actions();
    const screen = new WastelandScreen(host(), run, look);
    screen.setState(busy());
    screen.select("305");
    document.querySelector<HTMLButtonElement>(".wl-card__help")!.click();
    expect(run.callForHelp).toHaveBeenCalledWith("305");
  });

  it("on a friend's map, only the yard they called on can be attacked, and no Call for help", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    screen.setState({ ...busy(), owner: { userid: 7, username: "pal" }, call: { baseid: "305", at: NOW } });
    expect(document.querySelector(".wl-banner")!.textContent).toContain("Helping pal");
    expect(document.querySelector<HTMLButtonElement>(".wl-card [data-attack='305']")!.disabled).toBe(false);
    expect(document.querySelector(".wl-card__help")).toBeNull();
    screen.select("304");
    expect(document.querySelector<HTMLButtonElement>(".wl-card [data-attack='304']")!.disabled).toBe(true);
  });

  it("says so when the event is over", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    screen.setState(state(() => [], { on: false, riftOpen: false, rings: [] }));
    expect(document.querySelector(".wl-status")!.textContent).toContain("event is over");
    expect(document.querySelector(".wl-mark, .wl-row")).toBeNull();
  });

  it("opens the Ice Throne's card from its mark (round 1 could not)", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    const now = busy();
    const keeps = now.yards.filter((yard) => yard.ring === 3).map((yard) => yard.baseid);
    screen.setState({ ...now, yards: now.yards.map((yard) => (yard.ring === 4 ? { ...yard, fedBy: keeps } : yard)) });
    document.querySelector<SVGElement>(".wl-map [data-baseid='343']")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const card = document.querySelector(".wl-card")!;
    expect(card.textContent).toContain("Ice Throne");
    expect(card.textContent).toContain("Your own Krampus");
    // Waiting: when, and the six Keeps it will need, ringed on the map.
    expect(card.querySelector(".wl-chip")!.textContent).toContain("Opens in");
    expect(card.textContent).toContain("NeedsKeep 1, Keep 2, Keep 3, Keep 4, Keep 5, Keep 6 (ringed)");
    expect(document.querySelectorAll(".wl-mark--blocker")).toHaveLength(6);
    // A second tap puts it away.
    document.querySelector<SVGElement>(".wl-map [data-baseid='343']")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector(".wl-card")).toBeNull();
  });

  it("prints no yard names on the map at the default zoom; the picked yard is ringed and named on its card", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    screen.setState(busy());
    expect(document.querySelector(".wl-flake--names")).toBeNull();
    screen.select("304");
    expect(document.querySelectorAll(".wl-mark--selected")).toHaveLength(1);
    expect(document.querySelector(".wl-mark--selected")!.getAttribute("data-baseid")).toBe("304");
    expect(document.querySelector(".wl-card__name")!.textContent).toBe("Drift 4");
  });

  it("rings the yards a picked locked yard still waits for", () => {
    const screen = new WastelandScreen(host(), actions(), look);
    const now = busy();
    screen.setState({ ...now, yards: now.yards.map((yard) => (yard.baseid === "319" ? { ...yard, status: "locked" as const } : yard.baseid === "302" ? { ...yard, status: "open" as const } : yard)) });
    screen.select("319");
    expect([...document.querySelectorAll(".wl-mark--blocker")].map((mark) => mark.getAttribute("data-baseid"))).toEqual(["302"]);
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
