// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { ApiError } from "@/api/http";
import type { BuildPlacementOptions } from "@/game/yard/BuildPlacement";
import { readYard } from "@/game/yard/yardModel";
import { eventYardLoad } from "./eventYardLoad";
import { Dominion } from "./Dominion";
import { BuildingMenu, type BuildingMenuOptions } from "./BuildingMenu";

vi.hoisted(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

const placed = vi.hoisted(() => ({ options: null as unknown, rebase: vi.fn(), destroy: vi.fn() }));
vi.mock("@/game/yard/BuildPlacement", () => ({
  BuildPlacement: class {
    grid = { spotAt: () => ({ x: 0, y: 0 }) };
    constructor(options: unknown) { placed.options = options; }
    rebase = placed.rebase;
    destroy = placed.destroy;
    moveTo() {}
    setLineMode() {}
  },
}));

const WALL = 17;
const stale = () => new ApiError("The yard or your orders changed. Refresh and try again.", { status: 200, serverStatus: 409 });
const base = (revision: number, stock = 1e7): PracticeView => ({
  revision, now: 100, startsAt: 0, endsAt: 9000, log: [], message: "Built 3.", cap: 1e7, size: 32,
  armies: [], army: { capacity: 0, used: 0, queue: [], housed: {}, champions: [] }, cells: [],
  yard: { kind: "outpost", id: 16, mine: true, damage: 0, buildingdata: { 1: { id: 1, t: 112, l: 1, x: 0, y: 0 } }, buildinghealthdata: {}, champion: [] },
  resources: { r1: stock, r2: stock, r3: stock, r4: stock },
}) as unknown as PracticeView;

const yard = readYard(eventYardLoad(base(1), base(1).yard!));
let menu: BuildingMenu;
let sent: { action: PracticeAction; revision: number }[];
let answer: (action: PracticeAction, revision: number) => Promise<PracticeView>;
let game: Dominion;
const notices = { show: vi.fn(), clear: vi.fn() };
const hand = () => placed.options as BuildPlacementOptions;

beforeEach(() => {
  sent = [];
  placed.destroy.mockClear();
  answer = async (_, revision) => base(revision + 1);
  game = new Dominion("shared", (action, revision) => { sent.push({ action, revision }); return answer(action, revision); });
  game.state = base(1);
  const content = document.createElement("div");
  document.body.append(content);
  const options = {
    now: () => 100, context: { overlay: { content, modal: content }, width: 10, height: 10 },
    renderer: { setSelected: vi.fn(), worldToYard: () => ({ x: 0, y: 0 }), setHovered: vi.fn(), setRangeHover: vi.fn() },
    camera: { screenToWorld: () => ({ x: 0, y: 0 }) }, yard, notices, state: game.state,
    prep: false, command: game.command, order: game.order, practice: false,
  } as unknown as BuildingMenuOptions;
  menu = new BuildingMenu(options);
  game.onChange(() => { menu.refreshPlacement(game.state, options.yard); });
  menu.build();
  document.querySelector<HTMLButtonElement>("#build-tab-defensive")?.click();
  document.querySelector<HTMLButtonElement>(`.build-tile[data-type="${WALL}"]`)?.click();
  document.querySelector<HTMLButtonElement>(".build-info__build")?.click();
});
afterEach(() => { menu.destroy(); placed.options = null; document.body.replaceChildren(); });

it("keeps a wall in hand and queues fast drops one at a time on the newest revision", async () => {
  expect(hand().repeat).toBe(true);
  const drops = await Promise.all([0, 1, 2, 3, 4].map(at => hand().onDrop(at * 20, 0)));
  expect(drops).toEqual(Array(5).fill("placed"));
  expect(sent.map(({ revision }) => revision)).toEqual([1, 2, 3, 4, 5]);
  expect(sent.map(({ action }) => (action as { x: number }).x)).toEqual([0, 20, 40, 60, 80]);
  expect(placed.destroy).not.toHaveBeenCalled();
});

it("sends a drop again when another order got in first", async () => {
  let moved = false;
  answer = async (action, revision) => {
    if (action.kind === "refresh") return base(9);
    if (!moved) { moved = true; throw stale(); }
    return base(revision + 1);
  };
  expect(await hand().onDrop(20, 0)).toBe("placed");
  expect(sent.map(({ action, revision }) => [action.kind, revision])).toEqual([["build", 1], ["refresh", 0], ["build", 9]]);
});

it("stops the waiting drops with the reason when the resources run out", async () => {
  answer = async (_, revision) => base(revision + 1, 0);
  const drops = await Promise.all([0, 1, 2].map(at => hand().onDrop(at * 20, 0)));
  expect(drops).toEqual(["placed", "refused", "refused"]);
  expect(sent).toHaveLength(1);
  expect(document.body.textContent).toMatch(/more|enough|need/i);
});

it("sends a drawn line as one order", async () => {
  expect(await hand().line!.onBuild([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }])).toBe("placed");
  expect(sent).toEqual([{ revision: 1, action: { kind: "walls", cell: 16, type: WALL, cells: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }] } }]);
  expect(document.body.textContent).toContain("Built 3.");
});

it("leaves for the map only once every wall is down", async () => {
  const order: string[] = [];
  answer = async (action, revision) => { order.push(action.kind); return base(revision + 1); };
  Object.assign(game, { openMap: () => { order.push("map"); } });
  const drops = [0, 1].map(at => hand().onDrop(at * 20, 0));
  game.map();
  await Promise.all(drops);
  await vi.waitFor(() => expect(order).toEqual(["build", "build", "map"]));
});
