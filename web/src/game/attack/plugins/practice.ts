import { Graphics } from "pixi.js";
import { guideApi, type GuideApi } from "@/api/guide";
import { guideSkippable } from "@/game/guide/guideSkip";
import { ATTACK_PLUGINS, type AttackMounts, type AttackPlugin } from "@/game/attack/attackPlugins";
import { ATTACK_DROP_FILTERS, type DropTool } from "@/game/attack/AttackInput";
import { bucketFor } from "@/game/attack/bucket";
import { guideBus } from "@/game/guide/guideBus";
import {
  inPracticeBox,
  isPracticeCamp,
  PRACTICE_CAMP_BASEID,
  practiceBoxCorners,
} from "@/game/guide/practiceBox";
import { CUES, dotsFor, LINES } from "@/game/guide/steps";
import { registerCanvasTarget, TutTarget, type TargetRect } from "@/game/guide/targets";
import type { Point } from "@/game/yard/YardGrid";
import { armyPanelFor } from "@/ui/attack/ArmyPanel";
import { GuideOverlay, type GuideStep } from "@/ui/guide/GuideOverlay";
import "@/ui/styles/guide-start.css";

/**
 * Attack-scene plugin for the guided start's practice attack (issue #227,
 * `docs/design/tutorial.md` §2.3 step 15, §5.4). Mounts only on the practice
 * camp, Map Room 1 tribe base `"1"`, which exists only while the player's
 * guide is at the attack.
 *
 * Idiot-proofing, as the owner decided (decision 4): the army panel is locked
 * but for Fill all, so every Pokey goes; then Fill all locks too. The only
 * legal drop is inside a glowing box east of the tower (`practiceBox.ts`),
 * where 15 level 1 Pokeys always win (`practiceCamp.test.ts`). Speed and
 * Retreat stay; a retreat or a loss leads to the free retry on the map.
 * Bob talks through it on the attack's guide layer.
 *
 * The plugin decides nothing the server checks: the attack load and save are
 * the ordinary Map Room 1 tribe ones, and the server replays the battle.
 */

/** Seconds between Bob's battle lines. */
const BATTLE_LINE_SECONDS = 6;
/** The box's colour: Bob's green, as the camp's glow on the map. */
const BOX_COLOUR = 0xb6f36a;

/** Whether this attack is the practice attack. */
export const isPracticeAttack = (mounts: Pick<AttackMounts, "target" | "practice" | "watch">): boolean =>
  isPracticeCamp(mounts.target) &&
  !mounts.practice &&
  !mounts.watch;

/** The refusal a fling outside the box gets; null for anything else. */
export const practiceDropFilter = (point: Point, tool: DropTool): string | null =>
  tool.kind === "fling" && !inPracticeBox(point) ? LINES.outsideBox : null;

