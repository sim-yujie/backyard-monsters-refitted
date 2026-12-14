// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Container } from "pixi.js";
import type { GuideApi } from "@/api/guide";
import type { BaseLoadResponse } from "@/api/types";
import { Camera } from "@/game/Camera";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import { ATTACK_DROP_FILTERS, AttackInput } from "@/game/attack/AttackInput";
import { readYard } from "@/game/yard/yardModel";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackRoster, AttackTarget } from "@/game/attack/attackTarget";
import { bucketFor } from "@/game/attack/bucket";
import { guideBus } from "@/game/guide/guideBus";
import { LINES } from "@/game/guide/steps";
import { clearCanvasTargets, findTarget, TutTarget } from "@/game/guide/targets";
import { practiceBoxCorners } from "@/game/guide/practiceBox";
import { ArmyPanel } from "@/ui/attack/ArmyPanel";
import { DockTabs } from "@/ui/attack/DockTabs";
import { clearBand, clearOfBubble, frameShift, isPracticeAttack, practicePlugin, shiftInto } from "./practice";

/**
 * The camp as the server serves it (`server/src/game-data/tribes/v1/tutorial.ts`;
 * the server's `practiceCamp.test.ts` checks this copy equals it). Read as data:
 * importing the server module would pull its database layer into the web's type check.
 */
const tutorial = JSON.parse(
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../../test/fixtures/practice-camp.json"), "utf8"),
) as BaseLoadResponse & { baseid: string };

/**
 * The practice attack (issue #227, `docs/design/tutorial.md` §5.4): the army
 * panel locked to Fill all, the drop box as the only legal ground and Bob's
 * lines, on the practice camp only.
 */

const roster = {
  monsters: { C1: 15 },
  levels: { C1: 1 },
  champions: [],
  flingerLevel: 1,
  catapultLevel: 0,
  sources: [],
  siege: null,
} as unknown as AttackRoster;

const targetOf = (baseid: string, mapversion: number): AttackTarget => ({
  baseid,
  kind: "wild",
  name: "Practice camp",
  roster,
  mapversion,
});

const teardowns: (() => void)[] = [];

const mount = (target: AttackTarget = targetOf("1", 1), extra: Partial<AttackMounts> = {}) => {
  const session = new AttackSession({ target, seed: 1 });
  session.load({ ...tutorial, error: 0, attackid: 5 } as BaseLoadResponse);
  session.start();
  const bucket = bucketFor(session);
  const panel = new ArmyPanel(bucket).mount(document.body);
  const guide = document.createElement("div");
  document.body.append(guide);
  const api = {
    advance: vi.fn(async () => ({})),
    finish: vi.fn(),
    army: vi.fn(),
    skip: vi.fn(async () => ({})),
  };
  const mounts = {
    session,
    target,
    renderer: { yardToWorld: (x: number, y: number) => ({ x, y }) },
    camera: new Camera({ zoom: 1 }),
    canvas: document.createElement("canvas"),
    guide,
    battleLayer: new Container(),
    ...extra,
  } as unknown as AttackMounts;
  const teardown = practicePlugin(api as unknown as GuideApi)(mounts);
  if (teardown) teardowns.push(teardown);
  teardowns.push(() => panel.destroy());
  return { session, bucket, panel, guide, api, teardown };
};

const button = (panel: ArmyPanel, selector: string): HTMLButtonElement =>
  panel.element.querySelector<HTMLButtonElement>(selector)!;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (teardowns.length) teardowns.pop()?.();
  guideBus.clear();
  clearCanvasTargets();
  document.body.replaceChildren();
});

