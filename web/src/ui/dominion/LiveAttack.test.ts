// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { LiveDominionAttack, PracticeAction, PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { SceneContext } from "@/app/SceneManager";
import { Camera } from "@/game/Camera";
import { AttackInput, attackYardHandlers } from "@/game/attack/AttackInput";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackMounts, AttackPlugin } from "@/game/attack/attackPlugins";
import { AttackPresentation } from "@/game/attack/attackPresentation";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { Bucket } from "@/game/attack/bucket";
import { LandFeature } from "@/game/combat/rules";
import { YardInput } from "@/game/yard/YardInput";
import { readYard } from "@/game/yard/yardModel";
import { Notices } from "@/ui/maproom/Notices";
import { eventYardLoad } from "./eventYardLoad";
import { createDominionAttack, createDominionReplay } from "./LiveAttack";

const mount = vi.hoisted(() => ({
  open: vi.fn<(plugins: readonly AttackPlugin[], isolated: { target: AttackTarget; seed: number; returnScene: string }) => void>(),
}));

vi.mock("@/app/scenes/AttackScene", () => ({
  AttackScene: class {
    constructor(plugins: readonly AttackPlugin[], options: { isolated: Parameters<typeof mount.open>[1] }) {
      mount.open(plugins, options.isolated);
    }
  },
}));

