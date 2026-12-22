// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import type { YardPlannerOptions } from "@/app/scenes/YardPlanner";
import type { LayoutPayload } from "@/api/types";
import { openDominionPlanner, type DominionPlannerOptions } from "./Planner";

const { mount, session } = vi.hoisted(() => ({
  mount: vi.fn<(options: YardPlannerOptions) => void>(),
  session: vi.fn(() => ({ userId: 1 })),
}));

vi.mock("@/api/auth", () => ({ getSession: session }));
vi.mock("@/app/scenes/YardPlanner", () => ({
  YardPlanner: class {
    constructor(options: YardPlannerOptions) { mount(options); }
  },
}));

const layout: LayoutPayload = {
  version: 2, expansion: 6, nodes: [{ id: 1, t: 14, x: 60, y: 80, l: 10, fort: 4 }],
};

const planner = (scope: string, apply = vi.fn(async () => ({ buildingdata: {} }))) => {
  openDominionPlanner({
    scope, apply, yard: { buildings: [{ id: 1, type: 14, x: 0, y: 0 }] },
  } as unknown as DominionPlannerOptions);
  return mount.mock.lastCall![0];
};

beforeEach(() => {
  localStorage.clear();
  session.mockReturnValue({ userId: 1 });
  mount.mockClear();
});

it("keeps named layouts private to the signed-in account and event yard", async () => {
  const home = planner("season-1900000000.home");
  const first = await home.positionEdits!.storage.save(0, "  Towers  ", layout);
  expect(first.name).toBe("Towers");
  expect((await planner("season-1900000000.home").positionEdits!.storage.list()).layouts).toEqual([first]);
  expect((await planner("practice.home").positionEdits!.storage.list()).layouts).toEqual([]);
  expect((await planner("season-1900000000.post-133").positionEdits!.storage.list()).layouts).toEqual([]);
  session.mockReturnValue({ userId: 2 });
  const other = planner("season-1900000000.home");
  expect(other.draftKey).not.toBe(home.draftKey);
  expect((await other.positionEdits!.storage.list()).layouts).toEqual([]);
});

it("applies positions through the event action and refuses to leave anything in storage", async () => {
  const apply = vi.fn(async () => ({ buildingdata: {} }));
  const route = planner("practice.home", apply).positionEdits!;
  await expect(route.apply({ ...layout, stored: [{ id: 2, t: 17 }] })).rejects.toThrow("Place every building");
  expect(apply).not.toHaveBeenCalled();
  await expect(route.apply(layout)).resolves.toMatchObject({ error: 0, moved: 1 });
  expect(apply).toHaveBeenCalledExactlyOnceWith([{ id: 1, x: 60, y: 80 }]);
});