describe("the practice attack plugin", () => {
  it("mounts only on the practice camp from Map Room 1", () => {
    expect(isPracticeAttack({ target: targetOf("1", 1) })).toBe(true);
    expect(isPracticeAttack({ target: targetOf("2", 1) })).toBe(false);
    expect(isPracticeAttack({ target: targetOf("1", 2) })).toBe(false);
    const { teardown } = mount(targetOf("2", 1));
    expect(teardown).toBeUndefined();
    expect(ATTACK_DROP_FILTERS).toHaveLength(0);
  });

  it("moves the guide on to the attack, and leaves only Fill all live", () => {
    const { panel, api } = mount();
    expect(api.advance).toHaveBeenCalledWith("pick-camp");
    expect(button(panel, ".attack-army__fill-all").disabled).toBe(false);
    for (const stepper of panel.element.querySelectorAll<HTMLButtonElement>(".attack-army__row button")) {
      expect(stepper.disabled).toBe(true);
    }
    expect(panel.inputFor("C1")?.disabled).toBe(true);
  });

  it("after Fill all, every Pokey is in and nothing can change it", () => {
    const { panel, bucket } = mount();
    button(panel, ".attack-army__fill-all").click();
    expect(bucket.requestedCount("C1")).toBe(15);
    expect(button(panel, ".attack-army__fill-all").disabled).toBe(true);
    expect(button(panel, ".attack-army__clear").disabled).toBe(true);
  });

  it("allows a fling only inside the box, and draws the box as Bob's target", () => {
    const { guide, panel } = mount();
    expect(ATTACK_DROP_FILTERS).toHaveLength(1);
    expect(guide.querySelector(".guide-bob__text")?.textContent).toBe(`${LINES.attackBase} ${LINES.fillAll}`);
    button(panel, ".attack-army__fill-all").click();
    expect(guide.querySelector(".guide-bob__text")?.textContent).toBe(LINES.dropBox);
    expect(findTarget(TutTarget.PRACTICE_BOX)).not.toBeNull();
  });

  it("takes its bubble away when the attack ends: Bob's end line is a row of the end panel (end.ts)", () => {
    const { guide } = mount();
    expect(guide.querySelector<HTMLElement>(".guide-bob")!.hidden).toBe(false);
    guideBus.emit("attackEnded", { baseid: "1", destroyed: true });
    expect(guide.querySelector<HTMLElement>(".guide-bob")!.hidden).toBe(true);
  });

  it("on a phone with the army sheet closed, says Army where the hand points, then Fill all once it opens", () => {
    // tutorial-fix, 14 Dec 2026: Bob said "Tap Fill all" while his hand pointed at the Army tab.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.className = "attack-dock attack-dock--sheet";
    const dockTabs = new DockTabs({ dock: sheet, sheet: () => true, onChange: () => {} });
    const { button: tab } = dockTabs.add("army", { label: "Army" });
    sheet.append(dockTabs.element);
    vi.spyOn(tab, "getBoundingClientRect").mockReturnValue({ left: 0, top: 800, right: 190, bottom: 844, width: 190, height: 44 } as DOMRect);
    // The army panel folded into the closed sheet's Army tab, as the attack scene claims it (jsdom gives it no size).
    const { panel, guide } = mount(targetOf("1", 1), { dockTabs } as Partial<AttackMounts>);
    dockTabs.claim("army", panel.element);
    vi.advanceTimersByTime(400);
    expect(guide.querySelector(".guide-bob__text")?.textContent).toBe(`${LINES.attackBase} ${LINES.armyTab}`);
    expect(findTarget(TutTarget.FILL_ALL)?.element).toBe(tab);

    // The sheet opens: Fill all is in sight, and Bob says it.
    vi.spyOn(button(panel, ".attack-army__fill-all"), "getBoundingClientRect").mockReturnValue(
      { left: 20, top: 600, right: 200, bottom: 650, width: 180, height: 50 } as DOMRect,
    );
    vi.advanceTimersByTime(400);
    expect(guide.querySelector(".guide-bob__text")?.textContent).toBe(`${LINES.attackBase} ${LINES.fillAll}`);
  });

  it("the drop input refuses outside the box with Bob's words, and judges the box by the yard's rule", () => {
    const { session, bucket, panel } = mount();
    button(panel, ".attack-army__fill-all").click();
    const input = new AttackInput({
      canvas: document.createElement("canvas"),
      camera: new Camera({ zoom: 1 }),
      renderer: { worldToYard: (x, y) => ({ x, y }) },
      yard: readYard(tutorial),
      session,
      bucket,
      onPreview: () => {},
    });
    expect(input.judge({ x: -400, y: 300 })).toMatchObject({ legal: false, reason: LINES.outsideBox });
    expect(input.judge({ x: 360, y: 0 }).legal).toBe(true);
  });

  it("tears down: the filter goes and the panel unlocks", () => {
    const { panel, teardown } = mount();
    teardown!();
    expect(ATTACK_DROP_FILTERS).toHaveLength(0);
    expect(panel.inputFor("C1")?.disabled).toBe(false);
  });
  it("on an upright phone, closes the sheet for the drop and pans the box into sight", () => {
    // tutorial-mobile, 13 Dec 2026: at 412 x 915 the camera opened with the box past the right
    // edge, and the drop step blocks everything but the box, so it could not be panned to.
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const rect = (left: number, top: number, right: number, bottom: number) =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(rect(0, 0, 412, 915));
    const strip = document.body.appendChild(document.createElement("div"));
    strip.className = "attack-strip";
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(rect(0, 0, 412, 125));
    const hudSlot = strip.appendChild(document.createElement("div"));
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.className = "attack-dock attack-dock--sheet";
    const dock = sheet.appendChild(document.createElement("div"));
    // Open over the bottom half; the closed sheet is its tab row.
    vi.spyOn(sheet, "getBoundingClientRect").mockImplementation(() =>
      dockTabs.isOpen() ? rect(0, 520, 412, 915) : rect(0, 840, 412, 915),
    );
    const dockTabs = new DockTabs({ dock: sheet, sheet: () => true, onChange: () => {} });
    dockTabs.add("army", { label: "Army" });
    dockTabs.show("army");
    const camera = new Camera({ zoom: 1 });
    camera.resize(412, 915);
    const left = Math.min(...practiceBoxCorners().map((corner) => corner.x));
    camera.setPosition(left - 420, 0);
    const { panel } = mount(targetOf("1", 1), { canvas, camera, dock, dockTabs, hudSlot } as Partial<AttackMounts>);
    expect(findTarget(TutTarget.PRACTICE_BOX)!.rect.left).toBeGreaterThan(412);

    button(panel, ".attack-army__fill-all").click();
    vi.advanceTimersToNextFrame();

    expect(dockTabs.isOpen()).toBe(false);
    const box = findTarget(TutTarget.PRACTICE_BOX)!.rect;
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(412);
    expect(box.top).toBeGreaterThanOrEqual(125);
    expect(box.top + box.height).toBeLessThanOrEqual(840);
  });

  it("keeps the drop box out from under Bob's bubble: the biggest part of the clear band it leaves", () => {
    const band = { left: 0, top: 60, right: 560, bottom: 390 };
    // A phone on its side, the bubble across the top of the band: below it is left.
    expect(clearOfBubble(band, { left: 100, top: 70, right: 540, bottom: 240 })).toEqual({ left: 0, top: 240, right: 560, bottom: 390 });
    // An upright phone, the bubble at the top: below it.
    expect(clearOfBubble({ left: 0, top: 125, right: 390, bottom: 780 }, { left: 8, top: 72, right: 382, bottom: 195 })).toEqual({
      left: 0,
      top: 195,
      right: 390,
      bottom: 780,
    });
    // No bubble, or one elsewhere: the whole band.
    expect(clearOfBubble(band, null)).toEqual(band);
    expect(clearOfBubble(band, { left: 600, top: 0, right: 800, bottom: 50 })).toEqual(band);
  });

  it("frames the camp and the box: the camp as central as it can be with the box wholly in the room", () => {
    const area = { left: 0, top: 75, right: 488, bottom: 239 };
    // Too big for the room (a phone on its side): the box goes to the room's east side, the camp west of it.
    const scene = { left: 274, top: 120, width: 580, height: 291 };
    const box = { left: 638, top: 303, width: 216, height: 108 };
    const shift = frameShift(scene, box, area, 12)!;
    expect(box.left + shift.x + box.width).toBeCloseTo(488 - 12);
    expect(box.top + shift.y).toBeGreaterThanOrEqual(75 + 12);
    expect(box.top + shift.y + box.height).toBeLessThanOrEqual(239 - 12);
    // Room for both: the scene is centred.
    const roomy = { left: 0, top: 0, right: 1000, bottom: 800 };
    const centred = frameShift({ left: 100, top: 100, width: 300, height: 200 }, { left: 300, top: 200, width: 100, height: 50 }, roomy)!;
    expect(centred).toEqual({ x: 500 - 250, y: 400 - 200 });
    // Already framed: nothing to do.
    expect(frameShift({ left: 350, top: 300, width: 300, height: 200 }, { left: 550, top: 400, width: 100, height: 50 }, roomy)).toBeNull();
  });

  it("finds the clear part of the screen around the strip and the dock", () => {
    const screen = { left: 0, top: 0, right: 844, bottom: 390 };
    // A side column on a phone on its side.
    expect(clearBand(screen, { left: 0, top: 0, right: 844, bottom: 60 }, { left: 560, top: 60, right: 844, bottom: 390 })).toEqual({
      left: 0,
      top: 60,
      right: 560,
      bottom: 390,
    });
    // A hidden dock covers nothing.
    expect(clearBand(screen, null, { left: 0, top: 0, right: 0, bottom: 0 })).toEqual(screen);
    expect(shiftInto({ left: 10, top: 10, width: 20, height: 20 }, screen)).toBeNull();
    expect(shiftInto({ left: 900, top: 100, width: 100, height: 50 }, screen)).toEqual({ x: 422 - 950, y: 195 - 125 });
  });
});
