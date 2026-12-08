import { frostChainOf } from "@/game/raid/frostChain";
import { FrozenRift, RIFT_TAP, riftSpot } from "@/game/wasteland/FrozenRift";
import { openWasteland, openWastelandScreen, wastelandLook } from "@/game/wasteland/wastelandEntry";
import { takeWastelandReturn, wastelandAttacker, wastelandLandedWords } from "@/game/wasteland/wastelandAttack";
import { yardToWorld } from "@/game/yard/YardGrid";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for the Frozen Rift (Frostmaw's Christmas event): while the
 * load says the rift is open (`frostchain.rift`: step 5 landed in the run on
 * now, won or lost), it stands just outside the plot's north-west border with a
 * small "Frozen Rift" badge over it. A tap on either opens the Frozen
 * Wasteland's map (`game/wasteland/wastelandEntry.ts`). It goes with the
 * event: the load stops saying so.
 */

/** Pointer travel in CSS px above which a press is a drag, not a tap (as `YardInput`). */
const DRAG_SLOP = 6;

export const frozenRiftPlugin: YardPlugin = (mounts) => {
  const { store, renderer, camera, canvas, overlay, notices } = mounts;
  if (store.kind !== "main") return;
  if (frostChainOf(store.save)?.rift !== true) return;

  const look = wastelandLook();
  const rift = new FrozenRift(look);
  renderer.standAmongBuildings(rift.view);

  // The badge: a real button over the rift, so a keyboard and a screen reader reach it too.
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = `frozen-rift-badge frozen-rift-badge--${look}`;
  badge.textContent = look === "d" ? "❄ Wasteland" : "❄ Frozen Rift";
  badge.setAttribute("aria-label", "Frozen Rift: open the Frozen Wasteland");
  // First in the overlay, so the HUD and windows stack over it.
  overlay.content.prepend(badge);

  const notice = (message: string): void => notices.show("wasteland", message);
  // The real attack (wasteland-fights, `game/wasteland/wastelandAttack.ts`).
  const attack = wastelandAttacker({
    save: () => store.save,
    notice,
    openAttack: (target) => mounts.scene.openAttack(target),
    closeMap: () => openWastelandScreen()?.close(),
  });
  const open = (): void => {
    if (openWastelandScreen()) return;
    openWasteland({ modal: overlay.modal, notice, attack }, look);
  };
  badge.addEventListener("click", open);
  // Home from a Wasteland attack: its map again, with the landing's word.
  const back = takeWastelandReturn();
  if (back) {
    open();
    if (back.landed) notice(wastelandLandedWords(back.landed));
  }

  /** The rift's world point, or null before the yard is drawn. */
  const world = () => {
    const bounds = renderer.shown?.bounds;
    if (!bounds) return null;
    const spot = riftSpot(bounds.yardWidth, bounds.yardHeight);
    return { bounds, at: yardToWorld(bounds, spot.x, spot.y) };
  };

  // A tap on the rift itself (it stands outside the plot, so no building competes).
  let press: { x: number; y: number } | null = null;
  const down = (event: PointerEvent): void => {
    press = { x: event.clientX, y: event.clientY };
  };
  const up = (event: PointerEvent): void => {
    const from = press;
    press = null;
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_SLOP) return;
    const placed = world();
    if (!placed) return;
    const box = canvas.getBoundingClientRect();
    const point = camera.screenToWorld({ x: event.clientX - box.left, y: event.clientY - box.top });
    const dx = point.x - placed.at.x;
    const dy = point.y - placed.at.y;
    if (dx >= RIFT_TAP.left && dx <= RIFT_TAP.right && dy >= RIFT_TAP.top && dy <= RIFT_TAP.bottom) open();
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", up);

  let frame = 0;
  const started = performance.now();
  const step = (now: number): void => {
    const placed = world();
    if (placed) {
      rift.place(placed.bounds);
      rift.pose((now - started) / 1000);
      const box = canvas.getBoundingClientRect();
      const screen = camera.worldToScreen({ x: placed.at.x, y: placed.at.y - (look === "b" || look === "d" ? 130 : 60) });
      badge.style.transform = `translate(${Math.round(box.left + screen.x)}px, ${Math.round(box.top + screen.y)}px) translate(-50%, -100%)`;
      const inView = screen.x > -40 && screen.y > -40 && screen.x < box.width + 40 && screen.y < box.height + 40;
      badge.hidden = !inView;
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  if (import.meta.env.DEV) {
    // For the clips: the camera on the rift, and the map opened.
    (globalThis as Record<string, unknown>)["__frozenRift"] = {
      focus: () => {
        const placed = world();
        if (!placed) return;
        const spot = riftSpot(placed.bounds.yardWidth, placed.bounds.yardHeight);
        mounts.scene.centreOn(spot.x + 40, spot.y);
      },
      open,
    };
  }

  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointerup", up);
    badge.remove();
    renderer.leaveBuildings(rift.view);
    rift.destroy();
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__frozenRift"];
  };
};

YARD_PLUGINS.push(frozenRiftPlugin);
