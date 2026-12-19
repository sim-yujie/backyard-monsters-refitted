// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as BlueprintsApi from "@/api/blueprints";
import type { Blueprint } from "@/api/blueprints";
import { ApiError } from "@/api/http";
import type { PlannerSession } from "@/game/yard/planner/PlannerSession";
import { YardPlannerBlueprints } from "./YardPlannerBlueprints";

/** The planner's blueprints (beta 12): paste draws the layer, Share freezes the plan, the trap tick, remove. */

const api = vi.hoisted(() => ({
  listReceived: vi.fn(),
  pasteBlueprint: vi.fn(),
  removeReceived: vi.fn(),
  shareBlueprint: vi.fn(),
}));
vi.mock("@/api/blueprints", async (importOriginal) => ({
  ...(await importOriginal<typeof BlueprintsApi>()),
  ...api,
}));

const blueprint = (code: string, expansion = 1): Blueprint => ({
  code,
  name: `Base ${code}`,
  sharer: "yardtester",
  kind: "main",
  expansion,
  traps: false,
  nodes: [{ t: 14, x: 0, y: 0 }],
  created: "",
});

const PLAN = [
  { id: 1, t: 14, x: -60, y: -60, l: 9 },
  { id: 2, t: 24, x: 100, y: 100, l: 1 },
  { id: 3, t: 17, x: 0, y: 200, l: 3 },
];

