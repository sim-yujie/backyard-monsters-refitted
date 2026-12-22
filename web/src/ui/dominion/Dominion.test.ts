// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { dominionPlay, dominionPrepare } from "@/api/dominion";
import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { ApiError, setLocalRoute } from "@/api/http";
import { bindDominion, takeDominion } from "@/app/dominionRoute";
import type { SceneContext, SceneManager } from "@/app/SceneManager";
import { Dominion, openDominionPractice, openPreparation } from "./Dominion";

const entered = vi.hoisted(() => vi.fn());
vi.mock("./EventYard", () => ({
  EventYard: class {
    constructor(private game: { mode: string; state: PracticeView }) {}
    enter() { entered(this.game.mode, this.game.state); }
  },
}));

afterEach(() => {
  setLocalRoute(null);
  bindDominion(undefined);
  entered.mockClear();
});

it.each(["preparation", "practice"] as const)("opens the native %s scene from the game manager", async mode => {
  const goTo = vi.fn();
  bindDominion({ goTo } as unknown as SceneManager);
  const preview = { preparing: true, revision: 0, log: [] };
  const route = vi.fn(async () => ({ error: 0, plan: preview, practice: preview }));
  setLocalRoute(route);
  if (mode === "practice") openDominionPractice();
  else openPreparation(1000);
  expect(goTo).toHaveBeenCalledWith("dominion");
  const scene = takeDominion();
  const context = { goTo, overlay: { content: document.createElement("div") } } as unknown as SceneContext;
  await scene.enter?.(context);
  expect(entered).toHaveBeenCalledWith(mode, preview);
  expect(route).toHaveBeenCalledExactlyOnceWith("POST",
    "/api/:apiVersion/bm/events/dominion/" + (mode === "practice" ? "practice" : "prepare"),
    mode === "practice" ? { revision: 0, action: { kind: "setup" } } :
      { startsAt: 1000, revision: 0, action: { kind: "open" } });
});

it("sends only positions to the preparation endpoint, never event stock or a permanent yard id", async () => {
  const route = vi.fn(async () => ({ error: 0, plan: {} }));
  setLocalRoute(route);
  const positions = [{ id: 5, x: 50, y: 10 }];
  await dominionPrepare(1000, { kind: "layout", cell: 132, positions }, 4);
  await expect(dominionPrepare(1000, { kind: "hatch", id: "C1", count: 1 }, 4)).rejects.toThrow();
  expect(route).toHaveBeenCalledExactlyOnceWith("POST", "/api/:apiVersion/bm/events/dominion/prepare",
    { startsAt: 1000, revision: 4, action: { kind: "layout", positions } });
});

it("sends the season and revision on the shared endpoint", async () => {
  const route = vi.fn(async () => ({ error: 0, practice: {} }));
  setLocalRoute(route);
  const action = { kind: "scout", cell: 132 } as const;
  await dominionPlay(1000, action, 3);
  expect(route).toHaveBeenCalledWith("POST", "/api/:apiVersion/bm/events/dominion/play", { startsAt: 1000, revision: 3, action });
});

it.each([true, false])("rechecks a camp selected mid-refresh against the new snapshot (available=%s)", async available => {
  const goTo = vi.fn();
  bindDominion({ goTo } as unknown as SceneManager);
  const cell = { kind: "wild", id: 0, mine: false, damage: 0, inRange: true } as const;
  const state = { cells: [cell], day: 1, now: 10, endsAt: 100, attacksLeft: 5, revision: 7, log: [] } as unknown as PracticeView;
  let respond!: (result: PracticeView) => void;
  const game = new Dominion("practice", () => new Promise(resolve => { respond = resolve; }));
  game.state = state;
  const refresh = game.command({ kind: "refresh" });
  game.attack(0);
  expect(goTo).not.toHaveBeenCalled();
  respond({ ...state, attacksLeft: available ? 5 : 0, revision: 8 });
  await refresh;
  expect(goTo).toHaveBeenCalledTimes(available ? 1 : 0);
});

it.each([
  { kind: "hatch-remove", hatchery: "hcc", slot: 1, count: 1 },
  { kind: "hatch-clear" },
  { kind: "hatch-preset-save", slot: 1, stacks: [] },
  { kind: "hatch-preset-send", slot: 1 },
] satisfies PracticeAction[])("keeps the current event yard when $kind returns an army-only update", async action => {
  const state = { revision: 3, yard: { id: 45, kind: "outpost" }, log: [] } as unknown as PracticeView;
  const game = new Dominion("practice", async () => ({ ...state, yard: null, revision: 4 }));
  game.state = state;
  await game.command(action);
  expect(game.state.yard).toBe(state.yard);
});

it("says on screen when the player was attacked, once, by alias", async () => {
  const log = [{ at: 20, message: "", kind: "attacked", by: "Amber Lynx", damage: 40, yard: { kind: "outpost", cell: 9, x: 9, y: 0 } }];
  const state = { revision: 1, now: 30, startsAt: 5, log: [], yard: null } as unknown as PracticeView;
  const game = new Dominion("practice", async () => ({ ...state, log } as unknown as PracticeView));
  game.state = state;
  const show = vi.fn();
  Object.assign(game, { notices: { show, clear: vi.fn() } });
  await game.command({ kind: "refresh" });
  await game.command({ kind: "refresh" });
  expect(show).toHaveBeenCalledOnce();
  expect(show.mock.calls[0]!.slice(0, 2)).toEqual(["dominion-attacked", "Amber Lynx attacked your outpost at 9, 0."]);
  expect(game.unseen).toBe(1);
  game.panels.show = vi.fn();
  game.showActivity();
  expect(game.unseen).toBe(0);
});

it("still says so when another player's move made this refresh stale", async () => {
  const state = { revision: 1, now: 30, startsAt: 5, log: [], yard: null } as unknown as PracticeView;
  const log = [{ at: 20, message: "", kind: "lost", by: "Amber Lynx", yard: { kind: "outpost", cell: 9, x: 9, y: 0 } }];
  let calls = 0;
  const game = new Dominion("shared", async () => {
    if (calls++ === 0) throw new ApiError("The yard or your orders changed. Refresh and try again.", { status: 200, serverStatus: 409 });
    return { ...state, log } as unknown as PracticeView;
  });
  game.state = state;
  const show = vi.fn();
  Object.assign(game, { notices: { show, clear: vi.fn() } });
  await expect(game.command({ kind: "refresh" })).rejects.toThrow("changed");
  expect(show).toHaveBeenCalledWith("dominion-attacked", "Amber Lynx took your outpost at 9, 0.", expect.anything());
});

it("knows the first look at an outpost just taken over, once", async () => {
  const game = new Dominion("practice", vi.fn());
  Object.assign(game, { taken: 9 });
  expect(game.arrived(9)).toBe(true);
  expect(game.arrived(9)).toBe(false);
});

it("does not send a refused Repeat again when its plan changed", async () => {
  const send = vi.fn(async () => {
    throw new ApiError("Your saved attack changed.", { status: 200, serverStatus: 409, details: { status: 409, data: { reason: "planChanged" } } });
  });
  const game = new Dominion("shared", send);
  game.state = { revision: 1, now: 30, startsAt: 5, log: [], yard: null } as unknown as PracticeView;
  await expect(game.order({ kind: "repeat", cell: 4 })).rejects.toThrow("changed");
  expect(send).toHaveBeenCalledOnce();
});
