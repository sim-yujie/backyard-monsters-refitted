import { frostChainOf } from "@/game/raid/frostChain";
import { FrozenRift, RIFT_SPOT, RIFT_TAP, riftTake } from "@/game/wasteland/FrozenRift";
import { handToRoom } from "@/game/wasteland/roomEntry";
import { riftGone, riftLeaves } from "@/game/wasteland/riftLeaving";
import { takeWastelandReturn, wastelandReturnEntry } from "@/game/wasteland/wastelandAttack";
import { yardToWorld } from "@/game/yard/YardGrid";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";
import { playRiftLeaving, type RiftLeaving } from "./riftLeaving";
import "@/ui/styles/frozen-rift.css";

/**
 * Own-yard plugin for the Frostmaw portal, the Frozen Rift (Frostmaw's
 * Christmas event): while the load says the rift is open (`frostchain.rift`:
 * step 5 landed in the run on now, won or lost), the painted portal stands far
 * out on the grass north of the plot (`game/wasteland/FrozenRift.ts`
 * `RIFT_SPOT`, behind where the Trojan Horse waits) with a small "Frozen
 * Wasteland" badge over it. A tap on either opens the Frozen
 * Wasteland's map room (`app/scenes/WastelandScene.ts`). It goes with the
 * event: the load stops saying so. The everyday Wasteland's portal
 * (`frostchain.everyday`) goes under the snow once it is cleared
 * (`riftLeaving.ts`).
 */

/** Pointer travel in CSS px above which a press is a drag, not a tap (as `YardInput`). */
const DRAG_SLOP = 6;

export const frozenRiftPlugin: YardPlugin = (mounts) => {
  const { store, renderer, camera, canvas, overlay } = mounts;
  if (store.kind !== "main") return;
  const state = frostChainOf(store.save);
  if (state?.rift !== true || riftGone(state, store.save.baseid)) return;

  const rift = new FrozenRift(riftTake());
  renderer.standAmongBuildings(rift.view);

  // The badge: a real button over the rift, so a keyboard and a screen reader reach it too.
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "frozen-rift-badge";
  badge.textContent = "❄ Frozen Wasteland";
  badge.setAttribute("aria-label", "Frozen Rift: open the Frozen Wasteland");
  // First in the overlay, so the HUD and windows stack over it.
  overlay.content.prepend(badge);

  // Round 3 (owner, 9 Dec 2026: "a proper map room rather than a panel"): the portal opens the Wasteland's own
  // full-screen scene (`app/scenes/WastelandScene.ts`), handed the yard's load for the attack's army.
  // It always opens the player's OWN map (owner, 16 Dec 2026: never a friend's).
  const open = (): void => {
    handToRoom({ save: store.save, notice: null, owner: null });
    mounts.scene.openWasteland();
  };
  badge.addEventListener("click", () => open());
  // Home from a Wasteland attack, a help on a friend's yard too: the own map again, with the landing's word.
  const back = takeWastelandReturn();
  if (back) {
    handToRoom(wastelandReturnEntry(store.save, back));
    mounts.scene.openWasteland();
  }

  /** The rift's world point, or null before the yard is drawn. */
  const world = () => {
    const bounds = renderer.shown?.bounds;
    if (!bounds) return null;
    return { bounds, at: yardToWorld(bounds, RIFT_SPOT.x, RIFT_SPOT.y) };
  };

  // The everyday portal's end: by this load, or once Krampus is claimed on this visit (`riftLeaving.ts`).
  // From its first look on, the portal no longer opens.
  let leaving: RiftLeaving | null = null;
  let gone = false;
  const leave = (): void => {
    if (leaving) return;
    badge.remove();
    leaving = playRiftLeaving(mounts, rift, () => {
      gone = true;
      renderer.leaveBuildings(rift.view);
    });
  };

  // A tap on the portal itself (it stands outside the plot; only a player's decoration out there could compete).
  let press: { x: number; y: number } | null = null;
  const down = (event: PointerEvent): void => {
    press = { x: event.clientX, y: event.clientY };
  };
  const up = (event: PointerEvent): void => {
    const from = press;
    press = null;
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_SLOP) return;
    const placed = world();
    if (!placed || leaving) return;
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
    if (!leaving && riftLeaves(state, store.save.baseid)) leave();
    if (gone) return;
    const placed = world();
    if (placed) {
      rift.place(placed.bounds);
      rift.pose((now - started) / 1000);
      const box = canvas.getBoundingClientRect();
      // The badge just over the picture's top (the tallest take stands 227 px over the spot).
      const screen = camera.worldToScreen({ x: placed.at.x, y: placed.at.y - 236 });
      badge.style.transform = `translate(${Math.round(box.left + screen.x)}px, ${Math.round(box.top + screen.y)}px) translate(-50%, -100%)`;
      const inView = screen.x > -40 && screen.y > -40 && screen.x < box.width + 40 && screen.y < box.height + 40;
      badge.hidden = !inView;
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  if (import.meta.env.DEV) {
    // For the clips: the camera on the portal (a little north of its foot, so the whole picture shows), and the map opened.
    (globalThis as Record<string, unknown>)["__frozenRift"] = {
      focus: () => mounts.scene.centreOn(RIFT_SPOT.x - 70, RIFT_SPOT.y - 70),
      open: () => open(),
      // Seconds into the portal's end, null before it plays.
      leaving: () => leaving?.since() ?? null,
    };
  }

  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointerup", up);
    badge.remove();
    leaving?.stop();
    renderer.leaveBuildings(rift.view);
    rift.destroy();
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__frozenRift"];
  };
};

YARD_PLUGINS.push(frozenRiftPlugin);
