import { Assets, Container, Sprite, Text, type Texture } from "pixi.js";
import { classicLook } from "@/game/classicLook";
import { depthKey, yardToWorld, type YardBounds } from "@/game/yard/YardGrid";
import { artUrl } from "../../artUrl";
import { PIT_ART_TOP, PIT_SIZE, pitCentreFor } from "./pitText";

/**
 * Moloch's Pit on the Inferno yard (beta 12), north of the plot, in the
 * Cinder Rift look (owner's pick, desk pit-pick2, 13 Dec 2026): a volcanic
 * fault Moloch fused shut under a bone brand; open, the crust has fallen into
 * a ledge going down. Painted by Codex sol in round 1 (Modern and Classic),
 * sized and placed as the round 2 mock-ups the owner picked from
 * (`.pit-shots/r3/tools/make_pit_art.py` makes the files).
 *
 * Each picture is `@2x` (2 px per yard-world unit at full size; Pixi reads the
 * `@2x` and halves it, and the sprite's scale is `PIT_SIZE`) and holds the
 * rift over its own soft shadow; `x`, `y` is the pit's middle in the picture.
 * Like the cave it is no building of the save, so it stands among the
 * buildings as a guest (`YardRenderer.standAmongBuildings`).
 */
export interface PitPicture {
  readonly file: string;
  /** The pit's middle on the ground, in picture px. */
  readonly x: number;
  readonly y: number;
}

/** Where the pictures are served from (`paint` asks for them through `artUrl`). */
export const PIT_ART_ROOT = "/assets/inferno/pit/"; // art path, not fetched

/** The pictures, by look and state. */
export const PIT_PICTURES: Readonly<Record<"modern" | "classic", Readonly<Record<"sealed" | "open", PitPicture>>>> = {
  modern: {
    sealed: { file: "modern-sealed@2x.webp", x: 518, y: 464 },
    open: { file: "modern-open@2x.webp", x: 518, y: 464 },
  },
  classic: {
    sealed: { file: "classic-sealed@2x.webp", x: 518, y: 454 },
    open: { file: "classic-open@2x.webp", x: 518, y: 453 },
  },
};

/** The pit's picture for this page's look and the pit's state. */
export const pitPicture = (open: boolean, classic: boolean = classicLook()): PitPicture =>
  PIT_PICTURES[classic ? "classic" : "modern"][open ? "open" : "sealed"];

/** The pictures' px per world unit at full size. */
const ART_SCALE = 2;

export class PitSprite {
  readonly view = new Container();
  private readonly art = new Sprite();
  /** Its name over it, so it reads as a place to tap (astra r1). */
  private readonly label = new Text({
    text: "",
    // The yard's own label face (`YardJobBars`); sharp when zoomed in.
    style: { fontFamily: "Titan One, sans-serif", fontSize: 22, fill: 0xffe2b8, stroke: { color: 0x2a0f08, width: 5 } },
    resolution: 2,
  });
  private bounds: YardBounds | null = null;
  private open = false;
  private destroyed = false;

  constructor(open: boolean) {
    this.view.eventMode = "none";
    this.label.anchor.set(0.5, 1);
    this.label.position.set(0, -PIT_ART_TOP);
    this.art.scale.set(PIT_SIZE);
    this.art.visible = false;
    this.view.addChild(this.art, this.label);
    this.setOpen(open);
  }

  /** Puts the pit on the grass: its spot in this yard's world. */
  place(bounds: YardBounds): void {
    if (bounds === this.bounds) return;
    this.bounds = bounds;
    const spot = pitCentreFor(bounds.yardWidth, bounds.yardHeight);
    const centre = yardToWorld(bounds, spot.x, spot.y);
    this.view.position.set(centre.x, centre.y);
    // Far behind every building, as the cave.
    this.view.zIndex = depthKey(centre.x, centre.y, 0) * 8;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.label.text = open ? "Moloch's Pit" : "Moloch's Pit · sealed";
    void this.paint(open);
  }

  /** Whether a world point is on the pit's picture. */
  contains(worldX: number, worldY: number): boolean {
    const x = (worldX - this.view.x) / PIT_SIZE;
    const y = (worldY - this.view.y) / PIT_SIZE;
    // The rift's rim, an ellipse a little generous for fingers, and its spikes above.
    return (x * x) / (235 * 235) + ((y + 20) * (y + 20)) / (135 * 135) <= 1;
  }

  destroy(): void {
    this.destroyed = true;
    this.view.destroy({ children: true });
  }

  private async paint(open: boolean): Promise<void> {
    const picture = pitPicture(open);
    let texture: Texture;
    try {
      texture = await Assets.load<Texture>(artUrl(`/assets/inferno/pit/${picture.file}`));
    } catch (error) {
      console.error("Moloch's Pit's art did not load:", picture.file, error);
      return;
    }
    // A later state or a teardown got here first.
    if (this.destroyed || open !== this.open) return;
    this.art.texture = texture;
    this.art.position.set((-picture.x / ART_SCALE) * PIT_SIZE, (-picture.y / ART_SCALE) * PIT_SIZE);
    this.art.visible = true;
  }
}
