import { loadPit, pitOf, type PitView } from "@/api/inferno";
import "@/ui/styles/kit-modes.css";
import "@/ui/styles/kit-notices.css";
import { PitSprite } from "@/game/inferno/PitSprite";
import { openPit } from "@/game/inferno/pitEntry";
import { PIT_OPEN_NOTICE, PIT_TITLE, pitCentreFor, pitSealedNote } from "@/game/inferno/pitText";
import { takePitWanted } from "@/game/inferno/tribeReturn";
import { TapClickGuard } from "@/game/TapClickGuard";
import { Popup } from "@/ui/Popup";
import { YardView } from "../YardRenderer";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * The Cinder Pit on the player's own Inferno yard (beta 12,
 * `game/inferno/pitText.ts`): drawn north of the plot (sealed or open, as
 * the load's `pit` says), and a tap on it: the pit's window once it is open,
 * else Moloch's note on how to open it. Back from a floor's attack the
 * window opens again by itself (`backToPit`).
 */

/** Pointer travel, CSS px, above which a press is a drag (`YardInput`'s `DRAG_SLOP`). */
const DRAG_SLOP = 6;

/** Whether this browser has been shown the open pit once (`bymr.pitShown`). */
const pitShown = (): boolean => {
  try {
    return globalThis.localStorage?.getItem("bymr.pitShown") === "1";
  } catch {
    return true;
  }
};

const markPitShown = (): void => {
  try {
    globalThis.localStorage?.setItem("bymr.pitShown", "1");
  } catch {
    // Storage blocked: it is shown again next time.
  }
};

const popupOpen = (): boolean => document.querySelector(".popup-backdrop") !== null;

/** The sealed pit's note: Moloch's line and OK. */
const pitNote = (host: HTMLElement, text: string): Popup => {
  const popup = new Popup({ title: PIT_TITLE, className: "inferno-popup kit win-inferno inferno-popup--note pit-note" });
  const line = document.createElement("p");
  line.className = "pit-note__line";
  line.textContent = text;
  const actions = document.createElement("div");
  actions.className = "inferno-popup__actions kit-foot";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn btn--primary";
  ok.textContent = "OK";
  ok.addEventListener("click", () => popup.close());
  actions.append(ok);
  popup.setContent(line, actions);
  return popup.mount(host);
};

export const pitYardPlugin: YardPlugin = (mounts) => {
  const { store, renderer, camera, canvas, scene, overlay, notices } = mounts;
  if (store.kind !== "inferno") return;
  let pit: PitView | null = pitOf(store.save);
  if (!pit) return;

  const sprite = new PitSprite(pit.open);
  const shown = renderer.shown;
  if (shown) sprite.place(shown.bounds);
  sprite.view.onRender = () => {
    const yard = renderer.shown;
    if (yard) sprite.place(yard.bounds);
  };
  renderer.standAmongBuildings(sprite.view);

  const notice = (message: string): void => notices.show("pit", message, { level: "info", timeoutMs: 6_000 });
  const showWindow = (): void => {
    void openPit({ modal: overlay.modal, own: () => store.save, notice, openAttack: (target) => scene.openAttack(target) });
  };
  const tap = async (): Promise<void> => {
    if (popupOpen()) return;
    // The latest word: the raid may have opened it since the yard loaded.
    try {
      pit = (await loadPit()).pit;
      sprite.setOpen(pit.open);
    } catch {
      // The load's word stands.
    }
    if (!pit) return;
    if (pit.open) showWindow();
    else pitNote(overlay.modal, pitSealedNote(pit));
  };

  let pressX = 0;
  let pressY = 0;
  let pressed = false;
  const tapClick = new TapClickGuard(canvas);
  const onDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pressed = true;
    tapClick.press();
    pressX = event.clientX;
    pressY = event.clientY;
  };
  const onUp = (event: PointerEvent): void => {
    if (!pressed) return;
    pressed = false;
    if (Math.hypot(event.clientX - pressX, event.clientY - pressY) > DRAG_SLOP) return;
    if (scene.plannerOpen() || scene.carrying() || renderer.view !== YardView.ISO) return;
    const rect = canvas.getBoundingClientRect();
    const world = camera.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (!sprite.contains(world.x, world.y)) return;
    tapClick.opened(event);
    void tap();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  tapClick.attach();

  // Back from a floor's attack: the window again.
  if (takePitWanted() && pit.open) showWindow();
  // The first time the yard opens with the pit open: the camera on it, and how to go in.
  else if (pit.open && !pitShown()) {
    markPitShown();
    const yard = renderer.shown;
    if (yard) {
      const centre = pitCentreFor(yard.bounds.yardWidth, yard.bounds.yardHeight);
      // Most of the way to the pit, so it sits clear of the top bar with the yard's top below it.
      scene.centreOn(centre.x * 0.85, centre.y * 0.85);
    }
    notice(PIT_OPEN_NOTICE);
  }

  if (import.meta.env.DEV) {
    (globalThis as Record<string, unknown>)["__pitPreview"] = {
      tap: () => tap(),
      focus: (towardsYard = 0) => {
        const yard = renderer.shown;
        if (!yard) return;
        const centre = pitCentreFor(yard.bounds.yardWidth, yard.bounds.yardHeight);
        // `towardsYard` 0-1: from the pit's middle towards the plot's, to frame both.
        scene.centreOn(centre.x * (1 - towardsYard), centre.y * (1 - towardsYard));
      },
      open: (open: boolean) => sprite.setOpen(open),
      // For the art's mock-ups: the yard round the spot with no pit drawn.
      hide: (hidden: boolean) => {
        sprite.view.visible = !hidden;
      },
    };
  }

  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
    tapClick.detach();
    renderer.leaveBuildings(sprite.view);
    sprite.destroy();
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__pitPreview"];
  };
};

YARD_PLUGINS.push(pitYardPlugin);
