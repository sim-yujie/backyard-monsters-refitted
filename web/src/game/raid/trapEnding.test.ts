// @vitest-environment jsdom
import { Container, Sprite, Texture } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RaidResult } from "@/api/raid";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import { CHRISTMAS_GIFT_TYPE } from "@/game/gift/christmasGift";
import { TROJAN_HORSE_TYPE } from "@/game/trojan/trojanHorse";
import { FALL_AT_MS, TRAP_ENDING_MS, WALK_OFF_MAX_MS } from "./trapEnding";
import { LEAVE_LABEL, LEAVE_OFFER_MS, createRaidPlugin } from "./raidPlugin";
import { consumeRaidResult, resetRaidSession, type RaidRun } from "./raidSession";

/** The closing scene of a Trojan Horse's or a present's fight (beta 13), through the raid scene's own package. */

const ID = 9;
const KINDS = { trojan: ["wild", TROJAN_HORSE_TYPE], gift: ["gift", CHRISTMAS_GIFT_TYPE], raid: ["Kozu", 14] } as const;
type Kind = keyof typeof KINDS;

let reduced = false;
let hidden = false;
let teardown: (() => void) | void;

beforeEach(() => {
  vi.useFakeTimers();
  reduced = hidden = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  teardown?.();
  teardown = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetRaidSession();
});

const endFight = (kind: Kind, options: { defended?: boolean; answerMs?: number; walkOffMs?: number; broken?: boolean } = {}) => {
  const { defended = true, answerMs = 50, walkOffMs = 0 } = options;
  const [tribe, type] = KINDS[kind];
  const events: string[] = [];
  const result = { id: "r1", tribe, defended } as unknown as RaidResult;
  const answer = () =>
    new Promise((resolve) => {
      events.push("finish");
      setTimeout(() => {
        events.push("answer");
        resolve({ result });
      }, answerMs);
    });
  const walkedAt = Date.now() + walkOffMs;
  const goToYard = vi.fn(() => events.push("yard"));
  const renderer = {
    setAnimFrame: vi.fn(),
    setBuildingDamage: vi.fn(),
    yardToWorld: (x: number, y: number) => ({ x, y }),
    centreOf: () => {
      if (options.broken) throw new Error("no yard");
      return { x: 1_000, y: 500 };
    },
    picturesOf: () => [new Sprite(Texture.WHITE)],
    nudgeBuilding: vi.fn(),
    setConcealed: vi.fn(() => events.push("gone")),
  };
  const camera = { centreOn: vi.fn(), dirty: false, visibleWorldRect: () => ({ left: 0, right: 100, top: 0, bottom: 100 }) };
  const notices = { show: vi.fn(), clear: vi.fn() };
  const battleLayer = new Container();
  teardown = createRaidPlugin({ api: { finish: vi.fn(answer) as never }, serverNow: () => 1_000, clearRaid: () => {}, wait: async () => {} })({
    session: { playScript: vi.fn(), hold: vi.fn(), state: () => ({ phase: "ended", tick: 9 }), subscribe: () => () => {}, battle: () => null, skipped: false },
    hudSlot: document.createElement("span"),
    canvas: document.createElement("canvas"),
    presentation: { playing: () => Date.now() < walkedAt, crumble: () => events.push("dust") },
    renderer,
    camera,
    battleLayer,
    notices,
    goToYard,
    raid: {
      raid: { id: "r1", tribe },
      fight: { events: [], tick: 9, yard: { buildingdata: { [ID]: { id: ID, t: type } } } },
      save: {},
      ...(kind === "raid" ? {} : { [kind]: true }),
    } as unknown as RaidRun,
  } as unknown as AttackMounts);
  return { events, goToYard, renderer, camera, notices, battleLayer };
};

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe.each(["trojan", "gift"] as const)("the %s's end", (kind) => {
  it.each([true, false])("sends the finish first, then falls apart in dust, then opens the yard once (held: %s)", async (defended) => {
    const t = endFight(kind, { defended });
    expect(t.events).toEqual(["finish"]);
    await pass(FALL_AT_MS + 60);
    expect(t.events).toEqual(["finish", "answer", "dust", "gone"]);
    expect(t.battleLayer.children).toHaveLength(1);
    expect(t.camera.centreOn).toHaveBeenLastCalledWith({ x: 1_000, y: 445 });
    expect(t.goToYard).not.toHaveBeenCalled();
    await pass(TRAP_ENDING_MS);
    await pass(20_000);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    expect(t.battleLayer.children).toHaveLength(0);
    expect(consumeRaidResult()).toMatchObject({ id: "r1", defended });
    expect(consumeRaidResult()).toBeNull();
  });

  it.each(["pointerdown", "keydown"])("a %s skips it, and the prop is gone", async (event) => {
    const t = endFight(kind);
    await pass(300);
    window.dispatchEvent(new Event(event));
    await pass(0);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    expect(t.events).not.toContain("dust");
    expect(t.renderer.setConcealed).toHaveBeenLastCalledWith(ID, true);
  });

  it("waits for a slow answer after the scene, and still offers the way back", async () => {
    const t = endFight(kind, { answerMs: 30_000 });
    await pass(TRAP_ENDING_MS + 100);
    expect(t.goToYard).not.toHaveBeenCalled();
    await pass(LEAVE_OFFER_MS);
    const offer = t.notices.show.mock.calls.find((call) => call[2]?.actionLabel === LEAVE_LABEL);
    offer![2].onAction();
    expect(t.goToYard).toHaveBeenCalledTimes(1);
    await pass(40_000);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("waits for raiders walking off, but not for ever", async () => {
    const t = endFight(kind, { walkOffMs: 60_000 });
    await pass(WALK_OFF_MAX_MS - 100);
    expect(t.camera.centreOn).not.toHaveBeenCalled();
    await pass(TRAP_ENDING_MS + 300);
    expect(t.events).toContain("dust");
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("plays nothing with less motion asked for, or in a hidden tab; one hidden meanwhile ends it", async () => {
    reduced = true;
    const still = endFight(kind);
    await pass(100);
    expect(still.events).toEqual(["finish", "gone", "answer", "yard"]);
    reduced = false;
    hidden = true;
    const away = endFight(kind);
    await pass(100);
    expect(away.events).toEqual(["finish", "gone", "answer", "yard"]);
    hidden = false;
    const left = endFight(kind);
    await pass(400);
    expect(left.goToYard).not.toHaveBeenCalled();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await pass(0);
    expect(left.goToYard).toHaveBeenCalledTimes(1);
  });

  it("anything going wrong in it still opens the yard", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = endFight(kind, { broken: true });
    await pass(200);
    expect(t.goToYard).toHaveBeenCalledTimes(1);
  });

  it("the screen gone meanwhile: nothing of it is left, and nobody is sent anywhere", async () => {
    const t = endFight(kind);
    await pass(FALL_AT_MS + 60);
    teardown?.();
    await pass(10_000);
    expect(t.battleLayer.children).toHaveLength(0);
    expect(t.goToYard).not.toHaveBeenCalled();
  });
});

it("a tribe's raid has no closing scene", async () => {
  const t = endFight("raid");
  await pass(100);
  expect(t.events).toEqual(["finish", "answer", "yard"]);
  expect(t.camera.centreOn).not.toHaveBeenCalled();
});