const setup = (expansion = 2) => {
  const renderer = { setBlueprintReference: vi.fn(), setBlueprintReferenceLook: vi.fn() };
  const showBlueprintView = vi.fn();
  const notify = vi.fn();
  const copy = vi.fn(async () => {});
  const session = { payload: () => ({ expansion: 2, nodes: PLAN }) } as unknown as PlannerSession;
  const controller = new YardPlannerBlueprints({
    session,
    dock: document.body,
    renderer,
    kind: "main",
    expansion,
    showBlueprintView,
    notify,
    copy,
  });
  const q = <T extends HTMLElement>(selector: string) => document.body.querySelector<T>(selector)!;
  return { controller, renderer, showBlueprintView, notify, copy, q };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.listReceived.mockResolvedValue([]);
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("YardPlannerBlueprints", () => {
  it("pastes a code: the layer shows it, the view turns flat, the choice is remembered", async () => {
    const { controller, renderer, showBlueprintView, q } = setup();
    await controller.toggle();
    const pasted = blueprint("BP-AAAAA", 4);
    api.pasteBlueprint.mockResolvedValue({ received: [pasted], blueprint: pasted });
    q<HTMLInputElement>(".planner-bp__code-input").value = "bp-aaaaa";
    q<HTMLButtonElement>(".planner-bp__open").click();
    await flush();
    expect(api.pasteBlueprint).toHaveBeenCalledWith("bp-aaaaa", undefined);
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(pasted);
    expect(showBlueprintView).toHaveBeenCalled();
    expect(controller.shownBlueprint).toBe(pasted);
    expect(q(".planner-bp__row--on").textContent).toContain("Base BP-AAAAA");
    // Made on a bigger plot than this yard's (4 > 2).
    expect(q(".planner-bp__note--bigger").hidden).toBe(false);
    expect(JSON.parse(localStorage.getItem("bymr.blueprintRef.main")!)).toMatchObject({ active: "BP-AAAAA" });
  });

  it("says a refused code plainly and draws nothing", async () => {
    const { controller, renderer, q } = setup();
    await controller.toggle();
    api.pasteBlueprint.mockRejectedValue(
      new ApiError("That is an Inferno blueprint. Open it in your Inferno yard.", { status: 409 }),
    );
    q<HTMLInputElement>(".planner-bp__code-input").value = "BP-ZZZZZ";
    q<HTMLButtonElement>(".planner-bp__open").click();
    await flush();
    const note = q(".planner-bp__page--received .planner-bp__note--bad");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("That is an Inferno blueprint. Open it in your Inferno yard.");
    expect(renderer.setBlueprintReference).not.toHaveBeenCalledWith(expect.objectContaining({ code: "BP-ZZZZZ" }));
  });

  it("shares a frozen copy of the plan: types and places only, traps only when ticked", async () => {
    const { controller, q, copy } = setup();
    api.shareBlueprint.mockResolvedValue(blueprint("BP-7KQ2X"));
    await controller.toggle();
    q<HTMLInputElement>(".planner-bp__name").value = "Ring base";
    q<HTMLButtonElement>(".planner-bp__share").click();
    await flush();
    expect(api.shareBlueprint).toHaveBeenLastCalledWith(
      {
        name: "Ring base",
        traps: false,
        nodes: [
          { t: 14, x: -60, y: -60 },
          { t: 17, x: 0, y: 200 },
        ],
      },
      undefined,
    );
    expect(q(".planner-bp__code").textContent).toBe("BP-7KQ2X");

    q<HTMLInputElement>(".planner-bp__traps").checked = true;
    q<HTMLButtonElement>(".planner-bp__share").click();
    await flush();
    expect(api.shareBlueprint.mock.lastCall![0].nodes.map((node: { t: number }) => node.t)).toEqual([14, 24, 17]);

    q<HTMLButtonElement>(".planner-bp__copy").click();
    await flush();
    expect(copy).toHaveBeenCalledWith("BP-7KQ2X");
    expect(q(".planner-bp__copy").textContent).toBe("Copied");
  });

  it("switches between pasted blueprints, fades and turns the layer off", async () => {
    const a = blueprint("BP-AAAAA");
    const b = blueprint("BP-BBBBB");
    api.listReceived.mockResolvedValue([b, a]);
    const { controller, renderer, q } = setup();
    await controller.toggle();
    const rows = [...document.body.querySelectorAll<HTMLButtonElement>(".planner-bp__pick")];
    rows[1]!.click();
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(a);
    rows[0]!.click();
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(b);

    const fade = q<HTMLInputElement>(".planner-bp__fade");
    fade.value = "25";
    fade.dispatchEvent(new Event("input"));
    expect(renderer.setBlueprintReferenceLook).toHaveBeenLastCalledWith({ visible: true, alpha: 0.25 });
    document.body.querySelectorAll<HTMLButtonElement>(".planner-bp__seg-btn")[1]!.click();
    expect(renderer.setBlueprintReferenceLook).toHaveBeenLastCalledWith({ visible: false, alpha: 0.25 });
  });

  it("removing the shown blueprint takes the layer away; leaving the planner does too", async () => {
    const a = blueprint("BP-AAAAA");
    api.listReceived.mockResolvedValue([a]);
    api.removeReceived.mockResolvedValue([]);
    const { controller, renderer } = setup();
    await controller.toggle();
    document.body.querySelector<HTMLButtonElement>(".planner-bp__pick")!.click();
    document.body.querySelector<HTMLButtonElement>(".planner-bp__remove")!.click();
    await flush();
    expect(api.removeReceived).toHaveBeenCalledWith("BP-AAAAA", undefined);
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(null);
    expect(controller.shownBlueprint).toBeNull();

    document.body.querySelector<HTMLButtonElement>(".planner-bp__pick")?.click();
    controller.destroy();
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(null);
    expect(document.body.querySelector(".planner-bp")).toBeNull();
  });

  it("brings back the blueprint the last visit showed", async () => {
    localStorage.setItem("bymr.blueprintRef.main", JSON.stringify({ active: "BP-BBBBB", visible: true, fade: 60 }));
    const b = blueprint("BP-BBBBB");
    api.listReceived.mockResolvedValue([blueprint("BP-AAAAA"), b]);
    const { controller, renderer } = setup();
    expect(renderer.setBlueprintReferenceLook).toHaveBeenLastCalledWith({ visible: true, alpha: 0.6 });
    await controller.restore();
    expect(renderer.setBlueprintReference).toHaveBeenLastCalledWith(b);
  });
});