const yard: PracticeYard = {
  id: 4, x: 4, y: 0, kind: "wild", name: "Legionnaire", mine: false, inRange: true, damage: 0,
  shieldUntil: 0, repairAt: 0, captureCost: 0, canCapture: false, kit: 0,
  height: 160, lf: LandFeature.FOREST,
  buildingdata: { 1: { id: 1, t: 20, x: 0, y: 0, l: 3 } },
  buildinghealthdata: {}, champion: [],
};
const stock = { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 };
const initial: PracticeView = {
  revision: 0, now: 100, startsAt: 100, endsAt: 10000, day: 1, attacksLeft: 100, switchesLeft: 1, alias: "Amber Bat",
  resources: stock, cap: stock.r1, army: { housed: {}, used: 0, capacity: 100, queue: [], champions: [] }, armies: [],
  size: 32, home: 2, cells: [yard], yard, standings: [], log: [], message: "", repeatCell: null,
};
const attack: LiveDominionAttack = {
  id: "attack-1", cell: 4, seed: 432, startedAt: 100, endsAt: 550, tick: 0, events: [],
  yard, resources: stock, defence: { land: LandFeature.FOREST }, housed: { C1: 2 }, attackerResources: stock,
  attackerChampions: [{ t: 1, l: 6, pl: 4, fb: 3, hp: 876 }], catapultLevel: 4,
};

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("checkpoints both champions from one yard tap before saving a retreat", async () => {
  let release!: (view: PracticeView) => void;
  const request = vi.fn(async (action: PracticeAction, _revision: number) => {
    if (action.kind === "begin-attack") return { ...initial, revision: 1,
      attack: { ...attack, attackerChampions: [...attack.attackerChampions, { t: 5, l: 5, hp: 62000 }] } };
    if (action.kind === "attack-progress" && !action.finish) return new Promise<PracticeView>(resolve => { release = resolve; });
    return { ...initial, revision: 3, message: "Attack saved." };
  });
  const next = vi.fn();
  const context = { overlay: { content: document.body }, goTo: vi.fn() } as unknown as SceneContext;
  const scene = createDominionAttack({ request, view: initial, cell: 4, returnScene: "dominion", onView: next });
  await scene.enter?.(context);
  expect(request).toHaveBeenCalledWith({ kind: "begin-attack", cell: 4 }, 0);
  const [plugins, isolated] = mount.open.mock.calls[0]!;
  expect(isolated).toMatchObject({
    seed: 432, returnScene: "dominion",
    target: { load: { basesaveid: 0, buildingdata: { 1: { X: 0, Y: 0 } }, cellheight: 160,
      landfeature: LandFeature.FOREST, defenderforces: { land: LandFeature.FOREST } },
      roster: { monsters: { C1: 2 }, catapultLevel: 4,
        champions: [{ t: 1, pl: 4, fb: 3, hp: 876 }, { t: 5, l: 5 }] } },
  });
  const session = new AttackSession({ target: isolated.target, seed: isolated.seed });
  const back = vi.fn();
  const notices = new Notices().mount(document.body);
  const mountPoints = { session, notices, modal: document.body, goToMap: back, showResources: vi.fn(), presentation: new AttackPresentation() };
  const stop = plugins.at(-1)!(mountPoints as unknown as AttackMounts);
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const camera = new Camera({ zoom: 1 });
  const bucket = new Bucket(session, { storage: null });
  const onRefuse = vi.fn();
  const input = new AttackInput({
    canvas, camera, renderer: { worldToYard: (x, y) => ({ x, y }) }, session, bucket,
    yard: readYard(isolated.target.load!), onPreview: vi.fn(), onRefuse,
  });
  const yardInput = new YardInput({ ...attackYardHandlers(), canvas, camera, onZoomStep: vi.fn(), onZoomReset: vi.fn() });
  yardInput.attach();
  input.attach();
  try {
    session.start();
    session.advance(0.5);
    bucket.pickChampion(1);
    bucket.pickChampion(5);
    bucket.setCount("C1", 1);
    for (const type of ["pointerdown", "pointerup"]) {
      const event = new MouseEvent(type, { clientX: 380, clientY: 0, button: 0, bubbles: true });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      canvas.dispatchEvent(event);
    }
    expect(onRefuse).not.toHaveBeenCalled();
    expect(bucket.isEmpty()).toBe(true);
    await Promise.resolve();
    expect(session.dropsHeld()).toBe(true);
    expect(request.mock.calls[1]).toMatchObject([
      { kind: "attack-progress", attackId: attack.id, cell: 4, tick: 40, events: [
        { kind: "fling", t: 40, x: 380, y: 0, monsters: { C1: 1 }, champion: { t: 1 } },
        { kind: "fling", t: 40, x: 380, y: 0, monsters: {}, champion: { t: 5 } },
      ] },
      1, {},
    ]);
    session.retreat();
    expect(request).toHaveBeenCalledTimes(2);
    release({ ...initial, revision: 2, attack });
    await vi.waitFor(() => expect(request.mock.calls[2]).toMatchObject([
      { kind: "attack-progress", attackId: attack.id, cell: 4, tick: 40, finish: true,
        events: [
          { kind: "fling", t: 40, champion: { t: 1 } },
          { kind: "fling", t: 40, champion: { t: 5 } },
          { kind: "retreat", t: 40 },
        ] },
      2, {},
    ]));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Attack saved."));
    const exit = [...document.body.querySelectorAll("button")].find(button => button.textContent === "Return to map");
    expect(exit?.disabled).toBe(false);
    exit?.click();
    expect(back).toHaveBeenCalledOnce();
  } finally {
    input.detach();
    yardInput.detach();
    stop?.();
    scene.exit?.();
    notices.destroy();
  }
});

it("carries the Map Room 2 terrain into scout range rings and replay views", () => {
  const outpost: PracticeYard = { ...yard, kind: "outpost" };
  const inspected = readYard(eventYardLoad(initial, outpost));
  expect(inspected).toMatchObject({ cellHeight: 160, landFeature: LandFeature.FOREST, landRangePct: -10 });
  expect(eventYardLoad(initial, { ...yard, kind: "main" }).landfeature).toBeUndefined();

  const replay = { v: 1, seed: 1, events: [], tick: 0, defence: attack.defence };
  createDominionReplay({ battle: { cell: 4, yard: outpost, resources: stock, replay }, returnScene: "dominion" });
  const [, isolated] = mount.open.mock.calls[0]!;
  expect(isolated.target.load).toMatchObject({
    cellheight: 160, landfeature: LandFeature.FOREST, defenderforces: { land: LandFeature.FOREST },
  });
});

