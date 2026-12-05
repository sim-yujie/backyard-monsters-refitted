import { artUrl } from "@/artUrl";
import type { LightBuilding, LightSpot, YardLookTake } from "../lookTake";
import { PLACEHOLDER_TAKE } from "./placeholder";

/**
 * Shared parts of the painted look takes A-D (helper yard-looks, 5 Dec 2026).
 *
 * Every picture was painted by Codex (sol), two sheets per take: the solid
 * sprites (grass, flowers, butterflies, birds, leaves, puddles) on magenta and
 * the light and weather sprites on black. They were cut and saved by
 * `art-samples/yard-looks/tools/` (cut.py, export.py) on branch
 * art/yard-looks, as `server/public/assets/yard-ambient/<take>/<name>@2x.webp`
 * with `@1.5x` and `@1x` copies beside each for the Quality setting.
 *
 * Lights, fireflies and the wind ripple are white with the painted light's
 * own falloff (the engine tints them); cloud shadows are dark with the painted
 * cloud's softness.
 */

/** A take's picture: `/assets/yard-ambient/<take>/<name>@2x.webp`, through `artUrl()` (the CDN). */
export const art =
  (take: string) =>
  (name: string): string =>
    artUrl(`/assets/yard-ambient/${take}/${name}@2x.webp`);

/** How a take's night lights read. */
export interface LightStyle {
  readonly window: number;
  readonly lamp: number;
  readonly harvester: number;
  /** The warm light lying on the ground in front of a lit building. */
  readonly pool: number;
  readonly fire: number;
  /** x the light's size: bigger for a soft bloom, smaller for a crisp lantern. */
  readonly spread: number;
  /** x the engine's usual brightness of window and lamp cores at full night. */
  readonly core: number;
  /** x the usual brightness of the ground pool. */
  readonly poolAlpha: number;
  /**
   * The ground pool drawn as this many glows side by side across, so it lies
   * flat and wide on the grass (one round glow reads as a ball).
   */
  readonly poolWidth: number;
}

/** A row of `count` glows across, centred on x, making one wide flat pool. */
const pool = (
  x: number,
  y: number,
  colour: number,
  scale: number,
  alpha: number,
  count: number,
): LightSpot[] => {
  if (count <= 1) return [{ x, y, colour, scale, alpha }];
  const step = scale * 30;
  const out: LightSpot[] = [];
  for (let index = 0; index < count; index++) {
    const offset = (index - (count - 1) / 2) * step;
    out.push({
      x: x + offset,
      y,
      colour,
      scale: scale * 0.8,
      alpha: alpha / Math.sqrt(count),
    });
  }
  return out;
};

/** Where a painted take puts its lights, by building kind (`lookTake.ts` `lightKind`). */
export const spotsBy =
  (style: LightStyle) =>
  (building: LightBuilding): LightSpot[] => {
    const { box, centreX, centreY } = building;
    const midX = box.x + box.width / 2;
    // A building's size, 1 for a small tower's footprint (as the placeholder sizes its lights).
    const size = Math.max(0.6, Math.min(2.2, building.footprint[0] / 70)) * style.spread;
    const ground = (scale: number, alpha: number, extra = 0): LightSpot[] =>
      pool(centreX, centreY, style.pool, scale * size, alpha * style.poolAlpha, style.poolWidth + extra);
    switch (building.kind) {
      case "harvester":
        return [
          { x: midX, y: box.y + box.height * 0.5, colour: style.harvester, scale: 0.8 * size, alpha: 0.45 * style.core },
          ...ground(0.9, 0.12),
        ];
      case "townHall":
        return [
          { x: midX, y: box.y + box.height * 0.6, colour: style.window, scale: 0.7 * size, alpha: 0.7 * style.core },
          ...ground(1.3, 0.18, 1),
        ];
      case "house":
        return [
          { x: midX, y: box.y + box.height * 0.62, colour: style.window, scale: 0.45 * size, alpha: 0.75 * style.core },
          ...ground(1.0, 0.14),
        ];
      case "tower":
        return [{ x: midX, y: box.y + box.height * 0.25, colour: style.lamp, scale: 0.35 * style.spread, alpha: 0.8 * style.core }];
      case "torch":
        return [
          { x: midX, y: box.y + box.height * 0.18, colour: style.fire, scale: 0.6 * style.spread, alpha: 0.85, flicker: true },
          ...pool(midX, box.y + box.height, style.pool, 0.8 * style.spread, 0.16 * style.poolAlpha, style.poolWidth),
        ];
      default:
        return [];
    }
  };

/** The painted takes share the placeholder's sounds: the one shipped set (`game/sound/ambientSet.ts`). */
export const SOUNDS: YardLookTake["sounds"] = PLACEHOLDER_TAKE.sounds;

/** The grass, critter and weather pictures every painted take has, by its folder. */
export const pictures = (take: string) => {
  const at = art(take);
  return {
    glow: at("glow"),
    streak: at("streak"),
    splash: at("splash"),
    clouds: [at("cloud-1"), at("cloud-2"), at("cloud-3")],
    flake: at("flake"),
    tufts: [at("tuft-1"), at("tuft-2"), at("tuft-3"), at("tuft-4")],
    flowers: [at("flower-1"), at("flower-2"), at("flower-3"), at("flower-4")],
    ripple: at("ripple"),
    /** Open, half, closed, half: one wing beat. */
    butterfly: [
      at("butterfly-open"),
      at("butterfly-half"),
      at("butterfly-closed"),
      at("butterfly-half"),
    ],
    firefly: at("firefly"),
    /** Up, level, down, level: one wing beat. */
    bird: [at("bird-up"), at("bird-level"), at("bird-down"), at("bird-level")],
    leaves: [at("leaf-1"), at("leaf-2"), at("leaf-3")],
    puddle: at("puddle"),
    shine: at("shine"),
    ring: at("ring"),
  };
};
