import type { Camera } from "@/game/Camera";
import { TapClickGuard } from "@/game/TapClickGuard";
import type { YardBuilding, YardMushroom } from "./yardModel";
import { pointerHovers } from "./towerRangeHover";

/**
 * Pointer and keyboard input for the yard, on top of what Camera already does.
 *
 * Camera owns drag, wheel and pinch; this adds the parts that are about
 * buildings rather than about the view. It is deliberately the same shape as
 * `maproom/MapInput.ts`, including the click test: a drag that ends over a
 * building still fires a `click`, so a press counts as a selection only if the
 * pointer barely moved.
 *
 * Hover runs the picker on every move. That is a walk over the draw list, but
 * it stops at the first hit and rejects on a cheap box test first, so a full
 * yard costs a few microseconds — far less than the event itself.
 */

/** Pointer travel, in CSS pixels, above which a press counts as a drag. */
const DRAG_SLOP = 6;

export interface YardInputOptions {
  camera: Camera;
  canvas: HTMLCanvasElement;
  /** The building at a world point, or null. */
  pick: (worldX: number, worldY: number) => YardBuilding | null;
  /**
   * The building under the pointer, or null. `mouse` is true only for a real
   * mouse: a finger or pen has no hover, so it never shows a tower's range.
   */
  onHover: (building: YardBuilding | null, mouse: boolean) => void;
  onSelect: (building: YardBuilding | null) => void;
  /**
   * The mushroom at a world point, or null. With {@link onMushroom}, a click
   * on a mushroom (and on no building) goes there instead of `onSelect`. Left
   * out where mushrooms cannot be picked: somebody else's yard.
   */
  pickMushroom?: (worldX: number, worldY: number) => YardMushroom | null;
  onMushroom?: (mushroom: YardMushroom) => void;
  /**
   * Whether a find under the pointer wins over the building there: true for
   * the Thanksgiving turkeys, which stand in front of the buildings (never on
   * ground a building's art covers) and are what the player is aiming at, and
   * for the Christmas presents, which a building can stand in front of.
   */
  findsOnTop?: () => boolean;
  /** Keyboard `+` and `-`; the argument is +1 or -1. */
  onZoomStep: (direction: number) => void;
  /** Keyboard `0`. */
  onZoomReset: () => void;
  /** Escape. */
  onCancel: () => void;
}

export class YardInput {
  private readonly options: YardInputOptions;
  private pressX = 0;
  private pressY = 0;
  private pressed = false;
  /** A tap that opens a building's panel or a mushroom must not click the panel too. */
  private readonly tapClick: TapClickGuard;

  constructor(options: YardInputOptions) {
    this.options = options;
    this.tapClick = new TapClickGuard(options.canvas);
  }

  attach(): void {
    const canvas = this.options.canvas;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    this.tapClick.attach();
    window.addEventListener("keydown", this.onKeyDown);
  }

  detach(): void {
    const canvas = this.options.canvas;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.tapClick.detach();
    window.removeEventListener("keydown", this.onKeyDown);
  }

  /** The building under a pointer event, or null. */
  buildingAt(event: { clientX: number; clientY: number }): YardBuilding | null {
    const world = this.worldAt(event);
    return this.options.pick(world.x, world.y);
  }

  private worldAt(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.options.canvas.getBoundingClientRect();
    return this.options.camera.screenToWorld({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.pressed = true;
    this.tapClick.press();
    this.pressX = event.clientX;
    this.pressY = event.clientY;
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.pressed) return;
    this.pressed = false;

    const travelled = Math.hypot(event.clientX - this.pressX, event.clientY - this.pressY);
    if (travelled > DRAG_SLOP) return;

    // A click on bare ground clears the selection, which is how the panel is
    // dismissed without reaching for its close button. A mushroom counts only
    // where no building is: buildings are drawn over it. A turkey or a
    // Christmas present counts first (`findsOnTop`).
    const building = this.buildingAt(event);
    const { pickMushroom, onMushroom, findsOnTop } = this.options;
    if ((!building || findsOnTop?.()) && pickMushroom && onMushroom) {
      const world = this.worldAt(event);
      const mushroom = pickMushroom(world.x, world.y);
      if (mushroom) {
        this.tapClick.opened(event);
        onMushroom(mushroom);
        return;
      }
    }
    if (building) this.tapClick.opened(event);
    this.options.onSelect(building);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    this.options.onHover(this.buildingAt(event), pointerHovers(event.pointerType));
  };

  private readonly onPointerLeave = (): void => {
    this.pressed = false;
    this.options.onHover(null, false);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTextEntry(event.target)) return;

    switch (event.key) {
      case "+":
      case "=":
        event.preventDefault();
        this.options.onZoomStep(1);
        break;
      case "-":
      case "_":
        event.preventDefault();
        this.options.onZoomStep(-1);
        break;
      case "0":
        event.preventDefault();
        this.options.onZoomReset();
        break;
      case "Escape":
        this.options.onCancel();
        break;
      default:
        break;
    }
  };
}

const isTextEntry = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable
  );
};
