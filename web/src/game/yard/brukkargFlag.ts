import { Sprite, Texture } from "pixi.js";
import type { BrukkargPowers } from "@/game/combat/rules/brukkarg";
import { artUrl } from "../../artUrl";
import type { ResolvedImage } from "./buildingArt";

/**
 * How Brukkarg War's Twin Teslas and Burning Lasers are told from any other
 * (owner, 23 Dec 2026), in both looks: his flag on the tower, "x2" or a
 * flame on it (never two bolts: they read as the SS sign), and the tower's own picture tinted to match. Drawing only; the
 * powers are the yard's (`rules/brukkarg.ts`).
 */
export interface BrukkargFlag {
  readonly sprite: Sprite;
  readonly image: ResolvedImage;
  /** The tower's tint at damage steps 0 to 3; a ruin has none. */
  readonly tints: readonly number[];
}

const TESLA = 25;
const LASER = 23;

/** Where the flag's pole stands, from the footprint's top corner: on the tower's left. */
export const FLAG_SPOT = { x: -27, y: 18 } as const;
/** How much bigger than its picture it is drawn, before the camera's own growth. */
export const FLAG_SCALE = 1.4;

const image = (file: string): ResolvedImage => ({ url: artUrl(`/assets/buildings/brukkarg/${file}`), x: 0, y: 0, frame: null });

const scaled = (tint: number, share: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum + (Math.round(((tint >> shift) & 0xff) * share) << shift), 0);
const tints = (tint: number): readonly number[] => [1, 0.86, 0.72, 0.58].map((share) => scaled(tint, share));

const TWIN = tints(0xd0ffba);
const BURN = tints(0xffb488);

/** A building's flag in a yard with `powers`, or null for one that is as anywhere else. */
export const brukkargFlagOf = (type: number, powers: BrukkargPowers | undefined): BrukkargFlag | null => {
  const twin = type === TESLA && powers?.twinTesla === true;
  if (!twin && !(type === LASER && powers?.burningLaser === true)) return null;
  const sprite = new Sprite(Texture.EMPTY);
  sprite.anchor.set(0.15, 1);
  sprite.eventMode = "none";
  sprite.visible = false;
  return { sprite, image: image(twin ? "flag.twin.v2@2x.webp" : "flag.burn@2x.webp"), tints: twin ? TWIN : BURN };
};