it("supplies the native replay with each flung champion at the recorded sprite level", () => {
  const replay = {
    v: 1, seed: 1, tick: 20, defence: attack.defence,
    events: [
      { kind: "fling", t: 1, x: 380, y: 0, r: 100, monsters: {}, champion: { t: 7, l: 6, pl: 4, fb: 3 } },
      { kind: "fling", t: 2, x: 380, y: 0, r: 100, monsters: {}, champion: { t: 5, l: 5 } },
    ],
  };
  createDominionReplay({ battle: { cell: 4, yard, resources: stock, replay }, returnScene: "dominion" });
  const [, isolated] = mount.open.mock.calls[0]!;
  expect(isolated.target.roster.champions).toEqual([
    expect.objectContaining({ t: 7, l: 6, pl: 4, fb: 3, status: 0 }),
    expect.objectContaining({ t: 5, l: 5, status: 0 }),
  ]);
});

it("sends a failed entry back to the event map with a readable reason", async () => {
  const onUnavailable = vi.fn();
  const request = vi.fn(async () => { throw new Error("This yard is protected."); });
  const scene = createDominionAttack({
    request, view: initial, cell: 4, onView: vi.fn(), onUnavailable, returnScene: "dominion",
  });
  await scene.enter?.({ overlay: { content: document.body } } as unknown as SceneContext);
  expect(onUnavailable).toHaveBeenCalledWith("This yard is protected.");
  expect(mount.open).not.toHaveBeenCalled();
  scene.exit?.();
});

const openEmpty = async (request: (action: PracticeAction) => Promise<PracticeView>, onUnavailable?: (words: string) => void) => {
  const context = { overlay: { content: document.body }, goTo: vi.fn() } as unknown as SceneContext;
  await createDominionAttack({
    request, view: initial, cell: 4, returnScene: "dominion", onView: vi.fn(), ...(onUnavailable && { onUnavailable }),
  }).enter?.(context);
  const [plugins, isolated] = mount.open.mock.calls[0]!;
  const session = new AttackSession({ target: isolated.target, seed: isolated.seed });
  const notices = new Notices().mount(document.body);
  const stop = plugins.at(-1)!({
    session, notices, modal: document.body, goToMap: vi.fn(), showResources: vi.fn(), presentation: new AttackPresentation(),
  } as unknown as AttackMounts);
  session.start();
  return { session, stop };
};

it("counts down to land monsters and closes an attack that lands none", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  const request = vi.fn(async (action: PracticeAction) => action.kind === "begin-attack"
    ? { ...initial, attack: { ...attack, landBy: 130, endsAt: 135 } }
    : { ...initial, message: "The attack closed because no monsters landed." });
  const { session, stop } = await openEmpty(request);
  try {
    expect(document.body.textContent).toContain("Land monsters within 30 s");
    vi.advanceTimersByTime(29_000);
    expect(session.state().phase).not.toBe("ended");
    vi.advanceTimersByTime(1_500);
    expect(session.state().phase).toBe("ended");
    expect(document.body.textContent).not.toContain("Land monsters within");
    await Promise.resolve();
    expect(request.mock.lastCall![0]).toMatchObject({ kind: "attack-progress", finish: true });
  } finally {
    stop?.();
    vi.useRealTimers();
  }
});

it("goes back to the map with the reason when the server closed the attack", async () => {
  const unavailable = vi.fn();
  const request = vi.fn(async (action: PracticeAction) => action.kind === "begin-attack"
    ? { ...initial, attack: { ...attack, landBy: 130, endsAt: 135 } }
    : { ...initial, message: "Another battle started here first." });
  const { session, stop } = await openEmpty(request, unavailable);
  session.advance(0.5);
  session.appendFling({ x: 380, y: 0, monsters: { C1: 1 } });
  await vi.waitFor(() => expect(unavailable).toHaveBeenCalledWith("Another battle started here first."));
  stop?.();
});