/** A screen rectangle by its edges. */
export interface Band {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The part of the canvas no chrome covers: below the HUD strip, above a
 * bottom sheet, left of a side dock. A dock or strip with no size (closed,
 * hidden) covers nothing.
 */
export const clearBand = (canvas: Band, strip: Band | null, dock: Band | null): Band => {
  const { left } = canvas;
  let { top, right, bottom } = canvas;
  const sized = (box: Band | null): box is Band => box !== null && box.right > box.left && box.bottom > box.top;
  if (sized(strip) && strip.bottom < bottom) top = Math.max(top, strip.bottom);
  if (sized(dock)) {
    const middleX = (canvas.left + canvas.right) / 2;
    const middleY = (canvas.top + canvas.bottom) / 2;
    if (dock.top > middleY) bottom = Math.min(bottom, dock.top);
    else if (dock.left > middleX) right = Math.min(right, dock.left);
  }
  return { left, top, right, bottom };
};

/**
 * The screen shift that centres `rect` in `band`, or null when it already
 * lies wholly inside it.
 */
export const shiftInto = (rect: TargetRect, band: Band): Point | null => {
  const inside =
    rect.left >= band.left &&
    rect.top >= band.top &&
    rect.left + rect.width <= band.right &&
    rect.top + rect.height <= band.bottom;
  if (inside) return null;
  return {
    x: (band.left + band.right) / 2 - (rect.left + rect.width / 2),
    y: (band.top + band.bottom) / 2 - (rect.top + rect.height / 2),
  };
};

/** The plugin, with the guide's routes injectable for the tests. */
export const practicePlugin =
  (api: GuideApi = guideApi): AttackPlugin =>
  (mounts) => {
    if (!isPracticeAttack(mounts)) return;
    const { session, renderer, camera, canvas } = mounts;
    const bucket = bucketFor(session);
    const overlay = new GuideOverlay(mounts.guide);
    const off: (() => void)[] = [];

    // The map's Attack is the step's end (pick-camp to attack); refused when already there.
    api.advance("pick-camp").catch(() => {});

    /* ── The army panel ───────────────────────────────────────────── */

    const panel = (): ReturnType<typeof armyPanelFor> => armyPanelFor(bucket);
    const lockArmy = (): void => {
      const full = !bucket.ids().some((id) => bucket.max(id) > bucket.requestedCount(id));
      panel()?.lock({ steppers: true, clear: true, fillAll: full && !bucket.isEmpty() });
    };
    lockArmy();
    off.push(bucket.subscribe(() => lockArmy()));

    /* ── The drop box ─────────────────────────────────────────────── */

    ATTACK_DROP_FILTERS.push(practiceDropFilter);
    off.push(() => {
      const at = ATTACK_DROP_FILTERS.indexOf(practiceDropFilter);
      if (at >= 0) ATTACK_DROP_FILTERS.splice(at, 1);
    });

    const box = new Graphics();
    box.eventMode = "none";
    mounts.battleLayer.addChild(box);
    const corners = practiceBoxCorners().map((corner) => renderer.yardToWorld(corner.x, corner.y));
    const drawBox = (alpha: number): void => {
      box.clear();
      box.poly(corners.flatMap((corner) => [corner.x, corner.y]), true);
      box.fill({ color: BOX_COLOUR, alpha: 0.18 + alpha * 0.14 });
      box.poly(corners.flatMap((corner) => [corner.x, corner.y]), true);
      box.stroke({ width: 4, color: BOX_COLOUR, alpha: 0.65 + alpha * 0.35 });
    };
    let pulse: number | null = null;
    const animate = (time: number): void => {
      drawBox((Math.sin(time / 300) + 1) / 2);
      if (shownKey === "drop") revealBox();
      pulse = requestAnimationFrame(animate);
    };
    pulse = requestAnimationFrame(animate);
    off.push(() => {
      if (pulse !== null) cancelAnimationFrame(pulse);
      box.parent?.removeChild(box);
      box.destroy();
    });

    /** The box on screen, for Bob's hand and the spotlight's hole. */
    const boxRect = (): TargetRect | null => {
      if (!box.visible) return null;
      const bounds = canvas.getBoundingClientRect();
      const points = corners.map((corner) => camera.worldToScreen(corner));
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const left = Math.min(...xs) + bounds.left;
      const top = Math.min(...ys) + bounds.top;
      return { left, top, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    };
    off.push(registerCanvasTarget(TutTarget.PRACTICE_BOX, () => boxRect()));

    /**
     * Pans the box into the clear part of the screen (below the HUD strip,
     * above a phone's sheet, left of a side dock) when it is not all there.
     * The drop step blocks the screen but the box, so the player cannot pan
     * to it: on a phone the camera opened with the box past the right edge,
     * and nothing could be tapped (tutorial-mobile, 13 Dec 2026).
     */
    const revealBox = (): void => {
      const rect = boxRect();
      if (!rect) return;
      const clear = clearBand(
        canvas.getBoundingClientRect(),
        mounts.hudSlot?.closest(".attack-strip")?.getBoundingClientRect() ?? null,
        mounts.dock ? (mounts.dock.closest(".attack-dock") ?? mounts.dock).getBoundingClientRect() : null,
      );
      const shift = shiftInto(rect, clear);
      if (!shift) return;
      camera.settle();
      camera.panByScreen(shift.x, shift.y);
    };

    /* ── Bob ──────────────────────────────────────────────────────── */

    let shownKey: string | null = null;
    let ended: { destroyed: boolean } | null = null;
    let asking = false;
    const line = (text: string, extra: Partial<GuideStep> = {}): GuideStep => ({
      text,
      dots: dotsFor("attack"),
      // Skip only where the server still allows it (owner, 11 Dec 2026, `guideSkip.ts`).
      ...(guideSkippable() && { skip: { label: "Skip", onClick: () => askSkip() } }),
      ...extra,
    });
    const show = (key: string, step: GuideStep | null): void => {
      // For the tutorial walk in CI (web/e2e/tutorial): the step and what Bob shows now.
      mounts.guide.dataset["guideStep"] = "attack";
      mounts.guide.dataset["guideView"] = `practice:${key}`;
      if (key === shownKey || asking) return;
      shownKey = key;
      if (step) overlay.show(step);
      else overlay.hide();
    };

    const render = (): void => {
      const state = session.state();
      if (ended) {
        box.visible = false;
        show(
          `end:${ended.destroyed}`,
          line(ended.destroyed ? LINES.won : LINES.lostHere, {
            mood: ended.destroyed ? "happy" : "worried",
            target: TutTarget.ATTACK_HOME,
          }),
        );
        return;
      }
      if (state.acted) {
        box.visible = false;
        const index = Math.floor(state.elapsedSeconds / BATTLE_LINE_SECONDS) % LINES.battle.length;
        show(`battle:${index}`, line(LINES.battle[index]!, { block: false }));
        return;
      }
      if (bucket.isEmpty()) {
        show("fill", line(`${LINES.attackBase} ${LINES.fillAll}`, { cue: CUES.fillAll!, target: TutTarget.FILL_ALL }));
        return;
      }
      if (shownKey !== "drop") {
        // A phone's sheet (opened for Fill all) would hide half the yard: close it for the drop.
        const dock = mounts.dock?.closest(".attack-dock");
        if (dock?.classList.contains("attack-dock--sheet") && mounts.dockTabs?.isOpen()) mounts.dockTabs.setOpen(false);
      }
      show("drop", line(LINES.dropBox, { target: TutTarget.PRACTICE_BOX }));
    };

    const askSkip = (): void => {
      asking = true;
      shownKey = "skip-ask";
      overlay.show({
        text: LINES.skipAsk,
        mood: "worried",
        actions: [
          {
            label: "Keep going",
            onClick: () => {
              asking = false;
              shownKey = null;
              render();
            },
          },
          {
            label: "Skip",
            primary: true,
            onClick: () => {
              asking = false;
              api.skip().catch(() => {});
              teardown();
            },
          },
        ],
      });
    };

    off.push(session.subscribe(() => render()));
    off.push(bucket.subscribe(() => render()));
    off.push(
      guideBus.on("attackEnded", ({ baseid, destroyed }) => {
        if (baseid !== PRACTICE_CAMP_BASEID) return;
        ended = { destroyed };
        render();
      }),
    );
    render();

    let done = false;
    const teardown = (): void => {
      if (done) return;
      done = true;
      for (const one of off.reverse()) one();
      panel()?.lock(null);
      overlay.destroy();
    };
    return teardown;
  };

ATTACK_PLUGINS.push(practicePlugin());
